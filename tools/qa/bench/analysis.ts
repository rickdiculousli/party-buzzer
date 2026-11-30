import { loudness as phonLoudness } from '../../loudness-model.ts'
import {
  type Pcm, chain, db10, db20, energySpectrum, fft, framePower, hann, highpass4, kWeight, lowpass, mid, midiOf, noteOf,
  percentile, pow2, round, side, truePeak,
} from './dsp.ts'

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
  for (let i = 0; lo * 2 ** (i / perOctave) < hi * 0.999; i++)
    out.push({ lo: lo * 2 ** (i / perOctave), hi: Math.min(hi, lo * 2 ** ((i + 1) / perOctave)) })
  return out
}

export const FINE = logBands(12)
export const THIRDS = logBands(3)

const RESOLUTIONS = [{ below: 110, seconds: 0.085 }, { below: 250, seconds: 0.042 }, { below: 2000, seconds: 0.021 }, { below: Infinity, seconds: 0.0106 }]

export type Stft = { hop: number; frames: number; bands: Layout; power: Float32Array }

export function stft(x: Float32Array, rate: number, bands: Layout, hop = 0.005): Stft {
  const frames = Math.floor(x.length / (hop * rate)) + 1
  const power = new Float32Array(frames * bands.length)
  let from = 0
  for (const res of RESOLUTIONS) {
    const n = pow2(Math.round(res.seconds * rate * 0.99))
    const df = rate / n
    const mine = bands.map((b, i) => ({ ...b, i })).filter((b) => Math.sqrt(b.lo * b.hi) >= from && Math.sqrt(b.lo * b.hi) < res.below)
    from = res.below
    if (!mine.length) continue
    const taps = mine.map((b) => {
      const bins: number[] = [], weights: number[] = []
      for (let k = Math.max(0, Math.floor(b.lo / df - 0.5)); k <= Math.min(n / 2 - 1, Math.ceil(b.hi / df + 0.5)); k++) {
        const overlap = Math.min(b.hi, (k + 0.5) * df) - Math.max(b.lo, (k - 0.5) * df)
        if (overlap > 0) { bins.push(k); weights.push(overlap / df) }
      }
      return { i: b.i, bins, weights }
    })
    const re = new Float64Array(n), im = new Float64Array(n)
    for (let f = 0; f < frames; f++) {
      framePower(x, Math.round(f * hop * rate), n, re, im)
      for (const t of taps) {
        let sum = 0
        for (let j = 0; j < t.bins.length; j++) sum += re[t.bins[j]] * t.weights[j]
        power[f * bands.length + t.i] = sum
      }
    }
  }
  return { hop, frames, bands, power }
}

export function slice(st: Stft, from: number, count: number): Stft {
  const power = new Float32Array(st.frames * count)
  for (let f = 0; f < st.frames; f++)
    power.set(st.power.subarray(f * st.bands.length + from, f * st.bands.length + from + count), f * count)
  return { hop: st.hop, frames: st.frames, bands: st.bands.slice(from, from + count), power }
}

const LUFS = -0.691
const FLOOR_E = 1e-30

function kPower(p: Pcm): Float64Array {
  const kl = kWeight(p.left, p.rate), kr = p.left === p.right ? kl : kWeight(p.right, p.rate)
  const cum = new Float64Array(kl.length + 1)
  for (let i = 0; i < kl.length; i++) cum[i + 1] = cum[i] + (kl[i] * kl[i] + kr[i] * kr[i]) / 2
  return cum
}

function windows(cum: Float64Array, win: number, hop: number, whole = false): number[] {
  const n = cum.length - 1, out: number[] = []
  for (let i = 0; i < Math.max(1, n - win + 1); i += hop) {
    if (whole && i + win > n) break
    out.push((cum[Math.min(n, i + win)] - cum[i]) / win)
  }
  return out
}

export const INTEGRATION = 0.1

function perceivedOf(cum: Float64Array, rate: number): number {
  const a = 1 - Math.exp(-1 / (INTEGRATION * rate))
  let y = 0, best = 0
  for (let i = 1; i < cum.length; i++) {
    y += (cum[i] - cum[i - 1] - y) * a
    if (y > best) best = y
  }
  return LUFS + db10(best)
}

export type Loudness = {
  lufs100: number
  momentary: number
  integrated: number | null
  perceived: number
  exposure: number
  peakDb: number
  truePeakDb: number
  rmsDb: number
  crestDb: number
  phon: number
  sone: number
  phonAtMs: number
}

export function loudness(p: Pcm): Loudness {
  const { rate } = p
  const cum = kPower(p)
  const n = cum.length - 1
  const most = (seconds: number) => LUFS + db10(Math.max(...windows(cum, Math.round(seconds * rate), Math.round(rate / 100)), 0))
  const blocks = windows(cum, Math.round(0.4 * rate), Math.round(0.1 * rate), true).filter((b) => LUFS + db10(b) > -70)
  let integrated: number | null = null
  if (blocks.length) {
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
    const gate = LUFS + db10(mean(blocks)) - 10
    const kept = blocks.filter((b) => LUFS + db10(b) > gate)
    integrated = LUFS + db10(mean(kept.length ? kept : blocks))
  }
  let peak = 0, sum = 0, loud = 0
  for (const ch of p.left === p.right ? [p.left] : [p.left, p.right]) for (let i = 0; i < ch.length; i++) {
    const a = Math.abs(ch[i])
    if (a > peak) peak = a
  }
  const m = mid(p)
  for (let i = 0; i < m.length; i++) if (Math.abs(m[i]) > peak * 0.001) { sum += m[i] * m[i]; loud++ }
  const rms = Math.sqrt(sum / Math.max(1, loud))
  const tp = Math.max(truePeak(p.left), p.left === p.right ? 0 : truePeak(p.right))
  return {
    lufs100: round(most(0.1)),
    momentary: round(most(0.4)),
    integrated: integrated === null ? null : round(integrated),
    perceived: round(perceivedOf(cum, rate)),
    exposure: round(LUFS + db10(cum[n] / rate)),
    peakDb: round(db20(peak)),
    truePeakDb: round(db20(tp)),
    rmsDb: round(db20(rms)),
    crestDb: round(db20(peak) - db20(rms)),
    ...heard(p),
  }
}

export function heard(p: Pcm, gainDb = 0): { phon: number; sone: number; phonAtMs: number } {
  const g = 10 ** (gainDb / 20)
  const scale = (x: Float32Array) => (g === 1 ? x : Float32Array.from(x, (v) => v * g))
  const left = scale(p.left), right = p.left === p.right ? left : scale(p.right)
  const l = phonLoudness(left, right, p.rate)
  return { phon: round(l.phon, 1), sone: round(l.sone, 2), phonAtMs: l.atMs }
}

export type Envelope = { hop: number; rms: Float32Array; peak: number }

export function envelope(x: Float32Array, rate: number, hopMs = 1, winMs = 4): Envelope {
  const hop = Math.max(1, Math.round((hopMs * rate) / 1000)), win = Math.max(1, Math.round((winMs * rate) / 1000))
  const cum = new Float64Array(x.length + 1)
  for (let i = 0; i < x.length; i++) cum[i + 1] = cum[i] + x[i] * x[i]
  const rms = new Float32Array(Math.ceil(x.length / hop))
  let peak = 0
  for (let i = 0; i < rms.length; i++) {
    const a = Math.max(0, i * hop - (win >> 1)), b = Math.min(x.length, a + win)
    rms[i] = Math.sqrt((cum[b] - cum[a]) / win)
    if (rms[i] > peak) peak = rms[i]
  }
  return { hop: hop / rate, rms, peak }
}

export type Onset = { ms: number; strength: number; db: number }

