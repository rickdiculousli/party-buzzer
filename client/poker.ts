import type { PlayerId, PokerFeedEntry, PokerFlick, PokerSeatView, PokerShared } from '../shared/protocol.ts'
import { POKER_DEAL, POKER_SHOWDOWN_MS, pokerDealSpan } from '../shared/protocol.ts'
import { mulberry32 } from '../shared/random.ts'
import type { Cue } from '../shared/choreography.ts'
import { dealSchedule } from './toss.ts'
import { ordinal } from './ui.ts'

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

export { HEADS_UP_GLIDE_MS } from '../shared/protocol.ts'

export function dealTimes(seats: PokerSeatView[], handNo: number, after = 0): Map<number, [number, number]> {
  const buttonAt = seats.findIndex((seat) => seat.button)
  const live = seats.map((seat, i) => ({ seat, i })).filter(({ seat }) => !seat.busted)
  const start = Math.max(0, live.findIndex(({ i }) => i > buttonAt))
  const order = [...live.slice(start), ...live.slice(0, start)].map(({ i }) => i)
  const schedule = dealSchedule(order.length, POKER_DEAL.gapMs, POKER_DEAL.roundMs, pokerDealSpan(order.length), mulberry32(seedOf(handNo, 'deal'))).map((t) => t + after)
  return new Map(order.map((i, at) => [i, [schedule[at], schedule[order.length + at]]]))
}

export const lie = (spread: number, ...parts: (string | number)[]) => (mulberry32(seedOf('lie', ...parts))() * 2 - 1) * spread

export const holeRest = (handNo: number, seat: number, k: 0 | 1) => (k ? 3 : -2) + lie(2, handNo, seat, k)

export function showsRight(seats: Placed[], seat: number, handNo: number): boolean {
  const at = seatPlaces(seats)[seat]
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

type Placed = { busted: boolean; place: number | null }
export type SeatPlace = { x: number; y: number; rail?: true }
export const RAIL = { y: 0.955, gap: 0.085 }

export function seatPlaces(seats: Placed[]): SeatPlace[] {
  const ring = seatPositions(seats.length)
  const live = seats.flatMap((seat, i) => seat.busted ? [] : [i])
  if (live.length !== 2) return ring
  const [left, right] = live.sort((a, b) => Math.abs(ring[a].x - ring[b].x) > 1e-9 ? ring[a].x - ring[b].x : a - b)
  const out = seats.flatMap((seat, i) => seat.busted ? [i] : []).sort((a, b) => (seats[a].place ?? 0) - (seats[b].place ?? 0) || a - b)
  return ring.map((_, i) => i === left ? { x: ELLIPSE.cx - ELLIPSE.rx, y: ELLIPSE.cy } : i === right ? { x: ELLIPSE.cx + ELLIPSE.rx, y: ELLIPSE.cy }
    : { x: ELLIPSE.cx + (out.indexOf(i) - (out.length - 1) / 2) * RAIL.gap, y: RAIL.y, rail: true })
}

const TICK_FROM = 5
const LAST_FROM = 3
export const LEVEL_AFTER_BUST_MS = 700
export const FINAL_AFTER_BUST_MS = 300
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
      if (cue === 'poker-bust' && shown) return { cue, offsetMs: showdownBustMs(next) }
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
  if (!allInThisHand(view, moment, me)) return null
  return { kind: 'allIn', amount: handFeed(view.feed).findLast((entry) => entry.player === me && (entry.kind === 'allIn' || entry.kind === 'blind'))?.amount ?? 0 }
}

