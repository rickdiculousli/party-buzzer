import { fork } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { constants, setPriority, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { answerAct, type AnswerValue } from '../../shared/answers.ts'
import { LANDSLIDE_MS } from '../../shared/landslide.ts'
import { NAME_MS, nameSayAct } from '../../shared/name.ts'
import { decodeOrder, encodeOrder, orderRevealSteps, playerGotPlace } from '../../shared/order.ts'
import { decodePin, encodePin, pinDistanceKm } from '../../shared/pin.ts'
import { type HostAction, isPenalty, type State } from '../../shared/protocol.ts'
import { wallOf } from '../../shared/wall.ts'
import { VERDICT_NOTE_MS } from '../../client/board-cues.ts'
import type { Cue } from '../../client/sound.ts'
import { connect, type Conn } from '../conn.ts'
import { encodeWav } from './bench/audio.ts'
import { phonOf, shortTerm } from '../loudness-model.ts'
import { loadRules, type Result, type Status } from './bench/rules.ts'
import { closest, counted, name, order, pin, STORIES } from './bench/stories.ts'
import { type Check, judgeStory, type Mix, mixOf, readStory, type Story } from './bench/story.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const OUT = join(ROOT, '.qa/listen')
const RATE = 48_000
const ANSWER_FROM_MS = 1500, ANSWER_STEP_MS = 120
const TAIL_MS = 3500, MUSIC_BACK_MS = 2000
const LEAD_MS = 3500
const AT_ONCE = 8
const GPU = existsSync('/dev/dri/renderD128') && !process.argv.includes('--no-gpu')
const TAP_FRAMES = 4096
const WAKE_MS = 300, LOADED_MS = 1000
const SAME_CUE_MS = 1000
NAME_MS.window = 13_500
LANDSLIDE_MS.look = 3500
const LEVEL = { pass: 2, warn: 4 }
const BLOCK_MS = 300, LAGS_MS = [0, -40, 40], STOPS_MS = 250, TIME_UP_RINGS_MS = 1500
const LATE = { pass: 120, warn: 200 }

type Sight = { on: 'start' | 'end' | 'there'; of: string; plusMs?: number }
type Room = { host: Conn; players: Conn[]; board: Page; pauses: [from: number, to: number][]; before?: Tape; backAt?: number; over?: State }
type Run = {
  story: (s: State) => Story
  pack: string
  players: number
  sight?: Sight
  enter?: (room: Room) => Promise<void>
  play: (room: Room) => Promise<void>
  during?: (room: Room) => Promise<void>
  waitsOut?: true
}

const CHOICE = (options: string[], right: string) => `V: 200\nC: ${options.join(' | ')}\nWhich one is it?\nA: ${right}\n`
const CLOSEST = 'V: 200\nK: closest\nHow many steps are there?\nA: 1665\n'
const ROW = ['Nintendo', 'Betty White', 'Sliced bread', 'Chocolate chip cookies']
const ORDER = `V: 200\nK: order\nOldest first\n${ROW.map((item, i) => `O: ${item} = ${1900 + i}\n`).join('')}`
const LINK = 'V: 200\nK: link\nCrow | Eagles | Swift | Queen | Prince\nA: Music acts | musicians | singers | bands | artists\n'
const NAME = (items: string[]) => `V: 200\nK: name\nName one of them.\n${items.map((item) => `A: ${item}\n`).join('')}`
const PIN = 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n'
const PICTURE = 'V: 200\nK: reveal\nI: images/penguin.jpg\nWhat is this?\nA: Penguin\n'
const BUZZ = 'V: 200\nWhat is the capital of France?\nA: Paris\n'
const WORDS = ['Mercury', 'Venus', 'Earth', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Ceres', 'Eris', 'Haumea', 'Sedna']

const act = (room: Room, action: HostAction) => room.host.send({ t: 'host', action })
const open = (room: Room) => room.host.waitFor((s) => s.round.window !== undefined, 40_000)
const answering = (values: (s: State) => AnswerValue[]) => async (room: Room) => {
  const state = await open(room)
  await sleep(ANSWER_FROM_MS)
  for (const [i, value] of values(state).entries()) {
    room.players[i]!.send(answerAct(room.players[i]!.state()?.round, value))
    await sleep(ANSWER_STEP_MS)
  }
}
const saying = (words: string[]) => async (room: Room) => {
  await open(room)
  await sleep(ANSWER_FROM_MS)
  for (const [i, word] of words.entries()) {
    const who = room.players[i % room.players.length]!
    who.send(nameSayAct(who.state()?.round, i + 1, word))
    await sleep(450)
  }
}
const arranged = (rows: number[][]) => (s: State) => rows.map((row) => {
  const at = s.round.ordering!.items.map((item) => ROW.indexOf(item))
  return encodeOrder(at.map((place) => row.indexOf(place) + 1))
})
const buzzing = (verdict: 'correct' | 'wrong' | null) => async (room: Room) => {
  await room.host.waitFor((q) => q.round.phase === 'ARMED', 40_000)
  if (!verdict) return
  for (const player of verdict === 'correct' ? room.players.slice(0, 1) : room.players) {
    const armed = await room.host.waitFor((q) => q.round.phase === 'ARMED', 10_000)
    await sleep(1200)
    player.send({ t: 'buzz', at: player.now(), attemptId: armed.round.attemptId! })
    await room.host.waitFor((q) => q.round.phase === 'LOCKED')
    await sleep(1800)
    act(room, verdict === 'correct' ? { a: 'correct' } : { a: 'wrong', neg: 200 })
  }
}
const statements = Array.from({ length: 6 }, (_, i) => i % 2)
const climbing = async (room: Room) => {
  for (const [i, side] of statements.entries()) {
    await room.host.waitFor((s) => s.round.window === i && s.round.closesAt !== undefined, 40_000)
    await sleep(500)
    for (const [k, player] of room.players.entries()) player.send(answerAct(player.state()?.round, k ? side : 1 - side))
  }
}
const nextBlock = async (room: Room) => {
  act(room, { a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1 }, { game: 'tug', options: {}, count: 1 }] })
  const first = await room.host.waitFor((s) => s.arrival?.kind === 'introduction')
  act(room, { a: 'closeArrival', arrivalId: first.arrival!.id })
  await room.host.waitFor((s) => !s.arrival)
  act(room, { a: 'arm' })
}
const scoring = async (room: Room) => {
  await buzzing('correct')(room)
  await sleep(2000)
  act(room, { a: 'next' })
}
const scored = (s: State) => counted('One is counted and takes the lead', wallOf(s, { open: true, settled: true, retired: false, scoresStep: 'count' }).scores!)
const hold = (afterMs: number, forMs: number) => async (room: Room) => {
  await sleep(afterMs)
  act(room, { a: 'pause' })
  const from = (await room.host.waitFor((s) => s.pausedAt !== undefined)).pausedAt!
  await sleep(forMs)
  act(room, { a: 'resume' })
  await room.host.waitFor((s) => s.pausedAt === undefined)
  room.pauses.push([from, Date.now()])
}
const wake = async (board: Page) => {
  await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  do await board.mouse.click(640, 360)
  while (!(await board.evaluate(() => !!(window as unknown as { tape: { ac?: AudioContext } }).tape.ac)))
}
const reload = (afterMs: number) => async (room: Room) => {
  await sleep(afterMs)
  room.before = await tapeOf(room.board)
  await room.board.reload()
  await wake(room.board)
  room.backAt = Date.now() + WAKE_MS
}

