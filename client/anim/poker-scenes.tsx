import { useEffect, useState } from 'preact/hooks'
import type { Card, MinigameFrame, PokerFeedEntry, PokerPrivate, PokerSeatView, PokerShared, State } from '../../shared/protocol.ts'
import { POKER_SHOWDOWN_MS } from '../../shared/protocol.ts'
import { HUE_ORDER } from '../../shared/hues.ts'
import { PokerBoard } from '../PokerBoard.tsx'
import { PokerPlayer } from '../PokerPlayer.tsx'
import type { Scenario } from './scenarios.tsx'

type Step = [at: number, name: string, change: (view: PokerShared, t0: number) => PokerShared]
type Script = { shotSec?: number; start: (t0: number) => PokerShared; steps: Step[] }

const SIX = ['Ada', 'Bo', 'Cy', 'Di', 'Eve', 'Fay'].map((name, i) => ({ id: name.toLowerCase(), name, hue: HUE_ORDER[i], connected: true }))
const FLOP: Card[] = ['Ah', 'Kd', '7c']
const RIVER: Card[] = ['Ah', 'Kd', '7c', '2s', '9h']
const HOLE: Record<string, [Card, Card]> = { bo: ['As', 'Ks'], cy: ['8h', '8d'], eve: ['Qc', 'Jc'], fay: ['Qc', 'Jc'] }

const seat = (player: string, over: Partial<PokerSeatView> = {}): PokerSeatView =>
  ({ player, stack: 1000, bet: 0, button: false, sb: false, bb: false, folded: false, allIn: false, busted: false, place: null, away: false, cards: null, ...over })

function table(t0: number, seats: Record<string, Partial<PokerSeatView>>, over: Partial<PokerShared>, feed: Omit<PokerFeedEntry, 'id'>[]): PokerShared {
  return {
    phase: 'bet', street: 'flop', handNo: 7, sb: 10, bb: 20, actor: null, actBy: null, nextLevelAt: t0 + 97_000,
    seats: SIX.map((p, i) => seat(p.id, { button: i === 3, sb: i === 4, bb: i === 5, ...seats[p.id] })),
    board: FLOP, pots: [120], showdown: null, equity: null, runout: false, reactions: [], phaseEnds: null,
    feed: [{ player: 'eve', kind: 'blind' as const, amount: 10 }, { player: 'fay', kind: 'blind' as const, amount: 20 }, ...feed].map((entry, i) => ({ id: i + 1, ...entry })),
    ...over,
  }
}

const said = (view: PokerShared, ...entries: Omit<PokerFeedEntry, 'id'>[]) => {
  const top = Math.max(0, ...view.feed.map((entry) => entry.id))
  return [...view.feed, ...entries.map((entry, i) => ({ id: top + i + 1, ...entry }))]
}
const seated = (view: PokerShared, ...changes: Record<string, Partial<PokerSeatView>>[]) =>
  view.seats.map((s) => Object.assign({}, s, ...changes.map((change) => change[s.player] ?? {})))
const shown = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, { cards: HOLE[id] }]))
const gathered = (view: PokerShared) => view.seats.map((s) => ({ ...s, bet: 0 }))

const OUT = { ada: { folded: true }, di: { folded: true }, eve: { folded: true } }
const RIVER_BET = (t0: number, over: Record<string, Partial<PokerSeatView>>, pots: number[], actor: string) =>
  table(t0, { ...OUT, ...over }, { street: 'river', board: RIVER, pots, actor, actBy: t0 + 30_000 }, [{ player: 'bo', kind: 'bet', amount: 200 }])