export function onsets(thirds: Stft, minDb = 6, gapMs = 40): Onset[] {
  const nb = thirds.bands.length, lag = Math.max(1, Math.round(0.015 / thirds.hop))
  let top = 0
  for (const v of thirds.power) if (v > top) top = v
  if (top <= 0) return []
  const floor = top * 1e-6
  const level = new Float64Array(thirds.frames), strength = new Float64Array(thirds.frames)
  let loudest = 0
  for (let f = 0; f < thirds.frames; f++) {
    let total = 0, rise = 0
    for (let b = 0; b < nb; b++) total += thirds.power[f * nb + b]
    level[f] = total
    if (total > loudest) loudest = total
    for (let b = 0; b < nb; b++) {
      const now = thirds.power[f * nb + b]
      const was = f >= lag ? thirds.power[(f - lag) * nb + b] : 0
      if (now > was && now > floor) rise += (now / (total || 1)) * (db10(Math.max(now, floor)) - db10(Math.max(was, floor)))
    }
    strength[f] = rise
  }
  const near = Math.max(1, Math.round(gapMs / 1000 / thirds.hop))
  const out: Onset[] = []
  for (let f = 0; f < thirds.frames; f++) {
    if (strength[f] < minDb) continue
    let isPeak = true
    for (let g = Math.max(0, f - near); g <= Math.min(thirds.frames - 1, f + near) && isPeak; g++)
      if (strength[g] > strength[f] || (strength[g] === strength[f] && g < f)) isPeak = false
    const after = Math.max(...level.subarray(f, Math.min(thirds.frames, f + 2 * lag + 1)))
    if (!isPeak || after < loudest * 1e-3) continue
    out.push({ ms: round(f * thirds.hop * 1000, 0), strength: round(strength[f], 1), db: round(db10(after), 1) })
  }
  return out
}

export type Anatomy = {
  onsetMs: number
  preRollMs: number
  durationMs: number
  riseMs: number
  toPeakMs: number
  punchDb: number
  transientCrestDb: number
  headHfShare: number
  burstDb: number
  bodyMs: number
  bodyEndMs: number
  tailMs: number
  decay20Ms: number | null
  decay40Ms: number | null
  t60Ms: number | null
  events: number
  eventsMs: number[]
}

export function schroederT60(x: Float32Array, rate: number, from: number): number | null {
  const n = x.length - from
  if (n < rate / 200) return null
  const rest = new Float64Array(n + 1)
  for (let i = n - 1; i >= 0; i--) rest[i] = rest[i + 1] + x[from + i] * x[from + i]
  if (rest[0] <= 0) return null
  const cross = (dbDown: number) => {
    const target = rest[0] * 10 ** (-dbDown / 10)
    for (let i = 0; i < n; i++) if (rest[i] <= target) return i
    return -1
  }
  const a = cross(5)
  for (const down of [25, 15]) {
    const b = cross(down)
    if (a >= 0 && b > a && b < n - rate / 500) return ((b - a) / rate) * (60 / (down - 5)) * 1000
  }
  return null
}

export function anatomy(x: Float32Array, rate: number, bands: Stft, events: Onset[], triggerMs = 0): Anatomy {
  const env = envelope(x, rate)
  const ms = (i: number) => i * env.hop * 1000
  const e = env.rms, peak = env.peak
  const none: Anatomy = {
    onsetMs: 0, preRollMs: 0, durationMs: 0, riseMs: 0, toPeakMs: 0, punchDb: 0, transientCrestDb: 0, headHfShare: 0, burstDb: 0,
    bodyMs: 0, bodyEndMs: 0, tailMs: 0, decay20Ms: null, decay40Ms: null, t60Ms: null, events: 0, eventsMs: [],
  }
  if (peak < 1e-5) return none
  const onset = e.findIndex((v) => v >= peak * 0.01)
  const end = e.findLastIndex((v) => v >= peak * 0.001)
  let top = onset
  for (let i = onset; i <= end; i++) {
    if (e[i] > e[top]) top = i
    else if (e[i] < e[top] * 0.708 && i - top > 3) break
  }
  let amp = 0
  const s0 = Math.max(0, Math.round((onset - 4) * env.hop * rate)), s1 = Math.min(x.length, Math.round((top + 3) * env.hop * rate))
  for (let i = s0; i < s1; i++) if (Math.abs(x[i]) > amp) amp = Math.abs(x[i])
  let t10 = -1, t90 = -1
  for (let i = s0; i < s1 && t90 < 0; i++) {
    if (t10 < 0 && Math.abs(x[i]) >= amp * 0.1) t10 = i
    if (Math.abs(x[i]) >= amp * 0.9) t90 = i
  }
  let high = top
  for (let i = onset; i <= end; i++) if (e[i] > e[high]) high = i

  const at = (fromMs: number, toMs: number) => {
    const a = Math.max(0, Math.round(((ms(onset) + fromMs) / 1000) * rate)), b = Math.min(x.length, Math.round(((ms(onset) + toMs) / 1000) * rate))
    let sum = 0, most = 0
    for (let i = a; i < b; i++) { sum += x[i] * x[i]; if (Math.abs(x[i]) > most) most = Math.abs(x[i]) }
    return { rms: Math.sqrt(sum / Math.max(1, b - a)), peak: most, n: b - a }
  }
  const head = at(-2, 20), after = at(20, 120), first = at(-2, 30)
  const whole = at(-2, ms(end) - ms(onset))
  const punchDb = db20(head.peak) - db20(ms(end - onset) >= 60 && after.rms > peak * 0.001 ? after.rms : whole.rms)

  const nb = bands.bands.length
  const share = (fromMs: number, toMs: number) => {
    let hf = 0, all = 0
    const a = Math.max(0, Math.round((ms(onset) + fromMs) / 1000 / bands.hop)), b = Math.min(bands.frames, Math.round((ms(onset) + toMs) / 1000 / bands.hop) + 1)
    for (let f = a; f < b; f++) for (let k = 0; k < nb; k++) {
      const v = bands.power[f * nb + k]
      all += v
      if (bands.bands[k].lo >= 2000) hf += v
    }
    return all > 0 ? hf / all : 0
  }
  const headHf = share(0, 15), restHf = share(30, ms(end) - ms(onset))

  const bodyEnd = e.findLastIndex((v) => v >= peak * 0.316)
  let body = 0
  for (let i = onset; i <= end; i++) if (e[i] >= peak * 0.316) body++
  const last20 = e.findLastIndex((v) => v >= peak * 0.1)
  const last40 = e.findLastIndex((v) => v >= peak * 0.01)
  const cut = e.length - 1 - last40 < 3
  const t60 = schroederT60(x, rate, Math.round(bodyEnd * env.hop * rate))

  return {
    onsetMs: round(ms(onset), 0),
    preRollMs: round(ms(onset) - triggerMs, 0),
    durationMs: round(ms(end - onset + 1), 0),
    riseMs: round(t10 >= 0 && t90 >= t10 ? ((t90 - t10) / rate) * 1000 : 0, 1),
    toPeakMs: round(ms(high - onset), 0),
    punchDb: round(punchDb, 1),
    transientCrestDb: round(db20(first.peak) - db20(first.rms), 1),
    headHfShare: round(headHf, 3),
    burstDb: round(Math.max(-40, Math.min(40, db10(Math.max(headHf, 1e-4)) - db10(Math.max(restHf, 1e-4)))), 1),
    bodyMs: round(body * env.hop * 1000, 0),
    bodyEndMs: round(ms(bodyEnd), 0),
    tailMs: round(ms(end - bodyEnd), 0),
    decay20Ms: round(ms(last20 - high), 0),
    decay40Ms: cut ? null : round(ms(last40 - high), 0),
    t60Ms: t60 === null ? null : round(t60, 0),
    events: events.length,
    eventsMs: events.map((o) => Math.max(o.ms, round(ms(onset), 0))),
  }
}

export type Partial = { hz: number; db: number; note: string; cents: number }

export function partials(power: Float64Array, hz: number, most = 8, floorDb = -40): Partial[] {
  const per = Math.max(1, Math.round(6 / hz)), width = hz * per
  const coarse = new Float64Array(Math.floor(power.length / per))
  for (let i = 0; i < coarse.length * per; i++) coarse[Math.floor(i / per)] += power[i]
  const smooth = Math.max(1, Math.round(12 / width)), gap = Math.max(2, Math.round(40 / width))
  const sums = new Float64Array(coarse.length)
  let acc = 0
  for (let i = 0; i < coarse.length + smooth; i++) {
    if (i < coarse.length) acc += coarse[i]
    if (i - 2 * smooth - 1 >= 0) acc -= coarse[i - 2 * smooth - 1]
    if (i - smooth >= 0) sums[i - smooth] = acc
  }
  let top = 1e-30
  for (let i = Math.ceil(20 / width); i < sums.length; i++) if (sums[i] > top) top = sums[i]
  const found: Partial[] = []
  for (let i = Math.max(gap, Math.ceil(20 / width)); i < sums.length - gap; i++) {
    if (sums[i] <= top * 10 ** (floorDb / 10)) continue
    let isPeak = true
    for (let j = i - gap; j <= i + gap && isPeak; j++) if (sums[j] > sums[i] || (sums[j] === sums[i] && j < i)) isPeak = false
    if (!isPeak) continue
    const centre = (i + 0.5) * width, reach = Math.min(15, centre * 0.08)
    let e = 0, ef = 0
    for (let k = Math.max(1, Math.floor((centre - reach) / hz)); k <= Math.min(power.length - 1, Math.ceil((centre + reach) / hz)); k++) {
      e += power[k]
      ef += power[k] * k * hz
    }
    const f = e > 0 ? ef / e : centre
    const n = noteOf(f)
    found.push({ hz: round(f, 1), db: round(db10(sums[i] / top), 1), note: n.note, cents: n.cents })
  }
  return found.sort((a, b) => b.db - a.db).slice(0, most).sort((a, b) => a.hz - b.hz)
}