const lit: Sight = { on: 'start', of: '.board__choice.is-right' }
const stopped: Sight = { on: 'end', of: '.closest__truth' }
const row: Sight = { on: 'there', of: '.order.is-done' }
const linked: Sight = { on: 'start', of: '.link-board__answer' }
const won: Sight = { on: 'start', of: '.name-foot__item.is-winner' }
const headline: Sight = { on: 'start', of: '.call__headline' }
const paidIn = (s: State) => Object.values(s.round.paid ?? {}).sort((a, b) => b - a)
const kmIn = (s: State) => Object.values(s.round.answers ?? {}).map((at) => pinDistanceKm(decodePin(at)!, decodePin(s.round.truth!)!)).sort((a, b) => a - b)
const pinTold = (s: State) => pin(kmIn(s), paidIn(s))
const orderTold = (s: State) => {
  const { answers = {}, ordering } = s.round, truth = s.round.truth!, steps = ordering!.steps ?? orderRevealSteps(truth, answers)
  const left = steps.map((_, i) => Object.values(answers).filter((a) => steps.slice(0, i + 1).flat().every((p) => playerGotPlace(decodeOrder(a)!, decodeOrder(truth)!, p))).length)
  return order('Two had the row', steps, left, left.at(-1)! > 0, paidIn(s))
}
const planted: Sight = { on: 'there', of: '.pin__canvas.is-planted' }
const [A, B, C, D] = [0, 1, 2, 3]

