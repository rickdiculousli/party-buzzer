import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decodeWav, encodeWav } from '../bench/audio.ts'
import { envelope, heard } from '../bench/analysis.ts'
import { db20, type Pcm } from '../bench/dsp.ts'
import { open as openEngine, type Session as Engine } from '../bench/engine.ts'
import { slotPcm } from '../../band/slots.ts'
import { mulberry32 } from '../../../shared/random.ts'
import type { Part, ToneSet, Tune } from './set.ts'

const LEAD_S = 0.2
const TAIL_S = 3
const SEED = 1
export const BED_SEED = Math.floor(mulberry32(SEED)() * 2 ** 31)
export const LIMITER_MS = 6
const LEVEL_TOL = 0.2
export const LEVEL_MAX_DB = 20
const SHAPE_POINTS = 48
const SHAPE_FLOOR = -48

export { spriteChart } from './chart.ts'

export type RefChart = { notes: number[]; control?: 'n'; voice: string; hold: number; sound: string }

export function refChart(text: string, slotMs: number, slots = 0): RefChart {
  const pitched = text.match(/note\("<([-\d.\s]+)>"\)(\.[^\n]*)/), hits = text.match(/^\s*s\("([^"]+)"\)(\.[^\n]*)?$/m)
  const chain = pitched?.[2] ?? hits?.[2] ?? ''
  if (!pitched && !hits) throw new Error('the chart is not note("<n n ...>") or s("<sound:n ...>") followed by its controls')
  const clip = chain.match(/\.clip\(([\d.]+)\)/)
  const hold = clip ? Math.round(Number(clip[1]) * slotMs) : slotMs
  const rest = chain.replace(/\.clip\([^)]*\)/, '').replace(/\.gain\(("[^"]*"|[^)]*)\)/, '').trim()
  if (pitched) {
    const sound = rest.match(/^\.s\("([a-z0-9_]+)"\)/)
    if (!sound) throw new Error('the chart\'s controls do not start with .s("<sound>")')
    return { notes: pitched[1].trim().split(/\s+/).map(Number), voice: rest, hold, sound: sound[1] }
  }
  const words = hits![1].replace(/^<|>$/g, '').trim().split(/\s+/), each = words.map((w) => w.match(/^([a-z0-9_]+)(?::(\d+))?$/))
  if (each.some((m) => !m) || new Set(each.map((m) => m![1])).size !== 1) throw new Error(`the chart's s("${hits![1]}") is not one sound with a variant per slot`)
  const notes = each.map((m) => Number(m![2] ?? 0))
  const filled = notes.length === 1 && slots > 1 ? Array<number>(slots).fill(notes[0]) : notes
  if (slots && filled.length !== slots) throw new Error(`the chart plays ${filled.length} hits for ${slots} slots`)
  return { notes: filled, control: 'n', voice: `.s("${each[0]![1]}")${rest}`, hold, sound: each[0]![1] }
}

export function fold(p: Pcm, from: number, loop: number): Pcm {
  const one = (x: Float32Array) => {
    const out = x.slice(from, from + loop)
    for (let i = from + loop; i < x.length; i++) out[(i - from) % loop] += x[i]
    return out
  }
  const left = one(p.left)
  return { rate: p.rate, left, right: p.right === p.left ? left : one(p.right) }
}

export function minus(a: Pcm, b: Pcm): Pcm {
  const one = (x: Float32Array, y: Float32Array) => x.map((v, i) => v - (y[i] ?? 0))
  return { rate: a.rate, left: one(a.left, b.left), right: one(a.right, b.right) }
}

export const phonOf = (p: Pcm) => heard(p).phon

export function levelSlots(p: Pcm, slotMs: number, want: number[], loudness = phonOf, spanMs = slotMs): { pcm: Pcm; quiet: number[]; gains: number[] } {
  const len = Math.round((slotMs / 1000) * p.rate), span = Math.min(len, Math.round((spanMs / 1000) * p.rate))
  const gains = want.map((target, i) => {
    const seg = p.left.slice(i * len, i * len + span)
    let g = 1
    for (let round = 0; round < 4; round++) {
      const off = target - loudness({ rate: p.rate, left: seg, right: seg })
      if (!Number.isFinite(off)) return Infinity
      if (Math.abs(off) <= LEVEL_TOL) break
      const step = 10 ** (off / 20)
      for (let k = 0; k < seg.length; k++) seg[k] *= step
      g *= step
    }
    return g
  })
  const sorted = gains.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) throw new Error('every note of the sprite is silent')
  const median = sorted[Math.floor((sorted.length - 1) / 2)]
  const quiet = gains.flatMap((g, i) => (20 * Math.log10(g / median) > LEVEL_MAX_DB ? [i] : []))
  const x = Float32Array.from(p.left)
  const used = gains.map((g, i) => (quiet.includes(i) ? median : g))
  used.forEach((k, i) => { for (let j = i * len; j < Math.min(x.length, (i + 1) * len); j++) x[j] *= k })
  return { pcm: { rate: p.rate, left: x, right: x }, quiet, gains: used }
}

