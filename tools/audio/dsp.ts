import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SLACK_PHON, TIERS } from '../../client/audio/spec.ts'
import { LOOPS, loopFile } from '../../client/groove-loops.ts'
import { BEDS, barOf, flatten, gameTap, sizeOf, type Bed } from '../../client/music.ts'
import {
  GAIN_FLOOR,
  NOISE,
  SENDS,
  SPACE,
  impulse,
  noiseTable,
  schedule,
  shape,
  shaper,
  type Recipe,
  type Send,
  type Step,
} from '../../client/synth.ts'
import { mulberry32 } from '../../shared/random.ts'

export const RATE = 48_000
export const DRAWS = 24
export const SLACK = SLACK_PHON
export const INTEGRATION = 0.1
export const FLOOR = 1e-12
export const BED_LEVELS: Record<Bed, [empty: number, full: number]> = {
  groove: [61, 63.5],
  tension: [52, 63.5],
}
export const BED_CEILING = TIERS.foley

export type Stereo = { left: Float32Array; right: Float32Array }
export type Pcm = Stereo & { rate: number }
export type Status = 'pass' | 'warn' | 'fail' | 'skip'
export type Result = {
  id: string
  status: Status
  value: number | string | null
  target: string
  weight: number
  text: string
}

export const mono = (samples: Float32Array, rate = RATE): Pcm => ({ rate, left: samples, right: samples })

export function mid(p: Stereo): Float32Array {
  if (p.left === p.right) return p.left
  const out = new Float32Array(p.left.length)
  for (let i = 0; i < out.length; i++) out[i] = (p.left[i]! + p.right[i]!) / 2
  return out
}

export function side(p: Stereo): Float32Array {
  const out = new Float32Array(p.left.length)
  if (p.left === p.right) return out
  for (let i = 0; i < out.length; i++) out[i] = (p.left[i]! - p.right[i]!) / 2
  return out
}

export const db10 = (power: number) => 10 * Math.log10(Math.max(power, FLOOR))
export const db20 = (amp: number) => 20 * Math.log10(Math.max(amp, 1e-6))
export const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function pow2(n: number): number {
  let p = 1
  while (p < n) p <<= 1
  return p
}

export function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Float64Array.from(values).sort()
  if (!sorted.length) return NaN
  const at = Math.min(sorted.length - 1, Math.max(0, p * (sorted.length - 1)))
  const lo = Math.floor(at)
  const hi = Math.ceil(at)
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo)
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const midiOf = (hz: number) => 69 + 12 * Math.log2(hz / 440)

export function noteOf(hz: number): { note: string; cents: number; midi: number; pc: number } {
  const exact = midiOf(hz)
  const midi = Math.round(exact)
  const pc = ((midi % 12) + 12) % 12
  return { note: `${NOTE_NAMES[pc]}${Math.floor(midi / 12) - 1}`, cents: Math.round((exact - midi) * 100), midi, pc }
}

type FftPlan = { swaps: Uint32Array; turns: Float64Array[]; cos: Float64Array; sin: Float64Array; re: Float64Array; im: Float64Array }
const fftPlans = new Map<number, FftPlan>()

function fftPlanFor(n: number): FftPlan {
  const known = fftPlans.get(n)
  if (known) return known
  if (n < 1 || (n & (n - 1))) throw new Error(`an fft needs a power of two, not ${n}`)
  const swaps: number[] = []
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) swaps.push(i, j)
  }
  const turns: Float64Array[] = []
  for (let quarter = Math.log2(n) % 2 ? 2 : 4; quarter < n; quarter *= 4) {
    const t = new Float64Array(6 * quarter)
    for (let k = 0; k < quarter; k++) {
      for (let p = 1; p <= 3; p++) {
        const a = (-2 * Math.PI * k * p) / (4 * quarter)
        t[6 * k + 2 * p - 2] = Math.cos(a)
        t[6 * k + 2 * p - 1] = Math.sin(a)
      }
    }
    turns.push(t)
  }
  const cos = new Float64Array(n)
  const sin = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    cos[k] = Math.cos((-Math.PI * k) / n)
    sin[k] = Math.sin((-Math.PI * k) / n)
  }
  const plan = { swaps: Uint32Array.from(swaps), turns, cos, sin, re: new Float64Array(n), im: new Float64Array(n) }
  fftPlans.set(n, plan)
  return plan
}

function transform({ swaps, turns }: FftPlan, re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let s = 0; s < swaps.length; s += 2) {
    const i = swaps[s]!
    const j = swaps[s + 1]!
    const r = re[i]!
    const m = im[i]!
    re[i] = re[j]!
    re[j] = r
    im[i] = im[j]!
    im[j] = m
  }
  if (Math.log2(n) % 2) {
    for (let a = 0; a < n; a += 2) {
      const r = re[a + 1]!
      const m = im[a + 1]!
      re[a + 1] = re[a]! - r
      im[a + 1] = im[a]! - m
      re[a]! += r
      im[a]! += m
    }
  } else {
    for (let a = 0; a + 3 < n; a += 4) {
      const pr = re[a]! + re[a + 1]!
      const pi = im[a]! + im[a + 1]!
      const qr = re[a]! - re[a + 1]!
      const qi = im[a]! - im[a + 1]!
      const sr = re[a + 2]! + re[a + 3]!
      const si = im[a + 2]! + im[a + 3]!
      const dr = re[a + 2]! - re[a + 3]!
      const di = im[a + 2]! - im[a + 3]!
      re[a] = pr + sr
      im[a] = pi + si
      re[a + 1] = qr + di
      im[a + 1] = qi - dr
      re[a + 2] = pr - sr
      im[a + 2] = pi - si
      re[a + 3] = qr - di
      im[a + 3] = qi + dr
    }
  }
  for (const t of turns) {
    const quarter = t.length / 6
    for (let i = 0; i < n; i += 4 * quarter) {
      for (let k = 0, w = 0; k < quarter; k++, w += 6) {
        const a = i + k
        const b = a + quarter
        const c = b + quarter
        const d = c + quarter
        const br = re[b]! * t[w + 2]! - im[b]! * t[w + 3]!
        const bi = re[b]! * t[w + 3]! + im[b]! * t[w + 2]!
        const cr = re[c]! * t[w]! - im[c]! * t[w + 1]!
        const ci = re[c]! * t[w + 1]! + im[c]! * t[w]!
        const er = re[d]! * t[w + 4]! - im[d]! * t[w + 5]!
        const ei = re[d]! * t[w + 5]! + im[d]! * t[w + 4]!
        const pr = re[a]! + br
        const pi = im[a]! + bi
        const qr = re[a]! - br
        const qi = im[a]! - bi
        const sr = cr + er
        const si = ci + ei
        const dr = cr - er
        const di = ci - ei
        re[a] = pr + sr
        im[a] = pi + si
        re[b] = qr + di
        im[b] = qi - dr
        re[c] = pr - sr
        im[c] = pi - si
        re[d] = qr - di
        im[d] = qi + dr
      }
    }
  }
}

export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length
  const plan = fftPlanFor(n)
  if (!inverse) return transform(plan, re, im)
  transform(plan, im, re)
  for (let i = 0; i < n; i++) {
    re[i]! /= n
    im[i]! /= n
  }
}

export function realFft(re: Float64Array, im: Float64Array, upTo = re.length >> 1): void {
  const half = re.length >> 1
  const plan = fftPlanFor(half)
  const { cos, sin, re: zr, im: zi } = plan
  for (let i = 0; i < half; i++) {
    zr[i] = re[2 * i]!
    zi[i] = re[2 * i + 1]!
  }
  transform(plan, zr, zi)
  re[0] = zr[0]! + zi[0]!
  im[0] = 0
  if (upTo === half) {
    re[half] = zr[0]! - zi[0]!
    im[half] = 0
  }
  for (let k = 1, end = Math.min(half, upTo + 1); k < end; k++) {
    const m = half - k
    const er = (zr[k]! + zr[m]!) / 2
    const ei = (zi[k]! - zi[m]!) / 2
    const or = (zi[k]! + zi[m]!) / 2
    const oi = (zr[m]! - zr[k]!) / 2
    re[k] = er + or * cos[k]! - oi * sin[k]!
    im[k] = ei + or * sin[k]! + oi * cos[k]!
  }
}

const hannWindows = new Map<number, { w: Float64Array; sum2: number }>()

export function hann(n: number): { w: Float64Array; sum2: number } {
  let h = hannWindows.get(n)
  if (h) return h
  const w = new Float64Array(n)
  let sum2 = 0
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n)
    sum2 += w[i]! * w[i]!
  }
  h = { w, sum2 }
  hannWindows.set(n, h)
  return h
}

export function framePower(x: Float32Array, centre: number, n: number, re: Float64Array, im: Float64Array, bins = n / 2): void {
  const { w, sum2 } = hann(n)
  const from = centre - (n >> 1)
  const start = Math.min(n, Math.max(0, -from))
  const end = Math.max(start, Math.min(n, x.length - from))
  let sounds = false
  for (let i = start; i < end; i++) {
    const v = x[from + i]!
    if (v !== 0) sounds = true
    re[i] = v * w[i]!
  }
  if (!sounds) {
    re.fill(0)
    return
  }
  re.fill(0, 0, start)
  re.fill(0, end)
  realFft(re, im, bins)
  const scale = 2 / (n * sum2)
  for (let k = 0; k < bins; k++) re[k] = (re[k]! * re[k]! + im[k]! * im[k]!) * scale
  re[0]! /= 2
}

export function energySpectrum(x: Float32Array, rate: number): { power: Float64Array; hz: number } {
  const whole = pow2(x.length)
  if (whole <= 1 << 17) {
    const re = new Float64Array(whole)
    const im = new Float64Array(whole)
    re.set(x)
    realFft(re, im)
    const power = new Float64Array(whole / 2)
    for (let k = 0; k < whole / 2; k++) power[k] = re[k]! * re[k]! + im[k]! * im[k]!
    return { power, hz: rate / whole }
  }
  const n = 1 << 15
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  const power = new Float64Array(n / 2)
  for (let c = 0; c < x.length + n / 2; c += n / 2) {
    framePower(x, c, n, re, im)
    for (let k = 0; k < n / 2; k++) power[k]! += re[k]!
  }
  return { power, hz: rate / n }
}

export type Coef = readonly [b0: number, b1: number, b2: number, a1: number, a2: number]

export function lowpass(rate: number, hz: number, q = Math.SQRT1_2): Coef {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.49)) / rate
  const cos = Math.cos(w)
  const alpha = Math.sin(w) / (2 * q)
  const a0 = 1 + alpha
  return [(1 - cos) / 2 / a0, (1 - cos) / a0, (1 - cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0]
}

export function highpass(rate: number, hz: number, q = Math.SQRT1_2): Coef {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.49)) / rate
  const cos = Math.cos(w)
  const alpha = Math.sin(w) / (2 * q)
  const a0 = 1 + alpha
  return [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0]
}

const BUTTER4 = [0.5411961, 1.306563]
export const highpass4 = (rate: number, hz: number): Coef[] => BUTTER4.map((q) => highpass(rate, hz, q))

export function biquad(x: Float32Array, [b0, b1, b2, a1, a2]: Coef): Float32Array {
  const out = new Float32Array(x.length)
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = v
    y2 = y1
    y1 = y
    out[i] = y
  }
  return out
}

export const chain = (x: Float32Array, coefs: readonly Coef[]): Float32Array => coefs.reduce(biquad, x)

