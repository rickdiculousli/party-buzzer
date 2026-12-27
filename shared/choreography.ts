import { choiceTimes } from './choice.ts'
import { CLOSEST_REVEAL, closestTimes } from './closest.ts'
import { LANDSLIDE, LANDSLIDE_MS, swept } from './landslide.ts'
import { linkTimes, linkTotalMs } from './link.ts'
import { NAME_FEW, NAME_MS, nameWinAt } from './name.ts'
import { countRight, decodeOrder, ORDER_COUNT, ORDER_MS, orderRevealSteps, orderRevealTimes, playerGotPlace } from './order.ts'
import { PIN_MS, pinDistanceCodes, pinRevealTimes } from './pin.ts'
import { isPenalty, WON_BY, type DuelState, type QuestionKind, type Round, type State, type WonBy } from './protocol.ts'
import { setlistSpent } from './recap.ts'
import { scoreKey } from './scoring.ts'
import { chunks, TUNE, type Tunable } from './tunables.ts'
import { countOrder, countSlotMs, FINALE_SCHEDULE, finaleTiers, SCORES_SCHEDULE, scoresOf, type LandslideWall, type ScoresWall } from './wall.ts'

export type Cue = 'stamp' | 'leader' | 'type' | 'award' | 'penalty' | 'pause-in' | 'pause-out'
  | 'join' | 'open' | 'tick' | 'tick-last' | 'time-up' | 'podium' | 'fanfare' | 'climb' | 'score-tick'
  | 'rumble' | 'rockfall' | 'landslide-yelp-1' | 'landslide-yelp-2' | 'landslide-chorus' | 'landslide-split' | 'landslide-slide' | 'landslide-stamp' | 'landslide-scramble' | 'landslide-whoop'
  | 'points-pour-1' | 'points-pour-2' | 'points-pour-3'
  | 'points-pour-light-1' | 'points-pour-light-2' | 'points-pour-light-3' | 'points-pour-heavy-1' | 'points-pour-heavy-2' | 'points-pour-heavy-3'
  | 'scores-open' | 'scores-step-1' | 'scores-step-2' | 'scores-step-3' | 'scores-step-4' | 'scores-step-5' | 'scores-step-6' | 'scores-step-7' | 'scores-step-8' | 'scores-step-9' | 'scores-step-10' | 'scores-step-11' | 'scores-step-12' | 'scores-rise' | 'scores-lift' | 'scores-leader' | 'scores-tie' | 'scores-settle'
  | 'choice-out-1' | 'choice-out-2' | 'choice-out-3' | 'choice-out-4' | 'choice-out-5' | 'choice-lit' | 'choice-won' | 'choice-none'
  | 'closest-guess' | 'closest-truth' | 'closest-won' | 'closest-none'
  | 'order-turn' | 'order-place-1' | 'order-place-2' | 'order-place-3' | 'order-place-4' | 'order-row' | 'order-near' | 'order-lost' | 'order-none'
  | 'link-card-3' | 'link-card-4' | 'link-card-5' | 'link-lands' | 'link-bare' | 'link-none' | 'answer-home'
  | 'name-claim-1' | 'name-claim-2' | 'name-claim-3' | 'name-claim-4' | 'name-claim-5' | 'name-claim-6' | 'name-missed' | 'name-won' | 'name-full'
  | 'duel-lights' | 'duel-versus'
  | 'ink-warm' | 'ink-key' | 'ink-stop' | 'ink-channel' | 'ink-brownout' | 'ink-win'
  | 'poker-final'
  | 'pin-drop' | 'pin-truth' | 'pin-catch-1' | 'pin-catch-2' | 'pin-catch-3'
  | 'phone-open' | 'phone-press' | 'phone-up' | 'phone-award' | 'phone-out' | 'phone-refuse'
  | 'sketch-turn' | 'sketch-yours' | 'sketch-go' | 'sketch-miss' | 'sketch-close' | 'sketch-got'
  | 'sketch-right' | 'sketch-hint' | 'sketch-tick' | 'sketch-all' | 'sketch-timeup' | 'sketch-pass' | 'sketch-over'
  | 'poker-deal' | 'poker-tap' | 'poker-flip' | 'poker-chips' | 'poker-sweep' | 'poker-push' | 'poker-fold' | 'poker-poof' | 'poker-puft' | 'poker-check' | 'poker-allin' | 'poker-drumroll' | 'poker-win' | 'poker-bust' | 'poker-level' | 'poker-tick' | 'poker-auto' | 'poker-nope' | 'poker-detent' | 'poker-react' | 'poker-puck'

export type CueSemantic =
  | 'countdown'
  | 'foley'
  | 'step'
  | 'stumble'
  | 'home'
  | 'home-bare'
  | 'home-won'
  | 'home-loss'
  | 'encore'
  | 'loss'
  | 'call'
  | 'points'
  | 'ambient'

