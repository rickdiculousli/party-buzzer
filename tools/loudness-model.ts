export const ISO226 = {
  hz: [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500],
  alpha: [0.532, 0.506, 0.48, 0.455, 0.432, 0.409, 0.387, 0.367, 0.349, 0.33, 0.315, 0.301, 0.288, 0.276, 0.267, 0.259, 0.253, 0.25, 0.246, 0.244, 0.243, 0.243, 0.243, 0.242, 0.242, 0.245, 0.254, 0.271, 0.301],
  lu: [-31.6, -27.2, -23, -19.1, -15.9, -13, -10.3, -8.1, -6.2, -4.5, -3.1, -2, -1.1, -0.4, 0, 0.3, 0.5, 0, -2.7, -4.1, -1, 1.7, 2.5, 1.2, -2.1, -7.1, -11.2, -10.7, -3.1],
  tf: [78.5, 68.7, 59.5, 51.1, 44, 37.5, 31.5, 26.5, 22.1, 17.9, 14.4, 11.4, 8.6, 6.2, 4.4, 3, 2.2, 2.4, 3.5, 1.7, -1.3, -4.2, -6, -5.4, -1.5, 6, 12.6, 13.9, 12.3],
} as const

export function iso226(hz: number, phon: number): number {
  const at = (row: readonly number[]) => interpolate(ISO226.hz, row, hz)
  const a = at(ISO226.alpha), lu = at(ISO226.lu), tf = at(ISO226.tf)
  const af = 4.47e-3 * (10 ** (0.025 * phon) - 1.15) + (0.4 * 10 ** ((tf + lu) / 10 - 9)) ** a
  return (10 / a) * Math.log10(af) - lu + 94
}

function interpolate(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]) return ys[0]
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1]
  let i = 1
  while (xs[i] < x) i++
  const t = Math.log(x / xs[i - 1]) / Math.log(xs[i] / xs[i - 1])
  return ys[i - 1] + t * (ys[i] - ys[i - 1])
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
const transferDb = (hz: number) => interpolate(ISO226.hz, ISO226.lu, hz)
const thresholdDb = (hz: number) => (hz > 12500 ? interpolate(EDGE.hz, EDGE.tf, hz) : interpolate(ISO226.hz, ISO226.tf, hz)) + transferDb(hz)
const exponentOf = (hz: number) => interpolate(ISO226.hz, ISO226.alpha, hz)
export const bark = (hz: number) => 13 * Math.atan(0.00076 * hz) + 3.5 * Math.atan((hz / 7500) ** 2)
const ISO_UNIT = 0.4e-9, ISO_1K = 4.47e-3
const THRESHOLD_1K = 10 ** (thresholdDb(1000) / 10)
const BUTTER8 = [0.5098, 0.6013, 0.9, 2.5629]

type View = {
  n: number; factor: number; w: Float64Array; unit: number
  cos: Float64Array; sin: Float64Array; rev: Uint32Array
  from: number; to: number; bandOf: Int16Array; gain: Float64Array
}

type Plan = {
  rate: number; hop: number; high: View; low: View
  bands: number; threshold: Float64Array; exponent: Float64Array
  calibration: number; curve: { db: Float64Array; sone: Float64Array }
}

const plans = new Map<string, Plan>()

function viewOf(rate: number, ms: number, factor: number, loHz: number, hiHz: number, bands: number): View {
  const r = rate / factor
  let n = 1
  while (n < (ms / 1000) * r) n <<= 1
  const w = new Float64Array(n)
  let sum2 = 0
  for (let i = 0; i < n; i++) { w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n); sum2 += w[i] * w[i] }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n)
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((-2 * Math.PI * i) / n); sin[i] = Math.sin((-2 * Math.PI * i) / n) }
  for (let i = 0, bits = Math.log2(n); i < n; i++) {
    let v = 0
    for (let b = 0; b < bits; b++) v |= ((i >> b) & 1) << (bits - 1 - b)
    rev[i] = v
  }
  const from = Math.max(1, Math.ceil((loHz * n) / r)), to = Math.min(n / 2, Math.ceil((hiHz * n) / r))
  const bandOf = new Int16Array(n / 2).fill(-1), gain = new Float64Array(n / 2)
  for (let k = from; k < to; k++) {
    const hz = (k * r) / n
    bandOf[k] = Math.min(bands - 1, Math.floor(bark(hz) / MODEL.barkStep))
    gain[k] = 10 ** (transferDb(hz) / 10)
  }
  return { n, factor, w, unit: (2 / (n * sum2)) * 2 * 10 ** (MODEL.fullScaleSpl / 10), cos, sin, rev, from, to, bandOf, gain }
}

