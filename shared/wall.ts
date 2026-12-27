import { isPenalty } from './protocol.ts'
import { milestonesAt, ordinal, setlistSpent } from './recap.ts'
import { choiceTimes, LETTERS } from './choice.ts'
import { closestTimes, formatNumber, lineScale, placeOn } from './closest.ts'
import { allAnswered, answerers } from './answers.ts'
import { LANDSLIDE, LANDSLIDE_MS, LANDSLIDE_TOP, seated, swept } from './landslide.ts'
import { countRight, decodeOrder, ORDER_COUNT, ORDER_MS, orderRevealSteps, orderRevealTimes, placeCardIndex, playerGotPlace } from './order.ts'
import { itemPay, nameCleared, NAME_MS, nameCount, nameWinAt, type NamedClaim } from './name.ts'
import { LINK, linkPay, linkTimes } from './link.ts'
import { decodePin, formatKm, PIN_TOP_MULT, pinDistanceCodes, pinDistanceKm, pinRevealTimes, pinRingKm } from './pin.ts'
import { closestOff, placed, revealHeldAt, scoreKey, sharedPlace } from './scoring.ts'
import { arrivalPresentation, blockCopy, blockStakes, introductionFor, titleWaits, type ArrivalPresentation, type IntroductionCopy } from './arrival.ts'
import { isMinigameId, type Award, type Player, type QuestionKind, type Round, type ScoreKey, type ScoresBeat, type State, type ValueRange } from './protocol.ts'
import { readyAsked } from './legality.ts'

export type Moment =
  | 'arrival:lobby'
  | 'arrival:introduction'
  | 'choice:listening'
  | 'choice:picking'
  | 'choice:reveal'
  | 'closest:listening'
  | 'closest:guessing'
  | 'closest:reveal'
  | 'landslide:listening'
  | 'landslide:climbing'
  | 'landslide:reveal'
  | 'order:listening'
  | 'order:ordering'
  | 'order:reveal'
  | 'name:listening'
  | 'name:naming'
  | 'name:reveal'
  | 'link:listening'
  | 'link:playing'
  | 'link:reveal'
  | 'pin:listening'
  | 'pin:pinning'
  | 'pin:reveal'
  | 'answer:judging'
  | 'verdict:hold'
  | 'answer:locked'
  | 'verdict:penalty'
  | 'verdict:award'
  | 'verdict:unanswered'
  | 'duel:nominating'
  | 'duel:dead'
  | 'duel:faceoff'
  | 'buzz:collecting'
  | 'buzz:open'
  | 'buzz:arming'
  | 'idle:finale'
  | 'idle:ready'
  | 'idle:welcome'
  | 'block:title'
  | 'block:scores'

export type Revealing = 'dark' | 'lit'
export type Local = { open: boolean; settled: boolean; retired: boolean; revealing?: Revealing; closed?: boolean; reboundHeld?: boolean; scoresStep?: ScoresStep | 'over' }

export type Family = 'arrival' | 'choice' | 'closest' | 'landslide' | 'order' | 'name' | 'link' | 'pin' | 'answer' | 'verdict' | 'duel' | 'buzz' | 'idle' | 'block'
export function isFamily<F extends Family>(m: Moment, f: F): m is Extract<Moment, `${F}:${string}`> {
  return m.startsWith(`${f}:`)
}

const scorelessOf = (state: State) => !!state.games?.find((g) => g.id === state.game.id)?.scoreless

export function momentOf(state: State, local: Local): Moment {
  const r = state.round
  const block = blockMoment(state, local)
  if (block) return block

  if (state.arrival) return state.arrival.kind === 'lobby' ? 'arrival:lobby' : 'arrival:introduction'
  if (state.duel && !state.duel.seated) return 'duel:nominating'

  if (r.kind === 'choice' && r.questionId) {
    if (r.truth !== undefined) return 'choice:reveal'
    return r.window !== undefined ? 'choice:picking' : 'choice:listening'
  }
  if (r.kind === 'closest' && r.questionId) {
    if (r.truth !== undefined) return 'closest:reveal'
    return r.window !== undefined ? 'closest:guessing' : 'closest:listening'
  }

  if (r.kind === 'landslide' && r.questionId) {
    if (r.truth !== undefined) return 'landslide:reveal'
    return r.climb ? 'landslide:climbing' : 'landslide:listening'
  }
  if (r.kind === 'order' && r.questionId) {
    if (r.truth !== undefined) return 'order:reveal'
    return r.window !== undefined && r.ordering ? 'order:ordering' : 'order:listening'
  }
  if (r.kind === 'name' && r.questionId) {
    if (r.truth !== undefined) return 'name:reveal'
    return r.window !== undefined ? 'name:naming' : 'name:listening'
  }

  if (r.kind === 'link' && r.questionId) {
    if (r.truth !== undefined) return 'link:reveal'
    return r.link ? 'link:playing' : 'link:listening'
  }
  if (r.kind === 'pin' && r.questionId) {
    if (r.truth !== undefined) return 'pin:reveal'
    return r.window !== undefined ? 'pin:pinning' : 'pin:listening'
  }

  if (r.spoken && !local.settled) return 'answer:judging'
  if (r.held) return 'verdict:hold'
  if (r.phase === 'LOCKED') return 'answer:locked'

  const rebounding = scorelessOf(state) && r.phase === 'ARMED'
  const handedBack = !!state.readingActive && r.phase === 'ARMED'
  if (r.award && r.phase !== 'COLLECTING' && !handedBack && (!local.retired || rebounding)) {
    return isPenalty(r.award) ? 'verdict:penalty' : 'verdict:award'
  }
  if (r.phase === 'IDLE' && r.questionId && (!r.award || isPenalty(r.award))) return 'verdict:unanswered'

  if (r.buzzable?.length === 0) return 'duel:dead'
  if (r.phase === 'COLLECTING') return 'buzz:collecting'
  const paid = !!r.award && !isPenalty(r.award)
  if (!paid && (r.buzzable?.length === 2 || state.duel?.seated)) return 'duel:faceoff'

  if (r.phase === 'ARMED') return local.open ? 'buzz:open' : 'buzz:arming'

  if (titleCardOf(state)) return 'block:title'
  if (setlistSpent(state)) return 'idle:finale'

  const started = !!r.played || r.armedAt > 0 || Object.values(state.scores).some((n) => n !== 0)
  return started ? 'idle:ready' : 'idle:welcome'
}

export type HeroTone = 'answering' | 'awarded' | 'penalised'

export type Light = 'house' | 'standby' | 'open' | 'spot' | 'gold' | 'red' | 'clock' | 'show'

export function lightOf(
  w: Pick<Wall, 'moment' | 'hero' | 'call' | 'closest' | 'ordering' | 'named' | 'link' | 'pin' | 'bill' | 'scores'>,
  local: Pick<Local, 'open' | 'retired' | 'revealing' | 'reboundHeld' | 'scoresStep'>,
): Light {
  const m = w.moment
  if (m === 'block:scores') return scoresLight(w, local)
  if (m === 'idle:finale') return 'show'
  if (reopened(m, local)) return 'open'
  if (m === 'duel:nominating') return w.bill && !w.bill.marquee ? 'standby' : 'house'
  if (isFamily(m, 'arrival') || m === 'idle:welcome') return 'house'
  if (m === 'choice:picking' || m === 'closest:guessing' || m === 'order:ordering' || m === 'name:naming' || m === 'link:playing' || m === 'pin:pinning') return 'clock'
  if (m === 'choice:reveal') return local.revealing !== 'dark' && w.call?.tone === 'won' ? 'gold' : 'standby'
  if (m === 'closest:reveal') return !local.revealing && w.closest?.winners?.length ? 'gold' : 'standby'
  if (m === 'order:reveal') return local.revealing !== 'dark' && w.ordering?.reveal?.entries.some((e) => e.perfect) ? 'gold' : 'standby'
  if (m === 'name:reveal') return local.revealing !== 'dark' && (w.named?.claims.length ?? 0) > 0 ? 'gold' : 'standby'
  if (m === 'link:reveal') return !local.revealing && w.link?.entries.some((e) => e.hit) ? 'gold' : 'standby'
  if (m === 'pin:reveal') return local.revealing !== 'dark' && !!w.pin?.reveal?.winners.length ? 'gold' : 'standby'
  if (w.hero) return w.hero.tone === 'awarded' ? 'gold' : w.hero.tone === 'penalised' ? 'red' : 'spot'
  if (m === 'verdict:award') return 'gold'
  if (m === 'verdict:penalty' || m === 'verdict:hold') return 'red'
  if (m === 'buzz:open' || m === 'buzz:collecting' || (m === 'duel:faceoff' && local.open && !local.reboundHeld)) return 'open'
  return 'standby'
}

function reopened(m: Moment, local: Pick<Local, 'open' | 'retired'>): boolean {
  return m === 'verdict:penalty' && local.open && local.retired
}

export function groovesAt(m: Moment): boolean {
  return isFamily(m, 'arrival') || m === 'idle:welcome' || m === 'block:title'
}

