import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import type { HostAction, State } from '../../shared/protocol.ts'
import { answerAct } from '../../shared/answers.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const only = flag('only')?.split(',')
const out = resolve(flag('out') ?? join(ROOT, '.qa', 'tour'))
const [boardW, boardH] = (flag('board') ?? '1920x1080').split('x').map(Number)
const [phoneW, phoneH] = (flag('phone') ?? '390x844').split('x').map(Number)
const [hostW, hostH] = (flag('host') ?? '1280x800').split('x').map(Number)

if (args.includes('--help')) {
  console.log('usage: node tools/qa/tour.ts [--out dir] [--only stage,stage] [--board 1920x1080] [--phone 390x844] [--host 1280x800] [--no-build]')
  process.exit(0)
}

const dir = mkdtempSync(join(tmpdir(), 'buzzer-tour-'))
const built = !args.includes('--no-build')
if (built) execFileSync('npx', ['vite', 'build', '--outDir', join(dir, 'dist'), '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' })
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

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
  const boardCtx = await browser.newContext({ viewport: { width: boardW, height: boardH } })
  const phoneCtx = await browser.newContext({ viewport: { width: phoneW, height: phoneH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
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
  await boardCtx.addInitScript(count)
  await phoneCtx.addInitScript(count)
  const board = await boardCtx.newPage()
  const phone = await phoneCtx.newPage()
  const heard = { board: 0, phone: 0 }
  const voices = async () => {
    const read = (page: Page) => page.evaluate(() => (window as unknown as { __voices?: number }).__voices ?? 0)
    const now = { board: await read(board), phone: await read(phone) }
    const said = `voices started: board +${now.board - heard.board}, phone +${now.phone - heard.phone}`
    heard.board = now.board
    heard.phone = now.phone
    return said
  }
  const desk = await (await browser.newContext({ viewport: { width: hostW, height: hostH } })).newPage()
  for (const [name, page] of [['board', board], ['phone', phone], ['host', desk]] as const) {
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
  }

  let cut: (() => void) | undefined
  let down = false
  await phone.routeWebSocket(/\/ws$/, (ws) => {
    if (down) return void ws.close()
    const upstream = ws.connectToServer()
    cut = () => { void ws.close(); void upstream.close() }
  })

  const host = await connect(url, 'host')
  const act = (action: HostAction) => host.send({ t: 'host', action })
  const until = (pred: (s: State) => boolean, ms = 8000) => host.waitFor(pred, ms)
  const bots = new Map<string, Conn>()
  const join_ = async (...names: string[]) => {
    for (const name of names) {
      bots.set(name, await connect(url, 'player', name, `tour-${name.toLowerCase()}`))
      await sleep(260)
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

  const want = (stage: string) => !only || only.includes(stage)
  const shot = async (stage: string, pages: { board?: boolean; phone?: boolean; host?: boolean } = { board: true, phone: true }) => {
    const id = `${String(++n).padStart(2, '0')}-${stage}`
    if (pages.board) await board.screenshot({ path: join(out, `${id}.board.png`) })
    if (pages.phone) await phone.screenshot({ path: join(out, `${id}.phone.png`) })
    if (pages.host) await desk.screenshot({ path: join(out, `${id}.host.png`) })
    console.log(`  ${id}  (${await voices()})`)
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
    const cols = page === phone ? 8 : 4
    const sheet = await browser.newPage({ viewport: { width: 1920, height: 600 } })
    await sheet.setContent(`<body style="margin:0;background:#111;color:#eee;font:13px ui-monospace,monospace">
      <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px;padding:4px">
      ${frames.map((f) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${f.jpg}"><figcaption>t=${f.t}ms</figcaption></figure>`).join('')}
      </div></body>`)
    await sheet.screenshot({ path: join(out, `${id}.${page === phone ? 'phone' : 'board'}.film.png`), fullPage: true })
    await sheet.close()
    console.log(`  ${id}  (${frames.length} frames; ${await voices()})`)
  }

  await board.goto(`${url}/board`)
  await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  await board.mouse.click(boardW / 2, boardH / 2)
  await phone.goto(url)
  await desk.goto(`${url}/host`)
  await desk.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  await sleep(700)
  if (want('empty')) await shot('empty', { board: true, host: true })

  await phone.getByPlaceholder('Your name').fill('Rick')
  if (want('join')) await shot('join', { phone: true })
  act({ a: 'openLobby' })
  await phone.getByRole('button', { name: /join/i }).tap()
  await sleep(400)
  const lobbyFilm = want('lobby') ? film('lobby-joins', board, 2600) : Promise.resolve()
  await join_('Ada', 'Bo', 'Cy', 'Dee', 'Evelyn')
  await lobbyFilm
  const lobbyId = host.state()!.arrival!.id
  for (const name of ['Ada', 'Cy']) bots.get(name)!.send({ t: 'practiceBuzz', lobbyId })
  await sleep(200)
  if (want('lobby')) {
    const practice = film('lobby-practice', phone, 1200, 90)
    await sleep(150)
    await phone.locator('[data-review-id="phone:practice"]').tap()
    await practice
    await shot('lobby')
  }

  act({ a: 'closeArrival', arrivalId: lobbyId })
  act({ a: 'setValue', value: 400 })
  await until((s) => !s.arrival)
  await sleep(500)
  if (want('idle')) await shot('idle')

  const buzzer = phone.locator('[data-review-id="phone:buzzer"]')

  act({ a: 'arm' })
  if (want('open')) {
    const openFilm = film('open', phone, 900, 70)
    await opened()
    await openFilm
    await shot('open')
  } else await opened()

  press('Bo', 620)
  press('Ada', 640)
  press('Dee', 790)
  press('Cy', 1150)
  const raceBoard = want('race') ? film('race', board, 2600) : Promise.resolve()
  await sleep(700)
  await buzzer.tap()
  await sleep(120)
  if (want('race')) await phone.screenshot({ path: join(out, `${String(++n).padStart(2, '0')}-pressed.phone.png`) })
  await until((s) => s.round.phase === 'LOCKED')
  await raceBoard
  await sleep(300)
  if (want('race')) await shot('locked', { board: true, phone: true, host: true })

  act({ a: 'correct' })
  if (want('correct')) {
    await film('correct', board, 2400)
    await shot('correct')
  } else await sleep(1500)

  act({ a: 'next' })
  await sleep(300)
  act({ a: 'arm' })
  await opened()
  const mineFilm = want('mine') ? film('mine', phone, 1500, 80) : Promise.resolve()
  await sleep(150)
  await buzzer.tap()
  press('Evelyn', 480)
  press('Bo', 560)
  await until((s) => s.round.phase === 'LOCKED')
  await mineFilm
  await sleep(300)
  if (want('mine')) await shot('mine')

  act({ a: 'wrong', neg: 200 })
  if (want('wrong')) {
    await film('wrong', board, 2400)
    await shot('wrong')
  } else await sleep(1500)
  await opened().catch(() => {})
  await sleep(2400)
  if (want('wrong')) await shot('rebound')
  press('Evelyn', Math.max(0, host.now() - host.state()!.round.armedAt) + 80)
  await until((s) => s.round.phase === 'LOCKED')
  await sleep(300)
  if (want('wrong')) await shot('rebound-locked')
  act({ a: 'correct' })
  await sleep(1800)
  if (want('wrong')) await shot('rebound-correct')

  act({ a: 'next' })
  await sleep(300)
  act({ a: 'arm', kind: 'choice' })
  await opened()
  host.send({ t: 'act', act: 'fragment', data: 'Which planet has the shortest day?' })
  host.send({ t: 'act', act: 'openAnswers', data: { window: 0, choices: ['Mercury', 'Jupiter', 'Saturn', 'Neptune'] } })
  host.send({ t: 'act', act: 'closesAt', data: Math.round(host.now()) + 6500 })
  await sleep(900)
  if (want('choice')) await shot('choice-open')
  bots.get('Ada')!.send(answerAct(host.state()!.round, 1))
  bots.get('Bo')!.send(answerAct(host.state()!.round, 0))
  await sleep(2200)
  if (want('choice')) {
    await film('choice-last-seconds', board, 3300, 160)
    await shot('choice-closing')
  } else await sleep(3300)
  act({ a: 'settleAnswers', truth: 1 })
  await sleep(1600)
  if (want('choice')) await shot('choice-reveal')

  act({ a: 'next' })
  await sleep(300)
  if (want('reconnect')) {
    down = true
    cut?.()
    await sleep(900)
    await shot('reconnecting', { phone: true })
    act({ a: 'arm' })
    await opened()
    await sleep(300)
    await shot('reconnecting-open')
    down = false
    await phone.waitForFunction(() => !/Disconnected|Reconnecting/.test(document.body.innerText), null, { timeout: 15000 })
    await sleep(400)
    await shot('reconnected', { phone: true })
    act({ a: 'next' })
    await sleep(300)
  }

  if (want('finale')) {
    act({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1, value: 400 }] })
    const intro = await until((s) => s.arrival?.kind === 'introduction')
    await sleep(900)
    await shot('introduction')
    act({ a: 'closeArrival', arrivalId: intro.arrival!.id })
    await sleep(300)
    act({ a: 'arm' })
    await opened()
    press('Cy', 300)
    await until((s) => s.round.phase === 'LOCKED')
    act({ a: 'correct' })
    await sleep(1200)
    act({ a: 'next' })
    await film('finale', board, 14000, 700)
    await shot('finale')
  }

  for (const conn of bots.values()) conn.close()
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
