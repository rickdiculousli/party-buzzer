export type Pcm = { rate: number; left: Float32Array; right: Float32Array }

export const mono = (samples: Float32Array, rate: number): Pcm => ({ rate, left: samples, right: samples })

export function mid(p: Pcm): Float32Array {
  if (p.left === p.right) return p.left
  const out = new Float32Array(p.left.length)
  for (let i = 0; i < out.length; i++) out[i] = (p.left[i] + p.right[i]) / 2
  return out
}

export function side(p: Pcm): Float32Array {
  const out = new Float32Array(p.left.length)
  if (p.left === p.right) return out
  for (let i = 0; i < out.length; i++) out[i] = (p.left[i] - p.right[i]) / 2
  return out
}

export const FLOOR = 1e-12
export const db10 = (power: number) => 10 * Math.log10(Math.max(power, FLOOR))
export const db20 = (amp: number) => 20 * Math.log10(Math.max(amp, 1e-6))
export const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places

export function pow2(n: number): number {
  let p = 1
  while (p < n) p <<= 1
  return p
}

type Plan = { cos: Float64Array; sin: Float64Array; rev: Uint32Array }
const plans = new Map<number, Plan>()

function plan(n: number): Plan {
  let p = plans.get(n)
  if (p) return p
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n)
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((-2 * Math.PI * i) / n)
    sin[i] = Math.sin((-2 * Math.PI * i) / n)
  }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    rev[i] = j
  }
  p = { cos, sin, rev }
  plans.set(n, p)
  return p
}

export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  const { cos, sin, rev } = plan(n)
  for (let i = 1; i < n; i++) {
    const j = rev[i]
    if (i < j) {
      const r = re[i]; re[i] = re[j]; re[j] = r
      const m = im[i]; im[i] = im[j]; im[j] = m
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len
    for (let i = 0; i < n; i += len) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const p = i + k, q = p + half
        const tr = re[q] * cos[t] - im[q] * sin[t]
        const ti = re[q] * sin[t] + im[q] * cos[t]
        re[q] = re[p] - tr; im[q] = im[p] - ti
        re[p] += tr; im[p] += ti
      }
    }
  }
}

const windows = new Map<number, { w: Float64Array; sum2: number }>()

export function hann(n: number): { w: Float64Array; sum2: number } {
  let h = windows.get(n)
  if (h) return h
  const w = new Float64Array(n)
  let sum2 = 0
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n)
    sum2 += w[i] * w[i]
  }
  h = { w, sum2 }
  windows.set(n, h)
  return h
}

export function framePower(x: Float32Array, centre: number, n: number, re: Float64Array, im: Float64Array): void {
  const { w, sum2 } = hann(n)
  const from = centre - (n >> 1)
  for (let i = 0; i < n; i++) {
    const j = from + i
    re[i] = j >= 0 && j < x.length ? x[j] * w[i] : 0
    im[i] = 0
  }
  fft(re, im)
  const scale = 2 / (n * sum2)
  for (let k = 0; k < n / 2; k++) re[k] = (re[k] * re[k] + im[k] * im[k]) * scale
  re[0] /= 2
}

export function energySpectrum(x: Float32Array, rate: number): { power: Float64Array; hz: number } {
  const whole = pow2(x.length)
  if (whole <= 1 << 17) {
    const re = new Float64Array(whole), im = new Float64Array(whole)
    re.set(x)
    fft(re, im)
    const power = new Float64Array(whole / 2)
    for (let k = 0; k < whole / 2; k++) power[k] = re[k] * re[k] + im[k] * im[k]
    return { power, hz: rate / whole }
  }
  const n = 1 << 15
  const re = new Float64Array(n), im = new Float64Array(n)
  const power = new Float64Array(n / 2)
  for (let c = 0; c < x.length + n / 2; c += n / 2) {
    framePower(x, c, n, re, im)
    for (let k = 0; k < n / 2; k++) power[k] += re[k]
  }
  return { power, hz: rate / n }
}

export type Coef = readonly [b0: number, b1: number, b2: number, a1: number, a2: number]

export function lowpass(rate: number, hz: number, q = Math.SQRT1_2): Coef {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.49)) / rate
  const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha
  return [(1 - cos) / 2 / a0, (1 - cos) / a0, (1 - cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0]
}

export function highpass(rate: number, hz: number, q = Math.SQRT1_2): Coef {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.49)) / rate
  const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha
  return [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0]
}

const BUTTER4 = [0.5411961, 1.3065630]
export const highpass4 = (rate: number, hz: number): Coef[] => BUTTER4.map((q) => highpass(rate, hz, q))

export function biquad(x: Float32Array, [b0, b1, b2, a1, a2]: Coef): Float32Array {
  const out = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y
    out[i] = y
  }
  return out
}

export const chain = (x: Float32Array, coefs: readonly Coef[]): Float32Array => coefs.reduce(biquad, x)

export function kCoefs(rate: number): Coef[] {
  const shelf = () => {
    const k = Math.tan((Math.PI * 1681.974450955533) / rate)
    const vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416, q = 0.7071752369554196
    const a0 = 1 + k / q + k * k
    return [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0] as const
  }
  const high = () => {
    const k = Math.tan((Math.PI * 38.13547087602444) / rate), q = 0.5003270373238773
    const a0 = 1 + k / q + k * k
    return [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0] as const
  }
  return [shelf(), high()]
}

export const kWeight = (x: Float32Array, rate: number): Float32Array => chain(x, kCoefs(rate))

const TAPS = 8
const PHASES = 4
let kernels: Float64Array[] | null = null

function sincKernels(): Float64Array[] {
  if (kernels) return kernels
  kernels = []
  for (let p = 1; p < PHASES; p++) {
    const h = new Float64Array(TAPS * 2)
    const frac = p / PHASES
    let sum = 0
    for (let k = 0; k < TAPS * 2; k++) {
      const t = k - TAPS + 1 - frac
      const win = 0.5 + 0.5 * Math.cos((Math.PI * t) / TAPS)
      h[k] = (Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * win
      sum += h[k]
    }
    for (let k = 0; k < h.length; k++) h[k] /= sum
    kernels.push(h)
  }
  return kernels
}

export function truePeak(x: Float32Array): number {
  const ks = sincKernels()
  let peak = 0
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i])
    if (a > peak) peak = a
  }
  const gate = peak * 0.5
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) < gate && Math.abs(x[i + 1] ?? 0) < gate) continue
    for (const h of ks) {
      let v = 0
      for (let k = 0; k < TAPS * 2; k++) {
        const j = i + k - TAPS + 1
        if (j >= 0 && j < x.length) v += x[j] * h[k]
      }
      if (v > peak) peak = v
      else if (-v > peak) peak = -v
    }
  }
  return peak
}

export function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Float64Array.from(values).sort()
  if (!sorted.length) return NaN
  const at = Math.min(sorted.length - 1, Math.max(0, p * (sorted.length - 1)))
  const lo = Math.floor(at), hi = Math.ceil(at)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo)
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const midiOf = (hz: number) => 69 + 12 * Math.log2(hz / 440)

export function noteOf(hz: number): { note: string; cents: number; midi: number; pc: number } {
  const exact = midiOf(hz)
  const midi = Math.round(exact)
  const pc = ((midi % 12) + 12) % 12
  return { note: `${NAMES[pc]}${Math.floor(midi / 12) - 1}`, cents: Math.round((exact - midi) * 100), midi, pc }
}

export const pitchClass = (name: string): number => NAMES.indexOf(name.replace('b', '').toUpperCase()) - (name.includes('b') ? 1 : 0)
