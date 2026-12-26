import { choiceTimes } from '../shared/choice.ts'
import { CLOSEST_REVEAL, closestTimes } from '../shared/closest.ts'
import { LANDSLIDE, LANDSLIDE_MS } from '../shared/landslide.ts'
import { ORDER_MS, orderRevealTimes } from '../shared/order.ts'
import { NAME_FEW, NAME_MS, nameWinAt } from '../shared/name.ts'
import { linkTimes } from '../shared/link.ts'
import { pinCatchAt, pinRevealTimes } from '../shared/pin.ts'
import { countSlotMs, SCORES_SCHEDULE, type LandslideWall, type ScoresWall } from '../shared/wall.ts'
import { countOrder } from './scores-beat.ts'
import type { DuelState } from '../shared/protocol.ts'
import type { Cue, PlayOpts } from './sound.ts'

const SCORES_STEPS = ['scores-step-1', 'scores-step-2', 'scores-step-3', 'scores-step-4', 'scores-step-5', 'scores-step-6', 'scores-step-7', 'scores-step-8', 'scores-step-9', 'scores-step-10', 'scores-step-11', 'scores-step-12'] as const
export const SCORES_CUES: Cue[] = ['scores-open', ...SCORES_STEPS, 'scores-rise', 'scores-lift', 'scores-leader', 'scores-tie', 'scores-settle']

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

export type ScheduledCue = { cue: Cue } & PlayOpts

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
  const caught = distances
    .map((km) => pinCatchAt(km, t))
    .filter((ms): ms is number => ms !== null)
    .sort((a, b) => a - b)
  let lastMs = -Infinity
  caught.forEach((ms, i) => {
    lastMs = Math.max(ms, lastMs + 150)
    cues.push({ cue: CATCHES[Math.min(Math.max(0, CATCHES.length - caught.length) + i, CATCHES.length - 1)]!, offsetMs: lastMs })
  })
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
  const climbs = counts && rows.some((r, i) => i > 0 && rows[i - 1].after < r.after)
  const hit = climb + (climbs ? SCORES_SCHEDULE.climb : 0) + swingMs
  const pours = pourCues(counted.map((r) => r.gain))
  return [
    { cue: 'scores-open', offsetMs: lead },
    ...counted.map((r, i): ScheduledCue => ({ cue: SCORES_STEPS[Math.min(SCORES_STEPS.length, counted.length - i) - 1], offsetMs: count + i * slot, ...(r.gain < 0 && { rateScale: 0.5, gain: 1.7 }) })),
    ...counted.filter((r) => r.gain > 0).map((r, i): ScheduledCue => ({ ...pours[i], offsetMs: count + counted.indexOf(r) * slot, gain: SCORES_POUR_GAIN })),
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