function planFor(rate: number): Plan {
  const key = `${rate}|${JSON.stringify(MODEL)}`
  const cached = plans.get(key)
  if (cached) return cached
  const bands = Math.ceil(bark(Math.min(MODEL.topHz, rate / 2)) / MODEL.barkStep)
  const threshold = new Float64Array(bands), exponent = new Float64Array(bands)
  for (let j = 0; j < bands; j++) {
    let lo = 0, hi = 24000
    for (let it = 0; it < 50; it++) { const m = (lo + hi) / 2; if (bark(m) < (j + 0.5) * MODEL.barkStep) lo = m; else hi = m }
    const hz = Math.max(20, lo)
    threshold[j] = 10 ** (thresholdDb(hz) / 10)
    exponent[j] = exponentOf(hz)
  }
  const factor = MODEL.decimate
  const plan: Plan = {
    rate, hop: factor * Math.max(1, Math.round((MODEL.hopMs / 1000) * rate / factor)),
    high: viewOf(rate, MODEL.windowMs, 1, MODEL.crossHz, MODEL.topHz, bands),
    low: viewOf(rate, MODEL.lowWindowMs, factor, 20, MODEL.crossHz, bands),
    bands, threshold, exponent, calibration: 1, curve: { db: new Float64Array(0), sone: new Float64Array(0) },
  }
  plans.set(key, plan)
  const tone = new Float32Array(Math.round(rate / 2)).map((_, i) => Math.sin((2 * Math.PI * 1000 * i) / rate))
  const band = new Float64Array(bands)
  const work = { re: new Float64Array(plan.high.n), im: new Float64Array(plan.high.n) }
  addFrame(plan.high, tone, tone, tone.length >> 1, work, band)
  const whole = band.reduce((a, b) => a + b, 0) / 10 ** (MODEL.fullScaleSpl / 10)
  for (let j = 0; j < bands; j++) band[j] /= whole * 10 ** (MODEL.fullScaleSpl / 10)
  const at = (db: number) => specific(plan, band.map((v) => v * 10 ** (db / 10)))
  plan.calibration = 1 / at(40)
  const db = new Float64Array(1601), sone = new Float64Array(1601)
  for (let i = 0; i < db.length; i++) { db[i] = -20 + i * 0.1; sone[i] = at(db[i]) * plan.calibration }
  plan.curve = { db, sone }
  return plan
}

function fft(v: View, re: Float64Array, im: Float64Array): void {
  const { n, cos, sin, rev } = v
  for (let i = 1; i < n; i++) {
    const j = rev[i]
    if (i < j) { const r = re[i]; re[i] = re[j]; re[j] = r; const m = im[i]; im[i] = im[j]; im[j] = m }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len
    for (let i = 0; i < n; i += len) for (let k = 0, t = 0; k < half; k++, t += step) {
      const a = i + k, b = a + half
      const tr = re[b] * cos[t] - im[b] * sin[t], ti = re[b] * sin[t] + im[b] * cos[t]
      re[b] = re[a] - tr; im[b] = im[a] - ti
      re[a] += tr; im[a] += ti
    }
  }
}

function addFrame(v: View, left: Float32Array, right: Float32Array, centre: number, work: { re: Float64Array; im: Float64Array }, out: Float64Array): void {
  const { n, w } = v, { re, im } = work
  const stereo = left !== right, from = centre - (n >> 1)
  for (let i = 0; i < n; i++) {
    const j = from + i
    const inside = j >= 0 && j < left.length
    re[i] = inside ? left[j] * w[i] : 0
    im[i] = inside && stereo ? right[j] * w[i] : 0
  }
  fft(v, re, im)
  const unit = stereo ? v.unit / 4 : v.unit
  for (let k = v.from; k < v.to; k++) {
    const m = n - k
    const power = stereo ? re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m] : re[k] * re[k] + im[k] * im[k]
    out[v.bandOf[k]] += power * unit * v.gain[k]
  }
}

function biquad(x: Float32Array, rate: number, hz: number, q: number, backward: boolean): void {
  const w = (2 * Math.PI * hz) / rate, alpha = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + alpha
  const b0 = (1 - c) / 2 / a0, b1 = (1 - c) / a0, a1 = (-2 * c) / a0, a2 = (1 - alpha) / a0
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  const n = x.length
  for (let s = 0; s < n; s++) {
    const i = backward ? n - 1 - s : s
    const v = x[i], y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = v; y2 = y1; y1 = y
    x[i] = y
  }
}

function decimated(x: Float32Array, rate: number, factor: number): Float32Array {
  const y = Float32Array.from(x)
  const hz = (0.4 * rate) / (2 * factor)
  for (const backward of [false, true]) for (const q of BUTTER8) biquad(y, rate, hz, q, backward)
  const out = new Float32Array(Math.ceil(x.length / factor))
  for (let i = 0; i < out.length; i++) out[i] = y[i * factor]
  return out
}

const sharpWeight = (z: number) => (z < 15.8 ? 1 : 0.15 * Math.exp(0.42 * (z - 15.8)) + 0.85)