const INTERRUPTED: Check[] = ['home', 'landed', 'loudest', 'ending', 'peak']

const RUNS: Record<string, Run> = {
  'choice-won': { story: () => STORIES.choice.won!, pack: CHOICE(['Mars', 'Venus', 'Saturn', 'Jupiter'], 'Saturn'), players: 4, sight: lit, play: answering(() => [2, 0, 2, 2]) },
  'choice-one': { story: () => STORIES.choice.one!, pack: CHOICE(['True', 'False'], 'True'), players: 2, sight: lit, play: answering(() => [0, 1]) },
  'choice-nobody': { story: () => STORIES.choice.nobody!, pack: CHOICE(['Mars', 'Venus', 'Saturn', 'Jupiter'], 'Saturn'), players: 3, sight: lit, play: answering(() => [0, 1, 3]) },
  'closest-won': { story: (s) => closest(6, paidIn(s)), pack: CLOSEST, players: 6, sight: stopped, play: answering(() => [1700, 1200, 1500, 2100, 1650, 900]) },
  'closest-nobody': { story: () => STORIES.closest.nobody!, pack: CLOSEST, players: 2, sight: stopped, play: async (room) => { await open(room) } },
  'order-won': { story: orderTold, pack: ORDER, players: 4, sight: row, play: answering(arranged([[A, B, C, D], [A, B, C, D], [A, B, D, C], [B, A, C, D]])) },
  'order-nobody': { story: () => STORIES.order.nobody!, pack: ORDER, players: 2, sight: row, play: answering(arranged([[D, C, B, A], [B, C, D, A]])) },
  'link-won': { story: () => STORIES.link.won!, pack: LINK, players: 6, sight: linked, play: answering(() => ['bands', 'birds', 'singers', 'birds', 'artists', 'birds']) },
  'link-nobody': { story: () => STORIES.link.nobody!, pack: LINK, players: 6, sight: linked, play: answering(() => Array<string>(6).fill('birds')) },
  'name-few': { story: (s) => name('Two answers went unsaid', 3, 2, paidIn(s)), pack: NAME(WORDS.slice(0, 5)), players: 3, sight: won, play: saying(WORDS.slice(0, 3)) },
  'name-some': { story: (s) => name('Ten answers went unsaid', 2, 10, paidIn(s)), pack: NAME(WORDS), players: 2, sight: won, play: saying(WORDS.slice(0, 2)) },
  'name-all': { story: (s) => name('Every answer was said', 3, 0, paidIn(s)), pack: NAME(WORDS.slice(0, 3)), players: 3, sight: won, play: saying(WORDS.slice(0, 3)) },
  'pin-won': { story: pinTold, pack: PIN, players: 4, sight: planted, play: answering(() => [encodePin(17.4, -2.4), encodePin(12.6, -8), encodePin(15, 2), encodePin(34, -8)]) },
  'pin-close': { story: pinTold, pack: PIN, players: 6, sight: planted, play: answering(() => [0.2, 0.4, 0.6, 0.8, 1, 1.2].map((off) => encodePin(16.77 + off, -3))) },
  'pin-far': { story: pinTold, pack: PIN, players: 3, sight: planted, play: answering(() => [encodePin(-25, 134), encodePin(40.4, -100), encodePin(-34, -58)]) },
  'pin-nobody': { story: () => STORIES.pin.nobody!, pack: PIN, players: 2, sight: planted, play: async (room) => { await open(room) }, waitsOut: true },
  'shown-won': { story: () => STORIES.shown.won!, pack: BUZZ, players: 2, sight: { on: 'start', of: '.board__award', plusMs: VERDICT_NOTE_MS }, play: buzzing('correct') },
  'shown-late': { story: () => STORIES.shown.late!, pack: BUZZ, players: 2, sight: headline, play: buzzing(null) },
  'choice-won-paused': { story: () => STORIES.choice.won!, pack: CHOICE(['Mars', 'Venus', 'Saturn', 'Jupiter'], 'Saturn'), players: 4, sight: lit, play: answering(() => [2, 0, 2, 2]), during: hold(500, 2500) },
  'order-won-paused': { story: orderTold, pack: ORDER, players: 4, sight: row, play: answering(arranged([[A, B, C, D], [A, B, C, D], [A, B, D, C], [B, A, C, D]])), during: hold(1700, 2500) },
  'link-nobody-paused': { story: () => STORIES.link.nobody!, pack: LINK, players: 6, sight: linked, play: answering(() => Array<string>(6).fill('birds')), during: hold(300, 2500) },
  'shown-late-paused': { story: () => STORIES.shown.late!, pack: BUZZ, players: 2, sight: headline, play: buzzing(null), during: hold(200, 2500) },
  'order-won-reloaded': { story: orderTold, pack: ORDER, players: 4, sight: row, play: answering(arranged([[A, B, C, D], [A, B, C, D], [A, B, D, C], [B, A, C, D]])), during: reload(1700) },
  'closest-won-reloaded': { story: (s) => closest(6, paidIn(s)), pack: CLOSEST, players: 6, sight: stopped, play: answering(() => [1700, 1200, 1500, 2100, 1650, 900]), during: reload(500) },
  'closest-won-paused': { story: (s) => closest(6, paidIn(s)), pack: CLOSEST, players: 6, sight: stopped, play: answering(() => [1700, 1200, 1500, 2100, 1650, 900]), during: hold(1800, 2500) },
  'name-some-paused': { story: (s) => name('Ten answers went unsaid', 2, 10, paidIn(s)), pack: NAME(WORDS), players: 2, sight: won, play: saying(WORDS.slice(0, 2)), during: hold(400, 2500) },
  'shown-late-reloaded': { story: () => STORIES.shown.late!, pack: BUZZ, players: 2, sight: headline, play: buzzing(null), during: reload(850) },
  'choice-won-reloaded': { story: () => STORIES.choice.won!, pack: CHOICE(['Mars', 'Venus', 'Saturn', 'Jupiter'], 'Saturn'), players: 4, sight: lit, play: answering(() => [2, 0, 2, 2]), during: reload(100) },
  'name-nobody': { story: (s) => name('Nobody said one', 0, 12, paidIn(s)), pack: NAME(WORDS), players: 2, sight: { on: 'start', of: '.name-board__none', plusMs: -NAME_MS.nobodyAfter }, play: async (room) => { await open(room) } },
  'landslide-swept': { story: () => STORIES.landslide['swept-paid']!, pack: `K: landslide\n${statements.map((side, i) => `${side ? 'F' : 'T'}: Statement ${i}\n`).join('')}`, players: 4, play: climbing, waitsOut: true },
  'reveal-won': { story: () => STORIES.reveal.won!, pack: PICTURE, players: 2, sight: { on: 'start', of: '.board__award', plusMs: VERDICT_NOTE_MS }, play: buzzing('correct') },
  'reveal-late': { story: () => STORIES.reveal.late!, pack: PICTURE, players: 2, sight: headline, play: buzzing(null) },
  'scores-leader': { story: scored, pack: BUZZ, players: 2, sight: { on: 'there', of: '.fx-burst' }, enter: nextBlock, play: scoring },
  'shown-all-missed': { story: () => STORIES.shown.late!, pack: BUZZ, players: 2, sight: headline, play: buzzing('wrong'), waitsOut: true },
}

