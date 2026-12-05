import test from 'node:test'
import assert from 'node:assert/strict'
import type { MinigameFrame, PokerFeedEntry, PokerSeatView, State } from '../shared/protocol.ts'
import { classifyGesture, dealTimes, handCall, lastAction, oddsShown, phonePlate, peekTip, pokerClockCue, pokerCues, pokerLight, pokerMoment, potInPlay, raiseStops, roundSaid, seatPositions, stackShown, ELLIPSE, LEVEL_AFTER_BUST_MS, POKER_BEATS, type OddsSeen, type PokerView, type TracePoint } from './poker.ts'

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

const BLINDS: Omit<PokerFeedEntry, 'id'>[] = [{ player: 'a', kind: 'blind', amount: 10 }, { player: 'b', kind: 'blind', amount: 20 }]
const three = () => [seat('a'), seat('b'), seat('c')]

test('the moment while betting is the actor, and their last five seconds are the clock', () => {
  const act = pokerMoment(view({}, BLINDS), 40_000 - POKER_BEATS.clockMs - 1)
  assert.deepEqual([act.at, act.players, act.clock, act.until], ['act', ['a'], false, 40_000 - POKER_BEATS.clockMs])
  assert.equal(pokerMoment(view({}, BLINDS), 40_000 - POKER_BEATS.clockMs).clock, true)
  const away = view({ seats: [{ ...seat('a'), away: true }, seat('b')], actBy: 12_000 }, BLINDS)
  assert.equal(pokerMoment(away, 11_000).clock, false, 'an away seat is folded by a short clock, which is not a countdown')
})

test('a shove on this street is the all-in moment until its chips are gathered', () => {
  const shoved = view({ seats: [seat('a'), { ...seat('b'), bet: 500, allIn: true }] }, [...BLINDS, { player: 'b', kind: 'allIn', amount: 500 }])
  assert.deepEqual([pokerMoment(shoved, 0).at, pokerMoment(shoved, 0).shover], ['allIn', 'b'])
  const nextStreet = view({ seats: [seat('a'), { ...seat('b'), allIn: true }, seat('c')], street: 'flop' }, [...BLINDS, { player: 'b', kind: 'allIn', amount: 500 }])
  assert.equal(pokerMoment(nextStreet, 0).at, 'act')
})

test('a runout names who is in the hand and who shoved last', () => {
  const run = view({ phase: 'runout', runout: true, actor: null, actBy: null, seats: [seat('a'), { ...seat('b'), folded: true }, seat('c')] },
    [...BLINDS, { player: 'c', kind: 'allIn', amount: 500 }, { player: 'a', kind: 'call', amount: 500 }])
  const moment = pokerMoment(run, 0)
  assert.deepEqual([moment.at, moment.players, moment.shover], ['runout', ['a', 'c'], 'c'])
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
  assert.deepEqual([moment.at, moment.call, moment.until], ['win', { winners: [{ player: 'a', amount: 30 }], split: false }, 14_000])
})

test('the deal after the bust that leaves two is the heads-up moment; a later deal is a deal', () => {
  const seats = [seat('a'), seat('b'), { ...seat('c'), busted: true, place: 3 }]
  const first = view({ phase: 'deal', actor: null, actBy: null, phaseEnds: 12_000, seats }, [{ player: 'c', kind: 'bust', amount: 3 }, { player: null, kind: 'level', amount: 40 }, ...BLINDS])
  assert.deepEqual([pokerMoment(first, 0).at, pokerMoment(first, 0).players], ['headsUp', ['a', 'b']])
  const later = view({ phase: 'deal', actor: null, actBy: null, seats }, [{ player: 'c', kind: 'bust', amount: 3 }, ...BLINDS, { player: 'a', kind: 'win', amount: 30 }, ...BLINDS])
  assert.equal(pokerMoment(later, 0).at, 'deal')
  assert.equal(pokerMoment(view({ phase: 'deal', actor: null, actBy: null, seats: three() }, [{ player: 'd', kind: 'bust', amount: 4 }, ...BLINDS]), 0).at, 'deal')
})

