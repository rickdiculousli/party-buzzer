import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decodeWav, encodeWav } from '../bench/audio.ts'
import { envelope, heard } from '../bench/analysis.ts'
import { db20, type Pcm } from '../bench/dsp.ts'
import { open as openEngine, type Session as Engine } from '../bench/engine.ts'
import { slotPcm } from '../../band/slots.ts'
import type { Part, ToneSet, Tune } from './set.ts'

const LEAD_S = 0.2
const TAIL_S = 3
const SEED = 1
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

export function onlyParts(music: string): string {
  if (!music.includes(SIXTEENTH)) throw new Error('client/music.ts at this commit has no sixteenth() to pick parts from')
  return `${music.replace(SIXTEENTH, 'function everyPart(')}
export function sixteenth(bed: Bed, n: number, intensity: number, seed: number): Note[] {
  const { benchParts: only, benchSteps: steps } = globalThis as { benchParts?: string[]; benchSteps?: number }
  if (steps !== undefined && n >= steps) return []
  return everyPart(bed, n, intensity, seed).filter((note) => !only || only.includes(note.part))
}
`
}

export function partsOf(music: string): string[] {
  const m = music.match(/export type Part = ([^\n]+)/)
  if (!m) throw new Error('client/music.ts at this commit names no Part type')
  return [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1])
}

const CHARTS_DECL = 'export const CHARTS = {'

export function onlySlots(charts: string): string {
  if (!charts.includes(CHARTS_DECL)) throw new Error('client/band/charts.ts at this commit has no CHARTS to give a voice another window')
  return `${charts}
for (const [name, slotMs] of Object.entries((globalThis as { benchSlots?: Record<string, number> }).benchSlots ?? {})) (CHARTS as Record<string, { slotMs: number }>)[name].slotMs = slotMs
`
}

export function flac(p: Pcm, channels: 1 | 2): Buffer {
  return execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-compression_level', '8', '-f', 'flac', 'pipe:1'], { input: encodeWav(p, channels), maxBuffer: 1 << 28 })
}

export type Stage = {
  engine: Engine
  roots: string[]
  charts: Record<string, Voice>
  parts: string[]
  chartText(voice: string): string
  sprite(voice: string): Pcm
  place(voice: string, pcm: Pcm | null): void
  tune(set: ToneSet, tune: Tune, parts?: string[], slots?: Record<string, number>): Promise<Pcm>
  gaps(set: ToneSet, tune: Tune, part: string): Gaps | null
  close(): Promise<void>
}

export async function stage(commit: string, opened: (root: string) => void = () => {}): Promise<Stage> {
  if (!commit) throw new Error('the set names no commit, so there is nothing to render against')
  let music = ''
  const prepare = (windows: boolean) => (root: string) => {
    const file = join(root, 'client', 'music.ts')
    music = readFileSync(file, 'utf8')
    writeFileSync(file, onlyParts(music))
    const charts = join(root, 'client', 'band', 'charts.ts')
    if (windows) writeFileSync(charts, onlySlots(readFileSync(charts, 'utf8')))
  }
  const engine = await openEngine(commit, prepare(false))
  let windowed: Promise<Engine> | null = null
  const roots = [engine.root]
  opened(engine.root)
  const band = join(engine.root, 'client', 'public', 'sounds', 'band')
  const { CHARTS } = await import(pathToFileURL(join(engine.root, 'client', 'band', 'charts.ts')).href) as { CHARTS: Record<string, Voice> }
  const game = await import(pathToFileURL(join(engine.root, 'client', 'music.ts')).href) as { bar(bed: string, index: number, intensity: number, seed: number): { t: number; part: string }[] }
  const own = new Map<string, Pcm>(), floors = new Map<string, Pcm>(), placed = new Map<string, Pcm>()
  const render = async (set: ToneSet, tune: Tune, parts?: string[], slots: Record<string, number> = {}) => {
    const longer = Math.max(0, ...Object.entries(slots).map(([voice, ms]) => (ms - CHARTS[voice].slotMs) / 1000))
    const plain = !Object.keys(slots).length
    if (!plain) windowed ??= openEngine(commit, prepare(true)).then((e) => {
      roots.push(e.root)
      opened(e.root)
      for (const [voice, pcm] of placed) writeFileSync(join(e.root, 'client', 'public', 'sounds', 'band', `${voice}.wav`), encodeWav(pcm, 1))
      return e
    })
    const r = await (plain ? engine : await windowed!).render({ actions: [{ at: 0, bed: set.bed, intensity: tune.intensity, offsetMs: LEAD_S * 1000 }], seconds: LEAD_S + set.loopMs / 1000 + TAIL_S + longer, seed: SEED, globals: { benchParts: parts, benchSteps: set.bars * 16, ...(plain ? {} : { benchSlots: slots }) } })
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
      const was = sprite(voice), now = pcm ?? was
      placed.set(voice, now)
      for (const root of roots) writeFileSync(join(root, 'client', 'public', 'sounds', 'band', `${voice}.wav`), encodeWav(now, 1))
    },
    gaps(set, tune, part) {
      const barMs = set.loopMs / set.bars
      return gapsOf(Array.from({ length: set.bars }, (_, i) => game.bar(set.bed, i, tune.intensity, SEED).filter((n) => n.part === part).map((n) => i * barMs + n.t * 1000)).flat(), set.loopMs)
    },
    async tune(set, tune, parts, slots) {
      const pcm = await render(set, tune, parts, slots)
      if (!parts) return pcm
      const key = `${set.bed}@${tune.intensity}`
      if (!floors.has(key)) floors.set(key, await render(set, tune, []))
      return minus(pcm, floors.get(key)!)
    },
    async close() {
      await engine.close()
      await (await windowed?.catch(() => null))?.close()
    },
  }
}
