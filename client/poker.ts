import type { MinigameFrame, PlayerId, PokerFeedEntry, PokerFlick, PokerSeatView, PokerShared, State } from '../shared/protocol.ts'
import { POKER_DEAL, POKER_SHOWDOWN_MS, pokerDealSpan } from '../shared/protocol.ts'
import { mulberry32 } from '../shared/random.ts'
import { matchFrame } from './minigame-info.ts'
import type { MatchLight } from './minigames.tsx'
import type { Cue } from './sound.ts'
import { dealSchedule } from './toss.ts'
import { colorForPlayer, ordinal } from './ui.ts'

export type PokerView = PokerShared & { matchId: string; serverTime: number }

export const GESTURE = {
  tapSlopPx: 10,
  doubleGapMs: 300,
  pressMs: 180,
  flickTravelPx: 60,
  flickSpeed: 0.8,
  flickMaxSpeed: 3,
  releaseMs: 80,
}

export const PEEK = { line: 0.25, lever: 2.5, tilt: 15, flex: 7, reach: 1.45, liftMs: 140, dropMs: 80 }

export type Point = { x: number; y: number }

export function peekTip(corner: Point, from: Point, finger: Point, w: number, p = PEEK): Point | null {
  const rise = from.y - finger.y
  if (rise * p.lever < 1) return null
  const up = Math.min(rise * p.lever, p.reach * w)
  const rad = Math.PI / 180
  const lean = Math.max(-Math.tan(p.tilt * rad), Math.min(-Math.tan((p.tilt - p.flex) * rad), (finger.x - from.x) / rise))
  return { x: corner.x + lean * up, y: corner.y - up }
}

export type TracePoint = { x: number; y: number; t: number }
export type Gesture = { kind: 'tap' | 'doubleTap' | 'flick' | 'press' | 'none'; flick?: PokerFlick }

export function classifyGesture(trace: TracePoint[], prevTapEnd: number | null, g = GESTURE): Gesture {
  if (!trace.length) return { kind: 'none' }
  const start = trace[0]
  const end = trace[trace.length - 1]
  const moved = Math.max(...trace.map((p) => Math.hypot(p.x - start.x, p.y - start.y)))
  const duration = end.t - start.t
  if (moved <= g.tapSlopPx) {
    if (duration >= g.pressMs) return { kind: 'press' }
    return { kind: prevTapEnd !== null && start.t - prevTapEnd <= g.doubleGapMs ? 'doubleTap' : 'tap' }
  }
  const from = trace.find((p) => p.t >= end.t - g.releaseMs) ?? start
  const dt = Math.max(1, end.t - from.t)
  const dx = end.x - from.x
  const dy = end.y - from.y
  const speed = Math.hypot(dx, dy) / dt
  if (start.y - end.y >= g.flickTravelPx && dy < 0 && speed >= g.flickSpeed) {
    const length = Math.hypot(dx, dy)
    return { kind: 'flick', flick: { dx: dx / length, dy: dy / length, speed: Math.min(1, speed / g.flickMaxSpeed) } }
  }
  return { kind: 'none' }
}

