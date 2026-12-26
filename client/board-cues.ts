import { choiceTimes } from '../shared/choice.ts'
import { CLOSEST_REVEAL, closestTimes } from '../shared/closest.ts'
import { LANDSLIDE, LANDSLIDE_MS } from '../shared/landslide.ts'
import { ORDER_MS, orderRevealTimes } from '../shared/order.ts'
import { NAME_MS } from '../shared/name.ts'
import { linkTimes } from '../shared/link.ts'
import { pinCatchAt, pinRevealTimes } from '../shared/pin.ts'
import type { LandslideWall } from '../shared/wall.ts'
import type { DuelState } from '../shared/protocol.ts'
import type { Cue, PlayOpts } from './sound.ts'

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

const RUN_GAIN = { flap: 0.33, 'score-tick': 0.62, join: 0.74 }

export const runGain = (cue: keyof typeof RUN_GAIN, count: number): number => (count > 2 ? RUN_GAIN[cue] : count === 2 ? RUN_GAIN[cue] ** 0.4 : 1)

export function choiceRevealCues(wrongCount: number, winnerCount: number): ScheduledCue[] {
  const t = choiceTimes(wrongCount, winnerCount)
  return [
    ...t.fallAt.map((offsetMs): ScheduledCue => ({ cue: 'poker-poof', offsetMs })),
    { cue: 'open', offsetMs: t.litAt },
    { cue: winnerCount > 0 ? 'award' : 'time-up', offsetMs: t.lightAt },
  ]
}

export function closestRevealCues(guessCount: number, hasWinners: boolean): ScheduledCue[] {
  const t = closestTimes(guessCount)
  const drops = Math.min(guessCount, 6)
  const impact = Math.round(CLOSEST_REVEAL.dropMs * 0.55)
  return [
    ...Array.from({ length: drops }, (_, i): ScheduledCue => ({
      cue: 'score-tick',
      offsetMs: i * CLOSEST_REVEAL.landStepMs + impact,
      rateScale: joinRate(i),
      gain: runGain('score-tick', drops),
    })),
    { cue: 'open', offsetMs: t.truthAt },
    { cue: hasWinners ? 'award' : 'time-up', offsetMs: t.lightAt },
  ]
}

export function linkRevealCues(rightCount: number, wrongCount: number): ScheduledCue[] {
  const t = linkTimes(rightCount, wrongCount)
  return [
    { cue: 'open', offsetMs: t.linkAt },
    { cue: rightCount > 0 ? 'award' : 'time-up', offsetMs: t.lightAt },
  ]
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
    step.forEach((_, j) => {
      cues.push({ cue: 'flap', offsetMs: base + j * ORDER_MS.pairGap, rateScale: 0.94 + idx * 0.08 + j * 0.04, gain: runGain('flap', step.length) })
    })
    if (idx < steps.length - 1) {
      const alive = (survivorsAfter[idx] ?? 0) > 0
      cues.push({ cue: alive ? 'score-tick' : 'poker-poof', offsetMs: base + ORDER_MS.mid, rateScale: joinRate(idx) })
    }
  })
  cues.push({
    cue: hasPerfect ? 'award' : hasPartial ? 'climb' : 'time-up',
    offsetMs: t.lightAt,
  })
  return cues
}

export function nameClaimCue(totalClaims: number): { cue: Cue; rateScale: number } {
  return { cue: 'score-tick', rateScale: joinRate(Math.max(0, totalClaims - 1)) }
}

export function nameRevealCues(missedCount: number, hasClaims: boolean, cleared: boolean): ScheduledCue[] {
  const flips = Math.min(6, missedCount)
  const step = flips > 1 ? Math.round(Math.min(NAME_MS.revealCap, missedCount * NAME_MS.revealStep) / flips) : 0
  const endAt = missedCount > 0 ? Math.min(NAME_MS.revealCap, missedCount * NAME_MS.revealStep) + NAME_MS.revealBase : 0
  const endCue: Cue = !hasClaims ? 'time-up' : cleared ? 'climb' : 'open'
  return [
    ...Array.from({ length: flips }, (_, i): ScheduledCue => ({
      cue: 'flap',
      offsetMs: i * step,
      rateScale: 0.94 + i * 0.04,
      gain: runGain('flap', flips),
    })),
    { cue: endCue, offsetMs: endAt },
  ]
}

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
    cues.push({ cue: CATCHES[Math.min(i, CATCHES.length - 1)]!, offsetMs: lastMs })
  })
  if (distances.length === 0) cues.push({ cue: 'time-up', offsetMs: t.lightAt })
  return cues
}

const duelSig = (d: DuelState) =>
  d.pool.map((e) => `${e.playerId}:${e.in ? 1 : 0}:${[...e.votes].sort().join(',')}`).sort().join('|')

export function duelCues(prev: DuelState | undefined, next: DuelState | undefined): ScheduledCue[] {
  if (!prev || !next) return []
  if (!prev.seated && next.seated) return [{ cue: 'climb' }, { cue: 'stamp', offsetMs: 520 }]
  if (next.seated) return []
  if (duelSig(prev) === duelSig(next)) return []
  const top = Math.max(1, ...next.pool.map((e) => e.votes.length + (e.in ? 1 : 0)))
  return [{ cue: 'score-tick', rateScale: joinRate(top - 1) }]
}

const POURS = ['points-pour-1', 'points-pour-2', 'points-pour-3'] as const
const POUR_GAP_MS = 48
const POUR_SPREAD_MS = 250
const POUR_RATES = [1, 0.94, 1.06, 0.88]

export const countNote = (nth: number, offsetMs = 0): ScheduledCue => ({ cue: 'score-tick', offsetMs, rateScale: joinRate(Math.min(nth, 5)), gain: 0.4 })

function pourCue(nth: number, offsetMs = 0): ScheduledCue {
  return { cue: POURS[nth % POURS.length], offsetMs, rateScale: POUR_RATES[Math.floor(nth / POURS.length) % POUR_RATES.length] }
}

export function pourCues(scorers: number, offsetMs = 0): ScheduledCue[] {
  const gap = Math.min(POUR_GAP_MS, POUR_SPREAD_MS / Math.max(1, scorers - 1)), gain = Math.min(1, Math.sqrt(3 / Math.max(1, scorers)))
  return Array.from({ length: scorers }, (_, i) => ({ ...pourCue(i, offsetMs + i * gap), gain }))
}

export function shuffleCues(moves: number, offsetMs = 0): ScheduledCue[] {
  if (moves <= 0) return []
  const count = Math.min(8, Math.max(3, moves + 2))
  let at = offsetMs
  return Array.from({ length: count }, (_, i): ScheduledCue => {
    const hit: ScheduledCue = {
      cue: 'flap',
      offsetMs: at,
      rateScale: 0.92 + (i / Math.max(1, count - 1)) * 0.22,
      gain: runGain('flap', count),
    }
    at += 44 + i * 7
    return hit
  })
}