type Heard = { cue: Cue; at: number; asked: number; gain: number; rateScale: number; intoMs?: number }
type Seen = { on: Sight['on']; cls: string; at: number }
type Tape = { heard: Heard[]; seen: Seen[]; clock: [wall: number, audio: number]; from: number; left: Float32Array; right: Float32Array }

const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.at = 0; this.left = new Float32Array(${TAP_FRAMES}); this.right = new Float32Array(${TAP_FRAMES}) }
  process([input]) {
    if (!this.at) this.frame = currentFrame
    if (input[0]) { this.left.set(input[0], this.at); this.right.set(input[1] ?? input[0], this.at) }
    this.at += 128
    if (this.at === ${TAP_FRAMES}) {
      this.port.postMessage({ frame: this.frame, left: this.left, right: this.right })
      this.at = 0
      this.left.fill(0)
      this.right.fill(0)
    }
    return true
  }
})`

function record({ tap, rate }: { tap: string; rate: number }) {
  type Block = { frame: number; left: Float32Array; right: Float32Array }
  const w = window as unknown as { tape: { blocks: Block[]; heard: object[]; seen: object[]; ac?: BaseAudioContext } }
  const tape: typeof w.tape = (w.tape = { blocks: [], heard: [], seen: [] })
  const now = () => (tape.ac ? tape.ac.currentTime * 1000 : 0)
  const Context = window.AudioContext
  window.AudioContext = class extends Context { constructor() { super({ sampleRate: rate }) } }
  const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode, ...rest: number[]) => AudioNode
  AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode, ...rest: number[]) {
    if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      const ac = this.context, from = this
      tape.ac = ac
      void ac.audioWorklet.addModule(URL.createObjectURL(new Blob([tap], { type: 'text/javascript' }))).then(() => {
        const node = new AudioWorkletNode(ac, 'tap', { numberOfOutputs: 0 })
        node.port.onmessage = (e) => tape.blocks.push(e.data as Block)
        connect.call(from, node)
      })
    }
    return connect.call(this, to, ...rest)
  } as typeof AudioNode.prototype.connect
  addEventListener('cue', (e) => {
    const { cue, offsetMs = 0, gain = 1, rateScale = 1, intoMs } = (e as CustomEvent).detail
    tape.heard.push({ cue, at: now() + offsetMs, asked: now(), gain, rateScale, intoMs })
  })
  const note = (on: string, el: Element) => tape.seen.push({ on, cls: `.${[...el.classList].join('.')}`, at: now() })
  addEventListener('animationstart', (e) => e.pseudoElement || note('start', e.target as Element), true)
  addEventListener('animationend', (e) => e.pseudoElement || note('end', e.target as Element), true)
  new MutationObserver((changes) => {
    for (const c of changes) {
      if (c.type === 'attributes') note('there', c.target as Element)
      for (const n of c.addedNodes) if (n instanceof Element) for (const el of [n, ...n.querySelectorAll('[class]')]) note('there', el)
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
}

async function tapeOf(board: Page): Promise<Tape> {
  const got = await board.evaluate(() => {
    const { blocks, heard, seen, ac } = (window as unknown as { tape: { blocks: { frame: number; left: Float32Array; right: Float32Array }[]; heard: object[]; seen: object[]; ac?: AudioContext } }).tape
    if (!ac || !blocks.length) return { heard, seen, clock: [Date.now(), ac ? ac.currentTime * 1000 : 0], rate: 0, from: 0, left: '', right: '' }
    const first = blocks[0]!.frame, n = blocks.at(-1)!.frame + blocks[0]!.left.length - first
    const pack = (side: 'left' | 'right') => {
      const pcm = new Float32Array(n)
      for (const b of blocks) pcm.set(b[side], b.frame - first)
      const bytes = new Uint8Array(pcm.buffer)
      let text = ''
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return btoa(text)
    }
    return { heard, seen, clock: [Date.now(), ac.currentTime * 1000], rate: ac.sampleRate, from: (first / ac.sampleRate) * 1000, left: pack('left'), right: pack('right') }
  })
  if (got.rate && got.rate !== RATE) throw new Error(`the board played at ${got.rate} Hz, not ${RATE}`)
  const pcm = (text: string) => {
    const b = Buffer.from(text, 'base64')
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  }
  return { ...got, left: pcm(got.left), right: pcm(got.right) } as unknown as Tape
}

async function perform(run: Run, temp: string): Promise<{ tape: Tape; room: Room }> {
  mkdirSync(join(temp, 'packs'), { recursive: true })
  writeFileSync(join(temp, 'packs/one.txt'), run.pack)
  symlinkSync(join(ROOT, 'packs/images'), join(temp, 'packs/images'))
  const server = await startServer({ port: 0, tls: false, transcribe: null, statePath: join(temp, 'state.json'), setlistDir: join(temp, 'setlists'), nightsDir: join(temp, 'nights'), packDir: join(temp, 'packs'), distDir: join(ROOT, 'dist') })
  const url = `http://127.0.0.1:${server.port}`
  const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required', ...(GPU ? ['--enable-gpu', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] : [])] })
  const conns: Conn[] = []
  try {
    const board = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
    await board.addInitScript(record, { tap: TAP, rate: RATE })
    await board.goto(`${url}/board`)
    await wake(board)
    const host = await connect(url, 'host')
    conns.push(host)
    const players: Conn[] = []
    for (let i = 0; i < run.players; i++) players.push(await connect(url, 'player', `P${i + 1}`))
    conns.push(...players)
    await host.waitFor((s) => s.players.length >= run.players)
    const room: Room = { host, players, board, pauses: [] }
    host.send({ t: 'host', action: { a: 'setChoiceTime', sec: 5 } })
    host.send({ t: 'host', action: { a: 'setAutoplay', on: true, nextSec: 15, buzzSec: 5, reboundSec: 2, introSec: 5 } })
    if (run.enter) await run.enter(room)
    else {
      host.send({ t: 'act', act: 'selectPack', data: 'one.txt' })
      await host.waitFor((s) => s.reading?.pack === 'one.txt', 15_000)
      host.send({ t: 'act', act: 'read' })
    }
    await run.play(room)
    const over = room.over = await host.waitFor((s) => run.enter ? !!s.scoresBeat : s.round.settledAt !== undefined || (!!s.round.award && !isPenalty(s.round.award)) || s.round.answer !== undefined, 60_000)
    await run.during?.(room)
    await sleep(run.story(over).doneAt + TAIL_MS)
    return { tape: await tapeOf(board), room }
  } finally {
    for (const c of conns) c.close()
    await browser.close()
    await server.close()
  }
}