test('the call lists every winner of the hand with their amount, largest first, and knows a split pot', () => {
  const split = view({ showdown: [{ winners: ['a', 'b'], name: 'Straight', five: [], amount: 400 }] },
    [{ player: 'c', kind: 'win', amount: 999 }, ...BLINDS, { player: 'a', kind: 'win', amount: 200, hand: 'Straight' }, { player: 'b', kind: 'win', amount: 320, hand: 'Straight' }])
  assert.deepEqual(handCall(split), { winners: [{ player: 'b', amount: 320, hand: 'Straight' }, { player: 'a', amount: 200, hand: 'Straight' }], split: true })
  assert.equal(handCall(view({}, BLINDS)), null)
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

test('what a seat said clears when the betting round closes and ignores the round before', () => {
  const feed = [...BLINDS, { player: 'a', kind: 'call' as const, amount: 20 }, { player: 'b', kind: 'check' as const }, { player: 'a', kind: 'bet' as const, amount: 40 }]
  const betting = { seats: [{ ...seat('a'), bet: 40 }, seat('b')] }
  assert.deepEqual([...roundSaid(view(betting, feed), 4)].map(([id, entry]) => [id, entry.kind]), [['a', 'bet']])
  assert.deepEqual([...roundSaid(view(betting, feed), 0).keys()], ['a', 'b'])
  assert.deepEqual([...roundSaid(view({}, feed), 0).keys()], ['b'], 'a bet whose chips are gathered is the round before')
  assert.equal(roundSaid(view({ ...betting, phase: 'reveal' }, feed), 0).size, 0)
})

test('the light follows the hand: standby, the actor in their colour, the clock, gold for the call, red for a bust, the show for the champion', () => {
  const state = (phase: string) => ({ minigame: { id: 'poker', matchId: 'm', phase }, players: [{ id: 'a', hue: 0 }, { id: 'b', hue: 3 }], grouping: 'solo', teams: [] }) as unknown as State
  const lit = (over: Partial<PokerView>, feed: Omit<PokerFeedEntry, 'id'>[], now: number) =>
    pokerLight(state('playing'), { ...view(over, feed), id: 'poker', role: 'board', tick: 0 } as MinigameFrame, now)
  assert.deepEqual(pokerLight(state('playing'), null, 0), { light: 'standby' })
  assert.deepEqual(pokerLight(state('results'), null, 0), { light: 'show' })
  assert.equal(lit({ phase: 'deal', actor: null }, BLINDS, 0).light, 'standby')
  const act = lit({}, BLINDS, 20_000)
  assert.deepEqual([act.light, act.until], ['spot', 40_000 - POKER_BEATS.clockMs])
  assert.ok(act.color && act.color !== lit({ actor: 'b' }, BLINDS, 20_000).color, 'the beam takes the colour of the player to act')
  assert.deepEqual(lit({}, BLINDS, 36_000), { light: 'clock' })
  const shown = { phase: 'showdown' as const, runout: true, actor: null, actBy: null, phaseEnds: 15_000, seats: [seat('a'), { ...seat('b'), stack: 0, allIn: true }] }
  const won = [...BLINDS, { player: 'a', kind: 'win' as const, amount: 900 }]
  assert.deepEqual(lit(shown, won, 10_000), { light: 'gold', until: 15_000 - POKER_BEATS.bustMs })
  assert.deepEqual(lit(shown, won, 14_000), { light: 'red', until: 15_000 })
  const duel = [seat('a'), { ...seat('b'), stack: 0, allIn: true }, { ...seat('c'), folded: true }]
  const shoved = [...BLINDS, { player: 'b', kind: 'allIn' as const, amount: 480 }, { player: 'a', kind: 'call' as const, amount: 470 }]
  const running = lit({ phase: 'runout', runout: true, actor: null, actBy: null, seats: duel }, shoved, 0)
  assert.deepEqual([running.light, running.beams?.left.color, running.beams?.right.color], ['spot', lit({ actor: 'b' }, BLINDS, 20_000).color, act.color],
    'two players all in: a beam each, the left beam to the player seated on the left')
  const out = lit({ ...shown, seats: duel }, [...shoved, { player: 'a', kind: 'win', amount: 960 }], 14_000)
  assert.deepEqual([out.light, out.beams?.left.cut, out.beams?.right.cut], ['red', true, undefined], 'the bust cuts the busted player\'s beam')
  assert.equal(lit({ seats: duel.map((s) => ({ ...s, allIn: false })) }, BLINDS, 20_000).beams, undefined)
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
