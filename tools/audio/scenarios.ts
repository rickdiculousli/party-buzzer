import { setTimeout as sleep } from 'node:timers/promises'
import type { Page } from '@playwright/test'
import { CORE_CATALOG } from '../../client/audio/catalog.ts'
import { targetPhon } from '../../client/audio/spec.ts'
import { answerAct, type AnswerValue } from '../../shared/answers.ts'
import { VERDICT_NOTE_MS, planMoment, type Cue } from '../../shared/choreography.ts'
import { NAME_MS, nameSayAct } from '../../shared/name.ts'
import { decodeOrder, encodeOrder, orderRevealSteps, playerGotPlace } from '../../shared/order.ts'
import { decodePin, encodePin, pinDistanceKm } from '../../shared/pin.ts'
import { isPenalty, type HostAction, type State } from '../../shared/protocol.ts'
import { wallOf } from '../../shared/wall.ts'
import type { Conn } from '../conn.ts'
import { STORIES, closest, counted, name, order, pin, storyOf } from './stories.ts'
import type { Story } from './story.ts'

export type Sight = { on: 'start' | 'end' | 'there'; of: string; plusMs?: number }

export type Tape = {
  heard: { cue: Cue; at: number; asked: number; gain: number; rateScale: number; intoMs?: number }[]
  seen: { on: Sight['on']; cls: string; at: number }[]
  clock: [wall: number, audio: number]
  from: number
  left: Float32Array
  right: Float32Array
}

export type Room = {
  host: Conn
  players: Conn[]
  board: Page
  pauses: [from: number, to: number][]
  before?: Tape
  backAt?: number
  over?: State
  wake: (board: Page) => Promise<void>
  tapeOf: (board: Page) => Promise<Tape>
}

export type ListenRun = {
  story: (s: State) => Story
  pack: string
  players: number
  sight?: Sight
  enter?: (room: Room) => Promise<void>
  play: (room: Room) => Promise<void>
  during?: (room: Room) => Promise<void>
  waitsOut?: true
  startCold?: true
  tightLead?: true
}

export const WAKE_MS = 300
const ANSWER_FROM_MS = 1500
const ANSWER_STEP_MS = 120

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