export type Cast = { id: string; name: string; out?: boolean }
export type Bill = { title: string; stake?: string; cast?: Cast[]; line?: string; marquee?: boolean }
export type Call = {
  tone: 'won' | 'none'
  headline?: { text: string; tag?: string }
  names: { id: string; name: string }[]
  stamp?: string
  rest?: string[]
}
export type Beam = { id: string; cut?: boolean }
export type Beams = { left: Beam; right: Beam }

export const KIND_LABEL: Partial<Record<QuestionKind, string>> = {
  choice: 'Multiple choice',
  closest: 'Closest guess',
  landslide: 'Landslide',
  order: 'In order',
  name: 'Not said yet',
  link: 'Missing link',
  pin: 'Pin it',
}

export type WaitingWall = { kind: 'choice'; count: number } | { kind: 'closest' } | { kind: 'order' } | { kind: 'pin' }

export type StakeBand = 'base' | 'mid' | 'high' | 'peak'
export type StakeHeat = { at: number; band: StakeBand }
export type NextBill = { value: number; kind?: string; heat?: StakeHeat }

export function stakeHeat(value: number, range?: ValueRange): StakeHeat | null {
  if (!range || range.max <= range.min) return null
  const raw = Math.min(1, Math.max(0, (value - range.min) / (range.max - range.min)))
  const at = 0.1 + raw * 0.84
  const band: StakeBand = raw >= 0.85 ? 'peak' : raw >= 0.58 ? 'high' : raw >= 0.25 ? 'mid' : 'base'
  return { at, band }
}

export type Wall = {
  moment: Moment
  light: Light
  bill: Bill | null
  call: Call | null
  beams: Beams | null
  hero: { name: string; tone: HeroTone; team?: { id: string; name: string } } | null
  clue: { whole?: string; shown: string; image?: string } | null
  nominations: { grouping: 'solo' | 'teams'; line: string } | null
  faceoff: [Cast, Cast] | null
  pairLine: string | null
  prompt: 'buzz' | 'ready' | 'welcome' | null
  finale: Tier[] | null
  next: NextBill | null

  transcript: { name: string; text: string; hit: boolean } | null
  award: (Award & { answer?: string; scoreless?: true }) | null
  timeline: boolean
  value: number | null
  choices: ChoiceWall | null
  closest: ClosestWall | null
  landslide: LandslideWall | null
  ordering: OrderWall | null
  named: NameWall | null
  link: LinkWall | null
  pin: PinWall | null
  waiting: WaitingWall | null
  arrival: ArrivalPresentation | null
  title: TitleCard | null
  scores: ScoresWall | null
  milestone: string | null
  newTop: ScoreKey | null
  reveal: RevealWall | null
  countdown: { until: number; early: boolean } | null
  takeover: string | null
  chip: 'open' | 'standby' | null
  out: string[]
}

export type RevealWall = { from: number; until: number; heldAt?: number; live: boolean; sharp: boolean; opensAt: number }

export type ChoiceWall = {
  options: string[]
  points: number
  pickers: { id: string; picked: boolean }[]
  closesAt?: number
  correct?: number
}

export type Climber = { id: string; name: string; side: number; ledge: number; from: number; wave?: number }

export type LandslideWall = {
  at: number
  climbers: Climber[]
  statement?: string
  tag?: string
  closesAt?: number
  rocks?: number
  left?: number
  leftBefore?: number
  result?: string
  swept?: true
}

export type OrderPlace = {
  place: number
  text: string
  fact: string
  right: string[]
}

export type OrderEntry = {
  id: string
  name: string
  right: number
  paid: number
  perfect: boolean
  got: [boolean, boolean, boolean, boolean]
}

export type OrderWall = {
  items: string[]
  points: number
  lockers: { id: string; locked: boolean }[]
  closesAt?: number
  reveal?: {
    places: OrderPlace[]
    steps: number[][]
    entries: OrderEntry[]
    at: number
  }
}

export type NameWall = {
  prompt: string
  each: number
  total: number
  claims: NamedClaim[]
  missed?: string[]
  counts: { id: string; name: string; count: number; paid?: number }[]
  closesAt?: number
  cleared: boolean
  revealed: boolean
  settledAt?: number
}

export type LinkPlayer = {
  id: string
  name: string
  shown: number
  at: number
  pay: number
  text?: string
  hit?: boolean
  overridden?: true
}

export type LinkWall = {
  cards: string[]
  total: number
  at: number
  nextAt?: number
  fast?: true
  value: number
  tiers: [number, number, number, number]
  entries: LinkPlayer[]
  answer?: string
  settledAt?: number
}

export type PinMark = {
  id: string
  name: string
  lat: number
  lon: number
  km: number
  paid: number
  nearest: boolean
}

export type PinWall = {
  points: number
  lockers: { id: string; locked: boolean }[]
  closesAt?: number
  reveal?: {
    truth: { lat: number; lon: number; label: string }
    pins: PinMark[]
    winners: PinMark[]
    ringKm: number
    at: number
  }
}

export type ClosestWall = {
  unit?: string
  plain?: true
  points: number
  guessers: { id: string; guessed: boolean }[]
  closesAt?: number
  truth?: { value: number; text: string; at: number }
  marks?: ClosestMark[]
  winners?: { name: string; paid: number; off: number }[]
}

export type ClosestMark = {
  id: string
  name: string
  guess: number
  text: string
  at: number
  parked?: 'low' | 'high'
  off: number
  paid: number
  place?: 1 | 2
}

type Middle =
  | { hero: NonNullable<Wall['hero']> }
  | { clue: NonNullable<Wall['clue']> }
  | { nominations: NonNullable<Wall['nominations']> }
  | { faceoff: NonNullable<Wall['faceoff']> }
  | { prompt: NonNullable<Wall['prompt']> }
  | { finale: NonNullable<Wall['finale']> }
  | { next: NextBill }

const EMPTY_MIDDLE = {
  hero: null,
  clue: null,
  nominations: null,
  faceoff: null,
  pairLine: null,
  prompt: null,
  finale: null,
  next: null,
} satisfies Pick<Wall, 'hero' | 'clue' | 'nominations' | 'faceoff' | 'pairLine' | 'prompt' | 'finale' | 'next'>

export type Tier = { place: 1 | 2 | 3; names: string[]; score: number }

export function finaleTiers(state: Pick<State, 'grouping' | 'players' | 'teams' | 'scores'>): Tier[] {
  const rows =
    state.grouping === 'teams'
      ? state.teams.map((t) => ({ name: t.name, score: state.scores[t.id] ?? 0 }))
      : state.players.map((p) => ({ name: p.name, score: state.scores[p.id] ?? 0 }))
  const scores = [...new Set(rows.map((r) => r.score))].sort((a, b) => b - a)
  const tiers: Tier[] = []
  for (const score of scores) {
    const place = sharedPlace(rows, score)
    if (place > 3) break
    tiers.push({ place: place as Tier['place'], names: rows.filter((r) => r.score === score).map((r) => r.name), score })
  }
  return tiers
}

export function finalePlace(state: Pick<State, 'grouping' | 'players' | 'teams' | 'scores'>, key: string): number | undefined {
  const keys = state.grouping === 'teams' ? state.teams : state.players
  if (!keys.some((k) => k.id === key)) return undefined
  return sharedPlace(keys.map((k) => ({ score: state.scores[k.id] ?? 0 })), state.scores[key] ?? 0)
}

export const FINALE_SCHEDULE = { build: 2400, third: 2600, second: 2600 }

export type FinaleStep = 'build' | 3 | 2 | 1

export function finaleStep(tiers: readonly { place: number }[], elapsedMs: number): { step: FinaleStep; until: number } {
  const has = (place: number) => tiers.some((t) => t.place === place)
  let until = FINALE_SCHEDULE.build
  if (elapsedMs < until) return { step: 'build', until }
  if (has(3)) {
    until += FINALE_SCHEDULE.third
    if (elapsedMs < until) return { step: 3, until }
  }
  if (has(2)) {
    until += FINALE_SCHEDULE.second
    if (elapsedMs < until) return { step: 2, until }
  }
  return { step: 1, until: Infinity }
}

export function finaleCalled(step: FinaleStep, place: number): boolean {
  if (step === 'build') return false
  return place <= 3 ? step <= place : step === 1
}