export function lostLine(view: PokerShared, moment: PokerMoment, me: PlayerId, nameOf: (id: PlayerId) => string): string | null {
  if ((moment.at !== 'win' && moment.at !== 'bust') || !moment.call) return null
  const seat = view.seats.find((s) => s.player === me)
  if (!seat || seat.folded || seat.busted || moment.call.winners.some((winner) => winner.player === me)) return null
  const leaders = callLeaders(view, moment.call)
  const names = leaders.map((winner) => nameOf(winner.player))
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} win` : `${names[0]} wins`
  return leaders[0].hand ? `${who} · ${leaders[0].hand}` : who
}

export function allInThisHand(view: PokerShared, moment: PokerMoment, player: PlayerId): boolean {
  const seat = view.seats.find((s) => s.player === player)
  if (!seat || seat.busted || seat.folded) return false
  return seat.allIn || (moment.at === 'showdown' && !!seat.cards && stackShown(view, moment, player) === 0)
}

export function stackShown(view: PokerShared, moment: PokerMoment, player: PlayerId): number {
  const stack = view.seats.find((seat) => seat.player === player)?.stack ?? 0
  if (moment.at !== 'showdown') return stack
  return stack - (handCall(view)?.winners.filter((winner) => winner.player === player).reduce((a, winner) => a + winner.amount, 0) ?? 0)
}

export const lastAction = (view: PokerShared, moment: PokerMoment): PokerFeedEntry | null =>
  handFeed(view.feed).findLast((entry) => moment.at !== 'showdown' || (entry.kind !== 'win' && entry.kind !== 'bust')) ?? null

export function toAct(view: PokerShared): { player: PlayerId; words: string } | null {
  const seat = view.phase === 'bet' && !view.runout ? view.seats.find((s) => s.player === view.actor) : undefined
  if (!seat) return null
  const high = Math.max(view.street === 'preflop' ? view.bb : 0, ...view.seats.map((s) => s.bet))
  const owe = Math.min(seat.stack, high - seat.bet)
  return { player: seat.player, words: owe > 0 ? `to call ${owe.toLocaleString()}` : 'to act' }
}

export const ODDS_HOLD ={ flopMs: 2_100, streetMs: 1_600 }

export const POKER_BEATS = { firstTurnMs: 300, turnGapMs: 450, turnsMs: 1500, afterTurnMs: 650, payAfterMs: 350, payMs: 900, countMs: 500, stampAfterCountMs: 150, bustMs: 1200 }

export function handFeed(feed: PokerFeedEntry[]): PokerFeedEntry[] {
  const blindAt = feed.findLastIndex((entry) => entry.kind === 'blind')
  return feed.slice(blindAt > 0 && feed[blindAt - 1].kind === 'blind' ? blindAt - 1 : Math.max(0, blindAt))
}

export function newestShove(view: PokerShared): PlayerId | null {
  const allIn = (id: PlayerId | null | undefined) => !!view.seats.find((seat) => seat.player === id)?.allIn
  return handFeed(view.feed).findLast((entry) => entry.kind === 'allIn' || (entry.kind === 'blind' && allIn(entry.player)))?.player ?? null
}

export const potInPlay = (view: PokerShared) => view.pots.reduce((a, b) => a + b, 0) + view.seats.reduce((a, seat) => a + seat.bet, 0)

export type PokerCall = { winners: { player: PlayerId; amount: number; hand?: string }[] }

export function handCall(view: PokerShared): PokerCall | null {
  const winners = handFeed(view.feed).flatMap((entry) => entry.kind === 'win' && entry.player
    ? [{ player: entry.player, amount: entry.amount ?? 0, ...(entry.hand ? { hand: entry.hand } : {}) }] : [])
  if (!winners.length) return null
  return { winners: winners.sort((a, b) => b.amount - a.amount) }
}

export function callLeaders(view: PokerShared, call: PokerCall): PokerCall['winners'] {
  const lead = view.showdown?.length ? view.showdown.reduce((a, b) => (b.amount > a.amount ? b : a)).winners : []
  const top = call.winners.filter((winner) => lead.includes(winner.player))
  return top.length ? top : [call.winners[0]]
}

export const turnGap = (hands: number) => Math.min(POKER_BEATS.turnGapMs, POKER_BEATS.turnsMs / Math.max(1, hands))

export const runoutOrder = (players: PlayerId[], chances: Record<PlayerId, number> | null): PlayerId[] =>
  players.map((player, seat) => ({ player, seat, chance: chances?.[player] ?? 0 })).sort((a, b) => a.chance - b.chance || a.seat - b.seat).map((hand) => hand.player)

export function runoutLeaders(chances: Record<PlayerId, number> | null, boardCount = 0): PlayerId[] {
  const all = Object.entries(chances ?? {})
  if (boardCount >= 5) return all.filter(([, chance]) => chance > 0).map(([player]) => player)
  const top = Math.max(...all.map(([, chance]) => chance))
  return all.filter(([, chance]) => chance > 0 && top - chance < 1e-9).map(([player]) => player)
}

export function chanceWords(value: number, boardCount: number): string | null {
  if (boardCount < 5) return `${Math.round(value * 100)}%`
  return value >= 1 - 1e-9 ? '100%' : value > 1e-9 ? 'Split' : null
}

const CARD_RANKS = '23456789TJQKA'

export function madeCards(five: string[]): { made: string[]; kickers: string[] } {
  const made = five.filter((card) => five.filter((other) => other[0] === card[0]).length > 1)
  if (made.length) return { made, kickers: five.filter((card) => !made.includes(card)) }
  if (five.length === 5) {
    const flush = new Set(five.map((card) => card[1])).size === 1
    const sorted = five.map((card) => CARD_RANKS.indexOf(card[0])).sort((a, b) => b - a)
    const straight = sorted[0] - sorted[4] === 4 || sorted.join() === '12,3,2,1,0'
    if (flush || straight) return { made: [...five], kickers: [] }
  }
  const high = five.reduce<string | null>((best, card) => !best || CARD_RANKS.indexOf(card[0]) > CARD_RANKS.indexOf(best[0]) ? card : best, null)
  return high ? { made: [high], kickers: five.filter((card) => card !== high) } : { made: [], kickers: [] }
}

export function showdownCallMs(view: PokerShared): number {
  const hands = view.seats.filter((seat) => !seat.busted && !seat.folded && seat.cards).length
  return view.phase !== 'showdown' || view.runout || !hands ? 0 : POKER_BEATS.firstTurnMs + (hands - 1) * turnGap(hands) + POKER_BEATS.afterTurnMs
}

export function showdownBustMs(view: PokerShared): number {
  const counted = showdownCallMs(view) + POKER_BEATS.payAfterMs + POKER_BEATS.payMs + POKER_BEATS.countMs
  return Math.max(POKER_SHOWDOWN_MS - POKER_BEATS.bustMs, counted + POKER_BEATS.stampAfterCountMs)
}

export type PokerMoment = {
  at: 'deal' | 'headsUp' | 'act' | 'allIn' | 'runout' | 'showdown' | 'win' | 'bust'
  players: PlayerId[]
  turned: number
  call: PokerCall | null
  place: number | null
  until: number | null
}

export function pokerMoment(view: PokerShared, now: number): PokerMoment {
  const base = { players: [] as PlayerId[], turned: 0, call: null as PokerCall | null, place: null as number | null, until: null as number | null }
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
    const bustAt = ends - POKER_SHOWDOWN_MS + showdownBustMs(view)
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
    return { ...base, at: 'runout', players: live.filter((seat) => !seat.folded).map((seat) => seat.player) }
  }

  if (view.phase === 'bet' && view.actor) {
    const shoved = hand.some((entry) => entry.kind === 'allIn' && (seatOf(entry.player)?.bet ?? 0) > 0)
    return { ...base, at: shoved ? 'allIn' : 'act', players: [view.actor] }
  }

  if (view.phase === 'deal' && headsUpCalled(view)) return { ...base, at: 'headsUp', players: live.map((seat) => seat.player), until: view.phaseEnds }
  return { ...base, at: 'deal' }
}

export function headsUpCalled(view: PokerShared): boolean {
  if (view.seats.filter((seat) => !seat.busted).length !== 2) return false
  const before = view.feed.slice(0, view.feed.length - handFeed(view.feed).length).filter((entry) => entry.kind !== 'level')
  return before.at(-1)?.kind === 'bust'
}

export type OddsSeen = { hand: number; byCards: Map<number, Record<PlayerId, number>> }

export function oddsShown(seen: OddsSeen | null, view: PokerShared, turned: number): { seen: OddsSeen; odds: Record<PlayerId, number> | null } {
  const next = seen?.hand === view.handNo ? seen : { hand: view.handNo, byCards: new Map<number, Record<PlayerId, number>>() }
  if (!view.equity) return { seen: next, odds: null }
  next.byCards.set(view.board.length, view.equity)
  const at = Math.max(-1, ...[...next.byCards.keys()].filter((cards) => cards <= turned))
  return { seen: next, odds: next.byCards.get(at) ?? null }
}