export function kCoefs(rate: number): Coef[] {
  const shelf = () => {
    const k = Math.tan((Math.PI * 1681.974450955533) / rate)
    const vh = 10 ** (3.999843853973347 / 20)
    const vb = vh ** 0.4996667741545416
    const q = 0.7071752369554196
    const a0 = 1 + k / q + k * k
    return [
      (vh + (vb * k) / q + k * k) / a0,
      (2 * (k * k - vh)) / a0,
      (vh - (vb * k) / q + k * k) / a0,
      (2 * (k * k - 1)) / a0,
      (1 - k / q + k * k) / a0,
    ] as const
  }
  const high = () => {
    const k = Math.tan((Math.PI * 38.13547087602444) / rate)
    const q = 0.5003270373238773
    const a0 = 1 + k / q + k * k
    return [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0] as const
  }
  return [shelf(), high()]
}

export const kWeight = (x: Float32Array, rate = RATE): Float32Array => chain(x, kCoefs(rate))

const TP_TAPS = 8
const TP_PHASES = 4
let tpKernels: Float64Array[] | null = null

function sincKernels(): Float64Array[] {
  if (tpKernels) return tpKernels
  tpKernels = []
  for (let p = 1; p < TP_PHASES; p++) {
    const h = new Float64Array(TP_TAPS * 2)
    const frac = p / TP_PHASES
    let sum = 0
    for (let k = 0; k < TP_TAPS * 2; k++) {
      const t = k - TP_TAPS + 1 - frac
      const win = 0.5 + 0.5 * Math.cos((Math.PI * t) / TP_TAPS)
      h[k] = (Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * win
      sum += h[k]!
    }
    for (let k = 0; k < h.length; k++) h[k]! /= sum
    tpKernels.push(h)
  }
  return tpKernels
}

export function truePeak(x: Float32Array): number {
  const ks = sincKernels()
  let peak = 0
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]!)
    if (a > peak) peak = a
  }
  const gate = peak * 0.5
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]!) < gate && Math.abs(x[i + 1] ?? 0) < gate) continue
    for (const h of ks) {
      let v = 0
      for (let k = 0; k < TP_TAPS * 2; k++) {
        const j = i + k - TP_TAPS + 1
        if (j >= 0 && j < x.length) v += x[j]! * h[k]!
      }
      if (v > peak) peak = v
      else if (-v > peak) peak = -v
    }
  }
  return peak
}

export function resample(p: Stereo, rateScale: number): Stereo {
  if (rateScale === 1) return p
  const n = Math.max(0, Math.floor((p.left.length - 1) / rateScale))
  const read = (ch: Float32Array) =>
    Float32Array.from({ length: n }, (_, i) => {
      const at = i * rateScale
      const k = Math.floor(at)
      return ch[k]! + (at - k) * ((ch[k + 1] ?? ch[k]!) - ch[k]!)
    })
  const left = read(p.left)
  return { left, right: p.left === p.right ? left : read(p.right) }
}

export function scalePcm(p: Pcm, gain: number): Pcm {
  if (gain === 1) return p
  const left = p.left.map((v) => v * gain)
  return { rate: p.rate, left, right: p.left === p.right ? left : p.right.map((v) => v * gain) }
}

export type TrackEntry = {
  pcm: Stereo
  atMs: number
  gain?: number
  rateScale?: number
  stopMs?: number
  fadeMs?: number
}

export function mixStems(entries: readonly TrackEntry[], fromMs: number, toMs: number, rate = RATE): Pcm {
  const n = Math.max(1, Math.ceil(((toMs - fromMs) / 1000) * rate))
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  for (const e of entries) {
    const src = e.rateScale && e.rateScale !== 1 ? resample(e.pcm, e.rateScale) : e.pcm
    const gain = e.gain ?? 1
    const o = Math.round(((e.atMs - fromMs) / 1000) * rate)
    const fadeMs = e.fadeMs ?? 300
    for (let i = Math.max(0, -o); i < src.left.length && o + i < n; i++) {
      const ms = e.atMs + (i / rate) * 1000
      const fall = e.stopMs !== undefined && ms > e.stopMs ? Math.exp(-(ms - e.stopMs) / fadeMs) : 1
      left[o + i]! += src.left[i]! * gain * fall
      right[o + i]! += src.right[i]! * gain * fall
    }
  }
  return { rate, left, right }
}

export function encodeWav(p: Pcm, channels: 1 | 2 = 2): Buffer {
  const frames = p.left.length
  const block = channels * 2
  const out = Buffer.alloc(44 + frames * block)
  out.write('RIFF', 0, 'ascii')
  out.writeUInt32LE(36 + frames * block, 4)
  out.write('WAVEfmt ', 8, 'ascii')
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(channels, 22)
  out.writeUInt32LE(p.rate, 24)
  out.writeUInt32LE(p.rate * block, 28)
  out.writeUInt16LE(block, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36, 'ascii')
  out.writeUInt32LE(frames * block, 40)
  const put = (v: number, at: number) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), at)
  for (let i = 0; i < frames; i++) {
    put(p.left[i]!, 44 + i * block)
    if (channels === 2) put(p.right[i]!, 46 + i * block)
  }
  return out
}

export function decodeWav(buf: Buffer): Pcm {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a RIFF WAVE file')
  }
  let format = 0
  let channels = 0
  let rate = 0
  let bits = 0
  let data: Buffer | null = null
  for (let at = 12; at + 8 <= buf.length; ) {
    const id = buf.toString('ascii', at, at + 4)
    const size = buf.readUInt32LE(at + 4)
    if (id === 'fmt ') {
      format = buf.readUInt16LE(at + 8)
      channels = buf.readUInt16LE(at + 10)
      rate = buf.readUInt32LE(at + 12)
      bits = buf.readUInt16LE(at + 22)
      if (format === 0xfffe) format = buf.readUInt16LE(at + 32)
    } else if (id === 'data') {
      data = buf.subarray(at + 8, Math.min(buf.length, at + 8 + size))
    }
    at += 8 + size + (size & 1)
  }
  if (!data || !channels || !rate) throw new Error('WAVE file has no fmt or data chunk')
  const bytes = bits / 8
  const read: (at: number) => number =
    format === 3 && bits === 32 ? (at) => data!.readFloatLE(at)
    : format === 3 && bits === 64 ? (at) => data!.readDoubleLE(at)
    : format === 1 && bits === 8 ? (at) => (data!.readUInt8(at) - 128) / 128
    : format === 1 && bits === 16 ? (at) => data!.readInt16LE(at) / 32768
    : format === 1 && bits === 24 ? (at) => data!.readIntLE(at, 3) / 8388608
    : format === 1 && bits === 32 ? (at) => data!.readInt32LE(at) / 2147483648
    : (() => { throw new Error(`WAVE format ${format} at ${bits} bits is not read here`) })()
  const frames = Math.floor(data.length / (bytes * channels))
  const left = new Float32Array(frames)
  const right = channels > 1 ? new Float32Array(frames) : left
  for (let i = 0; i < frames; i++) {
    left[i] = read(i * bytes * channels)
    if (channels > 1) right[i] = read(i * bytes * channels + bytes)
  }
  return { rate, left, right }
}

export function decodeWith(ffmpeg: string, path: string, rate = RATE): Pcm {
  const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', String(rate), 'pipe:1'], { maxBuffer: 1 << 30 })
  const frames = Math.floor(raw.length / 8)
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  let same = true
  for (let i = 0; i < frames; i++) {
    left[i] = raw.readFloatLE(i * 8)
    right[i] = raw.readFloatLE(i * 8 + 4)
    if (left[i] !== right[i]) same = false
  }
  return { rate, left, right: same ? left : right }
}

export function load(path: string): Pcm {
  if (/\.wav$/i.test(path)) {
    try {
      return decodeWav(readFileSync(path))
    } catch {}
  }
  return decodeWith('ffmpeg', path)
}

export function loadKept(path: string, dir: string): Pcm {
  if (/\.wav$/i.test(path)) return load(path)
  const kept = join(dir, `${createHash('sha256').update(readFileSync(path)).digest('hex')}.f32`)
  try {
    const b = readFileSync(kept)
    const [channels] = new Float32Array(b.buffer, b.byteOffset, 1)
    const all = new Float32Array(b.buffer.slice(b.byteOffset + 4, b.byteOffset + b.length))
    if (channels === 1) return { rate: RATE, left: all, right: all }
    const half = all.length / 2
    return { rate: RATE, left: all.subarray(0, half), right: all.subarray(half) }
  } catch {}
  const pcm = load(path)
  const one = pcm.left === pcm.right
  const out = new Float32Array(1 + pcm.left.length * (one ? 1 : 2))
  out[0] = one ? 1 : 2
  out.set(pcm.left, 1)
  if (!one) out.set(pcm.right, 1 + pcm.left.length)
  mkdirSync(dir, { recursive: true })
  const part = `${kept}.${process.pid}`
  writeFileSync(part, Buffer.from(out.buffer))
  renameSync(part, kept)
  return pcm
}

const PUBLIC = fileURLToPath(new URL('../../client/public', import.meta.url))
const DECODED = fileURLToPath(new URL('../../cache/decoded', import.meta.url))
const decodedCache = new Map<string, Pcm>()

export function fileAudio(url: string): Pcm {
  const known = decodedCache.get(url)
  if (known) return known
  const pcm = loadKept(join(PUBLIC, url), DECODED)
  decodedCache.set(url, pcm)
  return pcm
}

export const ISO226 = {
  hz: [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500],
  alpha: [0.532, 0.506, 0.48, 0.455, 0.432, 0.409, 0.387, 0.367, 0.349, 0.33, 0.315, 0.301, 0.288, 0.276, 0.267, 0.259, 0.253, 0.25, 0.246, 0.244, 0.243, 0.243, 0.243, 0.242, 0.242, 0.245, 0.254, 0.271, 0.301],
  lu: [-31.6, -27.2, -23, -19.1, -15.9, -13, -10.3, -8.1, -6.2, -4.5, -3.1, -2, -1.1, -0.4, 0, 0.3, 0.5, 0, -2.7, -4.1, -1, 1.7, 2.5, 1.2, -2.1, -7.1, -11.2, -10.7, -3.1],
  tf: [78.5, 68.7, 59.5, 51.1, 44, 37.5, 31.5, 26.5, 22.1, 17.9, 14.4, 11.4, 8.6, 6.2, 4.4, 3, 2.2, 2.4, 3.5, 1.7, -1.3, -4.2, -6, -5.4, -1.5, 6, 12.6, 13.9, 12.3],
} as const

function interpolateLog(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]!) return ys[0]!
  if (x >= xs[xs.length - 1]!) return ys[ys.length - 1]!
  let i = 1
  while (xs[i]! < x) i++
  const t = Math.log(x / xs[i - 1]!) / Math.log(xs[i]! / xs[i - 1]!)
  return ys[i - 1]! + t * (ys[i]! - ys[i - 1]!)
}

export function iso226(hz: number, phon: number): number {
  const at = (row: readonly number[]) => interpolateLog(ISO226.hz, row, hz)
  const a = at(ISO226.alpha)
  const lu = at(ISO226.lu)
  const tf = at(ISO226.tf)
  const af = 4.47e-3 * (10 ** (0.025 * phon) - 1.15) + (0.4 * 10 ** ((tf + lu) / 10 - 9)) ** a
  return (10 / a) * Math.log10(af) - lu + 94
}

export const MODEL = {
  fullScaleSpl: 84,
  windowMs: 21,
  lowWindowMs: 42,
  crossHz: 500,
  decimate: 8,
  hopMs: 4,
  barkStep: 0.5,
  topHz: 16000,
  lowerSlope: 27,
  upperSlope: 24,
  upperPerDb: 0.2,
  exponent: 0.215,
  minUpperSlope: 4,
  tauAttackMs: 55,
  tauReleaseMs: 126,
  silentDb: -110,
}