const COUNTDOWN = /^(tick|time-up|join|open|name-claim|link-card|stamp|leader|type|turn|deal)/
const names = (sight: string, cls: string) => sight.slice(1).split('.').every((c) => cls.split('.').includes(c))
const told = (id: string, status: Status, value: number, target: string, text: string): Result => ({ id, status, value, target, weight: 1, text: `${id}: ${text}` })
const off = (ms: number): Status => (Math.abs(ms) <= LATE.pass ? 'pass' : Math.abs(ms) <= LATE.warn ? 'warn' : 'fail')

const phonsOf = ({ left, right, fromMs }: Mix) => {
  const s = shortTerm(left, right, RATE)
  return (a: number, b: number) => {
    const at = (ms: number) => Math.max(0, Math.round((ms - fromMs + s.leadMs) / s.hopMs))
    return Math.max(0, ...Array.from(s.sone.slice(at(a), Math.max(at(a) + 1, at(b))), (v) => phonOf(v, RATE)))
  }
}

function levels(real: Story, recorded: Mix, stopped: [number, number][], fromMs: number): Result[] {
  const { quietPhon } = rules, live = phonsOf(recorded), endMs = recorded.fromMs + (recorded.left.length / RATE) * 1000, made = phonsOf(mixOf(real, recorded.fromMs, endMs))
  let worst = { by: 0, atMs: 0, live: 0 }
  for (let t = Math.ceil(fromMs / 100) * 100; t + BLOCK_MS <= endMs; t += 100) {
    if (stopped.some(([from, to]) => t + BLOCK_MS > from && t < to + BLOCK_MS)) continue
    const heard = live(t, t + BLOCK_MS), by = LAGS_MS.map((lag) => Math.round((Math.max(heard, quietPhon) - Math.max(made(t + lag, t + lag + BLOCK_MS), quietPhon)) * 10) / 10).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a))
    if (Math.abs(by) > Math.abs(worst.by)) worst = { by, atMs: t, live: Math.round(heard) }
  }
  const leak = Math.max(0, ...stopped.map(([from, to]) => live(Math.max(from + STOPS_MS, ...real.cues.filter((c) => c.cue === 'time-up').map((c) => (c.offsetMs ?? 0) + TIME_UP_RINGS_MS)), to - 50)))
  return [
    told('level', Math.abs(worst.by) <= LEVEL.pass ? 'pass' : Math.abs(worst.by) <= LEVEL.warn ? 'warn' : 'fail', worst.by, `within ${LEVEL.pass} phon`, `the recording is furthest from what was asked for at ${worst.atMs} ms: ${worst.live} phon, ${worst.by} from it`),
    ...(stopped.length ? [told('held', leak < quietPhon ? 'pass' : 'fail', Math.round(leak), `under ${quietPhon} phon`, `${Math.round(leak)} phon still plays while the game is paused`)] : []),
  ]
}

