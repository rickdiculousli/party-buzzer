import test from 'node:test'
import assert from 'node:assert/strict'
import type { MinigameFrame, State } from '../shared/protocol.ts'
import { newState } from '../server/state.ts'
import { allAbove, rightFrom, CHAT_SLIDE_MS, COMPLETES_MS, chatSlideMs, chatStarts, fmtSeconds, fmtTime, holdScores, plateStep, pushChat, rankOf, sketchLight, wordSpans, GOT_LIGHT_MS, whoLine, wipeCut, type ChatLine, ordinal, sketchCues, type SketchView } from './sketch.ts'

const view = (over: Partial<SketchView> = {}): SketchView => ({
  matchId: 'm', tick: 10, serverTime: 10_000, step: 'drawing', drawer: 'd', turn: 0, turns: 3,
  blanks: '______', live: null, endsAt: 60_000, misses: [], correct: [], end: null, drawerPoints: 0, scores: {}, word: null, ...over,
})
const cues = (prev: SketchView | null, next: SketchView, who = 'board') => sketchCues(prev, next, who).map((c) => c.cue)

test('a first frame and a frame from another match play nothing', () => {
  assert.deepEqual(cues(null, view({ step: 'choosing', tick: 1 })), [])
  assert.deepEqual(cues(view({ matchId: 'old', step: 'choosing', tick: 0 }), view({ step: 'choosing', tick: 1 })), [])
})

test('a new turn calls the room on the board and only the drawer on phones', () => {
  const countdown = view({ step: 'choosing', tick: 0, blanks: '' })
  const started = view({ step: 'choosing', tick: 1, blanks: '' })
  assert.deepEqual(cues(countdown, started), ['sketch-turn'])
  assert.deepEqual(cues(countdown, started, 'd'), ['sketch-yours'])
  assert.deepEqual(cues(countdown, started, 'g'), [])
  const reveal = view({ step: 'reveal', end: 'timeup' })
  const next = view({ step: 'choosing', turn: 1, drawer: 'g', blanks: '' })
  assert.deepEqual(cues(reveal, next), ['sketch-turn'])
  assert.deepEqual(cues(reveal, next, 'g'), ['sketch-yours'])
})

test('the drawing starts on the board only', () => {
  const choosing = view({ step: 'choosing', blanks: '' })
  assert.deepEqual(cues(choosing, view()), ['sketch-go'])
  assert.deepEqual(cues(choosing, view(), 'd'), [])
})

test('a new wrong guess cues once, even when the feed is full and trimmed', () => {
  const full = Array.from({ length: 8 }, (_, i) => ({ seq: i + 1, player: 'g', text: `w${i + 1}` }))
  const trimmed = [...full.slice(1), { seq: 9, player: 'g', text: 'w9' }]
  assert.deepEqual(cues(view({ misses: full }), view({ misses: trimmed })), ['sketch-miss'])
  assert.deepEqual(cues(view({ misses: full }), view({ misses: full })), [])
  assert.deepEqual(cues(view({ misses: full }), view({ misses: trimmed }), 'g'), [])
})

test('a right guess cues the board, the drawer and that guesser, rising with place', () => {
  const one = [{ seq: 3, player: 'g', ms: 1200, points: 80 }]
  const two = [...one, { seq: 5, player: 'h', ms: 2400, points: 80 }]
  assert.deepEqual(cues(view(), view({ correct: one })), ['sketch-got'])
  assert.deepEqual(cues(view(), view({ correct: one }), 'd'), ['sketch-got'])
  assert.deepEqual(cues(view(), view({ correct: one }), 'g'), ['sketch-right'])
  assert.deepEqual(cues(view(), view({ correct: one }), 'h'), [])
  const [first] = sketchCues(view(), view({ correct: one }), 'board')
  const [second] = sketchCues(view({ correct: one }), view({ correct: two }), 'board')
  assert.ok((second.rateScale ?? 1) > (first.rateScale ?? 1))
})