export const CUE_SEMANTIC: Record<Cue, CueSemantic> = {
  stamp: 'ambient',
  leader: 'ambient',
  type: 'foley',
  award: 'home-won',
  penalty: 'stumble',
  'pause-in': 'foley',
  'pause-out': 'foley',
  join: 'ambient',
  open: 'ambient',
  tick: 'countdown',
  'tick-last': 'countdown',
  'time-up': 'countdown',
  podium: 'step',
  fanfare: 'home-won',
  climb: 'ambient',
  'score-tick': 'ambient',
  rumble: 'foley',
  rockfall: 'foley',
  'landslide-yelp-1': 'foley',
  'landslide-yelp-2': 'foley',
  'landslide-chorus': 'foley',
  'landslide-split': 'foley',
  'landslide-slide': 'foley',
  'landslide-stamp': 'foley',
  'landslide-scramble': 'foley',
  'landslide-whoop': 'foley',
  'points-pour-1': 'points',
  'points-pour-2': 'points',
  'points-pour-3': 'points',
  'points-pour-light-1': 'points',
  'points-pour-light-2': 'points',
  'points-pour-light-3': 'points',
  'points-pour-heavy-1': 'points',
  'points-pour-heavy-2': 'points',
  'points-pour-heavy-3': 'points',
  'scores-open': 'foley',
  'scores-step-1': 'step',
  'scores-step-2': 'step',
  'scores-step-3': 'step',
  'scores-step-4': 'step',
  'scores-step-5': 'step',
  'scores-step-6': 'step',
  'scores-step-7': 'step',
  'scores-step-8': 'step',
  'scores-step-9': 'step',
  'scores-step-10': 'step',
  'scores-step-11': 'step',
  'scores-step-12': 'step',
  'scores-rise': 'foley',
  'scores-lift': 'foley',
  'scores-leader': 'home',
  'scores-tie': 'call',
  'scores-settle': 'home',
  'choice-out-1': 'step',
  'choice-out-2': 'step',
  'choice-out-3': 'step',
  'choice-out-4': 'step',
  'choice-out-5': 'step',
  'choice-lit': 'home',
  'choice-won': 'encore',
  'choice-none': 'loss',
  'closest-guess': 'step',
  'closest-truth': 'home',
  'closest-won': 'encore',
  'closest-none': 'loss',
  'order-turn': 'foley',
  'order-place-1': 'step',
  'order-place-2': 'step',
  'order-place-3': 'step',
  'order-place-4': 'step',
  'order-row': 'home-won',
  'order-near': 'home-won',
  'order-lost': 'stumble',
  'order-none': 'home-loss',
  'link-card-3': 'ambient',
  'link-card-4': 'ambient',
  'link-card-5': 'ambient',
  'link-lands': 'home-won',
  'link-bare': 'home-bare',
  'link-none': 'loss',
  'answer-home': 'home-bare',
  'name-claim-1': 'ambient',
  'name-claim-2': 'ambient',
  'name-claim-3': 'ambient',
  'name-claim-4': 'ambient',
  'name-claim-5': 'ambient',
  'name-claim-6': 'ambient',
  'name-missed': 'foley',
  'name-won': 'home-won',
  'name-full': 'home-won',
  'duel-lights': 'ambient',
  'duel-versus': 'ambient',
  'ink-warm': 'ambient',
  'ink-key': 'foley',
  'ink-stop': 'ambient',
  'ink-channel': 'ambient',
  'ink-brownout': 'ambient',
  'ink-win': 'home-won',
  'poker-final': 'home-won',
  'pin-drop': 'step',
  'pin-truth': 'home',
  'pin-catch-1': 'encore',
  'pin-catch-2': 'encore',
  'pin-catch-3': 'encore',
  'phone-open': 'ambient',
  'phone-press': 'ambient',
  'phone-up': 'ambient',
  'phone-award': 'ambient',
  'phone-out': 'ambient',
  'phone-refuse': 'foley',
  'sketch-turn': 'ambient',
  'sketch-yours': 'ambient',
  'sketch-go': 'ambient',
  'sketch-miss': 'foley',
  'sketch-close': 'ambient',
  'sketch-got': 'ambient',
  'sketch-right': 'ambient',
  'sketch-hint': 'ambient',
  'sketch-tick': 'foley',
  'sketch-all': 'ambient',
  'sketch-timeup': 'ambient',
  'sketch-pass': 'ambient',
  'sketch-over': 'ambient',
  'poker-deal': 'foley',
  'poker-tap': 'foley',
  'poker-flip': 'foley',
  'poker-chips': 'foley',
  'poker-sweep': 'foley',
  'poker-push': 'foley',
  'poker-fold': 'foley',
  'poker-poof': 'foley',
  'poker-puft': 'foley',
  'poker-check': 'ambient',
  'poker-allin': 'ambient',
  'poker-drumroll': 'foley',
  'poker-win': 'ambient',
  'poker-bust': 'ambient',
  'poker-level': 'ambient',
  'poker-tick': 'foley',
  'poker-auto': 'ambient',
  'poker-nope': 'foley',
  'poker-detent': 'foley',
  'poker-react': 'ambient',
  'poker-puck': 'ambient',
}

export function semanticOf(cue: Cue): CueSemantic {
  return CUE_SEMANTIC[cue]
}

export type ScheduledCue = {
  cue: Cue
  offsetMs?: number
  gain?: number
  rateScale?: number
  intoMs?: number
}

export type PlannedCue = {
  cue: Cue
  offsetMs: number
  gain?: number
  rateScale?: number
  semantic: CueSemantic
}

export type MomentMilestones = {
  answerAtMs: number
  lightAtMs: number
  doneAtMs: number
  steps?: number[]
}

export type MomentPlan = {
  id: string
  kind: QuestionKind | 'scores' | 'finale'
  originMs: number
  wonBy?: WonBy
  played: number
  lands?: Cue
  tuneless?: true
  counts?: true
  open?: true
  storyOriginMs?: number
  milestones: MomentMilestones
  holds: [fromMs: number, toMs: number][]
  cues: PlannedCue[]
}

export type PlanOpts = {
  reduced?: boolean
  tunables?: Partial<Record<Tunable, number>>
  scoresSwingMs?: number
}

