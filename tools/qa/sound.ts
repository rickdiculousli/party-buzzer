import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RECIPES, STANDARD } from '../../client/cues.ts'
import { BEDS, bar, flatten, sixteenthOf, type Bed } from '../../client/music.ts'
import { schedule, type Recipe } from '../../client/synth.ts'
import { encodeWav } from '../../client/wav.ts'
import { BED_LEVELS, RATE, TIERS, highpass, kWeight, measure, render, renderBed, sustained } from '../loudness.ts'

const BANDS = [[0, 120, 'sub'], [120, 400, 'low'], [400, 2000, 'mid'], [2000, 5000, 'presence'], [5000, 24000, 'air']] as const

function power(x: Float32Array): Float64Array {
  let n = 1
  while (n < x.length) n <<= 1
  const re = new Float64Array(n), im = new Float64Array(n)
  re.set(x)
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k)
      const p = i + k, q = p + len / 2
      const tr = re[q] * c - im[q] * s, ti = re[q] * s + im[q] * c
      re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti
    }
  }
  const out = new Float64Array(n / 2)
  for (let i = 0; i < n / 2; i++) out[i] = re[i] ** 2 + im[i] ** 2
  return out
}

function envelope(samples: Float32Array, win: number): number[] {
  const env: number[] = []
  for (let i = 0; i < samples.length; i += win) {
    let sum = 0
    for (let j = i; j < Math.min(samples.length, i + win); j++) sum += samples[j] ** 2
    env.push(Math.sqrt(sum / win))
  }
  return env
}

export function character(samples: Float32Array) {
  const env = envelope(samples, RATE / 200)
  const peak = Math.max(...env, 1e-12)
  const ms = (i: number) => i * 5
  const onset = env.findIndex((e) => e > peak * 0.01)
  const end = env.length - 1 - [...env].reverse().findIndex((e) => e > peak * 0.001)
  const attack = env.findIndex((e) => e >= peak * 0.9) - onset
  const held = env.slice(onset, end + 1).filter((e) => e > peak / Math.sqrt(10)).length / Math.max(1, end - onset + 1)
  const audible = env.findLastIndex((e) => e > peak * 0.1) - env.findIndex((e) => e > peak * 0.1) + 1

  const spec = power(samples)
  const hz = (i: number) => (i * RATE) / (2 * spec.length)
  let total = 0, weighted = 0, logSum = 0, count = 0, linSum = 0, speaker = 0
  const bands = BANDS.map(() => 0)
  for (let i = 1; i < spec.length; i++) {
    const f = hz(i), p = spec[i]
    total += p
    weighted += p * f
    bands[BANDS.findIndex(([lo, hi]) => f >= lo && f < hi)] += p
    if (f >= 600 && f < 4000) speaker += p
    if (f >= 100 && f <= 8000) { logSum += Math.log(p + 1e-30); linSum += p; count++ }
  }
  const share = (k: number) => bands[k] / (total || 1)
  return {
    onsetMs: ms(Math.max(0, onset)),
    attackMs: ms(Math.max(0, attack)),
    lengthMs: ms(Math.max(0, end - onset)),
    audibleMs: ms(Math.max(0, audible)),
    held,
    centroidHz: weighted / (total || 1),
    flatness: Math.exp(logSum / count) / (linSum / count || 1),
    phone: share(2) + share(3) + share(4),
    speaker: speaker / (total || 1),
    bands: Object.fromEntries(BANDS.map(([, , name], k) => [name, share(k)])),
  }
}

export function partials(samples: Float32Array, most = 8): { hz: number; db: number }[] {
  const spec = power(samples)
  const fine = RATE / (2 * spec.length)
  const per = Math.max(1, Math.round(6 / fine)), width = fine * per
  const coarse = new Float64Array(Math.floor(spec.length / per))
  for (let i = 0; i < coarse.length * per; i++) coarse[Math.floor(i / per)] += spec[i]
  const smooth = Math.max(1, Math.round(12 / width)), gap = Math.max(2, Math.round(40 / width))
  const sums = coarse.map((_, i) => coarse.subarray(Math.max(0, i - smooth), i + smooth + 1).reduce((a, v) => a + v, 0))
  const top = sums.reduce((a, v) => Math.max(a, v), 1e-30)
  const found: { hz: number; db: number }[] = []
  for (let i = gap; i < sums.length - gap; i++) {
    if (sums[i] <= top * 1e-4 || sums.subarray(i - gap, i + gap + 1).some((v) => v > sums[i])) continue
    found.push({ hz: Math.round((i + 0.5) * width), db: Math.round(10 * Math.log10(sums[i] / top)) })
  }
  return found.sort((a, b) => b.db - a.db).slice(0, most).sort((a, b) => a.hz - b.hz)
}

export function strip(samples: Float32Array, columns = 80): { ms: number; text: string } {
  const win = Math.max(RATE / 200, Math.ceil(samples.length / columns))
  const env = envelope(samples, win)
  const peak = Math.max(...env, 1e-12)
  const text = env.map((e) => ' ▁▂▃▄▅▆▇█'[Math.max(0, Math.min(8, 8 + Math.ceil(20 * Math.log10(e / peak + 1e-12) / 6)))]).join('')
  return { ms: (win * 1000) / RATE, text }
}