test('each place rings the bell on G a step up the C pentatonic, never off it', () => {
  let prev = view()
  for (let place = 0; place < 8; place++) {
    const correct = [...prev.correct, { seq: place + 1, player: `p${place}`, ms: 1000, points: 80 }]
    const next = view({ correct })
    const [{ rateScale = 1 }] = sketchCues(prev, next, 'board')
    const semis = 12 * Math.log2(rateScale) + 7
    const near = Math.round(semis)
    assert.ok(Math.abs(semis - near) < 0.1, `place ${place} is ${semis} semitones over C`)
    assert.ok([0, 2, 4, 7, 9].includes(((near % 12) + 12) % 12), `place ${place} lands on ${near % 12}`)
    prev = next
  }
})

const midi = (hz: number) => 69 + 12 * Math.log2(hz / 440)
const notes = (recipe: { freq?: number; fm?: unknown; delay?: number }[]) =>
  recipe.filter((l) => l.fm).map((l) => ({ at: l.delay ?? 0, note: Math.round(midi(l.freq!) * 10) / 10 }))

test("the guesser's phone starts on the board's bell for that place and lands on the C above it", () => {
  let prev = view()
  for (let place = 0; place < 7; place++) {
    const correct = [...prev.correct, { seq: place + 1, player: `p${place}`, ms: 1000, points: 80 }]
    const next = view({ correct })
    const [{ rateScale = 1 }] = sketchCues(prev, next, 'board')
    const [right] = sketchCues(prev, next, `p${place}`)
    assert.equal(right.cue, 'sketch-right')
    const bell = midi(783.99 * rateScale)
    const [start, land] = notes(right.recipe!)
    assert.ok(Math.abs(start.note - bell) < 0.1, `place ${place}: the phone starts on ${start.note}, the board rings ${bell}`)
    assert.equal(((Math.round(land.note) % 12) + 12) % 12, 0, `place ${place} lands on ${land.note}`)
    assert.ok(land.note > bell + 0.5 && land.note <= bell + 12, `place ${place} lands ${land.note - bell} semitones over the bell`)
    prev = next
  }
  assert.deepEqual(notes(rightFrom(783.99)).map((n) => n.note), [79, 84, 88])
})

test('everyone-got-it starts on the first chord tone above the last bell and keeps its rhythm', () => {
  const at = (bell: number) => notes(allAbove(bell))
  assert.deepEqual(at(783.99), [{ at: 0, note: 84 }, { at: 110, note: 88 }, { at: 220, note: 91 }, { at: 330, note: 96 }])
  assert.deepEqual(at(880), at(783.99))
  assert.deepEqual(at(1046.5), [{ at: 0, note: 88 }, { at: 110, note: 91 }, { at: 220, note: 96 }])
  assert.deepEqual(at(1318.51), [{ at: 0, note: 91 }, { at: 110, note: 96 }])
  assert.deepEqual(at(1567.98), [{ at: 0, note: 96 }])
  assert.ok(allAbove(1567.98).some((l) => l.source === 'sine' && (l.freq ?? 0) < 200), 'the low C stays under the last note')
  const one = [{ seq: 1, player: 'g', ms: 900, points: 80 }, { seq: 2, player: 'h', ms: 1200, points: 80 }, { seq: 3, player: 'i', ms: 1500, points: 80 }]
  const [all] = sketchCues(view({ correct: one.slice(0, 2) }), view({ step: 'reveal', end: 'all', correct: one }), 'board').filter((c) => c.cue === 'sketch-all')
  assert.equal(notes(all.recipe!)[0].note, 88, 'the third guesser rang C6, so the arpeggio starts on E6')
})