export function shapeOf(x: Float32Array, rate: number, ms: number): number[] {
  const hop = ms / SHAPE_POINTS, e = envelope(x, rate, hop, hop * 2)
  return Array.from({ length: SHAPE_POINTS }, (_, i) => Math.max(SHAPE_FLOOR, Math.round(db20((e.rms[i] ?? 0) / e.peak))))
}

export function ringMs(x: Float32Array, rate: number, floorDb: number): number {
  const e = envelope(x, rate, 1, 4), limit = e.peak * 10 ** (-floorDb / 20)
  let last = 0
  for (let i = 0; i < e.rms.length; i++) if (e.rms[i] > limit) last = i
  return (last + 1) * e.hop * 1000
}

export function cutSlots(p: Pcm, fromMs: number, toMs: number, count: number, fadeMs: number): Pcm {
  const at = (ms: number) => Math.round((ms / 1000) * p.rate)
  const from = at(fromMs), to = at(toMs), fade = Math.min(to, at(fadeMs)), x = new Float32Array(to * count)
  for (let i = 0; i < count; i++) {
    x.set(p.left.subarray(i * from, i * from + Math.min(to, from)), i * to)
    for (let k = 0; k < fade; k++) x[(i + 1) * to - fade + k] *= 1 - (k + 1) / fade
  }
  return { rate: p.rate, left: x, right: x }
}

export type Gaps = { shortest: number; usual: number }

export function gapsOf(onsets: number[], loopMs: number): Gaps | null {
  const at = [...onsets].sort((x, y) => x - y)
  if (!at.length) return null
  const gaps = at.map((t, i) => Math.round(i + 1 < at.length ? at[i + 1] - t : loopMs - t + at[0])).filter((g) => g > 0).sort((x, y) => x - y)
  return gaps.length ? { shortest: gaps[0], usual: gaps[Math.floor((gaps.length - 1) / 2)] } : null
}

export const noteSlot = (part: Pick<Part, 'slots' | 'note' | 'slotMs'>, sprite: Pcm) => slotPcm(sprite, part.slotMs, part.slots.indexOf(part.note))

export const peakOf = (p: Pcm) => {
  let most = 0
  for (const x of [p.left, p.right]) for (const v of x) most = Math.max(most, Math.abs(v))
  return most
}

type Voice = { channels: 1 | 2; slotMs: number; slots: readonly (number | string)[]; transpose?: number }

const SIXTEENTH = 'export function sixteenth('

export type Stand = { voice: string; k: number; slot?: string; tone?: boolean }

export function onlyParts(music: string): string {
  if (!music.includes(SIXTEENTH)) throw new Error('client/music.ts at this commit has no sixteenth() to pick parts from')
  return `${music.replace(SIXTEENTH, 'function everyPart(')}
export function sixteenth(bed: Bed, n: number, intensity: number, seed: number): Note[] {
  const { benchParts: only, benchSteps: steps, benchStand: stand } = globalThis as { benchParts?: string[]; benchSteps?: number; benchStand?: Record<string, { voice: string; k: number; slot?: string; tone?: boolean }> }
  if (steps !== undefined && n >= steps) return []
  return everyPart(bed, n, intensity, seed).filter((note) => !only || only.includes(note.part)).map((note) => {
    const s = stand?.[note.part]
    if (!s) return note
    const first = note.layers[0], end = (l: (typeof note.layers)[number]) => (l.delay ?? 0) + (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0)
    const slot = s.slot ?? Math.round(69 + 12 * Math.log2((first.freq ?? 440) / 440))
    const layer = { ...slotOf(s.voice as VoiceName, slot as Slot), attack: first.attack ?? 0, level: 1, sustain: Math.max(...note.layers.map(end)) - (first.attack ?? 0), release: Math.max(...note.layers.map((l) => l.release ?? 0)), gain: (first.gain ?? 1) * s.k, pan: first.pan, room: first.room, hall: first.hall, ...(s.tone && first.filter ? { filter: first.filter } : {}) }
    return { ...note, layers: [layer] }
  })
}
`
}

