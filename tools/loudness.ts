import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RECIPES, STANDARD, addLayer } from '../client/cues.ts'
import { BEDS, TUNE_ROOM, barOf, flatten, gameTap, sizeOf, type Bed } from '../client/music.ts'
import { loopFile } from '../client/band/charts.ts'
import { LOOPS, ROOM, type Room } from '../client/band/groove.ts'
import { impulse, noiseTable, schedule, shape, shaper, GAIN_FLOOR, NOISE, SENDS, SPACE, type Recipe, type Send, type Step } from '../client/synth.ts'
import { mulberry32 } from '../shared/random.ts'
import { load } from './qa/bench/audio.ts'
import type { Pcm } from './qa/bench/dsp.ts'

export const TIERS = { hero: -16, event: -21, signal: -26, foley: -31, air: -42 } as const
export { STANDARD }
export const SLACK = 0.75
export const TRIM: Record<string, number> = Object.fromEntries(
  Object.entries((JSON.parse(readFileSync(new URL('./qa/bench/rules.json', import.meta.url), 'utf8')) as { sounds: Record<string, { trim?: number }> }).sounds).flatMap(([cue, e]) => (e.trim ? [[cue, e.trim]] : [])),
)
export function targetOf(cue: string): number | null {
  const tier = STANDARD[cue]
  return tier && tier !== 'exempt' ? TIERS[tier] + (TRIM[cue] ?? 0) : null
}
export const BED_LEVELS: Record<Bed, [empty: number, full: number]> = { groove: [-39.5, -35], tension: [-38, -34] }
export const BED_CEILING = TIERS.foley

export const RATE = 48_000
const WAVETABLE = 0.848

