import type { Slot, Voice } from '../../client/band/charts.ts'
import { measure } from '../loudness.ts'
import { fft, hann, pow2, type Pcm } from '../qa/bench/dsp.ts'

export const TUNING = { fromMs: 60, lengthMs: 600, reachCents: 60, harmonics: 8, topHz: 5000, peersDb: 20, floorDb: 30, warnCents: 15 }
export const SPREAD_DB = 6

const hzOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

export function tuning(x: Float32Array, rate: number, midi: number): number | null {
  const from = Math.round((TUNING.fromMs / 1000) * rate)
  const n = Math.min(x.length - from, Math.round((TUNING.lengthMs / 1000) * rate))
  if (n < rate / 20) return null
  const size = pow2(n) * 4, { w } = hann(n)
  const re = new Float64Array(size), im = new Float64Array(size)
  for (let i = 0; i < n; i++) re[i] = x[from + i] * w[i]
  fft(re, im)
  const power = (k: number) => re[k] * re[k] + im[k] * im[k]
  const bin = rate / size, reach = 2 ** (TUNING.reachCents / 1200)
  const read: { cents: number; weight: number }[] = []
  for (let h = 1; h <= TUNING.harmonics && h * hzOf(midi) <= TUNING.topHz; h++) {
    const centre = h * hzOf(midi)
    const lo = Math.max(1, Math.ceil(centre / reach / bin)), hi = Math.min(size / 2 - 2, Math.floor((centre * reach) / bin))
    const peaks: { hz: number; power: number }[] = []
    for (let k = lo; k <= hi; k++) {
      const p = power(k)
      if (p <= power(k - 1) || p < power(k + 1)) continue
      const a = Math.log(power(k - 1) + 1e-30), b = Math.log(p + 1e-30), c = Math.log(power(k + 1) + 1e-30)
      peaks.push({ hz: (k + (0.5 * (a - c)) / (a - 2 * b + c)) * bin, power: p })
    }
    const top = Math.max(0, ...peaks.map((p) => p.power))
    const near = peaks.filter((p) => p.power >= top * 10 ** (-TUNING.peersDb / 10))
    const weight = near.reduce((sum, p) => sum + p.power, 0)
    if (weight > 0) read.push({ cents: near.reduce((sum, p) => sum + p.power * 1200 * Math.log2(p.hz / centre), 0) / weight, weight })
  }
  const loudest = Math.max(0, ...read.map((r) => r.weight))
  const heard = read.filter((r) => r.weight >= loudest * 10 ** (-TUNING.floorDb / 10)).sort((a, b) => a.cents - b.cents)
  if (!heard.length || loudest < 1e-9) return null
  let half = heard.reduce((sum, r) => sum + r.weight, 0) / 2
  for (const r of heard) if ((half -= r.weight) <= 0) return r.cents
  return heard.at(-1)!.cents
}

export function slotPcm(pcm: Pcm, slotMs: number, i: number): Pcm {
  const len = Math.round((slotMs / 1000) * pcm.rate)
  const left = pcm.left.slice(i * len, (i + 1) * len)
  return { rate: pcm.rate, left, right: pcm.right === pcm.left ? left : pcm.right.slice(i * len, (i + 1) * len) }
}

export type SlotReading = { slot: Slot; peakDb: number; lufs: number; cents: number | null }

export function readSlots(pcm: Pcm, voice: Voice): SlotReading[] {
  return voice.slots.map((slot, i) => {
    const part = slotPcm(pcm, voice.slotMs, i)
    const { lufs, peak } = measure(part.right === part.left ? part.left : part)
    return { slot, peakDb: peak, lufs, cents: typeof slot === 'number' ? tuning(part.left, pcm.rate, slot) : null }
  })
}

const sharp = (cents: number) => `${Math.abs(Math.round(cents))} cents ${cents > 0 ? 'sharp' : 'flat'}`
const pitched = (rows: SlotReading[]) => rows.filter((r) => typeof r.slot === 'number')
const span = (values: number[]) => [Math.min(...values), Math.max(...values)]

export function slotWarnings(rows: SlotReading[]): string[] {
  const notes = pitched(rows), [quiet, loud] = span(notes.map((r) => r.lufs))
  return [
    ...rows.flatMap((r, i) => (r.cents !== null && Math.abs(r.cents) > TUNING.warnCents ? [`slot ${i} (pitch ${r.slot}) sounds ${sharp(r.cents)}`] : [])),
    ...(notes.length > 1 && loud - quiet > SPREAD_DB ? [`its pitched slots differ by ${(loud - quiet).toFixed(1)} dB in level; pitch ${notes.find((r) => r.lufs === quiet)!.slot} is the quietest`] : []),
  ]
}

export function slotSummary(rows: SlotReading[]): string {
  const notes = pitched(rows), tuned = notes.flatMap((r) => (r.cents === null ? [] : [r.cents]))
  const range = (values: number[]) => span(values).map((v) => v.toFixed(1)).join(' to ')
  const signed = (cents: number) => `${Math.round(cents) > 0 ? '+' : ''}${Math.round(cents) || 0}`
  return [
    `${rows.length} slots, peaks ${range(rows.map((r) => r.peakDb))} dBFS`,
    ...(notes.length ? [`pitched slots ${range(notes.map((r) => r.lufs))} LUFS`] : []),
    ...(tuned.length ? [`tuning ${span(tuned).map(signed).join(' to ')} cents`] : []),
  ].join(', ')
}
