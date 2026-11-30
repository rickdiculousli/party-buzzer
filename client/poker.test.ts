import test from 'node:test'
import assert from 'node:assert/strict'
import type { PokerFeedEntry, PokerSeatView } from '../shared/protocol.ts'
import { classifyGesture, dealTimes, peekTip, pokerClockCue, pokerCues, raiseStops, seatPositions, ELLIPSE, LEVEL_AFTER_BUST_MS, type PokerView, type TracePoint } from './poker.ts'

function line(dx: number, dy: number, ms: number, t0 = 0): TracePoint[] {
  const steps = Math.max(1, Math.round(ms / 10))
  return Array.from({ length: steps + 1 }, (_, i) => ({ x: (dx * i) / steps, y: (dy * i) / steps, t: t0 + (ms * i) / steps }))
}

test('a short still touch is a tap; moving past the slop is not', () => {
  assert.equal(classifyGesture(line(9, 0, 150), null).kind, 'tap')
  assert.equal(classifyGesture(line(11, 0, 150), null).kind, 'none')
})

test('a second tap within the gap is a double tap', () => {
  assert.equal(classifyGesture(line(0, 0, 100, 1_299), 1_000).kind, 'doubleTap')
  assert.equal(classifyGesture(line(0, 0, 100, 1_301), 1_000).kind, 'tap')
})

test('a fast upward release is a flick with its direction and speed', () => {
  const flick = classifyGesture(line(0, -70, 70), null)
  assert.equal(flick.kind, 'flick')
  assert.ok(flick.flick!.dy < 0)
  assert.equal(flick.flick!.dx, 0)
  assert.ok(flick.flick!.speed > 0 && flick.flick!.speed <= 1)
  assert.equal(classifyGesture(line(0, -50, 40), null).kind, 'none', 'too short')
  assert.equal(classifyGesture(line(0, 90, 60), null).kind, 'none', 'downward')
  assert.equal(classifyGesture(line(0, -90, 600), null).kind, 'none', 'too slow')
})

test('a still touch held past the press delay is a press', () => {
  assert.equal(classifyGesture(line(2, 2, 200), null).kind, 'press')
})

test('seats sit on the ellipse, the first at bottom centre', () => {
  assert.deepEqual(seatPositions(1)[0], { x: ELLIPSE.cx, y: ELLIPSE.cy + ELLIPSE.ry })
  for (const { x, y } of seatPositions(7)) {
    const r = ((x - ELLIPSE.cx) / ELLIPSE.rx) ** 2 + ((y - ELLIPSE.cy) / ELLIPSE.ry) ** 2
    assert.ok(Math.abs(r - 1) < 1e-9)
  }
  assert.ok(seatPositions(4)[1].x < seatPositions(4)[0].x)
})

const seat = (player: string) => ({ player, stack: 1000, bet: 0, button: false, sb: false, bb: false, folded: false, allIn: false, busted: false, place: null, away: false, cards: null })
function view(over: Partial<PokerView> = {}, feed: Omit<PokerFeedEntry, 'id'>[] = []): PokerView {
  return {
    matchId: 'm', serverTime: 10_000,
    phase: 'bet', street: 'preflop', seats: [seat('a'), seat('b')], board: [], pots: [], actor: 'a', actBy: 40_000,
    handNo: 1, sb: 10, bb: 20, nextLevelAt: 600_000, equity: null, runout: false, showdown: null,
    feed: feed.map((entry, i) => ({ id: i + 1, ...entry })), reactions: [],
    ...over,
  }
}

test('the button moving to a new hand plays once, on the board only', () => {
  const before = view({ seats: [{ ...seat('a'), button: true }, seat('b')] })
  const after = view({ handNo: 2, seats: [seat('a'), { ...seat('b'), button: true }] })
  assert.deepEqual(pokerCues(before, after, 'board'), [{ cue: 'poker-puck' }])
  assert.deepEqual(pokerCues(before, after, 'a'), [])
  assert.deepEqual(pokerCues(after, after, 'board'), [])
})

test('a reaction pops once on the board', () => {
  const before = view()
  const after = view({ reactions: [{ id: 1, player: 'a', kind: 'nice' as const }] })
  assert.deepEqual(pokerCues(before, after, 'board'), [{ cue: 'poker-react' }])
  assert.deepEqual(pokerCues(after, after, 'board'), [])
})

test('your turn is silent on every surface', () => {
  const before = view({ actor: 'b' })
  const after = view({ actor: 'a' })
  assert.deepEqual(pokerCues(before, after, 'a'), [])
  assert.deepEqual(pokerCues(before, after, 'board'), [])
})

