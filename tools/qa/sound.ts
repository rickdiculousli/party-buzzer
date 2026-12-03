import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHARTS, isVoice, type Chart, type Slot } from '../../client/band/charts.ts'
import { RECIPES, STANDARD, span } from '../../client/cues.ts'
import { BEDS, bar, flatten, sixteenthOf, sizeOf, type Bed, type Sequenced } from '../../client/music.ts'
import { LOOPS } from '../../client/band/groove.ts'
import { schedule, type Layer, type Recipe } from '../../client/synth.ts'
import { encodeWav } from '../../client/wav.ts'
import { BED_LEVELS, RATE, TIERS, highpass, kWeight, measure, render, renderBed, renderStereo, sustained } from '../loudness.ts'
import { heard } from './bench/analysis.ts'
import { noteOf } from './bench/dsp.ts'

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

export const sourceOf = (l: { source: Layer['source'] }): string => (typeof l.source === 'object' ? l.source.file.split('/').pop()!.replace(/\.wav$/, '') : l.source)

export function live(recipe: Recipe): { voices: number; nodes: number; atMs: number; sounding: Record<string, number> } {
  const edges = schedule(recipe).flatMap((v) => [[v.start, 1, v.filter ? 3 : 2, sourceOf(v)], [v.stop, -1, v.filter ? -3 : -2, sourceOf(v)]] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const on: Record<string, number> = {}
  let voices = 0, nodes = 0, mostNodes = 0
  let most = { voices: 0, atMs: 0, sounding: {} as Record<string, number> }
  for (const [t, v, n, source] of edges) {
    on[source] = (on[source] ?? 0) + v
    mostNodes = Math.max(mostNodes, nodes += n)
    if ((voices += v) > most.voices) most = { voices, atMs: Math.round(t * 1000), sounding: Object.fromEntries(Object.entries(on).filter(([, count]) => count > 0)) }
  }
  return { ...most, nodes: mostNodes }
}

export const soundingText = (most: ReturnType<typeof live>): string =>
  `${most.voices} voices at ${most.atMs} ms (${Object.entries(most.sounding).map(([source, count]) => `${source} x${count}`).join(', ')})`

export function slotOf(l: Layer): Slot | undefined {
  const chart: Chart | undefined = (CHARTS as Record<string, Chart>)[sourceOf(l)]
  return typeof l.source === 'object' && chart && isVoice(chart) ? chart.slots[Math.round((l.head ?? 0) / chart.slotMs)] : undefined
}

const nameOf = (midi: number) => noteOf(440 * 2 ** ((midi - 69) / 12)).note
const lengthOf = (l: Layer) => (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0)
const tidy = (v: number) => String(Math.round(v * 100) / 100)

export function pitchOf(l: Layer): string {
  const slot = slotOf(l)
  if (slot !== undefined) return typeof slot === 'number' ? nameOf(slot) : slot
  if (l.freq === undefined || l.source === 'noise' || typeof l.source === 'object') return ''
  const at = (hz: number) => {
    const n = noteOf(hz)
    return `${n.note}${n.cents ? `${n.cents > 0 ? '+' : ''}${n.cents}c` : ''}`
  }
  return `${at(l.freq)}${l.freqTo ? `>${at(l.freqTo)}` : ''}`
}

const STRUM_MS = 15

export function weights(onsetsMs: number[], totalMs: number): number[] {
  const gaps = [...onsetsMs, totalMs].map((t, i, all) => Math.round(t) - Math.round(i ? all[i - 1] : 0)).filter((gap, i) => i > 0 || gap > 0)
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  const unit = gaps.reduce(gcd)
  return gaps.map((gap) => gap / unit)
}

export function strudelOf(recipe: Recipe): string | null {
  const tones = recipe.filter((l) => typeof l.source === 'string' && l.source !== 'noise' && l.freq !== undefined && !l.freqTo)
  if (!tones.length) return null
  const starts = tones.map((l) => Math.round(l.delay ?? 0)).sort((a, b) => a - b)
  const onsets = starts.filter((t, i) => !i || t - starts[i - 1] > STRUM_MS)
  const total = Math.ceil(span(recipe))
  const steps = weights(onsets, total)
  const rest = steps.length > onsets.length ? [`~@${steps[0]}`] : []
  const held = steps.slice(rest.length)
  const unit = (total - onsets.at(-1)!) / held.at(-1)!
  const chords = onsets.map((t, i) => tones.filter((l) => Math.round(l.delay ?? 0) >= t && Math.round(l.delay ?? 0) < (onsets[i + 1] ?? Infinity)))
  const notes = chords.map((chord, i) => {
    const names = [...new Set(chord.map((l) => noteOf(l.freq!).note.toLowerCase()))]
    return `${names.length > 1 ? `[${names.join(',')}]` : names[0]}@${held[i]}`
  })
  const clips = chords.map((chord, i) => `${tidy(Math.max(...chord.map(lengthOf)) / (held[i] * unit))}@${held[i]}`)
  return `setcpm(60/${tidy(total / 1000)})\n\nnote("${[...rest, ...notes].join(' ')}")\n  .clip("${[...rest.map((r) => r.replace('~', '1')), ...clips].join(' ')}")`
}

export function sheet(recipe: Recipe): string[] {
  const rows = recipe.map((l, i) => {
    const { source: _s, freq: _f, freqTo: _t, glide: _g, delay, attack, decay, level, sustain, release, gain, head: _h, filter, ...rest } = l
    return [
      String(i), typeof l.source === 'object' ? `file ${sourceOf(l)}` : l.source === 'noise' ? 'noise' : `tone ${l.source}`, pitchOf(l) || '-',
      tidy(delay ?? 0), tidy(lengthOf(l)), `a${attack ?? 0} d${decay ?? 0} l${level ?? 0} s${sustain ?? 0} r${release ?? 0}`, String(gain ?? 1),
      [filter ? `${filter.type} ${filter.freq}${filter.freqTo ? `>${Math.round(filter.freqTo)}` : ''}` : '', ...Object.entries(rest).map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : v}`)].filter(Boolean).join(', '),
    ]
  })
  const head = ['#', 'layer', 'pitch', 'at ms', 'length', 'attack decay level sustain release', 'gain', 'filter and sends']
  const wide = head.map((h, c) => Math.max(h.length, ...rows.map((r) => r[c].length)))
  return [head, ...rows].map((r) => `  ${r.map((cell, c) => cell.padEnd(wide[c])).join('  ').trimEnd()}`)
}

export function players(bed: Sequenced, intensity: number, bars = 16): string[] {
  const by = new Map<string, { hits: number; pitches: Set<string>; slots: Set<Slot>; longest: number }>()
  for (let b = 0; b < bars; b++) for (const n of bar(bed, b, intensity)) for (const l of n.layers) {
    const key = `${n.part} ${sourceOf(l)}`, slot = slotOf(l)
    const row = by.get(key) ?? { hits: 0, pitches: new Set(), slots: new Set(), longest: 0 }
    row.hits++
    if (slot !== undefined) row.slots.add(slot)
    else if (pitchOf(l)) row.pitches.add(pitchOf(l))
    row.longest = Math.max(row.longest, lengthOf(l))
    by.set(key, row)
  }
  return [...by].map(([key, row]) => {
    const [part, source] = key.split(' ')
    const slots = [...row.slots].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : 0))
    return `    ${part.padEnd(7)} ${source.padEnd(16)} ${String(row.hits).padStart(4)} notes, longest ${Math.round(row.longest)} ms | ${slots.length ? `slots ${slots.join(' ')}` : [...row.pitches].join(' ') || 'no pitch'}`
  })
}

export function parts(bed: Sequenced, intensity: number, bars = 16): string[] {
  const len = sixteenthOf(bed) * 16
  const layers = Array.from({ length: bars }, (_, b) => bar(bed, b, intensity).flatMap((n) => n.layers.map((l) => ({ part: n.part as string, source: sourceOf(l), layer: { ...l, delay: (l.delay ?? 0) + (n.t + b * len) * 1000 } })))).flat()
  const row = (label: string, of: typeof layers) => {
    const samples = renderStereo(of.map((l) => l.layer)), { lufs, peak } = measure(samples), { phon, heldPhon } = heard({ rate: RATE, ...samples })
    return `    ${label.padEnd(26)} sustained ${sustained(samples).toFixed(1).padStart(6)}  loudest ${lufs.toFixed(1).padStart(6)}  peak ${peak.toFixed(1).padStart(6)} | heard ${phon.toFixed(1).padStart(5)} phon, held ${heldPhon?.toFixed(1).padStart(5) ?? '    -'}`
  }
  return [row('all', layers), ...[...new Set(layers.map((l) => l.part))].flatMap((part) => {
    const mine = layers.filter((l) => l.part === part), sources = [...new Set(mine.map((l) => l.source))]
    return [row(part, mine), ...(sources.length > 1 ? sources.map((source) => row(`  ${part} ${source}`, mine.filter((l) => l.source === source))) : [])]
  })]
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export function score(bed: Sequenced, index: number, intensity: number): string[] {
  const len = sixteenthOf(bed)
  const lines = new Map<string, string[]>()
  for (const n of bar(bed, index, intensity)) {
    const slot = slotOf(n.layers[0])
    const f = n.layers[0].freq, midi = typeof slot === 'number' ? slot : f === undefined ? NaN : Math.round(69 + 12 * Math.log2(f / 440))
    const pitched = n.part !== 'tic' && Number.isFinite(midi)
    const name = pitched ? `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}` : ''
    lines.set(n.part, [...(lines.get(n.part) ?? []), `${name}@${Math.floor(n.t / len + 1e-6)}`])
  }
  return [...lines].map(([part, notes]) => `    bar ${index + 1} ${part.padEnd(6)} ${notes.join(' ')}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const wav = args.find((a) => a === '--wav' || a.startsWith('--wav='))
  const dir = wav === undefined ? null : wav.split('=')[1] || '.qa/sound'
  const detail = args.includes('--detail'), notes = args.includes('--notes'), split = args.includes('--parts')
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
    if (notes) console.log([`${cue}: ${recipe.length} layers over ${Math.ceil(span(recipe))} ms`, ...sheet(recipe), ...(strudelOf(recipe) ? ['  its steady tones as a chart:', strudelOf(recipe)!.replace(/^/gm, '    ')] : [])].join('\n'))
    else report(cue, render(recipe), `${tier}${target === null ? '' : ` ${target}`}`)
  }

  for (const word of words) {
    const m = word.match(/^bed(?::(\w+))?(?:@([\d.]+))?$/)
    if (!m) continue
    for (const bed of Object.keys(BEDS) as Bed[]) {
      if (m[1] && m[1] !== bed) continue
      for (const intensity of m[2] ? [Number(m[2])] : [0, 0.5, 1]) {
        const [empty, full] = BED_LEVELS[bed]
        if (bed === 'groove') {
          const loops = LOOPS.filter((l) => l.sizes.includes(sizeOf(intensity)))
          if (notes) console.log(`bed:groove@${intensity}: the ${sizeOf(intensity)} band plays the loops of client/band/groove.strudel: ${loops.map((l) => `${l.name} (${l.bars} ${l.bars === 1 ? 'bar' : 'bars'})`).join(', ')}`)
          else report(`bed:groove@${intensity}`, renderBed(bed, intensity), 'loudest 100ms', ` | sustained ${sustained(renderBed(bed, intensity)).toFixed(1)} LUFS (median 400ms${intensity === 0 ? `; its level is ${empty}` : intensity === 1 ? `; its level is ${full}` : ''}) | ${loops.length} loops at the ${sizeOf(intensity)} size`)
          continue
        }
        const most = live(flatten(bed, 16, intensity))
        if (notes) {
          console.log(`bed:${bed}@${intensity}: a sixteenth is ${tidy(sixteenthOf(bed) * 1000)} ms; each part and what plays it over 16 bars, then the first loop by sixteenth`)
          console.log(players(bed, intensity).join('\n'))
          for (let b = 0; b < BEDS[bed].bars; b++) console.log(score(bed, b, intensity).join('\n'))
          continue
        }
        const samples = renderBed(bed, intensity)
        report(`bed:${bed}@${intensity}`, samples, 'loudest 100ms',
          ` | sustained ${sustained(samples).toFixed(1)} LUFS (median 400ms${intensity === 0 ? `; its level is ${empty}` : intensity === 1 ? `; its level is ${full}` : ''}) | most at once: ${soundingText(most)}, ${most.nodes} nodes`)
        if (split) console.log(parts(bed, intensity).join('\n'))
      }
    }
  }
}