export const seedOf = (...parts: (string | number)[]) => {
  let h = 2166136261
  for (const ch of parts.join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

export function dealTimes(seats: PokerSeatView[], handNo: number): Map<number, [number, number]> {
  const buttonAt = seats.findIndex((seat) => seat.button)
  const live = seats.map((seat, i) => ({ seat, i })).filter(({ seat }) => !seat.busted)
  const start = Math.max(0, live.findIndex(({ i }) => i > buttonAt))
  const order = [...live.slice(start), ...live.slice(0, start)].map(({ i }) => i)
  const schedule = dealSchedule(order.length, POKER_DEAL.gapMs, POKER_DEAL.roundMs, pokerDealSpan(order.length), mulberry32(seedOf(handNo, 'deal')))
  return new Map(order.map((i, at) => [i, [schedule[at], schedule[order.length + at]]]))
}

export const lie = (spread: number, ...parts: (string | number)[]) => (mulberry32(seedOf('lie', ...parts))() * 2 - 1) * spread

export const holeRest = (handNo: number, seat: number, k: 0 | 1) => (k ? 3 : -2) + lie(2, handNo, seat, k)

export function showsRight(seats: number, seat: number, handNo: number): boolean {
  const at = seatPositions(seats)[seat]
  const dx = ELLIPSE.cx - at.x
  if (Math.abs(dx) > 1e-6) return dx > 0
  const tilt = (holeRest(handNo, seat, 0) + holeRest(handNo, seat, 1)) / 2
  return at.y > ELLIPSE.cy ? tilt <= 0 : tilt >= 0
}

export const ELLIPSE = { cx: 0.5, cy: 0.5, rx: 0.4, ry: 0.38 }

export function seatPositions(n: number): { x: number; y: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const angle = Math.PI / 2 + (2 * Math.PI * i) / n
    const x = ELLIPSE.cx + ELLIPSE.rx * Math.cos(angle)
    const y = ELLIPSE.cy + ELLIPSE.ry * Math.sin(angle)
    return i === 0 ? { x: ELLIPSE.cx, y: ELLIPSE.cy + ELLIPSE.ry } : { x, y }
  })
}

const TICK_FROM = 5
const LAST_FROM = 3
export const LEVEL_AFTER_BUST_MS = 700
export const FANFARE_AFTER_BUST_MS = 900
export const pokerClockCue = (before: number | null, after: number): Cue | null =>
  before !== null && after < before && after >= 1 && after <= TICK_FROM ? (after <= LAST_FROM ? 'tick-last' : 'poker-tick') : null

const stamps = (view: PokerShared) => view.phase === 'showdown' && view.seats.some((seat) => seat.allIn)

export function pokerCues(prev: PokerView | null, next: PokerView, who: 'board' | PlayerId): { cue: Cue; offsetMs?: number }[] {
  if (!prev || prev.matchId !== next.matchId) return []
  const out: Cue[] = []
  const add = (cue: Cue) => { if (!out.includes(cue)) out.push(cue) }
  const seen = Math.max(0, ...prev.feed.map((entry) => entry.id))
  const fresh = next.feed.filter((entry) => entry.id > seen)

  if (who === 'board') {
    const button = (view: PokerView) => view.seats.find((seat) => seat.button)?.player
    if (next.handNo > prev.handNo && button(next) !== button(prev)) add('poker-puck')
    if (next.runout && !prev.runout) add('poker-drumroll')
    for (const entry of fresh) {
      if (entry.kind === 'check') add('poker-check')
      else if (entry.kind === 'allIn') add('poker-allin')
      else if (entry.kind === 'win') add('poker-win')
      else if (entry.kind === 'bust' && !stamps(prev)) add('poker-bust')
      else if (entry.kind === 'level') add('poker-level')
    }
    const shown = next.phase === 'showdown' && prev.phase !== 'showdown'
    if (shown && stamps(next)) add('poker-bust')
    const reacted = Math.max(0, ...prev.reactions.map((r) => r.id))
    if (next.reactions.some((r) => r.id > reacted)) add('poker-react')
    return out.map((cue) => {
      if (cue === 'poker-win' && shown && showdownCallMs(next)) return { cue, offsetMs: showdownCallMs(next) }
      if (cue === 'poker-bust' && shown) return { cue, offsetMs: POKER_SHOWDOWN_MS - POKER_BEATS.bustMs }
      return cue === 'poker-level' && out.includes('poker-bust') ? { cue, offsetMs: LEVEL_AFTER_BUST_MS } : { cue }
    })
  }

  if (fresh.some((entry) => entry.player === who && entry.auto)) add('poker-auto')
  return out.map((cue) => ({ cue }))
}

export const POKER_RULES = "No-limit Hold'em to the last stack. Flick your cards up to fold, double tap to check or call. Blinds rise on the clock."