const EDGE = { hz: [12500, 16000, 20000], tf: [12.3, 40, 90] }
const transferDb = (hz: number) => interpolateLog(ISO226.hz, ISO226.lu, hz)
const thresholdDb = (hz: number) =>
  (hz > 12500 ? interpolateLog(EDGE.hz, EDGE.tf, hz) : interpolateLog(ISO226.hz, ISO226.tf, hz)) + transferDb(hz)
const exponentOf = (hz: number) => interpolateLog(ISO226.hz, ISO226.alpha, hz)
export const bark = (hz: number) => 13 * Math.atan(0.00076 * hz) + 3.5 * Math.atan((hz / 7500) ** 2)
const ISO_UNIT = 0.4e-9
const ISO_1K = 4.47e-3
const THRESHOLD_1K = 10 ** (thresholdDb(1000) / 10)
const BUTTER8 = [0.5098, 0.6013, 0.9, 2.5629]

type ZwView = {
  n: number
  factor: number
  w: Float64Array
  unit: number
  from: number
  to: number
  bandOf: Int16Array
  gain: Float64Array
}

type ZwPlan = {
  rate: number
  hop: number
  high: ZwView
  low: ZwView
  bands: number
  threshold: Float64Array
  exponent: Float64Array
  calibration: number
  curve: { db: Float64Array; sone: Float64Array }
}

const zwPlans = new Map<string, ZwPlan>()

function zwViewOf(rate: number, ms: number, factor: number, loHz: number, hiHz: number, bands: number): ZwView {
  const r = rate / factor
  let n = 1
  while (n < (ms / 1000) * r) n <<= 1
  const w = new Float64Array(n)
  let sum2 = 0
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n)
    sum2 += w[i]! * w[i]!
  }
  const from = Math.max(1, Math.ceil((loHz * n) / r))
  const to = Math.min(n / 2, Math.ceil((hiHz * n) / r))
  const bandOf = new Int16Array(n / 2).fill(-1)
  const gain = new Float64Array(n / 2)
  for (let k = from; k < to; k++) {
    const hz = (k * r) / n
    bandOf[k] = Math.min(bands - 1, Math.floor(bark(hz) / MODEL.barkStep))
    gain[k] = 10 ** (transferDb(hz) / 10)
  }
  return { n, factor, w, unit: (2 / (n * sum2)) * 2 * 10 ** (MODEL.fullScaleSpl / 10), from, to, bandOf, gain }
}

function addZwFrame(
  v: ZwView,
  left: Float32Array,
  right: Float32Array,
  centre: number,
  work: { re: Float64Array; im: Float64Array },
  out: Float64Array,
): void {
  const { n, w } = v
  const { re, im } = work
  const isStereo = left !== right
  const from = centre - (n >> 1)
  for (let i = 0; i < n; i++) {
    const j = from + i
    const inside = j >= 0 && j < left.length
    re[i] = inside ? left[j]! * w[i]! : 0
    im[i] = inside && isStereo ? right[j]! * w[i]! : 0
  }
  if (isStereo) fft(re, im)
  else realFft(re, im)
  const unit = isStereo ? v.unit / 4 : v.unit
  for (let k = v.from; k < v.to; k++) {
    const m = n - k
    const power = isStereo
      ? re[k]! * re[k]! + im[k]! * im[k]! + re[m]! * re[m]! + im[m]! * im[m]!
      : re[k]! * re[k]! + im[k]! * im[k]!
    out[v.bandOf[k]!]! += power * unit * v.gain[k]!
  }
}

function biquadInPlace(x: Float32Array, rate: number, hz: number, q: number, backward: boolean): void {
  const w = (2 * Math.PI * hz) / rate
  const alpha = Math.sin(w) / (2 * q)
  const c = Math.cos(w)
  const a0 = 1 + alpha
  const b0 = (1 - c) / 2 / a0
  const b1 = (1 - c) / a0
  const a1 = (-2 * c) / a0
  const a2 = (1 - alpha) / a0
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  const n = x.length
  for (let s = 0; s < n; s++) {
    const i = backward ? n - 1 - s : s
    const v = x[i]!
    const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = v
    y2 = y1
    y1 = y
    x[i] = y
  }
}

function decimated(x: Float32Array, rate: number, factor: number): Float32Array {
  const y = Float32Array.from(x)
  const hz = (0.4 * rate) / (2 * factor)
  for (const backward of [false, true]) {
    for (const q of BUTTER8) biquadInPlace(y, rate, hz, q, backward)
  }
  const out = new Float32Array(Math.ceil(x.length / factor))
  for (let i = 0; i < out.length; i++) out[i] = y[i * factor]!
  return out
}

const sharpWeight = (z: number) => (z < 15.8 ? 1 : 0.15 * Math.exp(0.42 * (z - 15.8)) + 0.85)

function specificLoudness(p: ZwPlan, internal: Float64Array, sharp?: Float64Array): number {
  const nb = p.bands
  const step = MODEL.barkStep
  const band = new Float64Array(nb)
  for (let j = 0; j < nb; j++) {
    const a = p.exponent[j]!
    const inner = ((ISO_UNIT * internal[j]!) ** a - (ISO_UNIT * p.threshold[j]!) ** a) / ISO_1K + 1.15
    band[j] = inner > 0 ? inner ** 4 : 0
  }
  const excitation = new Float64Array(nb)
  const down = 10 ** ((-MODEL.lowerSlope * step) / 10)
  let below = 0
  for (let j = nb - 1; j >= 0; j--) {
    below = below * down + band[j]!
    excitation[j] = below
  }
  for (let i = 0; i < nb; i++) {
    const e = band[i]!
    if (e <= 0) continue
    const slope = Math.max(MODEL.minUpperSlope, MODEL.upperSlope - MODEL.upperPerDb * 10 * Math.log10(e))
    const r = 10 ** ((-slope * step) / 10)
    let v = e
    for (let j = i + 1; j < nb; j++) {
      v *= r
      if (v < THRESHOLD_1K * 1e-3) break
      excitation[j]! += v
    }
  }
  let total = 0
  let high = 0
  const t = THRESHOLD_1K
  const a = MODEL.exponent
  const base = t ** a
  for (let j = 0; j < nb; j++) {
    const e = excitation[j]!
    if (e <= 0) continue
    const n = base * ((0.5 + (0.5 * e) / t) ** a - 1)
    if (n <= 0) continue
    const z = (j + 0.5) * step
    total += n * step
    high += n * step * sharpWeight(z) * z
  }
  if (sharp) sharp[0] = total > 0 ? (0.11 * high) / total : 0
  return total
}

function zwPlanFor(rate: number): ZwPlan {
  const key = `${rate}|${JSON.stringify(MODEL)}`
  const cached = zwPlans.get(key)
  if (cached) return cached
  const bands = Math.ceil(bark(Math.min(MODEL.topHz, rate / 2)) / MODEL.barkStep)
  const threshold = new Float64Array(bands)
  const exponent = new Float64Array(bands)
  for (let j = 0; j < bands; j++) {
    let lo = 0
    let hi = 24000
    for (let it = 0; it < 50; it++) {
      const m = (lo + hi) / 2
      if (bark(m) < (j + 0.5) * MODEL.barkStep) lo = m
      else hi = m
    }
    const hz = Math.max(20, lo)
    threshold[j] = 10 ** (thresholdDb(hz) / 10)
    exponent[j] = exponentOf(hz)
  }
  const factor = MODEL.decimate
  const plan: ZwPlan = {
    rate,
    hop: factor * Math.max(1, Math.round(((MODEL.hopMs / 1000) * rate) / factor)),
    high: zwViewOf(rate, MODEL.windowMs, 1, MODEL.crossHz, MODEL.topHz, bands),
    low: zwViewOf(rate, MODEL.lowWindowMs, factor, 20, MODEL.crossHz, bands),
    bands,
    threshold,
    exponent,
    calibration: 1,
    curve: { db: new Float64Array(0), sone: new Float64Array(0) },
  }
  zwPlans.set(key, plan)
  const tone = new Float32Array(Math.round(rate / 2)).map((_, i) => Math.sin((2 * Math.PI * 1000 * i) / rate))
  const band = new Float64Array(bands)
  const work = { re: new Float64Array(plan.high.n), im: new Float64Array(plan.high.n) }
  addZwFrame(plan.high, tone, tone, tone.length >> 1, work, band)
  const whole = band.reduce((a, b) => a + b, 0) / 10 ** (MODEL.fullScaleSpl / 10)
  for (let j = 0; j < bands; j++) band[j]! /= whole * 10 ** (MODEL.fullScaleSpl / 10)
  const at = (db: number) => specificLoudness(plan, band.map((v) => v * 10 ** (db / 10)))
  plan.calibration = 1 / at(40)
  const db = new Float64Array(1601)
  const sone = new Float64Array(1601)
  for (let i = 0; i < db.length; i++) {
    db[i] = -20 + i * 0.1
    sone[i] = at(db[i]!) * plan.calibration
  }
  plan.curve = { db, sone }
  return plan
}

export function phonOfSone(sone: number, rate = RATE): number {
  const { db, sone: s } = zwPlanFor(rate).curve
  if (sone <= s[0]!) return db[0]!
  let lo = 0
  let hi = s.length - 1
  if (sone >= s[hi]!) return db[hi]!
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (s[m]! < sone) lo = m
    else hi = m
  }
  return db[lo]! + ((sone - s[lo]!) / (s[hi]! - s[lo]!)) * (db[hi]! - db[lo]!)
}

export type Loudness = { phon: number; sone: number; atMs: number; heldPhon: number }

export function shortTerm(
  left: Float32Array,
  right: Float32Array,
  rate = RATE,
): { hopMs: number; leadMs: number; sone: Float64Array; acum: Float64Array } {
  const p = zwPlanFor(rate)
  const { hop, high, low } = p
  const isStereo = left !== right
  const reach = (low.n * low.factor) >> 1
  const frames = Math.ceil((left.length + 2 * reach) / hop)
  const cum = new Float64Array(left.length + 1)
  for (let i = 0; i < left.length; i++) {
    cum[i + 1] = cum[i]! + (isStereo ? (left[i]! * left[i]! + right[i]! * right[i]!) / 2 : left[i]! * left[i]!)
  }
  const quiet = 10 ** (MODEL.silentDb / 10) * 2 * reach
  const lowLeft = decimated(left, rate, low.factor)
  const lowRight = isStereo ? decimated(right, rate, low.factor) : lowLeft
  const big = { re: new Float64Array(high.n), im: new Float64Array(high.n) }
  const small = { re: new Float64Array(low.n), im: new Float64Array(low.n) }
  const band = new Float64Array(p.bands)
  const hopMs = (hop / rate) * 1000
  const attack = 1 - Math.exp(-hopMs / MODEL.tauAttackMs)
  const release = 1 - Math.exp(-hopMs / MODEL.tauReleaseMs)
  const out = new Float64Array(frames)
  const acum = new Float64Array(frames)
  const sharp = new Float64Array(1)
  let held = 0
  for (let f = 0; f < frames; f++) {
    const centre = f * hop - reach
    const lo = Math.min(left.length, Math.max(0, centre - reach))
    const hi = Math.min(left.length, Math.max(0, centre + reach))
    let now = 0
    sharp[0] = 0
    if (cum[hi]! - cum[lo]! > quiet) {
      band.fill(0)
      addZwFrame(high, left, right, centre, big, band)
      addZwFrame(low, lowLeft, lowRight, centre / low.factor, small, band)
      now = specificLoudness(p, band, sharp) * p.calibration
    }
    held += (now - held) * (now > held ? attack : release)
    out[f] = held
    acum[f] = sharp[0]!
  }
  return { hopMs, leadMs: (reach / rate) * 1000, sone: out, acum }
}

