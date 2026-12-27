import { fork, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { constants, setPriority, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from '@playwright/test'
import { CORE_CATALOG } from '../../client/audio/catalog.ts'
import { isOwnLevel } from '../../client/audio/spec.ts'
import { barOf, flatten } from '../../client/music.ts'
import { startServer } from '../../server/index.ts'
import { answerAct, type AnswerValue } from '../../shared/answers.ts'
import { POUR_CUES, semanticOf, type Cue } from '../../shared/choreography.ts'
import { LANDSLIDE_MS } from '../../shared/landslide.ts'
import { NAME_MS, nameSayAct } from '../../shared/name.ts'
import { decodeOrder, encodeOrder } from '../../shared/order.ts'
import { isPenalty } from '../../shared/protocol.ts'
import { connect, type Conn } from '../conn.ts'
import {
  MOMENT_RULES,
  RATE,
  encodeWav,
  load,
  mixStems,
  phonOf,
  phonOfSone,
  renderStereo,
  resample,
  runsOf,
  scalePcm,
  shortTerm,
  spreadOf,
  type Pcm,
  type Result,
  type Status,
  type Stem,
  type TrackEntry,
} from './dsp.ts'
import {
  FILM_NAMES,
  FILM_SCENES,
  LISTEN_RUNS,
  MUX_SCORES,
  WAKE_MS,
  kitTarget,
  swappedOrder,
  type ListenRun,
  type MuxScore,
  type Room,
  type Tape,
} from './scenarios.ts'
import { STORY_RULES, judgeStory, mixOf, readStory, type Check, type Mix, type Story } from './story.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const OUT = join(ROOT, '.qa/listen')
const TAIL_MS = 3500
const MUSIC_BACK_MS = 2000
const LEAD_MS = 3500
const AT_ONCE = 8
const GPU = existsSync('/dev/dri/renderD128') && !process.argv.includes('--no-gpu')
const TAP_FRAMES = 4096
const LOADED_MS = 1000
const SAME_CUE_MS = 1000
const LEVEL = { pass: 2, warn: 4 }
const BLOCK_MS = 300
const LAGS_MS = [0, -40, 40]
const STOPS_MS = 250
const TIME_UP_RINGS_MS = 1500
const LATE = { pass: 120, warn: 200 }
const INTERRUPTED: Check[] = ['home', 'landed', 'loudest', 'ending', 'peak']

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
  window.AudioContext = class extends Context {
    constructor() {
      super({ sampleRate: rate })
    }
  }
  const connectNode = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode, ...rest: number[]) => AudioNode
  AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode, ...rest: number[]) {
    if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      const ac = this.context
      const from = this
      tape.ac = ac
      void ac.audioWorklet.addModule(URL.createObjectURL(new Blob([tap], { type: 'text/javascript' }))).then(() => {
        const node = new AudioWorkletNode(ac, 'tap', { numberOfOutputs: 0 })
        node.port.onmessage = (e) => tape.blocks.push(e.data as Block)
        connectNode.call(from, node)
      })
    }
    return connectNode.call(this, to, ...rest)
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
      for (const n of c.addedNodes) {
        if (n instanceof Element) for (const el of [n, ...n.querySelectorAll('[class]')]) note('there', el)
      }
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
}

async function wakeBoard(board: Page): Promise<void> {
  await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  do await board.mouse.click(640, 360)
  while (!(await board.evaluate(() => !!(window as unknown as { tape: { ac?: AudioContext } }).tape.ac)))
}

async function tapeOf(board: Page): Promise<Tape> {
  const got = await board.evaluate(() => {
    const { blocks, heard, seen, ac } = (
      window as unknown as {
        tape: { blocks: { frame: number; left: Float32Array; right: Float32Array }[]; heard: object[]; seen: object[]; ac?: AudioContext }
      }
    ).tape
    if (!ac || !blocks.length) {
      return { heard, seen, clock: [Date.now(), ac ? ac.currentTime * 1000 : 0], rate: 0, from: 0, left: '', right: '' }
    }
    const first = blocks[0]!.frame
    const n = blocks.at(-1)!.frame + blocks[0]!.left.length - first
    const pack = (side: 'left' | 'right') => {
      const pcm = new Float32Array(n)
      for (const b of blocks) pcm.set(b[side], b.frame - first)
      const bytes = new Uint8Array(pcm.buffer)
      let text = ''
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return btoa(text)
    }
    return {
      heard,
      seen,
      clock: [Date.now(), ac.currentTime * 1000],
      rate: ac.sampleRate,
      from: (first / ac.sampleRate) * 1000,
      left: pack('left'),
      right: pack('right'),
    }
  })
  if (got.rate && got.rate !== RATE) throw new Error(`the board played at ${got.rate} Hz, not ${RATE}`)
  const pcm = (text: string) => {
    const b = Buffer.from(text, 'base64')
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  }
  return { ...got, left: pcm(got.left), right: pcm(got.right) } as unknown as Tape
}