const RUNOUT: Script = {
  start: (t0) => table(t0, { ...OUT, bo: { bet: 470, stack: 0, allIn: true }, cy: { stack: 900 }, fay: { bet: 210, stack: 0, allIn: true } },
    { actor: 'cy', actBy: t0 + 30_000 }, [{ player: 'fay', kind: 'allIn', amount: 210 }, { player: 'bo', kind: 'allIn', amount: 470 }]),
  steps: [
    [300, 'Cy calls: the runout', (v) => ({ ...v, phase: 'runout', runout: true, actor: null, actBy: null, pots: [750, 520],
      seats: gathered({ ...v, seats: seated(v, { cy: { stack: 430 } }, shown('bo', 'cy', 'fay')) }),
      equity: { bo: 0.78, cy: 0.1, fay: 0.12 }, feed: said(v, { player: 'cy', kind: 'call', amount: 470 }) })],
    [2_800, 'The turn: the ten of spades', (v) => ({ ...v, street: 'turn', board: [...FLOP, 'Ts'], equity: { bo: 0.09, cy: 0.05, fay: 0.86 } })],
  ],
}

const SCRIPTS: Record<string, Script> = {
  'poker-act-clock': {
    shotSec: 8,
    start: (t0) => table(t0, { ada: { folded: true } }, { actor: 'bo', actBy: t0 + 60_000 }, [{ player: 'ada', kind: 'fold' }]),
    steps: [
      [0, 'Bo bets 120, Cy to act', (v, t0) => ({ ...v, seats: seated(v, { bo: { bet: 120, stack: 880 } }), actor: 'cy', actBy: t0 + 8_000, feed: said(v, { player: 'bo', kind: 'bet', amount: 120 }) })],
      [8_000, 'Cy times out', (v, t0) => ({ ...v, seats: seated(v, { cy: { folded: true } }), actor: 'di', actBy: t0 + 38_000, feed: said(v, { player: 'cy', kind: 'fold', auto: true }) })],
    ],
  },
  'poker-bet-street': {
    start: (t0) => table(t0, { ada: { folded: true } }, { actor: 'bo', actBy: t0 + 30_000 }, [{ player: 'ada', kind: 'fold' }]),
    steps: [
      [300, 'Bo bets 120', (v) => ({ ...v, seats: seated(v, { bo: { bet: 120, stack: 880 } }), actor: 'cy', feed: said(v, { player: 'bo', kind: 'bet', amount: 120 }) })],
      [1_300, 'Cy calls', (v) => ({ ...v, seats: seated(v, { cy: { bet: 120, stack: 880 } }), actor: 'di', feed: said(v, { player: 'cy', kind: 'call', amount: 120 }) })],
      [2_100, 'Di folds', (v) => ({ ...v, seats: seated(v, { di: { folded: true } }), actor: 'eve', feed: said(v, { player: 'di', kind: 'fold' }) })],
      [2_700, 'Eve folds', (v) => ({ ...v, seats: seated(v, { eve: { folded: true } }), actor: 'fay', feed: said(v, { player: 'eve', kind: 'fold' }) })],
      [3_500, 'Fay calls: the street closes', (v) => ({ ...v, phase: 'reveal', actor: null, actBy: null, pots: [480], seats: gathered({ ...v, seats: seated(v, { fay: { stack: 880 } }) }), feed: said(v, { player: 'fay', kind: 'call', amount: 120 }) })],
      [4_800, 'The turn, Fay to act', (v, t0) => ({ ...v, phase: 'bet', street: 'turn', board: [...FLOP, '2s'], actor: 'fay', actBy: t0 + 34_800 })],
    ],
  },
  'poker-late-sweep': {
    start: (t0) => table(t0, { ada: { folded: true }, eve: { folded: true }, fay: { folded: true }, bo: { bet: 120, stack: 880 } }, { actor: 'cy', actBy: t0 + 30_000 },
      [{ player: 'ada', kind: 'fold' }, { player: 'bo', kind: 'bet', amount: 120 }]),
    steps: [
      [300, 'Cy calls', (v, t0) => ({ ...v, seats: seated(v, { cy: { bet: 120, stack: 880 } }), actor: 'di', actBy: t0 + 30_300, feed: said(v, { player: 'cy', kind: 'call', amount: 120 }) })],
      [600, 'Di folds: the street closes while the call still slides', (v) => ({ ...v, phase: 'reveal', actor: null, actBy: null, pots: [360], seats: gathered({ ...v, seats: seated(v, { di: { folded: true } }) }), feed: said(v, { player: 'di', kind: 'fold' }) })],
      [2_600, 'The turn, Bo to act', (v, t0) => ({ ...v, phase: 'bet', street: 'turn', board: [...FLOP, '2s'], actor: 'bo', actBy: t0 + 32_600 })],
    ],
  },
  'poker-shove': {
    start: (t0) => table(t0, { ada: { folded: true } }, { actor: 'bo', actBy: t0 + 30_000 }, [{ player: 'ada', kind: 'fold' }]),
    steps: [
      [300, 'Bo shoves', (v, t0) => ({ ...v, seats: seated(v, { bo: { bet: 1_000, stack: 0, allIn: true } }), actor: 'cy', actBy: t0 + 30_300, feed: said(v, { player: 'bo', kind: 'allIn', amount: 1_000 }) })],
    ],
  },
  'poker-runout-turn': RUNOUT,
  'poker-runout-river': { ...RUNOUT, steps: [...RUNOUT.steps,
    [5_300, 'The river: the king of hearts', (v) => ({ ...v, street: 'river', board: [...FLOP, 'Ts', 'Kh'], equity: { bo: 1, cy: 0, fay: 0 } })]] },
  'poker-showdown-beats': {
    start: (t0) => RIVER_BET(t0, { bo: { bet: 200, stack: 430 }, cy: { bet: 200, stack: 430 }, fay: { stack: 630 } }, [340], 'fay'),
    steps: [
      [300, 'Fay calls: the showdown', (v, t0) => ({ ...v, phase: 'showdown', actor: null, actBy: null, pots: [940], phaseEnds: t0 + 300 + POKER_SHOWDOWN_MS,
        seats: gathered({ ...v, seats: seated(v, { bo: { stack: 1_370 }, fay: { stack: 430 } }, shown('bo', 'cy', 'fay')) }),
        showdown: [{ winners: ['bo'], name: 'Two pair', five: ['As', 'Ks', 'Ah', 'Kd', '9h'], amount: 940 }],
        feed: said(v, { player: 'fay', kind: 'call', amount: 200 }, { player: 'bo', kind: 'win', amount: 940, hand: 'Two pair' }) })],
    ],
  },
  'poker-showdown-bust': {
    start: (t0) => RIVER_BET(t0, { bo: { bet: 200, stack: 430 }, cy: { stack: 630 }, fay: { stack: 0, allIn: true } }, [630, 240], 'cy'),
    steps: [
      [300, 'Cy calls: the showdown', (v, t0) => ({ ...v, phase: 'showdown', actor: null, actBy: null, pots: [630, 640], phaseEnds: t0 + 300 + POKER_SHOWDOWN_MS,
        seats: gathered({ ...v, seats: seated(v, { bo: { stack: 1_700 }, cy: { stack: 430 } }, shown('bo', 'cy', 'fay')) }),
        showdown: [{ winners: ['bo'], name: 'Two pair', five: ['As', 'Ks', 'Ah', 'Kd', '9h'], amount: 630 }, { winners: ['bo'], name: 'Two pair', five: ['As', 'Ks', 'Ah', 'Kd', '9h'], amount: 640 }],
        feed: said(v, { player: 'cy', kind: 'call', amount: 200 }, { player: 'bo', kind: 'win', amount: 1_270, hand: 'Two pair' }) })],
    ],
  },
  'poker-heads-up-call': {
    start: (t0) => table(t0, {
      ada: { busted: true, place: 5 }, di: { busted: true, place: 4, button: false }, fay: { busted: true, place: 6, bb: false },
      bo: { stack: 2_890, button: true, folded: true }, cy: { stack: 2_240, sb: true }, eve: { bet: 790, stack: 0, allIn: true, sb: false },
    }, { street: 'river', board: RIVER, pots: [0], actor: 'cy', actBy: t0 + 30_000 }, [{ player: 'eve', kind: 'allIn', amount: 790 }]),
    steps: [
      [300, 'Cy calls: the showdown', (v, t0) => ({ ...v, phase: 'showdown', actor: null, actBy: null, pots: [1_580], phaseEnds: t0 + 300 + POKER_SHOWDOWN_MS,
        seats: gathered({ ...v, seats: seated(v, { cy: { stack: 3_030 } }, shown('cy', 'eve')) }),
        showdown: [{ winners: ['cy'], name: 'Pair of eights', five: ['8h', '8d', 'Ah', 'Kd', '9h'], amount: 1_580 }],
        feed: said(v, { player: 'cy', kind: 'call', amount: 790 }, { player: 'cy', kind: 'win', amount: 1_580, hand: 'Pair of eights' }) })],
      [300 + POKER_SHOWDOWN_MS, 'Eve is out: the next hand deals heads-up', (v, t0) => ({ ...v, handNo: 8, phase: 'deal', street: 'preflop', board: [], pots: [], runout: false, showdown: null, sb: 40, bb: 80,
        phaseEnds: t0 + 300 + POKER_SHOWDOWN_MS + 1_400,
        seats: seated(v, { eve: { busted: true, place: 3, allIn: false, cards: null }, bo: { folded: false, bet: 40, stack: 2_850, sb: true, button: true }, cy: { cards: null, bet: 80, stack: 2_950, bb: true, sb: false } })
          .map((s) => s.player === 'di' || s.player === 'eve' || s.player === 'fay' ? { ...s, button: false, sb: false, bb: false } : s),
        feed: said(v, { player: 'eve', kind: 'bust', amount: 3 }, { player: 'bo', kind: 'blind', amount: 40 }, { player: 'cy', kind: 'blind', amount: 80 }) })],
    ],
  },
  'poker-split-call': {
    start: (t0) => table(t0, { ...OUT, bo: { folded: true }, cy: { bet: 200, stack: 1_000 }, fay: { stack: 1_200 } },
      { street: 'river', board: ['Ah', 'Ad', 'Kc', 'Ks', 'Qh'], pots: [140], actor: 'fay', actBy: t0 + 30_000 }, [{ player: 'cy', kind: 'bet', amount: 200 }]),
    steps: [
      [300, 'Fay calls: the board plays', (v, t0) => ({ ...v, phase: 'showdown', actor: null, actBy: null, pots: [540], phaseEnds: t0 + 300 + POKER_SHOWDOWN_MS,
        seats: gathered({ ...v, seats: seated(v, { cy: { stack: 1_270, cards: ['2c', '3d'] }, fay: { stack: 1_270, cards: ['4h', '5s'] } }) }),
        showdown: [{ winners: ['cy', 'fay'], name: 'Two pair', five: ['Ah', 'Ad', 'Kc', 'Ks', 'Qh'], amount: 540 }],
        feed: said(v, { player: 'fay', kind: 'call', amount: 200 }, { player: 'cy', kind: 'win', amount: 270, hand: 'Two pair' }, { player: 'fay', kind: 'win', amount: 270, hand: 'Two pair' }) })],
    ],
  },
  'poker-side-pot-call': {
    start: (t0) => table(t0, { ...OUT, bo: { bet: 200, stack: 430 }, cy: { stack: 630 }, fay: { stack: 0, allIn: true } },
      { street: 'river', board: ['Ah', 'Kd', '7c', '8s', '9h'], pots: [750, 120], actor: 'cy', actBy: t0 + 30_000 }, [{ player: 'bo', kind: 'bet', amount: 200 }]),
    steps: [
      [300, 'Cy calls: main and side pot', (v, t0) => ({ ...v, phase: 'showdown', actor: null, actBy: null, pots: [750, 520], phaseEnds: t0 + 300 + POKER_SHOWDOWN_MS,
        seats: gathered({ ...v, seats: seated(v, { bo: { stack: 950, cards: ['As', 'Ks'] }, cy: { stack: 430, cards: ['Qc', 'Jc'] }, fay: { stack: 750, allIn: false, cards: ['8h', '8d'] } }) }),
        showdown: [{ winners: ['fay'], name: 'Three eights', five: ['8h', '8d', '8s', 'Ah', 'Kd'], amount: 750 }, { winners: ['bo'], name: 'Two pair', five: ['As', 'Ks', 'Ah', 'Kd', '9h'], amount: 520 }],
        feed: said(v, { player: 'cy', kind: 'call', amount: 200 }, { player: 'fay', kind: 'win', amount: 750, hand: 'Three eights' }, { player: 'bo', kind: 'win', amount: 520, hand: 'Two pair' }) })],
    ],
  },
}