test('hints, the last five seconds, the way a turn ends, and the end of the match', () => {
  assert.deepEqual(cues(view({ blanks: '______' }), view({ blanks: 'b_____' })), ['sketch-hint'])
  assert.deepEqual(cues(view({ serverTime: 54_100 }), view({ serverTime: 55_100 })), ['sketch-tick'])
  assert.deepEqual(cues(view({ serverTime: 40_000 }), view({ serverTime: 41_000 })), [])
  assert.deepEqual(cues(view({ serverTime: 56_100 }), view({ serverTime: 57_100 })), ['tick-last'])
  assert.deepEqual(cues(view(), view({ step: 'reveal', end: 'all' })), ['sketch-all'])
  assert.equal(sketchCues(view(), view({ step: 'reveal', end: 'all' }), 'board')[0].offsetMs, COMPLETES_MS)
  assert.deepEqual(cues(view(), view({ step: 'reveal', end: 'timeup' })), ['sketch-timeup'])
  assert.deepEqual(cues(view(), view({ step: 'reveal', end: 'pass' })), ['sketch-pass'])
  assert.deepEqual(cues(view({ step: 'reveal', end: 'pass' }), view({ step: 'over' })), ['sketch-over'])
  assert.deepEqual(cues(view(), view({ step: 'reveal', end: 'all' }), 'd'), [])
})

test('a close guess cues only the phone that made it', () => {
  assert.deepEqual(cues(view({ close: 0 }), view({ close: 1 }), 'g'), ['sketch-close'])
  assert.deepEqual(cues(view({ close: 1 }), view({ close: 1 }), 'g'), [])
})

test('places and times read the way the board shows them', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd'])
  assert.equal(fmtSeconds(410), '+0.41s')
  assert.equal(fmtTime(4_730), '4.7s')
})

test('a rank is shared by tied scores and given only to scores above zero', () => {
  const scores = [98, 86, 86, 40, 0, 0]
  assert.deepEqual(scores.map((s) => rankOf(scores, s)), [1, 2, 2, 4, 0, 0])
  assert.deepEqual([0, 0, 0].map((s) => rankOf([0, 0, 0], s)), [0, 0, 0])
})

test('the next choosing state holds the points from before the last turn, and the first turn holds none', () => {
  const none = { turn: '', start: {}, before: null }
  const first = holdScores(none, 'm:0', { ada: 0, bo: 0 })
  assert.equal(first.before, null)
  const midTurn = holdScores(first, 'm:0', { ada: 98, bo: 0 })
  assert.equal(midTurn, first)
  const second = holdScores(midTurn, 'm:1', { ada: 98, bo: 40 })
  assert.deepEqual(second.before, { ada: 0, bo: 0 })
  assert.deepEqual(holdScores(second, 'm:2', { ada: 150, bo: 40 }).before, { ada: 98, bo: 40 })
})

test('blanks split into words that keep their place in the phrase', () => {
  assert.deepEqual(wordSpans('_c_ __e_m'), [{ from: 0, chars: ['_', 'c', '_'] }, { from: 4, chars: ['_', '_', 'e', '_', 'm'] }])
  assert.deepEqual(wordSpans(''), [])
})

test('the rail names a few players and counts a crowd', () => {
  assert.equal(whoLine([], 'missed'), null)
  assert.equal(whoLine(['BO', 'DI'], 'still guessing'), 'BO · DI still guessing')
  assert.equal(whoLine(['A', 'B', 'C', 'D', 'E'], 'missed'), '5 missed')
  assert.equal(whoLine(['MAXIMILIAN', 'BARTHOLOMEW', 'CY'], 'still guessing'), '3 still guessing')
})

test('plates step down together as more land, and twelve rows take the densest step', () => {
  assert.deepEqual([1, 6, 7, 9, 10, 12].map(plateStep), ['large', 'large', 'mid', 'mid', 'dense', 'dense'])
})