async function performListen(run: ListenRun, temp: string): Promise<{ tape: Tape; room: Room }> {
  NAME_MS.window = 13_500
  LANDSLIDE_MS.look = 3500
  mkdirSync(join(temp, 'packs'), { recursive: true })
  writeFileSync(join(temp, 'packs/one.txt'), run.pack)
  symlinkSync(join(ROOT, 'packs/images'), join(temp, 'packs/images'))
  const server = await startServer({
    port: 0,
    tls: false,
    transcribe: null,
    statePath: join(temp, 'state.json'),
    setlistDir: join(temp, 'setlists'),
    nightsDir: join(temp, 'nights'),
    packDir: join(temp, 'packs'),
    distDir: join(ROOT, 'dist'),
  })
  const url = `http://127.0.0.1:${server.port}`
  const browser = await chromium.launch({
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', ...(GPU ? ['--enable-gpu', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] : [])],
  })
  const conns: Conn[] = []
  try {
    const board = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
    await board.addInitScript(record, { tap: TAP, rate: RATE })
    await board.goto(`${url}/board`)
    if (run.startCold) await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
    else await wakeBoard(board)
    const host = await connect(url, 'host')
    conns.push(host)
    const players: Conn[] = []
    for (let i = 0; i < run.players; i++) players.push(await connect(url, 'player', `P${i + 1}`))
    conns.push(...players)
    await host.waitFor((s) => s.players.length >= run.players)
    const room: Room = { host, players, board, pauses: [], wake: wakeBoard, tapeOf }
    host.send({ t: 'host', action: { a: 'setChoiceTime', sec: 5 } })
    host.send({ t: 'host', action: { a: 'setAutoplay', on: true, nextSec: 15, buzzSec: 5, reboundSec: 2, introSec: 5 } })
    if (run.enter) await run.enter(room)
    else {
      host.send({ t: 'act', act: 'selectPack', data: 'one.txt' })
      await host.waitFor((s) => s.reading?.pack === 'one.txt', 15_000)
      host.send({ t: 'act', act: 'read' })
    }
    await run.play(room)
    const over = (room.over = await host.waitFor(
      (s) =>
        run.enter
          ? !!s.scoresBeat
          : s.round.settledAt !== undefined || (!!s.round.award && !isPenalty(s.round.award)) || s.round.answer !== undefined,
      60_000,
    ))
    await run.during?.(room)
    await sleep(run.story(over).doneAt + TAIL_MS)
    return { tape: await tapeOf(board), room }
  } finally {
    for (const c of conns) c.close()
    await browser.close()
    await server.close()
  }
}

const isBackgroundCue = (cue: Cue) => {
  if (cue === 'type') return false
  const s = semanticOf(cue)
  return s === 'countdown' || s === 'ambient' || s === 'foley' || cue.startsWith('name-claim-') || cue.startsWith('link-card-')
}
const namesClass = (sight: string, cls: string) => sight.slice(1).split('.').every((c) => cls.split('.').includes(c))
const told = (id: string, status: Status, value: number, target: string, text: string): Result => ({
  id,
  status,
  value,
  target,
  weight: 1,
  text: `${id}: ${text}`,
})
const off = (ms: number): Status => (Math.abs(ms) <= LATE.pass ? 'pass' : Math.abs(ms) <= LATE.warn ? 'warn' : 'fail')

const phonsOf = ({ left, right, fromMs }: Mix) => {
  const s = shortTerm(left, right, RATE)
  return (a: number, b: number) => {
    const at = (ms: number) => Math.max(0, Math.round((ms - fromMs + s.leadMs) / s.hopMs))
    return Math.max(0, ...Array.from(s.sone.slice(at(a), Math.max(at(a) + 1, at(b))), (v) => phonOfSone(v, RATE)))
  }
}

function checkLevels(
  real: Story,
  recorded: Mix,
  stopped: [number, number][],
  fromMs: number,
  rawTape: Tape,
  zeroTapeMs: number,
): Result[] {
  const { quietPhon } = STORY_RULES
  const live = phonsOf(recorded)
  const endMs = recorded.fromMs + (recorded.left.length / RATE) * 1000
  const made = phonsOf(mixOf(real, recorded.fromMs, endMs))
  let worst = { by: 0, atMs: 0, live: 0 }
  for (let t = Math.ceil(fromMs / 100) * 100; t + BLOCK_MS <= endMs; t += 100) {
    if (stopped.some(([from, to]) => t + BLOCK_MS > from && t < to + BLOCK_MS)) continue
    const heard = live(t, t + BLOCK_MS)
    const by = LAGS_MS.map(
      (lag) => Math.round((Math.max(heard, quietPhon) - Math.max(made(t + lag, t + lag + BLOCK_MS), quietPhon)) * 10) / 10,
    ).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a))
    if (Math.abs(by) > Math.abs(worst.by)) worst = { by, atMs: t, live: Math.round(heard) }
  }
  let leak = 0
  if (stopped.length) {
    const tapePhons = phonsOf({ left: rawTape.left, right: rawTape.right, fromMs: rawTape.from - zeroTapeMs })
    leak = Math.max(
      0,
      ...stopped.map(([from, to]) =>
        tapePhons(
          Math.max(
            from + STOPS_MS,
            ...real.cues.filter((c) => c.cue === 'time-up').map((c) => (c.offsetMs ?? 0) + TIME_UP_RINGS_MS),
          ),
          to - 50,
        ),
      ),
    )
  }
  return [
    told(
      'level',
      Math.abs(worst.by) <= LEVEL.pass ? 'pass' : Math.abs(worst.by) <= LEVEL.warn ? 'warn' : 'fail',
      worst.by,
      `within ${LEVEL.pass} phon`,
      `the recording is furthest from what was asked for at ${worst.atMs} ms: ${worst.live} phon, ${worst.by} from it`,
    ),
    ...(stopped.length
      ? [
          told(
            'held',
            leak < quietPhon ? 'pass' : 'fail',
            Math.round(leak),
            `under ${quietPhon} phon`,
            `${Math.round(leak)} phon still plays while the game is paused`,
          ),
        ]
      : []),
  ]
}

