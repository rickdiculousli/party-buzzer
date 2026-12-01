import { energySpectrum } from '../bench/dsp.ts'

export const NOTE_MS = 60
export const BAND_RANGE_DB = 35
export const NOTE_LIMIT_DB = 1
export const BAND_LIMIT_DB = 2

const db = (v: number) => (v > 0 ? 10 * Math.log10(v) : -200)

export const centres = (() => { const c: number[] = []; for (let f = 50; f <= 12800; f *= 2 ** (1 / 3)) c.push(f); return c })()

export function noteGaps(game: Float32Array, mine: Float32Array, rate: number, onsetsMs: number[], loopMs: number): { at: number; gap: number }[] {
  const at = [...new Set(onsetsMs.map((t) => Math.round((((t % loopMs) + loopMs) % loopMs) * 1000) / 1000))].sort((a, b) => a - b)
  return at.map((t, i) => {
    const next = i + 1 < at.length ? at[i + 1] : at[0] + loopMs
    const a = Math.round((t / 1000) * rate), b = a + Math.max(1, Math.round((Math.min(NOTE_MS, next - t) / 1000) * rate))
    let g = 0, m = 0
    for (let k = a; k < b; k++) { const j = k % game.length; g += game[j] * game[j]; m += mine[j] * mine[j] }
    return { at: t, gap: db(m) - db(g) }
  })
}

export function bandGaps(game: Float32Array, mine: Float32Array, rate: number): { hz: number; gap: number }[] {
  const bands = (x: Float32Array) => {
    const { power, hz } = energySpectrum(x, rate)
    return centres.map((c) => { let s = 0; for (let k = Math.ceil(c / 2 ** (1 / 6) / hz); k < (c * 2 ** (1 / 6)) / hz; k++) s += power[k] ?? 0; return db(s) })
  }
  const g = bands(game), m = bands(mine), top = Math.max(...g)
  return centres.flatMap((hz, i) => (g[i] > top - BAND_RANGE_DB ? [{ hz, gap: m[i] - g[i] }] : []))
}

export const worst = <T extends { gap: number }>(xs: T[]): T => xs.reduce((a, x) => (Math.abs(x.gap) > Math.abs(a.gap) ? x : a), xs[0])