test('the chat keeps the newest wrong guesses and drops the oldest past the cap', () => {
  const miss = (seq: number) => ({ seq, player: 'g', text: `w${seq}` })
  let chat = pushChat([], [miss(1), miss(2), miss(3)], 3)
  assert.deepEqual(chat.lines.map((l) => l.seq), [1, 2, 3])
  chat = pushChat(chat.lines, [miss(4)], 3)
  assert.deepEqual(chat.lines.map((l) => l.seq), [2, 3, 4])
  assert.deepEqual(chat.evicted.map((l) => l.seq), [1])
  chat = pushChat(chat.lines, [miss(6), miss(5)], 3)
  assert.deepEqual(chat.lines.map((l) => l.seq), [4, 5, 6])
  assert.deepEqual(chat.evicted.map((l) => l.seq), [2, 3])
})

test('a chat slide started mid-slide ends about when the last one would, and never runs long', () => {
  assert.equal(chatSlideMs(1000, 1000), 90)
  assert.equal(chatSlideMs(1000, 1100), 165)
  assert.equal(chatSlideMs(1000, 1250), 260)
  assert.ok([0, 50, 150, 250, 400].every((left) => chatSlideMs(0, left) <= 260))
})

function ease(x: number): number {
  const [x1, y1, x2, y2] = [0.2, 0.8, 0.3, 1]
  const at = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3
  let lo = 0, hi = 1
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (at(mid, x1, x2) < x) lo = mid; else hi = mid }
  return at((lo + hi) / 2, y1, y2)
}

test('the chat moves like a train through random bursts: lines never touch, new ones join right behind, dropped ones are wiped before the next arrives', () => {
  const H = 36, GAP = 4, FOOT = 520, MAX = 10
  type Slide = { rest: number; start: number; t0: number; ms: number }
  const offset = (s: Slide, t: number) => s.start * (1 - ease(Math.min(1, Math.max(0, (t - s.t0) / s.ms))))
  const restOf = (i: number, n: number) => FOOT - (n - i) * H - (n - 1 - i) * GAP
  let seed = 7
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31

  let lines: ChatLine[] = []
  const slides = new Map<number, Slide>()
  const ghosts = new Map<number, Slide & { until: number }>()
  let settles = 0, seq = 0, t = 0, checks = 0

  const check = (at: number) => {
    const flow = lines.map((l) => ({ seq: l.seq, top: slides.get(l.seq)!.rest + offset(slides.get(l.seq)!, at) }))
    for (let i = 1; i < flow.length; i++) {
      assert.ok(flow[i].top - (flow[i - 1].top + H) >= GAP - 0.5, `lines ${flow[i - 1].seq} and ${flow[i].seq} touch at ${at}ms`)
    }
    for (const [g, slide] of ghosts) {
      if (at >= slide.until) continue
      const top = slide.rest + offset(slide, at)
      const next = flow.find((f) => f.seq > g)
      const shown = top + H - wipeCut(top, top + H, next ? next.top : null, GAP)
      if (next && shown > top) assert.ok(next.top - shown >= GAP - 0.5, `dropped ${g} overlaps ${next.seq} at ${at}ms`)
      const above = flow.findLast((f) => f.seq < g)
      if (above && shown > top) assert.ok(top - (above.top + H) >= GAP - 0.5, `dropped ${g} overlaps ${above.seq} at ${at}ms`)
    }
    checks++
  }

  for (let event = 0; event < 400; event++) {
    const wait = rand() < 0.3 ? 10 + rand() * 60 : 80 + rand() * 300
    for (let at = t; at < t + wait; at += 5) check(at)
    t += wait
    const burst = rand() < 0.2 ? 2 + Math.floor(rand() * 2) : 1
    const incoming: ChatLine[] = Array.from({ length: burst }, () => (++seq, { seq, player: 'p', text: `w${seq}` }))
    const { lines: next, evicted } = pushChat(lines, incoming, MAX)
    const ms = settles > t ? chatSlideMs(t, settles) : CHAT_SLIDE_MS
    settles = t + ms
    for (const gone of evicted) {
      const was = slides.get(gone.seq)
      if (!was) continue
      ghosts.set(gone.seq, { rest: was.rest, start: offset(was, t), t0: t, ms, until: t + ms })
      slides.delete(gone.seq)
    }
    const starts = chatStarts(next.map((l, i) => {
      const was = slides.get(l.seq)
      return { key: String(l.seq), before: was?.rest, now: restOf(i, next.length), carried: was ? offset(was, t) : 0, height: H }
    }), GAP)
    next.forEach((l, i) => {
      const start = starts.get(String(l.seq))!
      const was = slides.get(l.seq)
      if (start === 0 && was) slides.set(l.seq, { ...was, rest: restOf(i, next.length) })
      else slides.set(l.seq, { rest: restOf(i, next.length), start, t0: t, ms })
    })
    lines = next
    assert.ok(lines.length <= MAX)
    lines.forEach((l, i) => {
      if (i === 0 || !incoming.some((c) => c.seq === l.seq)) return
      const ahead = slides.get(lines[i - 1].seq)!, mine = slides.get(l.seq)!
      const gap = mine.rest + offset(mine, t) - (ahead.rest + offset(ahead, t) + H)
      assert.ok(Math.abs(gap - GAP) < 0.5, `line ${l.seq} starts ${gap}px behind ${lines[i - 1].seq}`)
    })
  }
  for (let at = t; at < t + 400; at += 5) check(at)
  for (const l of lines) assert.ok(Math.abs(offset(slides.get(l.seq)!, t + 400)) < 0.01, 'every line comes to rest')
  assert.ok(checks > 10_000)
})