function judgeListen(run: ListenRun, tape: Tape, { pauses: onTheWall, before, backAt = 0, over }: Room): Result[] {
  const story = run.story(over!)
  const { sight } = run
  const leadMs = run.enter || run.tightLead ? LATE.pass : LEAD_MS
  const tailMs = run.enter ? MUSIC_BACK_MS : TAIL_MS
  const due = story.cues
    .map((c) => ({ ...c, at: c.offsetMs ?? 0 }))
    .filter((c) => !isBackgroundCue(c.cue) || c.at > LATE.pass)
    .sort((a, b) => a.at - b.at)
  const onTape = (wall: number) => wall - tape.clock[0] + tape.clock[1]
  const pauses = onTheWall.map(([from, to]) => [onTape(from), onTape(to)] as const)
  const cut = (h: Tape['heard'][number]) => pauses.some(([from]) => h.asked < from && h.at > from)
  const settledAt = over!.scoresBeat?.at ?? over!.round.settledAt
  const start = before ?? tape
  const lead = story.cues.filter((c) => (c.offsetMs ?? 0) >= 0).sort((a, b) => (a.offsetMs ?? 0) - (b.offsetMs ?? 0))[0]!
  const first =
    settledAt === undefined
      ? start.heard.find((h) => h.cue === lead.cue && h.at > (lead.cue === 'time-up' ? 0 : LEAD_MS))
      : undefined
  if (settledAt === undefined && !first) return [told('played', 'fail', 0, 'every cue', `${lead.cue} never plays`)]
  const wall = settledAt ?? first!.at - (lead.offsetMs ?? 0) - start.clock[1] + start.clock[0]
  const zero = onTape(wall)
  const postPauses = pauses.filter(([from]) => from > zero - 50)
  const held = (ms: number) => postPauses.reduce((t, [from, to]) => (t > from ? t + to - from : t), zero + ms)
  const heard = tape.heard
    .filter((h) => !cut(h) && !h.intoMs && !h.cue.startsWith('pause-') && h.at >= zero - leadMs)
    .sort((a, b) => a.at - b.at)
  const rejoined = tape.heard.filter((h) => h.intoMs && !h.cue.startsWith('pause-'))
  const left = heard.filter((h) => h.at >= zero - LATE.pass && (!isBackgroundCue(h.cue) || h.at > zero + LATE.pass))
  const lost: string[] = []
  const late: { cue: string; by: number }[] = []
  for (const d of due) {
    const at = held(d.at)
    const i = left.reduce(
      (best, h, k) =>
        h.cue === d.cue && Math.abs(h.at - at) < SAME_CUE_MS && (best < 0 || Math.abs(h.at - at) < Math.abs(left[best]!.at - at))
          ? k
          : best,
      -1,
    )
    if (i < 0 && wall + d.at < backAt) continue
    if (i < 0) lost.push(`${d.cue} at ${Math.round(d.at)} ms`)
    else late.push({ cue: d.cue, by: Math.round(left.splice(i, 1)[0]!.at - at) })
  }
  const worst = late.reduce((a, b) => (Math.abs(b.by) > Math.abs(a.by) ? b : a), { cue: '', by: 0 })
  const extra = left.map((h) => `${h.cue} at ${Math.round(h.at - zero)} ms`)
  const played = [
    told(
      'played',
      extra.length || lost.length ? 'fail' : 'pass',
      lost.length + extra.length,
      '0',
      [lost.length ? `never heard: ${lost.join(', ')}` : '', extra.length ? `not in the story: ${extra.join(', ')}` : '']
        .filter(Boolean)
        .join('; ') || 'the board plays the story, cue for cue',
    ),
    told('on-time', off(worst.by), worst.by, `within ${LATE.pass} ms`, worst.cue ? `${worst.cue} is the furthest out, by ${worst.by} ms` : 'nothing was left to play'),
  ]
  const planned = held(story.answerAt) - zero
  const backMs = backAt ? backAt - WAKE_MS - wall : 0
  const saw = sight && tape.seen.find((s) => s.on === sight.on && namesClass(sight.of, s.cls) && s.at > zero - 500)
  if (sight && !saw && !before) return [...played, told('shown', 'fail', 0, 'seen', `the answer (${sight.of}) never shows`)]
  const shownAt = before || !saw ? planned : saw.at + (sight!.plusMs ?? 0) - zero
  const cutAt = Math.max(0, Math.round(((zero - leadMs - tape.from) / 1000) * RATE))
  const end = Math.round(((held(story.doneAt) + tailMs - 200 - tape.from) / 1000) * RATE)
  const recorded: Mix = { left: tape.left.slice(cutAt, end), right: tape.right.slice(cutAt, end), fromMs: tape.from + (cutAt / RATE) * 1000 - zero }
  const real: Story = {
    ...story,
    cues: [
      ...heard.filter((h) => !rejoined.some((r) => r.cue === h.cue && r.asked > h.at)),
      ...rejoined.map((h) => ({ ...h, at: h.asked - h.intoMs! })),
    ].map((h) => ({ cue: h.cue, offsetMs: h.at - zero, gain: h.gain, rateScale: h.rateScale })),
    answerAt: Math.round(shownAt),
    doneAt: held(story.doneAt) - zero,
    holds: story.holds?.map(([from, to]) => [held(from) - zero, held(to) - zero]),
  }
  const answered = before && story.answerAt < backMs + WAKE_MS
  const joinedBy = rejoined
    .map((h) => Math.round(h.asked - h.intoMs! - zero - story.answerAt))
    .find((by) => Math.abs(by) <= LATE.warn)
  if (answered && joinedBy === undefined) {
    return [...played, told('rejoined', 'fail', 0, 'heard', 'the board came back after the answer and its sound was not picked up: reload sooner')]
  }
  const interrupted = !!before || !!run.startCold || pauses.length > 0
  const results = answered
    ? [told('rejoined', off(joinedBy!), joinedBy!, `within ${LATE.pass} ms`, `the answer's sound rejoins ${joinedBy} ms from its place`)]
    : judgeStory(real, readStory(real, recorded)).filter((r) => !interrupted || INTERRUPTED.includes(r.id as Check))
  return [
    ...played,
    ...(before || !sight
      ? []
      : [
          told(
            'shown',
            off(shownAt - planned),
            Math.round(shownAt - planned),
            `within ${LATE.pass} ms`,
            `the answer shows at ${Math.round(shownAt)} ms, planned for ${Math.round(planned)}`,
          ),
        ]),
    ...checkLevels(
      real,
      recorded,
      pauses.map(([from, to]) => [from - zero, to - zero]),
      Math.max(recorded.fromMs, 0, backAt ? backMs + LOADED_MS : 0, ...pauses.map(([, to]) => to - zero)),
      tape,
      zero,
    ),
    ...results,
  ]
}