export function partsOf(music: string): string[] {
  const m = music.match(/export type Part = ([^\n]+)/)
  if (!m) throw new Error('client/music.ts at this commit names no Part type')
  return [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1])
}

const CHARTS_END = '} as const satisfies Record<string, Chart>\n'

export function onlyVoices(charts: string): string {
  if (!charts.includes(CHARTS_END)) throw new Error('client/band/charts.ts at this commit has no CHARTS to give a voice another window or add one')
  return charts.replace(CHARTS_END, `${CHARTS_END}for (const [name, voice] of Object.entries((globalThis as { benchVoices?: Record<string, { slotMs: number; slots?: (number | string)[] }> }).benchVoices ?? {})) {
  const all = CHARTS as Record<string, { channels: 1 | 2; slotMs: number; slots: (number | string)[] }>
  all[name] = { ...(all[name] ?? { channels: 1, slots: [] }), slotMs: voice.slotMs, ...(voice.slots ? { slots: voice.slots } : {}) }
}
`)
}

export function encodeFloatWav(p: Pcm, channels: 1 | 2 = 2): Buffer {
  const frames = p.left.length, block = channels * 4
  const out = Buffer.alloc(44 + frames * block)
  out.write('RIFF', 0, 'ascii')
  out.writeUInt32LE(36 + frames * block, 4)
  out.write('WAVEfmt ', 8, 'ascii')
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(3, 20)
  out.writeUInt16LE(channels, 22)
  out.writeUInt32LE(p.rate, 24)
  out.writeUInt32LE(p.rate * block, 28)
  out.writeUInt16LE(block, 32)
  out.writeUInt16LE(32, 34)
  out.write('data', 36, 'ascii')
  out.writeUInt32LE(frames * block, 40)
  for (let i = 0; i < frames; i++) {
    out.writeFloatLE(p.left[i], 44 + i * block)
    if (channels === 2) out.writeFloatLE(p.right[i], 48 + i * block)
  }
  return out
}

export function flac(p: Pcm, channels: 1 | 2): Buffer {
  return execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-compression_level', '8', '-f', 'flac', 'pipe:1'], { input: encodeWav(p, channels), maxBuffer: 1 << 28 })
}

export type Voices = Record<string, { slotMs: number; slots?: (number | string)[] }>
export type Line = { pitches: number[]; usual: number; hold: number; release: number; gain: number; tone: boolean }

export type Stage = {
  engine: Engine
  roots: string[]
  charts: Record<string, Voice>
  parts: string[]
  chartText(voice: string): string
  sprite(voice: string): Pcm
  place(voice: string, pcm: Pcm | null): void
  tune(set: ToneSet, tune: Tune, parts?: string[], voices?: Voices, stand?: Record<string, Stand>): Promise<Pcm>
  gaps(set: ToneSet, tune: Tune, part: string): Gaps | null
  line(set: ToneSet, part: string): Line
  close(): Promise<void>
}

const SEEDS = 64
const SWEEP = 200

type Played = { t: number; part: string; layers: { freq?: number; gain?: number; delay?: number; attack?: number; decay?: number; sustain?: number; release?: number; filter?: { freq: number } }[] }

export function lineOf(notes: Played[]): Line {
  if (!notes.length) throw new Error('the part plays no notes in this bed')
  const midi = notes.map((n) => Math.round(69 + 12 * Math.log2((n.layers[0].freq ?? 440) / 440)))
  const count = new Map<number, number>()
  for (const m of midi) count.set(m, (count.get(m) ?? 0) + 1)
  const end = (l: Played['layers'][number]) => (l.delay ?? 0) + (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0)
  const gains = notes.map((n) => n.layers[0].gain ?? 1).sort((a, b) => a - b)
  return {
    pitches: [...count.keys()].sort((a, b) => a - b),
    usual: [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0],
    hold: Math.round(notes.reduce((m, n) => n.layers.reduce((k, l) => Math.max(k, end(l)), m), 0)),
    release: Math.round(notes.reduce((m, n) => n.layers.reduce((k, l) => Math.max(k, l.release ?? 0), m), 0)),
    gain: gains[Math.floor((gains.length - 1) / 2)],
    tone: new Set(notes.map((n) => n.layers[0].filter?.freq)).size > 1,
  }
}

