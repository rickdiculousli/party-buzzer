import test from 'node:test'
import assert from 'node:assert/strict'
import type { PokerFeedEntry, PokerSeatView } from '../shared/protocol.ts'
import { showdownBustMs, allInThisHand, callLeaders, classifyGesture, dealTimes, handCall, lastAction, lostLine, newestShove, oddsShown, phonePlate, peekTip, pokerClockCue, pokerCues, pokerMoment, potInPlay, raiseStops, HEADS_UP_GLIDE_MS, RAIL, seatPlaces, seatPositions, showsRight, stackShown, toAct, ELLIPSE, LEVEL_AFTER_BUST_MS, POKER_BEATS, runoutOrder, runoutLeaders, madeCards, chanceWords, type OddsSeen, type PokerView, type TracePoint } from './poker.ts'
import { POKER_DEAL, POKER_SHOWDOWN_MS, pokerDealSpan } from '../shared/protocol.ts'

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

test('two live seats face each other at the ends of the long axis, the one further left on the left', () => {
  const ends = { left: { x: ELLIPSE.cx - ELLIPSE.rx, y: ELLIPSE.cy }, right: { x: ELLIPSE.cx + ELLIPSE.rx, y: ELLIPSE.cy } }
  const table = (n: number, live: number[]) => Array.from({ length: n }, (_, i) => ({ busted: !live.includes(i), place: live.includes(i) ? null : n - i }))
  for (let n = 2; n <= 8; n++) {
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const ring = seatPositions(n)
      const placed = seatPlaces(table(n, [a, b]))
      const left = Math.abs(ring[a].x - ring[b].x) > 1e-9 && ring[b].x < ring[a].x ? b : a
      const right = left === a ? b : a
      assert.deepEqual(placed[left], ends.left, `${n} seats, ${a} and ${b}`)
      assert.deepEqual(placed[right], ends.right, `${n} seats, ${a} and ${b}`)
      assert.ok(showsRight(table(n, [a, b]), left, 1) && !showsRight(table(n, [a, b]), right, 1))
    }
  }
  assert.deepEqual(seatPlaces(table(2, [0, 1])), [ends.left, ends.right])
  const rail = seatPlaces(table(6, [1, 2]))
  assert.deepEqual([5, 4, 3, 0].map((i) => rail[i].x), [-1.5, -0.5, 0.5, 1.5].map((k) => ELLIPSE.cx + k * RAIL.gap), 'best finish first, centred')
  assert.ok([0, 3, 4, 5].every((i) => rail[i].rail && rail[i].y === RAIL.y))
  assert.deepEqual(seatPlaces(table(6, [0, 1, 2])), seatPositions(6))
})