export function harmonicity(found: Partial[]): { fundamentalHz: number | null; harmonicShare: number; inharmonicity: number } {
  const strong = found.filter((p) => p.db >= -30)
  if (!strong.length) return { fundamentalHz: null, harmonicShare: 0, inharmonicity: 0 }
  const lin = (p: Partial) => 10 ** (p.db / 10)
  const total = strong.reduce((a, p) => a + lin(p), 0)
  let best = { f0: strong[0].hz, score: -1 }
  const candidates = strong.flatMap((p) => [1, 2, 3, 4].map((k) => p.hz / k)).filter((f) => f >= 30).sort((a, b) => b - a)
  const explained = (f0: number) => strong.reduce((a, p) => {
    const n = Math.round(p.hz / f0)
    if (n < 1 || n > 16) return a
    const cents = Math.abs(1200 * Math.log2(p.hz / (n * f0)))
    return cents > 35 ? a : a + lin(p) * (1 - cents / 70)
  }, 0)
  for (const f0 of candidates) {
    const score = explained(f0)
    if (score > best.score * 1.05 + 1e-12) best = { f0, score }
  }
  const share = Math.min(1, best.score / total)
  return { fundamentalHz: round(best.f0, 1), harmonicShare: round(share, 3), inharmonicity: round(1 - share, 3) }
}

function agreement(x: Float32Array, n: number): number {
  const hop = n >> 3
  const { w } = hann(n)
  let re = new Float64Array(n), im = new Float64Array(n), pre = new Float64Array(n), pim = new Float64Array(n)
  const frames: { e: number; good: number }[] = []
  const turn = (2 * Math.PI * hop) / n
  for (let c = 0, first = true; c < x.length + n / 2; c += hop, first = false) {
    for (let i = 0; i < n; i++) {
      const j = c - n / 2 + i
      re[i] = j >= 0 && j < x.length ? x[j] * w[i] : 0
      im[i] = 0
    }
    fft(re, im)
    if (!first) {
      const at = (k: number) => {
        let d = Math.atan2(im[k], re[k]) - Math.atan2(pim[k], pre[k]) - turn * k
        d -= 2 * Math.PI * Math.round(d / (2 * Math.PI))
        return k + d / turn
      }
      let e = 0, good = 0
      let left = re[1] * re[1] + im[1] * im[1], here = re[2] * re[2] + im[2] * im[2]
      for (let k = 2; k < n / 2 - 2; k++) {
        const right = re[k + 1] * re[k + 1] + im[k + 1] * im[k + 1]
        e += here
        if (here >= left && here >= right && here > 0) {
          const f = at(k)
          if (Math.abs(f - k) < 1.5 && Math.abs(f - at(left > right ? k - 1 : k + 1)) < 0.15) good += left + here + right
        }
        left = here
        here = right
      }
      frames.push({ e, good: Math.min(good, e) })
    }
    const sr = pre, si = pim
    pre = re; pim = im; re = sr; im = si
  }
  const top = Math.max(0, ...frames.map((f) => f.e))
  let e = 0, good = 0
  for (const f of frames) if (f.e >= top * 1e-3) { e += f.e; good += f.good }
  return e > 0 ? good / e : 0
}

export function tonality(x: Float32Array, rate: number): number {
  const head = x.subarray(0, Math.min(x.length, 8 * rate))
  return round(Math.max(...[0.005, 0.01, 0.02, 0.04, 0.08, 0.16].map((seconds) => agreement(head, pow2(Math.round(seconds * rate))))), 3)
}

export type Spectrum = {
  share: Record<BandName, number>
  db: Record<BandName, number>
  weightDb: number
  occupied: number
  tiltDbPerOct: number
  centroidHz: number
  centroidStartHz: number
  centroidEndHz: number
  centroidMoveOct: number
  centroidRangeOct: number
  harshDb: number
  mudDb: number
  flatness: number
  tonality: number
  partials: Partial[]
  fundamentalHz: number | null
  harmonicShare: number
  inharmonicity: number
}

