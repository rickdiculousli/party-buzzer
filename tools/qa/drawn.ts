import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import type { HostAction, MinigameFrame, SketchInput, State } from '../../shared/protocol.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const game = args.find((a) => a === 'sketch' || a === 'ink')
if (!game) {
  console.error('usage: node tools/qa/drawn.ts <sketch|ink> [--out dir] [--board 1920x1080] [--phone 390x844] [--no-build] [--tick ms]')
  process.exit(2)
}
const out = resolve(flag('out') ?? join(ROOT, '.qa', 'drawn', game))
const scratch = [join(ROOT, '.qa'), join(ROOT, 'cache')]
if (!scratch.some((base) => out.startsWith(base + sep))) {
  console.error(`--out is emptied before the run, so it must be a folder inside ${scratch.join(' or ')}: ${out}`)
  process.exit(2)
}
const [boardW, boardH] = (flag('board') ?? '1920x1080').split('x').map(Number)
const [phoneW, phoneH] = (flag('phone') ?? '390x844').split('x').map(Number)

const dir = mkdtempSync(join(tmpdir(), 'buzzer-drawn-'))
const built = !args.includes('--no-build')
if (built) {
  try {
    execFileSync('npx', ['vite', 'build', '--outDir', join(dir, 'dist'), '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' })
  } catch (error) {
    rmSync(dir, { recursive: true, force: true })
    throw error
  }
}
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

process.env.INK_SAMPLE = '1'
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