export function feedLine(entry: PokerFeedEntry, nameOf: (id: PlayerId) => string): string {
  const who = entry.player ? nameOf(entry.player) : ''
  const amount = (entry.amount ?? 0).toLocaleString()
  switch (entry.kind) {
    case 'fold': return `${who} ${entry.auto ? 'timed out' : 'folds'}`
    case 'check': return `${who} checks`
    case 'call': return `${who} calls ${amount}`
    case 'bet': return `${who} bets ${amount}`
    case 'raise': return `${who} raises to ${amount}`
    case 'allIn': return `${who} is all in for ${amount}`
    case 'blind': return `${who} posts ${amount}`
    case 'show': return `${who} shows`
    case 'win': return `${who} wins ${amount}${entry.hand ? ` with ${entry.hand.toLowerCase()}` : ''}`
    case 'bust': return `${who} is out in ${ordinal(entry.amount ?? 0)}`
    case 'level': return `Blinds up to ${Math.floor((entry.amount ?? 0) / 2).toLocaleString()} / ${amount}`
  }
}

const POT_SIZES: [number, string][] = [
  [1 / 3, '1/3 pot'], [1 / 2, '1/2 pot'], [2 / 3, '2/3 pot'], [3 / 4, '3/4 pot'], [1, 'Pot'], [1.5, '1.5× pot'], [2, '2× pot'],
]
const OPEN_SIZES: [number, string][] = [[2, '2 BB'], [2.5, '2.5 BB'], [3, '3 BB'], [4, '4 BB'], [5, '5 BB']]

export function raiseStops(
  { minTo, maxTo, highBet, pot, call, sb, bb, unopened }:
  { minTo: number; maxTo: number; highBet: number; pot: number; call: number; sb: number; bb: number; unopened: boolean },
): { to: number; label: string }[] {
  const stops = [{ to: minTo, label: 'Min' }]
  for (const [size, label] of unopened ? OPEN_SIZES : POT_SIZES) {
    const to = Math.round((unopened ? size * bb : highBet + size * (pot + call)) / sb) * sb
    if (to > stops[stops.length - 1].to && to < maxTo) stops.push({ to, label })
  }
  return stops
}

export type PhonePlate = { kind: 'win'; amount: number; hand?: string } | { kind: 'allIn'; amount: number } | { kind: 'out'; place: number | null }

export function phonePlate(view: PokerShared & { place: number | null }, moment: PokerMoment, me: PlayerId): PhonePlate | null {
  if (view.place !== null || (moment.at === 'bust' && moment.players.includes(me))) return { kind: 'out', place: view.place ?? moment.place }
  const won = moment.at === 'win' || moment.at === 'bust' ? moment.call?.winners.find((winner) => winner.player === me) : undefined
  if (won) return { kind: 'win', amount: won.amount, ...(won.hand ? { hand: won.hand } : {}) }
  if (!view.seats.find((seat) => seat.player === me)?.allIn) return null
  return { kind: 'allIn', amount: handFeed(view.feed).findLast((entry) => entry.player === me && entry.kind === 'allIn')?.amount ?? 0 }
}

export function stackShown(view: PokerShared, moment: PokerMoment, player: PlayerId): number {
  const stack = view.seats.find((seat) => seat.player === player)?.stack ?? 0
  if (moment.at !== 'showdown') return stack
  return stack - (handCall(view)?.winners.filter((winner) => winner.player === player).reduce((a, winner) => a + winner.amount, 0) ?? 0)
}

export const lastAction = (view: PokerShared, moment: PokerMoment): PokerFeedEntry | null =>
  handFeed(view.feed).findLast((entry) => moment.at !== 'showdown' || (entry.kind !== 'win' && entry.kind !== 'bust')) ?? null

export const POKER_BEATS = { firstTurnMs: 300, turnGapMs: 450, turnsMs: 1500, afterTurnMs: 650, payAfterMs: 350, bustMs: 1200, clockMs: 5000 }

export function handFeed(feed: PokerFeedEntry[]): PokerFeedEntry[] {
  const blindAt = feed.findLastIndex((entry) => entry.kind === 'blind')
  return feed.slice(blindAt > 0 && feed[blindAt - 1].kind === 'blind' ? blindAt - 1 : Math.max(0, blindAt))
}