const arranged = (rows: number[][]) => (s: State) =>
  rows.map((row) => {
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

const overrideWhilePaused = async (room: Room) => {
  const armed = await room.host.waitFor((q) => q.round.phase === 'ARMED', 40_000)
  await sleep(1200)
  room.players[0]!.send({ t: 'buzz', at: room.players[0]!.now(), attemptId: armed.round.attemptId! })
  await room.host.waitFor((q) => q.round.phase === 'LOCKED')
  await sleep(1000)
  act(room, { a: 'wrong', neg: 200 })
  const wrongState = await room.host.waitFor((q) => q.round.penaltyAt !== undefined && q.desk?.undoId !== undefined)
  const undoId = wrongState.desk!.undoId!
  await sleep(250)
  act(room, { a: 'pause' })
  const from = (await room.host.waitFor((s) => s.pausedAt !== undefined)).pausedAt!
  await sleep(400)
  act(room, { a: 'overrideCorrect', undoId })
  await room.host.waitFor((s) => !!s.round.award && !isPenalty(s.round.award))
  await sleep(1500)
  act(room, { a: 'resume' })
  await room.host.waitFor((s) => s.pausedAt === undefined)
  room.pauses.push([from, Date.now()])
}

const spokenBuzz = async (room: Room) => {
  const armed = await room.host.waitFor((q) => q.round.phase === 'ARMED', 40_000)
  await sleep(1200)
  room.players[0]!.send({ t: 'buzz', at: room.players[0]!.now(), attemptId: armed.round.attemptId! })
  await room.host.waitFor((q) => q.round.phase === 'LOCKED')
  await sleep(1000)
  room.host.send({ t: 'act', act: 'spoken', data: { name: 'P1', transcript: 'I think the capital is Paris', hit: true } })
  act(room, { a: 'correct' })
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

const scored = (s: State) =>
  counted('One is counted and takes the lead', wallOf(s, { open: true, settled: true, retired: false, scoresStep: 'count' }).scores!)

const hold = (afterMs: number, forMs: number) => async (room: Room) => {
  await sleep(afterMs)
  act(room, { a: 'pause' })
  const from = (await room.host.waitFor((s) => s.pausedAt !== undefined)).pausedAt!
  await sleep(forMs)
  act(room, { a: 'resume' })
  await room.host.waitFor((s) => s.pausedAt === undefined)
  room.pauses.push([from, Date.now()])
}

const reload = (afterMs: number) => async (room: Room) => {
  await sleep(afterMs)
  room.before = await room.tapeOf(room.board)
  await room.board.reload()
  await room.wake(room.board)
  room.backAt = Date.now() + WAKE_MS
}

const unlockMidReveal = (afterMs: number) => async (room: Room) => {
  await sleep(afterMs)
  await room.wake(room.board)
  room.backAt = Date.now() + WAKE_MS
}

const lit: Sight = { on: 'start', of: '.board__choice.is-right' }
const stopped: Sight = { on: 'end', of: '.closest__truth' }
const row: Sight = { on: 'there', of: '.order.is-done' }
const linked: Sight = { on: 'start', of: '.link-board__answer' }
const won: Sight = { on: 'start', of: '.name-foot__item.is-winner' }
const headline: Sight = { on: 'start', of: '.call__headline' }
const planted: Sight = { on: 'there', of: '.pin__canvas.is-planted' }

const paidIn = (s: State) => Object.values(s.round.paid ?? {}).sort((a, b) => b - a)
const kmIn = (s: State) =>
  Object.values(s.round.answers ?? {})
    .map((at) => pinDistanceKm(decodePin(at)!, decodePin(s.round.truth!)!))
    .sort((a, b) => a - b)
const pinTold = (s: State) => pin(kmIn(s), paidIn(s))
const orderTold = (s: State) => {
  const { answers = {}, ordering } = s.round
  const truth = s.round.truth!
  const steps = ordering!.steps ?? orderRevealSteps(truth, answers)
  const left = steps.map(
    (_, i) =>
      Object.values(answers).filter((a) => steps.slice(0, i + 1).flat().every((p) => playerGotPlace(decodeOrder(a)!, decodeOrder(truth)!, p)))
        .length,
  )
  return order('Two had the row', steps, left, left.at(-1)! > 0, paidIn(s))
}

const [A, B, C, D] = [0, 1, 2, 3]

export const LISTEN_RUNS: Record<string, ListenRun> = {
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
  'override-paused': { story: () => STORIES.shown.won!, pack: BUZZ, players: 2, sight: { on: 'start', of: '.board__award', plusMs: VERDICT_NOTE_MS }, play: overrideWhilePaused, tightLead: true },
  'choice-cold-unlock': { story: () => STORIES.choice.won!, pack: CHOICE(['Mars', 'Venus', 'Saturn', 'Jupiter'], 'Saturn'), players: 4, sight: lit, play: answering(() => [2, 0, 2, 2]), during: unlockMidReveal(500), startCold: true },
  'spoken-paused': { story: (s) => storyOf(planMoment(s)!, { about: 'A spoken right answer paused mid-typing' }), pack: BUZZ, players: 2, sight: { on: 'start', of: '.board__award', plusMs: VERDICT_NOTE_MS }, play: spokenBuzz, during: hold(400, 2000), tightLead: true },
}

export const FILM_NAMES = ['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Fen']

export type FilmScene = {
  pack?: string
  drive?: { tool: string; args: string[]; env?: Record<string, string> }
  answers?: (s: State) => [string, number, AnswerValue][]
  says?: string[]
  buzzSec?: number
  leadMs?: number
  forMs: number
  from?: 'settled' | 'window' | 'results'
}

const NAMED = ['Texas', 'Ohio', 'Maine', 'Utah', 'Iowa', 'Nevada', 'Oregon', 'Florida', 'Texas', 'Alaska', 'Kansas', 'Idaho', 'Georgia', 'Vermont', 'Hawaii', 'Montana', 'Arizona', 'Virginia', 'Indiana', 'New York', 'Colorado', 'Delaware', 'Michigan', 'Illinois']
const PLANETS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']

export const swappedOrder = (code: number, a: number, b: number) => {
  const stamps = [...decodeOrder(code)!]
  const i = stamps.indexOf(a)
  const j = stamps.indexOf(b)
  stamps[i] = b
  stamps[j] = a
  return encodeOrder(stamps)
}

export const FILM_SCENES: Record<string, FilmScene> = {
  choice: { pack: 'V: 300\nC: Mars | Venus | Saturn | Jupiter\nWhich planet has the most known moons?\nA: Saturn\n', from: 'window', forMs: 29500, answers: () => [['Ada', 4200, 2], ['Bo', 7400, 3], ['Cy', 9100, 0], ['Di', 12600, 2], ['Fen', 16400, 2]] },
  closest: { pack: 'V: 200\nK: closest\nU: steps\nHow many steps are in the Eiffel Tower to the top?\nA: 1665\n', from: 'window', forMs: 24500, answers: () => [['Ada', 4900, 1700], ['Bo', 6300, 1200], ['Cy', 9700, 1500], ['Di', 11200, 2100], ['Ed', 13600, 1650], ['Fen', 15400, 900]] },
  order: { pack: 'V: 200\nK: order\nOldest first\nO: Nintendo = 1889\nO: Betty White = 1922\nO: Sliced bread = 1928\nO: Chocolate chip cookies = 1938\n', from: 'window', forMs: 28500 },
  link: { pack: 'V: 200\nK: link\nCrow | Eagles | Swift | Queen | Prince\nA: Music acts | musicians | singers | bands | artists\n', from: 'window', forMs: 40000, answers: () => [['Bo', 4500, 'birds'], ['Di', 14500, 'bands'], ['Ada', 23500, 'singers'], ['Ed', 31500, 'royalty'], ['Cy', 32200, 'music acts'], ['Fen', 33000, 'artists']] },
  name: { pack: '@name.txt', from: 'window', forMs: 50500, says: NAMED },
  'choice-none': { pack: 'V: 300\nC: Mars | Venus | Saturn | Jupiter\nWhich planet has the most known moons?\nA: Saturn\n', from: 'window', forMs: 19500, answers: () => [['Ada', 4200, 0], ['Bo', 5400, 3], ['Cy', 7100, 0], ['Di', 8600, 3], ['Ed', 10400, 1], ['Fen', 12400, 1]] },
  'closest-none': { pack: 'V: 200\nK: closest\nU: steps\nHow many steps are in the Eiffel Tower to the top?\nA: 1665\n', from: 'window', forMs: 33000 },
  'order-none': { pack: 'V: 200\nK: order\nOldest first\nO: Nintendo = 1889\nO: Betty White = 1922\nO: Sliced bread = 1928\nO: Chocolate chip cookies = 1938\n', from: 'window', forMs: 26000 },
  'link-none': { pack: 'V: 200\nK: link\nCrow | Eagles | Swift | Queen | Prince\nA: Music acts | musicians | singers | bands | artists\n', forMs: 6500, leadMs: 4200, answers: () => FILM_NAMES.map((who, i): [string, number, AnswerValue] => [who, 2000 + i * 400, 'birds']) },
  'name-full': { pack: `V: 200\nK: name\nName a planet in the Solar System.\n${PLANETS.map((p) => `A: ${p}\n`).join('')}`, forMs: 4500, leadMs: 4500, says: PLANETS },
  'name-none': { pack: `V: 200\nK: name\nName a planet in the Solar System.\n${PLANETS.map((p) => `A: ${p}\n`).join('')}`, from: 'window', forMs: 55000 },
  'order-near': { pack: 'V: 200\nK: order\nOldest first\nO: Nintendo = 1889\nO: Betty White = 1922\nO: Sliced bread = 1928\nO: Chocolate chip cookies = 1938\n', from: 'window', forMs: 26000 },
  'name-few': { pack: `V: 200\nK: name\nName a planet in the Solar System.\n${PLANETS.map((p) => `A: ${p}\n`).join('')}`, forMs: 4500, leadMs: 4500, says: PLANETS.slice(0, 6) },
  'buzz-late': { pack: 'V: 200\nWhat is the capital of Australia?\nA: Canberra\n', from: 'window', forMs: 11000, buzzSec: 6 },
  'pin-none': { pack: 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n', forMs: 6500, leadMs: 5000 },
  pin: { pack: 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n', forMs: 8000, leadMs: 1200, answers: () => [['Ada', 900, encodePin(17.4, -2.4)], ['Bo', 1300, encodePin(-25, 134)], ['Cy', 1700, encodePin(12.6, -8)], ['Di', 2200, encodePin(15, 2)], ['Ed', 2600, encodePin(40.4, -3.7)], ['Fen', 3100, encodePin(9, 7)]] },
  'pin-one': { pack: 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n', forMs: 8000, leadMs: 1200, answers: () => [['Ada', 900, encodePin(17.4, -2.4)]] },
  countdown: { pack: 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n', from: 'window', forMs: 26500, answers: () => [['Ada', 5200, encodePin(17.4, -2.4)], ['Bo', 9300, encodePin(-25, 134)], ['Cy', 13700, encodePin(12.6, -8)], ['Di', 17200, encodePin(15, 2)]] },
  reveal: { pack: 'V: 200\nK: reveal\nI: images/penguin.jpg\nWhat is this?\nA: Penguin\n', from: 'window', forMs: 12000 },
  duel: { drive: { tool: 'tools/probe.ts', args: ['join:Bo,Cy,Dee,Eve,Fen,Gus', 'wait:1500', 'duel:vote', 'wait:1500', 'vote:Cy=Bo,Dee=Bo', 'wait:900', 'vote:Gus=Fen', 'wait:900', 'vote:Eve=Fen', 'wait:1200', 'seat', 'wait:3000', 'arm', 'buzz:Fen@700', 'wait:2500', 'correct', 'wait:3500'] }, forMs: 19000 },
  ink: { drive: { tool: 'tools/sim-ink.ts', args: ['1100'], env: { INK_SAMPLE: '1' } }, forMs: 170000 },
  poker: { drive: { tool: 'tools/sim-poker.ts', args: ['120'] }, from: 'results', leadMs: 4500, forMs: 5500 },
  sketch: { drive: { tool: 'tools/sim-sketch.ts', args: ['700'] }, forMs: 110000 },
}

export type MuxScore = {
  about: string
  film?: string
  cuts: [fromMs: number, toMs: number][]
  swap: Record<string, string | (string | null)[] | null>
  add?: [atMs: number, sound: string, gain?: number][]
  shift?: Record<string, number>
  keepRate?: boolean
  gains?: Record<string, number | number[]>
  rates?: Record<string, number[]>
  mute?: [cue: string, atMs: number][]
  bed?: [fromMs: number, toMs: number]
  bedStops?: number
  builds?: boolean
}

export function kitTarget(name: string): number {
  const entry = CORE_CATALOG.get(name)
  if (!entry) throw new Error(`${name} has no CueSpec in client/audio/kits/`)
  return targetPhon(entry.spec)
}

export const MUX_SCORES: Record<string, MuxScore> = {
  choice: { about: 'The clock runs out, the wrong lamps go off, the right one is home and the winners get the encore.', cuts: [[14300, 28800]], swap: {}, bed: [304, 20304], builds: true },
  closest: { about: 'Six guesses are plucked along the wire, the truth is wound up to its mark.', cuts: [[12000, 21500]], swap: {}, bed: [300, 20300], bedStops: 15400, builds: true },
  order: { about: 'Wooden tiles turn, each place sounds its bar, and the finished row plays all four.', cuts: [[12500, 24500]], swap: {}, bed: [300, 25300], bedStops: 15810, builds: true },
  link: { about: 'Each clue adds a note to an open chord; the link closes it.', cuts: [[24000, 37500]], swap: {}, bed: [0, 33300], builds: true },
  name: { about: 'Every player has a note, and the unsaid tiles riffle over, then the winner lights up on home.', cuts: [[1100, 12800], [43000, 48500]], swap: {}, bed: [0, 45300] },
  'choice-none': { about: 'The last answer ends the countdown and nobody was right: home on the answer, then a falling phrase that settles on it.', cuts: [[8400, 18900]], swap: {}, bed: [300, 20300], bedStops: 12400, builds: true },
  'closest-none': { about: 'Nobody guessed: the truth is wound up to home, then the slack wire falls and settles on it.', cuts: [[16300, 25600]], swap: {}, bed: [300, 20300], builds: true },
  'order-none': { about: 'Nobody had a place right: the last perfect row falls on the first tile, the row is home, and the bars fall and settle on it.', cuts: [[10500, 23000]], swap: {}, bed: [300, 25300], bedStops: 12806, builds: true },
  'link-none': { about: 'Nobody had the link: home lands alone, then the harp falls and settles on it.', cuts: [[-3900, 6000]], swap: {}, bed: [-19000, 13300], bedStops: 0, builds: true },
  'name-full': { about: 'Every planet is named and the notes run up the wall.', cuts: [[-4300, 3600]], swap: {}, bed: [-15000, 30000], bedStops: 0, builds: true },
  'order-near': { about: 'No perfect row: home as it finishes, a small settle on the same chord, then the places that pay.', cuts: [[11000, 22000]], swap: {}, bed: [300, 25300], bedStops: 13900, builds: true },
  'name-few': { about: 'The clock runs out with two planets unsaid: they turn over quietly, then the winner lights up on home.', cuts: [[-4400, 4300]], swap: {}, bed: [-46000, -1000], builds: true },
  'buzz-late': { about: 'Nobody buzzes, the clock runs out and the answer comes home.', cuts: [[1500, 10000]], swap: {}, bed: [0, 6000], builds: true },
  'pin-none': { about: 'Nobody pinned: the atlas goes straight to the true spot, home as it lands, then a falling phrase.', cuts: [[-4400, 6000]], swap: {}, bed: [-26000, -1000], builds: true },
  countdown: { about: 'A whole countdown: the music gains a layer every fifth and climbs evenly to time up.', cuts: [[0, 26400]], swap: {}, bed: [309, 25309], builds: true },
  'pin-one': { about: 'One near guess: the ring catches it, runs out and the points follow.', cuts: [[-700, 7600]], swap: {} },
  pin: { about: 'As the game plays it: a dart for each guess in a splatter, the brass one, and the ring finding the nearest.', cuts: [[-700, 7600]], swap: {} },
  duel: { about: 'Two spotlights and the low hit between them.', cuts: [[9000, 13600]], swap: {} },
  poker: { about: 'The last player busts, the chips slide home and the winner takes the table.', cuts: [[-1500, 5300]], swap: { 'poker-deal': null, 'poker-tap': null } },
  ink: { about: 'A set warms up, types, is stopped by a relay, browns out on a wrong letter, and wins on its own chord.', cuts: [[13000, 15000], [45600, 51600], [131200, 136200], [160200, 169000]], swap: {}, keepRate: true },
}