try {
  const count = () => {
    const w = window as unknown as { __voices: number }
    w.__voices = 0
    for (const proto of [AudioScheduledSourceNode.prototype, AudioBufferSourceNode.prototype]) {
      const start = proto.start
      proto.start = function (this: AudioScheduledSourceNode, ...a: number[]) {
        w.__voices++
        return start.apply(this, a as [])
      }
    }
  }
  const boardCtx = await browser.newContext({ viewport: { width: boardW, height: boardH } })
  await boardCtx.addInitScript(count)
  const board = await boardCtx.newPage()
  const watch = (name: string, page: Page) => {
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
  }
  watch('board', board)
  const phones = new Map<string, Page>()
  const heard = new Map<Page, number>()
  const voices = async (page: Page) => {
    const now = await page.evaluate(() => (window as unknown as { __voices?: number }).__voices ?? 0)
    const said = now - (heard.get(page) ?? 0)
    heard.set(page, now)
    return said
  }
  const said = async () => {
    const parts = [`board +${await voices(board)}`]
    for (const [name, page] of phones) parts.push(`${name} +${await voices(page)}`)
    return `voices started: ${parts.join(', ')}`
  }
  const joinPhone = async (name: string) => {
    const ctx = await browser.newContext({ viewport: { width: phoneW, height: phoneH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await ctx.addInitScript(count)
    const page = await ctx.newPage()
    watch(name, page)
    await page.goto(url)
    await page.getByPlaceholder('Your name').fill(name)
    await page.getByRole('button', { name: /join/i }).tap()
    phones.set(name, page)
    await sleep(300)
    return page
  }

  const host = await connect(url, 'host')
  const act = (action: HostAction) => host.send({ t: 'host', action })
  const until = (pred: (s: State) => boolean, ms = 8000) => host.waitFor(pred, ms)
  const eye = await connect(url, 'board')
  const seen = () => eye.frame()

  const shot = async (stage: string, pages: (Page | string)[] = [board, ...phones.keys()]) => {
    const id = `${String(++n).padStart(2, '0')}-${stage}`
    for (const p of pages) {
      if (typeof p === 'string') await phones.get(p)!.screenshot({ path: join(out, `${id}.phone-${p}.png`) })
      else await p.screenshot({ path: join(out, `${id}.board.png`) })
    }
    console.log(`  ${id}  (${await said()})`)
  }
  const film = async (stage: string, page: Page, ms: number, everyMs = 110) => {
    const id = `${String(++n).padStart(2, '0')}-${stage}`
    const t0 = performance.now()
    const frames: { t: number; jpg: string }[] = []
    while (performance.now() - t0 < ms) {
      const t = Math.round(performance.now() - t0)
      frames.push({ t, jpg: (await page.screenshot({ type: 'jpeg', quality: 60 })).toString('base64') })
      await sleep(Math.max(0, everyMs - (performance.now() - t0 - t)))
    }
    const wide = page === board
    const cols = wide ? 4 : 8
    const sheet = await browser.newPage({ viewport: { width: 1920, height: 600 } })
    await sheet.setContent(`<body style="margin:0;background:#111;color:#eee;font:13px ui-monospace,monospace">
      <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px;padding:4px">
      ${frames.map((f) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${f.jpg}"><figcaption>t=${f.t}ms</figcaption></figure>`).join('')}
      </div></body>`)
    await sheet.screenshot({ path: join(out, `${id}.${wide ? 'board' : 'phone'}.film.png`), fullPage: true })
    await sheet.close()
    console.log(`  ${id}  (${frames.length} frames; ${await said()})`)
  }

  await board.goto(`${url}/board`)
  await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  await board.mouse.click(boardW / 2, boardH / 2)
  act({ a: 'openLobby' })
  await sleep(300)

  if (game === 'sketch') {
    const phone = await joinPhone('Rick')
    const bots = new Map<string, Conn>()
    for (const name of ['Ada', 'Bo', 'Cy', 'Dee', 'Eve']) {
      const conn = await connect(url, 'player', name, `drawn-${name.toLowerCase()}`)
      bots.set(conn.playerId, conn)
      await sleep(150)
    }
    const me = host.state()!.players.find((p) => p.name === 'Rick')!.id
    const lobbyId = host.state()!.arrival!.id
    act({ a: 'closeArrival', arrivalId: lobbyId })
    act({ a: 'setValue', value: 400 })
    await until((s) => !s.arrival)
    act({ a: 'arm' })
    const armed = await until((s) => s.round.phase === 'ARMED')
    await sleep(Math.max(0, armed.round.armedAt - host.now()) + 300)
    const first = [...bots.values()][2]
    first.send({ t: 'buzz', at: Math.round(first.now()), attemptId: host.state()!.round.attemptId })
    await until((s) => s.round.phase === 'LOCKED')
    act({ a: 'correct' })
    await sleep(1800)
    act({ a: 'next' })
    await sleep(600)
    await shot('night-before')

    const toReady = film('to-ready', board, 2200)
    await sleep(250)
    act({ a: 'prepareMinigame', id: 'sketch', options: { drawSec: 30 } })
    await toReady
    await sleep(600)
    await shot('ready')
    const toStart = film('start', board, 2400)
    await sleep(250)
    act({ a: 'startMinigame' })
    await toStart
    const matchId = host.state()!.minigame!.matchId
    let seq = Date.now()
    const play = (conn: Conn, input: { kind: string } & Record<string, unknown>) =>
      conn.send({ t: 'minigameInput', matchId, seq: seq++, input: (input.kind === 'ink' ? input : { ...input, at: conn.now() }) as SketchInput })
    const sk = () => {
      const f = seen() as MinigameFrame | null
      return f?.id === 'sketch' && f.role === 'board' && f.matchId === matchId ? f : null
    }
    const waitStep = async (turn: number, step: string, ms = 60_000) => {
      const t0 = performance.now()
      while (performance.now() - t0 < ms) {
        const f = sk()
        if (host.state()?.minigame?.phase !== 'playing') return false
        if (f && (f.turn > turn || (f.turn === turn && f.step === step))) return true
        await sleep(40)
      }
      return false
    }
    const HOUSE: [number, number][][] = [
      [[0.25, 0.85], [0.25, 0.5], [0.5, 0.25], [0.75, 0.5], [0.75, 0.85], [0.25, 0.85]],
      [[0.45, 0.85], [0.45, 0.65], [0.55, 0.65], [0.55, 0.85]],
      [[0.2, 0.52], [0.5, 0.2], [0.8, 0.52]],
    ]
    const botDraws = async (conn: Conn, strokes = HOUSE) => {
      for (const points of strokes) {
        for (let i = 2; i <= points.length; i++) {
          play(conn, { kind: 'ink', points: points.slice(0, i) })
          await sleep(120)
        }
        play(conn, { kind: 'stroke', points })
        await sleep(150)
      }
    }
    const typeGuess = async (text: string) => {
      const field = phone.getByPlaceholder('Your guess')
      await field.tap()
      await field.fill(text)
      await sleep(120)
      await phone.getByRole('button', { name: 'Send' }).tap()
    }
    await until((s) => s.minigame?.phase === 'playing', 10_000)
    while (!sk()) await sleep(50)
    const turns = sk()!.turns
    let bored = false
    let passed = false
    for (let turn = 0; turn < turns; turn++) {
      if (!await waitStep(turn, 'choosing')) break
      const f = sk()!
      const last = turn === turns - 1
      const guessers = [...bots.entries()].filter(([id]) => id !== f.drawer).map(([, conn]) => conn)
      await sleep(900)
      if (f.drawer === me) {
        await shot(`t${turn}-choosing-mine`)
        const word = (await phone.locator('.sketch-choices button').first().innerText()).trim()
        const pick = film(`t${turn}-pick-word`, phone, 1400, 90)
        await sleep(200)
        await phone.locator('.sketch-choices button').first().tap()
        await pick
        await waitStep(turn, 'drawing')
        await sleep(500)
        await shot(`t${turn}-drawing-mine-empty`)
        const area = (await phone.locator('.sketch-canvas-area').boundingBox())!
        const at = (x: number, y: number) => [area.x + area.width * x, area.y + area.height * y] as const
        const stroke = async (points: [number, number][]) => {
          await phone.mouse.move(...at(...points[0]))
          await phone.mouse.down()
          for (const p of points.slice(1)) await phone.mouse.move(...at(...p), { steps: 6 })
          await phone.mouse.up()
        }
        const strokeFilm = film(`t${turn}-stroke`, phone, 1500, 90)
        const boardStroke = film(`t${turn}-stroke`, board, 1500)
        await stroke([[0.3, 0.25], [0.7, 0.3], [0.65, 0.6], [0.35, 0.7], [0.3, 0.25]])
        await strokeFilm
        await boardStroke
        await stroke([[0.2, 0.8], [0.8, 0.8]])
        await stroke([[0.5, 0.1], [0.5, 0.9]])
        await sleep(300)
        await shot(`t${turn}-drawing-mine`)
        const undo = film(`t${turn}-undo`, phone, 700, 90)
        await sleep(150)
        await phone.getByRole('button', { name: 'Undo' }).tap()
        await undo
        const room = film(`t${turn}-drawer-sees-room`, phone, 5600, 140)
        play(guessers[0], { kind: 'guess', text: 'a potato' })
        await sleep(300)
        play(guessers[1], { kind: 'guess', text: 'is that a very sad horse' })
        await sleep(500)
        const gots = film(`t${turn}-got-it-run`, board, 4200)
        for (const conn of guessers) {
          await sleep(650)
          play(conn, { kind: 'guess', text: word })
        }
        await gots
        await room
        await shot(`t${turn}-reveal-all-mine`)
      } else {
        const drawer = bots.get(f.drawer)!
        await shot(`t${turn}-choosing`)
        const toDraw = film(`t${turn}-choose-to-draw`, board, 2000)
        await sleep(300)
        play(drawer, { kind: 'pickWord', index: 0 })
        await toDraw
        await waitStep(turn, 'drawing')
        const mine = drawer.frame()
        const word = mine?.id === 'sketch' && mine.role === 'player' ? mine.word! : ''
        if (!passed && !last && turn > 0) {
          passed = true
          await botDraws(drawer, HOUSE.slice(0, 1))
          await shot(`t${turn}-drawing-before-pass`)
          const pass = film(`t${turn}-pass`, board, 2600)
          await sleep(300)
          play(drawer, { kind: 'pass' })
          await pass
          await shot(`t${turn}-reveal-pass`)
          continue
        }
        const drawing = botDraws(drawer)
        const live = film(`t${turn}-live-ink`, board, 1800)
        await drawing
        await live
        const miss = film(`t${turn}-my-miss`, phone, 2200, 90)
        await sleep(150)
        await typeGuess('barn')
        await miss
        play(guessers[0], { kind: 'guess', text: 'PANCAKE' })
        play(guessers[1], { kind: 'guess', text: 'is that a very sad horse' })
        await sleep(400)
        await shot(`t${turn}-guessing`)
        if (word.length >= 4) {
          const close = film(`t${turn}-my-close`, phone, 1900, 110)
          await sleep(150)
          await typeGuess(word.slice(0, -1))
          await close
        }
        const theirs = film(`t${turn}-their-got-it`, board, 1800)
        await sleep(250)
        play(guessers[0], { kind: 'guess', text: word })
        await theirs
        const right = film(`t${turn}-my-got-it`, phone, 1700, 90)
        const rightBoard = film(`t${turn}-my-got-it`, board, 1700)
        await sleep(200)
        await typeGuess(word)
        await right
        await rightBoard
        await shot(`t${turn}-got-it`)
        if (!bored) {
          bored = true
          const wait = film(`t${turn}-waiting-room`, phone, 3000, 120)
          await sleep(200)
          play(guessers[1], { kind: 'guess', text: word })
          await sleep(500)
          play(guessers[2], { kind: 'guess', text: 'tent' })
          await sleep(500)
          play(guessers[3], { kind: 'guess', text: 'a very tall dog' })
          await wait
          await sleep(1800)
          await shot(`t${turn}-waiting-after-got-it`)
          const clock = board.locator('[data-review-id="sketch:clock"]')
          const shown = async () => Number(await clock.textContent({ timeout: 500 }).catch(() => '')) || 0
          for (const t0 = performance.now(); performance.now() - t0 < 40_000 && (await shown()) > 6;) await sleep(100)
          await film(`t${turn}-last-seconds-to-reveal`, board, 9000, 300)
          await shot(`t${turn}-reveal-timeup`)
        } else {
          const end = film(last ? `t${turn}-last-reveal-to-results` : `t${turn}-reveal-all-to-next`, board, last ? 9500 : 9400, last ? 330 : 260)
          await sleep(300)
          for (const conn of guessers.slice(1)) {
            play(conn, { kind: 'guess', text: word })
            await sleep(350)
          }
          await sleep(700)
          await shot(`t${turn}-reveal-all`, ['Rick'])
          await end
        }
      }
    }
    await until((s) => s.minigame?.phase === 'results', 20_000).catch(() => {})
    await sleep(1500)
    await shot('results')
    const back = film('close-back-to-night', board, 3000)
    const backPhone = film('close-back-to-night', phone, 2000, 120)
    await sleep(400)
    act({ a: 'closeMinigame' })
    await back
    await backPhone
    await shot('night-after')
    for (const conn of bots.values()) conn.close()
  } else {
    for (const name of ['Ivy', 'Jax', 'Rex']) await joinPhone(name)
    const lobbyId = host.state()!.arrival!.id
    act({ a: 'closeArrival', arrivalId: lobbyId })
    await until((s) => !s.arrival)
    await sleep(400)
    const toReady = film('to-ready', board, 2600)
    const sim = spawn('node', ['tools/sim-ink.ts', flag('tick') ?? '600', url], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] })
    sim.stdout.on('data', (chunk: Buffer) => process.stdout.write(`    sim: ${chunk}`))
    const exited = new Promise<void>((done) => sim.on('exit', () => done()))
    try {
      await toReady
      await until((s) => s.minigame?.id === 'ink' && s.minigame.phase === 'ready', 15_000)
      await sleep(1200)
      await shot('lobby-crowded')
      await sleep(2500)
      await shot('lobby-settled')
      const start = film('start', board, 3000)
      await until((s) => s.minigame?.phase === 'playing', 90_000)
      await start
      const matchId = host.state()!.minigame!.matchId
      const ink = () => {
        const f = seen() as MinigameFrame | null
        return f?.id === 'ink' && f.role === 'board' && f.matchId === matchId ? f : null
      }
      const taken = new Map<string, number>()
      const filmed = new Set<string>()
      const FILMS: Record<string, number> = { choosing: 2600, clue: 4200, guess: 4600, peekWrite: 3000, choose: 2600 }
      let key = ''
      while (host.state()?.minigame) {
        const f = ink()
        if (!f) { await sleep(80); continue }
        const at = host.state()?.minigame?.phase === 'results' ? 'over' : f.step.at
        const now = `${at}:${f.turn}:${f.row}`
        if (now === key) { await sleep(80); continue }
        key = now
        if (at === 'over') {
          sim.kill('SIGKILL')
          await film('over', board, 3200)
          await shot('over')
          await sleep(1500)
          await shot('over-held')
          const back = film('close-back-to-night', board, 3600, 130)
          await sleep(400)
          act({ a: 'closeMinigame' })
          await back
          break
        }
        const kind = `${at}:${f.turn}`
        const had = taken.get(kind) ?? 0
        if (FILMS[at] && !filmed.has(at)) {
          filmed.add(at)
          await film(`${at}-${f.turn}`, board, FILMS[at], 140)
          await shot(`${at}-${f.turn}-row${f.row + 1}`)
          taken.set(kind, had + 1)
        } else if (had < 2 || f.row >= 4 && had < 4) {
          await sleep(900)
          await shot(`${at}-${f.turn}-row${f.row + 1}`)
          taken.set(kind, had + 1)
        }
      }
      await sleep(500)
      await shot('night-after')
    } finally {
      sim.kill('SIGKILL')
      await Promise.race([exited, sleep(3000)])
    }
  }

  eye.close()
  host.close()
} finally {
  await browser.close()
  await server.close()
  rmSync(dir, { recursive: true, force: true })
}

console.log(`\n  ${n} captures in ${out}`)
if (errors.length) {
  console.error(`\n  ${errors.length} page errors:\n${[...new Set(errors)].map((e) => `    ${e}`).join('\n')}`)
  process.exit(1)
}