function room(run: number, shotSec: number): State {
  return {
    grouping: 'solo', players: SIX, teams: [], scores: {},
    minigame: { id: 'poker', matchId: `scene-${run}`, phase: 'playing', participants: SIX.map((p) => p.id), options: { durationSec: 0, seed: 7, shotSec } },
  } as unknown as State
}

function mine(view: PokerShared, me: string): PokerPrivate {
  const seat = view.seats.find((s) => s.player === me)!
  const high = Math.max(...view.seats.map((s) => s.bet))
  const call = Math.min(seat.stack, high - seat.bet)
  const legal = view.phase === 'bet' && view.actor === me
    ? { canCheck: call === 0, call, canRaise: seat.stack > call, canAllIn: seat.stack > 0, minTo: Math.max(view.bb, high * 2), maxTo: seat.bet + seat.stack }
    : null
  return { hole: seat.busted ? null : HOLE[me] ?? null, legal, canShow: false, place: seat.place }
}

function PokerScene({ lead, script, me }: { lead: boolean; script: Script; me?: string }) {
  const [run, setRun] = useState(0)
  const [shown, setShown] = useState<{ step: string; view: PokerShared }>(() => ({ step: 'lead', view: script.start(Date.now()) }))
  useEffect(() => {
    if (lead) {
      setRun((n) => n + 1)
      setShown({ step: 'lead', view: script.start(Date.now()) })
      return
    }
    const t0 = Date.now()
    let view = script.start(t0)
    const timers = script.steps.map(([at, step, change]) => {
      view = change(view, t0)
      const next = view
      return setTimeout(() => setShown({ step, view: next }), at)
    })
    return () => { for (const timer of timers) clearTimeout(timer) }
  }, [lead])
  const state = room(run, script.shotSec ?? 30)
  const frame: MinigameFrame = { ...shown.view, id: 'poker', matchId: `scene-${run}`, role: 'board', tick: 0, serverTime: Date.now() }
  const phone: MinigameFrame | null = me ? { ...shown.view, ...mine(shown.view, me), id: 'poker', matchId: `scene-${run}`, role: 'player', tick: 0, serverTime: Date.now() } : null
  if (phone) return <div class="poker-scene poker-scene--phone" data-step={shown.step}>
    <PokerPlayer key={run} state={state} frame={phone} now={Date.now} playerId={me!} connected send={() => {}} ack={null} touches={[]} />
  </div>
  return <div class="poker-scene poker-scene--board" data-step={shown.step}>
    <PokerBoard key={run} state={state} frame={frame} now={Date.now} touches={[]} join={false} />
  </div>
}