const toPlanned = (c: ScheduledCue): PlannedCue => ({
  cue: c.cue,
  offsetMs: c.offsetMs ?? 0,
  ...(c.gain !== undefined && { gain: c.gain }),
  ...(c.rateScale !== undefined && { rateScale: c.rateScale }),
  semantic: semanticOf(c.cue),
})

const SCORES_STEPS = ['scores-step-1', 'scores-step-2', 'scores-step-3', 'scores-step-4', 'scores-step-5', 'scores-step-6', 'scores-step-7', 'scores-step-8', 'scores-step-9', 'scores-step-10', 'scores-step-11', 'scores-step-12'] as const
export const SCORES_CUES: Cue[] = ['scores-open', ...SCORES_STEPS, 'scores-rise', 'scores-lift', 'scores-leader', 'scores-tie', 'scores-settle']
export const SCORES_SWING_MS = 300

const PENTATONIC = [0, 2, 4, 7, 9, 12]
const semitones = (n: number) => 2 ** (n / 12)

export function joinRate(already: number): number {
  return semitones(PENTATONIC[already % PENTATONIC.length])
}

export const JOIN_GAP_MS = 130
export const PODIUM_RATE: Record<2 | 3, number> = { 3: 1, 2: semitones(2) }

export function arrivals(known: ReadonlySet<string> | null, ids: readonly string[]): string[] {
  return known ? ids.filter((id) => !known.has(id)) : []
}

export const VERDICT_NOTE_MS = 260
export const AWARD_POURS_MS = 400
export const LATE_ANSWER_WINDOW_MS = 200

export const TICKS_FROM = 10

export function tickCue(second: number): Cue | null {
  if (second < 0 || second > TICKS_FROM) return null
  return second === 0 ? 'time-up' : second <= 3 ? 'tick-last' : 'tick'
}

const TICK_FADE_DB = 12

export function tickGain(second: number): number {
  return 10 ** ((-TICK_FADE_DB * Math.max(0, second - 3)) / (TICKS_FROM - 3) / 20)
}

export function nextTick(leftMs: number): number {
  return leftMs < 0 ? -1 : Math.floor(leftMs / 1000)
}

export type FinaleSeen = { key: number; step: 'build' | 3 | 2 | 1 } | null

export function finaleCue(seen: FinaleSeen, key: number, step: 'build' | 3 | 2 | 1): { cue: Cue; rateScale: number } | null {
  if (!seen || seen.key !== key || seen.step === step || step === 'build') return null
  return step === 1 ? { cue: 'fanfare', rateScale: 1 } : { cue: 'podium', rateScale: PODIUM_RATE[step] }
}

export const joinGain = (count: number): number => (count > 2 ? 0.74 : count === 2 ? 0.74 ** 0.4 : 1)

const CHOICE_OUTS = ['choice-out-1', 'choice-out-2', 'choice-out-3', 'choice-out-4', 'choice-out-5'] as const

export function choiceRevealCues(wrongCount: number, winnerCount: number): ScheduledCue[] {
  const t = choiceTimes(wrongCount, winnerCount)
  const cues = t.fallAt.map((offsetMs, i): ScheduledCue => ({ cue: CHOICE_OUTS[Math.min(t.fallAt.length - 1 - i, CHOICE_OUTS.length - 1)]!, offsetMs }))
  cues.push({ cue: 'choice-lit', offsetMs: t.litAt })
  cues.push({ cue: winnerCount ? 'choice-won' : 'choice-none', offsetMs: t.lightAt })
  return cues
}

const PLUCKS = 12

export function closestRevealCues(guessCount: number, hasWinners: boolean): ScheduledCue[] {
  const t = closestTimes(guessCount)
  const plucks = Math.min(guessCount, PLUCKS), gain = Math.min(1, Math.sqrt(2 / Math.max(1, plucks)))
  const impact = Math.round(CLOSEST_REVEAL.dropMs * 0.55)
  const cues = Array.from({ length: plucks }, (_, i): ScheduledCue => ({
    cue: 'closest-guess',
    offsetMs: Math.round((i * (guessCount - 1) * CLOSEST_REVEAL.landStepMs) / Math.max(1, plucks - 1)) + impact,
    rateScale: joinRate(Math.floor((i * PENTATONIC.length) / plucks)),
    gain,
  }))
  cues.push({ cue: 'closest-truth', offsetMs: t.truthAt })
  cues.push(hasWinners ? { cue: 'closest-won', offsetMs: t.lightAt + 280 } : { cue: 'closest-none', offsetMs: t.lightAt + CLOSEST_REVEAL.nobodyAfter })
  return cues
}

export function linkRevealCues(rightCount: number, wrongCount: number): ScheduledCue[] {
  const t = linkTimes(rightCount, wrongCount)
  if (rightCount > 0) return [{ cue: 'link-lands', offsetMs: t.linkAt }]
  return [{ cue: 'link-bare', offsetMs: t.linkAt }, { cue: 'link-none', offsetMs: t.lightAt }]
}