const seat = (player: string) => ({ player, stack: 1000, bet: 0, button: false, sb: false, bb: false, folded: false, allIn: false, busted: false, place: null, away: false, cards: null })
function view(over: Partial<PokerView> = {}, feed: Omit<PokerFeedEntry, 'id'>[] = []): PokerView {
  return {
    matchId: 'm', serverTime: 10_000,
    phase: 'bet', street: 'preflop', seats: [seat('a'), seat('b')], board: [], pots: [], actor: 'a', actBy: 40_000, phaseEnds: null,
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

test('a deal that waits for the heads-up glide is the usual deal shifted by the glide', () => {
  const seat = (button: boolean, busted = false) => ({ button, busted }) as PokerSeatView
  const seats = [seat(false, true), seat(true), seat(false), seat(false, true)]
  const all = [...dealTimes(seats, 31, HEADS_UP_GLIDE_MS).values()].flat()
  assert.equal(Math.min(...all), HEADS_UP_GLIDE_MS)
  assert.ok(Math.max(...all) <= HEADS_UP_GLIDE_MS + pokerDealSpan(2) + 1e-9)
  assert.deepEqual(all, [...dealTimes(seats, 31).values()].flat().map((t) => t + HEADS_UP_GLIDE_MS))
  assert.deepEqual([...dealTimes(seats, 31, HEADS_UP_GLIDE_MS).keys()], [...dealTimes(seats, 31).keys()])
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

test('the phone plate: all in with the shove, a win only once the board calls it, out with the place', () => {
  const cards = ['As', 'Ks'] as [string, string]
  const feed: Omit<PokerFeedEntry, 'id'>[] = [{ player: 'a', kind: 'blind', amount: 10 }, { player: 'b', kind: 'blind', amount: 20 }, { player: 'b', kind: 'allIn', amount: 480 }, { player: 'a', kind: 'call', amount: 470 }]
  const running = { ...view({ phase: 'runout', runout: true, actor: null, actBy: null, seats: [{ ...seat('a'), cards }, { ...seat('b'), stack: 0, allIn: true, cards }] }, feed), place: null }
  assert.deepEqual(phonePlate(running, pokerMoment(running, 0), 'b'), { kind: 'allIn', amount: 480 })
  assert.equal(phonePlate(running, pokerMoment(running, 0), 'a'), null)
  const shown = { ...view({ phase: 'showdown', actor: null, actBy: null, phaseEnds: 15_000, seats: [{ ...seat('a'), cards, stack: 1960 }, { ...seat('b'), cards }, { ...seat('c'), folded: true }],
    showdown: [{ winners: ['a'], name: 'Two pair', five: [], amount: 960 }] }, [...feed, { player: 'a', kind: 'win', amount: 960, hand: 'Two pair' }]), place: null }
  const turning = pokerMoment(shown, 10_000)
  assert.equal(turning.at, 'showdown')
  assert.equal(phonePlate(shown, turning, 'a'), null)
  assert.equal(stackShown(shown, turning, 'a'), 1000, 'the stack holds until the call')
  assert.equal(lastAction(shown, turning)?.kind, 'call')
  const called = pokerMoment(shown, 14_000)
  assert.deepEqual(phonePlate(shown, called, 'a'), { kind: 'win', amount: 960, hand: 'Two pair' })
  assert.equal(stackShown(shown, called, 'a'), 1960)
  assert.equal(lastAction(shown, called)?.kind, 'win')
  const busted = { ...shown, seats: [shown.seats[0], { ...seat('b'), stack: 0, allIn: true, cards }, shown.seats[2]] }
  assert.deepEqual(phonePlate(busted, pokerMoment(busted, 14_900), 'b'), { kind: 'out', place: 3 })
  assert.deepEqual(phonePlate({ ...view(), place: 5 }, pokerMoment(view(), 0), 'b'), { kind: 'out', place: 5 })
})

test('while the hands turn, a winning shover and a losing shover wear the same all-in plate', () => {
  const cards = ['As', 'Ks'] as [string, string]
  const feed: Omit<PokerFeedEntry, 'id'>[] = [{ player: 'a', kind: 'blind', amount: 10 }, { player: 'b', kind: 'blind', amount: 20 }, { player: 'a', kind: 'allIn', amount: 500 }, { player: 'b', kind: 'allIn', amount: 500 }]
  const end = (win: string, lose: string) => ({ ...view({ phase: 'showdown', actor: null, actBy: null, phaseEnds: 15_000,
    seats: [{ ...seat(win), cards, stack: 1000 }, { ...seat(lose), cards, stack: 0, allIn: true }],
    showdown: [{ winners: [win], name: 'Flush', five: [], amount: 1000 }] }, [...feed, { player: win, kind: 'win', amount: 1000, hand: 'Flush' }]), place: null })
  for (const shown of [end('a', 'b'), end('b', 'a')]) {
    const turning = pokerMoment(shown, 10_000)
    assert.equal(turning.at, 'showdown')
    assert.deepEqual(phonePlate(shown, turning, 'a'), { kind: 'allIn', amount: 500 })
  }
  const blind = { ...end('a', 'b'), feed: [{ id: 1, player: 'a', kind: 'blind' as const, amount: 10 }, { id: 2, player: 'b', kind: 'blind' as const, amount: 20 }, { id: 3, player: 'a', kind: 'win' as const, amount: 1000 }] }
  assert.equal(allInThisHand(blind, pokerMoment(blind, 10_000), 'a'), true, 'all in from a blind, or a shove that left the feed')
})

const BLINDS: Omit<PokerFeedEntry, 'id'>[] = [{ player: 'a', kind: 'blind', amount: 10 }, { player: 'b', kind: 'blind', amount: 20 }]
const three = () => [seat('a'), seat('b'), seat('c')]

test('a hand I lose names who won and with what, from the call on, never for a folded or winning seat', () => {
  const name = (id: string) => id.toUpperCase()
  const cards = ['As', 'Ks'] as [string, string]
  const shown = view({ phase: 'showdown', actor: null, actBy: null, phaseEnds: 15_000, seats: [{ ...seat('a'), cards }, { ...seat('b'), cards }, { ...seat('c'), folded: true }],
    showdown: [{ winners: ['a'], name: 'Two pair', five: [], amount: 960 }] }, [...BLINDS, { player: 'a', kind: 'win', amount: 960, hand: 'Two pair' }])
  assert.equal(lostLine(shown, pokerMoment(shown, 10_000), 'b', name), null, 'not while the hands turn')
  const called = pokerMoment(shown, 14_000)
  assert.equal(lostLine(shown, called, 'b', name), 'A wins · Two pair')
  assert.equal(lostLine(shown, called, 'a', name), null)
  assert.equal(lostLine(shown, called, 'c', name), null)
  assert.equal(lostLine(shown, pokerMoment(shown, 14_900), 'b', name), 'A wins · Two pair', 'through the bust beat')
  const split = view({ phase: 'showdown', runout: true, actor: null, actBy: null, phaseEnds: 15_000, seats: [{ ...seat('a'), cards }, { ...seat('b'), cards }, { ...seat('c'), cards }],
    showdown: [{ winners: ['a', 'c'], name: 'Flush', five: [], amount: 600 }] }, [...BLINDS, { player: 'a', kind: 'win', amount: 300, hand: 'Flush' }, { player: 'c', kind: 'win', amount: 300, hand: 'Flush' }])
  assert.equal(lostLine(split, pokerMoment(split, 14_000), 'b', name), 'A and C win · Flush')
  const muck = view({ phase: 'muck', actor: null, actBy: null, phaseEnds: 15_000 }, [...BLINDS, { player: 'a', kind: 'win', amount: 30 }])
  assert.equal(lostLine(muck, pokerMoment(muck, 14_000), 'b', name), 'A wins')
})

test('the moment while betting is the actor', () => {
  const act = pokerMoment(view({}, BLINDS), 0)
  assert.deepEqual([act.at, act.players], ['act', ['a']])
})

test('the line under the board settles to the decision in hand: what the actor must add, capped by their stack', () => {
  const blinds = { seats: [{ ...seat('a'), bet: 10 }, { ...seat('b'), bet: 20 }] }
  assert.deepEqual(toAct(view(blinds, BLINDS)), { player: 'a', words: 'to call 10' })
  assert.deepEqual(toAct(view({ ...blinds, actor: 'b' }, BLINDS)), { player: 'b', words: 'to act' })
  const shortBlind = view({ seats: [seat('a'), { ...seat('b'), bet: 15, allIn: true, stack: 0 }] }, BLINDS)
  assert.equal(toAct(shortBlind)?.words, 'to call 20', 'preflop the big blind is owed even when it was posted short')
  assert.deepEqual(toAct(view({ street: 'flop' })), { player: 'a', words: 'to act' })
  const shove = view({ street: 'flop', seats: [{ ...seat('a'), stack: 300 }, { ...seat('b'), bet: 1200, stack: 0, allIn: true }] })
  assert.equal(toAct(shove)?.words, 'to call 300')
  assert.equal(toAct(view({ street: 'flop', seats: [seat('a'), { ...seat('b'), bet: 1500 }] }))?.words, 'to call 1,000')
  assert.equal(toAct(view({ phase: 'runout', runout: true })), null)
  assert.equal(toAct(view({ phase: 'showdown', actor: null })), null)
  assert.equal(toAct(view({ actor: null })), null)
})

test('a shove on this street is the all-in moment until its chips are gathered', () => {
  const shoved = view({ seats: [seat('a'), { ...seat('b'), bet: 500, allIn: true }] }, [...BLINDS, { player: 'b', kind: 'allIn', amount: 500 }])
  assert.equal(pokerMoment(shoved, 0).at, 'allIn')
  const nextStreet = view({ seats: [seat('a'), { ...seat('b'), allIn: true }, seat('c')], street: 'flop' }, [...BLINDS, { player: 'b', kind: 'allIn', amount: 500 }])
  assert.equal(pokerMoment(nextStreet, 0).at, 'act')
})

test('a runout names who is in the hand', () => {
  const run = view({ phase: 'runout', runout: true, actor: null, actBy: null, seats: [seat('a'), { ...seat('b'), folded: true }, seat('c')] },
    [...BLINDS, { player: 'c', kind: 'allIn', amount: 500 }, { player: 'a', kind: 'call', amount: 500 }])
  const moment = pokerMoment(run, 0)
  assert.deepEqual([moment.at, moment.players], ['runout', ['a', 'c']])
})

test('a showdown turns one hand at a time with the winner last, then calls the winner, then gives a bust its beat', () => {
  const cards = ['As', 'Ks'] as [string, string]
  const seats = [{ ...seat('a'), cards }, { ...seat('b'), cards, stack: 0, allIn: true }, { ...seat('c'), cards }, { ...seat('d'), folded: true }]
  const shown = view({ phase: 'showdown', actor: null, actBy: null, phaseEnds: 15_000, seats, showdown: [{ winners: ['a'], name: 'Two pair', five: [], amount: 900 }] },
    [...BLINDS, { player: 'a', kind: 'win', amount: 900, hand: 'Two pair' }])
  const first = pokerMoment(shown, 10_000)
  assert.deepEqual([first.at, first.players, first.turned, first.until], ['showdown', ['b', 'c', 'a'], 0, 10_000 + POKER_BEATS.firstTurnMs])
  assert.equal(pokerMoment(shown, 10_000 + POKER_BEATS.firstTurnMs).turned, 1)
  assert.equal(pokerMoment(shown, 10_000 + POKER_BEATS.firstTurnMs + 2 * POKER_BEATS.turnGapMs).turned, 3)
  const callAt = 10_000 + POKER_BEATS.firstTurnMs + 2 * POKER_BEATS.turnGapMs + POKER_BEATS.afterTurnMs
  assert.equal(pokerMoment(shown, callAt - 1).at, 'showdown')
  const win = pokerMoment(shown, callAt)
  assert.deepEqual([win.at, win.players, win.call?.winners[0].hand, win.until], ['win', ['a'], 'Two pair', 15_000 - POKER_BEATS.bustMs])
  const bust = pokerMoment(shown, 15_000 - POKER_BEATS.bustMs)
  assert.deepEqual([bust.at, bust.players, bust.place, bust.until], ['bust', ['b'], 4, 15_000])
  assert.equal(pokerMoment({ ...shown, runout: true }, 10_000).at, 'win', 'hands already face up in a runout have no turning beat')
})

test('a hand won by a fold is called for the whole muck, with no hand name and no bust', () => {
  const muck = view({ phase: 'muck', actor: null, actBy: null, phaseEnds: 14_000, seats: [seat('a'), { ...seat('b'), folded: true }] }, [...BLINDS, { player: 'b', kind: 'fold' }, { player: 'a', kind: 'win', amount: 30 }])
  const moment = pokerMoment(muck, 10_000)
  assert.deepEqual([moment.at, moment.call, moment.until], ['win', { winners: [{ player: 'a', amount: 30 }] }, 14_000])
})

test('the deal after the bust that leaves two is the heads-up moment; a later deal is a deal', () => {
  const seats = [seat('a'), seat('b'), { ...seat('c'), busted: true, place: 3 }]
  const first = view({ phase: 'deal', actor: null, actBy: null, phaseEnds: 12_000, seats }, [{ player: 'c', kind: 'bust', amount: 3 }, { player: null, kind: 'level', amount: 40 }, ...BLINDS])
  assert.deepEqual([pokerMoment(first, 0).at, pokerMoment(first, 0).players], ['headsUp', ['a', 'b']])
  const later = view({ phase: 'deal', actor: null, actBy: null, seats }, [{ player: 'c', kind: 'bust', amount: 3 }, ...BLINDS, { player: 'a', kind: 'win', amount: 30 }, ...BLINDS])
  assert.equal(pokerMoment(later, 0).at, 'deal')
  assert.equal(pokerMoment(view({ phase: 'deal', actor: null, actBy: null, seats: three() }, [{ player: 'd', kind: 'bust', amount: 4 }, ...BLINDS]), 0).at, 'deal')
})

test('the call lists every winner of the hand with their amount, largest first', () => {
  const split = view({ showdown: [{ winners: ['a', 'b'], name: 'Straight', five: [], amount: 400 }] },
    [{ player: 'c', kind: 'win', amount: 999 }, ...BLINDS, { player: 'a', kind: 'win', amount: 200, hand: 'Straight' }, { player: 'b', kind: 'win', amount: 320, hand: 'Straight' }])
  assert.deepEqual(handCall(split), { winners: [{ player: 'b', amount: 320, hand: 'Straight' }, { player: 'a', amount: 200, hand: 'Straight' }] })
  assert.equal(handCall(view({}, BLINDS)), null)
})

test('the call names the winners of the largest pot: both sides of a chop with an odd chip, one of two equal pots', () => {
  const chop = view({ showdown: [{ winners: ['a', 'b'], name: 'Two pair', five: [], amount: 125 }] },
    [...BLINDS, { player: 'a', kind: 'win', amount: 63, hand: 'Two pair' }, { player: 'b', kind: 'win', amount: 62, hand: 'Two pair' }])
  assert.deepEqual(callLeaders(chop, handCall(chop)!).map((w) => w.player), ['a', 'b'])
  const sides = view({ showdown: [{ winners: ['a'], name: 'Flush', five: [], amount: 600 }, { winners: ['b'], name: 'Two pair', five: [], amount: 600 }] },
    [...BLINDS, { player: 'b', kind: 'win', amount: 600, hand: 'Two pair' }, { player: 'a', kind: 'win', amount: 600, hand: 'Flush' }])
  assert.deepEqual(callLeaders(sides, handCall(sides)!).map((w) => w.player), ['a'])
  const muck = view({}, [...BLINDS, { player: 'a', kind: 'win', amount: 30 }])
  assert.deepEqual(callLeaders(muck, handCall(muck)!).map((w) => w.player), ['a'])
})

test('the pot is every chip in play: the gathered pots and the bets still in front of seats', () => {
  assert.equal(potInPlay(view({ pots: [300, 120], seats: [{ ...seat('a'), bet: 40 }, { ...seat('b'), bet: 80 }] })), 540)
})

test('each win % is held until the card that changed it has turned', () => {
  const flop = { a: 0.6, b: 0.4 }
  const turn = { a: 0.1, b: 0.9 }
  let seen: OddsSeen | null = null
  const show = (over: Partial<PokerView>, turned: number) => {
    const out = oddsShown(seen, view(over), turned)
    seen = out.seen
    return out.odds
  }
  assert.equal(show({ board: ['2c', '3c', '4c'], equity: flop }, 3), flop)
  assert.equal(show({ board: ['2c', '3c', '4c', '5c'], equity: turn }, 3), flop, 'the turn card is in the air')
  assert.equal(show({ board: ['2c', '3c', '4c', '5c'], equity: turn }, 4), turn)
  assert.equal(show({ board: ['2c', '3c', '4c', '5c', '6c'], equity: null }, 5), null)
  assert.equal(show({ handNo: 2, board: ['2c', '3c', '4c'], equity: turn }, 0), null, 'a new hand forgets the last one')
})

test('the win cue waits for the call and the bust cue plays with its stamp, not with the next deal', () => {
  const cards = ['As', 'Ks'] as [string, string]
  const before = view({}, BLINDS)
  const seats = [{ ...seat('a'), cards }, { ...seat('b'), cards, stack: 0, allIn: true }]
  const shown = view({ phase: 'showdown', actor: null, actBy: null, phaseEnds: 15_000, seats }, [...BLINDS, { player: 'a', kind: 'win', amount: 900 }])
  assert.deepEqual(pokerCues(before, shown, 'board'), [
    { cue: 'poker-win', offsetMs: POKER_BEATS.firstTurnMs + POKER_BEATS.turnGapMs + POKER_BEATS.afterTurnMs },
    { cue: 'poker-bust', offsetMs: 5000 - POKER_BEATS.bustMs },
  ])
  const next = view({ handNo: 2, phase: 'deal', seats: [seat('a'), { ...seat('b'), busted: true }] }, [...BLINDS, { player: 'a', kind: 'win', amount: 900 }, { player: 'b', kind: 'bust', amount: 2 }])
  assert.deepEqual(pokerCues(shown, next, 'board'), [])
})

test('the newest shove is the last all in of the hand, or a blind that put its seat all in when no shove follows', () => {
  const allIn = (player: string) => ({ ...seat(player), allIn: true })
  const shoves = [...BLINDS, { player: 'c', kind: 'allIn' as const, amount: 300 }, { player: 'a', kind: 'allIn' as const, amount: 900 }, { player: 'b', kind: 'call' as const, amount: 900 }]
  assert.equal(newestShove(view({ seats: [allIn('a'), seat('b'), allIn('c')] }, shoves)), 'a')
  assert.equal(newestShove(view({ seats: [seat('a'), allIn('b'), seat('c')] }, BLINDS)), 'b', 'a big blind that took the whole stack')
  assert.equal(newestShove(view({ seats: [seat('a'), allIn('b'), allIn('c')] }, [...BLINDS, { player: 'c', kind: 'allIn', amount: 300 }])), 'c')
  const lastHand = [{ player: 'c', kind: 'allIn' as const, amount: 300 }, { player: 'c', kind: 'win' as const, amount: 600 }, ...BLINDS]
  assert.equal(newestShove(view({ seats: [seat('a'), seat('b'), seat('c')] }, lastHand)), null, 'a shove from the hand before')
})

test('the bust stamp lands at least 150 ms after the winner\'s count-up ends, and inside the showdown, for two, four and six hands', () => {
  const cards = ['As', 'Ks'] as [string, string]
  for (const hands of [2, 4, 6]) {
    const ids = Array.from({ length: hands }, (_, k) => String.fromCharCode(97 + k))
    const seats = ids.map((id, k) => ({ ...seat(id), cards, ...(k === 1 ? { stack: 0, allIn: true } : {}) }))
    const ends = 20_000
    const start = ends - POKER_SHOWDOWN_MS
    const shown = view({ phase: 'showdown', actor: null, actBy: null, phaseEnds: ends, seats, showdown: [{ winners: ['a'], name: 'Two pair', five: [], amount: 900 }] },
      [...BLINDS, { player: 'a', kind: 'win', amount: 900, hand: 'Two pair' }])
    let stamp = start
    while (pokerMoment(shown, stamp).at !== 'bust') stamp += 1
    const callAt = start + [...Array(POKER_SHOWDOWN_MS).keys()].find((t) => pokerMoment(shown, start + t).at === 'win')!
    const counted = callAt + POKER_BEATS.payAfterMs + POKER_BEATS.payMs + POKER_BEATS.countMs
    assert.ok(stamp - counted >= 150, `${hands} hands: stamp ${stamp - counted} ms after the count-up`)
    assert.ok(stamp < ends, `${hands} hands: stamp at ${stamp} after the showdown ends at ${ends}`)
    assert.equal(start + showdownBustMs(shown), stamp)
  }
})

test('a runout turns the lowest chance first and the leader last, seat order breaking ties', () => {
  assert.deepEqual(runoutOrder(['bo', 'cy', 'fay'], { bo: 0.741, cy: 0.068, fay: 0.191 }), ['cy', 'fay', 'bo'])
  assert.deepEqual(runoutOrder(['ada', 'bo', 'cy', 'di'], { ada: 0.3, bo: 0.2, cy: 0.3, di: 0.2 }), ['bo', 'di', 'ada', 'cy'])
  assert.deepEqual(runoutOrder(['ada', 'bo'], null), ['ada', 'bo'])
})

test('the runout leader is the highest chance, a tie marks both, and no chances mark no one', () => {
  assert.deepEqual(runoutLeaders({ bo: 0.741, cy: 0.068, fay: 0.191 }), ['bo'])
  assert.deepEqual(runoutLeaders({ bo: 4 / 42, cy: 34 / 42, fay: 4 / 42 }), ['cy'])
  assert.deepEqual(runoutLeaders({ bo: 0.45, cy: 0.1, fay: 0.45 }), ['bo', 'fay'])
  assert.deepEqual(runoutLeaders(null), [])
  assert.deepEqual(runoutLeaders({ bo: 1, cy: 0.5, fay: 0 }, 5), ['bo', 'cy'])
  assert.deepEqual(runoutLeaders({}), [])
})

test('madeCards lights only the cards that make the hand: repeats, all five for straights/flushes, or the single high card', () => {
  assert.deepEqual(madeCards(['Qh', 'Qd', 'Jd', '9s', '6c']), { made: ['Qh', 'Qd'], kickers: ['Jd', '9s', '6c'] })
  assert.deepEqual(madeCards(['As', 'Ks', 'Ah', 'Kd', '9h']), { made: ['As', 'Ks', 'Ah', 'Kd'], kickers: ['9h'] })
  assert.deepEqual(madeCards(['8h', '8d', '8s', 'Ah', 'Kd']), { made: ['8h', '8d', '8s'], kickers: ['Ah', 'Kd'] })
  assert.deepEqual(madeCards(['9h', '9d', '9s', '9c', 'Kd']), { made: ['9h', '9d', '9s', '9c'], kickers: ['Kd'] })
  assert.deepEqual(madeCards(['Qh', 'Qd', 'Qs', '6c', '6h']), { made: ['Qh', 'Qd', 'Qs', '6c', '6h'], kickers: [] })
  assert.deepEqual(madeCards(['Ah', '9h', '7h', '4h', '2h']), { made: ['Ah', '9h', '7h', '4h', '2h'], kickers: [] })
  assert.deepEqual(madeCards(['9h', '8d', '7s', '6c', '5h']), { made: ['9h', '8d', '7s', '6c', '5h'], kickers: [] })
  assert.deepEqual(madeCards(['Ah', '5d', '4s', '3c', '2h']), { made: ['Ah', '5d', '4s', '3c', '2h'], kickers: [] })
  assert.deepEqual(madeCards(['Ah', 'Kd', '9s', '6c', '2h']), { made: ['Ah'], kickers: ['Kd', '9s', '6c', '2h'] })
})

test('a chance reads as a percentage before the river, and at five cards as 100%, Split or nothing', () => {
  assert.equal(chanceWords(0.741, 3), '74%')
  assert.equal(chanceWords(0, 4), '0%')
  assert.equal(chanceWords(1, 5), '100%')
  assert.equal(chanceWords(1 / 3, 5), 'Split')
  assert.equal(chanceWords(0.5, 5), 'Split')
  assert.equal(chanceWords(0, 5), null)
})