type Verdict = { fails: boolean; text: string }

async function listenWorker(name: string, temp: string, rows: boolean): Promise<void> {
  const run = LISTEN_RUNS[name]!
  const { tape, room } = await performListen(run, join(temp, name))
  setPriority(constants.priority.PRIORITY_LOW)
  process.send!('recorded')
  writeFileSync(join(OUT, `${name}.wav`), encodeWav({ rate: RATE, left: tape.left, right: tape.right }))
  const results = judgeListen(run, tape, room)
  const bad = results.filter((r) => r.status !== 'pass')
  const fails = bad.some((r) => r.status === 'fail')
  const verdict: Verdict = {
    fails,
    text: [
      `${fails ? 'FAIL' : bad.length ? 'WARN' : 'PASS'} ${name}: ${run.story(room.over!).about}`,
      ...(rows ? results : bad).map((r) => `    ${r.status.toUpperCase().padEnd(4)} ${r.text}`),
    ].join('\n'),
  }
  process.send!(verdict, () => process.exit())
}

const inItsOwnProcess = (name: string, temp: string, recorded: () => void) =>
  new Promise<Verdict>((ok, no) => {
    const child = fork(
      fileURLToPath(import.meta.url),
      ['--listen', name, ...process.argv.filter((a) => a.startsWith('--') && a !== '--listen')],
      { env: { ...process.env, LISTEN_TEMP: temp }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] },
    )
    let said = ''
    child.stderr!.on('data', (text) => { said += text })
    child
      .on('message', (msg: 'recorded' | Verdict) => (msg === 'recorded' ? recorded() : ok(msg)))
      .once('error', no)
      .once('close', () => no(new Error(`${name} ended without a verdict\n${said}`)))
  })

async function runListen(argv: string[]): Promise<void> {
  const asked = argv.filter((a) => !a.startsWith('--'))
  const wanted = Object.entries(LISTEN_RUNS)
    .filter(([name]) => !asked.length || asked.some((n) => name === n || name.startsWith(`${n}-`)))
    .sort(([, a], [, b]) => Number(!!b.waitsOut) - Number(!!a.waitsOut))
    .map(([name]) => name)
  if (!wanted.length) throw new Error(`no run ${asked.join(', ')}; runs: ${Object.keys(LISTEN_RUNS).join(', ')}`)
  mkdirSync(OUT, { recursive: true })
  const temp = mkdtempSync(join(tmpdir(), 'listen-'))
  const again: string[] = []
  let failed = 0
  try {
    const verdicts: Promise<void>[] = []
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let name = wanted.shift(); name; name = wanted.shift()) {
          await new Promise<void>((recorded, reject) => {
            const verdict = inItsOwnProcess(name!, temp, recorded).then(({ fails, text }) => {
              if (fails) again.push(name!)
              console.log(fails ? `${text}\n    played again alone below` : text)
            })
            verdict.catch(reject)
            verdicts.push(verdict)
          })
        }
      }),
    )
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

const STAMP = { bits: 24, px: 8 }

