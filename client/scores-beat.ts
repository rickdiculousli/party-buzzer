import type { ScoresStep } from '../shared/wall.ts'

const STEPS: ScoresStep[] = ['rows', 'count', 'climb', 'call']
export const reached = (step: ScoresStep, at: ScoresStep) => STEPS.indexOf(step) >= STEPS.indexOf(at)

export const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`
export const moveMark = (n: number) => `${n > 0 ? '▲' : '▼'}${Math.abs(n)}`

export const BEAT = { arrive: 55, count: 1500, countMax: 800, slide: 600, slideSpread: 500, leave: 1300, leaveGap: 70 }

export function countSlot(gainers: number, nth: number): { delay: number; ms: number } {
  const slot = BEAT.count / Math.max(1, gainers)
  return { delay: Math.round(nth * slot), ms: Math.floor(Math.min(BEAT.countMax, slot)) }
}

export function slideMs(rows: number, index: number): number {
  return Math.round(BEAT.slide + (rows - 1 - index) * (rows > 1 ? Math.min(90, BEAT.slideSpread / (rows - 1)) : 0))
}

export function leaveDelay(left: number, per: number, index: number): number {
  return Math.max(0, left - BEAT.leave + (per - 1 - (index % per)) * BEAT.leaveGap)
}