export function loudness(left: Float32Array, right: Float32Array, rate = RATE): Loudness {
  const p = zwPlanFor(rate)
  const { hopMs, sone } = shortTerm(left, right, rate)
  let best = 0
  let at = 0
  for (let f = 0; f < sone.length; f++) {
    if (sone[f]! > best) {
      best = sone[f]!
      at = f
    }
  }
  const reach = (p.low.n * p.low.factor) >> 1
  const middle = Float64Array.from(sone).sort()[sone.length >> 1] ?? 0
  return {
    phon: Math.round(phonOfSone(best, rate) * 100) / 100,
    sone: Math.round(best * 1000) / 1000,
    atMs: Math.round(at * hopMs - (reach / rate) * 1000),
    heldPhon: Math.round(phonOfSone(middle, rate) * 100) / 100,
  }
}

export const phonOf = (samples: Stereo | Pcm): number =>
  loudness(samples.left, samples.right, 'rate' in samples ? samples.rate : RATE).phon

const sidesOf = (x: Float32Array | Stereo) =>
  x instanceof Float32Array ? [x] : x.left === x.right ? [x.left] : [x.left, x.right]

export function measure(samples: Float32Array | Stereo | Pcm): { lufs: number; peak: number } {
  const rate = 'rate' in samples ? samples.rate : RATE
  const channels = sidesOf(samples)
  const weighted = channels.map((ch) => kWeight(ch, rate))
  const leak = 1 - Math.exp(-1 / (INTEGRATION * rate))
  let held = 0
  let most = 1e-12
  let peak = 1e-12
  for (let i = 0; i < weighted[0]!.length; i++) {
    let power = 0
    for (const k of weighted) power += k[i]! * k[i]!
    held += (power / weighted.length - held) * leak
    if (held > most) most = held
  }
  for (const ch of channels) peak = Math.max(peak, truePeak(ch))
  return { lufs: -0.691 + 10 * Math.log10(most), peak: 20 * Math.log10(peak) }
}

export function sustained(samples: Float32Array | Stereo | Pcm, seconds = 0.4): number {
  const rate = 'rate' in samples ? samples.rate : RATE
  const weighted = sidesOf(samples).map((ch) => kWeight(ch, rate))
  const win = Math.round(seconds * rate)
  const out: number[] = []
  for (let i = 0; i + win <= weighted[0]!.length; i += Math.max(1, Math.floor(win / 4))) {
    let sum = 0
    for (const k of weighted) for (let j = i; j < i + win; j++) sum += k[j]! * k[j]!
    out.push(-0.691 + 10 * Math.log10(sum / win / weighted.length + 1e-12))
  }
  return out.sort((a, b) => a - b)[Math.floor(out.length / 2)] ?? -120
}

export const BANDS = [
  { name: 'sub', lo: 20, hi: 60 },
  { name: 'bass', lo: 60, hi: 250 },
  { name: 'lowMid', lo: 250, hi: 500 },
  { name: 'mid', lo: 500, hi: 2000 },
  { name: 'presence', lo: 2000, hi: 6000 },
  { name: 'air', lo: 6000, hi: 20000 },
] as const
export type BandName = (typeof BANDS)[number]['name']
export type Layout = readonly { lo: number; hi: number }[]

export function logBands(perOctave: number, lo = 20, hi = 20000): Layout {
  const out: { lo: number; hi: number }[] = []
  for (let i = 0; lo * 2 ** (i / perOctave) < hi * 0.999; i++) {
    out.push({ lo: lo * 2 ** (i / perOctave), hi: Math.min(hi, lo * 2 ** ((i + 1) / perOctave)) })
  }
  return out
}

export const FINE = logBands(12)
export const THIRDS = logBands(3)
const STFT_RES = [
  { below: 110, seconds: 0.085 },
  { below: 250, seconds: 0.042 },
  { below: 2000, seconds: 0.021 },
  { below: Infinity, seconds: 0.0106 },
]

export type Stft = { hop: number; frames: number; bands: Layout; power: Float32Array }

export function stft(x: Float32Array, rate: number, bands: Layout, hop = 0.005): Stft {
  const frames = Math.floor(x.length / (hop * rate)) + 1
  const power = new Float32Array(frames * bands.length)
  let from = 0
  for (const res of STFT_RES) {
    const n = pow2(Math.round(res.seconds * rate * 0.99))
    const df = rate / n
    const mine = bands
      .map((b, i) => ({ ...b, i }))
      .filter((b) => Math.sqrt(b.lo * b.hi) >= from && Math.sqrt(b.lo * b.hi) < res.below)
    from = res.below
    if (!mine.length) continue
    const taps = mine.map((b) => {
      const bins: number[] = []
      const weights: number[] = []
      for (let k = Math.max(0, Math.floor(b.lo / df - 0.5)); k <= Math.min(n / 2 - 1, Math.ceil(b.hi / df + 0.5)); k++) {
        const overlap = Math.min(b.hi, (k + 0.5) * df) - Math.max(b.lo, (k - 0.5) * df)
        if (overlap > 0) {
          bins.push(k)
          weights.push(overlap / df)
        }
      }
      return { i: b.i, bins, weights }
    })
    const re = new Float64Array(n)
    const im = new Float64Array(n)
    const bins = Math.max(...taps.map((t) => t.bins.at(-1)! + 1))
    for (let f = 0; f < frames; f++) {
      framePower(x, Math.round(f * hop * rate), n, re, im, bins)
      for (const t of taps) {
        let sum = 0
        for (let j = 0; j < t.bins.length; j++) sum += re[t.bins[j]!]! * t.weights[j]!
        power[f * bands.length + t.i] = sum
      }
    }
  }
  return { hop, frames, bands, power }
}

export function sliceStft(st: Stft, from: number, count: number): Stft {
  const power = new Float32Array(st.frames * count)
  for (let f = 0; f < st.frames; f++) {
    power.set(st.power.subarray(f * st.bands.length + from, f * st.bands.length + from + count), f * count)
  }
  return { hop: st.hop, frames: st.frames, bands: st.bands.slice(from, from + count), power }
}

export type Onset = { ms: number; strength: number; db: number }

export function onsets(thirds: Stft, minDb = 6, gapMs = 40): Onset[] {
  const nb = thirds.bands.length
  const lag = Math.max(1, Math.round(0.015 / thirds.hop))
  let top = 0
  for (const v of thirds.power) if (v > top) top = v
  if (top <= 0) return []
  const floor = top * 1e-6
  const level = new Float64Array(thirds.frames)
  const strength = new Float64Array(thirds.frames)
  let loudest = 0
  for (let f = 0; f < thirds.frames; f++) {
    let total = 0
    let rise = 0
    for (let b = 0; b < nb; b++) total += thirds.power[f * nb + b]!
    level[f] = total
    if (total > loudest) loudest = total
    for (let b = 0; b < nb; b++) {
      const now = thirds.power[f * nb + b]!
      const was = f >= lag ? thirds.power[(f - lag) * nb + b]! : 0
      if (now > was && now > floor) {
        rise += (now / (total || 1)) * (db10(Math.max(now, floor)) - db10(Math.max(was, floor)))
      }
    }
    strength[f] = rise
  }
  const near = Math.max(1, Math.round(gapMs / 1000 / thirds.hop))
  const out: Onset[] = []
  for (let f = 0; f < thirds.frames; f++) {
    if (strength[f]! < minDb) continue
    let isPeak = true
    for (let g = Math.max(0, f - near); g <= Math.min(thirds.frames - 1, f + near) && isPeak; g++) {
      if (strength[g]! > strength[f]! || (strength[g] === strength[f] && g < f)) isPeak = false
    }
    const after = Math.max(...level.subarray(f, Math.min(thirds.frames, f + 2 * lag + 1)))
    if (!isPeak || after < loudest * 1e-3) continue
    out.push({ ms: round(f * thirds.hop * 1000, 0), strength: round(strength[f]!, 1), db: round(db10(after), 1) })
  }
  return out
}

function envelope(x: Float32Array, rate: number, hopMs = 1, winMs = 4): { hop: number; rms: Float32Array; peak: number } {
  const hop = Math.max(1, Math.round((hopMs * rate) / 1000))
  const win = Math.max(1, Math.round((winMs * rate) / 1000))
  const cum = new Float64Array(x.length + 1)
  for (let i = 0; i < x.length; i++) cum[i + 1] = cum[i]! + x[i]! * x[i]!
  const rms = new Float32Array(Math.ceil(x.length / hop))
  let peak = 0
  for (let i = 0; i < rms.length; i++) {
    const a = Math.max(0, i * hop - (win >> 1))
    const b = Math.min(x.length, a + win)
    rms[i] = Math.sqrt((cum[b]! - cum[a]!) / win)
    if (rms[i]! > peak) peak = rms[i]!
  }
  return { hop: hop / rate, rms, peak }
}

export function spanInfo(p: Pcm): { onsetMs: number; durationMs: number; eventsMs: number[] } {
  const m = mid(p)
  const env = envelope(m, p.rate)
  if (env.peak < 1e-5) return { onsetMs: 0, durationMs: 0, eventsMs: [] }
  const ms = (i: number) => i * env.hop * 1000
  const onset = env.rms.findIndex((v) => v >= env.peak * 0.01)
  const end = env.rms.findLastIndex((v) => v >= env.peak * 0.001)
  const onsetMs = round(ms(onset), 0)
  const found = onsets(stft(m, p.rate, THIRDS))
  const eventsMs = found.map((o) => Math.max(o.ms, onsetMs))
  return {
    onsetMs,
    durationMs: round(ms(end - onset + 1), 0),
    eventsMs: eventsMs.length ? eventsMs : [onsetMs],
  }
}

export function startsOf(p: Pcm): number[] {
  return spanInfo(p).eventsMs
}

export type StereoMetrics = { widthDb: number; width: number; correlation: number; monoLossDb: number; balanceDb: number }

export function stereo(p: Pcm): StereoMetrics {
  if (p.left === p.right) return { widthDb: -80, width: 0, correlation: 1, monoLossDb: 0, balanceDb: 0 }
  const m = mid(p)
  const s = side(p)
  let em = 0
  let es = 0
  let ll = 0
  let rr = 0
  let lr = 0
  for (let i = 0; i < m.length; i++) {
    em += m[i]! * m[i]!
    es += s[i]! * s[i]!
    ll += p.left[i]! * p.left[i]!
    rr += p.right[i]! * p.right[i]!
    lr += p.left[i]! * p.right[i]!
  }
  const km = kWeight(m, p.rate)
  const kl = kWeight(p.left, p.rate)
  const kr = kWeight(p.right, p.rate)
  let fold = 0
  let both = 0
  for (let i = 0; i < km.length; i++) {
    fold += km[i]! * km[i]!
    both += (kl[i]! * kl[i]! + kr[i]! * kr[i]!) / 2
  }
  return {
    widthDb: round(clamp(db10(es / (em || FLOOR)), -80, 20), 1),
    width: round(es / (em + es || 1), 3),
    correlation: round(ll > 0 && rr > 0 ? lr / Math.sqrt(ll * rr) : 1, 3),
    monoLossDb: round(both > 0 ? clamp(db10(fold / both), -60, 3) : 0, 2),
    balanceDb: round(ll > 0 && rr > 0 ? db10(ll / rr) : 0, 2),
  }
}