export function landslideCues(wall: LandslideWall): ScheduledCue[] {
  if (wall.result !== undefined) {
    const summit = wall.climbers.some((c) => c.ledge >= LANDSLIDE.summit)
    if (!wall.swept) return summit ? [{ cue: 'landslide-whoop' }] : []
    return [
      { cue: 'landslide-split' },
      { cue: 'landslide-slide', offsetMs: 450 },
      { cue: 'landslide-chorus', offsetMs: 930 },
      ...(summit ? [{ cue: 'landslide-whoop', offsetMs: LANDSLIDE_MS.sweep } as ScheduledCue] : []),
    ]
  }
  if (wall.rocks !== undefined) {
    const fell = wall.climbers.filter((c) => c.side !== wall.rocks && c.from < LANDSLIDE.summit).length
    const rose = wall.climbers.some((c) => c.ledge > c.from)
    const summited = wall.climbers.some((c) => c.ledge >= LANDSLIDE.summit && c.from < LANDSLIDE.summit)
    const cues: ScheduledCue[] = [{ cue: 'rockfall', rateScale: 0.96 + (wall.at % 3) * 0.04 }]
    if (fell >= 4) cues.push({ cue: 'landslide-chorus', offsetMs: 450 })
    else if (fell > 0) cues.push({ cue: wall.at % 2 === 0 ? 'landslide-yelp-1' : 'landslide-yelp-2', offsetMs: 450 })
    cues.push({ cue: 'landslide-stamp', offsetMs: LANDSLIDE_MS.rocks })
    if (wall.left) {
      const splitAt = LANDSLIDE_MS.rocks + (wall.leftBefore ? 250 : 720)
      cues.push({ cue: 'landslide-split', offsetMs: splitAt })
      if (summited) cues.push({ cue: 'landslide-whoop', offsetMs: splitAt + 550 })
    } else if (summited) {
      cues.push({ cue: 'landslide-whoop', offsetMs: LANDSLIDE_MS.rocks + 250 })
    } else if (rose) {
      cues.push({ cue: 'landslide-scramble', offsetMs: LANDSLIDE_MS.rocks + 250 })
    }
    return cues
  }
  if (wall.closesAt === undefined) return []
  const warn = wall.closesAt - wall.at - LANDSLIDE_MS.warn
  return [{ cue: 'rumble', offsetMs: warn }]
}

const ORDER_PLACES = ['order-place-1', 'order-place-2', 'order-place-3', 'order-place-4'] as const

export function orderRevealCues(
  steps: readonly (readonly number[])[],
  survivorsAfter: readonly number[],
  hasPerfect: boolean,
  hasPartial: boolean,
): ScheduledCue[] {
  const t = orderRevealTimes(steps)
  const cues: ScheduledCue[] = []
  steps.forEach((step, idx) => {
    const base = t.turnAt[idx]!
    step.forEach((place, j) => cues.push({ cue: 'order-turn', offsetMs: t.cardAt[place]!, rateScale: 0.94 + idx * 0.05 + j * 0.06, gain: step.length > 1 ? 0.7 : 1 }))
    if (idx === steps.length - 1) {
      step.forEach((place, j) => cues.push({ cue: ORDER_PLACES[place] ?? ORDER_PLACES[0], offsetMs: t.cardAt[place]! + ORDER_MS.mid, gain: step.length > 1 ? 0.7 : 1 }))
      return
    }
    const lost = (survivorsAfter[idx] ?? 0) === 0 && (idx === 0 || survivorsAfter[idx - 1]! > 0)
    cues.push({ cue: lost ? 'order-lost' : ORDER_PLACES[step[0]!] ?? ORDER_PLACES[0], offsetMs: base + ORDER_MS.mid })
  })
  cues.push({ cue: hasPerfect ? 'order-row' : hasPartial ? 'order-near' : 'order-none', offsetMs: t.lightAt })
  return cues
}

const NAME_VOICES = ['name-claim-1', 'name-claim-2', 'name-claim-3', 'name-claim-4', 'name-claim-5', 'name-claim-6'] as const

export function nameClaimCue(by: readonly string[]): Cue {
  const last = by.at(-1)!
  const streak = by.length - 1 - by.findLastIndex((id) => id !== last)
  return NAME_VOICES[([...new Set(by)].indexOf(last) + streak - 1) % NAME_VOICES.length]!
}

export function nameRevealCues(said: number, missed: number): ScheduledCue[] {
  const winAt = nameWinAt(missed)
  const riffle: ScheduledCue[] = missed > NAME_FEW ? [{ cue: 'name-missed' }] : []
  if (!said) return [...riffle, { cue: 'answer-home', offsetMs: winAt }, { cue: 'choice-none', offsetMs: winAt + NAME_MS.nobodyAfter }]
  return [...riffle, { cue: missed ? 'name-won' : 'name-full', offsetMs: winAt }]
}

export const deadAnswerCues = (lateMs: number): ScheduledCue[] => [{ cue: 'answer-home', offsetMs: lateMs }]

const DART_GAINS = [1, 0.8, 0.9, 0.75, 1, 0.85]
const CATCHES = ['pin-catch-1', 'pin-catch-2', 'pin-catch-3'] as const

export function pinRevealCues(distances: readonly number[]): ScheduledCue[] {
  const t = pinRevealTimes(distances)
  const cues: ScheduledCue[] = t.dropsAt.map((offsetMs, i) => ({ cue: 'pin-drop', offsetMs, gain: DART_GAINS[i % DART_GAINS.length] }))
  cues.push({ cue: 'pin-truth', offsetMs: t.truthAt })
  const first = Math.max(0, CATCHES.length - t.chimesAt.length)
  t.chimesAt.forEach((offsetMs, i) => cues.push({ cue: CATCHES[Math.min(first + i, CATCHES.length - 1)]!, offsetMs }))
  if (distances.length === 0) cues.push({ cue: 'answer-home', offsetMs: t.truthAt }, { cue: 'choice-none', offsetMs: t.lightAt })
  return cues
}

const duelSig = (d: DuelState) =>
  d.pool.map((e) => `${e.playerId}:${e.in ? 1 : 0}:${[...e.votes].sort().join(',')}`).sort().join('|')

