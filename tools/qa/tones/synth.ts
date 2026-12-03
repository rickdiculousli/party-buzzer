import type { Layer } from '../../../client/synth.ts'
import { soundText, type Sound } from '../../band/sounds.ts'

type Range = { min: number; max: number; unit: string; what: string }
type Words = { one: readonly string[]; what: string }

const r = (min: number, max: number, unit: string, what: string): Range => ({ min, max, unit, what })

export const WAVES = ['sine', 'triangle', 'square', 'sawtooth', 'noise'] as const
const FILTERS = ['lowpass', 'highpass', 'bandpass', 'lowshelf', 'highshelf', 'peaking', 'notch', 'allpass'] as const

export const FIELDS: Record<string, Range | Words> = {
  source: { one: WAVES, what: 'the waveform; noise is a hiss with no pitch' },
  freq: r(20, 20000, 'Hz', 'its pitch at the start; every source but noise has one'),
  freqTo: r(20, 20000, 'Hz', 'the pitch it glides to by its end'),
  glide: { one: ['lin', 'exp'], what: 'how it glides to freqTo; exp moves evenly through the octaves' },
  delay: r(0, 10000, 'ms', 'when it starts, after the cue starts'),
  attack: r(0, 5000, 'ms', 'its rise from silence to its peak'),
  decay: r(0, 10000, 'ms', 'its fall from the peak to level'),
  level: r(0, 1, 'share of the peak', 'where the decay settles; 0 falls on to silence'),
  sustain: r(0, 10000, 'ms', 'how long it stays at level'),
  release: r(0, 10000, 'ms', 'its fall from level to silence'),
  gain: r(0, 4, 'times', 'how loud it is against the other layers; the version as a whole is levelled'),
  head: r(0, 1000, 'ms', 'where a noise layer starts in the noise table, so it hisses the same every time'),
  'filter.type': { one: FILTERS, what: 'the filter on this layer' },
  'filter.freq': r(20, 20000, 'Hz', 'where the filter acts at the start'),
  'filter.freqTo': r(20, 20000, 'Hz', 'where it acts by the end'),
  'filter.q': r(0.0001, 30, 'times', 'how sharp the filter is; 0.7 gentle, 10 and over rings'),
  'fm.ratio': r(0.25, 16, 'times the pitch', 'a second sine bending a sine layer\'s pitch; whole numbers ring like bells, others clang'),
  'fm.index': r(0, 24, 'times', 'how hard it bends; 0 is off, 2 to 5 a bell'),
  'fm.decay': r(0, 10000, 'ms', 'how fast the bending dies away, leaving the plain sine'),
  drive: r(0, 24, 'times', 'saturation; 2 to 4 warm, 10 and over a buzz'),
  pan: r(-1, 1, 'left to right', 'where it sits; 0 is the middle'),
  room: r(0, 1, 'share', 'how much goes into the small room'),
  hall: r(0, 1, 'share', 'how much goes into the large hall'),
}

export const MAX_LAYERS = 16
export const MAX_MS = 8000

const isRange = (f: Range | Words): f is Range => 'min' in f
const range = (f: Range) => `${f.min} to ${f.max}${f.unit === 'ms' || f.unit === 'Hz' ? ` ${f.unit}` : ''}`

export const fieldsText = () => Object.entries(FIELDS).map(([k, f]) => `- \`${k}\`: ${isRange(f) ? `${range(f)}${f.unit === 'ms' || f.unit === 'Hz' ? '' : ` (${f.unit})`}` : f.one.join(', ')}. ${f.what[0].toUpperCase()}${f.what.slice(1)}.`).join('\n')

const NESTED = { filter: ['type', 'freq', 'freqTo', 'q'], fm: ['ratio', 'index', 'decay'] } as const
const TOP = Object.keys(FIELDS).filter((k) => !k.includes('.'))

const lengthOf = (l: Layer) => (l.delay ?? 0) + (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0)