export const potInPlay = (view: PokerShared) => view.pots.reduce((a, b) => a + b, 0) + view.seats.reduce((a, seat) => a + seat.bet, 0)

export type PokerCall = { winners: { player: PlayerId; amount: number; hand?: string }[]; split: boolean }

export function handCall(view: PokerShared): PokerCall | null {
  const winners = handFeed(view.feed).flatMap((entry) => entry.kind === 'win' && entry.player
    ? [{ player: entry.player, amount: entry.amount ?? 0, ...(entry.hand ? { hand: entry.hand } : {}) }] : [])
  if (!winners.length) return null
  return { winners: winners.sort((a, b) => b.amount - a.amount), split: !!view.showdown?.some((pot) => pot.winners.length > 1) }
}

const turnGap = (hands: number) => Math.min(POKER_BEATS.turnGapMs, POKER_BEATS.turnsMs / Math.max(1, hands))

export function showdownCallMs(view: PokerShared): number {
  const hands = view.seats.filter((seat) => !seat.busted && !seat.folded && seat.cards).length
  return view.phase !== 'showdown' || view.runout || !hands ? 0 : POKER_BEATS.firstTurnMs + (hands - 1) * turnGap(hands) + POKER_BEATS.afterTurnMs
}

export type PokerMoment = {
  at: 'deal' | 'headsUp' | 'act' | 'allIn' | 'runout' | 'showdown' | 'win' | 'bust'
  players: PlayerId[]
  shover: PlayerId | null
  clock: boolean
  turned: number
  call: PokerCall | null
  place: number | null
  until: number | null
}

export function pokerMoment(view: PokerShared, now: number): PokerMoment {
  const base = { players: [] as PlayerId[], shover: null as PlayerId | null, clock: false, turned: 0, call: null as PokerCall | null, place: null as number | null, until: null as number | null }
  const hand = handFeed(view.feed)
  const live = view.seats.filter((seat) => !seat.busted)
  const seatOf = (id: PlayerId | null) => view.seats.find((seat) => seat.player === id)

  if (view.phase === 'showdown' || view.phase === 'muck') {
    const call = handCall(view)
    const ends = view.phaseEnds ?? now
    const won = new Set(call?.winners.map((winner) => winner.player))
    const up = live.filter((seat) => !seat.folded && seat.cards).map((seat) => seat.player)
    const order = [...up.filter((id) => !won.has(id)), ...up.filter((id) => won.has(id))]
    const busters = view.phase === 'showdown' ? live.filter((seat) => seat.allIn).map((seat) => seat.player) : []
    const bustAt = ends - POKER_BEATS.bustMs
    if (busters.length && now >= bustAt)
      return { ...base, at: 'bust', players: busters, turned: order.length, call, place: busters.length === 1 ? live.length : null, until: ends }
    if (view.phase === 'showdown' && !view.runout && order.length) {
      const first = ends - POKER_SHOWDOWN_MS + POKER_BEATS.firstTurnMs
      const gap = turnGap(order.length)
      const callAt = ends - POKER_SHOWDOWN_MS + showdownCallMs(view)
      const turned = now < first ? 0 : Math.min(order.length, Math.floor((now - first) / gap) + 1)
      if (now < callAt) return { ...base, at: 'showdown', players: order, turned, until: turned < order.length ? first + turned * gap : callAt }
    }
    return { ...base, at: 'win', players: [...won], turned: order.length, call, until: busters.length ? bustAt : ends }
  }

  if (view.runout && view.phase !== 'deal') {
    const shover = hand.findLast((entry) => entry.kind === 'allIn')?.player ?? null
    return { ...base, at: 'runout', players: live.filter((seat) => !seat.folded).map((seat) => seat.player), shover }
  }

  if (view.phase === 'bet' && view.actor) {
    const clockAt = view.actBy === null || seatOf(view.actor)?.away ? null : view.actBy - POKER_BEATS.clockMs
    const clock = clockAt !== null && now >= clockAt
    const shover = hand.findLast((entry) => entry.kind === 'allIn' && (seatOf(entry.player)?.bet ?? 0) > 0)?.player ?? null
    return { ...base, at: shover ? 'allIn' : 'act', players: [view.actor], shover, clock, until: clock ? null : clockAt }
  }

  if (view.phase === 'deal' && live.length === 2) {
    const before = view.feed.slice(0, view.feed.length - hand.length).filter((entry) => entry.kind !== 'level')
    if (before.at(-1)?.kind === 'bust') return { ...base, at: 'headsUp', players: live.map((seat) => seat.player), until: view.phaseEnds }
  }
  return { ...base, at: 'deal' }
}

