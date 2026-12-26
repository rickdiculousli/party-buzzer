import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { everyoneAnswers } from '../../shared/answers.ts'
import type { HostAction, MinigameFrame, MinigameId, ServerMsg, State } from '../../shared/protocol.ts'
import { connect, type Conn } from '../conn.ts'

export type PlaytestStep =
  | { kind: 'wait'; ms: number }
  | { kind: 'down'; u: number; v: number }
  | { kind: 'move'; u: number; v: number; steps: number }
  | { kind: 'up'; u?: number; v?: number }
  | { kind: 'tap'; u: number; v: number; ms: number }
  | { kind: 'hold'; u: number; v: number; ms: number }
  | { kind: 'cancel' }
  | { kind: 'click'; text: string }
  | { kind: 'reload' }
  | { kind: 'host'; action: string }
  | { kind: 'shot'; label: string }

const MINIGAME_IDS = new Set<string>(['bow', 'bow3d', 'tank', 'ink', 'sketch', 'poker', 'tug'])
const HOST_PIN = '4242'
const DEFAULT_PAD = '.bow3d-deck, .bow3d-pad, .bow-pad, .tank-pad, .ink-pad, .sketch-pad, [aria-label*="aim" i], [aria-label*="pad" i], canvas, .buzzer, main'

function num(raw: string | undefined, label: string): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) throw new Error(`invalid number for ${label}: ${raw ?? ''}`)
  return n
}