const pokerScenario = (id: string, label: string, note: string, phone?: { script: string; me: string }): Scenario =>
  ({ id, label, note, family: 'Poker', subject: '.poker-scene', dials: [], render: (lead) => <PokerScene lead={lead} script={SCRIPTS[phone?.script ?? id]} me={phone?.me} /> })

export const POKER_SCENES: Scenario[] = [
  pokerScenario('poker-act-clock', 'Whose turn, then the last five seconds', 'Real board under the rig. Bo bets and Cy is to act with an eight-second shot clock: the pool turns Cy\'s colour and the name steps up; the line settles to "Cy to call 120"; the disc\'s brass rim drains, and in the last five seconds its face lights, the numerals count 5 to 1, the rim pulses tally and the board ticks; Cy times out and folds.'),
  pokerScenario('poker-bet-street', 'A bet lands, the street closes', 'Real board. Bo bets, Cy calls, Di and Eve fold, Fay calls: each bet slides in and the centre pot counts up. The street closes, the bets sweep into the pot, the turn is dealt.'),
  pokerScenario('poker-late-sweep', 'A street closes while a call still slides', 'Real board. Cy calls Bo\'s bet and Di folds before Cy\'s chips reach the line: the call finishes its slide, then both bets sweep into the pot once.'),
  pokerScenario('poker-shove', 'A shove', 'Real board. Bo moves all in: "All in" slams in the call slot in tally, Bo\'s seat takes its tag and the room lights Bo\'s colour; when the hero leaves, the slot goes back to the pot.'),
  pokerScenario('poker-runout-turn', 'The runout: the turn changes the odds', 'Real board. Cy calls two shoves: the hands turn up one at a time, Cy\'s lowest chance first and Bo, the leader, last; then each seat shows its chance in chalk over a brass bar, Bo\'s larger and brass-lit under the only seat lamp. The turn card flies in with the old chances held; once it has turned Fay leads, and her chance and the lamp take the lead together.'),
  pokerScenario('poker-runout-river', 'The runout: the river decides', 'Real board. As the turn, then the river card lands: the king of hearts fills Bo\'s house, and once it has turned the lamp travels from Fay to Bo, whose chance reads 100% while every other seat goes to rest.'),
  pokerScenario('poker-showdown-beats', 'A showdown reached by betting', 'Real board. Fay calls on the river: three hands turn one at a time with Bo, the winner, last; Bo\'s name lands at the centre, the hand and amount fade in under it, Bo\'s two cards slide in beside the board row, the pot slides to Bo and the stack counts up and takes its stamp.'),
  pokerScenario('poker-showdown-bust', 'A showdown with a bust', 'Real board. Cy calls with Fay all in: the hands turn, Bo is called for both pots, and in the last beat Fay\'s seat is stamped "Out in 6th".'),
  pokerScenario('poker-heads-up-call', 'A bust between two, then heads-up is called', 'Real board. Cy and Eve are all in against each other with a beam each: Cy is called, Eve is stamped out in 3rd and Eve\'s beam cuts; the next hand deals with two players left and "Heads up" lands with Bo v Cy, a beam each.'),
  pokerScenario('poker-split-call', 'A split pot is called', 'Real board. The board plays on the river: both hands turn, Cy & Fay are called together, Cy\'s pair slides in left of the board row and Fay\'s right, and the line reads +270 each.'),
  pokerScenario('poker-side-pot-call', 'A main and a side pot are called', 'Real board. Fay, all in, wins the main pot with three eights and Bo takes the side pot with two pair: Fay is called at the centre, her eights slide in right of the board row, and Bo\'s side pot is named under the line.'),
  pokerScenario('poker-phone-clock', 'Phone: my turn and my last five seconds', 'Real phone, Cy\'s. Bo bets and it is my turn with an eight-second shot clock: the lamp drains with the clock and the last five seconds stand over my cards; the clock folds me and the rail view takes over.', { script: 'poker-act-clock', me: 'cy' }),
  pokerScenario('poker-phone-hold', 'Phone: hold to go all in', 'Real phone, Cy\'s. Bo shoves and it is my turn: press and hold All in to fill the plaque, let go early to drain it, tap for the hint. Nothing is sent.', { script: 'poker-shove', me: 'cy' }),
  pokerScenario('poker-phone-win', 'Phone: the win plate', 'Real phone, Bo\'s. Fay calls on the river: the plate waits for the board\'s call, then "+940 · Two pair" lands on my cards and the Stack counts up.', { script: 'poker-showdown-beats', me: 'bo' }),
  pokerScenario('poker-phone-out', 'Phone: all in, then out', 'Real phone, Fay\'s. I am all in with the tally plate up; Cy calls, the hands turn, and in the last beat my cards fade under the "Out" stamp.', { script: 'poker-showdown-bust', me: 'fay' }),
  pokerScenario('poker-phone-rail', 'Phone: the rail view through a runout', 'Real phone, Ada\'s, folded. Cy calls two shoves: the seats show each live player\'s win % and bar, the turn lands and the odds move once it has turned.', { script: 'poker-runout-turn', me: 'ada' }),
]