export const SPEAKERS = {
  phone: { from: 450, to: 8000 },
  laptop: { from: 180, to: 14000 },
  tv: { from: 120, to: 16000 },
} as const
export type Speaker = keyof typeof SPEAKERS
export type Weight = 'none' | 'kept' | 'implied' | 'lost'
export type Translated = { lostDb: number; lowShare: number; impliedDb: number | null; weight: Weight }

export function through(p: Pcm, speaker: { from: number; to: number }): Pcm {
  const coefs = [...highpass4(p.rate, speaker.from), lowpass(p.rate, speaker.to)]
  const left = chain(p.left, coefs)
  return { rate: p.rate, left, right: p.left === p.right ? left : chain(p.right, coefs) }
}

function bandEnergy(power: Float64Array, hz: number, lo: number, hi: number): number {
  let sum = 0
  for (let k = Math.max(1, Math.ceil(lo / hz)); k < Math.min(power.length, Math.ceil(hi / hz)); k++) sum += power[k]!
  return sum
}

function peakBin(power: Float64Array, k: number): number {
  const a = Math.log(power[k - 1]! + 1e-30)
  const b = Math.log(power[k]! + 1e-30)
  const c = Math.log(power[k + 1]! + 1e-30)
  return k + (a - 2 * b + c === 0 ? 0 : clamp((0.5 * (a - c)) / (a - 2 * b + c), -0.5, 0.5))
}

export function implied(x: Float32Array, rate: number, cutoff: number): number | null {
  const n = pow2(Math.round(0.16 * rate))
  const df = rate / n
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  const frames: { e: number; p: Float64Array }[] = []
  for (let c = 0; c < x.length + n / 2; c += n / 2) {
    framePower(x, c, n, re, im)
    let e = 0
    for (let k = 1; k < n / 2; k++) e += re[k]!
    frames.push({ e, p: re.slice(0, n / 2) })
  }
  const top = Math.max(0, ...frames.map((f) => f.e))
  const lobe = (p: Float64Array, k: number) => p[k - 1]! + p[k]! + p[k + 1]!
  let low = 0
  let harm = 0
  for (const { e, p } of frames) {
    if (e < top * 1e-3 || top <= 0) continue
    const a = Math.max(3, Math.ceil(30 / df))
    const b = Math.floor(Math.min(cutoff, 250) / df)
    let below = 0
    let k0 = a
    for (let k = a; k <= Math.floor(cutoff / df); k++) below += p[k]!
    if (below < e * 0.05) continue
    for (let k = a; k <= b; k++) if (p[k]! > p[k0]!) k0 = k
    if (lobe(p, k0) < below * 0.2 || p[k0]! < p[k0 - 1]! || p[k0]! < p[k0 + 1]!) continue
    const f0 = peakBin(p, k0)
    low += lobe(p, k0)
    const found = new Float64Array(12)
    for (let h = 2; h <= 10; h++) {
      const centre = h * f0
      const slack = 0.1 + centre * 0.006
      if (centre * df < cutoff || centre >= n / 2 - 3) continue
      let km = Math.floor(centre - slack)
      for (let k = km; k <= Math.ceil(centre + slack); k++) if (p[k]! > p[km]!) km = k
      if (p[km]! <= p[km - 1]! || p[km]! <= p[km + 1]! || Math.abs(peakBin(p, km) - centre) > slack) continue
      const span = p.slice(Math.floor(centre * 0.8), Math.min(n / 2, Math.ceil(centre * 1.25)))
      if (p[km]! >= 4 * percentile(span, 0.5)) found[h] = lobe(p, km)
    }
    const common = (x0: number, y0: number): number => (y0 ? common(y0, x0 % y0) : x0)
    if (found.reduce((g, en, h) => (en > 0 ? common(g, h) : g), 0) === 1) for (const en of found) harm += en
  }
  return low > 0 ? round(Math.max(-60, db10(harm / low)), 1) : null
}

function perceivedLufs(p: Pcm): number {
  return measure(p).lufs
}

export function translation(p: Pcm): Record<Speaker, Translated> {
  const m = mid(p)
  const before = perceivedLufs(p)
  const { power, hz } = energySpectrum(m, p.rate)
  const total = bandEnergy(power, hz, 20, 20000) || 1e-30
  const lows = bandEnergy(power, hz, 20, 250)
  return Object.fromEntries(
    (Object.keys(SPEAKERS) as Speaker[]).map((name) => {
      const spk = SPEAKERS[name]
      const lost = perceivedLufs(through(p, spk)) - before
      const gone = bandEnergy(power, hz, 20, spk.from)
      const hint = implied(m, p.rate, spk.from)
      const weight: Weight =
        lows < total * 0.05
          ? 'none'
          : bandEnergy(power, hz, spk.from, 250) >= lows * 0.5
            ? 'kept'
            : hint !== null && hint >= -12
              ? 'implied'
              : 'lost'
      return [name, { lostDb: round(lost, 1), lowShare: round(gone / total, 3), impliedDb: hint, weight }]
    }),
  ) as Record<Speaker, Translated>
}

export type Masking = {
  marginDb: Record<BandName, number>
  realBands: number
  audibleBands: number
  bestDb: number
  realDb: number
  worstDb: number
  main: BandName
  mainDb: number
}

export const REAL_SHARE = 0.05

function smoothedStft(st: Stft, seconds: number): Float64Array[] {
  const nb = st.bands.length
  const span = Math.max(1, Math.round(seconds / st.hop))
  return Array.from({ length: nb }, (_, b) => {
    const out = new Float64Array(Math.max(1, st.frames - span + 1))
    let acc = 0
    for (let f = 0; f < st.frames; f++) {
      acc += st.power[f * nb + b]!
      if (f >= span) acc -= st.power[(f - span) * nb + b]!
      if (f >= span - 1) out[f - span + 1] = acc / span
    }
    if (st.frames < span) out[0] = acc / span
    return out
  })
}

export function masking(cue: Pcm, bed: Pcm, duckDb = 0, together = false, beforeMs = 0): Masking {
  const a = smoothedStft(stft(mid(cue), cue.rate, BANDS, 0.01), 0.1)
  const b = smoothedStft(stft(mid(bed), bed.rate, BANDS, 0.01), 0.1)
  const cueDb = a.map((v) => db10(Math.max(...v)))
  const back = Math.round(beforeMs / 10)
  const at = (v: Float64Array, i: number) => {
    const k = Math.min(v.length - 1, a[i]!.indexOf(Math.max(...a[i]!)))
    return Math.max(...v.subarray(Math.max(0, k - back), k + 1))
  }
  const bedDb = b.map((v, i) => db10(together ? at(v, i) : percentile(v, 0.9)) + duckDb)
  const top = Math.max(...cueDb)
  const margin = cueDb.map((v, i) => clamp(v - bedDb[i]!, -60, 60))
  const heard = margin.filter((_, i) => cueDb[i]! >= top - 30)
  const main = margin.filter((_, i) => cueDb[i]! >= top - 12)
  const energy = a.map((v) => v.reduce((sum, e) => sum + e, 0))
  const whole = energy.reduce((sum, e) => sum + e, 0)
  const real = margin.filter((_, i) => whole > 0 && energy[i]! >= whole * REAL_SHARE)
  const strongest = energy.indexOf(Math.max(...energy))
  return {
    marginDb: Object.fromEntries(BANDS.map((band, i) => [band.name, round(margin[i]!, 1)])) as Record<BandName, number>,
    main: BANDS[strongest]!.name,
    mainDb: round(margin[strongest]!, 1),
    realBands: real.length,
    audibleBands: real.filter((v) => v >= 6).length,
    bestDb: round(Math.max(...heard), 1),
    realDb: round(Math.max(...real, -60), 1),
    worstDb: round(Math.min(...main), 1),
  }
}

export type Note = { ms: number; lengthMs: number; midi: number; startMidi: number; endMidi: number; db: number }
export type Melody = {
  notes: Note[]
  intervals: number[]
  ioisMs: number[]
  contour: number
  lastGlide: number
  firstMidi: number | null
  lastMidi: number | null
  pitchMidi: number | null
}

export function melody(x: Float32Array, rate: number, events: Onset[] = [], hop = 0.005): Melody {
  const n = pow2(Math.round(0.04 * rate))
  const df = rate / n
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  const frames = Math.floor(x.length / (hop * rate)) + 1
  const pitch = new Float64Array(frames).fill(NaN)
  const energy = new Float64Array(frames)
  const lo = Math.ceil(50 / df)
  const hi = Math.min(n / 2 - 2, Math.floor(6000 / df))
  for (let f = 0; f < frames; f++) {
    framePower(x, Math.round(f * hop * rate), n, re, im)
    let total = 0
    let k = lo
    for (let i = 1; i < n / 2; i++) total += re[i]!
    for (let i = lo; i <= hi; i++) if (re[i]! > re[k]!) k = i
    energy[f] = total
    const held = f > 0 ? pitch[f - 1]! : NaN
    if (!Number.isNaN(held)) {
      const centre = (440 * 2 ** ((held - 69) / 12)) / df
      let near = Math.max(lo, Math.floor(centre / 1.06))
      for (let i = near; i <= Math.min(hi, Math.ceil(centre * 1.06)); i++) if (re[i]! > re[near]!) near = i
      if (re[near]! >= re[k]! * 0.5) k = near
    }
    const lobe = re[k - 2]! + re[k - 1]! + re[k]! + re[k + 1]! + re[k + 2]!
    if (total <= 0 || lobe < total * 0.25 || k <= lo) continue
    pitch[f] = midiOf(peakBin(re, k) * df)
  }
  const top = Math.max(...energy, 0)
  const starts = new Set(events.map((o) => Math.round(o.ms / 1000 / hop)))
  const runs: number[][] = []
  let run: number[] = []
  const close = () => {
    if (run.length >= 5) runs.push(run)
    run = []
  }
  for (let f = 0; f < frames; f++) {
    const ok = !Number.isNaN(pitch[f]!) && energy[f]! >= top * 1e-3
    if (!ok) {
      close()
      continue
    }
    const prev = run.at(-1)
    if (prev !== undefined && (Math.abs(pitch[f]! - pitch[prev]!) > 1 || (starts.has(f) && run.length >= 8))) close()
    run.push(f)
  }
  close()
  const med = (fs: number[]) => percentile(fs.map((f) => pitch[f]!), 0.5)
  const notes = runs
    .map((r): Note => {
      const edge = Math.min(3, r.length)
      let e = 0
      let weighted = 0
      let loud = 0
      for (const f of r) {
        e += energy[f]!
        weighted += energy[f]! * pitch[f]!
        if (energy[f]! > loud) loud = energy[f]!
      }
      return {
        ms: round(r[0]! * hop * 1000, 0),
        lengthMs: round(r.length * hop * 1000, 0),
        midi: round(weighted / e, 2),
        startMidi: round(med(r.slice(0, edge)), 2),
        endMidi: round(med(r.slice(-edge)), 2),
        db: round(db10(loud), 1),
      }
    })
    .filter((note) => note.db >= db10(top) - 24)
  const first = notes[0]
  const last = notes.at(-1)
  let e = 0
  let weighted = 0
  for (const note of notes) {
    const w = 10 ** (note.db / 10) * note.lengthMs
    e += w
    weighted += w * note.midi
  }
  return {
    notes,
    intervals: notes.slice(1).map((note, i) => round(note.midi - notes[i]!.midi, 1)),
    ioisMs: notes.slice(1).map((note, i) => note.ms - notes[i]!.ms),
    contour: first && last ? round(last.endMidi - first.startMidi, 1) : 0,
    lastGlide: last ? round(last.endMidi - last.startMidi, 1) : 0,
    firstMidi: first?.startMidi ?? null,
    lastMidi: last?.endMidi ?? null,
    pitchMidi: e > 0 ? round(weighted / e, 2) : null,
  }
}