function middleOf(state: State, m: Moment): Middle | null {
  const r = state.round
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const teamOf = (name: string) => {
    if (state.grouping !== 'teams') return undefined
    const id = state.players.find((p) => p.name === name)?.teamId
    const team = state.teams.find((t) => t.id === id)
    return team && { id: team.id, name: team.name }
  }
  const hero = (name?: string, tone: HeroTone = 'answering') => {
    if (!name) return null
    const team = teamOf(name)
    return { hero: { name, tone, ...(team && { team }) } } satisfies Middle
  }

  const or = (...xs: (Middle | null | undefined)[]): Middle =>
    xs.find((x) => x != null) ?? { prompt: 'ready' }

  const clue: Middle | null =
    state.readingActive || r.fragments?.length || r.image
      ? { clue: { whole: r.whole, shown: r.fragments?.join(' ') ?? '', ...(r.image && { image: r.image }) } }
      : state.typed ? { clue: { shown: state.typed } } : null

  const seated = state.duel?.seated ?? r.buzzable
  const pair: Middle | null = seated?.length === 2 ? { faceoff: castOf(state, seated) as [Cast, Cast] } : null

  const leader = hero(r.order[0]?.name)
  const spoken = hero(r.spoken?.name)
  const scorer = hero(r.award?.name, isPenalty(r.award) ? 'penalised' : 'awarded')

  switch (m) {
    case 'arrival:lobby':
    case 'arrival:introduction':
    case 'block:title':
    case 'block:scores':
      return { prompt: 'ready' }
    case 'choice:listening':
    case 'choice:picking':
    case 'choice:reveal':
    case 'closest:listening':
    case 'closest:guessing':
    case 'closest:reveal':
    case 'order:listening':
    case 'order:ordering':
    case 'order:reveal':
    case 'pin:listening':
    case 'pin:pinning':
    case 'pin:reveal':
      return or(clue)
    case 'landslide:listening':
    case 'landslide:climbing':
    case 'landslide:reveal':
    case 'name:listening':
    case 'name:naming':
    case 'name:reveal':
    case 'link:listening':
    case 'link:playing':
    case 'link:reveal':
      return null
    case 'answer:judging':
      return or(spoken, leader, clue)
    case 'verdict:hold':
    case 'verdict:penalty':
      return or(scorer, clue)
    case 'verdict:award':
      return or(scorer, clue)
    case 'verdict:unanswered':
      return state.duel?.seated ? pair : clue
    case 'answer:locked':
    case 'buzz:collecting':
      return or(leader, clue, pair, { prompt: 'buzz' })
    case 'duel:nominating':
      return nominees(state).length ? { nominations: { grouping: state.grouping === 'teams' ? 'teams' : 'solo', line: entryLine(state) } } : null
    case 'duel:dead':
      return pair ?? clue
    case 'duel:faceoff':
      return or(clue, pair)
    case 'buzz:open':
      return or(clue, { prompt: 'buzz' })
    case 'buzz:arming':
      return or(clue, isPenalty(r.award) ? scorer : null, { next: nextBillOf(state) })
    case 'idle:finale': {
      const tiers = finaleTiers(state)
      return tiers.length ? { finale: tiers } : { prompt: 'ready' }
    }
    case 'idle:ready':
      return or(r.fragments?.length || state.typed ? clue : null, { next: nextBillOf(state) })
    case 'idle:welcome':
      return or(clue, { prompt: 'welcome' })
  }
}

function nextBillOf(state: State): NextBill {
  const r = state.round
  const kind = r.nextKind ? KIND_LABEL[r.nextKind] : undefined
  if (r.nextKind === 'landslide') return { value: LANDSLIDE_TOP, kind }
  if (r.nextKind === 'link') return { value: linkPay(r.value, LINK.start), kind }
  if (r.nextKind === 'pin') return { value: Math.round(r.value * PIN_TOP_MULT), kind }
  const heat = stakeHeat(r.value, state.reading?.valueRange)
  return { value: r.value, ...(kind && { kind }), ...(heat && { heat }) }
}

export function nominees(state: State): NonNullable<State['duel']>['pool'] {
  return state.duel?.pool.filter((e) => e.in || e.votes.length > 0) ?? []
}

function castOf(state: State, ids: string[]): Cast[] {
  const missed = state.duel?.missed ?? []
  return ids.map((id) => ({ id, name: state.players.find((p) => p.id === id)?.name ?? '?', ...(missed.includes(id) && { out: true }) }))
}

const bothMissed = (state: State) => !!state.duel?.seated?.every((id) => state.duel!.missed.includes(id))

const ENTRY_LINE: Record<string, string> = {
  vote: 'Vote on your phone: who plays?',
  volunteer: 'Tap I’m in on your phone',
  both: 'Vote or tap I’m in on your phone',
  none: 'The host picks two',
}

function mayBuzz(state: State, m: Moment, held: boolean, paired: boolean): string | undefined {
  const r = state.round
  const left = castOf(state, state.duel?.seated ?? []).filter((c) => !c.out)
  if ((r.award && !isPenalty(r.award)) || left.length === 0 || (r.phase === 'IDLE' && r.questionId)) return undefined
  if (left.length === 2) return 'Only they may buzz'
  if (held || m === 'verdict:penalty' || m === 'verdict:hold') return paired ? undefined : 'Only they may buzz'
  return `Rebound: ${left[0].name} may buzz`
}

function calledAt(m: Moment, local: Pick<Local, 'revealing'>): boolean {
  if (m === 'choice:reveal' || m === 'order:reveal' || m === 'pin:reveal' || m === 'name:reveal') return local.revealing !== 'dark'
  if (m === 'closest:reveal' || m === 'landslide:reveal' || m === 'link:reveal') return !local.revealing
  return m === 'verdict:award' || m === 'verdict:unanswered' || m === 'duel:dead'
}

const entryLine = (state: State) => ENTRY_LINE[state.duelRules.find((x) => x.id === state.duel?.rule)?.entry ?? 'none']

function billOf(state: State, m: Moment, held: boolean, named: boolean, called: boolean): Bill | null {
  if (called) return null
  const duel = state.duel
  const stake = scorelessOf(state) ? undefined : `${state.round.value} pts`
  if (duel) {
    const duelStake = `${state.round.value} pts`
    if (!duel.seated) return nominees(state).length ? { title: 'Duel', stake: duelStake } : { title: 'Duel', stake: duelStake, line: entryLine(state), marquee: true }
    const line = !named && mayBuzz(state, m, held, false)
    return { title: 'Duel', stake: duelStake, ...(!named && { cast: castOf(state, duel.seated) }), ...(line && { line }) }
  }
  if (isFamily(m, 'choice')) return { title: KIND_LABEL.choice!, ...(stake && { stake }) }
  if (isFamily(m, 'closest')) return { title: KIND_LABEL.closest!, ...(stake && { stake }) }
  if (isFamily(m, 'order')) return { title: KIND_LABEL.order!, ...(stake && { stake }) }
  if (isFamily(m, 'pin')) {
    const pinStake = scorelessOf(state) ? undefined : `up to ${Math.round(state.round.value * PIN_TOP_MULT)} pts`
    return { title: KIND_LABEL.pin!, ...(pinStake && { stake: pinStake }) }
  }
  return null
}

function beamsOf(w: Pick<Wall, 'moment' | 'faceoff'>): Beams | null {
  const [l, r] = w.faceoff ?? []
  if (!l || !r) return null
  const dead = w.moment === 'duel:dead' || w.moment === 'verdict:unanswered'
  return { left: { id: l.id, ...((l.out || dead) && { cut: true }) }, right: { id: r.id, ...((r.out || dead) && { cut: true }) } }
}

export function lastUp(state: State): boolean {
  const s = state.setlist
  return !!s && s.at === s.blocks.length - 1 && s.done === s.blocks[s.at].count - 1
}

function choiceWall(state: State, m: Moment): ChoiceWall | null {
  const r = state.round
  if (!isFamily(m, 'choice') || !r.choices) return null
  const picks = Object.entries(r.answers ?? {})
  return {
    options: r.choices,
    points: r.value,
    pickers: [
      ...picks.map(([id]) => ({ id, picked: true })),
      ...answerers(state).filter((id) => r.answers?.[id] === undefined).map((id) => ({ id, picked: false })),
    ],
    closesAt: r.closesAt,
    ...(r.truth !== undefined && { correct: r.truth }),
  }
}