function bandEnergy(power: Float64Array, hz: number, lo: number, hi: number): number {
  let sum = 0
  for (let k = Math.max(1, Math.ceil(lo / hz)); k < Math.min(power.length, Math.ceil(hi / hz)); k++) sum += power[k]
  return sum
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function flatnessOf(power: Float64Array, hz: number): number {
  let logSum = 0, linSum = 0, count = 0
  for (let k = Math.max(1, Math.ceil(100 / hz)); k <= Math.min(power.length - 1, Math.floor(8000 / hz)); k++) {
    logSum += Math.log(power[k] + 1e-30)
    linSum += power[k]
    count++
  }
  return count && linSum > 0 ? Math.exp(logSum / count) / (linSum / count) : 0
}

export function spectrum(x: Float32Array, rate: number, fine: Stft): Spectrum {
  const { power, hz } = energySpectrum(x, rate)
  const total = bandEnergy(power, hz, 20, 20000) || FLOOR_E
  const share = Object.fromEntries(BANDS.map((b) => [b.name, round(bandEnergy(power, hz, b.lo, b.hi) / total, 4)])) as Record<BandName, number>
  const top = Math.max(...Object.values(share))
  const thirds = THIRDS.map((b) => ({ centre: Math.sqrt(b.lo * b.hi), e: bandEnergy(power, hz, b.lo, b.hi) }))
  const loudest = Math.max(...thirds.map((t) => t.e), FLOOR_E)
  const fit = thirds.filter((t) => t.centre >= 50 && t.centre <= 12500 && t.e >= loudest * 1e-4)
  let tilt = 0
  if (fit.length >= 3) {
    const xs = fit.map((t) => Math.log2(t.centre)), ys = fit.map((t) => db10(t.e))
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length
    tilt = xs.reduce((a, v, i) => a + (v - mx) * (ys[i] - my), 0) / (xs.reduce((a, v) => a + (v - mx) ** 2, 0) || 1)
  }
  let weighted = 0
  for (let k = Math.max(1, Math.ceil(20 / hz)); k < Math.min(power.length, Math.ceil(20000 / hz)); k++) weighted += power[k] * k * hz
  const nb = fine.bands.length
  const tracks: number[] = []
  let most = 0
  const energies = new Float64Array(fine.frames)
  for (let f = 0; f < fine.frames; f++) {
    for (let b = 0; b < nb; b++) energies[f] += fine.power[f * nb + b]
    if (energies[f] > most) most = energies[f]
  }
  for (let f = 0; f < fine.frames; f++) {
    if (energies[f] < most * 1e-3 || most <= 0) continue
    let c = 0
    for (let b = 0; b < nb; b++) c += fine.power[f * nb + b] * Math.log2(Math.sqrt(fine.bands[b].lo * fine.bands[b].hi))
    tracks.push(c / energies[f])
  }
  const fifth = Math.max(1, Math.round(tracks.length / 5))
  const median = (v: number[]) => (v.length ? percentile(v, 0.5) : Math.log2(weighted / total || 1))
  const start = median(tracks.slice(0, fifth)), finish = median(tracks.slice(-fifth))
  const peakBand = Math.max(...thirds.filter((t) => t.centre >= 1900 && t.centre <= 5200).map((t) => t.e))
  const neighbours = thirds.filter((t) => (t.centre >= 600 && t.centre < 1900) || (t.centre > 5200 && t.centre <= 10500))
  const around = neighbours.reduce((a, t) => a + t.e, 0) / neighbours.length
  const mud = bandEnergy(power, hz, 200, 500) / Math.log2(2.5)
  const beside = (bandEnergy(power, hz, 60, 200) + bandEnergy(power, hz, 500, 2000)) / (Math.log2(200 / 60) + 2)
  const found = partials(power, hz)
  return {
    share,
    db: Object.fromEntries(BANDS.map((b) => [b.name, round(Math.max(-80, db10(share[b.name])), 1)])) as Record<BandName, number>,
    weightDb: round(Math.max(-80, db10(bandEnergy(power, hz, 20, 120) / total)), 1),
    occupied: BANDS.filter((b) => share[b.name] >= top * 10 ** -1.8).length,
    tiltDbPerOct: round(tilt, 2),
    centroidHz: round(weighted / total, 0),
    centroidStartHz: round(2 ** start, 0),
    centroidEndHz: round(2 ** finish, 0),
    centroidMoveOct: round(finish - start, 2),
    centroidRangeOct: round(tracks.length ? percentile(tracks, 0.95) - percentile(tracks, 0.05) : 0, 2),
    harshDb: round(clamp(db10(Math.max(peakBand, total * 1e-8)) - db10(Math.max(around, total * 1e-8)), -40, 40), 1),
    mudDb: round(clamp(db10(Math.max(mud, total * 1e-8)) - db10(Math.max(beside, total * 1e-8)), -40, 40), 1),
    flatness: round(flatnessOf(power, hz), 3),
    tonality: tonality(x, rate),
    partials: found,
    ...harmonicity(found),
  }
}

function peakBin(power: Float64Array, k: number): number {
  const a = Math.log(power[k - 1] + 1e-30), b = Math.log(power[k] + 1e-30), c = Math.log(power[k + 1] + 1e-30)
  return k + (a - 2 * b + c === 0 ? 0 : clamp((0.5 * (a - c)) / (a - 2 * b + c), -0.5, 0.5))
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
  const n = pow2(Math.round(0.04 * rate)), df = rate / n
  const re = new Float64Array(n), im = new Float64Array(n)
  const frames = Math.floor(x.length / (hop * rate)) + 1
  const pitch = new Float64Array(frames).fill(NaN), energy = new Float64Array(frames)
  const lo = Math.ceil(50 / df), hi = Math.min(n / 2 - 2, Math.floor(6000 / df))
  for (let f = 0; f < frames; f++) {
    framePower(x, Math.round(f * hop * rate), n, re, im)
    let total = 0, k = lo
    for (let i = 1; i < n / 2; i++) total += re[i]
    for (let i = lo; i <= hi; i++) if (re[i] > re[k]) k = i
    energy[f] = total
    const held = f > 0 ? pitch[f - 1] : NaN
    if (!Number.isNaN(held)) {
      const centre = (440 * 2 ** ((held - 69) / 12)) / df
      let near = Math.max(lo, Math.floor(centre / 1.06))
      for (let i = near; i <= Math.min(hi, Math.ceil(centre * 1.06)); i++) if (re[i] > re[near]) near = i
      if (re[near] >= re[k] * 0.5) k = near
    }
    const lobe = re[k - 2] + re[k - 1] + re[k] + re[k + 1] + re[k + 2]
    if (total <= 0 || lobe < total * 0.25 || k <= lo) continue
    pitch[f] = midiOf(peakBin(re, k) * df)
  }
  const top = Math.max(...energy, 0)
  const starts = new Set(events.map((o) => Math.round(o.ms / 1000 / hop)))
  const runs: number[][] = []
  let run: number[] = []
  const close = () => { if (run.length >= 5) runs.push(run); run = [] }
  for (let f = 0; f < frames; f++) {
    const ok = !Number.isNaN(pitch[f]) && energy[f] >= top * 1e-3
    if (!ok) { close(); continue }
    const prev = run.at(-1)
    if (prev !== undefined && (Math.abs(pitch[f] - pitch[prev]) > 1 || (starts.has(f) && run.length >= 8))) close()
    run.push(f)
  }
  close()
  const med = (fs: number[]) => percentile(fs.map((f) => pitch[f]), 0.5)
  const notes = runs.map((r): Note => {
    const edge = Math.min(3, r.length)
    let e = 0, weighted = 0, loud = 0
    for (const f of r) { e += energy[f]; weighted += energy[f] * pitch[f]; if (energy[f] > loud) loud = energy[f] }
    return {
      ms: round(r[0] * hop * 1000, 0),
      lengthMs: round(r.length * hop * 1000, 0),
      midi: round(weighted / e, 2),
      startMidi: round(med(r.slice(0, edge)), 2),
      endMidi: round(med(r.slice(-edge)), 2),
      db: round(db10(loud), 1),
    }
  }).filter((note) => note.db >= db10(top) - 24)
  const first = notes[0], last = notes.at(-1)
  let e = 0, weighted = 0
  for (const note of notes) { const w = 10 ** (note.db / 10) * note.lengthMs; e += w; weighted += w * note.midi }
  return {
    notes,
    intervals: notes.slice(1).map((note, i) => round(note.midi - notes[i].midi, 1)),
    ioisMs: notes.slice(1).map((note, i) => note.ms - notes[i].ms),
    contour: first && last ? round(last.endMidi - first.startMidi, 1) : 0,
    lastGlide: last ? round(last.endMidi - last.startMidi, 1) : 0,
    firstMidi: first?.startMidi ?? null,
    lastMidi: last?.endMidi ?? null,
    pitchMidi: e > 0 ? round(weighted / e, 2) : null,
  }
}

export type Roughness = { value: number | null; steadyMs: number; worst: string | null }

export const ROUGH = { seconds: 0.34, hopSeconds: 0.04, loHz: 40, hiHz: 6000, minApartHz: 8, framesDb: 20, prominenceDb: 15, partialsDb: 40, lobe: 3, steady: 0.5, most: 40 }

export function dissonance(f1: number, f2: number): number {
  const apart = (0.24 / (0.021 * Math.min(f1, f2) + 19)) * Math.abs(f1 - f2)
  return Math.exp(-3.5 * apart) - Math.exp(-5.75 * apart)
}

export function aWeight(hz: number): number {
  const f2 = hz * hz
  const ra = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2))
  return ra * ra * 1.585
}

export function roughness(x: Float32Array, rate: number): Roughness {
  const n = pow2(Math.round(ROUGH.seconds * rate)), df = rate / n, hop = Math.round(ROUGH.hopSeconds * rate)
  const head = x.subarray(0, Math.min(x.length, 8 * rate))
  const re = new Float64Array(n), im = new Float64Array(n)
  const lo = Math.max(4, Math.ceil(ROUGH.loHz / df)), hi = Math.min(n / 2 - 5, Math.floor(ROUGH.hiHz / df))
  const prominent = 10 ** (ROUGH.prominenceDb / 10)
  type Frame = { e: number; share: number; rough: number; worst: { lo: number; hi: number; d: number } | null }
  const frames: Frame[] = []
  for (let c = 0; c < head.length + hop; c += hop) {
    framePower(head, c, n, re, im)
    let e = 0, peak = 0
    for (let k = 1; k < n / 2; k++) e += re[k]
    for (let k = lo; k <= hi; k++) if (re[k] > peak) peak = re[k]
    if (e <= 0) continue
    const floor = peak * 10 ** (-ROUGH.partialsDb / 10)
    const found: { hz: number; e: number; amp: number }[] = []
    for (let k = lo; k <= hi; k++) {
      const v = re[k]
      if (v < floor || v < re[k - 1] || v < re[k + 1] || v < re[k - 2] || v < re[k + 2]) continue
      const reach = Math.max(10, Math.round(k * 0.1))
      const around = Array.from(re.subarray(k - reach, Math.min(n / 2, k + reach + 1))).sort((a, b) => a - b)
      if (v < around[around.length >> 1] * prominent) continue
      let lobe = 0
      for (let j = k - ROUGH.lobe; j <= k + ROUGH.lobe; j++) lobe += re[j]
      const hz = peakBin(re, k) * df
      found.push({ hz, e: lobe, amp: Math.sqrt(lobe * aWeight(hz)) })
    }
    const kept = found.sort((a, b) => b.e - a.e).slice(0, ROUGH.most)
    let pitched = 0, heard = 0, rough = 0
    let worst: Frame['worst'] = null
    for (let i = 0; i < kept.length; i++) {
      const p = kept[i]
      pitched += p.e
      heard += p.amp * p.amp
      for (const q of kept.slice(i + 1)) {
        if (Math.abs(p.hz - q.hz) < ROUGH.minApartHz) continue
        const low = Math.min(p.amp, q.amp)
        const d = p.amp * q.amp * ((2 * low) / (p.amp + q.amp)) ** 3.11 * dissonance(p.hz, q.hz)
        rough += d
        if (!worst || d > worst.d) worst = { lo: Math.min(p.hz, q.hz), hi: Math.max(p.hz, q.hz), d }
      }
    }
    frames.push({ e, share: Math.min(1, pitched / e), rough: heard > 0 ? rough / heard : 0, worst: worst && heard > 0 ? { ...worst, d: worst.d / heard } : null })
  }
  const loudest = Math.max(0, ...frames.map((f) => f.e))
  const steady = frames.filter((f) => f.e >= loudest * 10 ** (-ROUGH.framesDb / 10) && f.share >= ROUGH.steady)
  if (!steady.length) return { value: null, steadyMs: 0, worst: null }
  let weights = 0, sum = 0
  let worst: Frame['worst'] = null, most = 0
  for (const f of steady) {
    weights += f.e * f.share
    sum += f.e * f.share * f.rough
    if (f.worst && f.worst.d * f.e > most) { most = f.worst.d * f.e; worst = f.worst }
  }
  const name = (hz: number) => { const p = noteOf(hz); return `${p.note}${p.cents >= 0 ? '+' : ''}${p.cents}c` }
  return { value: round(sum / weights, 4), steadyMs: steady.length * ROUGH.hopSeconds * 1000, worst: worst ? `${name(worst.lo)} against ${name(worst.hi)}` : null }
}

