import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { build, type Plugin } from 'vite'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import type { HostAction, State } from '../../shared/protocol.ts'
import { answerAct } from '../../shared/answers.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const STAGE = join(ROOT, 'client', 'Stage.tsx')
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
if (args.includes('--help')) {
  console.log(`usage: node tools/qa/rig.ts [--board 1920x1080]
  times the board rig's measure (layout flushed first) and its header text walk per change, with twelve players
  prints, per scene, n, median, p95 and max in ms for each`)
  process.exit(0)
}
const [width, height] = (flag('board') ?? '1920x1080').split('x').map(Number)

const SOON = 'const soon = () => { frame ||= requestAnimationFrame(measure) }'
const HEADER = 'function header('

function timed(src: string) {
  for (const spot of [SOON, HEADER]) {
    const n = src.split(spot).length - 1
    if (n !== 1) throw new Error(`rig probe: expected one \`${spot}\` in client/Stage.tsx, found ${n}; update tools/qa/rig.ts to match Stage.tsx`)
  }
  return src
    .replace(SOON, 'const soon = () => { frame ||= requestAnimationFrame(() => { void document.body.offsetWidth; const t0 = performance.now(); measure(); ((window as any).__rigMs ||= []).push(performance.now() - t0) }) }')
    .replace(HEADER, 'function header(board: Element, marks: (Element | null)[], at: DOMRect): Box[] { const t0 = performance.now(); const boxes = walkHeader(board, marks, at); ((window as any).__walkMs ||= []).push(performance.now() - t0); return boxes }\nfunction walkHeader(')
}

const dir = mkdtempSync(join(tmpdir(), 'buzzer-rig-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1))

let probed = false
const probe: Plugin = {
  name: 'rig-probe',
  enforce: 'pre',
  transform(code, id) {
    if (id.split('?')[0] !== STAGE) return
    probed = true
    return timed(code)
  },
}
await build({ configFile: join(ROOT, 'vite.config.ts'), root: join(ROOT, 'client'), logLevel: 'error', plugins: [probe], build: { outDir: join(dir, 'dist'), emptyOutDir: true } })
if (!probed) throw new Error('rig probe: the build never loaded client/Stage.tsx')

const server = await startServer({ port: 0, tls: false, transcribe: null, distDir: join(dir, 'dist'), statePath: join(dir, 'state.json'), setlistDir: join(dir, 'setlists'), nightsDir: join(dir, 'nights') })
const url = `http://127.0.0.1:${server.port}`
const browser = await chromium.launch({ headless: true })
const bots = new Map<string, Conn>()
let host: Conn | undefined
try {
  const board = await (await browser.newContext({ viewport: { width, height } })).newPage()
  host = await connect(url, 'host')
  const h = host
  const act = (action: HostAction) => h.send({ t: 'host', action })
  const say = (name: string, data?: unknown) => h.send({ t: 'act', act: name, data })
  const until = (pred: (s: State) => boolean, ms = 8000) => h.waitFor(pred, ms)
  const names = ['Ada', 'Bo', 'Cy', 'Dee', 'Evelyn', 'Finn', 'Gus', 'Hana', 'Ivo', 'Jules', 'Kit', 'Lena']
  await board.goto(`${url}/board`)
  await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  await board.mouse.click(width / 2, height / 2)
  for (const name of names) {
    bots.set(name, await connect(url, 'player', name, `rig-${name.toLowerCase()}`))
    await sleep(100)
  }
  const idOf = (name: string) => h.state()!.players.find((p) => p.name === name)!.id
  const press = (name: string, offset: number) => {
    const conn = bots.get(name)!
    const { armedAt, attemptId } = h.state()!.round
    const at = Math.max(armedAt + offset, conn.now() + 20)
    void sleep(Math.max(0, at - conn.now())).then(() => conn.send({ t: 'buzz', at, attemptId }))
  }
  const opened = async () => {
    const s = await until((x) => x.round.phase === 'ARMED')
    await sleep(Math.max(0, s.round.armedAt - h.now()) + 80)
  }
  const stats = (ms: number[]) => {
    const sorted = [...ms].sort((x, y) => x - y)
    const q = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(2) : '-')
    return `n ${String(ms.length).padStart(3)} median ${q(0.5)} p95 ${q(0.95)} max ${q(1)}`
  }
  const take = async (scene: string) => {
    const got = await board.evaluate(() => {
      const w = window as unknown as { __rigMs?: number[]; __walkMs?: number[] }
      const all = { measure: w.__rigMs ?? [], walk: w.__walkMs ?? [] }
      w.__rigMs = []
      w.__walkMs = []
      return all
    })
    console.log(`${scene.padEnd(34)} measure: ${stats(got.measure)} | walk: ${stats(got.walk)}`)
  }
  console.log(`twelve players, board ${width}x${height}, times in ms`)
  act({ a: 'setValue', value: 400 })
  await sleep(800)
  await take('lobby to ready')

  for (let i = 0; i < 3; i++) {
    act({ a: 'arm' })
    await opened()
    say('whole', 'Which planet has the shortest day in the solar system?')
    for (const f of ['Which planet', 'Which planet has the shortest', 'Which planet has the shortest day in the solar system?']) { say('fragment', f); await sleep(250) }
    press(names[i], 200)
    press(names[i + 3], 260)
    await until((s) => s.round.phase === 'LOCKED')
    await sleep(600)
    act(i === 1 ? { a: 'wrong', neg: 200 } : { a: 'correct' })
    await sleep(2600)
    act({ a: 'next' })
    await sleep(500)
  }
  await take('three questions, 12 rows')

  act({ a: 'arm', kind: 'choice' })
  await opened()
  say('whole', 'Which planet has the shortest day?')
  say('openAnswers', { window: 0, choices: ['Mercury', 'Jupiter', 'Saturn', 'Neptune'] })
  say('closesAt', Math.round(h.now()) + 6000)
  await sleep(500)
  for (const [i, name] of names.entries()) { bots.get(name)!.send(answerAct(h.state()!.round, i % 4)); await sleep(150) }
  await sleep(4200)
  await take('choice countdown, 12 picks')
  act({ a: 'settleAnswers', truth: 1 })
  await sleep(4500)
  await take('choice reveal')
  act({ a: 'next' })
  await sleep(500)

  act({ a: 'openDuel', rule: 'vote' })
  await until((s) => !!s.duel)
  for (const [i, name] of names.entries()) { bots.get(name)!.send({ t: 'act', act: 'duelVote', data: idOf(names[(i + 1) % 3]) }); await sleep(120) }
  await sleep(800)
  await take('duel nominations, 12 votes')
  act({ a: 'closeDuel', playerIds: [idOf('Ada'), idOf('Bo')] })
  await sleep(2600)
  act({ a: 'arm' })
  await opened()
  await sleep(800)
  press('Ada', 100)
  await until((s) => s.round.phase === 'LOCKED')
  await sleep(600)
  act({ a: 'wrong', neg: 200 })
  await sleep(3600)
  await take('duel seated, armed, miss, rebound')
} finally {
  for (const bot of bots.values()) bot.close()
  host?.close()
  await browser.close()
  await server.close()
}
process.exit(0)