function choiceCall(state: State): Call | null {
  const r = state.round
  if (r.truth === undefined || !r.choices) return null
  const picks = Object.entries(r.answers ?? {})
  const who = (ids: string[]) => ids.map((id) => ({ id, name: state.players.find((p) => p.id === id)?.name ?? '?' }))
  const names = who(picks.filter(([, p]) => p === r.truth).map(([id]) => id))
  const fell = r.choices.flatMap((option, i) => {
    const by = who(picks.filter(([, p]) => p === i && i !== r.truth).map(([id]) => id))
    return by.length ? [`${option}: ${by.map((n) => n.name).join(', ')}`] : []
  })
  const silent = who(answerers(state).filter((id) => r.answers?.[id] === undefined))
  const rest = [...fell, ...(silent.length ? [`No pick: ${silent.map((n) => n.name).join(', ')}`] : [])]
  return {
    tone: names.length ? 'won' : 'none',
    headline: { text: r.choices[r.truth], tag: LETTERS[r.truth] },
    names,
    stamp: names.length ? `+${r.value}${names.length > 1 ? ' each' : ''}` : 'No winners',
    ...(rest.length && { rest }),
  }
}

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`)

function landslideWall(state: State, m: Moment): LandslideWall | null {
  const r = state.round
  if (!isFamily(m, 'landslide')) return null
  const { climb } = r
  const sides = climb ? r.answers ?? {} : seated({}, answerers(state))
  const climbers = state.players.flatMap((p) => (sides[p.id] === undefined ? [] : [{
    id: p.id, name: p.name, side: sides[p.id], ledge: climb?.ledges[p.id] ?? 0, from: climb?.from[p.id] ?? 0,
    ...(climb?.waves[p.id] && { wave: climb.waves[p.id] }),
  }]))
  if (!climb) return { at: 0, climbers }
  const wall: LandslideWall = { at: climb.at, climbers, statement: climb.text, tag: `No. ${climb.no}` }
  if (r.truth === undefined) {
    const { left = 0, leftBefore = 0 } = climb
    if (climb.truth === undefined) return { ...wall, closesAt: r.closesAt, left }
    return { ...wall, rocks: climb.truth, left, leftBefore }
  }
  const waves = [LANDSLIDE.first, LANDSLIDE.second].flatMap((wave) => {
    const up = climbers.filter((c) => c.wave === wave)
    return up.length ? [`${up.length > 3 ? `${up.length} climbers` : up.map((c) => c.name).join(', ')} +${wave}`] : []
  })
  return { ...wall, at: r.settledAt ?? climb.at, tag: undefined, leftBefore: climb.leftBefore, result: waves.join(' · ') || 'Nobody reached the summit', ...(swept(climb) && { swept: true as const }) }
}

function orderWall(state: State, m: Moment): OrderWall | null {
  const r = state.round
  if (!isFamily(m, 'order') || !r.ordering) return null
  const answers = r.answers ?? {}
  const locked = Object.keys(answers)
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const wall: OrderWall = {
    items: r.ordering.items,
    points: r.value,
    lockers: [
      ...locked.map((id) => ({ id, locked: true })),
      ...answerers(state).filter((id) => answers[id] === undefined).map((id) => ({ id, locked: false })),
    ],
    closesAt: r.closesAt,
  }
  if (r.truth === undefined) return wall
  const truthStamps = decodeOrder(r.truth)
  if (!truthStamps) return wall
  const roster = state.players.map((p) => p.id)
  const entryIds = [
    ...roster.filter((id) => answers[id] !== undefined),
    ...Object.keys(answers).filter((id) => !roster.includes(id)),
  ]
  const entries: OrderEntry[] = entryIds.map((id) => {
    const value = answers[id]!
    const stamps = decodeOrder(value)
    const right = countRight(value, r.truth)
    const got = [0, 1, 2, 3].map((p) => playerGotPlace(stamps, truthStamps, p)) as [boolean, boolean, boolean, boolean]
    return {
      id,
      name: nameOf(id),
      right,
      paid: r.paid?.[id] ?? 0,
      perfect: right === ORDER_COUNT,
      got,
    }
  })
  const places: OrderPlace[] = [0, 1, 2, 3].map((place) => {
    const idx = placeCardIndex(truthStamps, place)
    return {
      place,
      text: r.ordering!.items[idx] ?? '',
      fact: r.ordering!.facts?.[idx] ?? '',
      right: entries.filter((e) => e.got[place]).map((e) => e.id),
    }
  })
  const steps = r.ordering.steps ?? orderRevealSteps(r.truth, answers)
  return {
    ...wall,
    reveal: { places, steps, entries, at: r.settledAt ?? 0 },
  }
}

function nameWall(state: State, m: Moment): NameWall | null {
  if (!isFamily(m, 'name')) return null
  const r = state.round
  const claims = r.named?.claims ?? []
  const total = r.named?.total ?? r.choiceCount ?? 0
  const revealed = m === 'name:reveal'
  const each = itemPay(r.value)
  const counts = state.players
    .filter((p) => p.connected || nameCount(r.named, p.id) > 0)
    .map((p) => {
      const count = nameCount(r.named, p.id)
      const paid = revealed ? (r.paid?.[p.id] ?? 0) : undefined
      return { id: p.id, name: p.name, count, ...(paid !== undefined && { paid }) }
    })
    .sort((a, b) => b.count - a.count)
  return {
    prompt: r.whole ?? r.fragments?.join(' ') ?? '',
    each,
    total,
    claims,
    ...(revealed && r.named?.missed && { missed: r.named.missed }),
    counts,
    ...(m === 'name:naming' && r.closesAt !== undefined && { closesAt: r.closesAt }),
    cleared: nameCleared(r.named),
    revealed,
    ...(r.settledAt !== undefined && { settledAt: r.settledAt }),
  }
}

function linkWall(state: State, m: Moment): LinkWall | null {
  const r = state.round
  if (!isFamily(m, 'link')) return null
  const l = r.link
  const val = l?.value ?? r.value
  const tiers: [number, number, number, number] = [
    linkPay(val, 2),
    linkPay(val, 3),
    linkPay(val, 4),
    linkPay(val, 5),
  ]
  if (!l) {
    return { cards: [], total: LINK.cards, at: 0, value: val, tiers, entries: [] }
  }
  const revealed = r.truth !== undefined
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const entries: LinkPlayer[] = Object.entries(l.locks)
    .map(([id, lock]) => ({
      id,
      name: nameOf(id),
      shown: lock.shown,
      at: lock.at,
      pay: linkPay(val, lock.shown),
      ...(revealed && lock.text !== undefined && { text: lock.text }),
      ...(revealed && { hit: !!l.hits?.[id] }),
      ...(revealed && l.overridden?.[id] && { overridden: true as const }),
    }))
    .sort((a, b) => a.at - b.at)
  return {
    cards: l.cards,
    total: l.total,
    at: l.at,
    ...(l.nextAt !== undefined && { nextAt: l.nextAt }),
    ...(l.fast && { fast: true as const }),
    value: val,
    tiers,
    entries,
    ...(revealed && { answer: r.answer ?? l.answer ?? '', settledAt: r.settledAt }),
  }
}

function pinWall(state: State, m: Moment): PinWall | null {
  const r = state.round
  if (!isFamily(m, 'pin') || r.window === undefined) return null
  const answers = r.answers ?? {}
  const locked = Object.keys(answers)
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const wall: PinWall = {
    points: r.value,
    lockers: [
      ...locked.map((id) => ({ id, locked: true })),
      ...answerers(state).filter((id) => answers[id] === undefined).map((id) => ({ id, locked: false })),
    ],
    closesAt: r.closesAt,
  }
  if (r.truth === undefined) return wall
  const truthCoord = decodePin(r.truth)
  if (!truthCoord) return wall
  const roster = state.players.map((p) => p.id)
  const entryIds = [
    ...roster.filter((id) => answers[id] !== undefined),
    ...Object.keys(answers).filter((id) => !roster.includes(id)),
  ]
  const raw = entryIds.flatMap((id) => {
    const coord = decodePin(answers[id]!)
    if (!coord) return []
    return [{ id, name: nameOf(id), lat: coord.lat, lon: coord.lon, km: pinDistanceKm(coord, truthCoord), paid: r.paid?.[id] ?? 0 }]
  })
  const nearest = raw.length ? Math.min(...raw.map((e) => e.km)) : Infinity
  const pins: PinMark[] = raw
    .map((e) => ({ ...e, nearest: e.km === nearest }))
    .sort((a, b) => a.km - b.km || a.name.localeCompare(b.name))
  const winners = pins.filter((p) => p.paid > 0)
  return {
    ...wall,
    reveal: {
      truth: { lat: truthCoord.lat, lon: truthCoord.lon, label: r.pin?.label ?? '' },
      pins,
      winners,
      ringKm: pinRingKm(pins.map((p) => p.km)),
      at: r.settledAt ?? 0,
    },
  }
}

export function revealTimes(r: Round): { lightAt: number; doneAt: number } | null {
  if (r.kind === 'choice' && r.choices && r.truth !== undefined) {
    const right = Object.keys(r.paid ?? {}).length
    const t = choiceTimes(r.choices.length - 1, right)
    return { lightAt: t.lightAt, doneAt: t.doneAt }
  }
  if (r.kind === 'closest' && r.truth !== undefined) {
    const { doneAt } = closestTimes(r.guessed ?? 0)
    return { lightAt: doneAt, doneAt }
  }
  if (r.kind === 'landslide' && r.truth !== undefined && r.climb) {
    const lightAt = swept(r.climb) ? LANDSLIDE_MS.sweep : 0
    return { lightAt, doneAt: lightAt + (Object.keys(r.paid ?? {}).length ? LANDSLIDE_MS.payAfter : 0) }
  }
  if (r.kind === 'order' && r.truth !== undefined) {
    const steps = r.ordering?.steps ?? orderRevealSteps(r.truth, r.answers ?? {})
    const { lightAt, doneAt } = orderRevealTimes(steps)
    const paid = Object.values(r.paid ?? {}).some((points) => points > 0)
    return { lightAt, doneAt: paid ? doneAt : lightAt + ORDER_MS.nobodyAfter + ORDER_MS.stamp }
  }
  if (r.kind === 'name' && r.truth !== undefined && r.named) {
    const lightAt = nameWinAt(r.named.total - r.named.claims.length)
    return { lightAt, doneAt: r.named.claims.length ? NAME_MS.landMs : lightAt + NAME_MS.nobodyAfter }
  }
  if (r.kind === 'link' && r.truth !== undefined && r.link) {
    const right = Object.keys(r.paid ?? {}).length
    const total = r.guessed ?? Object.keys(r.link.locks).length
    const t = linkTimes(right, Math.max(0, total - right))
    return { lightAt: t.lightAt, doneAt: t.doneAt }
  }
  if (r.kind === 'pin' && r.truth !== undefined) {
    const dists = r.nearest !== undefined
      ? Array.from({ length: Math.max(1, r.guessed ?? 1) }, (_, i) => (r.caught ?? [r.nearest!])[i] ?? Infinity)
      : Object.values(r.answers ?? {})
          .map((c) => pinDistanceCodes(c, r.truth!))
          .filter((d): d is number => d !== null)
    const { lightAt, doneAt } = pinRevealTimes(dists)
    return { lightAt, doneAt }
  }
  return null
}

export function scoresBeforeReveal(state: State): Record<ScoreKey, number> {
  const r = state.round
  const scores = { ...state.scores }
  for (const [id, points] of Object.entries(r.paid ?? {})) {
    const key = scoreKey(state, id)
    scores[key] = (scores[key] ?? 0) - points
  }
  return scores
}

function revealWall(state: State): RevealWall | null {
  const r = state.round
  if (!r.reveal) return null
  const heldAt = revealHeldAt(r)
  return {
    from: r.reveal.from,
    until: r.reveal.until,
    ...(heldAt !== undefined && { heldAt }),
    live: r.phase === 'ARMED',
    sharp: r.phase === 'IDLE',
    opensAt: r.armedAt,
  }
}

function closestWall(state: State, m: Moment): ClosestWall | null {
  const r = state.round
  if (!isFamily(m, 'closest') || r.window === undefined) return null
  const guesses = Object.entries(r.answers ?? {})
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const wall: ClosestWall = {
    ...(r.unit && { unit: r.unit }),
    ...(r.plain && { plain: true as const }),
    points: r.value,
    guessers: [
      ...guesses.map(([id]) => ({ id, guessed: true })),
      ...answerers(state).filter((id) => r.answers?.[id] === undefined).map((id) => ({ id, guessed: false })),
    ],
    closesAt: r.closesAt,
  }
  if (r.truth === undefined) return wall
  const truth = r.truth
  const scale = lineScale(guesses.map(([, g]) => g), truth)
  const paid = r.paid ?? {}
  const offOf = (g: number) => closestOff(g, truth)
  const nearest = Math.min(...guesses.map(([, g]) => offOf(g)))
  const marks: ClosestMark[] = guesses
    .map(([id, guess]) => {
      const off = offOf(guess)
      const points = paid[id] ?? 0
      return {
        id,
        name: nameOf(id),
        guess,
        text: formatNumber(guess, wall.plain),
        ...placeOn(scale, guess),
        off,
        paid: points,
        ...(points > 0 && { place: off === nearest ? (1 as const) : (2 as const) }),
      }
    })
    .sort((a, b) => a.guess - b.guess)
  return {
    ...wall,
    truth: { value: truth, text: formatNumber(truth, wall.plain), at: placeOn(scale, truth).at },
    marks,
    winners: marks.filter((k) => k.place === 1).map((k) => ({ name: k.name, paid: k.paid, off: k.off })),
  }
}

export function wallOf(state: State, local: Local): Wall {
  const r = state.round
  const m = momentOf(state, local)

  if (isFamily(m, 'arrival') || m === 'block:title') {
    return {
      moment: m,
      light: 'house',
      bill: null,
      call: null,
      beams: null,
      ...EMPTY_MIDDLE,
      transcript: null,
      award: null,
      timeline: false,
      value: null,
      choices: null,
      closest: null,
      landslide: null,
      ordering: null,
      named: null,
      link: null,
      pin: null,
      waiting: null,
      arrival: arrivalPresentation(state),
      title: titleFor(state, m),
      scores: null,
      milestone: null,
      newTop: null,
      reveal: null,
      countdown: null,
      takeover: null,
      chip: null,
      out: [],
    }
  }

  if (m === 'block:scores') return scoresWallOf(state, local)
  const showAward = !!r.award && (m === 'verdict:award' || m === 'verdict:penalty' || m === 'verdict:hold')

  const leader = m === 'answer:locked' || m === 'buzz:collecting' ? r.order[0] : undefined

  const scoreless = scorelessOf(state)
  const full = middleOf(state, m)
  const middle = !full || (scoreless && ('prompt' in full || 'next' in full)) ? {} : full
  const called = calledAt(m, local)
  const here = state.night && m !== 'idle:finale' && !local.revealing
    ? milestonesAt(state.night, state, {
        questionId: r.questionId || undefined,
        matchId: state.minigame?.phase === 'results' ? state.minigame.matchId : undefined,
      })
    : []

  const wall = {
    moment: m,
    bill: billOf(state, m, !!local.reboundHeld, 'faceoff' in middle || 'hero' in middle, called),
    call: callOf(state, m),
    ...EMPTY_MIDDLE,
    ...middle,
    pairLine: 'faceoff' in middle ? mayBuzz(state, m, !!local.reboundHeld, true) ?? null : null,
    transcript: r.spoken && m !== 'duel:nominating'
      ? { name: r.spoken.name, text: r.spoken.transcript, hit: r.spoken.hit }
      : null,
    award:
      showAward && r.award ? { ...r.award, answer: r.answer, ...(scoreless && { scoreless: true as const }) } : null,
    timeline: !!leader && r.order.length > 1,
    value: 'next' in middle || scoreless || called || isFamily(m, 'landslide') || isFamily(m, 'name') || isFamily(m, 'link') ? null : r.phase !== 'IDLE' || isFamily(m, 'answer') || isFamily(m, 'verdict') || isFamily(m, 'choice') || isFamily(m, 'closest') || isFamily(m, 'order') || isFamily(m, 'pin') ? r.value : null,
    choices: choiceWall(state, m),
    closest: closestWall(state, m),
    landslide: landslideWall(state, m),
    ordering: orderWall(state, m),
    named: nameWall(state, m),
    link: linkWall(state, m),
    pin: pinWall(state, m),
    waiting:
      m === 'choice:listening'
        ? { kind: 'choice' as const, count: Math.min(LETTERS.length, Math.max(2, r.choiceCount ?? 4)) }
        : m === 'closest:listening'
          ? { kind: 'closest' as const }
          : m === 'order:listening'
            ? { kind: 'order' as const }
            : m === 'pin:listening'
              ? { kind: 'pin' as const }
              : null,
    reveal: revealWall(state),
    arrival: null,
    title: null,
    scores: null,
    milestone: here.find((x) => x.kind !== 'leader')?.text ?? null,
    newTop: here.findLast((x) => x.kind === 'leader')?.key ?? null,
    countdown: countdownOf(state, m, local),
    takeover: full && 'hero' in full && full.hero.tone === 'answering' && r.order.length > 0 ? r.attemptId : null,
    chip: chipOf(state, m, local),
    out: called || state.duel ? [] : r.lockedOut.map((k) => state.teams.find((t) => t.id === k)?.name ?? state.players.find((p) => p.id === k)?.name ?? '?'),
  }
  return { ...wall, beams: beamsOf(wall), light: lightOf(wall, local) }
}

function callOf(state: State, m: Moment): Call | null {
  const r = state.round
  if (m === 'choice:reveal') return choiceCall(state)
  const won = r.award && !isPenalty(r.award) ? r.award : null
  if (m === 'verdict:award' && won && state.duel?.seated && !scorelessOf(state)) {
    const id = r.order[0]?.playerId ?? state.players.find((p) => p.name === won.name)?.id ?? won.name
    return { tone: 'won', names: [{ id, name: won.name }], stamp: `${won.points > 0 ? '+' : ''}${won.points} · wins the duel` }
  }
  if (m !== 'verdict:unanswered' && m !== 'duel:dead') return null
  const stamp = state.duel && bothMissed(state) ? 'Both missed' : 'Time’s up'
  return { tone: 'none', ...(r.answer && { headline: { text: r.answer } }), names: [], stamp }
}

function chipOf(state: State, m: Moment, local: Local): Wall['chip'] {
  const r = state.round
  if (r.phase !== 'ARMED' && r.phase !== 'COLLECTING') return null
  if (isFamily(m, 'choice') || isFamily(m, 'closest') || isFamily(m, 'landslide') || isFamily(m, 'order') || isFamily(m, 'name') || isFamily(m, 'link') || isFamily(m, 'pin') || r.buzzable?.length === 0) return null
  if (!local.open) return 'standby'
  return local.closed ? null : 'open'
}

function countdownOf(state: State, m: Moment, local: Local): Wall['countdown'] {
  const r = state.round
  if (r.closesAt === undefined) return null
  if (m === 'choice:picking' || m === 'closest:guessing' || m === 'order:ordering' || m === 'name:naming' || m === 'pin:pinning') return { until: r.closesAt, early: allAnswered(state) }
  if (m === 'link:playing') return { until: r.closesAt, early: !!r.link?.fast || allAnswered(state) }
  const waiting = m === 'buzz:open' || (m === 'duel:faceoff' && local.open && isPenalty(r.award)) || reopened(m, local) || (m === 'buzz:collecting' && r.order.length === 0)
  return waiting ? { until: r.closesAt, early: false } : null
}

export type Mood = 'waiting' | 'open' | 'placed' | 'first' | 'barred' | 'verdict'
export type Phone = { label: string; sub: string; mood: Mood; talk: boolean; tone?: Exclude<HeroTone, 'answering'>; react: boolean }
export type Mine = {
  frozen: boolean
  barred: boolean
  locked?: boolean
  scored?: boolean
  spectator: boolean
  dead: boolean
  pairNames?: string[]
  won: boolean
  deltaMs?: number
  pressed: boolean
  armed: boolean
  open: boolean
  judging: boolean
  place?: number
  called?: boolean
  next?: number
  nextKind?: QuestionKind
  last?: boolean
  answer?: number
  orderRight?: number
  pinKm?: number
  pinLabel?: string
  summit?: boolean
  named?: number
  linkText?: string
  linkPay?: number
  linkAnswer?: string
  linkHit?: boolean
  choices?: string[]
  unit?: string
  plain?: boolean
  truth?: number
  paid?: number
  closed?: boolean
  nearest?: number
  value?: number
  awardPoints?: number
  told?: Award
  duel?: boolean
  teamMissed?: string
  answerShown?: boolean
  rival?: string
  missHeld?: boolean
  waits?: string
  gain?: number
}

const BEFORE_REVEAL: Partial<Record<Moment, Moment>> = {
  'choice:reveal': 'choice:picking',
  'closest:reveal': 'closest:guessing',
  'landslide:reveal': 'landslide:climbing',
  'order:reveal': 'order:ordering',
  'name:reveal': 'name:naming',
  'link:reveal': 'link:playing',
  'pin:reveal': 'pin:pinning',
}

export function heldMoment(m: Moment, revealing?: Revealing): Moment {
  return (revealing && BEFORE_REVEAL[m]) || m
}

export function phoneOf(m: Moment, f: Mine): Phone {
  const react = !isFamily(m, 'arrival') && ((!!f.locked && !f.won) || !!f.scored)
  return { ...card(m, f), react }
}

function card(m: Moment, f: Mine): Omit<Phone, 'react'> {
  if (m === 'arrival:lobby') {
    return { label: 'Test buzzer', sub: 'Practice only · no points', mood: 'waiting', talk: false }
  }
  if (m === 'block:scores') return scoresCard(f)
  if (m === 'arrival:introduction' || m === 'block:title') {
    return { label: 'Wait', sub: f.waits ?? 'Waiting for the host', mood: 'waiting', talk: false }
  }
  if (m === 'idle:finale') {
    if (!f.called) return { label: 'Final', sub: 'Watch the board', mood: 'waiting', talk: false }
    return f.place === 1
      ? { label: 'Winner', sub: 'Top of the standings', mood: 'first', talk: false }
      : { label: 'Final', sub: f.place ? `${ordinal(f.place)} place` : '', mood: 'waiting', talk: false }
  }
  if (m === 'duel:nominating') return { label: 'Wait', sub: 'The host is picking', mood: 'waiting', talk: false }
  if (f.told && !isPenalty(f.told) && !f.won && (m === 'verdict:award' || m === 'idle:ready')) {
    return verdict(f.told, f.duel)
  }
  if (f.frozen) {
    return {
      label: 'Frozen',
      sub: 'Frozen out for this question',
      mood: 'barred',
      talk: false,
    }
  }
  if (f.dead) {
    return { label: 'Both missed', sub: f.answerShown ? 'Answer on the board' : 'No winner', mood: 'waiting', talk: false }
  }
  if (m === 'verdict:unanswered') {
    return { label: 'Time’s up', sub: f.answerShown ? 'Answer on the board' : 'Watch the board', mood: 'waiting', talk: false }
  }
  if (f.barred) {
    return {
      label: 'Out',
      sub: f.teamMissed
        ? `Your team missed · ${f.teamMissed} is out for this question`
        : 'Wrong answer — locked out for this question',
      mood: 'barred',
      talk: false,
    }
  }
  if ((f.spectator || f.missHeld) && f.told && isPenalty(f.told) && m === 'duel:faceoff') {
    const left = f.pairNames?.filter((n) => n !== f.told!.name) ?? []
    return { ...verdict(f.told), sub: ['Missed', f.told.points !== 0 && `−${Math.abs(f.told.points)}`, f.spectator && left.length === 1 && `${left[0]} may buzz`].filter(Boolean).join(' · ') }
  }
  if (f.spectator) {
    return {
      label: 'Duel',
      sub: 'Duel in progress',
      mood: 'waiting',
      talk: false,
    }
  }
  if (isPenalty(f.told) && m === 'verdict:hold') {
    return verdict(f.told!)
  }
  if (m === 'choice:listening') {
    return { label: 'Listen', sub: 'Choices appear after the question', mood: 'waiting', talk: false }
  }
  if (m === 'choice:picking') {
    if (f.answer === undefined && f.closed) return { label: 'Time’s up', sub: 'Watch the board', mood: 'waiting', talk: false }
    return f.answer === undefined
      ? { label: 'Pick', sub: '', mood: 'waiting', talk: false }
      : { label: 'Locked', sub: `Your pick · ${f.choices?.[f.answer] ?? ''}`, mood: 'placed', talk: false }
  }
  if (m === 'choice:reveal') {
    if (f.answer !== undefined && f.answer === f.truth) {
      return { label: 'Right', sub: `+${f.value ?? 0}`, mood: 'first', talk: false }
    }
    const answer = f.truth === undefined ? '' : f.choices?.[f.truth] ?? ''
    return { label: f.answer === undefined ? 'No pick' : 'Wrong', sub: `It was ${answer}`, mood: 'barred', talk: false }
  }
  if (m === 'closest:listening') {
    return { label: 'Listen', sub: 'Guess once the question is read', mood: 'waiting', talk: false }
  }
  if (m === 'closest:guessing') {
    if (f.answer !== undefined) return { label: 'Locked', sub: `Your guess · ${withUnit(f.answer, f.unit, f.plain)}`, mood: 'placed', talk: false }
    return f.closed
      ? { label: 'Time’s up', sub: 'Watch the board', mood: 'waiting', talk: false }
      : { label: 'Guess', sub: '', mood: 'waiting', talk: false }
  }
  if (m === 'closest:reveal') {
    const truth = f.truth === undefined ? '' : withUnit(f.truth, f.unit, f.plain)
    if (f.answer === undefined) return { label: 'No guess', sub: `It was ${truth}`, mood: 'waiting', talk: false }
    const off = closestOff(f.answer, f.truth ?? f.answer)
    if (f.paid) {
      const sub = `+${f.paid} · ${off === 0 ? 'spot on' : `${formatNumber(off, f.plain)} off`}`
      if (off === f.nearest) return { label: off === 0 ? 'Exact' : 'Nearest', sub, mood: 'first', talk: false }
      return { label: 'Second', sub, mood: 'placed', talk: false }
    }
    return { label: `${formatNumber(off, f.plain)} off`, sub: `It was ${truth}`, mood: 'waiting', talk: false }
  }
  if (m === 'landslide:listening') {
    return { label: 'Listen', sub: 'Left is true, right is false', mood: 'waiting', talk: false }
  }
  if (m === 'landslide:climbing') return { label: 'Climbing', sub: 'Watch the board', mood: 'waiting', talk: false }
  if (m === 'landslide:reveal') {
    if (f.paid === undefined) return { label: 'Climb over', sub: 'Watch the board', mood: 'waiting', talk: false }
    return f.summit
      ? { label: 'Summit', sub: signed(f.paid), mood: 'first', talk: false }
      : { label: 'Swept off', sub: signed(f.paid), mood: 'barred', talk: false }
  }
  if (m === 'order:listening') {
    return { label: 'Listen', sub: 'In order', mood: 'waiting', talk: false }
  }
  if (m === 'order:ordering') {
    if (f.answer !== undefined) return { label: 'Locked', sub: 'Watch the board', mood: 'placed', talk: false }
    return f.closed
      ? { label: 'Time’s up', sub: 'Watch the board', mood: 'waiting', talk: false }
      : { label: 'Order', sub: '', mood: 'waiting', talk: false }
  }
  if (m === 'order:reveal') {
    if (f.answer === undefined) return { label: 'No order', sub: '', mood: 'barred', talk: false }
    const right = f.orderRight ?? 0
    if (right === ORDER_COUNT) return { label: '4 of 4', sub: `+${f.paid ?? 0}`, mood: 'first', talk: false }
    if (right > 0) return { label: `${right} of 4`, sub: `+${f.paid ?? 0}`, mood: 'placed', talk: false }
    return { label: '0 of 4', sub: '0', mood: 'barred', talk: false }
  }
  if (m === 'name:listening') {
    return { label: 'Listen', sub: 'Get ready to name', mood: 'waiting', talk: false }
  }
  if (m === 'name:naming') return { label: 'Naming', sub: 'Watch the board', mood: 'waiting', talk: false }
  if (m === 'name:reveal') {
    const count = f.named ?? 0
    if (count > 0) return { label: `${count} named`, sub: f.paid ? signed(f.paid) : 'Watch the board', mood: 'first', talk: false }
    return { label: '0 named', sub: 'Watch the board', mood: 'waiting', talk: false }
  }
  if (m === 'link:listening') {
    return { label: 'Listen', sub: 'Cards turning next', mood: 'waiting', talk: false }
  }
  if (m === 'link:playing') {
    if (f.answer !== undefined) {
      return { label: f.linkText ? `“${f.linkText}”` : 'Locked', sub: `${f.linkPay ?? 0} pts`, mood: 'placed', talk: false }
    }
    return f.closed
      ? { label: 'Time’s up', sub: 'Watch the board', mood: 'waiting', talk: false }
      : { label: 'Link', sub: '', mood: 'waiting', talk: false }
  }
  if (m === 'link:reveal') {
    const ans = f.linkAnswer ?? ''
    if (f.answer === undefined) return { label: 'No answer', sub: ans ? `It was ${ans}` : '', mood: 'barred', talk: false }
    if (f.linkHit) return { label: 'Right', sub: ans ? `+${f.paid ?? 0} · ${ans}` : `+${f.paid ?? 0}`, mood: 'first', talk: false }
    return { label: 'Wrong', sub: ans ? `It was ${ans}` : '', mood: 'barred', talk: false }
  }
  if (m === 'pin:listening') {
    return { label: 'Listen', sub: 'Pin it', mood: 'waiting', talk: false }
  }
  if (m === 'pin:pinning') {
    if (f.answer !== undefined) return { label: 'Locked', sub: 'Watch the board', mood: 'placed', talk: false }
    return f.closed
      ? { label: 'Time’s up', sub: 'Watch the board', mood: 'waiting', talk: false }
      : { label: 'Pin', sub: '', mood: 'waiting', talk: false }
  }
  if (m === 'pin:reveal') {
    if (f.answer === undefined) return { label: 'No pin', sub: f.pinLabel ?? '', mood: 'waiting', talk: false }
    const km = f.pinKm ?? 0
    if (f.paid) {
      const sub = `+${f.paid} · ${formatKm(km)}`
      if (f.nearest !== undefined && km === f.nearest) return { label: 'Nearest', sub, mood: 'first', talk: false }
      return { label: 'Inside', sub, mood: 'placed', talk: false }
    }
    return { label: formatKm(km), sub: f.pinLabel ?? '', mood: 'waiting', talk: false }
  }
  if ((m === 'verdict:award' || m === 'idle:ready') && f.won && f.awardPoints !== undefined) {
    return { label: 'Right', sub: `+${f.awardPoints}${f.duel ? ' · you win the duel' : ''}`, mood: 'first', talk: false }
  }
  const shut = !f.armed && (isFamily(m, 'answer') || m === 'verdict:hold')

  if (f.won && shut) return { label: 'You’re up', sub: 'Answer it', mood: 'first', talk: f.judging }
  if (f.pressed && f.armed) {
    return { label: 'In', sub: 'Checking buzz order…', mood: 'placed', talk: false }
  }
  if (shut) {
    return {
      label: 'Locked',
      sub:
        m === 'verdict:hold'
          ? 'Reopening in a moment'
          : f.deltaMs !== undefined
            ? `+${f.deltaMs} ms`
            : isFamily(m, 'answer')
              ? f.rival ? `${f.rival} is answering` : 'Someone else is answering'
              : '',
      mood: 'barred',
      talk: false,
    }
  }
  if (f.open) return { label: 'Buzz', sub: '', mood: 'open', talk: false }
  if (f.armed) return { label: 'Wait', sub: 'Any moment', mood: 'waiting', talk: false }
  if (m === 'idle:ready' && f.next !== undefined) {
    const kind = f.nextKind ? KIND_LABEL[f.nextKind] : undefined
    const lead = `${f.last ? 'Last' : 'Next'} question`
    const sub = [
      lead,
      kind,
      f.nextKind === 'landslide'
        ? `up to ${LANDSLIDE_TOP} points`
        : f.nextKind === 'link'
          ? `up to ${linkPay(f.next, LINK.start)} points`
          : f.nextKind === 'pin'
            ? `up to ${Math.round(f.next * PIN_TOP_MULT)} points`
            : `${f.next} points`,
    ]
      .filter((p): p is string => !!p)
      .map((p) => (kind ? p.replace(/ /g, '\u00a0') : p))
      .join(' · ')
    return { label: 'Wait', sub, mood: 'waiting', talk: false }
  }
  return { label: 'Wait', sub: 'Waiting for host', mood: 'waiting', talk: false }
}

function verdict(a: Award, duel?: boolean): Omit<Phone, 'react'> {
  const miss = isPenalty(a)
  const points = a.points === 0 ? '' : `${a.points > 0 ? '+' : '−'}${Math.abs(a.points)} · `
  return {
    label: a.name,
    sub: points + (miss ? 'wrong, rebound opening' : duel ? 'wins the duel' : 'right'),
    mood: 'verdict',
    talk: false,
    tone: miss ? 'penalised' : 'awarded',
  }
}

const withUnit = (n: number, unit?: string, plain?: boolean) => (unit ? `${formatNumber(n, plain)} ${unit}` : formatNumber(n, plain))

export type CastMember = { id: string; name: string; away: boolean; ready: boolean; role?: string }
export type CastGroup = { name?: string; color?: string; members: CastMember[] }
export type RunningEntry = { title: string; state: 'done' | 'now' | 'ahead' }

export type TitleCard = IntroductionCopy & {
  game: string
  place: 'first' | 'next' | 'only'
  stakes: string | null
  running: RunningEntry[] | null
  cast: CastGroup[]
  ready: { count: number; of: number } | null
  waits: string
}

function blockMoment(state: State, local: Local): Moment | null {
  if (scoresUp(state, local)) return 'block:scores'
  return state.minigame?.phase === 'ready' ? 'block:title' : null
}

const clued = (state: State) => state.round.clued ?? (!!state.round.fragments?.length || !!state.round.image || !!state.typed)

function atRest(state: State): boolean {
  const r = state.round
  return r.phase === 'IDLE' && !r.questionId && !clued(state) && !state.readingActive
}

export function titleCardOf(state: State): TitleCard | null {
  const a = state.arrival
  if (a?.kind === 'introduction') return titleCard(state, a.blockAt, true)
  const s = state.setlist
  const mg = state.minigame
  if (mg?.phase === 'ready') return titleCard(state, s?.blocks[s.at]?.game === mg.id ? s.at : null, false)
  const block = s?.blocks[s.at]
  if (a || !s || !block || mg) return null
  return atRest(state) && (isMinigameId(block.game) || s.done === 0) ? titleCard(state, s.at, false) : null
}

export function matchCardOf(state: State): TitleCard | null {
  const mg = state.minigame
  if (!mg || mg.phase === 'ready') return null
  const s = state.setlist
  return titleCard(state, s?.blocks[s.at]?.game === mg.id ? s.at : null, false)
}

function titleCard(state: State, blockAt: number | null, blocking: boolean): TitleCard {
  const s = state.setlist
  const ready = state.minigame?.phase === 'ready' ? state.minigame : undefined
  const block = blockAt === null ? undefined : s?.blocks[blockAt]
  const { game, title, goal, phone } = blockAt === null ? { game: state.minigame!.id, ...introductionFor(state.minigame!.id) } : blockCopy(state, blockAt)
  return {
    game, title, goal, phone,
    place: blockAt === null ? 'only' : blockAt > 0 ? 'next' : 'first',
    stakes: ready ? ready.stakes ?? null : block ? blockStakes(state, block) : null,
    running: s ? s.blocks.map((b, i) => ({ title: introductionFor(b.game).title, state: i < s.at ? 'done' : i === s.at ? 'now' : 'ahead' })) : null,
    cast: titleCastOf(state),
    ready: readyAsked(state) ? readyCount(state, ready?.lobby?.ready ?? []) : null,
    waits: titleWaits(state, blockAt, blocking),
  }
}

function readyCount(state: State, ready: string[]): { count: number; of: number } {
  const here = state.players.filter((p) => p.connected)
  return { count: here.filter((p) => ready.includes(p.id)).length, of: here.length }
}

function titleCastOf(state: State): CastGroup[] {
  const mg = state.minigame
  const ready = mg?.phase === 'ready' ? mg.lobby?.ready ?? [] : []
  const member = (p: Player, role?: string): CastMember =>
    ({ id: p.id, name: p.name, away: !p.connected, ready: ready.includes(p.id), ...(role && { role }) })
  if (mg?.phase === 'ready' && mg.sides) {
    return mg.sides.map((side) => ({
      name: side.name,
      ...(side.color && { color: side.color }),
      members: side.members.flatMap((m) => state.players.filter((p) => p.id === m.id).map((p) => member(p, m.role))),
    }))
  }
  if (state.grouping === 'teams') {
    const teams = state.teams
      .map((t) => ({ name: t.name, color: t.color, members: state.players.filter((p) => p.teamId === t.id).map((p) => member(p)) }))
      .filter((g) => g.members.length > 0)
    const loose = state.players.filter((p) => !state.teams.some((t) => t.id === p.teamId))
    return loose.length ? [...teams, { members: loose.map((p) => member(p)) }] : teams
  }
  return [{ members: state.players.map((p) => member(p)) }]
}

export function titleFor(state: State, m: Moment): TitleCard | null {
  return m === 'arrival:introduction' || m === 'block:title' ? titleCardOf(state) : null
}

export const SCORES_SCHEDULE = { rows: 700, count: 400, climb: 1300, call: 2900 }
export const HANDOVER = { narrow: 300, cross: 400, leave: 150, dim: 300, rise: 400, drop: 200, phone: 200 }
export const COUNT_IN_MS = 3_000

export function countIn(startsAt: number | undefined, now: number): number {
  const run = COUNT_IN_MS - HANDOVER.narrow - HANDOVER.cross
  const left = (startsAt ?? 0) - now
  return left > 0 && left <= run ? Math.ceil((3 * left) / run) : 0
}
export const SCORES_COUNT = { span: 1500, min: 300, max: 800 }

export type ScoresStep = 'rows' | 'count' | 'climb' | 'call'

export type ScoresRow = {
  key: string
  name: string
  color?: string
  before: number
  after: number
  gain: number
  placeBefore: number | null
  placeAfter: number | null
  moved: number
}

export type ScoresCall =
  | { kind: 'leader'; names: string[]; keys: string[] }
  | { kind: 'tie'; names: string[]; keys: string[]; fresh: boolean }
  | { kind: 'climb'; name: string; keys: string[]; to: number }
  | { kind: 'state'; text: string }
  | { kind: 'result'; winners: string[]; keys: string[] }

export type ScoresWall = { id: string; at: number; lead: number; title: string; rows: ScoresRow[]; winners: string[]; call: ScoresCall }

type ScoresClock = Pick<ScoresBeat, 'gains' | 'still' | 'match'>

export const scoresLead = (beat: { match?: true }): number => (beat.match ? HANDOVER.dim + HANDOVER.rise : 0)

export const countSlotMs = (gainers: number) =>
  Math.round(Math.min(SCORES_COUNT.max, Math.max(SCORES_COUNT.min, SCORES_COUNT.span / Math.max(1, gainers))))

const gainersOf = (beat: ScoresClock) => Object.values(beat.gains).filter((g) => g !== 0).length

const stepsOf = (beat: ScoresClock): ScoresStep[] =>
  Object.keys(beat.gains).length === 0 ? ['rows', 'call'] : beat.still ? ['rows', 'count', 'call'] : ['rows', 'count', 'climb', 'call']

const stepMs = (beat: ScoresClock, step: ScoresStep) =>
  SCORES_SCHEDULE[step] + (step === 'count' ? gainersOf(beat) * countSlotMs(gainersOf(beat)) : step === 'rows' ? scoresLead(beat) : 0)

export function scoresStep(beat: ScoresClock, elapsedMs: number): { step: ScoresStep | 'over'; until: number } {
  let until = 0
  for (const step of stepsOf(beat)) {
    until += stepMs(beat, step)
    if (elapsedMs < until) return { step, until }
  }
  return { step: 'over', until: Infinity }
}

export const scoresStepAt = (beat: ScoresBeat | undefined, now: number | undefined): ScoresStep | 'over' =>
  beat && now !== undefined ? scoresStep(beat, now - beat.at).step : 'over'

export function scoresStart(beat: ScoresClock, step: ScoresStep | 'over'): number {
  const steps = stepsOf(beat)
  let at = 0
  for (const s of ['rows', 'count', 'climb', 'call'] as const) {
    if (s === step) return at
    if (steps.includes(s)) at += stepMs(beat, s)
  }
  return at
}

export function scoresStill(state: State): boolean {
  const rows = scoresOf(state)?.rows ?? []
  return rows.every((r, i) => i === 0 || rows[i - 1]!.after >= r.after)
}

export function scoresLeft(beat: ScoresBeat | undefined, now: number): number {
  return beat ? Math.max(0, beat.at + scoresStart(beat, 'over') - now) : 0
}

function scoresUp(state: State, local: Local): boolean {
  const r = state.round
  return !!state.scoresBeat && local.scoresStep !== 'over' && !state.minigame && state.arrival?.kind !== 'lobby' &&
    r.phase === 'IDLE' && !clued(state) && !state.readingActive
}

export function scoresOf(state: State): ScoresWall | null {
  const beat = state.scoresBeat
  if (!beat) return null
  const keys: { key: string; name: string; color?: string }[] = state.grouping === 'teams'
    ? state.teams.map((t) => ({ key: t.id, name: t.name, color: t.color }))
    : state.players.map((p) => ({ key: p.id, name: p.name }))
  const after = placed(keys.map((k) => ({ score: state.scores[k.key] ?? 0 })))
  const before = placed(after.map((a, i) => ({ score: a.score - (beat.gains[keys[i]!.key] ?? 0) })))
  const rows = keys.map((k, i): ScoresRow => {
    const placeBefore = before[i]!.place ?? null
    const placeAfter = after[i]!.place ?? null
    return {
      ...k, before: before[i]!.score, after: after[i]!.score, gain: after[i]!.score - before[i]!.score, placeBefore, placeAfter,
      moved: placeBefore !== null && placeAfter !== null ? placeBefore - placeAfter : 0,
    }
  }).sort((a, b) => b.before - a.before)
  return { id: beat.id, at: beat.at, lead: scoresLead(beat), title: `After ${introductionFor(beat.game).title}`, rows, winners: beat.winners.map((w) => w.key), call: scoresCallOf(beat, rows) }
}

function scoresCallOf(beat: ScoresBeat, rows: ScoresRow[]): ScoresCall {
  if (Object.keys(beat.gains).length === 0) return { kind: 'result', winners: beat.winners.map((w) => w.name), keys: beat.winners.map((w) => w.key) }
  if (rows.every((r) => r.after === 0)) return { kind: 'state', text: 'All level' }
  if (rows.every((r) => r.after <= 0)) return { kind: 'state', text: 'Still at zero' }
  const topOf = (score: (r: ScoresRow) => number) => rows.filter((r) => score(r) === Math.max(...rows.map(score)))
  const now = topOf((r) => r.after)
  const was = rows.every((r) => r.before <= 0) ? [] : topOf((r) => r.before)
  if (now.length > 1) {
    return { kind: 'tie', names: now.map((r) => r.name), keys: now.map((r) => r.key), fresh: was.length !== now.length || was.some((r) => !now.includes(r)) }
  }
  const leader = now[0]!
  if (was.length !== 1 || was[0] !== leader) return { kind: 'leader', names: [leader.name], keys: [leader.key] }
  const climb = rows.filter((r) => r.moved >= 2).sort((a, b) => b.moved - a.moved || a.placeAfter! - b.placeAfter!)[0]
  if (climb) return { kind: 'climb', name: climb.name, keys: [climb.key], to: climb.placeAfter! }
  const rest = rows.filter((r) => r !== leader)
  return { kind: 'state', text: rest.length ? `${leader.name} leads by ${leader.after - Math.max(...rest.map((r) => r.after))}` : `${leader.name} leads` }
}

export function mine(scores: ScoresWall, key: string): { gain: number; place: number | null; moved: number; gap: string } | null {
  const me = scores.rows.find((r) => r.key === key)
  if (!me) return null
  const others = scores.rows.filter((r) => r !== me)
  const level = others.find((r) => r.after === me.after)
  const above = others.filter((r) => r.after > me.after).sort((a, b) => a.after - b.after)[0]
  const gap = level
    ? `Level with ${level.name}`
    : above
      ? `${above.after - me.after} behind ${above.name}`
      : others.length ? `Leading by ${me.after - Math.max(...others.map((r) => r.after))}` : ''
  return { gain: me.gain, place: me.placeAfter, moved: me.moved, gap }
}

function scoresWallOf(state: State, local: Local): Wall {
  const wall = {
    moment: 'block:scores' as const,
    ...EMPTY_MIDDLE,
    unanswered: null,
    transcript: null,
    award: null,
    timeline: false,
    value: null,
    landslide: null,
    ordering: null,
    named: null,
    link: null,
    pin: null,
    choices: null,
    closest: null,
    waiting: null,
    reveal: null,
    arrival: null,
    title: null,
    scores: scoresOf(state),
    milestone: null,
    newTop: null,
    countdown: null,
    takeover: null,
    bill: null,
    call: null,
    beams: null,
    chip: null,
    out: [],
  }
  return { ...wall, light: lightOf(wall, local) }
}

function scoresLight(w: Pick<Wall, 'scores'>, local: Pick<Local, 'scoresStep'>): Light {
  const kind = w.scores?.call.kind
  return local.scoresStep === 'call' && (kind === 'leader' || kind === 'tie') ? 'gold' : 'show'
}

function scoresCard(f: Mine): Omit<Phone, 'react'> {
  const sub = f.gain ? `${f.gain > 0 ? '+' : '−'}${Math.abs(f.gain)}` : 'No points this block'
  return { label: 'Scores', sub, mood: 'waiting', talk: false }
}