export function duelCues(prev: DuelState | undefined, next: DuelState | undefined): ScheduledCue[] {
  if (!prev || !next) return []
  if (!prev.seated && next.seated) return [{ cue: 'duel-lights' }, { cue: 'duel-versus', offsetMs: 520 }]
  if (next.seated) return []
  if (duelSig(prev) === duelSig(next)) return []
  const top = Math.max(1, ...next.pool.map((e) => e.votes.length + (e.in ? 1 : 0)))
  return [{ cue: 'score-tick', rateScale: joinRate(top - 1) }]
}

export const POUR_CUES: Cue[] = ['points-pour-1', 'points-pour-2', 'points-pour-3', 'points-pour-light-1', 'points-pour-light-2', 'points-pour-light-3', 'points-pour-heavy-1', 'points-pour-heavy-2', 'points-pour-heavy-3']
const POUR_GAP_MS = 48
const POUR_SPREAD_MS = 250
const POUR_RATES = [1, 0.94, 1.06, 0.88]

export function pourCues(gains: number[], offsetMs = 0): ScheduledCue[] {
  const paid = gains.filter((g) => g > 0), most = Math.max(...paid), even = paid.every((g) => g === most)
  const gap = Math.min(POUR_GAP_MS, POUR_SPREAD_MS / Math.max(1, paid.length - 1)), gain = Math.min(1, Math.sqrt(3 / Math.max(1, paid.length)))
  return paid.map((g, i) => {
    const take = ((i % 3) + 1) as 1 | 2 | 3
    const cue: Cue = even || (g <= most * 0.7 && g >= most * 0.35) ? `points-pour-${take}` : g > most * 0.7 ? `points-pour-heavy-${take}` : `points-pour-light-${take}`
    return { cue, offsetMs: offsetMs + i * gap, rateScale: POUR_RATES[Math.floor(i / 3) % POUR_RATES.length], gain }
  })
}

const SCORES_LIFT_MS = 700
const SCORES_POUR_GAIN = 1.3

export function scoresCues({ lead, rows, call }: Pick<ScoresWall, 'lead' | 'rows' | 'call'>, swingMs: number): ScheduledCue[] {
  const counted = countOrder(rows), slot = countSlotMs(counted.length)
  const count = lead + SCORES_SCHEDULE.rows, counts = counted.length > 0, climb = count + (counts ? counted.length * slot + SCORES_SCHEDULE.count : 0)
  const climbs = counts && rows.some((r, i) => i > 0 && rows[i - 1]!.after < r.after)
  const hit = climb + (climbs ? SCORES_SCHEDULE.climb : 0) + swingMs
  const pours = pourCues(counted.map((r) => r.gain))
  return [
    { cue: 'scores-open', offsetMs: lead },
    ...counted.map((r, i): ScheduledCue => ({ cue: SCORES_STEPS[Math.min(SCORES_STEPS.length, counted.length - i) - 1]!, offsetMs: count + i * slot, ...(r.gain < 0 && { rateScale: 0.5, gain: 1.7 }) })),
    ...counted.filter((r) => r.gain > 0).map((r, i): ScheduledCue => ({ ...pours[i]!, offsetMs: count + counted.indexOf(r) * slot, gain: SCORES_POUR_GAIN })),
    climbs && swingMs > 0 ? { cue: 'scores-rise', offsetMs: climb } : { cue: 'scores-lift', offsetMs: hit - SCORES_LIFT_MS },
    { cue: call.kind === 'leader' ? 'scores-leader' : call.kind === 'tie' && call.fresh ? 'scores-tie' : 'scores-settle', offsetMs: hit },
  ]
}

export const KIT_CUES: Cue[] = [
  ...CHOICE_OUTS, 'choice-lit', 'choice-won', 'choice-none', 'closest-guess', 'closest-truth', 'closest-won', 'closest-none',
  'order-turn', ...ORDER_PLACES, 'order-row', 'order-near', 'order-lost', 'order-none',
  'link-card-3', 'link-card-4', 'link-card-5', 'link-lands', 'link-bare', 'link-none', 'answer-home', ...NAME_VOICES, 'name-missed', 'name-won', 'name-full',
  'duel-lights', 'duel-versus', 'ink-warm', 'ink-key', 'ink-stop', 'ink-channel', 'ink-brownout', 'ink-win', 'poker-final',
  'pin-drop', 'pin-truth', ...CATCHES,
]

function pinDistances(r: Round): number[] {
  if (r.truth === undefined) return []
  return r.nearest !== undefined
    ? Array.from({ length: Math.max(1, r.guessed ?? 1) }, (_, i) => (r.caught ?? [r.nearest!])[i] ?? Infinity)
    : Object.values(r.answers ?? {})
        .map((c) => pinDistanceCodes(c, r.truth!))
        .filter((d): d is number => d !== null)
}

export function revealTimes(r: Round): { lightAt: number; doneAt: number } | null {
  if (r.kind === 'choice' && r.choices && r.truth !== undefined) {
    const t = choiceTimes(r.choices.length - 1, Object.keys(r.paid ?? {}).length)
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
    const { lightAt, doneAt } = pinRevealTimes(pinDistances(r))
    return { lightAt, doneAt }
  }
  return null
}

const scorelessOf = (state: State): boolean => !!state.games?.find((g) => g.id === state.game.id)?.scoreless

function paidGains(state: State): number[] {
  if (scorelessOf(state)) return []
  const byKey = new Map<string, number>()
  for (const [playerId, points] of Object.entries(state.round.paid ?? {})) {
    if (points <= 0) continue
    const key = scoreKey(state, playerId)
    byKey.set(key, (byKey.get(key) ?? 0) + points)
  }
  return [...byKey.values()].filter((g) => g > 0)
}