export type Stereo = { widthDb: number; width: number; correlation: number; monoLossDb: number; balanceDb: number }

export function stereo(p: Pcm): Stereo {
  if (p.left === p.right) return { widthDb: -80, width: 0, correlation: 1, monoLossDb: 0, balanceDb: 0 }
  const m = mid(p), s = side(p)
  let em = 0, es = 0, ll = 0, rr = 0, lr = 0
  for (let i = 0; i < m.length; i++) {
    em += m[i] * m[i]; es += s[i] * s[i]
    ll += p.left[i] * p.left[i]; rr += p.right[i] * p.right[i]; lr += p.left[i] * p.right[i]
  }
  const km = kWeight(m, p.rate), kl = kWeight(p.left, p.rate), kr = kWeight(p.right, p.rate)
  let fold = 0, both = 0
  for (let i = 0; i < km.length; i++) { fold += km[i] * km[i]; both += (kl[i] * kl[i] + kr[i] * kr[i]) / 2 }
  return {
    widthDb: round(clamp(db10(es / (em || FLOOR_E)), -80, 20), 1),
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

export function implied(x: Float32Array, rate: number, cutoff: number): number | null {
  const n = pow2(Math.round(0.16 * rate)), df = rate / n
  const re = new Float64Array(n), im = new Float64Array(n)
  const frames: { e: number; p: Float64Array }[] = []
  for (let c = 0; c < x.length + n / 2; c += n / 2) {
    framePower(x, c, n, re, im)
    let e = 0
    for (let k = 1; k < n / 2; k++) e += re[k]
    frames.push({ e, p: re.slice(0, n / 2) })
  }
  const top = Math.max(0, ...frames.map((f) => f.e))
  const lobe = (p: Float64Array, k: number) => p[k - 1] + p[k] + p[k + 1]
  let low = 0, harm = 0
  for (const { e, p } of frames) {
    if (e < top * 1e-3 || top <= 0) continue
    const a = Math.max(3, Math.ceil(30 / df)), b = Math.floor(Math.min(cutoff, 250) / df)
    let below = 0, k0 = a
    for (let k = a; k <= Math.floor(cutoff / df); k++) below += p[k]
    if (below < e * 0.05) continue
    for (let k = a; k <= b; k++) if (p[k] > p[k0]) k0 = k
    if (lobe(p, k0) < below * 0.2 || p[k0] < p[k0 - 1] || p[k0] < p[k0 + 1]) continue
    const f0 = peakBin(p, k0)
    low += lobe(p, k0)
    const found = new Float64Array(12)
    for (let h = 2; h <= 10; h++) {
      const centre = h * f0, slack = 0.1 + centre * 0.006
      if (centre * df < cutoff || centre >= n / 2 - 3) continue
      let km = Math.floor(centre - slack)
      for (let k = km; k <= Math.ceil(centre + slack); k++) if (p[k] > p[km]) km = k
      if (p[km] <= p[km - 1] || p[km] <= p[km + 1] || Math.abs(peakBin(p, km) - centre) > slack) continue
      const span = p.slice(Math.floor(centre * 0.8), Math.min(n / 2, Math.ceil(centre * 1.25)))
      if (p[km] >= 4 * percentile(span, 0.5)) found[h] = lobe(p, km)
    }
    const common = (x: number, y: number): number => (y ? common(y, x % y) : x)
    if (found.reduce((g, e, h) => (e > 0 ? common(g, h) : g), 0) === 1) for (const e of found) harm += e
  }
  return low > 0 ? round(Math.max(-60, db10(harm / low)), 1) : null
}

export function translation(p: Pcm): Record<Speaker, Translated> {
  const m = mid(p)
  const before = perceivedOf(kPower(p), p.rate)
  const { power, hz } = energySpectrum(m, p.rate)
  const total = bandEnergy(power, hz, 20, 20000) || FLOOR_E
  const lows = bandEnergy(power, hz, 20, 250)
  return Object.fromEntries((Object.keys(SPEAKERS) as Speaker[]).map((name) => {
    const spk = SPEAKERS[name]
    const lost = perceivedOf(kPower(through(p, spk)), p.rate) - before
    const gone = bandEnergy(power, hz, 20, spk.from)
    const hint = implied(m, p.rate, spk.from)
    const weight: Weight = lows < total * 0.05 ? 'none'
      : bandEnergy(power, hz, spk.from, 250) >= lows * 0.5 ? 'kept'
      : hint !== null && hint >= -12 ? 'implied' : 'lost'
    return [name, { lostDb: round(lost, 1), lowShare: round(gone / total, 3), impliedDb: hint, weight }]
  })) as Record<Speaker, Translated>
}

export type Masking = { marginDb: Record<BandName, number>; realBands: number; audibleBands: number; bestDb: number; worstDb: number; main: BandName; mainDb: number }

export const REAL_SHARE = 0.05

function smoothed(st: Stft, seconds: number): Float64Array[] {
  const nb = st.bands.length, span = Math.max(1, Math.round(seconds / st.hop))
  return Array.from({ length: nb }, (_, b) => {
    const out = new Float64Array(Math.max(1, st.frames - span + 1))
    let acc = 0
    for (let f = 0; f < st.frames; f++) {
      acc += st.power[f * nb + b]
      if (f >= span) acc -= st.power[(f - span) * nb + b]
      if (f >= span - 1) out[f - span + 1] = acc / span
    }
    if (st.frames < span) out[0] = acc / span
    return out
  })
}

export function masking(cue: Pcm, bed: Pcm, duckDb = 0, together = false, beforeMs = 0): Masking {
  const a = smoothed(stft(mid(cue), cue.rate, BANDS, 0.01), 0.1)
  const b = smoothed(stft(mid(bed), bed.rate, BANDS, 0.01), 0.1)
  const cueDb = a.map((v) => db10(Math.max(...v)))
  const back = Math.round(beforeMs / 10)
  const at = (v: Float64Array, i: number) => {
    const k = Math.min(v.length - 1, a[i].indexOf(Math.max(...a[i])))
    return Math.max(...v.subarray(Math.max(0, k - back), k + 1))
  }
  const bedDb = b.map((v, i) => db10(together ? at(v, i) : percentile(v, 0.9)) + duckDb)
  const top = Math.max(...cueDb)
  const margin = cueDb.map((v, i) => clamp(v - bedDb[i], -60, 60))
  const heard = margin.filter((_, i) => cueDb[i] >= top - 30)
  const main = margin.filter((_, i) => cueDb[i] >= top - 12)
  const energy = a.map((v) => v.reduce((sum, e) => sum + e, 0))
  const whole = energy.reduce((sum, e) => sum + e, 0)
  const real = margin.filter((_, i) => whole > 0 && energy[i] >= whole * REAL_SHARE)
  const strongest = energy.indexOf(Math.max(...energy))
  return {
    marginDb: Object.fromEntries(BANDS.map((band, i) => [band.name, round(margin[i], 1)])) as Record<BandName, number>,
    main: BANDS[strongest].name,
    mainDb: round(margin[strongest], 1),
    realBands: real.length,
    audibleBands: real.filter((v) => v >= 6).length,
    bestDb: round(Math.max(...heard), 1),
    worstDb: round(Math.min(...main), 1),
  }
}

const SLOTS = [0, 20, 40, 80, 160, 320, 640, 1280, Infinity]

export function fingerprint(thirds: Stft, onsetMs: number): number[] {
  const nb = thirds.bands.length
  const cells = new Float64Array((SLOTS.length - 1) * nb), counts = new Float64Array(SLOTS.length - 1)
  for (let f = 0; f < thirds.frames; f++) {
    const t = f * thirds.hop * 1000 - onsetMs
    if (t < 0) continue
    const s = SLOTS.findIndex((edge, i) => t >= edge && t < SLOTS[i + 1])
    counts[s]++
    for (let b = 0; b < nb; b++) cells[s * nb + b] += thirds.power[f * nb + b]
  }
  let top = 0
  for (let i = 0; i < cells.length; i++) {
    cells[i] /= counts[Math.floor(i / nb)] || 1
    if (cells[i] > top) top = cells[i]
  }
  return Array.from(cells, (v) => (top > 0 ? round(clamp((db10(v / top) + 40) / 40, 0, 1), 2) : 0))
}

export function similarity(a: number[], b: number[]): number {
  let ab = 0, aa = 0, bb = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i] }
  return aa > 0 && bb > 0 ? round(ab / Math.sqrt(aa * bb), 3) : 0
}