const WAVETABLE = 0.848

export function paramAt(steps: Step[], t: number, initial = GAIN_FLOOR): number {
  let value = initial
  let at = 0
  for (const s of steps) {
    if (s.t > t) {
      if (s.curve === 'lin') return value + (s.value - value) * ((t - at) / (s.t - at))
      if (s.curve === 'exp') return value * ((s.value > 0 ? s.value : GAIN_FLOOR) / value) ** ((t - at) / (s.t - at))
      return value
    }
    value = s.value
    at = s.t
  }
  return value
}

type SynthBiquad = { b0: number; b1: number; b2: number; a1: number; a2: number }
function synthFilterCoefs(type: BiquadFilterType, freq: number, q: number): SynthBiquad {
  const w = (2 * Math.PI * Math.min(freq, RATE / 2 - 1)) / RATE
  const cos = Math.cos(w)
  const sin = Math.sin(w)
  const alpha = type === 'bandpass' ? sin / (2 * Math.max(q, 1e-4)) : sin / (2 * 10 ** (q / 20))
  let b0: number
  let b1: number
  let b2: number
  if (type === 'lowpass') {
    b0 = (1 - cos) / 2
    b1 = 1 - cos
    b2 = b0
  } else if (type === 'highpass') {
    b0 = (1 + cos) / 2
    b1 = -(1 + cos)
    b2 = b0
  } else if (type === 'bandpass') {
    b0 = alpha
    b1 = 0
    b2 = -alpha
  } else {
    throw new Error(`no meter for a ${type} filter`)
  }
  const a0 = 1 + alpha
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 }
}

const abovePow2 = (n: number) => 2 ** Math.ceil(Math.log2(n))
const reverbSpectra = new Map<string, [Float64Array, Float64Array][]>()
const reverbImpulses: Partial<Record<Send, Float32Array[]>> = {}

function convolveReverb(send: Stereo, kind: Send, into: Stereo): void {
  const sides = (reverbImpulses[kind] ??= impulse(kind, RATE))
  const ins = send.left === send.right ? [send.left] : [send.left, send.right]
  const block = Math.min(ins[0]!.length, abovePow2(sides[0]!.length))
  const size = abovePow2(block + sides[0]!.length - 1)
  const key = `${kind}:${size}`
  if (!reverbSpectra.has(key)) {
    reverbSpectra.set(
      key,
      sides.map((s) => {
        const re = new Float64Array(size)
        const im = new Float64Array(size)
        re.set(s)
        fft(re, im)
        return [re, im]
      }),
    )
  }
  const outs = [into.left, into.right]
  for (let at = 0; at < ins[0]!.length; at += block) {
    const parts = ins.map((x) => x.subarray(at, at + block))
    if (parts.every((part) => part.every((v) => v === 0))) continue
    const heard = parts.map((part) => {
      const re = new Float64Array(size)
      const im = new Float64Array(size)
      re.set(part)
      fft(re, im)
      return [re, im]
    })
    reverbSpectra.get(key)!.forEach(([hr, hi], c) => {
      const [re, im] = heard[Math.min(c, heard.length - 1)]!
      const yr = new Float64Array(size)
      const yi = new Float64Array(size)
      for (let i = 0; i < size; i++) {
        yr[i] = re[i]! * hr[i]! - im[i]! * hi[i]!
        yi[i] = re[i]! * hi[i]! + im[i]! * hr[i]!
      }
      fft(yr, yi, true)
      const out = outs[c]!
      for (let i = 0; i < size && at + i < out.length; i++) out[at + i]! += yr[i]!
    })
  }
}

export const drawn = (recipe: Recipe) => recipe.some((l) => l.source === 'noise' && l.head === undefined)

export function renderStereo(recipe: Recipe, seed = 1, audio: (url: string) => Pcm = fileAudio): Stereo {
  const random = mulberry32(seed)
  const voices = schedule(recipe)
  const files = voices.map((v) => (typeof v.source === 'object' ? audio(v.source.file) : null))
  const wide = files.map((f) => !!f && f.left !== f.right)
  const sent = (v: (typeof voices)[number]) => SENDS.filter((kind) => v[kind])
  const dry = Math.ceil(Math.max(0, ...voices.map((v) => v.stop)) * RATE) + 1
  const length =
    Math.ceil(
      Math.max(0, ...voices.flatMap((v) => [v.stop, ...sent(v).map((kind) => v.stop + SPACE[kind].pre + SPACE[kind].seconds)])) *
        RATE,
    ) + 1
  const left = new Float32Array(length)
  const right = voices.some((v, n) => v.pan !== undefined || sent(v).length || wide[n]) ? new Float32Array(length) : left
  const sends: Partial<Record<Send, Stereo>> = {}
  const sendOf = (kind: Send): Stereo => {
    if (sends[kind]) return sends[kind]!
    const buf = new Float32Array(dry)
    return (sends[kind] = { left: buf, right: voices.some((v, n) => v[kind] && wide[n]) ? new Float32Array(dry) : buf })
  }
  voices.forEach((v, n) => {
    const from = Math.floor(v.start * RATE)
    const to = Math.min(dry, Math.ceil(v.stop * RATE))
    let phase = 0
    let turn = 0
    let x1 = 0
    let x2 = 0
    let y1 = 0
    let y2 = 0
    let u1 = 0
    let u2 = 0
    let w1 = 0
    let w2 = 0
    const hiss = v.source === 'noise' ? noiseTable() : null
    const head = hiss ? Math.floor((v.head ?? random()) * NOISE.rate) - from : 0
    const file = files[n]
    const two = wide[n]!
    const step = file ? (v.rate * file.rate) / RATE : 0
    const first = file ? (v.head ?? 0) * file.rate : 0
    let c: SynthBiquad | null = null
    const curve = v.drive ? shaper(v.drive).curve : null
    const angle = v.pan === undefined ? 0 : ((v.pan + 1) * Math.PI) / 4
    const toLeft = Math.SQRT2 * Math.cos(angle)
    const toRight = Math.SQRT2 * Math.sin(angle)
    const across = v.pan === undefined ? 0 : ((v.pan <= 0 ? v.pan + 1 : v.pan) * Math.PI) / 2
    const taps = sent(v).map((kind) => [sendOf(kind), v[kind]!] as const)
    for (let i = from; i < to; i++) {
      const t = i / RATE
      let s: number
      let r = 0
      if (file) {
        const at = first + (i - from) * step
        const k = Math.floor(at)
        const f = at - k
        const a = file.left[k] ?? 0
        s = a + f * ((file.left[k + 1] ?? 0) - a)
        if (two) {
          const b = file.right[k] ?? 0
          r = b + f * ((file.right[k + 1] ?? 0) - b)
        }
      } else if (hiss) {
        s = hiss[(head + i) % hiss.length]!
      } else {
        let hz = paramAt(v.freq, t, 440)
        if (v.fm) {
          const swing = paramAt(v.fm.depth, t, v.fm.depth[0]!.value) * (v.fm.index ? paramAt(v.fm.index, t, 1) : 1)
          hz = Math.min(RATE / 2, Math.max(-RATE / 2, hz + swing * Math.sin(2 * Math.PI * turn)))
          turn = (turn + paramAt(v.fm.freq, t, v.fm.freq[0]!.value) / RATE) % 1
        }
        phase = (phase + hz / RATE) % 1
        s =
          v.source === 'sine'
            ? Math.sin(2 * Math.PI * phase)
            : v.source === 'square'
              ? phase < 0.5
                ? WAVETABLE
                : -WAVETABLE
              : v.source === 'sawtooth'
                ? WAVETABLE * (2 * ((phase + 0.5) % 1) - 1)
                : 1 - 4 * Math.abs(((phase + 0.25) % 1) - 0.5)
      }
      const amp = paramAt(v.gain, t)
      s *= amp
      r *= amp
      if (v.filter) {
        if ((i - from) % 128 === 0) c = synthFilterCoefs(v.filter.type, paramAt(v.filter.freq, t, 350), v.filter.q)
        const y = c!.b0 * s + c!.b1 * x1 + c!.b2 * x2 - c!.a1 * y1 - c!.a2 * y2
        x2 = x1
        x1 = s
        y2 = y1
        y1 = y
        s = y
        if (two) {
          const w = c!.b0 * r + c!.b1 * u1 + c!.b2 * u2 - c!.a1 * w1 - c!.a2 * w2
          u2 = u1
          u1 = r
          w2 = w1
          w1 = w
          r = w
        }
      }
      if (curve) {
        s = shape(curve, s) * v.post!
        if (two) r = shape(curve, r) * v.post!
      }
      for (const [send, amount] of taps) {
        send.left[i]! += s * amount
        if (send.right !== send.left) send.right[i]! += (two ? r : s) * amount
      }
      if (two) {
        if (v.pan === undefined) {
          left[i]! += s
          right[i]! += r
        } else if (v.pan <= 0) {
          left[i]! += s + r * Math.cos(across)
          right[i]! += r * Math.sin(across)
        } else {
          left[i]! += s * Math.cos(across)
          right[i]! += r + s * Math.sin(across)
        }
      } else if (v.pan === undefined) {
        left[i]! += s
        if (right !== left) right[i]! += s
      } else {
        left[i]! += s * toLeft
        right[i]! += s * toRight
      }
    }
  })
  for (const kind of SENDS) if (sends[kind]) convolveReverb(sends[kind]!, kind, { left, right })
  return { left, right }
}

export function render(recipe: Recipe, seed = 1, audio: (url: string) => Pcm = fileAudio): Float32Array {
  const { left, right } = renderStereo(recipe, seed, audio)
  return right === left ? left : left.map((v, i) => (v + right[i]!) / 2)
}

export function renderGroove(intensity: number, bars = 16, audio: (url: string) => Pcm = fileAudio): Stereo {
  const size = sizeOf(Math.min(1, Math.max(0, intensity)))
  const n = Math.round(bars * barOf('groove') * RATE)
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  const sends: Partial<Record<Send, Float32Array>> = {}
  for (const loop of LOOPS.filter((l) => l.sizes.includes(size))) {
    const pcm = audio(loopFile(loop.name))
    const len = pcm.left.length
    const isMono = loop.pan === 'stereo' ? null : pcm.left
    const th = typeof loop.pan === 'number' ? (loop.pan * Math.PI) / 2 : null
    const k = BEDS.groove.level
    const [gl, gr] = th === null ? [k, k] : [k * Math.cos(th), k * Math.sin(th)]
    const tap = loop.send ? (sends[loop.send.kind] ??= new Float32Array(n)) : null
    for (let i = 0; i < n; i++) {
      const l = isMono ? isMono[i % len]! : pcm.left[i % len]!
      const r = isMono ? l : pcm.right[i % len]!
      left[i]! += l * gl
      right[i]! += r * gr
      if (tap) tap[i]! += ((l + r) / 2) * gameTap(loop) * k
    }
  }
  for (const kind of SENDS) if (sends[kind]) convolveReverb({ left: sends[kind]!, right: sends[kind]! }, kind, { left, right })
  return { left, right }
}

export function renderBedStereo(bed: Bed, intensity: number, bars = 16, audio: (url: string) => Pcm = fileAudio): Stereo {
  return bed === 'groove' ? renderGroove(intensity, bars, audio) : renderStereo(flatten(bed, bars, intensity), 1, audio)
}