export function paramAt(steps: Step[], t: number, initial = GAIN_FLOOR): number {
  let value = initial, at = 0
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

export type Stereo = { left: Float32Array; right: Float32Array }

export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const r = re[i], m = im[i]
      re[i] = re[j]; im[i] = im[j]; re[j] = r; im[j] = m
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1
    const turn = ((inverse ? 2 : -2) * Math.PI) / len
    for (let k = 0; k < half; k++) {
      const cr = Math.cos(turn * k), ci = Math.sin(turn * k)
      for (let a = k; a < n; a += len) {
        const b = a + half
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr; im[b] = im[a] - xi
        re[a] += xr; im[a] += xi
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n }
}

const above = (n: number) => 2 ** Math.ceil(Math.log2(n))
const spectra = new Map<string, [Float64Array, Float64Array][]>()
const impulses: Partial<Record<Send, Float32Array[]>> = {}

export function reverb(send: Stereo, kind: Send | string, into: Stereo, sides: Float32Array[] = (impulses[kind as Send] ??= impulse(kind as Send, RATE))): void {
  const ins = send.left === send.right ? [send.left] : [send.left, send.right]
  const block = Math.min(ins[0].length, above(sides[0].length))
  const size = above(block + sides[0].length - 1)
  const key = `${kind}:${size}`
  if (!spectra.has(key)) spectra.set(key, sides.map((side) => {
    const re = new Float64Array(size), im = new Float64Array(size)
    re.set(side)
    fft(re, im)
    return [re, im]
  }))
  const outs = [into.left, into.right]
  for (let at = 0; at < ins[0].length; at += block) {
    const parts = ins.map((x) => x.subarray(at, at + block))
    if (parts.every((part) => part.every((v) => v === 0))) continue
    const heard = parts.map((part) => {
      const re = new Float64Array(size), im = new Float64Array(size)
      re.set(part)
      fft(re, im)
      return [re, im]
    })
    spectra.get(key)!.forEach(([hr, hi], c) => {
      const [re, im] = heard[Math.min(c, heard.length - 1)]
      const yr = new Float64Array(size), yi = new Float64Array(size)
      for (let i = 0; i < size; i++) {
        yr[i] = re[i] * hr[i] - im[i] * hi[i]
        yi[i] = re[i] * hi[i] + im[i] * hr[i]
      }
      fft(yr, yi, true)
      const out = outs[c]
      for (let i = 0; i < size && at + i < out.length; i++) out[at + i] += yr[i]
    })
  }
}

const PUBLIC = fileURLToPath(new URL('../client/public', import.meta.url))
const decoded = new Map<string, Pcm>()

export function fileAudio(url: string): Pcm {
  const known = decoded.get(url)
  if (known) return known
  const pcm = load(join(PUBLIC, url))
  decoded.set(url, pcm)
  return pcm
}

export function renderStereo(recipe: Recipe, seed = 1, audio: (url: string) => Pcm = fileAudio): Stereo {
  const random = mulberry32(seed)
  const voices = schedule(recipe)
  const files = voices.map((v) => (typeof v.source === 'object' ? audio(v.source.file) : null))
  const wide = files.map((f) => !!f && f.left !== f.right)
  const sent = (v: (typeof voices)[number]) => SENDS.filter((kind) => v[kind])
  const dry = Math.ceil(Math.max(...voices.map((v) => v.stop)) * RATE) + 1
  const length = Math.ceil(Math.max(...voices.flatMap((v) => [v.stop, ...sent(v).map((kind) => v.stop + SPACE[kind].pre + SPACE[kind].seconds)])) * RATE) + 1
  const left = new Float32Array(length)
  const right = voices.some((v, n) => v.pan !== undefined || sent(v).length || wide[n]) ? new Float32Array(length) : left
  const sends: Partial<Record<Send, Stereo>> = {}
  const sendOf = (kind: Send): Stereo => {
    if (sends[kind]) return sends[kind]
    const mono = new Float32Array(dry)
    return sends[kind] = { left: mono, right: voices.some((v, n) => v[kind] && wide[n]) ? new Float32Array(dry) : mono }
  }
  voices.forEach((v, n) => {
    const from = Math.floor(v.start * RATE), to = Math.min(dry, Math.ceil(v.stop * RATE))
    let phase = 0, turn = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0, u1 = 0, u2 = 0, w1 = 0, w2 = 0
    const hiss = v.source === 'noise' ? noiseTable() : null
    const head = hiss ? Math.floor((v.head ?? random()) * NOISE.rate) - from : 0
    const file = files[n], two = wide[n]
    const step = file ? (v.rate * file.rate) / RATE : 0
    const first = file ? (v.head ?? 0) * file.rate : 0
    let c: Biquad | null = null
    const curve = v.drive ? shaper(v.drive).curve : null
    const angle = v.pan === undefined ? 0 : ((v.pan + 1) * Math.PI) / 4
    const toLeft = Math.SQRT2 * Math.cos(angle), toRight = Math.SQRT2 * Math.sin(angle)
    const across = v.pan === undefined ? 0 : ((v.pan <= 0 ? v.pan + 1 : v.pan) * Math.PI) / 2
    const taps = sent(v).map((kind) => [sendOf(kind), v[kind]!] as const)
    for (let i = from; i < to; i++) {
      const t = i / RATE
      let s: number, r = 0
      if (file) {
        const at = first + (i - from) * step, k = Math.floor(at), f = at - k
        const a = file.left[k] ?? 0
        s = a + f * ((file.left[k + 1] ?? 0) - a)
        if (two) {
          const b = file.right[k] ?? 0
          r = b + f * ((file.right[k + 1] ?? 0) - b)
        }
      } else if (hiss) s = hiss[(head + i) % hiss.length]
      else {
        let hz = paramAt(v.freq, t, 440)
        if (v.fm) {
          const swing = paramAt(v.fm.depth, t, v.fm.depth[0].value) * (v.fm.index ? paramAt(v.fm.index, t, 1) : 1)
          hz = Math.min(RATE / 2, Math.max(-RATE / 2, hz + swing * Math.sin(2 * Math.PI * turn)))
          turn = (turn + paramAt(v.fm.freq, t, v.fm.freq[0].value) / RATE) % 1
        }
        phase = (phase + hz / RATE) % 1
        s = v.source === 'sine' ? Math.sin(2 * Math.PI * phase)
          : v.source === 'square' ? (phase < 0.5 ? WAVETABLE : -WAVETABLE)
          : v.source === 'sawtooth' ? WAVETABLE * (2 * ((phase + 0.5) % 1) - 1)
          : 1 - 4 * Math.abs((phase + 0.25) % 1 - 0.5)
      }
      const amp = paramAt(v.gain, t)
      s *= amp
      r *= amp
      if (v.filter) {
        if ((i - from) % 128 === 0) c = coefficients(v.filter.type, paramAt(v.filter.freq, t, 350), v.filter.q)
        const y = c!.b0 * s + c!.b1 * x1 + c!.b2 * x2 - c!.a1 * y1 - c!.a2 * y2
        x2 = x1; x1 = s; y2 = y1; y1 = y
        s = y
        if (two) {
          const w = c!.b0 * r + c!.b1 * u1 + c!.b2 * u2 - c!.a1 * w1 - c!.a2 * w2
          u2 = u1; u1 = r; w2 = w1; w1 = w
          r = w
        }
      }
      if (curve) {
        s = shape(curve, s) * v.post!
        if (two) r = shape(curve, r) * v.post!
      }
      for (const [send, amount] of taps) {
        send.left[i] += s * amount
        if (send.right !== send.left) send.right[i] += (two ? r : s) * amount
      }
      if (two) {
        if (v.pan === undefined) {
          left[i] += s
          right[i] += r
        } else if (v.pan <= 0) {
          left[i] += s + r * Math.cos(across)
          right[i] += r * Math.sin(across)
        } else {
          left[i] += s * Math.cos(across)
          right[i] += r + s * Math.sin(across)
        }
      } else if (v.pan === undefined) {
        left[i] += s
        if (right !== left) right[i] += s
      } else {
        left[i] += s * toLeft
        right[i] += s * toRight
      }
    }
  })
  for (const kind of SENDS) if (sends[kind]) reverb(sends[kind], kind, { left, right })
  return { left, right }
}

export function render(recipe: Recipe, seed = 1): Float32Array {
  const { left, right } = renderStereo(recipe, seed)
  return right === left ? left : left.map((v, i) => (v + right[i]) / 2)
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

export const GOLDEN = new URL('./loudness.golden.json', import.meta.url)

export function fingerprint(samples: Float32Array): string {
  return createHash('sha256').update(new Uint8Array(Int16Array.from(samples, (x) => Math.round(x * 32767)).buffer)).digest('hex')
}

export function renderGroove(intensity: number, bars = 16, room: Room = ROOM): Stereo {
  const size = sizeOf(Math.min(1, Math.max(0, intensity))), n = Math.round(bars * barOf('groove') * RATE)
  const left = new Float32Array(n), right = new Float32Array(n)
  const sends: Partial<Record<string, Stereo>> = {}
  for (const loop of LOOPS.filter((l) => l.sizes.includes(size))) {
    const pcm = fileAudio(loopFile('groove', loop.name)), len = pcm.left.length
    const mono = loop.pan === 'stereo' ? null : pcm.left
    const th = typeof loop.pan === 'number' ? (loop.pan * Math.PI) / 2 : null
    const k = BEDS.groove.level, [gl, gr] = th === null ? [k, k] : [k * Math.cos(th), k * Math.sin(th)]
    const kind = room === 'tune' ? TUNE_ROOM : loop.send?.kind
    const tap = kind ? (sends[kind] ??= { left: new Float32Array(n), right: new Float32Array(n) }) : null
    for (let i = 0; i < n; i++) {
      const l = mono ? mono[i % len] : pcm.left[i % len], r = mono ? l : pcm.right[i % len]
      left[i] += l * gl
      right[i] += r * gr
      if (!tap) continue
      if (room === 'tune') {
        tap.left[i] += l * gl * loop.send!.amount
        tap.right[i] += r * gr * loop.send!.amount
      } else tap.left[i] += ((l + r) / 2) * gameTap(loop) * k
    }
  }
  for (const kind of SENDS) if (sends[kind]) reverb({ left: sends[kind]!.left, right: sends[kind]!.left }, kind, { left, right })
  const tune = sends[TUNE_ROOM]
  if (tune) { const ir = fileAudio(TUNE_ROOM); reverb(tune, TUNE_ROOM, { left, right }, [ir.left, ir.right]) }
  return { left, right }
}

export function renderBedStereo(bed: Bed, intensity: number, bars = 16): Stereo {
  return bed === 'groove' ? renderGroove(intensity, bars) : renderStereo(flatten(bed, bars, intensity))
}

export function renderBed(bed: Bed, intensity: number, bars = 16): Float32Array {
  const { left, right } = renderBedStereo(bed, intensity, bars)
  return right === left ? left : left.map((v, i) => (v + right[i]) / 2)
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

const sides = (x: Float32Array | Stereo) => (x instanceof Float32Array ? [x] : x.left === x.right ? [x.left] : [x.left, x.right])

export function sustained(samples: Float32Array | Stereo, seconds = 0.4): number {
  const weighted = sides(samples).map(kWeight)
  const win = Math.round(seconds * RATE)
  const out: number[] = []
  for (let i = 0; i + win <= weighted[0].length; i += win / 4) {
    let sum = 0
    for (const k of weighted) for (let j = i; j < i + win; j++) sum += k[j] * k[j]
    out.push(-0.691 + 10 * Math.log10(sum / win / weighted.length + 1e-12))
  }
  return out.sort((a, b) => a - b)[Math.floor(out.length / 2)]
}

export const DRAWS = 24
export const drawn = (recipe: Recipe) => recipe.some((l) => l.source === 'noise' && l.head === undefined)

export function level(recipe: Recipe): { lufs: number; peak: number } {
  const takes = (drawn(recipe) ? Array.from({ length: DRAWS }, (_, i) => i + 1) : [1]).map((seed) => measure(renderStereo(recipe, seed)))
  const lufs = takes.map((t) => t.lufs).sort((a, b) => a - b)[takes.length >> 1]
  return { lufs, peak: Math.max(...takes.map((t) => t.peak)) }
}

const played = (l: Recipe[number]) => typeof l.source === 'object'

export function bandScale(recipe: Recipe, target: number): number | null {
  const scaled = (by: number): Recipe => recipe.map((l) => (played(l) ? { ...l, gain: Number(((l.gain ?? 1) * by).toPrecision(3)) } : l))
  let lo = 0.02, hi = 50
  if (!recipe.some(played) || level(scaled(lo)).lufs > target || level(scaled(hi)).lufs < target) return null
  for (let i = 0; i < 22; i++) {
    const mid = Math.sqrt(lo * hi)
    if (level(scaled(mid)).lufs < target) lo = mid
    else hi = mid
  }
  return Math.sqrt(lo * hi)
}

export function rewritten(source: string, cue: string, edit: (recipe: Recipe) => Recipe): string | null {
  const line = new RegExp(`^  "${cue}": (\\[.*\\]),$`, 'm')
  const m = source.match(line)
  return m && source.replace(line, `  "${cue}": ${JSON.stringify(edit(JSON.parse(m[1]) as Recipe)).replace(/,"/g, ', "').replace(/":/g, '": ')},`)
}

export const rescaled = (source: string, cue: string, scale: number, bandOnly = false) =>
  rewritten(source, cue, (recipe) => recipe.map((l) => (bandOnly && !played(l) ? l : { ...l, gain: Number(((l.gain ?? 1) * scale).toPrecision(3)) })))

const RELEASE = 40

const plays = (l: Recipe[number], file: string) => typeof l.source === 'object' && l.source.file === file

export const wired = (source: string, cue: string, file: string, ms: number, drop: number[] = []) =>
  rewritten(source, cue, (recipe) => {
    const first = recipe.find((l, i) => plays(l, file) && !drop.includes(i))
    const kept = recipe.filter((l, i) => !drop.includes(i) && (!plays(l, file) || l === first))
    const held = kept.findIndex((l) => plays(l, file))
    return held < 0 ? addLayer(kept, { file }, ms - RELEASE) : kept.map((l, i) => (i === held ? { ...l, sustain: Math.round(ms - (l.release ?? RELEASE)) } : l))
  })

export const INTEGRATION = 0.1

const OVER = 4
const TAPS = 6
const PHASES = Array.from({ length: OVER - 1 }, (_, n) => {
  const p = (n + 1) / OVER
  return Array.from({ length: 2 * TAPS }, (_, j) => {
    const x = j - TAPS + 1 - p
    return (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / TAPS))
  })
})

export function truePeak(x: Float32Array): number {
  let most = 0
  for (let i = 0; i < x.length; i++) {
    most = Math.max(most, Math.abs(x[i]))
    if (2 * Math.max(Math.abs(x[i]), Math.abs(x[i + 1] ?? 0)) < most) continue
    for (const taps of PHASES) {
      let y = 0
      for (let j = 0; j < taps.length; j++) {
        const at = i + j - TAPS + 1
        if (at >= 0 && at < x.length) y += x[at] * taps[j]
      }
      most = Math.max(most, Math.abs(y))
    }
  }
  return most
}

export function measure(samples: Float32Array | Stereo): { lufs: number; peak: number } {
  const weighted = sides(samples).map(kWeight)
  const leak = 1 - Math.exp(-1 / (INTEGRATION * RATE))
  let held = 0, most = 1e-12, peak = 1e-12
  for (let i = 0; i < weighted[0].length; i++) {
    let power = 0
    for (const k of weighted) power += k[i] * k[i]
    held += (power / weighted.length - held) * leak
    if (held > most) most = held
  }
  for (const side of sides(samples)) peak = Math.max(peak, truePeak(side))
  return { lufs: -0.691 + 10 * Math.log10(most), peak: 20 * Math.log10(peak) }
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv.includes('--golden')) {
  const held = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, { recipe: Recipe; sha: string }>
  const lines = Object.entries(held).map(([cue, { recipe }]) => `  ${JSON.stringify(cue)}: ${JSON.stringify({ recipe, sha: fingerprint(render(recipe, 1)) })}`)
  writeFileSync(GOLDEN, `{\n${lines.join(',\n')}\n}\n`)
  console.log(`rehashed ${lines.length} recipes`)
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const apply = process.argv.includes('--apply'), band = process.argv.includes('--band')
  const named = process.argv.slice(2).filter((a) => !a.startsWith('--'))
  const CUES = fileURLToPath(new URL('../client/cues.ts', import.meta.url))
  let source = readFileSync(CUES, 'utf8')
  let off = 0
  for (const [cue, recipe] of Object.entries(RECIPES as Record<string, Recipe>)) {
    const { lufs, peak } = level(recipe)
    const tier = STANDARD[cue]
    const target = targetOf(cue)
    const delta = target === null ? 0 : target - lufs
    const bad = !tier || Math.abs(delta) > SLACK
    if (bad) off++
    console.log(`${bad ? '✗' : ' '} ${cue.padEnd(16)} ${(tier ?? 'no tier').padEnd(7)} ${lufs.toFixed(1).padStart(6)} LUFS  ${target === null ? '' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} dB`.padEnd(9)} peak ${peak.toFixed(1)} dBTP`)
    if (!apply || target === null || !(bad || (band && named.includes(cue)))) continue
    const scale = band ? bandScale(recipe, target) : 10 ** (delta / 20)
    if (scale === null) { console.log(`  cannot put ${cue} on its tier by its band layers alone${recipe.some(played) ? '' : ': it has none'}`); continue }
    const next = rescaled(source, cue, scale, band)
    if (next === null) { console.log(`  cannot rescale ${cue}: not a one-line recipe`); continue }
    if (band) console.log(`  ${cue}: band layers times ${scale.toPrecision(3)}, the other layers kept`)
    source = next
  }
  for (const [bed, levels] of Object.entries(BED_LEVELS) as [Bed, number[]][]) levels.forEach((target, intensity) => {
    const samples = renderBedStereo(bed, intensity)
    const { lufs, peak } = measure(samples)
    const held = sustained(samples)
    const delta = target - held
    const bad = Math.abs(delta) > SLACK || lufs > BED_CEILING
    if (bad) off++
    console.log(`${bad ? '✗' : ' '} ${`bed:${bed}@${intensity}`.padEnd(16)} ${'bed'.padEnd(7)} ${held.toFixed(1).padStart(6)} LUFS  ${`${delta >= 0 ? '+' : ''}${delta.toFixed(1)} dB`.padEnd(9)} peak ${peak.toFixed(1)} dBTP, sustained (median 400ms); loudest moment ${lufs.toFixed(1)}`)
  })
  if (apply) writeFileSync(CUES, source)
  else if (off) { console.log(`${off} off the standard`); process.exitCode = 1 }
}
