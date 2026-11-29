import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { RECIPES, STANDARD } from '../client/cues.ts'
import { flatten, type Bed } from '../client/music.ts'
import { schedule, GAIN_FLOOR, type Recipe, type Step } from '../client/synth.ts'
import { mulberry32 } from '../shared/random.ts'

export const TIERS = { hero: -14, event: -20, signal: -26, foley: -32, air: -40 } as const
export { STANDARD }
export const SLACK = 1.5
export const BED_LEVELS: Record<Bed, [empty: number, full: number]> = { groove: [-36.5, -33], tension: [-38, -31] }
export const BED_CEILING = TIERS.signal

export const RATE = 48_000
const WAVETABLE = 0.848

export function paramAt(steps: Step[], t: number, initial = GAIN_FLOOR): number {
  let value = initial, at = 0
  for (const s of steps) {
    if (s.t > t) {
      if (s.curve === 'lin') return value + (s.value - value) * ((t - at) / (s.t - at))
      if (s.curve === 'exp') return value * (Math.max(s.value, GAIN_FLOOR) / value) ** ((t - at) / (s.t - at))
      return value
    }
    value = s.value
    at = s.t
  }
  return value
}

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number }
function coefficients(type: BiquadFilterType, freq: number, q: number): Biquad {
  const w = 2 * Math.PI * Math.min(freq, RATE / 2 - 1) / RATE
  const cos = Math.cos(w), sin = Math.sin(w)
  let b0: number, b1: number, b2: number
  const alpha = type === 'bandpass' ? sin / (2 * Math.max(q, 1e-4)) : sin / (2 * 10 ** (q / 20))
  if (type === 'lowpass') { b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = b0 }
  else if (type === 'highpass') { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0 }
  else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha }
  else throw new Error(`no meter for a ${type} filter`)
  const a0 = 1 + alpha
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: -2 * cos / a0, a2: (1 - alpha) / a0 }
}

export function render(recipe: Recipe, seed = 1): Float32Array {
  const random = mulberry32(seed)
  const voices = schedule(recipe)
  const out = new Float32Array(Math.ceil(Math.max(...voices.map((v) => v.stop)) * RATE) + 1)
  for (const v of voices) {
    if (typeof v.source === 'object') continue
    const from = Math.floor(v.start * RATE), to = Math.min(out.length, Math.ceil(v.stop * RATE))
    let phase = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0
    let c: Biquad | null = null
    for (let i = from; i < to; i++) {
      const t = i / RATE
      let s: number
      if (v.source === 'noise') s = random() * 2 - 1
      else {
        phase = (phase + paramAt(v.freq, t, 440) / RATE) % 1
        s = v.source === 'sine' ? Math.sin(2 * Math.PI * phase)
          : v.source === 'square' ? (phase < 0.5 ? WAVETABLE : -WAVETABLE)
          : v.source === 'sawtooth' ? WAVETABLE * (2 * ((phase + 0.5) % 1) - 1)
          : 1 - 4 * Math.abs((phase + 0.25) % 1 - 0.5)
      }
      s *= paramAt(v.gain, t)
      if (v.filter) {
        if ((i - from) % 128 === 0) c = coefficients(v.filter.type, paramAt(v.filter.freq, t, 350), v.filter.q)
        const y = c!.b0 * s + c!.b1 * x1 + c!.b2 * x2 - c!.a1 * y1 - c!.a2 * y2
        x2 = x1; x1 = s; y2 = y1; y1 = y
        s = y
      }
      out[i] += s
    }
  }
  return out
}

export function kWeight(x: Float32Array): Float32Array {
  const stages = [
    { b: [1.53512485958697, -2.69169618940638, 1.19839281085285], a: [-1.69065929318241, 0.73248077421585] },
    { b: [1, -2, 1], a: [-1.99004745483398, 0.99007225036621] },
  ]
  let y = x
  for (const { b, a } of stages) {
    const out = new Float32Array(y.length)
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    for (let i = 0; i < y.length; i++) {
      const v = b[0] * y[i] + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2
      x2 = x1; x1 = y[i]; y2 = y1; y1 = v
      out[i] = v
    }
    y = out
  }
  return y
}