function beamsFor(state: State, view: PokerShared, pair: PlayerId[], cut: PlayerId[]): NonNullable<MatchLight['beams']> {
  const at = seatPositions(view.seats.length)
  const x = (id: PlayerId) => at[view.seats.findIndex((seat) => seat.player === id)].x
  const [left, right] = x(pair[0]) <= x(pair[1]) ? pair : [pair[1], pair[0]]
  const beam = (id: PlayerId) => ({ color: colorForPlayer(state, id), ...(cut.includes(id) ? { cut: true } : {}) })
  return { left: beam(left), right: beam(right) }
}

export function pokerLight(state: State, frame: MinigameFrame | null, now: number): MatchLight {
  const session = state.minigame
  if (session?.phase === 'results') return { light: 'show' }
  const view = session ? matchFrame(frame, 'poker', 'board', session.matchId) : null
  if (!view) return { light: 'standby' }
  const moment = pokerMoment(view, now)
  const until = moment.until ?? undefined
  const inHand = view.seats.filter((seat) => !seat.folded && !seat.busted).map((seat) => seat.player)
  const faced = moment.at === 'headsUp' || (moment.at !== 'deal' && moment.at !== 'act' && handFeed(view.feed).some((entry) => entry.kind === 'allIn'))
  const beams = faced && inHand.length === 2 ? { beams: beamsFor(state, view, inHand, moment.at === 'bust' ? moment.players : []) } : {}
  switch (moment.at) {
    case 'act':
    case 'allIn':
      return moment.clock ? { light: 'clock', ...beams } : { light: 'spot', color: colorForPlayer(state, moment.shover ?? moment.players[0]), ...beams, until }
    case 'runout':
    case 'showdown':
    case 'headsUp':
      return { light: 'spot', ...beams, until }
    case 'win': return { light: 'gold', ...beams, until }
    case 'bust': return { light: 'red', ...beams, until }
    default: return { light: 'standby' }
  }
}

export type OddsSeen = { hand: number; byCards: Map<number, Record<PlayerId, number>> }

export function oddsShown(seen: OddsSeen | null, view: PokerShared, turned: number): { seen: OddsSeen; odds: Record<PlayerId, number> | null } {
  const next = seen?.hand === view.handNo ? seen : { hand: view.handNo, byCards: new Map<number, Record<PlayerId, number>>() }
  if (!view.equity) return { seen: next, odds: null }
  next.byCards.set(view.board.length, view.equity)
  const at = Math.max(-1, ...[...next.byCards.keys()].filter((cards) => cards <= turned))
  return { seen: next, odds: next.byCards.get(at) ?? null }
}

export function roundSaid(view: PokerShared, sinceId: number): Map<PlayerId, PokerFeedEntry> {
  const said = new Map<PlayerId, PokerFeedEntry>()
  if (view.phase !== 'bet') return said
  const chips = new Set(['call', 'bet', 'raise', 'allIn'])
  const bet = (id: PlayerId) => view.seats.find((seat) => seat.player === id)?.bet ?? 0
  for (const entry of handFeed(view.feed)) {
    if (!entry.player || entry.id <= sinceId || entry.kind === 'blind' || entry.kind === 'win' || entry.kind === 'bust') continue
    if (chips.has(entry.kind) && !bet(entry.player)) continue
    said.set(entry.player, entry)
  }
  return said
}