test('the light follows the drawer, each right guess, the last seconds and the outcome', () => {
  const state = { ...newState(), players: [{ id: 'd', name: 'Dee', hue: 3, connected: true }], minigame: { id: 'sketch', matchId: 'm', phase: 'playing', options: { drawSec: 60 } } } as unknown as State
  const frame = (over: Partial<SketchView>) => ({ id: 'sketch', role: 'board', ...view({ endsAt: 70_000, ...over }) }) as unknown as MinigameFrame
  const spot = sketchLight(state, frame({ step: 'choosing' }), 0)
  assert.equal(spot.light, 'spot')
  assert.ok(spot.color)
  assert.deepEqual(sketchLight(state, frame({}), 20_000), { ...spot, until: 65_000 })
  const got = frame({ correct: [{ seq: 1, player: 'a', ms: 4_000, points: 97 }, { seq: 2, player: 'b', ms: 12_000, points: 90 }] })
  assert.deepEqual(sketchLight(state, got, 22_500), { light: 'gold', until: 22_000 + GOT_LIGHT_MS })
  assert.equal(sketchLight(state, got, 23_000).light, 'spot')
  assert.deepEqual(sketchLight(state, frame({}), 65_000), { light: 'clock' })
  assert.deepEqual(sketchLight(state, got, 66_000), { light: 'clock' })
  assert.deepEqual(sketchLight(state, frame({ step: 'reveal', end: 'all', correct: [{ seq: 1, player: 'a', ms: 1, points: 99 }] }), 0), { light: 'gold' })
  assert.deepEqual(sketchLight(state, frame({ step: 'reveal', end: 'timeup' }), 0), { light: 'red' })
  assert.deepEqual(sketchLight(state, frame({ step: 'reveal', end: 'pass' }), 0), { light: 'standby' })
  assert.deepEqual(sketchLight(state, null, 0), { light: 'standby' })
  assert.deepEqual(sketchLight({ ...state, minigame: { ...state.minigame!, phase: 'ready' } }, null, 0), { light: 'house' })
  assert.deepEqual(sketchLight({ ...state, minigame: { ...state.minigame!, phase: 'results' } }, null, 0), { light: 'show' })
})