function specific(p: Plan, internal: Float64Array, sharp?: Float64Array): number {
  const nb = p.bands, step = MODEL.barkStep
  const band = new Float64Array(nb)
  for (let j = 0; j < nb; j++) {
    const a = p.exponent[j]
    const inner = ((ISO_UNIT * internal[j]) ** a - (ISO_UNIT * p.threshold[j]) ** a) / ISO_1K + 1.15
    band[j] = inner > 0 ? inner ** 4 : 0
  }
  const excitation = new Float64Array(nb)
  const down = 10 ** ((-MODEL.lowerSlope * step) / 10)
  let below = 0
  for (let j = nb - 1; j >= 0; j--) { below = below * down + band[j]; excitation[j] = below }
  for (let i = 0; i < nb; i++) {
    const e = band[i]
    if (e <= 0) continue
    const slope = Math.max(MODEL.minUpperSlope, MODEL.upperSlope - MODEL.upperPerDb * 10 * Math.log10(e))
    const r = 10 ** ((-slope * step) / 10)
    let v = e
    for (let j = i + 1; j < nb; j++) {
      v *= r
      if (v < THRESHOLD_1K * 1e-3) break
      excitation[j] += v
    }
  }
  let total = 0, high = 0
  const t = THRESHOLD_1K, a = MODEL.exponent, base = t ** a
  for (let j = 0; j < nb; j++) {
    const e = excitation[j]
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

export function phonOf(sone: number, rate = 48000): number {
  const { db, sone: s } = planFor(rate).curve
  if (sone <= s[0]) return db[0]
  let lo = 0, hi = s.length - 1
  if (sone >= s[hi]) return db[hi]
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] < sone) lo = m; else hi = m }
  return db[lo] + ((sone - s[lo]) / (s[hi] - s[lo])) * (db[hi] - db[lo])
}

export type Loudness = { phon: number; sone: number; atMs: number; heldPhon: number }

export function shortTerm(left: Float32Array, right: Float32Array, rate: number): { hopMs: number; leadMs: number; sone: Float64Array; acum: Float64Array } {
  const p = planFor(rate)
  const { hop, high, low } = p
  const stereo = left !== right
  const reach = (low.n * low.factor) >> 1
  const frames = Math.ceil((left.length + 2 * reach) / hop)
  const cum = new Float64Array(left.length + 1)
  for (let i = 0; i < left.length; i++) cum[i + 1] = cum[i] + (stereo ? (left[i] * left[i] + right[i] * right[i]) / 2 : left[i] * left[i])
  const quiet = 10 ** (MODEL.silentDb / 10) * 2 * reach
  const lowLeft = decimated(left, rate, low.factor), lowRight = stereo ? decimated(right, rate, low.factor) : lowLeft
  const big = { re: new Float64Array(high.n), im: new Float64Array(high.n) }, small = { re: new Float64Array(low.n), im: new Float64Array(low.n) }
  const band = new Float64Array(p.bands)
  const hopMs = (hop / rate) * 1000
  const attack = 1 - Math.exp(-hopMs / MODEL.tauAttackMs), release = 1 - Math.exp(-hopMs / MODEL.tauReleaseMs)
  const out = new Float64Array(frames), acum = new Float64Array(frames), sharp = new Float64Array(1)
  let held = 0
  for (let f = 0; f < frames; f++) {
    const centre = f * hop - reach
    const lo = Math.min(left.length, Math.max(0, centre - reach)), hi = Math.min(left.length, Math.max(0, centre + reach))
    let now = 0
    sharp[0] = 0
    if (cum[hi] - cum[lo] > quiet) {
      band.fill(0)
      addFrame(high, left, right, centre, big, band)
      addFrame(low, lowLeft, lowRight, centre / low.factor, small, band)
      now = specific(p, band, sharp) * p.calibration
    }
    held += (now - held) * (now > held ? attack : release)
    out[f] = held
    acum[f] = sharp[0]
  }
  return { hopMs, leadMs: (reach / rate) * 1000, sone: out, acum }
}

export function loudness(left: Float32Array, right: Float32Array, rate: number): Loudness {
  const p = planFor(rate)
  const { hopMs, sone } = shortTerm(left, right, rate)
  let best = 0, at = 0
  for (let f = 0; f < sone.length; f++) if (sone[f] > best) { best = sone[f]; at = f }
  const reach = (p.low.n * p.low.factor) >> 1
  const middle = Float64Array.from(sone).sort()[sone.length >> 1] ?? 0
  return { phon: Math.round(phonOf(best, rate) * 100) / 100, sone: Math.round(best * 1000) / 1000, atMs: Math.round(at * hopMs - (reach / rate) * 1000), heldPhon: Math.round(phonOf(middle, rate) * 100) / 100 }
}