export function parsePlaytestSteps(raw: string): PlaytestStep[] {
  const out: PlaytestStep[] = []
  for (const chunk of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const parts = chunk.split(':')
    const op = parts[0].toLowerCase()
    if (op === 'wait') {
      out.push({ kind: 'wait', ms: Math.max(0, Math.round(num(parts[1], 'wait'))) })
    } else if (op === 'down') {
      out.push({ kind: 'down', u: num(parts[1], 'down u'), v: num(parts[2], 'down v') })
    } else if (op === 'move') {
      out.push({ kind: 'move', u: num(parts[1], 'move u'), v: num(parts[2], 'move v'), steps: parts[3] ? Math.max(1, Math.round(num(parts[3], 'move steps'))) : 6 })
    } else if (op === 'up') {
      if (parts.length >= 3) out.push({ kind: 'up', u: num(parts[1], 'up u'), v: num(parts[2], 'up v') })
      else out.push({ kind: 'up' })
    } else if (op === 'tap') {
      out.push({ kind: 'tap', u: num(parts[1], 'tap u'), v: num(parts[2], 'tap v'), ms: parts[3] ? Math.max(10, Math.round(num(parts[3], 'tap ms'))) : 40 })
    } else if (op === 'hold') {
      out.push({ kind: 'hold', u: num(parts[1], 'hold u'), v: num(parts[2], 'hold v'), ms: Math.max(10, Math.round(num(parts[3], 'hold ms'))) })
    } else if (op === 'cancel') {
      out.push({ kind: 'cancel' })
    } else if (op === 'click') {
      const text = parts.slice(1).join(':').trim()
      if (!text) throw new Error('click requires label text, e.g. click:Ready')
      out.push({ kind: 'click', text })
    } else if (op === 'reload') {
      out.push({ kind: 'reload' })
    } else if (op === 'host') {
      const action = parts.slice(1).join(':').trim()
      if (!action) throw new Error('host requires action, e.g. host:start')
      out.push({ kind: 'host', action })
    } else if (op === 'shot') {
      const label = (parts.slice(1).join(':') || `shot-${out.length + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_')
      out.push({ kind: 'shot', label })
    } else {
      throw new Error(`unknown playtest step: ${chunk}`)
    }
  }
  return out
}

type PadPoint = { x: number; y: number; selector: string; hitTag: string; inBounds: boolean }

async function resolvePadPoint(page: Page, u: number, v: number, selector: string): Promise<PadPoint> {
  return page.evaluate(({ u, v, selector }) => {
    const candidates = Array.from(document.querySelectorAll(selector)) as HTMLElement[]
    const target = candidates.find((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 20 && r.height > 20
    }) ?? document.body
    const r = target.getBoundingClientRect()
    const x = r.left + r.width * u
    const y = r.top + r.height * v
    const hit = document.elementFromPoint(x, y)
    const hitTag = hit
      ? `${hit.tagName.toLowerCase()}${hit.className && typeof hit.className === 'string' ? '.' + hit.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`
      : 'none'
    return {
      x,
      y,
      selector: `${target.tagName.toLowerCase()}${target.className && typeof target.className === 'string' ? '.' + target.className.trim().split(/\s+/)[0] : ''}`,
      hitTag,
      inBounds: x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight,
    }
  }, { u, v, selector })
}

async function readPhoneSurface(page: Page) {
  return page.evaluate(() => {
    const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 240)
    const reticle = !!document.querySelector('.bow3d-pad__reticle-outer, .bow-reticle, [data-reticle="true"]')
    const chargeArc = document.querySelector('.bow3d-trigger__arc, .bow3d-pad__reticle-charge')
    const chargeDash = chargeArc ? chargeArc.getAttribute('stroke-dasharray') : null
    const litStep = document.querySelector('.bow3d-pad__step.is-lit')?.textContent?.trim() ?? null
    const drawing = document.querySelector('.bow3d-trigger')?.getAttribute('data-drawing') === 'true'
    const padEl = document.querySelector('.bow3d-trackpad')
    const autoscroll = padEl?.getAttribute('data-autoscroll') === 'true'
    const scrollAngle = padEl?.getAttribute('data-scroll-angle') || null
    const buttons = Array.from(document.querySelectorAll('button')).map((b) => ({
      text: (b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      disabled: b.disabled,
      ...(b.getAttribute('aria-pressed') === 'true' && { pressed: true }),
    })).filter((b) => b.text)
    return { text, reticle, drawing, autoscroll, scrollAngle, chargeDash, litStep, buttons }
  })
}

async function readBoardSurface(page: Page) {
  return page.evaluate(() => {
    const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 240)
    const canvas = !!document.querySelector('canvas')
    return { text, canvas }
  })
}

function summarizePlayerFrame(frame: MinigameFrame | null) {
  if (!frame || frame.role !== 'player') return null
  if ('player' in frame && frame.player && typeof frame.player === 'object') {
    const p = frame.player as Record<string, unknown>
    return {
      score: p.score ?? null,
      shots: p.shots ?? null,
      hits: p.hits ?? null,
      misses: p.misses ?? null,
      reloadUntilMs: p.reloadUntilMs ?? null,
    }
  }
  return null
}

export function clockOf(s: State | null | undefined, now: number) {
  if (!s) return null
  const at = s.pausedAt ?? now
  return {
    paused: s.pausedAt !== undefined,
    closesInMs: s.round.closesAt === undefined ? null : s.round.closesAt - at,
    matchEndsInMs: s.minigame?.endsAt === undefined ? null : s.minigame.endsAt - at,
    scores: s.scores,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const flag = (name: string) => {
    const i = args.indexOf(`--${name}`)
    return i >= 0 ? args[i + 1] : undefined
  }
  if (args.includes('--help') || !flag('game')) {
    console.log(`usage: npm run qa:playtest -- --game <id> --steps "<step>, ..." [options]
  --game <id>          bow3d | bow | tank | ink | sketch | poker | tug | quiz
  --out <dir>          directory for screenshots and report.json (default .qa/playtest/<game>-<ts>)
  --pack <file>        with --game quiz: autoplay this pack from packs/ and start at its first question
  --hosting            the phone's player also hosts: unlocks the host controls with the PIN, so
                       click:Pause game | click:Resume game | click:Open host controls work
  --players <A,B,...>  comma-separated players; first uses mobile Chromium, others live sockets (default Ada,Bo)
  --from <stage>       ready | countdown | play (default play)
  --duration <sec>     minigame duration in seconds (default 25)
  --options <json>     optional JSON options passed to prepareMinigame
  --viewport <WxH>     phone viewport (default 390x844)
  --pad <selector>     override interactive element selector for normalized (0..1) coords
  --steps "<list>"     comma-separated actions:
                       wait:<ms> | down:<u:v> | move:<u:v[:steps]> | up[:u:v] |
                       tap:<u:v[:ms]> | hold:<u:v:ms> | cancel | click:<text> |
                       reload | host:<start|close|arm|next|pause|resume|undo|drop> | shot:<label>`)
    process.exit(args.includes('--help') ? 0 : 1)
  }

  const root = fileURLToPath(new URL('../..', import.meta.url))
  const distDir = join(root, 'dist')
  if (!existsSync(join(distDir, 'index.html'))) {
    throw new Error('dist/index.html missing — run npm run build first')
  }

  const game = flag('game')!
  const isMinigame = MINIGAME_IDS.has(game)
  const from = (flag('from') ?? 'play') as 'ready' | 'countdown' | 'play'
  const durationSec = Math.max(5, Number(flag('duration') ?? '25'))
  const extraOptions = flag('options') ? JSON.parse(flag('options')!) as Record<string, number> : {}
  const names = (flag('players') ?? 'Ada,Bo').split(',').map((s) => s.trim()).filter(Boolean)
  const [phoneW, phoneH] = (flag('viewport') ?? '390x844').split('x').map(Number)
  const padSelector = flag('pad') ?? DEFAULT_PAD
  const pack = flag('pack')
  const hosting = args.includes('--hosting')
  const steps = parsePlaytestSteps(flag('steps') ?? 'wait:300, shot:start')
  const outDir = resolve(root, flag('out') ?? join('.qa', 'playtest', `${game}-${Date.now()}`))
  mkdirSync(outDir, { recursive: true })

  const stateDir = mkdtempSync(join(tmpdir(), 'buzzer-playtest-'))
  process.on('exit', () => rmSync(stateDir, { recursive: true, force: true }))
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => process.exit(1))

  const server = await startServer({
    port: 0,
    tls: false,
    transcribe: null,
    hostPin: HOST_PIN,
    distDir,
    statePath: join(stateDir, 'state.json'),
    setlistDir: join(stateDir, 'setlists'),
    nightsDir: join(stateDir, 'nights'),
  })
  const baseUrl = `http://127.0.0.1:${server.port}`
  const browser = await chromium.launch({ headless: true })
  const peers: Conn[] = []
  let host: Conn | null = null

  try {
    const boardCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const board = await boardCtx.newPage()
    const cues: { at: number; cue: string; rateScale: number; offsetMs: number; gain?: number }[] = []
    await board.exposeFunction('heardCue', (c: Omit<(typeof cues)[number], 'at'> & { ms: number }) => cues.push({ at: Math.round(c.ms) / 1000, cue: c.cue, rateScale: c.rateScale, offsetMs: c.offsetMs, gain: c.gain }))
    await board.addInitScript(() => addEventListener('cue', (e) => (window as unknown as { heardCue(c: object): void }).heardCue({ ...(e as CustomEvent).detail, ms: performance.now() })))
    const phoneCtx = await browser.newContext({ viewport: { width: phoneW, height: phoneH }, hasTouch: true, isMobile: true })
    const phone = await phoneCtx.newPage()

    const errors: { tMs: number; surface: 'board' | 'phone'; message: string }[] = []
    const acks: { tMs: number; status: string; reason?: string }[] = []
    let latestFrame: MinigameFrame | null = null
    let binaryBoardFrames = 0
    let t0 = performance.now()
    const relMs = () => Math.round(performance.now() - t0)

    board.on('pageerror', (e) => errors.push({ tMs: relMs(), surface: 'board', message: e.message }))
    phone.on('pageerror', (e) => errors.push({ tMs: relMs(), surface: 'phone', message: e.message }))
    board.on('console', (m) => { if (m.type() === 'error') errors.push({ tMs: relMs(), surface: 'board', message: m.text() }) })
    phone.on('console', (m) => { if (m.type() === 'error') errors.push({ tMs: relMs(), surface: 'phone', message: m.text() }) })

    board.on('websocket', (ws) => {
      ws.on('framereceived', (ev) => {
        if (typeof ev.payload !== 'string') binaryBoardFrames++
      })
    })
    phone.on('websocket', (ws) => {
      ws.on('framereceived', (ev) => {
        if (typeof ev.payload !== 'string') return
        try {
          const msg = JSON.parse(ev.payload) as ServerMsg
          if (msg.t === 'minigameAck') acks.push({ tMs: relMs(), status: msg.ack.status, reason: msg.ack.reason })
          if (msg.t === 'minigameFrame') latestFrame = msg.frame
        } catch {
        }
      })
    })

    host = await connect(baseUrl, 'host')
    const act = (action: HostAction) => host!.send({ t: 'host', action })
    const until = (pred: (s: State) => boolean, ms = 12000) => host!.waitFor(pred, ms)

    await board.goto(`${baseUrl}/board`)
    await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
    await board.mouse.click(640, 360)

    const primaryName = names[0] ?? 'Ada'
    await phone.goto(`${baseUrl}/`)
    await phone.locator('input[aria-label="Your name"]').fill(primaryName)
    await phone.locator('form.join button[type="submit"]').click()
    await until((s) => s.players.some((p) => p.name === primaryName))

    for (const extra of names.slice(1)) {
      peers.push(await connect(baseUrl, 'player', extra))
    }
    await until((s) => s.players.length >= names.length)

    if (hosting) {
      await phone.locator('.player__host-fab').click()
      await phone.locator('input[aria-label="Host PIN"]').fill(HOST_PIN)
      await phone.locator('.host-lip').waitFor()
    }

    if (isMinigame) {
      act({ a: 'prepareMinigame', id: game as MinigameId, options: { durationSec, seed: 42, ...extraOptions } })
      await until((s) => s.minigame?.id === game && s.minigame.phase === 'ready')
      if (from === 'countdown' || from === 'play') {
        act({ a: 'startMinigame' })
        await until((s) => s.minigame?.phase === 'countdown' || s.minigame?.phase === 'playing')
      }
      if (from === 'play') {
        await until((s) => s.minigame?.phase === 'playing')
        await sleep(180)
      }
    } else if (pack) {
      host.send({ t: 'act', act: 'selectPack', data: pack })
      await until((s) => s.reading?.pack === pack)
      host.send({ t: 'act', act: 'read' })
      await until((s) => (everyoneAnswers(s.round.kind) ? s.round.window !== undefined : s.round.phase === 'ARMED'), 30000)
    } else if (from === 'play') {
      act({ a: 'arm' })
      await until((s) => s.round.phase === 'ARMED')
      await sleep(120)
    }

    t0 = performance.now()
    let ackCursor = acks.length
    let errCursor = errors.length
    let lastPt: PadPoint | null = null
    const timeline: Record<string, unknown>[] = []

    for (const step of steps) {
      const startMs = relMs()
      const entry: Record<string, unknown> = { tMs: startMs, step }

      if (step.kind === 'wait') {
        await sleep(step.ms)
      } else if (step.kind === 'down') {
        const pt = await resolvePadPoint(phone, step.u, step.v, padSelector)
        lastPt = pt
        await phone.mouse.move(pt.x, pt.y)
        await phone.mouse.down()
        await sleep(25)
        entry.point = pt
      } else if (step.kind === 'move') {
        const pt = await resolvePadPoint(phone, step.u, step.v, padSelector)
        lastPt = pt
        await phone.mouse.move(pt.x, pt.y, { steps: step.steps })
        await sleep(25)
        entry.point = pt
      } else if (step.kind === 'up') {
        if (step.u !== undefined && step.v !== undefined) {
          const pt = await resolvePadPoint(phone, step.u, step.v, padSelector)
          lastPt = pt
          await phone.mouse.move(pt.x, pt.y)
          entry.point = pt
        }
        await phone.mouse.up()
        await sleep(40)
      } else if (step.kind === 'tap') {
        const pt = await resolvePadPoint(phone, step.u, step.v, padSelector)
        lastPt = pt
        await phone.mouse.move(pt.x, pt.y)
        await phone.mouse.down()
        await sleep(step.ms)
        await phone.mouse.up()
        await sleep(40)
        entry.point = pt
      } else if (step.kind === 'hold') {
        const pt = await resolvePadPoint(phone, step.u, step.v, padSelector)
        lastPt = pt
        await phone.mouse.move(pt.x, pt.y)
        await phone.mouse.down()
        await sleep(step.ms)
        await phone.mouse.up()
        await sleep(40)
        entry.point = pt
      } else if (step.kind === 'cancel') {
        const pt = lastPt ?? await resolvePadPoint(phone, 0.5, 0.5, padSelector)
        await phone.evaluate(({ x, y }) => {
          const el = document.elementFromPoint(x, y) ?? document.body
          el.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, clientX: x, clientY: y }))
        }, { x: pt.x, y: pt.y })
        await sleep(40)
      } else if (step.kind === 'click') {
        const btn = phone.getByRole('button', { name: new RegExp(step.text, 'i') }).first()
        const visible = await btn.isVisible().catch(() => false)
        entry.clicked = visible && await btn.click({ timeout: 600 }).then(() => true, () => false)
        await sleep(60)
      } else if (step.kind === 'reload') {
        await phone.reload()
        await phone.waitForFunction(() => !/Connecting/.test(document.body.innerText), undefined, { timeout: 6000 }).catch(() => {})
        await sleep(250)
      } else if (step.kind === 'host') {
        if (step.action === 'drop') host.send({ t: 'act', act: 'closeChoice' })
        else if (step.action === 'start') act({ a: 'startMinigame' })
        else if (step.action === 'close') act({ a: 'closeMinigame' })
        else if (step.action === 'arm') act({ a: 'arm' })
        else if (step.action === 'next' || step.action === 'pause' || step.action === 'resume' || step.action === 'undo') act({ a: step.action })
        else throw new Error(`unknown host action: ${step.action}`)
        await sleep(100)
      } else if (step.kind === 'shot') {
        const phonePath = join(outDir, `${step.label}-phone.png`)
        const boardPath = join(outDir, `${step.label}-board.png`)
        await Promise.all([
          phone.screenshot({ path: phonePath }),
          board.screenshot({ path: boardPath }),
        ])
        entry.phoneShot = phonePath
        entry.boardShot = boardPath
      }

      if (step.kind !== 'wait') {
        entry.phone = await readPhoneSurface(phone)
        if (step.kind === 'shot') entry.board = await readBoardSurface(board)
        entry.phase = host.state()?.minigame?.phase ?? host.state()?.round.phase ?? 'unknown'
        entry.clock = clockOf(host.state(), Date.now())
        entry.playerStats = summarizePlayerFrame(latestFrame)
        entry.acks = acks.slice(ackCursor)
        entry.errors = errors.slice(errCursor)
        ackCursor = acks.length
        errCursor = errors.length
      }
      timeline.push(entry)
    }

    const report = {
      game,
      from,
      players: names,
      viewport: `${phoneW}x${phoneH}`,
      binaryBoardFrames,
      totalAcks: acks.length,
      refusedAcks: acks.filter((a) => a.status === 'refused'),
      errors,
      cues,
      timeline,
    }
    const reportPath = join(outDir, 'report.json')
    writeFileSync(reportPath, JSON.stringify(report, null, 2))

    console.log(`playtest ${game} (${from}) -> ${reportPath}`)
    console.log(`binaryBoardFrames=${binaryBoardFrames} acks=${acks.length} refused=${report.refusedAcks.length} errors=${errors.length}`)
    for (const e of timeline) {
      const s = e.step as PlaytestStep
      if (s.kind === 'wait') continue
      const phoneInfo = e.phone as { reticle?: boolean; drawing?: boolean; autoscroll?: boolean; scrollAngle?: string | null; litStep?: string | null } | undefined
      const pt = e.point as PadPoint | undefined
      const clock = e.clock as ReturnType<typeof clockOf>
      const stats = e.playerStats as { score?: unknown; shots?: unknown; hits?: unknown; misses?: unknown } | null | undefined
      const stepAcks = (e.acks as { status: string; reason?: string }[] | undefined) ?? []
      const parts = [
        `t+${String(e.tMs).padStart(4)}ms`,
        s.kind.padEnd(6),
        s.kind === 'click' ? `"${s.text}"${e.clicked ? '' : ' BLOCKED'}` : '',
        `phase=${String(e.phase ?? '')}`,
        clock?.paused ? 'PAUSED' : '',
        clock?.closesInMs != null ? `closes=${clock.closesInMs}ms` : '',
        clock?.matchEndsInMs != null ? `ends=${clock.matchEndsInMs}ms` : '',
        pt ? `hit=${pt.hitTag}${pt.inBounds ? '' : '(OOB)'}` : '',
        phoneInfo ? `reticle=${phoneInfo.reticle ? 'on' : 'off'}${phoneInfo.drawing ? '(draw)' : ''}${phoneInfo.litStep ? `(${phoneInfo.litStep})` : ''}${phoneInfo.autoscroll ? ` scroll=${phoneInfo.scrollAngle}deg` : ''}` : '',
        stats ? `shots=${stats.shots} score=${stats.score} h=${stats.hits} m=${stats.misses}` : '',
        stepAcks.length ? `acks=${stepAcks.map((a) => a.reason ? `${a.status}:${a.reason}` : a.status).join('+')}` : '',
        e.phoneShot ? `shots=[${e.phoneShot}, ${e.boardShot}]` : '',
      ].filter(Boolean)
      console.log(`  ${parts.join(' | ')}`)
    }
    if (errors.length) {
      console.log('errors:')
      for (const err of errors) console.log(`  t+${err.tMs}ms [${err.surface}] ${err.message}`)
    }
  } finally {
    for (const p of peers) p.close()
    host?.close()
    await browser.close()
    await server.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
