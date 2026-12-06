import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { REVEAL_TICKS, STEP_MS } from '../server/minigames/sketch/world.ts'
import { allAbove, rightFrom, closeGuess, CHAT_SLIDE_MS, COMPLETES_MS, chatSlideMs, chatStarts, fmtTime, justPicked, leadChange, PICK_HOLD_MS, leaders, plateStep, pushChat, REVEAL_MS, revealBeat, turnBefore, winLine, inkShift, wordSpans, whoLine, wipeCut, type ChatLine, ordinal, sketchCues, type SketchView } from './sketch.ts'

const view = (over: Partial<SketchView> = {}): SketchView => ({
  matchId: 'm', tick: 10, serverTime: 10_000, step: 'drawing', drawer: 'd', turn: 0, turns: 3,
  blanks: '______', live: null, inked: false, endsAt: 60_000, misses: [], correct: [], end: null, drawerPoints: 0, scores: {}, word: null, ...over,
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

test('the So close flash names the guess it answers, not the last one sent', () => {
  assert.equal(closeGuess(['hors', 'cow'], [], 1), 'hors')
  assert.equal(closeGuess(['hors', 'cow'], ['cow'], 1), 'hors')
  assert.equal(closeGuess(['Cow ', 'hors', 'barn', 'horze'], ['cow', 'barn'], 2), 'horze')
  assert.equal(closeGuess([], [], 1), '')
})

test('places and times read the way the board shows them', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd'])
  assert.equal(fmtTime(4_730), '4.7s')
})

test('the reveal shows the turn\'s plates, then the totals before the turn, then the count', () => {
  assert.equal(REVEAL_MS, REVEAL_TICKS * STEP_MS)
  const at = (into: number) => revealBeat(10_000 + REVEAL_MS, 10_000 + into)
  assert.deepEqual([0, 2_399].map(at), ['plates', 'plates'])
  assert.deepEqual([2_400, 2_999].map(at), ['before', 'before'])
  assert.deepEqual([3_000, 4_990, 6_000].map(at), ['count', 'count', 'count'])
})

test('the points hold the column for the first beat of a drawing, a beat as long as --base', () => {
  const at = (into: number) => justPicked(10_000 + 80_000, 10_000 + into, 80_000)
  assert.deepEqual([0, PICK_HOLD_MS - 1, PICK_HOLD_MS, 40_000].map(at), [true, true, false, false])
  assert.match(readFileSync(new URL('./tokens.css', import.meta.url), 'utf8'), new RegExp(`--base: ${PICK_HOLD_MS}ms;`))
})

test('the totals before a turn are the scores less what the turn paid', () => {
  const correct = [{ seq: 1, player: 'ada', ms: 2_000, points: 98 }, { seq: 2, player: 'cy', ms: 9_000, points: 90 }]
  assert.deepEqual(
    turnBefore({ scores: { ada: 198, bo: 40, cy: 90, eve: 150 }, correct, drawer: 'eve', drawerPoints: 50 }),
    { ada: 100, bo: 40, cy: 0, eve: 100 },
  )
  assert.deepEqual(turnBefore({ scores: { ada: 5, eve: 7 }, correct: [], drawer: 'eve', drawerPoints: 0 }), { ada: 5, eve: 7 })
})

test('a lead change names every player newly in first place', () => {
  assert.deepEqual(leadChange({ ada: 98, cy: 92 }, { ada: 98, cy: 190 }), ['cy'])
  assert.deepEqual(leadChange({ ada: 98, cy: 92 }, { ada: 150, cy: 120 }), [])
  assert.deepEqual(leadChange({ ada: 0, bo: 0, cy: 0 }, { ada: 0, bo: 90, cy: 90 }), ['bo', 'cy'])
  assert.deepEqual(leadChange({ ada: 0, bo: 0 }, { ada: 0, bo: 0 }), [])
  assert.deepEqual(leadChange({ ada: 98, cy: 92 }, { ada: 190, cy: 190 }), ['cy'])
  assert.deepEqual(leadChange({ ada: 90, cy: 90 }, { ada: 90, cy: 150 }), [])
})

test('the win is called by its margin, shared on a tie, and not called at all on zero', () => {
  assert.equal(winLine([612, 540, 488]), 'Wins Sketch by 72')
  assert.equal(winLine([540, 612]), 'Wins Sketch by 72')
  assert.equal(winLine([95]), 'Wins Sketch')
  assert.equal(winLine([300, 300, 10]), 'Share the win')
  assert.equal(winLine([0, 0, 0]), null)
  assert.equal(winLine([]), null)
  assert.deepEqual(leaders({ ada: 300, bo: 300, cy: 10 }), ['ada', 'bo'])
  assert.deepEqual(leaders({ ada: 0, bo: 0 }), [])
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


test('a winning name moves so its ink, not its advance box, sits on the axis', () => {
  assert.equal(inkShift({ left: 0, right: 100, width: 100 }, 100, 0), 0, 'ink that fills its box stays put')
  assert.equal(inkShift({ left: -4, right: 100, width: 100 }, 100, 0), -0.02, 'ink that starts inside its box moves left by half the gap')
  assert.equal(inkShift({ left: 0, right: 90, width: 100 }, 100, 0), 0.05, 'ink that stops short of its box moves right')
  assert.equal(inkShift({ left: 0, right: 100, width: 100 }, 100, -0.01), 0.005, 'the padding that balances negative tracking is half undone')
})