const stampClock = ({ bits, px }: typeof STAMP) => {
  const strip = document.createElement('canvas')
  strip.width = bits * px
  strip.height = px
  strip.style.cssText = `position:fixed;left:0;bottom:0;width:${bits * px}px;height:${px}px;z-index:2147483647;pointer-events:none`
  const ctx = strip.getContext('2d')!
  const tick = () => {
    if (!strip.isConnected && document.body) document.body.append(strip)
    const now = Date.now() % 2 ** bits
    for (let i = 0; i < bits; i++) {
      ctx.fillStyle = Math.floor(now / 2 ** i) % 2 ? '#fff' : '#000'
      ctx.fillRect(i * px, 0, px, px)
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

function readStamps(dir: string, frames: { t: number; file: string }[]): void {
  const { bits, px } = STAMP
  const raw = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', 'frames/%05d.jpg', '-vf', `crop=${bits * px}:${px}:0:ih-${px},scale=${bits}:1:flags=area,format=gray`, '-f', 'rawvideo', '-'],
    { cwd: dir, maxBuffer: 1 << 28 },
  ).stdout
  if (raw.length !== frames.length * bits) throw new Error(`read ${raw.length / bits} stamps from ${frames.length} frames`)
  const span = 2 ** bits
  for (const [i, f] of frames.entries()) {
    let stamp = 0
    for (let b = 0; b < bits; b++) if (raw[i * bits + b]! > 127) stamp += 2 ** b
    const late = (((f.t - stamp) % span) + span) % span
    if (late < 2000) f.t -= late
    if (i > 0) f.t = Math.max(f.t, frames[i - 1]!.t)
  }
}

async function filmScene(name: string, out: string): Promise<void> {
  const scene = FILM_SCENES[name]
  if (!scene) throw new Error(`no scene ${name}; have ${Object.keys(FILM_SCENES).join(', ')}`)
  const dir = join(out, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'frames'), { recursive: true })
  const temp = mkdtempSync(join(tmpdir(), 'audio-film-'))
  Object.assign(process.env, scene.drive?.env)
  const packs = join(temp, 'packs')
  mkdirSync(packs)
  if (scene.pack && !scene.pack.startsWith('@')) {
    writeFileSync(join(packs, 'film.txt'), scene.pack)
    symlinkSync(join(ROOT, 'packs/images'), join(packs, 'images'))
  }
  const own = scene.pack && !scene.pack.startsWith('@')
  const server = await startServer({
    port: 0,
    tls: false,
    transcribe: null,
    distDir: join(ROOT, 'dist'),
    statePath: join(temp, 'state.json'),
    setlistDir: join(temp, 'setlists'),
    nightsDir: join(temp, 'nights'),
    ...(own && { packDir: packs }),
  })
  const url = `http://127.0.0.1:${server.port}`
  const browser = await chromium.launch({ headless: true })
  const log: { at: number; what: string; detail?: unknown }[] = []
  const bots = new Map<string, Conn>()
  let child: ReturnType<typeof spawn> | undefined
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
    page.on('pageerror', (e) => log.push({ at: Date.now(), what: 'error', detail: e.message }))
    await page.exposeFunction('heardCue', (c: { at: number }) => log.push({ at: c.at, what: 'cue', detail: c }))
    await page.addInitScript(() =>
      addEventListener('cue', (e) => (window as unknown as { heardCue(c: object): void }).heardCue({ ...(e as CustomEvent).detail, at: Date.now() })),
    )
    await page.addInitScript(stampClock, STAMP)
    await page.goto(`${url}/board`)
    await page.waitForFunction(() => !/Connecting/.test(document.body.innerText))
    await page.mouse.click(640, 360)
    const host = await connect(url, 'host')
    const cdp = await page.context().newCDPSession(page)
    const frames: { t: number; file: string }[] = []
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = `frames/${String(frames.length).padStart(5, '0')}.jpg`
      writeFileSync(join(dir, file), Buffer.from(data, 'base64'))
      frames.push({ t: (metadata.timestamp ?? Date.now() / 1000) * 1000, file })
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    const roll = () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 })
    let start = Date.now()
    let zero = start
    if (scene.pack) {
      for (const n of FILM_NAMES) bots.set(n, await connect(url, 'player', n))
      await host.waitFor((s) => s.players.length >= FILM_NAMES.length)
      const pack = own ? 'film.txt' : scene.pack.slice(1)
      host.send({ t: 'act', act: 'selectPack', data: pack })
      await host.waitFor((s) => s.reading?.pack === pack, 15000)
      if (scene.buzzSec) host.send({ t: 'host', action: { a: 'setAutoplay', on: true, nextSec: 15, buzzSec: scene.buzzSec, reboundSec: 2, introSec: 5 } })
      host.send({ t: 'act', act: 'read' })
      await roll()
      const s = await host.waitFor((q) => q.round.window !== undefined || q.round.phase === 'ARMED', 40000)
      const opened = Date.now()
      log.push({ at: opened, what: 'window' })
      if (name.startsWith('order')) {
        const dealt = await host.waitFor((q) => !!q.round.ordering, 20000)
        const by = ['Nintendo', 'Betty White', 'Sliced bread', 'Chocolate chip cookies']
        const right = encodeOrder(dealt.round.ordering!.items.map((i) => by.indexOf(i) + 1))
        const none = encodeOrder([...decodeOrder(right)!].map((stamp) => 5 - stamp))
        scene.answers =
          name === 'order-none'
            ? () => FILM_NAMES.map((who, i): [string, number, AnswerValue] => [who, 8000 + i * 900, none])
            : name === 'order-near'
              ? () => [
                  ['Ada', 6900, swappedOrder(right, 1, 2)],
                  ['Bo', 8500, swappedOrder(right, 1, 2)],
                  ['Cy', 10000, swappedOrder(right, 1, 4)],
                  ['Di', 11500, swappedOrder(right, 2, 3)],
                  ['Ed', 12500, none],
                  ['Fen', 13500, swappedOrder(right, 3, 4)],
                ]
              : () => [
                  ['Ada', 6900, right],
                  ['Bo', 8500, swappedOrder(right, 1, 2)],
                  ['Cy', 10000, swappedOrder(right, 1, 4)],
                  ['Di', 12500, right],
                  ['Ed', 14000, swappedOrder(right, 2, 3)],
                  ['Fen', 15500, swappedOrder(right, 3, 4)],
                ]
      }
      for (const [who, ms, value] of scene.answers?.(s) ?? []) {
        void sleep(ms).then(() => {
          bots.get(who)!.send(answerAct(bots.get(who)!.state()?.round, value))
          log.push({ at: Date.now(), what: 'answer', detail: { who, value } })
        })
      }
      scene.says?.forEach((text, i) => {
        void sleep(1500 + i * 1500 + ((i * 7919) % 5) * 130).then(() => {
          const bot = bots.get(FILM_NAMES[[0, 1, 0, 2, 0, 1][i % 6]!])!
          bot.send(nameSayAct(bot.state()?.round, i + 1, text))
          log.push({ at: Date.now(), what: 'say', detail: text })
        })
      })
      zero = opened
      if (scene.from !== 'window') {
        const done = await host.waitFor((q) => q.round.truth !== undefined && q.round.settledAt !== undefined, 60000)
        zero = Date.now()
        log.push({ at: zero, what: 'settled', detail: { settledAt: done.round.settledAt } })
      }
      start = zero - (scene.leadMs ?? 0)
      await sleep(scene.forMs)
    } else if (scene.drive) {
      await roll()
      start = zero = Date.now()
      child = spawn(
        process.execPath,
        [scene.drive.tool, ...scene.drive.args, ...(scene.drive.tool.includes('probe') ? [] : [url])],
        { cwd: ROOT, env: { ...process.env, URL: url }, stdio: ['ignore', 'pipe', 'pipe'] },
      )
      for (const pipe of [child.stdout!, child.stderr!]) pipe.on('data', (d) => log.push({ at: Date.now(), what: 'drive', detail: String(d).trim() }))
      if (scene.from === 'results') {
        await host.waitFor((q) => q.minigame?.phase === 'results', 600_000)
        zero = Date.now()
        start = zero - (scene.leadMs ?? 0)
      }
      await sleep(scene.forMs)
    }
    await cdp.send('Page.stopScreencast')
    const end = Date.now()
    readStamps(dir, frames)
    const kept = frames.filter((f, i) => f.t <= end && (frames[i + 1]?.t ?? end) >= start)
    const list = kept.flatMap((f, i) => [
      `file '${f.file}'`,
      `duration ${(((kept[i + 1]?.t ?? end) - Math.max(f.t, start)) / 1000).toFixed(4)}`,
    ])
    writeFileSync(join(dir, 'frames.txt'), `${list.join('\n')}\n`)
    writeFileSync(
      join(dir, 'events.json'),
      JSON.stringify(
        {
          zeroMs: Math.round(zero - start),
          lengthMs: end - start,
          events: log.filter((e) => e.at >= start - 50).map((e) => ({ ...e, at: Math.round(e.at - start) })),
        },
        null,
        1,
      ),
    )
    await new Promise<void>((ok, no) =>
      spawn(
        'ffmpeg',
        ['-v', 'error', '-y', '-f', 'concat', '-i', 'frames.txt', '-vf', `crop=iw:ih-${STAMP.px}:0:0`, '-r', '60', '-c:v', 'libx264', '-crf', '20', '-preset', 'fast', '-pix_fmt', 'yuv420p', 'silent.mp4'],
        { cwd: dir, stdio: 'inherit' },
      ).on('exit', (c) => (c ? no(new Error(`ffmpeg ${c}`)) : ok())),
    )
    rmSync(join(dir, 'frames'), { recursive: true })
    console.log(`${name}: ${kept.length} frames over ${((end - start) / 1000).toFixed(1)} s -> ${join(dir, 'silent.mp4')}`)
  } finally {
    child?.kill('SIGINT')
    for (const b of bots.values()) b.close()
    await browser.close()
    await server.close()
    rmSync(temp, { recursive: true, force: true })
  }
}