function judge(run: Run, tape: Tape, { pauses: onTheWall, before, backAt = 0, over }: Room): Result[] {
  const story = run.story(over!), { sight } = run, leadMs = run.enter ? LATE.pass : LEAD_MS, tailMs = run.enter ? MUSIC_BACK_MS : TAIL_MS
  const due = story.cues.map((c) => ({ ...c, at: c.offsetMs ?? 0 })).filter((c) => !COUNTDOWN.test(c.cue) || c.at > LATE.pass).sort((a, b) => a.at - b.at)
  const onTape = (wall: number) => wall - tape.clock[0] + tape.clock[1], pauses = onTheWall.map(([from, to]) => [onTape(from), onTape(to)] as const)
  const cut = (h: Heard) => pauses.some(([from]) => h.asked < from && h.at > from)
  const settledAt = over!.scoresBeat?.at ?? over!.round.settledAt, start = before ?? tape
  const lead = story.cues.filter((c) => (c.offsetMs ?? 0) >= 0).sort((a, b) => (a.offsetMs ?? 0) - (b.offsetMs ?? 0))[0]!
  const first = settledAt === undefined ? start.heard.find((h) => h.cue === lead.cue && h.at > (lead.cue === 'time-up' ? 0 : LEAD_MS)) : undefined
  if (settledAt === undefined && !first) return [told('played', 'fail', 0, 'every cue', `${lead.cue} never plays`)]
  const wall = settledAt ?? first!.at - (lead.offsetMs ?? 0) - start.clock[1] + start.clock[0], zero = onTape(wall)
  const held = (ms: number) => pauses.reduce((t, [from, to]) => (t > from ? t + to - from : t), zero + ms)
  const heard = tape.heard.filter((h) => !cut(h) && !h.intoMs && !h.cue.startsWith('pause-') && h.at >= zero - leadMs).sort((a, b) => a.at - b.at), rejoined = tape.heard.filter((h) => h.intoMs && !h.cue.startsWith('pause-')), left = heard.filter((h) => h.at >= zero - LATE.pass && (!COUNTDOWN.test(h.cue) || h.at > zero + LATE.pass))
  const lost: string[] = [], late: { cue: string; by: number }[] = []
  for (const d of due) {
    const at = held(d.at), i = left.reduce((best, h, k) => (h.cue === d.cue && Math.abs(h.at - at) < SAME_CUE_MS && (best < 0 || Math.abs(h.at - at) < Math.abs(left[best]!.at - at)) ? k : best), -1)
    if (i < 0 && wall + d.at < backAt) continue
    if (i < 0) lost.push(`${d.cue} at ${Math.round(d.at)} ms`)
    else late.push({ cue: d.cue, by: Math.round(left.splice(i, 1)[0]!.at - at) })
  }
  const worst = late.reduce((a, b) => (Math.abs(b.by) > Math.abs(a.by) ? b : a), { cue: '', by: 0 })
  const extra = left.map((h) => `${h.cue} at ${Math.round(h.at - zero)} ms`)
  const played = [
    told('played', extra.length || lost.length ? 'fail' : 'pass', lost.length + extra.length, '0', [lost.length ? `never heard: ${lost.join(', ')}` : '', extra.length ? `not in the story: ${extra.join(', ')}` : ''].filter(Boolean).join('; ') || 'the board plays the story, cue for cue'),
    told('on-time', off(worst.by), worst.by, `within ${LATE.pass} ms`, worst.cue ? `${worst.cue} is the furthest out, by ${worst.by} ms` : 'nothing was left to play'),
  ]
  const planned = held(story.answerAt) - zero, backMs = before ? backAt - WAKE_MS - wall : 0
  const saw = sight && tape.seen.find((s) => s.on === sight.on && names(sight.of, s.cls) && s.at > zero - 500)
  if (sight && !saw && !before) return [...played, told('shown', 'fail', 0, 'seen', `the answer (${sight.of}) never shows`)]
  const shownAt = before || !saw ? planned : saw.at + (sight!.plusMs ?? 0) - zero
  const cutAt = Math.max(0, Math.round(((zero - leadMs - tape.from) / 1000) * RATE)), end = Math.round(((held(story.doneAt) + tailMs - 200 - tape.from) / 1000) * RATE)
  const recorded: Mix = { left: tape.left.slice(cutAt, end), right: tape.right.slice(cutAt, end), fromMs: tape.from + (cutAt / RATE) * 1000 - zero }
  const real: Story = { ...story, cues: [...heard.filter((h) => !rejoined.some((r) => r.cue === h.cue && r.asked > h.at)), ...rejoined.map((h) => ({ ...h, at: h.asked - h.intoMs! }))].map((h) => ({ cue: h.cue, offsetMs: h.at - zero, gain: h.gain, rateScale: h.rateScale })), answerAt: Math.round(shownAt), doneAt: held(story.doneAt) - zero, holds: story.holds?.map(([from, to]) => [held(from) - zero, held(to) - zero]) }
  const answered = before && story.answerAt < backMs + WAKE_MS
  const joinedBy = rejoined.map((h) => Math.round(h.asked - h.intoMs! - zero - story.answerAt)).find((by) => Math.abs(by) <= LATE.warn)
  if (answered && joinedBy === undefined) return [...played, told('rejoined', 'fail', 0, 'heard', 'the board came back after the answer and its sound was not picked up: reload sooner')]
  const results = answered ? [told('rejoined', off(joinedBy!), joinedBy!, `within ${LATE.pass} ms`, `the answer's sound rejoins ${joinedBy} ms from its place`)] : judgeStory(rules, mixRules, real, readStory(rules, mixRules, real, recorded)).filter((r) => !(before || pauses.length) || INTERRUPTED.includes(r.id as Check))
  return [...played, ...(before || !sight ? [] : [told('shown', off(shownAt - planned), Math.round(shownAt - planned), `within ${LATE.pass} ms`, `the answer shows at ${Math.round(shownAt)} ms, planned for ${Math.round(planned)}`)]), ...levels(real, recorded, pauses.map(([from, to]) => [from - zero, to - zero]), Math.max(recorded.fromMs, 0, before ? backMs + LOADED_MS : 0, ...pauses.map(([, to]) => to - zero))), ...results]
}