export function fingerprint(samples: Float32Array): string {
  return createHash('sha256')
    .update(new Uint8Array(Int16Array.from(samples, (x) => Math.round(x * 32767)).buffer))
    .digest('hex')
}

export type Range = { pass: number; warn: number }

export type MomentRules = {
  stepMs: number
  roomPhon: number
  frontPhon: number
  crowd: { voices: number; ms: Range }
  onsets: { windowMs: number; count: Range }
  smear: { fromMs: number; toMs: number; count: Range }
  swell: { minMs: number; risePhon: number; nearPhon: number; payoffMs: number; under: Range; lands: string[] }
  sharp: { acum: Range }
  peak: { phon: Range }
  held: { withinPhon: number }
  run: { gapMs: number; over: Range }
  spread: Range
}

export const MOMENT_RULES: MomentRules = {
  stepMs: 10,
  roomPhon: 45,
  frontPhon: 10,
  crowd: { voices: 2, ms: { pass: 150, warn: 300 } },
  onsets: { windowMs: 1000, count: { pass: 6, warn: 9 } },
  smear: { fromMs: 35, toMs: 100, count: { pass: 1, warn: 3 } },
  swell: {
    minMs: 400,
    risePhon: 20,
    nearPhon: 3,
    payoffMs: 700,
    under: { pass: 10, warn: 6 },
    lands: ['choice-won', 'choice-none', 'closest-truth', 'closest-won', 'closest-none', 'link-none'],
  },
  sharp: { acum: { pass: 1.9, warn: 2.4 } },
  peak: { phon: { pass: 86.5, warn: 88 } },
  held: { withinPhon: 10 },
  run: { gapMs: 200, over: { pass: 3, warn: 5 } },
  spread: { pass: 8, warn: 10 },
}

export type Stem = { sound: string; atMs: number; pcm: Pcm; leadMs: number; gain?: number; bed?: true }
type Curve = { phon: Float64Array; from: number }
export type Swell = { sound: string; atMs: number; ms: number; phon: number; payoffPhon: number; underPhon: number }
export type Run = { sound: string; atMs: number; count: number; onePhon: number; phon: number; overPhon: number }
export type Spread = {
  loudest: string
  loudestPhon: number
  quietest: string
  quietestPhon: number
  quietestAtMs: number
  apartPhon: number
}
export type Moment = {
  peakPhon: number
  peakAtMs: number
  heldMs: number
  acum: number
  crowdMs: number
  most: number
  mostAtMs: number
  mostWho: string[]
  onsets: number
  onsetsAtMs: number
  smears: { atMs: number; apartMs: number; who: [string, string] }[]
  swells: Swell[]
  buried: string[]
  runs: Run[]
  spread: Spread | null
  rows: { atMs: number; phon: number; front: string[] }[]
}

function curveOf(p: Pcm, startMs: number, stepMs: number): Curve & { acum: Float64Array } {
  const s = shortTerm(p.left, p.right, p.rate)
  const from = Math.floor((startMs - s.leadMs) / stepMs)
  const n = Math.ceil((s.sone.length * s.hopMs) / stepMs) + 1
  const phon = new Float64Array(n)
  const acum = new Float64Array(n)
  s.sone.forEach((sone, f) => {
    const i = Math.floor((startMs - s.leadMs + f * s.hopMs) / stepMs) - from
    const v = phonOfSone(sone, p.rate)
    if (v > phon[i]!) {
      phon[i] = v
      acum[i] = s.acum[f]!
    }
  })
  return { phon, acum, from }
}

type Laid = { stems: Stem[]; pcm: Pcm }

function mixed(stems: Stem[]): Pcm {
  const rate = stems[0]!.pcm.rate
  const from = Math.min(...stems.map((s) => s.atMs - s.leadMs))
  const place = (s: Stem) => Math.round(((s.atMs - s.leadMs - from) / 1000) * rate)
  const n = Math.max(...stems.map((s) => place(s) + s.pcm.left.length))
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  for (const s of stems) {
    for (let i = 0, o = place(s); i < s.pcm.left.length; i++) {
      left[o + i]! += s.pcm.left[i]!
      right[o + i]! += s.pcm.right[i]!
    }
  }
  return { rate, left, right }
}

const stemName = (s: Stem) => s.sound.replace(/@.*/, '')

function groupsOf(stems: Stem[], apart: (a: Stem, b: Stem) => boolean): Laid[] {
  const groups: Stem[][] = []
  for (const s of [...stems].sort((a, b) => a.atMs - b.atMs)) {
    const last = groups.at(-1)
    if (last && !apart(last.at(-1)!, s)) last.push(s)
    else groups.push([s])
  }
  return groups.map((g) => ({ stems: g, pcm: mixed(g) }))
}

function repeats(rules: MomentRules, stems: Stem[]): Laid[] {
  const kinds = new Map<string, Stem[]>()
  for (const s of stems) if (!s.bed) kinds.set(stemName(s), [...(kinds.get(stemName(s)) ?? []), s])
  return [...kinds.values()].flatMap((all) => groupsOf(all, (a, b) => b.atMs - a.atMs > rules.run.gapMs))
}

export function runsOf(rules: MomentRules, stems: Stem[]): Run[] {
  return repeats(rules, stems)
    .filter((g) => g.stems.length > 1)
    .map(({ stems: g, pcm }): Run => {
      const one = Math.max(
        ...g.map((s) =>
          phonOf({
            rate: s.pcm.rate,
            left: s.pcm.left.map((v) => v / (s.gain ?? 1)),
            right: s.pcm.right.map((v) => v / (s.gain ?? 1)),
          }),
        ),
      )
      const phon = phonOf(pcm)
      return {
        sound: stemName(g[0]!),
        atMs: Math.round(g[0]!.atMs),
        count: g.length,
        onePhon: round(one, 1),
        phon: round(phon, 1),
        overPhon: round(phon - one, 1),
      }
    })
}

export const TOGETHER_MS = 100

export function spreadOf(rules: MomentRules, stems: Stem[]): Spread | null {
  const alone = repeats(rules, stems).map((g) => ({ who: stemName(g.stems[0]!), atMs: g.stems[0]!.atMs, phon: phonOf(g.pcm) }))
  if (!alone.length) return null
  const beats = groupsOf(
    stems.filter((s) => !s.bed),
    (a, b) => b.atMs - a.atMs > TOGETHER_MS,
  ).map((g) => ({ who: [...new Set(g.stems.map(stemName))].join(' with '), atMs: g.stems[0]!.atMs, phon: phonOf(g.pcm) }))
  const loud = [...alone, ...beats].reduce((a, b) => (b.phon > a.phon ? b : a))
  const quiet = alone.reduce((a, b) => (b.phon < a.phon ? b : a))
  return {
    loudest: loud.who,
    loudestPhon: round(loud.phon, 1),
    quietest: quiet.who,
    quietestPhon: round(quiet.phon, 1),
    quietestAtMs: Math.round(quiet.atMs),
    apartPhon: round(loud.phon - quiet.phon, 1),
  }
}

const curveAt = (c: Curve, i: number) => c.phon[i - c.from] ?? 0

type AloneCache = { curve: ReturnType<typeof curveOf>; eventsMs: number[] }
const aloneCache = new WeakMap<Float32Array, AloneCache>()

function aloneOf(s: Stem, stepMs: number): AloneCache {
  const known = aloneCache.get(s.pcm.left)
  if (known) return known
  const made = { curve: curveOf(s.pcm, 0, stepMs), eventsMs: startsOf(s.pcm) }
  aloneCache.set(s.pcm.left, made)
  return made
}

export function layersOf(rules: MomentRules, stems: Stem[]) {
  const { stepMs } = rules
  const curves = stems.map((s): Curve => {
    const { curve } = aloneOf(s, stepMs)
    return { phon: curve.phon, from: curve.from + Math.round((s.atMs - s.leadMs) / stepMs) }
  })
  const last = Math.max(0, ...curves.map((c) => c.from + c.phon.length))
  const rows: { atMs: number; front: string[] }[] = []
  const front = new Map<Stem, number>()
  for (let i = 0; i < last; i++) {
    const loudest = Math.max(0, ...curves.map((c) => curveAt(c, i)))
    const who = stems.filter((_, k) => curveAt(curves[k]!, i) >= Math.max(rules.roomPhon, loudest - rules.frontPhon))
    for (const s of who) front.set(s, (front.get(s) ?? 0) + stepMs)
    rows.push({ atMs: i * stepMs, front: [...new Set(who.map((s) => s.sound))] })
  }
  const most = rows.reduce((a, b) => (b.front.length > a.front.length ? b : a), rows[0] ?? { atMs: 0, front: [] })
  const heard = stems.filter((s) => front.has(s))
  const starts = heard
    .filter((s) => !s.bed)
    .flatMap((s) => aloneOf(s, stepMs).eventsMs.map((ms) => ({ who: s, atMs: s.atMs - s.leadMs + ms })))
    .filter((e) => {
      const row = rows[Math.min(rows.length - 1, Math.max(0, Math.round(e.atMs / stepMs) + 3))]
      return row ? row.front.includes(e.who.sound) : false
    })
    .sort((a, b) => a.atMs - b.atMs)
  const smears = starts.slice(1).flatMap((b, i) => {
    const a = starts[i]!
    const apart = b.atMs - a.atMs
    return a.who.sound !== b.who.sound && apart >= rules.smear.fromMs && apart < rules.smear.toMs
      ? [{ atMs: Math.round(a.atMs), apartMs: Math.round(apart), who: [a.who.sound, b.who.sound] as [string, string] }]
      : []
  })
  return { curves, rows, front, heard, starts, smears, most, crowdMs: rows.filter((r) => r.front.length > rules.crowd.voices).length * stepMs }
}

export function readMoment(rules: MomentRules, stems: Stem[], whole: Pcm, wholeAtMs = 0): Moment {
  const { stepMs } = rules
  const total = curveOf(whole, wholeAtMs, stepMs)
  const { curves, front, heard, starts, smears, most, crowdMs, rows: fronts } = layersOf(rules, stems)
  const rows: Moment['rows'] = Array.from({ length: Math.max(0, total.from + total.phon.length) }, (_, i) => ({
    atMs: i * stepMs,
    phon: round(curveAt(total, i), 1),
    front: fronts[i]?.front ?? [],
  }))
  const peak = rows.reduce((a, b) => (b.phon > a.phon ? b : a), rows[0] ?? { atMs: 0, phon: 0, front: [] })
  let onsetCount = 0
  let onsetsAtMs = 0
  for (const a of starts) {
    const near = starts.filter((b) => b.atMs >= a.atMs && b.atMs < a.atMs + rules.onsets.windowMs)
    const n = near.filter((b, i) => i === 0 || b.who.sound !== near[i - 1]!.who.sound).length
    if (n > onsetCount) {
      onsetCount = n
      onsetsAtMs = Math.round(a.atMs)
    }
  }
  const swells = heard.flatMap((s): Swell[] => {
    if (s.bed || rules.swell.lands.includes(s.sound)) return []
    const c = curves[stems.indexOf(s)]!
    let top = 0
    c.phon.forEach((v, i) => {
      if (v > c.phon[top]!) top = i
    })
    const near = c.phon.findIndex((v) => v >= c.phon[top]! - rules.swell.nearPhon)
    let foot = near
    while (foot > 0 && c.phon[foot - 1]! >= c.phon[top]! - rules.swell.risePhon) foot--
    const ms = (near - foot) * stepMs
    if (ms < rules.swell.minMs) return []
    const start = c.from + near
    const end = c.from + c.phon.findLastIndex((v) => v >= c.phon[top]! - rules.swell.nearPhon) + Math.round(rules.swell.payoffMs / stepMs)
    let payoff = 0
    for (let i = start; i <= end; i++) {
      for (let k = 0; k < stems.length; k++) if (stems[k] !== s) payoff = Math.max(payoff, curveAt(curves[k]!, i))
    }
    const loudest = curves.every((o) => o === c || o.phon.every((v) => v <= c.phon[top]!))
    if (loudest && payoff < rules.roomPhon) return []
    return [
      {
        sound: s.sound,
        atMs: (c.from + foot) * stepMs,
        ms,
        phon: round(c.phon[top]!, 1),
        payoffPhon: round(payoff, 1),
        underPhon: round(payoff - c.phon[top]!, 1),
      },
    ]
  })
  const loud = Array.from(total.acum).filter((_, i) => total.phon[i]! >= Math.max(rules.roomPhon, peak.phon - rules.frontPhon))
  return {
    peakPhon: peak.phon,
    peakAtMs: peak.atMs,
    heldMs: rows.filter((r) => r.phon >= peak.phon - rules.held.withinPhon).length * stepMs,
    acum: round(loud.length ? percentile(loud, 0.95) : 0, 2),
    crowdMs,
    most: most.front.length,
    mostAtMs: most.atMs,
    mostWho: most.front,
    onsets: onsetCount,
    onsetsAtMs,
    smears,
    swells,
    buried: stems.filter((s) => !front.has(s)).map((s) => `${s.sound}@${Math.round(s.atMs)}`),
    runs: runsOf(rules, stems),
    spread: spreadOf(rules, stems),
    rows,
  }
}