export const STEP_MS = 10
const SMOOTH_MS = 5
const MAX_POINTS = 300

export function levels(x: Float32Array, rate: number, stepMs = STEP_MS): Float64Array {
  const a = 1 - Math.exp(-1000 / (SMOOTH_MS * rate))
  const y = new Float64Array(x.length), cum = new Float64Array(x.length + 1)
  let acc = 0
  for (let i = 0; i < x.length; i++) { acc += (x[i] * x[i] - acc) * a; y[i] = acc }
  acc = 0
  for (let i = x.length - 1; i >= 0; i--) { acc += (y[i] - acc) * a; y[i] = acc }
  for (let i = 0; i < x.length; i++) cum[i + 1] = cum[i] + y[i]
  const per = (stepMs * rate) / 1000
  const out = new Float64Array(Math.max(1, Math.ceil(x.length / per)))
  for (let f = 0; f < out.length; f++) {
    const lo = Math.max(0, Math.round((f - 0.5) * per)), hi = Math.min(x.length, Math.round((f + 0.5) * per))
    out[f] = hi > lo ? (cum[hi] - cum[lo]) / (hi - lo) : 0
  }
  return out
}

export type Series = { stepMs: number; level: Float64Array; bands: Float64Array[] }

export function series(x: Float32Array, rate: number, stepMs = STEP_MS, named: Stft = stft(x, rate, BANDS)): Series {
  const level = levels(x, rate, stepMs)
  const nb = named.bands.length, reach = Math.max(1, stepMs / (named.hop * 1000))
  const bands = Array.from({ length: nb }, (_, b) => {
    const out = new Float64Array(level.length)
    for (let f = 0; f < out.length; f++) {
      const centre = (f * stepMs) / (named.hop * 1000)
      let sum = 0, weights = 0
      for (let g = Math.max(0, Math.ceil(centre - reach)); g <= Math.min(named.frames - 1, Math.floor(centre + reach)); g++) {
        const w = 1 - Math.abs(g - centre) / reach
        sum += w * named.power[g * nb + b]
        weights += w
      }
      out[f] = weights > 0 ? sum / weights : 0
    }
    return out
  })
  return { stepMs, level, bands }
}

export type Telemetry = { stepMs: number; db: number[]; bands: Record<BandName, number[]> }

export const TELEMETRY_FLOOR = -90
export const storedStep = (seconds: number): number => {
  let step = STEP_MS
  while ((seconds * 1000) / step > MAX_POINTS) step *= 2
  return step
}

export const oneLine = (json: string): string => json.replace(/\[\n[\s\d.,eE+-]*\]/g, (list) => list.replace(/\s+/g, ''))

export function telemetry(s: Series): Telemetry {
  const whole = (v: Float64Array) => Array.from(v, (e) => Math.max(TELEMETRY_FLOOR, Math.round(db10(e))) + 0)
  return { stepMs: s.stepMs, db: whole(s.level), bands: Object.fromEntries(BANDS.map((b, i) => [b.name, whole(s.bands[i])])) as Record<BandName, number[]> }
}

export type Shape = {
  eventMs: number
  peakMs: number
  within3Ms: number
  within6Ms: number
  decay: { first10Ms: number | null; next10Ms: number | null; to20Ms: number | null; earlyDbPer100: number | null; lateDbPer100: number | null; ratio: number | null }
  cliff: { db: number; atMs: number; fromDb: number; overDb: number }
  late: { db: number; atMs: number; fromDb: number; overDb: number } | null
  underDb: number
  body: { db: number; within6Ms: number; ratio: number | null; cliffDb: number } | null
  bands: { peakMs: Record<BandName, number | null>; downMs: Record<BandName, number | null>; alike: number | null }
  tail: { fromMs: number | null; lengthMs: number; tonality: number | null; flatness: number | null; widthDb: number | null }
  events: { peakDb: number[]; dipDb: number[]; fallDbPer100: number[] }
  dipDb: number | null
}

const NO_BANDS = Object.fromEntries(BANDS.map((b) => [b.name, null])) as Record<BandName, number | null>
const NO_DECAY: Shape['decay'] = { first10Ms: null, next10Ms: null, to20Ms: null, earlyDbPer100: null, lateDbPer100: null, ratio: null }
const NO_TAIL: Shape['tail'] = { fromMs: null, lengthMs: 0, tonality: null, flatness: null, widthDb: null }

function crossing(db: ArrayLike<number>, from: number, to: number, floor: number): number {
  let k = from
  for (let i = from; i < to; i++) if (db[i] >= floor) k = i
  return k + 1 < to && db[k] > db[k + 1] ? k + Math.min(1, (db[k] - floor) / (db[k] - db[k + 1])) : k
}

const FALL_DB = 20
export const LATE = { fromDb: 20, toDb: 40, floorDb: 50 }
const TAIL_DB = [30, 50]
export const BODY = { fromMs: 30, toMs: 130, headDb: 6 }