export function renderBed(bed: Bed, intensity: number, bars = 16, seed = 1): Float32Array {
  return render(flatten(bed, bars, intensity, seed), seed)
}

export function highpass(x: Float32Array, hz: number): Float32Array {
  const c = coefficients('highpass', hz, -3)
  const out = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const y = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y
    out[i] = y
  }
  return out
}

export function sustained(samples: Float32Array, seconds = 0.4): number {
  const k = kWeight(samples)
  const win = Math.round(seconds * RATE)
  const out: number[] = []
  for (let i = 0; i + win <= k.length; i += win / 4) {
    let sum = 0
    for (let j = i; j < i + win; j++) sum += k[j] * k[j]
    out.push(-0.691 + 10 * Math.log10(sum / win + 1e-12))
  }
  return out.sort((a, b) => a - b)[Math.floor(out.length / 2)]
}

export function level(recipe: Recipe): { lufs: number; peak: number } {
  return [1, 2, 3, 4, 5, 6, 7].map((seed) => measure(render(recipe, seed))).sort((a, b) => a.lufs - b.lufs)[3]
}

export function measure(samples: Float32Array): { lufs: number; peak: number } {
  const k = kWeight(samples)
  const win = RATE / 10, hop = RATE / 100
  let loudest = 1e-12
  for (let i = 0; i < Math.max(1, k.length - win); i += hop) {
    let sum = 0
    for (let j = i; j < Math.min(k.length, i + win); j++) sum += k[j] * k[j]
    loudest = Math.max(loudest, sum / win)
  }
  const peak = samples.reduce((m, s) => Math.max(m, Math.abs(s)), 1e-12)
  return { lufs: -0.691 + 10 * Math.log10(loudest), peak: 20 * Math.log10(peak) }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const apply = process.argv.includes('--apply')
  const CUES = fileURLToPath(new URL('../client/cues.ts', import.meta.url))
  let source = readFileSync(CUES, 'utf8')
  let off = 0
  for (const [cue, recipe] of Object.entries(RECIPES as Record<string, Recipe>)) {
    const { lufs, peak } = level(recipe)
    const tier = STANDARD[cue]
    const target = tier && tier !== 'exempt' ? TIERS[tier] : null
    const delta = target === null ? 0 : target - lufs
    const bad = !tier || Math.abs(delta) > SLACK
    if (bad) off++
    console.log(`${bad ? '✗' : ' '} ${cue.padEnd(16)} ${(tier ?? 'no tier').padEnd(7)} ${lufs.toFixed(1).padStart(6)} LUFS  ${target === null ? '' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} dB`.padEnd(9)} peak ${peak.toFixed(1)} dBFS`)
    if (!apply || target === null || !bad) continue
    const line = new RegExp(`^  "${cue}": (\\[.*\\]),$`, 'm')
    const m = source.match(line)
    if (!m) { console.log(`  cannot rescale ${cue}: not a one-line recipe`); continue }
    const scale = 10 ** (delta / 20)
    const layers = (JSON.parse(m[1]) as Recipe).map((l) => ({ ...l, gain: Number(((l.gain ?? 1) * scale).toPrecision(3)) }))
    source = source.replace(line, `  "${cue}": ${JSON.stringify(layers).replace(/,"/g, ', "').replace(/":/g, '": ')},`)
  }
  for (const [bed, levels] of Object.entries(BED_LEVELS) as [Bed, number[]][]) levels.forEach((target, intensity) => {
    const samples = renderBed(bed, intensity)
    const { lufs, peak } = measure(samples)
    const held = sustained(samples)
    const delta = target - held
    const bad = Math.abs(delta) > SLACK || lufs > BED_CEILING
    if (bad) off++
    console.log(`${bad ? '✗' : ' '} ${`bed:${bed}@${intensity}`.padEnd(16)} ${'bed'.padEnd(7)} ${held.toFixed(1).padStart(6)} LUFS  ${`${delta >= 0 ? '+' : ''}${delta.toFixed(1)} dB`.padEnd(9)} peak ${peak.toFixed(1)} dBFS, sustained (median 400ms); loudest 100ms ${lufs.toFixed(1)}`)
  })
  if (apply) writeFileSync(CUES, source)
  else if (off) { console.log(`${off} off the standard`); process.exitCode = 1 }
}