const leastRange = (value: number, r: Range): Status => (value <= r.pass ? 'pass' : value <= r.warn ? 'warn' : 'fail')

export function judgeMoment(rules: MomentRules, m: Moment): Result[] {
  const say = (id: string, status: Status, value: number, target: string, text: string): Result => ({
    id,
    status,
    value,
    target,
    weight: 1,
    text: `${id}: ${text}`,
  })
  return [
    say('peak', leastRange(m.peakPhon, rules.peak.phon), m.peakPhon, `${rules.peak.phon.pass} phon`, `loudest at ${m.peakAtMs} ms, ${m.peakPhon} phon; wants ${rules.peak.phon.pass} or under`),
    say('sharp', leastRange(m.acum, rules.sharp.acum), m.acum, `${rules.sharp.acum.pass} acum`, `its loud part reads ${m.acum} acum; wants ${rules.sharp.acum.pass} or under`),
    say('crowd', leastRange(m.crowdMs, rules.crowd.ms), m.crowdMs, `${rules.crowd.ms.pass} ms`, `more than ${rules.crowd.voices} different sounds in front for ${m.crowdMs} ms; most at ${m.mostAtMs} ms: ${m.mostWho.join(', ') || 'none'}`),
    say('onsets', leastRange(m.onsets, rules.onsets.count), m.onsets, `${rules.onsets.count.pass}`, `${m.onsets} starts by a different sound within ${rules.onsets.windowMs} ms from ${m.onsetsAtMs} ms; wants ${rules.onsets.count.pass} or fewer`),
    say('smear', leastRange(m.smears.length, rules.smear.count), m.smears.length, `${rules.smear.count.pass}`, `${m.smears.length} pairs start ${rules.smear.fromMs} to ${rules.smear.toMs} ms apart`),
    ...m.swells.map((s) =>
      say(
        `swell ${s.sound}`,
        s.underPhon >= rules.swell.under.pass ? 'pass' : s.underPhon >= rules.swell.under.warn ? 'warn' : 'fail',
        s.underPhon,
        `${rules.swell.under.pass} phon under`,
        s.underPhon > 0
          ? `builds for ${s.ms} ms to ${s.phon} phon, ${s.underPhon} under what it leads to (${s.payoffPhon})`
          : `builds for ${s.ms} ms to ${s.phon} phon and nothing louder follows within ${rules.swell.payoffMs} ms`,
      ),
    ),
    ...m.runs.map((r) =>
      say(
        `run ${r.sound}`,
        leastRange(r.overPhon, rules.run.over),
        r.overPhon,
        `${rules.run.over.pass} phon over one`,
        `${r.count} together from ${r.atMs} ms are ${r.phon} phon, ${r.overPhon} over one (${r.onePhon})`,
      ),
    ),
    ...(m.spread
      ? [
          say(
            'spread',
            leastRange(m.spread.apartPhon, rules.spread),
            m.spread.apartPhon,
            `${rules.spread.pass} phon`,
            `${m.spread.loudest} (${m.spread.loudestPhon} phon) is ${m.spread.apartPhon} over ${m.spread.quietest} (${m.spread.quietestPhon})`,
          ),
        ]
      : []),
    say(
      'buried',
      m.buried.length ? 'warn' : 'pass',
      m.buried.length,
      '0',
      m.buried.length ? `never in front: ${m.buried.join(', ')}` : 'every sound is in front at some point',
    ),
  ]
}

export const OVERLAP_RULES = {
  clash: { intervals: [1, 6, 11], minMs: 20, passMs: 40, warnMs: 100, withinDb: 15, long: { intervals: [2], ringMs: 200 } },
  line: { minMs: 50, glide: 0.5 },
  land: { passMs: 15, warnMs: 30 },
  inside: { passMs: 15, warnMs: 30 },
  peak: { pass: -2, warn: -0.5 },
  heard: { beforeMs: 50, mainDb: -5, warnDb: -10 },
  bed: { fadeMs: 300, aheadMs: 150 },
}

export type OverlapMember = {
  sound: string
  at?: number
  on?: 'board' | 'phone'
  stopMs?: number
  rate?: number
  bed?: boolean
  duckDb?: number
}

export type OverlapCase = {
  id: string
  members: OverlapMember[]
  land?: [string, string][]
  inside?: [string, string][]
}

export function judgeCrossOverlap(
  overlap: OverlapCase,
  resolve: (sound: string) => Pcm,
): Result[] {
  const or = OVERLAP_RULES
  const results: Result[] = []
  const add = (id: string, status: Status, value: number | string | null, target: string, text: string) =>
    results.push({ id, status, value, target, weight: 1, text: `${id}: ${text}` })

  const placed = overlap.members.map((m, idx) => {
    const rate = m.rate ?? 1
    const base = resolve(m.sound)
    const pcm: Pcm = rate === 1 ? base : { rate: base.rate, ...resample(base, rate) }
    const sp = spanInfo(pcm)
    const mel = melody(mid(pcm), pcm.rate, sp.eventsMs.map((ms) => ({ ms, strength: 10, db: 0 })))
    return {
      ...m,
      at: m.at ?? 0,
      on: m.on ?? 'board',
      rate,
      label: overlap.members.filter((o) => o.sound === m.sound).length > 1 ? `${m.sound}@${m.at ?? 0}#${idx}` : m.sound,
      pcm,
      span: sp,
      melody: mel,
    }
  })

  type Held = { midi: number; from: number; to: number; who: string }
  const held: Held[][] = placed.map((p) => {
    const steady = p.melody.notes.filter((n) => n.lengthMs >= or.line.minMs && Math.abs(n.endMidi - n.startMidi) < or.line.glide)
    if (!steady.length) return []
    const loud = Math.max(...steady.map((n) => n.db))
    return steady
      .filter((n) => n.db >= loud - or.clash.withinDb)
      .flatMap((n) => {
        const from = p.at + n.ms
        let to = from + n.lengthMs
        if (p.stopMs !== undefined) {
          if (from > p.stopMs + or.bed.aheadMs) return []
          to = Math.min(to, p.stopMs + 2 * or.bed.fadeMs)
        }
        return [{ midi: Math.round(n.midi), from, to, who: p.label }]
      })
  })

  let longest = 0
  let worst = ''
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      for (const a of held[i]!) {
        for (const b of held[j]!) {
          const both = Math.min(a.to, b.to) - Math.max(a.from, b.from)
          const step = Math.abs(a.midi - b.midi) % 12
          const ringing = a.to - a.from >= or.clash.long.ringMs && b.to - b.from >= or.clash.long.ringMs
          if (both < or.clash.minMs || !(or.clash.intervals.includes(step) || (ringing && or.clash.long.intervals.includes(step)))) continue
          if (both > longest) {
            longest = both
            const name = (midi: number) => noteOf(440 * 2 ** ((midi - 69) / 12)).note
            worst = `${a.who}'s ${name(a.midi)} against ${b.who}'s ${name(b.midi)} for ${Math.round(both)} ms`
          }
        }
      }
    }
  }
  if (held.filter((h) => h.length).length >= 2) {
    const status: Status = longest < or.clash.passMs ? 'pass' : longest < or.clash.warnMs ? 'warn' : 'fail'
    add('clash', status, round(longest, 0), `under ${or.clash.passMs} ms`, status === 'pass' ? 'no clash' : worst)
  }

  for (const [a, b] of overlap.land ?? []) {
    const pa = placed.find((p) => p.sound === a)
    const pb = placed.find((p) => p.sound === b)
    if (!pa || !pb) continue
    const first = pa.at + (pa.span.eventsMs[0] ?? pa.span.onsetMs)
    const near = pb.span.eventsMs.map((ms) => pb.at + ms).reduce((best, t) => (Math.abs(t - first) < Math.abs(best - first) ? t : best), Infinity)
    const off = round(first - near, 0)
    const status: Status = Math.abs(off) <= or.land.passMs ? 'pass' : Math.abs(off) <= or.land.warnMs ? 'warn' : 'fail'
    add(`land ${a}>${b}`, status, off, `within ${or.land.passMs} ms`, `${a} lands ${off} ms from ${b}`)
  }

  for (const [a, b] of overlap.inside ?? []) {
    const ia = placed.findIndex((p) => p.sound === a)
    const ib = placed.findIndex((p) => p.sound === b)
    if (ia < 0 || ib < 0) continue
    const fa = held[ia]!.reduce((min, n) => Math.min(min, n.from), Infinity)
    const fb = held[ib]!.reduce((min, n) => Math.min(min, n.from), Infinity)
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue
    const early = round(fb - fa, 0)
    const status: Status = early <= or.inside.passMs ? 'pass' : early <= or.inside.warnMs ? 'warn' : 'fail'
    add(`inside ${a}>${b}`, status, early, `not before ${b}`, `${a} enters ${-early} ms after ${b}`)
  }

  for (const device of [...new Set(placed.map((p) => p.on))]) {
    const group = placed.filter((p) => p.on === device)
    if (group.length < 2) continue
    const endMs = Math.max(...group.map((p) => p.at + (p.pcm.left.length / p.pcm.rate) * 1000))
    const entries: TrackEntry[] = group.map((p) => ({
      pcm: p.pcm,
      atMs: p.at,
      gain: p.duckDb !== undefined ? 10 ** (p.duckDb / 20) : 1,
      stopMs: p.stopMs,
      fadeMs: or.bed.fadeMs,
    }))
    const together = mixStems(entries, 0, endMs, group[0]!.pcm.rate)
    const peak = round(db20(Math.max(truePeak(together.left), truePeak(together.right))), 1)
    const status: Status = peak <= or.peak.pass ? 'pass' : peak <= or.peak.warn ? 'warn' : 'fail'
    add(`peak${device === 'board' ? '' : ` ${device}`}`, status, peak, `at most ${or.peak.pass} dBTP`, `sum peaks at ${peak} dBTP`)
  }

  return results
}
