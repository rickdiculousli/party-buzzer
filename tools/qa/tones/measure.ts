import { analyze, envelope } from '../bench/analysis.ts'
import { db20, energySpectrum, mid, type Pcm } from '../bench/dsp.ts'

export type Measures = {
  phon: number; peakDb: number; riseMs: number; fall10Ms: number | null; fall20Ms: number | null; lengthMs: number; centroidHz: number
  strikeUpperDb: number | null; upperDb: number | null; cents: number | null; wobbleDb: number | null; wobbleHz: number | null; pitchWobbleCents: number | null
}

const round1 = (v: number) => Math.round(v * 10) / 10

function upper(power: Float64Array, hz: number, target: number, win: number): number | null {
  let fund = 0, up = 0
  for (let k = 1; k < power.length; k++) {
    const f = k * hz
    if (f < 40) continue
    if (Math.abs(12 * Math.log2(f / target)) <= win) fund += power[k]
    else if (f > target) up += power[k]
  }
  return fund > 0 && up > 0 ? round1(10 * Math.log10(up / fund)) : null
}

function strikeUpper(x: Float32Array, rate: number, target: number, win: number): number | null {
  const e = envelope(x, rate, 0.5, 2)
  const from = Math.max(0, Array.from(e.rms).findIndex((v) => db20(v / e.peak) >= -30)) * Math.round(rate * 0.0005)
  const len = Math.round(rate * 0.06)
  const seg = new Float32Array(len)
  for (let i = 0; i < len; i++) seg[i] = (x[from + i] ?? 0) * (0.5 + 0.5 * Math.cos((Math.PI * i) / len))
  const { power, hz } = energySpectrum(seg, rate)
  return upper(power, hz, target, win)
}

function levelWobble(x: Float32Array, rate: number): { db: number | null; hz: number | null } {
  const e = envelope(x, rate, 5, 20)
  const db = Array.from(e.rms, (v) => db20(v / e.peak))
  const from = db.indexOf(0) + 10
  let to = from
  while (to < db.length && db[to] > -30) to++
  const seg = db.slice(from, to), n = seg.length
  if (n < 30) return { db: null, hz: null }
  const X = seg.map((_, i) => [1, i / n, (i / n) ** 2, (i / n) ** 3])
  const A = X[0].map((_, i) => X[0].map((_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)))
  const b = X[0].map((_, i) => X.reduce((s, r, k) => s + r[i] * seg[k], 0))
  for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) { const f = A[k][i] / A[i][i]; for (let j = i; j < 4; j++) A[k][j] -= f * A[i][j]; b[k] -= f * b[i] }
  const c = [0, 0, 0, 0]
  for (let i = 3; i >= 0; i--) c[i] = (b[i] - A[i].slice(i + 1).reduce((s, v, j) => s + v * c[i + 1 + j], 0)) / A[i][i]
  const res = seg.map((v, i) => v - X[i].reduce((s, w, k) => s + w * c[k], 0))
  let best = 0, bestHz = 0
  for (let hz = 2; hz <= 12; hz += 0.25) {
    let re = 0, im = 0
    for (let i = 0; i < n; i++) { re += res[i] * Math.cos(2 * Math.PI * hz * i * 0.005); im += res[i] * Math.sin(2 * Math.PI * hz * i * 0.005) }
    const amp = (2 * Math.hypot(re, im)) / n
    if (amp > best) { best = amp; bestHz = hz }
  }
  return { db: Math.round(best * 200) / 100, hz: bestHz }
}

function pitchWobble(x: Float32Array, rate: number, target: number): number | null {
  const n = 4096, hop = Math.round(rate * 0.01)
  const e = envelope(x, rate, 10, 20)
  const cents: number[] = []
  for (let c = n / 2; c + n / 2 < x.length; c += hop) {
    if (c < rate * 0.04 || db20(e.rms[Math.min(e.rms.length - 1, Math.round(c / hop))] / e.peak) < -25) continue
    let best = 0, at = 0
    for (let f = target * 0.97; f <= target * 1.03; f += 0.5) {
      let re = 0, im = 0
      for (let j = 0; j < n; j += 2) { const v = x[c - n / 2 + j] * (0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n)); re += v * Math.cos((2 * Math.PI * f * j) / rate); im -= v * Math.sin((2 * Math.PI * f * j) / rate) }
      const m = Math.hypot(re, im)
      if (m > best) { best = m; at = f }
    }
    cents.push(1200 * Math.log2(at / target))
  }
  return cents.length < 5 ? null : round1(Math.max(...cents) - Math.min(...cents))
}

export function measures(pcm: Pcm, hz: number | null, win = 2): Measures {
  const m = analyze(pcm).metrics
  const x = mid(pcm)
  const { power, hz: bin } = energySpectrum(x, pcm.rate)
  const f0 = m.spectrum.fundamentalHz
  const w = levelWobble(x, pcm.rate)
  return {
    phon: m.loudness.phon,
    peakDb: m.loudness.peakDb,
    riseMs: m.anatomy.riseMs,
    fall10Ms: m.shape.decay.first10Ms,
    fall20Ms: m.shape.decay.to20Ms,
    lengthMs: m.anatomy.durationMs,
    centroidHz: m.spectrum.centroidHz,
    strikeUpperDb: hz ? strikeUpper(x, pcm.rate, hz, win) : null,
    upperDb: hz ? upper(power, bin, hz, win) : null,
    cents: hz && f0 ? Math.round(1200 * Math.log2(f0 / hz)) : null,
    wobbleDb: w.db,
    wobbleHz: w.hz,
    pitchWobbleCents: hz ? pitchWobble(x, pcm.rate, hz) : null,
  }
}

const COLUMNS: [keyof Measures, string][] = [
  ['phon', 'phon'], ['peakDb', 'peak dBFS'], ['riseMs', 'rise ms'], ['fall10Ms', 'falls 10 dB ms'], ['fall20Ms', 'falls 20 dB ms'], ['lengthMs', 'length ms'],
  ['centroidHz', 'energy centre Hz'], ['strikeUpperDb', 'strike: partials over fundamental dB'], ['upperDb', 'whole: partials over fundamental dB'],
  ['cents', 'cents off the note'], ['wobbleDb', 'level wobble dB'], ['wobbleHz', 'level wobble Hz'], ['pitchWobbleCents', 'pitch wobble cents'],
]

export function table(rows: { name: string; m: Measures }[]): string {
  const wide = Math.max(...COLUMNS.map(([, l]) => l.length))
  return [`${''.padEnd(wide)}  ${rows.map((r) => r.name.padStart(14)).join('')}`, ...COLUMNS.filter(([k]) => rows.some((r) => r.m[k] !== null)).map(([k, l]) => `${l.padEnd(wide)}  ${rows.map((r) => String(r.m[k] ?? '-').padStart(14)).join('')}`)].join('\n')
}