export function shapeOf(p: Pcm, s: Series, a: Anatomy): Shape {
  const n = s.level.length, step = s.stepMs, per100 = 100 / step
  if (a.durationMs <= 0)
    return {
      eventMs: 0, peakMs: 0, within3Ms: 0, within6Ms: 0, decay: NO_DECAY,
      cliff: { db: 0, atMs: 0, fromDb: 0, overDb: 0 }, late: null, underDb: -60, body: null, bands: { peakMs: NO_BANDS, downMs: NO_BANDS, alike: null }, tail: NO_TAIL,
      events: { peakDb: [], dipDb: [], fallDbPer100: [] }, dipDb: null,
    }
  const db = Float64Array.from(s.level, (v) => db10(v))
  const frame = (ms: number) => Math.min(n - 1, Math.max(0, Math.round(ms / step)))
  const eventsMs = a.eventsMs.length ? a.eventsMs : [a.onsetMs]
  const starts = eventsMs.map(frame)
  const ends = starts.map((_, k) => Math.max(starts[k] + 1, starts[k + 1] ?? n))
  const peaks = starts.map((from, k) => {
    let top = from
    for (let i = from; i < ends[k]; i++) if (db[i] > db[top]) top = i
    return top
  })
  const loudest = peaks.reduce((best, i) => (db[i] > db[best] ? i : best))
  const top = db[loudest]
  const last = peaks.findLastIndex((i) => db[i] >= top - 12)
  const pk = peaks[last], peak = db[pk]

  const down = (by: number) => crossing(db, pk, n, peak - by)
  const c3 = down(3), c6 = down(6), c10 = down(FALL_DB / 2), c20 = down(FALL_DB)
  const fell = c20 < n - 1
  const reach = (by: number) => {
    let i = starts[last]
    while (db[i] < peak - by) i++
    return i > starts[last] ? i - (db[i] - (peak - by)) / (db[i] - db[i - 1]) : i
  }
  const first10 = Math.max(1, (c10 - reach(3)) * step), next10 = Math.max(1, (c20 - c10) * step)

  const held = Float64Array.from(db, (v) => Math.max(v, peak - FALL_DB))
  const drops = held.map((v, i) => (i < pk ? 0 : v - held[Math.min(n - 1, i + per100)]))
  const drop = drops.reduce((most, d) => Math.max(most, d), 0)
  const at = drop > 0 ? drops.findLastIndex((d) => d >= drop - 1) : pk
  const before = at - per100 >= reach(3) ? Math.max(0, held[at - per100] - held[at]) : drop

  let late: Shape['late'] = null
  if (fell) {
    const deep = Float64Array.from(db, (v) => Math.max(v, peak - LATE.floorDb))
    let most = -1, k = Math.ceil(c20)
    for (let i = Math.ceil(c20); i + per100 < n && db[i] >= peak - LATE.toDb; i++) {
      const d = deep[i] - deep[i + per100]
      if (d > most) { most = d; k = i }
    }
    if (most >= 0) {
      const prior = Math.max(0, deep[Math.max(pk, k - per100)] - deep[k])
      late = { db: round(most, 1), atMs: k * step, fromDb: round(db[k] - peak, 1), overDb: round(most - prior, 1) }
    }
  }

  const from = Math.min(n - 1, pk + Math.round(BODY.fromMs / step))
  const level = percentile(db.subarray(from, Math.min(n, pk + Math.round(BODY.toMs / step) + 1)), 0.5)
  let body: Shape['body'] = null
  if (level <= peak - BODY.headDb && from < n - 1) {
    const kept = db.map((v) => Math.max(v, level - FALL_DB))
    let steepest = 0
    for (let i = from; i + per100 < n; i++) steepest = Math.max(steepest, kept[i] - kept[i + per100])
    const c10 = crossing(db, from, n, level - FALL_DB / 2), c20 = crossing(db, from, n, level - FALL_DB)
    body = {
      db: round(level - peak, 1), within6Ms: round((crossing(db, from, n, level - 6) - pk) * step, 0),
      ratio: c20 < n - 1 ? round(Math.max(1, c10 - from) / Math.max(1, c20 - c10), 2) : null, cliffDb: round(steepest, 1),
    }
  }

  let low = 0, all = 0
  for (let f = starts[last]; f < n; f++) {
    if (db[f] < peak - 10) continue
    low += s.bands[0][f] + s.bands[1][f]
    for (const band of s.bands) all += band[f]
  }

  const bandDb = s.bands.map((band) => Float64Array.from(band, (v) => db10(v)))
  const tops = bandDb.map((band) => band.reduce((best, v, i) => (v > band[best] ? i : best), 0))
  const strongest = Math.max(...tops.map((k, i) => bandDb[i][k]))
  const active = tops.map((k, i) => bandDb[i][k] >= strongest - 24)
  const named = (of: (i: number) => number) => Object.fromEntries(BANDS.map((b, i) => [b.name, active[i] ? round(of(i), 0) : null])) as Record<BandName, number | null>
  const downs = tops.map((k, i) => crossing(bandDb[i], k, n, bandDb[i][k] - FALL_DB) * step)
  const energy = s.bands.map((band) => band.reduce((sum, v) => sum + v, 0))
  const whole = energy.reduce((sum, e) => sum + e, 0)
  const lasting = downs.filter((_, i) => energy[i] >= whole * REAL_SHARE).map((ms) => Math.max(step, ms - a.onsetMs))
  let together = 0, pairs = 0
  for (let i = 0; i < lasting.length; i++) for (let j = i + 1; j < lasting.length; j++) {
    together += Math.min(lasting[i], lasting[j]) / Math.max(lasting[i], lasting[j])
    pairs++
  }

  const t0 = Math.ceil(down(TAIL_DB[0])), t1 = Math.floor(down(TAIL_DB[1]))
  let tail = NO_TAIL
  if (fell && t1 - t0 >= 3) {
    const from = Math.round((t0 * step * p.rate) / 1000), length = Math.min(p.left.length, Math.round((t1 * step * p.rate) / 1000)) - from
    const cut = (x: Float32Array) => x.slice(from, from + length).map((v, i) => v * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / length)))
    const left = cut(p.left)
    const piece: Pcm = { rate: p.rate, left, right: p.left === p.right ? left : cut(p.right) }
    const m = mid(piece), spec = energySpectrum(m, p.rate)
    tail = { fromMs: t0 * step, lengthMs: (t1 - t0) * step, tonality: tonality(m, p.rate), flatness: round(flatnessOf(spec.power, spec.hz), 3), widthDb: stereo(piece).widthDb }
  }

  const floor = top - 60
  const dips = peaks.slice(1).map((next, k) => {
    let lowest = Infinity
    for (let i = peaks[k]; i <= next; i++) if (db[i] < lowest) lowest = db[i]
    return round(Math.min(db[peaks[k]], db[next]) - Math.max(lowest, floor), 1)
  })
  const falls = peaks.map((from, k) => {
    let to = from
    while (to < ends[k] - 1 && db[to] >= db[from] - 10) to++
    return to > from ? round(((db[from] - Math.max(db[to], floor)) * per100) / (to - from), 1) : 0
  })

  return {
    eventMs: eventsMs[last],
    peakMs: pk * step,
    within3Ms: round((c3 - reach(3)) * step, 0),
    within6Ms: round((c6 - reach(6)) * step, 0),
    decay: fell
      ? { first10Ms: round(first10, 0), next10Ms: round(next10, 0), to20Ms: round(first10 + next10, 0), earlyDbPer100: round(1000 / first10, 1), lateDbPer100: round(1000 / next10, 1), ratio: round(first10 / next10, 2) }
      : NO_DECAY,
    cliff: { db: round(drop, 1), atMs: at * step, fromDb: round(held[at] - peak, 1), overDb: round(drop - before, 1) },
    late,
    underDb: round(Math.max(-60, db10(all > 0 ? low / all : 0)), 1),
    body,
    bands: { peakMs: named((i) => tops[i] * step), downMs: named((i) => downs[i]), alike: pairs ? round(together / pairs, 2) : null },
    tail,
    events: { peakDb: peaks.map((i) => round(db[i] - top, 1)), dipDb: dips, fallDbPer100: falls },
    dipDb: dips.length ? round(percentile(dips, 0.5), 1) : null,
  }
}

export type Voicing = { notes: number; speakMs: number | null; heldMs: number | null; sagDbPer100: number | null; wanderDb: number | null }

export const VOICE = {
  minHz: 150, maxHz: 6000, longSeconds: 0.043, shortSeconds: 0.0213, hopSeconds: 0.005, floorDb: 40, prominence: 30, linkCents: 30,
  minFrames: 8, quietDb: 30, beforeFrames: 4, searchFrames: 40, backFrames: 8, withinDb: 6, minHeldMs: 60,
}

type Track = { start: number; hz: number[] }