export function curve(samples: Float32Array, columns = 40): { ms: number; db: number[] } {
  const k = kWeight(samples)
  const win = Math.max(RATE / 20, Math.ceil(samples.length / columns / (RATE / 20)) * (RATE / 20))
  const db: number[] = []
  for (let i = 0; i < k.length; i += win) {
    let sum = 0
    for (let j = i; j < Math.min(k.length, i + win); j++) sum += k[j] * k[j]
    db.push(Math.round(-0.691 + 10 * Math.log10(sum / win + 1e-12)))
  }
  return { ms: (win * 1000) / RATE, db }
}

export function live(recipe: Recipe): { voices: number; nodes: number } {
  const edges = schedule(recipe).flatMap((v) => [[v.start, 1, v.filter ? 3 : 2], [v.stop, -1, v.filter ? -3 : -2]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let voices = 0, nodes = 0, mostVoices = 0, mostNodes = 0
  for (const [, v, n] of edges) {
    mostVoices = Math.max(mostVoices, voices += v)
    mostNodes = Math.max(mostNodes, nodes += n)
  }
  return { voices: mostVoices, nodes: mostNodes }
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export function score(bed: Bed, index: number, intensity: number, seed = 1): string[] {
  const len = sixteenthOf(bed)
  const lines = new Map<string, string[]>()
  for (const n of bar(bed, index, intensity, seed)) {
    const f = n.layers[0].freq, midi = f === undefined ? NaN : Math.round(69 + 12 * Math.log2(f / 440))
    const pitched = !['kick', 'hat', 'rim', 'tic', 'riser'].includes(n.part) && Number.isFinite(midi)
    const name = pitched ? `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1 - (n.part === 'tine' ? 2 : 0)}` : ''
    lines.set(n.part, [...(lines.get(n.part) ?? []), `${name}@${Math.floor(n.t / len + 1e-6)}`])
  }
  return [...lines].map(([part, notes]) => `    bar ${index + 1} ${part.padEnd(6)} ${notes.join(' ')}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const wav = args.find((a) => a === '--wav' || a.startsWith('--wav='))
  const dir = wav === undefined ? null : wav.split('=')[1] || '.qa/sound'
  const detail = args.includes('--detail')
  const words = args.filter((a) => !a.startsWith('--'))
  const pct = (v: number) => `${Math.round(v * 100)}%`.padStart(4)
  if (dir) mkdirSync(dir, { recursive: true })

  const report = (name: string, samples: Float32Array, standard: string, extra = '') => {
    const { lufs, peak } = measure(samples)
    const c = character(samples)
    console.log(`${name.padEnd(15)} ${lufs.toFixed(1).padStart(6)} LUFS (${standard}) peak ${peak.toFixed(1)}dBFS | onset ${c.onsetMs}ms attack ${c.attackMs}ms length ${c.lengthMs}ms audible ${c.audibleMs}ms held ${pct(c.held)} | centroid ${Math.round(c.centroidHz)}Hz flatness ${c.flatness.toFixed(2)} phone ${pct(c.phone)} | ${Object.entries(c.bands).map(([k, v]) => `${k} ${pct(v)}`).join(' ')}${extra}`)
    if (detail) {
      const s = strip(samples)
      const l = curve(samples)
      console.log(`  on a TV (120Hz highpass) ${measure(highpass(samples, 120)).lufs.toFixed(1)} LUFS, on a phone (400Hz) ${measure(highpass(samples, 400)).lufs.toFixed(1)} | 600Hz-4kHz ${pct(c.speaker)} | partials ${partials(samples).map((p) => `${p.hz}Hz ${p.db}dB`).join(', ')}`)
      console.log(`  loudness, LUFS per ${Math.round(l.ms)}ms: ${l.db.filter((d) => d > -80).join(' ')}`)
      console.log(`  envelope, ${Math.round(s.ms)}ms a column, 6dB a step: |${s.text}|`)
    }
    if (dir) writeFileSync(join(dir, `${name.replace(/[:@]/g, '-')}.wav`), Buffer.from(encodeWav(samples, RATE)))
  }

  for (const [cue, recipe] of Object.entries(RECIPES as Record<string, Recipe>)) {
    if (words.length && !words.some((w) => cue.includes(w))) continue
    const tier = STANDARD[cue] ?? 'no tier'
    const target = tier in TIERS ? TIERS[tier as keyof typeof TIERS] : null
    report(cue, render(recipe), `${tier}${target === null ? '' : ` ${target}`}`)
  }

  for (const word of words) {
    const m = word.match(/^bed(?::(\w+))?(?:@([\d.]+))?$/)
    if (!m) continue
    for (const bed of Object.keys(BEDS) as Bed[]) {
      if (m[1] && m[1] !== bed) continue
      for (const intensity of m[2] ? [Number(m[2])] : [0, 0.5, 1]) {
        const samples = renderBed(bed, intensity)
        const [empty, full] = BED_LEVELS[bed]
        const most = live(flatten(bed, 16, intensity, 1))
        report(`bed:${bed}@${intensity}`, samples, 'loudest 100ms',
          ` | sustained ${sustained(samples).toFixed(1)} LUFS (median 400ms${intensity === 0 ? `; its level is ${empty}` : intensity === 1 ? `; its level is ${full}` : ''}) | most at once: ${most.voices} voices, ${most.nodes} nodes`)
        if (detail) for (let b = 0; b < BEDS[bed].bars; b++) console.log(score(bed, b, intensity).join('\n'))
      }
    }
  }
}
