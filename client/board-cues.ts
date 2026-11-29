import type { Cue } from './sound.ts'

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

export function nextTick(leftMs: number): number {
  return leftMs < 0 ? -1 : Math.floor(leftMs / 1000)
}

export type FinaleSeen = { key: number; step: 'build' | 3 | 2 | 1 } | null

export function finaleCue(seen: FinaleSeen, key: number, step: 'build' | 3 | 2 | 1): { cue: Cue; rateScale: number } | null {
  if (!seen || seen.key !== key || seen.step === step || step === 'build') return null
  return step === 1 ? { cue: 'fanfare', rateScale: 1 } : { cue: 'podium', rateScale: PODIUM_RATE[step] }
}