function partialTracks(x: Float32Array, rate: number): { tracks: Track[]; frames: number } {
  const n = pow2(Math.round(VOICE.longSeconds * rate * 0.99)), hop = Math.round(VOICE.hopSeconds * rate), df = rate / n
  const { w } = hann(n)
  const re = new Float64Array(n), im = new Float64Array(n), power = new Float64Array(n / 2)
  let phase = new Float64Array(n / 2), last = new Float64Array(n / 2)
  const frames = Math.floor(x.length / hop)
  const lo = Math.max(3, Math.ceil(70 / df)), hi = Math.min(n / 2 - 3, Math.floor(VOICE.maxHz / df))
  const found: number[][] = [], energy = new Float64Array(frames)
  for (let f = 0; f < frames; f++) {
    const from = f * hop - (n >> 1)
    for (let i = 0; i < n; i++) { const j = from + i; re[i] = j >= 0 && j < x.length ? x[j] * w[i] : 0; im[i] = 0 }
    fft(re, im)
    let top = 0
    for (let k = 0; k < n / 2; k++) { power[k] = re[k] * re[k] + im[k] * im[k]; phase[k] = Math.atan2(im[k], re[k]); energy[f] += power[k] }
    for (let k = lo; k <= hi; k++) if (power[k] > top) top = power[k]
    const here: number[] = []
    for (let k = lo; k <= hi && f > 0; k++) {
      const v = power[k]
      if (v < top * 10 ** (-VOICE.floorDb / 10) || v < power[k - 1] || v < power[k + 1] || v < power[k - 2] || v < power[k + 2]) continue
      const reach = Math.max(8, Math.round(k * 0.08))
      const around = Array.from(power.subarray(Math.max(0, k - reach), Math.min(n / 2, k + reach + 1))).sort((a, b) => a - b)
      if (v < around[around.length >> 1] * VOICE.prominence) continue
      let d = phase[k] - last[k] - (2 * Math.PI * k * hop) / n
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI))
      here.push((k + (d * n) / (2 * Math.PI * hop)) * df)
    }
    found.push(here)
    ;[last, phase] = [phase, last]
  }
  let loud = 0
  for (const e of energy) if (e > loud) loud = e
  const open: (Track & { at: number })[] = [], done: Track[] = []
  for (let f = 0; f < frames; f++) {
    const here = energy[f] >= loud * 1e-4 ? found[f] : []
    const used = new Set<number>()
    for (const t of open) {
      const was = t.hz[t.hz.length - 1]
      let best = -1, apart = Infinity
      here.forEach((hz, i) => { const c = Math.abs(1200 * Math.log2(hz / was)); if (!used.has(i) && c < apart) { apart = c; best = i } })
      if (best >= 0 && apart < VOICE.linkCents) { used.add(best); t.hz.push(here[best]); t.at = f }
    }
    for (let i = open.length - 1; i >= 0; i--) if (open[i].at < f) done.push(...open.splice(i, 1))
    here.forEach((hz, i) => { if (!used.has(i)) open.push({ start: f, hz: [hz], at: f }) })
  }
  done.push(...open)
  return { tracks: done.filter((t) => t.hz.length >= VOICE.minFrames && percentile(t.hz, 0.5) >= VOICE.minHz), frames }
}

function shortPower(x: Float32Array, rate: number, frames: number): { power: Float32Array; bins: number; df: number } {
  const n = pow2(Math.round(VOICE.shortSeconds * rate * 0.99)), hop = Math.round(VOICE.hopSeconds * rate)
  const re = new Float64Array(n), im = new Float64Array(n), bins = n / 2
  const power = new Float32Array(frames * bins)
  for (let f = 0; f < frames; f++) {
    framePower(x, f * hop, n, re, im)
    for (let k = 0; k < bins; k++) power[f * bins + k] = re[k]
  }
  return { power, bins, df: rate / n }
}

function weightedMedian(rows: { v: number | null; w: number }[]): number | null {
  const kept = rows.filter((r): r is { v: number; w: number } => r.v !== null && Number.isFinite(r.v)).sort((a, b) => a.v - b.v)
  const all = kept.reduce((s, r) => s + r.w, 0)
  let acc = 0
  for (const r of kept) { acc += r.w; if (acc >= all / 2) return r.v }
  return null
}

export function voicing(x: Float32Array, rate: number, eventsMs: number[]): Voicing {
  const { tracks, frames } = partialTracks(x, rate)
  const hopMs = VOICE.hopSeconds * 1000
  const starts = [...new Set(eventsMs.map((ms) => Math.round(ms / hopMs)))].filter((f) => f < frames).sort((a, b) => a - b)
  if (!tracks.length || !starts.length) return { notes: 0, speakMs: null, heldMs: null, sagDbPer100: null, wanderDb: null }
  const { power, bins, df } = shortPower(x, rate, frames)
  const levels = starts.map((a, i) => {
    const from = Math.max(0, a - VOICE.backFrames), to = starts[i + 1] ?? frames
    const comb = new Set<number>()
    for (const t of tracks) {
      if (t.start >= to || t.start + t.hz.length <= from) continue
      const k = Math.round(percentile(t.hz, 0.5) / df)
      for (const j of [k - 1, k, k + 1]) if (j > 0 && j < bins) comb.add(j)
    }
    const level = new Float64Array(to - from)
    for (let f = from; f < to; f++) for (const k of comb) level[f - from] += power[f * bins + k]
    return { a: a - from, level }
  })
  let loud = 0
  for (const { level } of levels) for (const v of level) if (v > loud) loud = v
  const notes: { w: number; speak: number; held: number; sag: number | null; wander: number | null }[] = []
  for (const { a, level } of levels) {
    const b = level.length
    let peak = Math.max(0, a - VOICE.beforeFrames)
    for (let f = peak; f < Math.min(b, a + VOICE.searchFrames); f++) if (level[f] > level[peak]) peak = f
    const top = level[peak]
    if (top <= 0 || top < loud * 10 ** (-VOICE.quietDb / 10)) continue
    let from = peak
    while (from > 0 && level[from - 1] >= top * 0.1) from--
    let spoke = from
    while (level[spoke] < top * 0.9) spoke++
    let end = peak
    while (end + 1 < b && level[end + 1] >= top * 10 ** (-VOICE.withinDb / 10)) end++
    const ys = Array.from(level.subarray(peak, end + 1), (v) => db10(v)), m = ys.length
    let sag: number | null = null, wander: number | null = null
    if (m >= 3) {
      const mx = ((m - 1) * hopMs) / 2, my = ys.reduce((s, v) => s + v, 0) / m
      let sxy = 0, sxx = 0
      ys.forEach((y, j) => { sxy += (j * hopMs - mx) * (y - my); sxx += (j * hopMs - mx) ** 2 })
      const slope = sxy / sxx
      sag = round(slope * 100, 2)
      if (m * hopMs >= VOICE.minHeldMs) wander = round(Math.sqrt(ys.reduce((s, y, j) => s + (y - my - slope * (j * hopMs - mx)) ** 2, 0) / m), 3)
    }
    notes.push({ w: top, speak: (spoke - from) * hopMs, held: m * hopMs, sag, wander })
  }
  const median = (key: 'speak' | 'held' | 'sag' | 'wander') => weightedMedian(notes.map((n) => ({ v: n[key], w: n.w })))
  return { notes: notes.length, speakMs: median('speak'), heldMs: median('held'), sagDbPer100: median('sag'), wanderDb: median('wander') }
}

export type Metrics = {
  seconds: number
  silent: boolean
  loudness: Loudness
  anatomy: Anatomy
  spectrum: Spectrum
  melody: Melody
  roughness: Roughness
  stereo: Stereo
  translation: Record<Speaker, Translated>
  masking?: Masking & { over: string }
  mixer?: { limiterDb: number | null }
  played?: { gainDb: number; perceived: number; phon: number }
  fingerprint: number[]
  shape: Shape
  voicing: Voicing
  telemetry: Telemetry
}

export type Analysis = { metrics: Metrics; onsets: Onset[] }

export function analyze(p: Pcm, triggerMs = 0): Analysis {
  const m = mid(p)
  const all = stft(m, p.rate, [...FINE, ...THIRDS, ...BANDS])
  const fine = slice(all, 0, FINE.length)
  const thirds = slice(all, FINE.length, THIRDS.length)
  const named = slice(all, FINE.length + THIRDS.length, BANDS.length)
  const found = onsets(thirds)
  const shape = anatomy(m, p.rate, named, found, triggerMs)
  const loud = loudness(p)
  const tone = spectrum(m, p.rate, fine)
  const tune = melody(m, p.rate, found)
  const traced = series(m, p.rate, STEP_MS, named)
  const kept = storedStep(m.length / p.rate)
  return {
    onsets: found.map((o) => ({ ...o, ms: Math.max(o.ms, shape.onsetMs) })),
    metrics: {
      seconds: round(m.length / p.rate, 3),
      silent: loud.peakDb < -90,
      loudness: loud,
      anatomy: shape,
      spectrum: tone,
      melody: tone.tonality >= 0.3 ? tune : { ...tune, notes: [], intervals: [], ioisMs: [], contour: 0, lastGlide: 0, firstMidi: null, lastMidi: null, pitchMidi: null },
      roughness: roughness(m, p.rate),
      stereo: stereo(p),
      translation: translation(p),
      fingerprint: fingerprint(thirds, shape.onsetMs),
      shape: shapeOf(p, traced, shape),
      voicing: voicing(m, p.rate, shape.eventsMs),
      telemetry: telemetry(kept === STEP_MS ? traced : series(m, p.rate, kept, named)),
    },
  }
}

export function lookup(metrics: unknown, path: string): unknown {
  let at: unknown = metrics
  for (const key of path.split('.')) {
    if (at === null || typeof at !== 'object') return undefined
    at = (at as Record<string, unknown>)[key]
  }
  return at
}