export async function stage(commit: string, opened: (root: string) => void = () => {}): Promise<Stage> {
  if (!commit) throw new Error('the set names no commit, so there is nothing to render against')
  let music = ''
  const prepare = (voices: boolean) => (root: string) => {
    const file = join(root, 'client', 'music.ts')
    music = readFileSync(file, 'utf8')
    writeFileSync(file, onlyParts(music))
    const charts = join(root, 'client', 'band', 'charts.ts')
    if (voices) writeFileSync(charts, onlyVoices(readFileSync(charts, 'utf8')))
  }
  const engine = await openEngine(commit, prepare(false))
  let wrapped: Promise<Engine> | null = null
  const roots = [engine.root]
  opened(engine.root)
  const band = join(engine.root, 'client', 'public', 'sounds', 'band')
  const { CHARTS } = await import(pathToFileURL(join(engine.root, 'client', 'band', 'charts.ts')).href) as { CHARTS: Record<string, Voice> }
  const game = await import(pathToFileURL(join(engine.root, 'client', 'music.ts')).href) as { bar(bed: string, index: number, intensity: number, seed: number): Played[] }
  const own = new Map<string, Pcm>(), floors = new Map<string, Pcm>(), placed = new Map<string, Pcm>()
  const render = async (set: ToneSet, tune: Tune, parts?: string[], voices: Voices = {}, stand: Record<string, Stand> = {}) => {
    const longer = Math.max(0, ...Object.entries(voices).map(([voice, v]) => (v.slotMs - (CHARTS[voice]?.slotMs ?? 0)) / 1000))
    const plain = !Object.keys(voices).length && !Object.keys(stand).length
    if (!plain) wrapped ??= openEngine(commit, prepare(true)).then((e) => {
      roots.push(e.root)
      opened(e.root)
      for (const [voice, pcm] of placed) writeFileSync(join(e.root, 'client', 'public', 'sounds', 'band', `${voice}.wav`), encodeFloatWav(pcm, 1))
      return e
    })
    const r = await (plain ? engine : await wrapped!).render({ actions: [{ at: 0, bed: set.bed, intensity: tune.intensity, offsetMs: LEAD_S * 1000 }], seconds: LEAD_S + set.loopMs / 1000 + TAIL_S + longer, seed: SEED, globals: { benchParts: parts, benchSteps: set.bars * 16, ...(plain ? {} : { benchVoices: voices, benchStand: stand }) } })
    if (r.limiterDb !== null && r.limiterDb < -0.1) throw new Error(`the limiter acted (${r.limiterDb} dB) on ${tune.name}, so its sounds would not add up to the mix`)
    return fold(r.pcm, Math.round(LEAD_S * r.pcm.rate), Math.round((set.loopMs / 1000) * r.pcm.rate))
  }
  const sprite = (voice: string) => {
    if (!own.has(voice)) own.set(voice, decodeWav(readFileSync(join(band, `${voice}.wav`))))
    return own.get(voice)!
  }
  return {
    engine,
    roots,
    charts: CHARTS,
    parts: partsOf(music),
    chartText: (voice) => readFileSync(join(engine.root, 'client', 'band', `${voice}.strudel`), 'utf8'),
    sprite,
    place(voice, pcm) {
      const ours = voice in CHARTS
      const now = pcm ?? (ours ? sprite(voice) : null)
      if (ours) sprite(voice)
      if (!now) return void placed.delete(voice)
      placed.set(voice, now)
      for (const root of roots) writeFileSync(join(root, 'client', 'public', 'sounds', 'band', `${voice}.wav`), encodeFloatWav(now, 1))
    },
    gaps(set, tune, part) {
      const barMs = set.loopMs / set.bars
      return gapsOf(Array.from({ length: set.bars }, (_, i) => game.bar(set.bed, i, tune.intensity, BED_SEED).filter((n) => n.part === part).map((n) => i * barMs + n.t * 1000)).flat(), set.loopMs)
    },
    line(set, part) {
      const notes: Played[] = []
      const levels = [...set.tunes.map((t) => t.intensity), ...Array.from({ length: SWEEP + 1 }, (_, i) => i / SWEEP)]
      for (const level of levels) for (let seed = 1; seed <= SEEDS; seed++) for (let i = 0; i < set.bars; i++) notes.push(...game.bar(set.bed, i, level, seed).filter((n) => n.part === part))
      return lineOf(notes)
    },
    async tune(set, tune, parts, voices, stand) {
      const pcm = await render(set, tune, parts, voices, stand)
      if (!parts) return pcm
      const key = `${set.bed}@${tune.intensity}`
      if (!floors.has(key)) floors.set(key, await render(set, tune, []))
      return minus(pcm, floors.get(key)!)
    },
    async close() {
      await engine.close()
      await (await wrapped?.catch(() => null))?.close()
    },
  }
}