test('feed entries play their cue once; an auto fold plays on that phone', () => {
  const before = view()
  const after = view({}, [{ player: 'a', kind: 'fold', auto: true }, { player: 'b', kind: 'check' }, { player: 'b', kind: 'raise', amount: 60 }])
  assert.deepEqual(pokerCues(before, after, 'board'), [{ cue: 'poker-check' }])
  assert.deepEqual(pokerCues(before, after, 'a'), [{ cue: 'poker-auto' }])
  assert.deepEqual(pokerCues(after, after, 'board'), [])
})

test('blinds going up wait for a bust in the same frame to finish its fall', () => {
  const before = view()
  const both = view({}, [{ player: 'a', kind: 'bust', amount: 3 }, { player: null, kind: 'level', amount: 40 }])
  assert.deepEqual(pokerCues(before, both, 'board'), [{ cue: 'poker-bust' }, { cue: 'poker-level', offsetMs: LEVEL_AFTER_BUST_MS }])
  const alone = view({}, [{ player: null, kind: 'level', amount: 40 }])
  assert.deepEqual(pokerCues(before, alone, 'board'), [{ cue: 'poker-level' }])
})

test('local countdown ticks once per changed second, never on mount or zero', () => {
  assert.equal(pokerClockCue(null, 4), null)
  assert.equal(pokerClockCue(7, 6), null)
  assert.equal(pokerClockCue(6, 5), 'poker-tick')
  assert.equal(pokerClockCue(5, 5), null)
  assert.equal(pokerClockCue(5, 4), 'poker-tick')
  assert.equal(pokerClockCue(4, 3), 'tick-last')
  assert.equal(pokerClockCue(2, 1), 'tick-last')
  assert.equal(pokerClockCue(1, 0), null)
  assert.equal(pokerClockCue(4, 5), null)
  assert.deepEqual(pokerCues(view({ serverTime: 10_000 }), view({ serverTime: 11_000 }), 'a'), [])
})

test('a first frame or another match only sets the baseline', () => {
  const after = view({ board: ['As', 'Kd', '2c'] })
  assert.deepEqual(pokerCues(null, after, 'board'), [])
  assert.deepEqual(pokerCues({ ...view(), matchId: 'old' }, after, 'board'), [])
})

test('dealTimes deals clockwise from left of the button, skipping busted seats, then goes round again', () => {
  const seat = (button: boolean, busted = false) => ({ button, busted }) as PokerSeatView
  const times = dealTimes([seat(false), seat(true), seat(false, true), seat(false)], 7)
  assert.deepEqual([...times.keys()], [3, 0, 1])
  const firsts = [...times.values()].map(([a]) => a)
  const seconds = [...times.values()].map(([, b]) => b)
  assert.equal(firsts[0], 0)
  assert.ok(firsts.every((t, i) => i === 0 || t > firsts[i - 1]))
  assert.ok(seconds[0] > firsts[2] && seconds.every((t, i) => i === 0 || t > seconds[i - 1]))
  assert.deepEqual(dealTimes([seat(false), seat(true), seat(false, true), seat(false)], 7), times)
})

test('peekTip levers the finger rise and locks the lean up and to the left', () => {
  const p = { line: 0.25, lever: 3, tilt: 10, flex: 2, reach: 1, liftMs: 0, dropMs: 0 }
  const corner = { x: 0, y: 300 }
  const from = { x: 50, y: 350 }
  const lean = (tip: { x: number; y: number }) => Math.atan2(tip.x - corner.x, corner.y - tip.y) * 180 / Math.PI
  const up = peekTip(corner, from, { x: 50, y: 330 }, 100, p)!
  assert.ok(Math.abs(up.y - 240) < 1e-9 && Math.abs(lean(up) + 8) < 1e-9)
  assert.ok(Math.abs(lean(peekTip(corner, from, { x: 150, y: 330 }, 100, p)!) + 8) < 1e-9)
  assert.ok(Math.abs(lean(peekTip(corner, from, { x: -150, y: 330 }, 100, p)!) + 10) < 1e-9)
  assert.equal(peekTip(corner, from, { x: 80, y: 352 }, 100, p), null)
  assert.ok(Math.abs(peekTip(corner, from, { x: 50, y: 0 }, 100, p)!.y - 200) < 1e-9)
})

test('raise stops run min and the standard sizes short of all in', () => {
  const stops = raiseStops({ minTo: 200, maxTo: 1000, highBet: 100, pot: 200, call: 100, sb: 10, bb: 20, unopened: false })
  assert.deepEqual(stops.map((s) => s.label), ['Min', '1/2 pot', '2/3 pot', '3/4 pot', 'Pot', '1.5× pot', '2× pot'])
  assert.deepEqual(stops.map((s) => s.to), [200, 250, 300, 330, 400, 550, 700])
  const open = raiseStops({ minTo: 40, maxTo: 1500, highBet: 20, pot: 30, call: 20, sb: 10, bb: 20, unopened: true })
  assert.deepEqual(open.map((s) => s.to), [40, 50, 60, 80, 100])
})