function spokenPlan(transcript: string, tunables?: Partial<Record<Tunable, number>>): { cues: PlannedCue[]; spokenMs: number } {
  const chunkMs = tunables?.['--type-chunk'] ?? TUNE['--type-chunk']
  const holdMs = tunables?.['--verdict-hold'] ?? TUNE['--verdict-hold']
  const parts = chunks(transcript || 'no answer')
  return {
    cues: parts.map((_, i) => toPlanned({ cue: 'type', offsetMs: (i + 1) * chunkMs })),
    spokenMs: parts.length * chunkMs + holdMs,
  }
}

export function countdownSpanMs(state: State): number {
  const r = state.round
  if (r.kind === 'order') return ORDER_MS.window
  if (r.kind === 'name') return NAME_MS.window
  if (r.kind === 'pin') return PIN_MS.window
  if (r.kind === 'link') return linkTotalMs()
  if (r.kind === 'choice' || r.kind === 'closest') return state.choiceSec * 1000
  const revealSpan = r.reveal ? Math.max(0, r.reveal.until - r.reveal.from) : 0
  return state.autoplay.buzzSec * 1000 + revealSpan
}

export function planMoment(state: State, opts: PlanOpts = {}): MomentPlan | null {
  const r = state.round
  const clued = r.clued ?? (!!r.fragments?.length || !!r.image || !!state.typed)

  if (state.scoresBeat && !state.minigame && state.arrival?.kind !== 'lobby' && r.phase === 'IDLE' && !clued && !state.readingActive) {
    const wall = scoresOf(state)
    if (!wall) return null
    const swingMs = opts.reduced ? 0 : (opts.scoresSwingMs ?? SCORES_SWING_MS)
    const cues = scoresCues(wall, swingMs).map(toPlanned)
    const hit = cues.at(-1)!.offsetMs
    return {
      id: `scores:${wall.id}`,
      kind: 'scores',
      originMs: wall.at,
      played: wall.rows.filter((row) => row.gain !== 0).length,
      lands: 'scores-lift',
      counts: true,
      ...(wall.call.kind === 'tie' && wall.call.fresh && { open: true as const }),
      milestones: { answerAtMs: hit, lightAtMs: hit, doneAtMs: hit },
      holds: [],
      cues,
    }
  }

  if (state.minigame || state.arrival) return null

  if (r.kind === 'choice' && r.choices && r.truth !== undefined) {
    const wrong = r.choices.length - 1
    const right = Object.keys(r.paid ?? {}).length
    const t = choiceTimes(wrong, right)
    const cues = [...choiceRevealCues(wrong, right), ...pourCues(paidGains(state), t.doneAt)].map(toPlanned)
    return {
      id: `choice:${r.questionId}:reveal`,
      kind: 'choice',
      originMs: r.settledAt ?? 0,
      wonBy: WON_BY.choice,
      played: Math.max(Object.keys(r.answers ?? {}).length, right),
      lands: 'choice-lit',
      milestones: { answerAtMs: t.litAt, lightAtMs: t.lightAt, doneAtMs: t.doneAt, steps: t.fallAt },
      holds: [],
      cues,
    }
  }

  if (r.kind === 'closest' && r.truth !== undefined) {
    const guessCount = r.guessed ?? Object.keys(r.answers ?? {}).length
    const hasWinners = Object.keys(r.paid ?? {}).length > 0
    const t = closestTimes(guessCount)
    const cues = [...closestRevealCues(guessCount, hasWinners), ...pourCues(paidGains(state), t.doneAt)].map(toPlanned)
    return {
      id: `closest:${r.questionId}:reveal`,
      kind: 'closest',
      originMs: r.settledAt ?? 0,
      wonBy: WON_BY.closest,
      played: guessCount,
      lands: 'closest-truth',
      milestones: { answerAtMs: t.lightAt, lightAtMs: t.doneAt, doneAtMs: t.doneAt },
      holds: [],
      cues,
    }
  }

  if (r.kind === 'order' && r.truth !== undefined) {
    const steps = r.ordering?.steps ?? orderRevealSteps(r.truth, r.answers ?? {})
    const t = orderRevealTimes(steps)
    const hasPaid = Object.values(r.paid ?? {}).some((points) => points > 0)
    const doneAt = hasPaid ? t.doneAt : t.lightAt + ORDER_MS.nobodyAfter + ORDER_MS.stamp
    const truthStamps = decodeOrder(r.truth)
    const answers = r.answers ?? {}
    const entryValues = Object.values(answers)
    const gotList = truthStamps
      ? entryValues.map((val) => {
          const st = decodeOrder(val)
          return [0, 1, 2, 3].map((p) => playerGotPlace(st, truthStamps, p))
        })
      : []
    const checked: number[] = []
    const survivorsAfter = steps.map((step) => {
      checked.push(...step)
      return gotList.filter((got) => checked.every((p) => got[p])).length
    })
    const hasPerfect = entryValues.some((val) => countRight(val, r.truth) === ORDER_COUNT)
    const cues = [...orderRevealCues(steps, survivorsAfter, hasPerfect, hasPaid), ...pourCues(paidGains(state), doneAt)].map(toPlanned)
    return {
      id: `order:${r.questionId}:reveal`,
      kind: 'order',
      originMs: r.settledAt ?? 0,
      wonBy: WON_BY.order,
      played: entryValues.length,
      lands: hasPerfect ? 'order-row' : hasPaid ? 'order-near' : 'order-none',
      milestones: { answerAtMs: t.lightAt, lightAtMs: t.lightAt, doneAtMs: doneAt, steps: t.turnAt },
      holds: [],
      cues,
    }
  }

  if (r.kind === 'link' && r.truth !== undefined && r.link) {
    const right = Object.keys(r.paid ?? {}).length
    const total = r.guessed ?? Object.keys(r.link.locks).length
    const wrong = Math.max(0, total - right)
    const t = linkTimes(right, wrong)
    const cues = [...linkRevealCues(right, wrong), ...pourCues(paidGains(state), t.doneAt)].map(toPlanned)
    return {
      id: `link:${r.questionId}:reveal`,
      kind: 'link',
      originMs: r.settledAt ?? 0,
      wonBy: WON_BY.link,
      played: total,
      lands: right > 0 ? 'link-lands' : 'link-bare',
      milestones: { answerAtMs: t.linkAt, lightAtMs: t.lightAt, doneAtMs: t.doneAt },
      holds: [],
      cues,
    }
  }

  if (r.kind === 'name' && r.truth !== undefined && r.named) {
    const said = r.named.claims.length
    const missed = r.named.total - said
    const winAt = nameWinAt(missed)
    const doneAt = said ? NAME_MS.landMs : winAt + NAME_MS.nobodyAfter
    const cues = [...nameRevealCues(said, missed), ...pourCues(paidGains(state), doneAt)].map(toPlanned)
    return {
      id: `name:${r.questionId}:reveal`,
      kind: 'name',
      originMs: r.settledAt ?? 0,
      wonBy: WON_BY.name,
      played: said,
      lands: !said ? 'answer-home' : missed ? 'name-won' : 'name-full',
      milestones: { answerAtMs: winAt, lightAtMs: winAt, doneAtMs: doneAt },
      holds: [],
      cues,
    }
  }

  if (r.kind === 'pin' && r.truth !== undefined) {
    const dists = pinDistances(r)
    const t = pinRevealTimes(dists)
    const cues = [...pinRevealCues(dists), ...pourCues(paidGains(state), t.doneAt)].map(toPlanned)
    return {
      id: `pin:${r.questionId}:reveal`,
      kind: 'pin',
      originMs: r.settledAt ?? 0,
      wonBy: WON_BY.pin,
      played: dists.length,
      lands: dists.length ? 'pin-truth' : 'answer-home',
      milestones: { answerAtMs: t.truthAt, lightAtMs: t.lightAt, doneAtMs: t.doneAt, steps: t.dropsAt },
      holds: t.holds,
      cues,
    }
  }

  if (r.kind === 'landslide' && r.climb) {
    const climb = r.climb
    if (r.truth !== undefined) {
      const isSwept = swept(climb)
      const lightAt = isSwept ? LANDSLIDE_MS.sweep : 0
      const hasPaid = Object.keys(r.paid ?? {}).length > 0
      const doneAt = lightAt + (hasPaid ? LANDSLIDE_MS.payAfter : 0)
      const summit = Object.values(climb.ledges).some((ledge) => ledge >= LANDSLIDE.summit)
      const base: ScheduledCue[] = !isSwept
        ? (summit ? [{ cue: 'landslide-whoop' }] : [])
        : [
            { cue: 'landslide-split' },
            { cue: 'landslide-slide', offsetMs: 450 },
            { cue: 'landslide-chorus', offsetMs: 930 },
            ...(summit ? [{ cue: 'landslide-whoop', offsetMs: LANDSLIDE_MS.sweep } as ScheduledCue] : []),
          ]
      return {
        id: `landslide:${r.questionId}:result`,
        kind: 'landslide',
        originMs: r.settledAt ?? climb.at,
        wonBy: WON_BY.landslide,
        played: Object.keys(climb.ledges).length,
        tuneless: true,
        milestones: { answerAtMs: lightAt, lightAtMs: lightAt, doneAtMs: doneAt },
        holds: [],
        cues: [...base, ...pourCues(paidGains(state), doneAt)].map(toPlanned),
      }
    }
    if (climb.truth !== undefined) {
      const sides = r.answers ?? {}
      const climbers = state.players.flatMap((p) => (sides[p.id] === undefined ? [] : [{
        id: p.id, name: p.name, side: sides[p.id]!, ledge: climb.ledges[p.id] ?? 0, from: climb.from[p.id] ?? 0,
      }]))
      const wall: LandslideWall = {
        at: climb.at,
        climbers,
        rocks: climb.truth,
        left: climb.left ?? 0,
        leftBefore: climb.leftBefore ?? 0,
      }
      return {
        id: `landslide:${r.questionId}:rocks:${climb.no}`,
        kind: 'landslide',
        originMs: climb.at,
        wonBy: WON_BY.landslide,
        played: Object.keys(climb.ledges).length,
        tuneless: true,
        milestones: { answerAtMs: LANDSLIDE_MS.rocks, lightAtMs: LANDSLIDE_MS.rocks, doneAtMs: LANDSLIDE_MS.rocks },
        holds: [],
        cues: landslideCues(wall).map(toPlanned),
      }
    }
    if (r.closesAt !== undefined) {
      const warn = r.closesAt - climb.at - LANDSLIDE_MS.warn
      const span = Math.max(0, r.closesAt - climb.at)
      return {
        id: `landslide:${r.questionId}:warn:${climb.no}`,
        kind: 'landslide',
        originMs: climb.at,
        wonBy: WON_BY.landslide,
        played: Object.keys(climb.ledges).length,
        tuneless: true,
        milestones: { answerAtMs: span, lightAtMs: span, doneAtMs: span },
        holds: [],
        cues: [toPlanned({ cue: 'rumble', offsetMs: warn })],
      }
    }
    return null
  }

  if (r.questionId && (!r.kind || r.kind === 'shown' || r.kind === 'reveal')) {
    const kind: QuestionKind = r.kind ?? 'shown'
    const penaltyDwell = opts.tunables?.['--penalty-dwell'] ?? TUNE['--penalty-dwell']
    const deadAnswerAt = opts.tunables?.['--dead-answer-at'] ?? TUNE['--dead-answer-at']
    const hasAnswer = r.answer !== undefined || r.answerShown === true

    if (r.award && !isPenalty(r.award) && r.phase !== 'COLLECTING') {
      const { cues: typeCues, spokenMs } = r.spoken ? spokenPlan(r.spoken.transcript, opts.tunables) : { cues: [], spokenMs: 0 }
      const pours = !scorelessOf(state) && r.award.points > 0 ? pourCues([r.award.points], spokenMs + AWARD_POURS_MS).map(toPlanned) : []
      return {
        id: `buzz:${r.questionId}:award:${r.attemptId}`,
        kind,
        originMs: r.settledAt ?? 0,
        wonBy: WON_BY[kind],
        played: 1,
        lands: 'award',
        milestones: { answerAtMs: spokenMs + VERDICT_NOTE_MS, lightAtMs: spokenMs, doneAtMs: spokenMs + AWARD_POURS_MS },
        holds: [],
        cues: [...typeCues, toPlanned({ cue: 'award', offsetMs: spokenMs }), ...pours],
      }
    }

    if (isPenalty(r.award) && r.penaltyAt !== undefined && r.phase !== 'COLLECTING' && !(r.phase === 'LOCKED' && r.order.length > 0)) {
      const { cues: typeCues, spokenMs } = r.spoken ? spokenPlan(r.spoken.transcript, opts.tunables) : { cues: [], spokenMs: 0 }
      const penaltyEndOffset = spokenMs + penaltyDwell
      const cues: PlannedCue[] = [...typeCues, toPlanned({ cue: 'penalty', offsetMs: spokenMs })]
      if (r.phase === 'IDLE' && hasAnswer) {
        const settled = r.settledAt
        const answerAt = r.answerAt ?? settled
        const late = settled !== undefined && answerAt !== undefined && Math.abs(answerAt - settled) <= LATE_ANSWER_WINDOW_MS
        const deadOrigin = late ? settled! : (answerAt ?? settled ?? r.penaltyAt)
        const baseOffset = Math.max(penaltyEndOffset, deadOrigin - r.penaltyAt)
        const landAtMs = baseOffset + (late && !opts.reduced ? deadAnswerAt : 0)
        cues.push(toPlanned({ cue: 'answer-home', offsetMs: landAtMs }))
        return {
          id: `buzz:${r.questionId}:penalty:${r.attemptId}`,
          kind,
          originMs: r.penaltyAt,
          wonBy: WON_BY[kind],
          played: 1,
          lands: 'answer-home',
          storyOriginMs: baseOffset,
          milestones: { answerAtMs: landAtMs, lightAtMs: penaltyEndOffset, doneAtMs: landAtMs },
          holds: [],
          cues,
        }
      }
      return {
        id: `buzz:${r.questionId}:penalty:${r.attemptId}`,
        kind,
        originMs: r.penaltyAt,
        wonBy: WON_BY[kind],
        played: 1,
        lands: 'penalty',
        milestones: { answerAtMs: spokenMs + VERDICT_NOTE_MS, lightAtMs: spokenMs, doneAtMs: penaltyEndOffset },
        holds: [],
        cues,
      }
    }

    if (r.phase === 'IDLE' && (!r.award || isPenalty(r.award)) && hasAnswer) {
      const settled = r.settledAt
      const answerAt = r.answerAt ?? settled
      const late = settled !== undefined && answerAt !== undefined && Math.abs(answerAt - settled) <= LATE_ANSWER_WINDOW_MS
      const originMs = late ? settled! : (answerAt ?? settled ?? 0)
      const landAtMs = late && !opts.reduced ? deadAnswerAt : 0
      return {
        id: `buzz:${r.questionId}:dead:${r.attemptId}`,
        kind,
        originMs,
        wonBy: WON_BY[kind],
        played: 1,
        lands: 'answer-home',
        milestones: { answerAtMs: landAtMs, lightAtMs: landAtMs, doneAtMs: landAtMs },
        holds: [],
        cues: [toPlanned({ cue: 'answer-home', offsetMs: landAtMs })],
      }
    }
  }

  if (r.phase === 'IDLE' && !r.questionId && !clued && !state.readingActive && setlistSpent(state)) {
    const tiers = finaleTiers(state)
    if (tiers.length === 0) return null
    const cues: PlannedCue[] = []
    let t = FINALE_SCHEDULE.build
    const has = (p: number) => tiers.some((tier) => tier.place === p)
    if (has(3)) {
      cues.push(toPlanned({ cue: 'podium', offsetMs: t, rateScale: PODIUM_RATE[3] }))
      t += FINALE_SCHEDULE.third
    }
    if (has(2)) {
      cues.push(toPlanned({ cue: 'podium', offsetMs: t, rateScale: PODIUM_RATE[2] }))
      t += FINALE_SCHEDULE.second
    }
    cues.push(toPlanned({ cue: 'fanfare', offsetMs: t }))
    return {
      id: `finale:${state.setlist!.blocks.length}`,
      kind: 'finale',
      originMs: state.setlist!.spentAt ?? 0,
      played: tiers.length,
      lands: 'fanfare',
      milestones: { answerAtMs: t, lightAtMs: t, doneAtMs: t },
      holds: [],
      cues,
    }
  }

  return null
}
