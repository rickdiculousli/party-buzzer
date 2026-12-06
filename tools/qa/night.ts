import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import { contactSheet } from './sheet.ts'
import { CAPTURE_MARK, emptiable } from './out.ts'
import type { BowInput, HostAction, PokerInput, SetlistBlock, SketchInput, State } from '../../shared/protocol.ts'
import { scoresLeft } from '../../shared/wall.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const only = flag('only')?.split(',')
const out = resolve(flag('out') ?? join(ROOT, '.qa', 'night'))
const [boardW, boardH] = (flag('board') ?? '1920x1080').split('x').map(Number)
const [phoneW, phoneH] = (flag('phone') ?? '390x844').split('x').map(Number)
const reducedMotion = args.includes('--reduce') ? 'reduce' as const : 'no-preference' as const

if (args.includes('--help')) {
  console.log('usage: node tools/qa/night.ts [--out dir] [--only manual,auto,doors,handover] [--board 1920x1080] [--phone 390x844] [--reduce] [--no-build]')
  process.exit(0)
}

if (!emptiable(out, ROOT)) {
  console.error(`refusing to empty ${out}: it is outside .qa/ and cache/ and is not an earlier capture of this tool`)
  process.exit(1)
}

const dir = mkdtempSync(join(tmpdir(), 'buzzer-night-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1))
const built = !args.includes('--no-build')
if (built) execFileSync('npx', ['vite', 'build', '--outDir', join(dir, 'dist'), '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' })
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
writeFileSync(join(out, CAPTURE_MARK), '')

const server = await startServer({
  port: 0,
  tls: false,
  transcribe: null,
  distDir: built ? join(dir, 'dist') : undefined,
  statePath: join(dir, 'state.json'),
  setlistDir: join(dir, 'setlists'),
  nightsDir: join(dir, 'nights'),
})
const url = `http://127.0.0.1:${server.port}`
const browser = await chromium.launch({ headless: true })
const errors: string[] = []
let n = 0

type Phone = { name: string; page: Page; cut: () => void; restore: () => Promise<void> }

try {
  const board = await (await browser.newContext({ viewport: { width: boardW, height: boardH }, reducedMotion })).newPage()
  const desk = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
  const watch = (name: string, page: Page) => {
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
  }
  watch('board', board)
  watch('host', desk)

  const host = await connect(url, 'host')
  const openPhone = async (name: string): Promise<Phone> => {
    const ctx = await browser.newContext({ viewport: { width: phoneW, height: phoneH }, reducedMotion, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    const page = await ctx.newPage()
    watch(name, page)
    let down = false
    let drop: (() => void) | undefined
    await page.routeWebSocket(/\/ws$/, (ws) => {
      if (down) return void ws.close()
      const upstream = ws.connectToServer()
      drop = () => { void ws.close(); void upstream.close() }
    })
    await page.goto(url)
    return {
      name,
      page,
      cut: () => { down = true; drop?.() },
      restore: async () => {
        down = false
        await host.waitFor((s) => !!s.players.find((x) => x.name === name)?.connected, 15000).catch(() => {})
        await sleep(600)
      },
    }
  }
  const joinPhone = async (p: Phone) => {
    await p.page.getByPlaceholder('Your name').fill(p.name)
    await p.page.getByRole('button', { name: /join|play as/i }).tap()
    await sleep(300)
  }

  const act = (action: HostAction) => host.send({ t: 'host', action })
  const until = (pred: (s: State) => boolean, ms = 8000) => host.waitFor(pred, ms)
  const bots = new Map<string, Conn>()
  const joinBots = async (...names: string[]) => {
    for (const name of names) {
      bots.set(name, await connect(url, 'player', name, `night-${name.toLowerCase()}`))
      await sleep(200)
    }
  }
  const press = (name: string, offset: number) => {
    const conn = bots.get(name)!
    const { armedAt, attemptId } = host.state()!.round
    const at = armedAt + offset
    void sleep(Math.max(0, at - conn.now())).then(() => conn.send({ t: 'buzz', at, attemptId }))
  }
  const opened = async () => {
    const s = await until((x) => x.round.phase === 'ARMED')
    await sleep(Math.max(0, s.round.armedAt - host.now()) + 60)
  }
  const pull = (names: string[], rate: number) => {
    const mg = host.state()!.minigame!
    let seq = Date.now()
    return Promise.all(names.map(async (name) => {
      const conn = bots.get(name)!
      await sleep(Math.max(0, mg.startsAt! - conn.now()) + 50)
      while (conn.now() < mg.endsAt! && host.state()?.minigame?.matchId === mg.matchId && host.state()?.minigame?.phase !== 'results') {
        conn.send({ t: 'minigameInput', matchId: mg.matchId, seq: seq++, input: { kind: 'pull' } })
        await sleep(1000 / rate)
      }
    }))
  }

  type Target = [label: string, page: Page]
  const CAST_GAP = 45
  const SETTLE = 2400
  const id = (stage: string) => `${String(++n).padStart(2, '0')}-${stage}`
  const shot = async (stage: string, ...targets: Target[]) => {
    const name = id(stage)
    for (const [label, page] of targets) await page.screenshot({ path: join(out, `${name}.${label}.png`) })
    console.log(`  ${name}  ${targets.map(([l]) => l).join(' ')}`)
  }
  const film = async (stage: string, ms: number, everyMs: number, ...targets: Target[]) => {
    const name = id(stage)
    const t0 = performance.now()
    const frames = new Map<string, { caption: string; img: string }[]>(targets.map(([l]) => [l, []]))
    mkdirSync(join(out, name))
    while (performance.now() - t0 < ms) {
      const t = Math.round(performance.now() - t0)
      await Promise.all(targets.map(async ([label, page]) => {
        const shotAt = await page.screenshot({ type: 'jpeg', quality: 80, path: join(out, name, `${label}.${String(t).padStart(5, '0')}.jpg`) })
        frames.get(label)!.push({ caption: `t=${t}ms`, img: `data:image/jpeg;base64,${shotAt.toString('base64')}` })
      }))
      await sleep(Math.max(0, everyMs - (performance.now() - t0 - t)))
    }
    for (const [label] of targets) {
      await contactSheet(browser, { out: join(out, `${name}.${label}.film.png`), cols: label === 'board' ? 4 : 8, width: 1920, frames: frames.get(label)! })
    }
    console.log(`  ${name}  film ${targets.map(([l]) => l).join(' ')} (${frames.get(targets[0][0])!.length} frames)`)
  }

  const cast = async (stage: string, before: number, after: number, mark: () => void, ...targets: Target[]) => {
    const name = id(stage)
    mkdirSync(join(out, name))
    const taken = await Promise.all(targets.map(async ([label, page]) => {
      const cdp = await page.context().newCDPSession(page)
      const frames: { at: number; data: string }[] = []
      cdp.on('Page.screencastFrame', (f) => {
        frames.push({ at: (f.metadata.timestamp ?? 0) * 1000, data: f.data })
        void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
      })
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 })
      return { label, cdp, frames }
    }))
    await sleep(before)
    const zero = Date.now()
    mark()
    await sleep(after)
    for (const { label, cdp, frames } of taken) {
      await cdp.send('Page.stopScreencast')
      await cdp.detach()
      const kept: { caption: string; img: string }[] = []
      let last = -Infinity
      for (const f of frames) {
        const t = Math.round(f.at - zero)
        if (t < -before || t - last < CAST_GAP) continue
        last = t
        writeFileSync(join(out, name, `${label}.${t < 0 ? 'm' : 'p'}${String(Math.abs(t)).padStart(5, '0')}.jpg`), Buffer.from(f.data, 'base64'))
        kept.push({ caption: `t=${t}ms`, img: `data:image/jpeg;base64,${f.data}` })
      }
      await contactSheet(browser, { out: join(out, `${name}.${label}.cast.png`), cols: label === 'board' ? 5 : 10, width: 2400, frames: kept })
      console.log(`  ${name}  cast ${label} (${kept.length} of ${frames.length} paints)`)
    }
  }

  const B: Target = ['board', board]
  const H: Target = ['host', desk]
  const want = (part: string) => !only || only.includes(part)
  const trivia = (count: number, value = 400): SetlistBlock => ({ game: 'trivia', options: {}, count, value })

  await board.goto(`${url}/board`)
  await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  await board.mouse.click(boardW / 2, boardH / 2)
  await desk.goto(`${url}/host`)
  await desk.waitForFunction(() => !/Connecting/.test(document.body.innerText))

  const rick = await openPhone('Rick')
  const nia = await openPhone('Nia')
  const zed = await openPhone('Zed')
  const R: Target = ['rick', rick.page]
  const N: Target = ['nia', nia.page]
  const Z: Target = ['zed', zed.page]

  act({ a: 'openLobby' })
  await until((s) => s.arrival?.kind === 'lobby')
  await sleep(500)
  await shot('lobby-empty', B)
  await joinPhone(rick)
  await sleep(1600)
  await shot('lobby-one', B, R)
  await joinBots('Ada', 'Bo', 'Cy')
  await joinPhone(nia)
  await joinPhone(zed)
  await sleep(1800)
  await film('lobby-wait', 6000, 750, B, R)

  if (want('manual')) {
    act({ a: 'setSetlist', blocks: [trivia(2), { game: 'tug', options: { durationSec: 10, value: 700 }, count: 1 }, { game: 'bow', options: { durationSec: 6 }, count: 1 }, trivia(1)] })
    const intro = await until((s) => s.arrival?.kind === 'introduction')
    await sleep(SETTLE)
    await shot('intro-first', B, R, H)
    zed.cut()
    await sleep(900)
    await shot('drop-intro', Z)
    act({ a: 'closeArrival', arrivalId: intro.arrival!.id })
    await until((s) => !s.arrival)
    await zed.restore()
    await shot('ready-first', B, R, Z)

    act({ a: 'arm' })
    await opened()
    press('Ada', 300)
    press('Bo', 380)
    await until((s) => s.round.phase === 'LOCKED')
    act({ a: 'correct' })
    await sleep(1800)
    await shot('q1-first-correct', B, N)
    act({ a: 'next' })
    await sleep(700)
    await shot('between-questions', B, R)
    await film('between-wait', 5000, 700, B, R)

    act({ a: 'setValue', value: 600 })
    act({ a: 'arm' })
    await opened()
    await rick.page.locator('[data-review-id="phone:buzzer"]').tap()
    press('Cy', 500)
    await until((s) => s.round.phase === 'LOCKED')
    await sleep(400)
    act({ a: 'correct' })
    await film('leader-change', 3000, 110, B, N)
    await shot('leader-change', B, R, N)

    act({ a: 'next' })
    await film('quiz-to-minigame', 9000, 250, B, R, N)
    await shot('block-entered-tug', B, R, H)

    act({ a: 'prepareMinigame', id: 'tug', options: { durationSec: 10, value: 700 } })
    await until((s) => s.minigame?.phase === 'ready')
    await sleep(SETTLE)
    await shot('tug-ready', B, R, H)
    await film('tug-ready-wait', 4000, 650, B, R)
    zed.cut()
    await sleep(700)
    const opening = film('match-open', 2600, 110, B, R)
    await sleep(700)
    act({ a: 'startMinigame' })
    await until((s) => s.minigame?.phase === 'countdown')
    await sleep(400)
    const tugFrame = bots.get('Ada')!.frame()
    const rickId = host.state()!.players.find((p) => p.name === 'Rick')!.id
    const rivals = tugFrame?.id === 'tug' && tugFrame.role === 'player' ? tugFrame.sides.find((side) => !side.members.includes(rickId))!.members : []
    const pullers = ['Ada', 'Bo', 'Cy'].filter((name) => rivals.includes(bots.get(name)!.playerId))
    console.log(`  tug: ${pullers.join(', ') || 'no bot'} pull against the leader's side`)
    const tugging = pull(pullers.length ? pullers : ['Ada', 'Bo', 'Cy'], 7)
    await opening
    await film('tug-countdown', 3200, 300, B, R)
    await sleep(2500)
    await zed.restore()
    await shot('tug-play', B, R, Z)
    await tugging
    await until((s) => s.minigame?.phase === 'results', 15000)
    await sleep(1200)
    await shot('tug-results', B, R, N, Z, H)
    await film('tug-results-wait', 4000, 650, B, R)
    zed.cut()
    await sleep(500)
    const closing = film('match-close', 9500, 250, B, R, N)
    await sleep(500)
    act({ a: 'closeMinigame' })
    await closing
    await zed.restore()
    await shot('after-tug', B, R, Z, H)

    act({ a: 'prepareMinigame', id: 'bow', options: { durationSec: 6 } })
    await until((s) => s.minigame?.phase === 'ready')
    await sleep(SETTLE)
    await shot('bow-ready', B, R)
    act({ a: 'startMinigame' })
    await until((s) => s.minigame?.phase === 'results', 20000)
    await sleep(1200)
    await shot('bow-results', B, R)
    act({ a: 'closeMinigame' })
    await film('minigame-to-quiz', 2600, 300, B, R)
    await shot('last-question', B, R)

    act({ a: 'arm' })
    await opened()
    press('Cy', 300)
    await until((s) => s.round.phase === 'LOCKED')
    act({ a: 'correct' })
    await sleep(2200)
    await shot('last-correct', B, R)
    zed.cut()
    act({ a: 'next' })
    const ceremony = film('finale', 14000, 700, B, R, N)
    await sleep(5200)
    await zed.restore()
    await shot('drop-finale-back', Z)
    await ceremony
    await sleep(5000)
    await shot('finale-settled', B, R, N, Z, H)
    await film('finale-recap-cards', 13000, 2000, B)

    const keep = await (await browser.newContext({ viewport: { width: phoneW, height: phoneH }, reducedMotion, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage()
    await keep.goto(`${url}/recap`)
    await sleep(800)
    await keep.screenshot({ path: join(out, `${id('recap')}.keep.png`), fullPage: true })
    await keep.goto(url)
    await sleep(600)
    await keep.getByPlaceholder('Your name').fill('Late')
    await keep.getByRole('button', { name: /join|play as/i }).tap()
    await sleep(1500)
    await shot('late-join-finale', B, ['late', keep])
    await rick.page.reload()
    await sleep(1200)
    await shot('phone-reload', R)
    await rick.page.getByRole('button', { name: /join|play as/i }).tap()
    await sleep(1200)
    await shot('phone-reload-back', R)
    await board.reload()
    await sleep(2500)
    await shot('finale-board-reload', B)
    await keep.close()
  }

  if (want('auto')) {
    act({ a: 'clearSetlist' })
    act({ a: 'setAutoplay', on: true, nextSec: 5, buzzSec: 10, reboundSec: 2, introSec: 6 })
    act({ a: 'setSetlist', blocks: [trivia(1), { game: 'tug', options: { durationSec: 10, value: 100 }, count: 1 }, trivia(1)] })
    const first = await until((s) => s.arrival?.kind === 'introduction' && s.setlist?.blocks.length === 3)
    await sleep(SETTLE)
    await shot('auto-intro-first', B, R, H)
    act({ a: 'closeArrival', arrivalId: first.arrival!.id })
    await until((s) => !s.arrival)
    act({ a: 'arm' })
    await opened()
    press('Bo', 300)
    await until((s) => s.round.phase === 'LOCKED')
    act({ a: 'correct' })
    await sleep(1800)
    const before = host.state()?.scoresBeat?.id
    act({ a: 'next' })
    const { scoresBeat } = await until((s) => !!s.scoresBeat && s.scoresBeat.id !== before)
    await sleep(Math.max(0, scoresLeft(scoresBeat, host.now()) - 300))
    await film('title-entrance', 2800, 110, B, R)
    await until((s) => s.arrival?.kind === 'introduction' && s.arrival.blockAt === 1)
    await sleep(SETTLE)
    await shot('auto-intro-tug', B, R, H)
    await until((s) => s.minigame?.phase === 'ready', 15000)
    await sleep(SETTLE)
    await shot('auto-ready', B, R, H)
    const landing = film('ready-lights', 2400, 110, B, R)
    await sleep(300)
    await rick.page.locator('[data-review-id="phone:ready"]').tap()
    for (const name of ['Ada', 'Bo']) {
      await sleep(550)
      bots.get(name)!.send({ t: 'minigameLobby', change: { do: 'ready', on: true } })
    }
    await landing
    await shot('auto-ready-some', B, R, N)
    await film('auto-ready-wait', 4000, 650, B, N)
    const starting = film('auto-match-open', 3000, 110, B, N)
    await sleep(500)
    bots.get('Cy')!.send({ t: 'minigameLobby', change: { do: 'ready', on: true } })
    await zed.page.locator('[data-review-id="phone:ready"]').tap()
    await nia.page.locator('[data-review-id="phone:ready"]').tap()
    await until((s) => s.minigame?.phase === 'countdown')
    const tugging = pull(['Ada', 'Bo', 'Cy'], 7)
    await starting
    await film('auto-countdown', 3400, 300, B, N)
    await tugging
    await until((s) => s.minigame?.phase === 'results', 15000)
    await sleep(800)
    await shot('auto-results', B, R)
    await until((s) => !s.minigame, 15000)
    await film('auto-match-close', 9000, 250, B, R, N)
    await shot('auto-intro-trivia', B, R, H)
    await until((s) => !s.arrival, 15000)
    await sleep(900)
    await shot('auto-last-question', B, R)
    act({ a: 'setAutoplay', on: false, nextSec: 5, buzzSec: 10, reboundSec: 2, introSec: 12 })
  }

  if (only?.includes('handover')) {
    const kick = (name: string) => act({ a: 'kick', playerId: host.state()!.players.find((p) => p.name === name)!.id })
    kick('Nia')
    kick('Zed')
    act({ a: 'setSetlist', blocks: [
      trivia(1),
      { game: 'tug', options: { durationSec: 10, value: 700 }, count: 1 },
      { game: 'bow', options: { durationSec: 8 }, count: 1 },
      { game: 'tank', options: { durationSec: 8 }, count: 1 },
      { game: 'sketch', options: { drawSec: 30, drawers: 1 }, count: 1 },
      { game: 'poker', options: { stack: 100, bigBlind: 20, levelMin: 1, shotSec: 5 }, count: 1 },
      trivia(1),
    ] })
    const playing = (matchId: string) => {
      const mg = host.state()?.minigame
      return mg?.matchId === matchId && mg.phase !== 'results'
    }
    const plays: Record<string, (matchId: string) => Promise<unknown>> = {
      tug: () => pull(['Ada', 'Bo', 'Cy'], 7),
      bow: async (matchId) => {
        let seq = Date.now()
        let k = 0
        while (playing(matchId)) {
          for (const conn of bots.values()) {
            const send = (input: BowInput) => conn.send({ t: 'minigameInput', matchId, seq: seq++, input })
            send({ kind: 'aim', angle: 0.4 * Math.sin(k++), tension: 0.9 })
            send({ kind: 'release', at: conn.now() })
          }
          await sleep(700)
        }
      },
      tank: async () => {},
      sketch: async (matchId) => {
        let seq = Date.now()
        let ticks = 0
        while (playing(matchId)) {
          const frames = [...bots.values()].map((conn) => ({ conn, f: conn.frame() }))
          const word = frames.map(({ conn, f }) => (f?.role === 'player' && f.id === 'sketch' && f.drawer === conn.playerId ? f.word : null)).find(Boolean)
          for (const [i, { conn, f }] of frames.entries()) {
            if (f?.role !== 'player' || f.id !== 'sketch' || f.matchId !== matchId) continue
            const send = (input: Record<string, unknown>) => conn.send({ t: 'minigameInput', matchId, seq: seq++, input: { ...input, at: conn.now() } as SketchInput })
            if (f.drawer === conn.playerId) {
              if (f.step === 'choosing' && f.choices.length) send({ kind: 'pickWord', index: 0 })
              else if (f.step === 'drawing' && ticks % 3 === 0) send({ kind: 'stroke', points: Array.from({ length: 12 }, (_, k) => [0.2 + k * 0.05, 0.3 + 0.2 * Math.sin(k + ticks)]) })
            } else if (word && f.step === 'drawing' && !f.correct.some((c) => c.player === conn.playerId) && ticks > 8 + i * 6) send({ kind: 'guess', text: word })
          }
          ticks++
          await sleep(400)
        }
      },
      poker: async (matchId) => {
        let seq = Date.now()
        while (playing(matchId)) {
          for (const conn of bots.values()) {
            const f = conn.frame()
            if (f?.role !== 'player' || f.id !== 'poker' || f.matchId !== matchId || !f.legal) continue
            conn.send({ t: 'minigameInput', matchId, seq: seq++, input: { kind: f.legal.canAllIn ? 'allIn' : f.legal.canCheck ? 'check' : 'call', at: conn.now() } as PokerInput })
          }
          await sleep(400)
        }
      },
    }
    const enter = async () => {
      await sleep(600)
      const arrival = host.state()!.arrival
      if (arrival?.kind === 'introduction') act({ a: 'closeArrival', arrivalId: arrival.id })
    }
    await enter()
    act({ a: 'arm' })
    await opened()
    press('Ada', 300)
    await until((s) => s.round.phase === 'LOCKED')
    await cast('quiz-leader', 300, 2600, () => act({ a: 'correct' }), B)
    await shot('quiz-before-match', B, R)
    act({ a: 'next' })
    await sleep(6000)
    for (const game of ['tug', 'bow', 'tank', 'sketch', 'poker'] as const) {
      await enter()
      const block = host.state()!.setlist!.blocks.find((b) => b.game === game)!
      act({ a: 'prepareMinigame', id: game, options: block.options })
      await until((s) => s.minigame?.id === game && s.minigame.phase === 'ready')
      await sleep(SETTLE)
      const seen = game === 'tug' ? [B, R] : [B]
      await cast(`${game}-open`, 400, 2400, () => act({ a: 'startMinigame' }), ...seen)
      await plays[game](host.state()!.minigame!.matchId)
      await until((s) => s.minigame?.phase === 'results', 150000)
      await sleep(3000)
      await shot(`${game}-result`, ...seen)
      await cast(`${game}-close`, 400, 11000, () => act({ a: 'closeMinigame' }), ...seen)
      if (game === 'tug') rick.cut()
    }
    await rick.restore()
    await sleep(6000)
    await shot('quiz-title-after-match', B)
    await enter()
    act({ a: 'arm' })
    await opened()
    await sleep(600)
    await shot('quiz-after-match', B)
  }

  if (want('doors')) {
    act({ a: 'clearSetlist' })
    await until((s) => !s.setlist)
    for (const game of ['tug', 'bow', 'tank', 'sketch', 'ink', 'poker'] as const) {
      act({ a: 'prepareMinigame', id: game, options: {} })
      const opened = await until((s) => s.minigame?.id === game && s.minigame.phase === 'ready', 3000).catch(() => null)
      if (!opened) {
        console.log(`  ${game} did not open`)
        continue
      }
      await sleep(SETTLE)
      await shot(`door-${game}`, B, R)
      act({ a: 'closeMinigame' })
      await until((s) => !s.minigame)
    }
    await sleep(600)
    await shot('door-closed', B, R)
  }

  for (const conn of bots.values()) conn.close()
  host.close()
} finally {
  await browser.close()
  await server.close()
}

console.log(`\n  ${n} captures in ${out}`)
if (errors.length) {
  console.error(`\n  ${errors.length} page errors:\n${[...new Set(errors)].map((e) => `    ${e}`).join('\n')}`)
  process.exit(1)
}