type LoggedEvent = { at: number; what: string; detail?: { cue: string; offsetMs: number; rateScale: number; gain?: number } }
type MuxSound = { atMs: number; name: string; target?: string; rate: number; gain?: number }

function renderTensionRamp(fromMs: number, toMs: number, stopMs: number): Pcm {
  const barMs = barOf('tension') * 1000
  const entries: TrackEntry[] = []
  const span = Math.max(1, toMs - fromMs)
  for (let t = fromMs; t < stopMs; t += barMs) {
    const intensity = Math.min(1, Math.max(0, (t + barMs / 2 - fromMs) / span))
    const bar = renderStereo(flatten('tension', 1, intensity))
    entries.push({ pcm: bar, atMs: t - fromMs, stopMs: stopMs - fromMs, fadeMs: 120 })
  }
  return mixStems(entries, 0, Math.max(barMs, stopMs - fromMs + 400), RATE)
}

function runMux(work: string, wanted: string[], cliSwaps: Record<string, string> = {}): void {
  const levelled = new Map<string, Pcm>()
  const kitSound = (name: string, rate: number, targetName = name): Pcm => {
    const key = `${name}=>${targetName}`
    let base = levelled.get(key)
    if (!base) {
      const target = kitTarget(targetName)
      const raw = load(join(work, 'kits', `${name}.flac`))
      let gain = 0.1
      for (let i = 0; i < 6; i++) gain *= 10 ** ((target - phonOf(scalePcm(raw, gain))) / 20)
      base = scalePcm(raw, gain)
      levelled.set(key, base)
    }
    return rate === 1 ? base : { rate: base.rate, ...resample(base, rate) }
  }
  const gameSounds = new Map<string, Pcm>()
  const gameSound = (cue: string, rate: number): Pcm => {
    let base = gameSounds.get(cue)
    if (!base) {
      const entry = CORE_CATALOG.get(cue)
      if (!entry) throw new Error(`unknown cue "${cue}"`)
      base = { rate: RATE, ...renderStereo(entry.recipe) }
      gameSounds.set(cue, base)
    }
    return rate === 1 ? base : { rate: base.rate, ...resample(base, rate) }
  }

  const pourSet = new Set<string>(POUR_CUES)
  let broken = 0
  const judgeCut = (label: string, sounds: MuxSound[], fromKit: Set<MuxSound>): void => {
    const stems = sounds.map(
      (s): Stem => ({
        sound: s.target ?? s.name,
        atMs: s.atMs,
        leadMs: 0,
        gain: s.gain ?? 1,
        pcm: scalePcm(fromKit.has(s) ? kitSound(s.name, s.rate, s.target ?? s.name) : gameSound(s.name, s.rate), s.gain ?? 1),
      }),
    )
    const spread = spreadOf(MOMENT_RULES, stems.filter((s) => !pourSet.has(s.sound)))
    if (!spread) return
    const runs = runsOf(
      MOMENT_RULES,
      stems.filter((s) => {
        const e = CORE_CATALOG.get(s.sound)
        return !e || !isOwnLevel(e.spec)
      }),
    ).filter((r) => r.overPhon > MOMENT_RULES.run.over.pass)
    const bad = spread.apartPhon > MOMENT_RULES.spread.pass || runs.length > 0
    if (bad) broken++
    console.log(
      `${bad ? '✗' : ' '} ${label}: ${sounds.map((s, i) => `${s.name} ${phonOf(stems[i]!.pcm).toFixed(0)}`).join(', ')}; loudest ${spread.loudest} ${spread.loudestPhon}, quietest ${spread.quietest} ${spread.quietestPhon}, ${spread.apartPhon} apart (most ${MOMENT_RULES.spread.pass})${runs.map((r) => `; ${r.count} ${r.sound} together are ${r.overPhon} over one`).join('')}`,
    )
  }

  for (const name of wanted.length ? wanted : Object.keys(MUX_SCORES)) {
    const score: MuxScore = MUX_SCORES[name]!
    if (!score) throw new Error(`unknown score "${name}"; available: ${Object.keys(MUX_SCORES).join(', ')}`)
    const dir = join(work, 'film', score.film ?? name)
    if (!existsSync(join(dir, 'events.json'))) {
      console.log(`${name}: no film yet`)
      continue
    }
    const { zeroMs, events } = JSON.parse(readFileSync(join(dir, 'events.json'), 'utf8')) as { zeroMs: number; events: LoggedEvent[] }
    const cues: MuxSound[] = events
      .filter((e) => e.what === 'cue')
      .map((e) => ({ atMs: e.at + e.detail!.offsetMs - zeroMs, name: e.detail!.cue, rate: e.detail!.rateScale, gain: e.detail!.gain ?? 1 }))
      .sort((a, b) => a.atMs - b.atMs)
    const nth: Record<string, number> = {}
    const kept: MuxSound[] = []
    const added: MuxSound[] = [...(score.add ?? []).map(([atMs, sound, gain]) => ({ atMs, name: sound, rate: 1, gain }))]
    for (const c of cues) {
      const override = cliSwaps[c.name]
      const swap = override !== undefined
        ? override
        : score.swap[c.name] !== undefined
          ? score.swap[c.name]
          : existsSync(join(work, 'kits', `${c.name}.flac`))
            ? c.name
            : undefined
      if (score.mute?.some(([cue, at]) => cue === c.name && Math.abs(at - c.atMs) < 60)) continue
      if (swap === undefined) kept.push(c)
      else {
        const i = (nth[c.name] = (nth[c.name] ?? -1) + 1)
        const to = swap === null ? null : Array.isArray(swap) ? swap[Math.min(i, swap.length - 1)] : swap
        if (to === '=') kept.push(c)
        else if (to) {
          added.push({
            atMs: c.atMs + (score.shift?.[to] ?? 0),
            name: to,
            target: c.name,
            rate: score.rates?.[to]?.[i] ?? (score.keepRate ? c.rate : 1),
            gain: [score.gains?.[to] ?? 1].flat()[i] ?? [score.gains?.[to] ?? 1].flat().at(-1),
          })
        }
      }
    }
    const film = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(dir, 'silent.mp4')], { encoding: 'utf8' })
    const wholeSec = Number(film.stdout)
    const wholeMs = (wholeSec + 0.1) * 1000
    const buildMix = (list: MuxSound[], extra: MuxSound[]): Pcm => {
      const entries: TrackEntry[] = []
      if (score.bed) {
        const [from, to] = score.bed
        const heardFrom = Math.max(from, -zeroMs)
        const stop = score.bedStops ?? to
        if (stop > heardFrom) {
          entries.push({ pcm: renderTensionRamp(heardFrom, to, stop), atMs: heardFrom + zeroMs })
        }
      }
      for (const c of list) {
        if (c.atMs + zeroMs < 0) continue
        entries.push({ pcm: gameSound(c.name, c.rate), atMs: c.atMs + zeroMs, gain: c.gain ?? 1 })
      }
      for (const s of extra) {
        entries.push({ pcm: kitSound(s.name, s.rate, s.target ?? s.name), atMs: s.atMs + zeroMs, gain: s.gain ?? 1 })
      }
      return mixStems(entries, 0, wholeMs, RATE)
    }

    mkdirSync(join(work, 'samples'), { recursive: true })
    for (const [tag, pcm] of [
      ['new', buildMix(kept, added)],
      ['now', buildMix(cues, [])],
    ] as const) {
      const pieces = score.cuts.map(([from, to]) => ({ from: (from + zeroMs) / 1000, to: Math.min(wholeSec, (to + zeroMs) / 1000) }))
      const parts = pieces.map(({ from, to }) => {
        const startFrame = Math.max(0, Math.round(from * RATE))
        const length = Math.max(1, Math.round((to - from) * RATE))
        const edge = Math.round(0.04 * RATE)
        const sliceFade = (x: Float32Array) =>
          Float32Array.from({ length }, (_, i) => (x[startFrame + i] ?? 0) * Math.min(1, i / edge, (length - i) / edge))
        return { rate: RATE, left: sliceFade(pcm.left), right: sliceFade(pcm.right) }
      })
      const totalLen = parts.reduce((sum, p) => sum + p.left.length, 0)
      const left = new Float32Array(totalLen)
      const right = new Float32Array(totalLen)
      let at = 0
      for (const p of parts) {
        left.set(p.left, at)
        right.set(p.right, at)
        at += p.left.length
      }
      const out: Pcm = { rate: RATE, left, right }
      const wav = join(work, 'samples', `${name}-${tag}.wav`)
      const mp4 = join(work, 'samples', `${name}-${tag}.mp4`)
      writeFileSync(wav, encodeWav(out))
      const cuts = pieces.map(({ from, to }, i) => `[0:v]trim=${from}:${to},setpts=PTS-STARTPTS[v${i}]`).join(';')
      const made = spawnSync(
        'ffmpeg',
        [
          '-v', 'error', '-y', '-i', join(dir, 'silent.mp4'), '-i', wav,
          '-filter_complex', `${cuts};${pieces.map((_, i) => `[v${i}]`).join('')}concat=n=${pieces.length}:v=1[v]`,
          '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-crf', '21', '-preset', 'fast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', mp4,
        ],
        { encoding: 'utf8' },
      )
      if (made.status) throw new Error(made.stderr)
      const peak = out.left.reduce((m, v, i) => Math.max(m, Math.abs(v), Math.abs(out.right[i]!)), 0)
      console.log(`${name}-${tag}: ${(out.left.length / RATE).toFixed(1)} s, loudest ${phonOf(out)} phon, peak ${(20 * Math.log10(peak || 1e-6)).toFixed(1)} dB`)
    }
    const near = [...added, ...kept]
      .sort((a, b) => a.atMs - b.atMs)
      .filter((s) => score.cuts.some(([a, b]) => s.atMs >= a && s.atMs < b))
    writeFileSync(join(work, 'samples', `${name}.txt`), `${near.map((s) => `${Math.round(s.atMs)} ${s.name}`).join('\n')}\n`)
    if (!score.builds) {
      score.cuts.forEach(([a, b], i) => judgeCut(`${name} ${i + 1}`, near.filter((s) => s.atMs >= a && s.atMs < b), new Set(added)))
    }
    const partsDir = join(work, 'samples', 'parts')
    mkdirSync(partsDir, { recursive: true })
    const placed = score.cuts.flatMap(([from, to], i) => {
      const before = score.cuts.slice(0, i).reduce((sum, [a, b]) => sum + b - a, 0)
      return near
        .filter((s) => s.atMs >= from && s.atMs < to)
        .map((s) => {
          const at = (before + s.atMs - from) / 1000
          if (kept.includes(s)) return { at, cue: s.name, rateScale: s.rate, gain: s.gain }
          const file = resolve(partsDir, `${s.name}${s.rate === 1 ? '' : `@${s.rate.toFixed(3)}`}.wav`)
          writeFileSync(file, encodeWav(kitSound(s.name, s.rate, s.target ?? s.name)))
          return { at, file, as: s.target ?? s.name, gain: s.gain }
        })
    })
    writeFileSync(join(work, 'samples', `${name}.json`), JSON.stringify({ about: score.about, actions: placed }, null, 1))
  }
  if (broken) {
    console.log(`${broken} cuts break a loudness rule: adjust CueSpec tier/trim in client/audio/kits/ or gain in MUX_SCORES`)
    process.exitCode = 1
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const temp = process.env.LISTEN_TEMP
  if (temp) {
    const name = argv.find((a) => !a.startsWith('--'))!
    await listenWorker(name, temp, argv.includes('--rows'))
    return
  }
  if (argv[0] === '--listen') {
    await runListen(argv.slice(1))
    return
  }
  if (argv[0] === '--film') {
    const [out, ...names] = argv.slice(1)
    if (!out) {
      console.log(`usage: node tools/audio/runner.ts --film <out dir> [scene ...]\nscenes: ${Object.keys(FILM_SCENES).join(' ')}`)
      process.exit(1)
    }
    for (const name of names.length ? names : Object.keys(FILM_SCENES)) await filmScene(name, out)
    process.exit(0)
  }
  if (argv[0] === '--list') {
    console.log(`listen:\n  ${Object.keys(LISTEN_RUNS).join(', ')}`)
    console.log(`film:\n  ${Object.keys(FILM_SCENES).join(', ')}`)
    console.log(`mux:\n  ${Object.keys(MUX_SCORES).join(', ')}`)
    return
  }
  if (argv[0] === 'mux') {
    const rest = argv.slice(1)
    const cliSwaps: Record<string, string> = {}
    const pos: string[] = []
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--swap' && rest[i + 1]) {
        const [cue, cand] = rest[++i]!.split('=')
        if (cue && cand) cliSwaps[cue] = cand
      } else if (rest[i]!.startsWith('--swap=')) {
        const [cue, cand] = rest[i]!.slice(7).split('=')
        if (cue && cand) cliSwaps[cue] = cand
      } else {
        pos.push(rest[i]!)
      }
    }
    const [work, ...scores] = pos
    if (!work) {
      console.log(`usage: node tools/audio/runner.ts mux <work dir> [score ...] [--swap cue=candidate]\nscores: ${Object.keys(MUX_SCORES).join(' ')}`)
      process.exit(1)
    }
    runMux(work, scores, cliSwaps)
    return
  }
  console.log('usage:\n  node tools/audio/runner.ts --list\n  node tools/audio/runner.ts --listen [run ...] [--rows] [--no-gpu]\n  node tools/audio/runner.ts --film <out dir> [scene ...]\n  node tools/audio/runner.ts mux <work dir> [score ...] [--swap cue=candidate]')
  process.exit(1)
}

if (import.meta.main) await main()