export function checkLayers(json: string): { layers: Layer[] } | { errors: string[] } {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch (e) {
    return { errors: [`--layers is not JSON: ${(e as Error).message}. Pass the whole list of layers, [{"source": "sine", ...}, ...], in single quotes`] }
  }
  if (!Array.isArray(raw) || !raw.length) return { errors: ['--layers is a list of one or more layers, [{"source": "sine", ...}, ...]'] }
  if (raw.length > MAX_LAYERS) return { errors: [`a sound has at most ${MAX_LAYERS} layers; this has ${raw.length}`] }
  const errors: string[] = []
  raw.forEach((l: unknown, i) => {
    const at = `layer ${i}`
    if (!l || typeof l !== 'object' || Array.isArray(l)) return errors.push(`${at} is not an object of fields`)
    const o = l as Record<string, unknown>
    const check = (key: string, v: unknown) => {
      const f = FIELDS[key]
      if (!f) return
      if (isRange(f)) {
        if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(`${at}: ${key} is a number (${range(f)}), not ${JSON.stringify(v)}`)
        else if (v < f.min || v > f.max) errors.push(`${at}: ${key} ${v} is outside ${range(f)}${f.unit === 'ms' || f.unit === 'Hz' ? '' : ` ${f.unit}`}`)
      } else if (!f.one.includes(v as string)) errors.push(`${at}: ${key} is one of ${f.one.join(', ')}, not ${JSON.stringify(v)}`)
    }
    for (const [k, v] of Object.entries(o)) {
      if (k in NESTED) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) { errors.push(`${at}: ${k} is an object of ${NESTED[k as keyof typeof NESTED].join(', ')}`); continue }
        for (const [n, x] of Object.entries(v as Record<string, unknown>)) {
          if (!(NESTED[k as keyof typeof NESTED] as readonly string[]).includes(n)) errors.push(`${at}: ${k} has no field ${n}; its fields are ${NESTED[k as keyof typeof NESTED].join(', ')}`)
          else check(`${k}.${n}`, x)
        }
      } else if (!TOP.includes(k)) errors.push(`${at}: no field ${k}${k === 'source' ? '' : `; a layer's fields are ${[...TOP, ...Object.keys(NESTED)].join(', ')}`}`)
      else check(k, v)
    }
    if (!('source' in o)) errors.push(`${at}: no source; it is one of ${WAVES.join(', ')}`)
    else if (typeof o.source === 'object') errors.push(`${at}: a file layer belongs to the band; a synth layer is one of ${WAVES.join(', ')}`)
    if (o.source !== 'noise' && WAVES.includes(o.source as never) && o.freq === undefined) errors.push(`${at}: a ${o.source} needs freq, its pitch in Hz`)
    if (o.source === 'noise' && (o.freq !== undefined || o.freqTo !== undefined)) errors.push(`${at}: noise has no pitch, so no freq or freqTo; shape it with a filter`)
    if (o.glide !== undefined && o.freqTo === undefined) errors.push(`${at}: glide needs freqTo, the pitch it glides to`)
    if (o.fm !== undefined && o.source !== 'sine') errors.push(`${at}: fm bends only a sine`)
    if (o.fm && typeof o.fm === 'object' && ((o.fm as Record<string, unknown>).ratio === undefined || (o.fm as Record<string, unknown>).index === undefined)) errors.push(`${at}: fm needs both ratio and index`)
    if (o.filter && typeof o.filter === 'object' && ((o.filter as Record<string, unknown>).type === undefined || (o.filter as Record<string, unknown>).freq === undefined)) errors.push(`${at}: filter needs both type and freq`)
    if (o.head !== undefined && o.source !== 'noise') errors.push(`${at}: head places a noise layer in its table; a ${o.source} has none`)
  })
  if (errors.length) return { errors }
  const layers = raw as Layer[]
  const longest = Math.max(...layers.map(lengthOf))
  if (longest > MAX_MS) return { errors: [`the sound runs ${Math.round(longest)} ms from the cue's start (delay plus attack, decay, sustain and release); at most ${MAX_MS}`] }
  return { layers }
}

export type Played = { at: number; midi: number | null; ms: number; gain: number }

const OSCILLATORS = ['sine', 'triangle', 'square', 'sawtooth']
const STRUM_MS = 15
const PARTIAL = 1.95
const midiOf = (hz: number) => 69 + 12 * Math.log2(hz / 440)
const life = (l: Layer) => (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0)
const steady = (l: Layer) => OSCILLATORS.includes(l.source as string) && l.freq !== undefined && (l.freqTo === undefined || Math.abs(midiOf(l.freqTo) - midiOf(l.freq)) < 0.5)

export function playedOf(layers: Layer[]): { pitched: boolean; notes: Played[] } {
  const tones = layers.filter(steady).sort((a, b) => (a.delay ?? 0) - (b.delay ?? 0) || a.freq! - b.freq!)
  if (tones.length) {
    const notes: (Played & { hz: number })[] = []
    for (const l of tones) {
      const at = l.delay ?? 0, gain = l.gain ?? 1
      const under = notes.find((n) => Math.abs(n.at - at) <= STRUM_MS && l.freq! / n.hz >= PARTIAL && gain <= n.gain)
      if (under) { under.ms = Math.max(under.ms, life(l)); continue }
      notes.push({ at, midi: Math.round(midiOf(l.freq!)), ms: life(l), gain, hz: l.freq! })
    }
    return { pitched: true, notes: notes.map(({ hz: _, ...n }) => n).sort((a, b) => a.at - b.at || a.midi! - b.midi!) }
  }
  const hits: Played[] = []
  for (const l of [...layers].sort((a, b) => (a.delay ?? 0) - (b.delay ?? 0))) {
    const at = l.delay ?? 0, near = hits.find((h) => Math.abs(h.at - at) <= STRUM_MS)
    if (near) { near.ms = Math.max(near.ms, life(l)); near.gain += l.gain ?? 1 }
    else hits.push({ at, midi: null, ms: life(l), gain: l.gain ?? 1 })
  }
  return { pitched: false, notes: hits }
}

const NAMES = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b']
export const noteName = (midi: number) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`

export function linesOf(played: Played[], sound: string): { cycleMs: number; onsetMs: number; lines: string[] } {
  const onsetMs = Math.min(...played.map((p) => p.at)), cycleMs = Math.ceil(Math.max(...played.map((p) => p.at + p.ms)) - onsetMs)
  const loud = Math.max(...played.map((p) => p.gain))
  const lines = played.map((p) => {
    const at = Math.round(p.at - onsetMs), len = Math.max(1, Math.min(Math.round(p.ms), cycleMs - at)), rest = cycleMs - at - len
    const steps = [...(at ? [`~@${at}`] : []), `${p.midi === null ? '0' : noteName(p.midi)}@${len}`, ...(rest ? [`~@${rest}`] : [])].join(' ')
    return `$: ${p.midi === null ? 'n' : 'note'}("${steps}").velocity(${Math.max(0.05, Math.round((p.gain / loud) * 100) / 100)}).apply(${sound})`
  })
  return { cycleMs, onsetMs, lines }
}

export const chartText = (cycleMs: number, sound: string, decl: Sound, lines: string[]) => `setcpm(60/${cycleMs / 1000})\n\n${soundText(sound, decl)}\n\n${lines.join('\n')}\n`