type Verdict = { fails: boolean; text: string }

async function work(name: string, temp: string, rows: boolean): Promise<void> {
  const run = RUNS[name]!, { tape, room } = await perform(run, join(temp, name))
  setPriority(constants.priority.PRIORITY_LOW)
  process.send!('recorded')
  writeFileSync(join(OUT, `${name}.wav`), encodeWav({ rate: RATE, left: tape.left, right: tape.right }))
  const results = judge(run, tape, room), bad = results.filter((r) => r.status !== 'pass'), fails = bad.some((r) => r.status === 'fail')
  const verdict: Verdict = { fails, text: [`${fails ? 'FAIL' : bad.length ? 'WARN' : 'PASS'} ${name}: ${run.story(room.over!).about}`, ...(rows ? results : bad).map((r) => `    ${r.status.toUpperCase().padEnd(4)} ${r.text}`)].join('\n') }
  process.send!(verdict, () => process.exit())
}

const inItsOwnProcess = (name: string, temp: string, recorded: () => void) => new Promise<Verdict>((resolve, reject) => {
  const child = fork(fileURLToPath(import.meta.url), [name, ...process.argv.filter((a) => a.startsWith('--'))], { env: { ...process.env, LISTEN_TEMP: temp }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
  let said = ''
  child.stderr!.on('data', (text) => { said += text })
  child.on('message', (told: 'recorded' | Verdict) => (told === 'recorded' ? recorded() : resolve(told))).once('error', reject).once('close', () => reject(new Error(`${name} ended without a verdict\n${said}`)))
})

async function main(): Promise<void> {
  const argv = process.argv.slice(2), asked = argv.filter((a) => !a.startsWith('--'))
  const wanted = Object.entries(RUNS).filter(([name]) => !asked.length || asked.some((n) => name === n || name.startsWith(`${n}-`)))
    .sort(([, a], [, b]) => Number(!!b.waitsOut) - Number(!!a.waitsOut)).map(([name]) => name)
  if (!wanted.length) throw new Error(`no run ${asked.join(', ')}; runs: ${Object.keys(RUNS).join(', ')}`)
  mkdirSync(OUT, { recursive: true })
  const temp = mkdtempSync(join(tmpdir(), 'listen-'))
  const again: string[] = []
  let failed = 0
  try {
    const verdicts: Promise<void>[] = []
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let name = wanted.shift(); name; name = wanted.shift()) await new Promise<void>((recorded, reject) => {
        const verdict = inItsOwnProcess(name!, temp, recorded).then(({ fails, text }) => {
          if (fails) again.push(name!)
          console.log(fails ? `${text}\n    played again alone below` : text)
        })
        verdict.catch(reject)
        verdicts.push(verdict)
      })
    }))
    await Promise.all(verdicts)
    for (const name of again) {
      const { fails, text } = await inItsOwnProcess(name, join(temp, 'again'), () => {})
      if (fails) failed++
      console.log(text)
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  console.log(`${failed} failed; recordings in ${OUT}`)
  process.exit(failed ? 1 : 0)
}

const rules = loadRules().storyRules!, mixRules = loadRules().momentRules!
const temp = process.env.LISTEN_TEMP
await (temp ? work(process.argv[2]!, temp, process.argv.includes('--rows')) : main())
