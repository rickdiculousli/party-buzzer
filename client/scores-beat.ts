import { countSlotMs, SCORES_SCHEDULE, type ScoresStep } from '../shared/wall.ts'

const STEPS: ScoresStep[] = ['rows', 'count', 'climb', 'call']
export const reached = (step: ScoresStep, at: ScoresStep) => STEPS.indexOf(step) >= STEPS.indexOf(at)

export const countInto = (since: number, lead: number) => Math.max(0, since - SCORES_SCHEDULE.rows - lead)

export const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`
export const moveMark = (n: number) => `${n > 0 ? '▲' : '▼'}${Math.abs(n)}`

export const BEAT = { arrive: 55, slide: 600, slideSpread: 500, swing: 300, leave: 1300, leaveGap: 70 }

export const countOrder = <T extends { gain: number; after: number }>(rows: T[]): T[] =>
  rows.filter((r) => r.gain !== 0).sort((a, b) => a.after - b.after)

export function countSlot(gainers: number, nth: number, into = 0): { delay: number; ms: number } {
  const ms = countSlotMs(gainers)
  return { delay: nth * ms - into, ms }
}

export function slideMs(rows: number, index: number): number {
  return Math.round(BEAT.slide + (rows - 1 - index) * (rows > 1 ? Math.min(90, BEAT.slideSpread / (rows - 1)) : 0))
}

export function leaveDelay(left: number, per: number, index: number): number {
  return Math.max(0, left - BEAT.leave + (per - 1 - (index % per)) * BEAT.leaveGap)
}

export function rowLight(key: string, top: boolean, first: boolean, winners: string[], climbed: boolean): { lit: boolean; brass: boolean; aim: boolean } {
  if (climbed || winners.length === 0) return { lit: top, brass: top, aim: first && top }
  return { lit: winners.includes(key), brass: false, aim: false }
}
