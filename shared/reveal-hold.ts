import type { Revealing } from './wall.ts'

export function holdStep(times: { lightAt: number; doneAt: number }, elapsed: number): { step: Revealing | undefined; until: number } {
  if (elapsed < times.lightAt) return { step: 'dark', until: times.lightAt }
  if (elapsed < times.doneAt) return { step: 'lit', until: times.doneAt }
  return { step: undefined, until: Infinity }
}

export type RevealBehind = {
  q?: string
  at?: number
  ms: number
  paused: boolean
}

export function nextRevealBehind(
  prev: RevealBehind,
  q: string | undefined,
  settledAt: number | undefined,
  nowMs: number,
  paused: boolean,
  preview: boolean,
): RevealBehind {
  if (settledAt === undefined || preview) return { q, at: settledAt, ms: 0, paused }
  if (prev.at === settledAt && prev.q === q) return prev.paused === paused ? prev : { ...prev, paused }
  if (prev.at !== undefined && prev.q === q && prev.paused && !paused) {
    return { q, at: settledAt, ms: prev.ms, paused }
  }
  return { q, at: settledAt, ms: Math.max(0, nowMs - settledAt), paused }
}
