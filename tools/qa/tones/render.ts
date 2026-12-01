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

export function spriteChart(notes: number[], hold: number, slotMs: number, voice: string): string {
  const cell = (n: number) => (hold < slotMs ? `[${n}@${hold} ~@${slotMs - hold}]` : String(n))
  return `setcpm(60/${slotMs / 1000})\n\n$: note("<${notes.map(cell).join(' ')}>")${voice}\n`
}

export function refChart(text: string, slotMs: number): { notes: number[]; voice: string; hold: number; sound: string } {
  const m = text.match(/note\("<([-\d.\s]+)>"\)(\.[^\n]*)/)
  if (!m) throw new Error('the chart is not note("<n n ...>") followed by its controls')
  const clip = m[2].match(/\.clip\(([\d.]+)\)/)
  const voice = m[2].replace(/\.clip\([^)]*\)/, '').replace(/\.gain\(("[^"]*"|[^)]*)\)/, '').trim()
  const sound = voice.match(/^\.s\("([a-z0-9_]+)"\)/)
  if (!sound) throw new Error('the chart\'s controls do not start with .s("<sound>")')
  return { notes: m[1].trim().split(/\s+/).map(Number), voice, hold: clip ? Math.round(Number(clip[1]) * slotMs) : slotMs, sound: sound[1] }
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

export function levelSlots(p: Pcm, slotMs: number, want: number[], loudness = phonOf): { pcm: Pcm; quiet: number[] } {
  const len = Math.round((slotMs / 1000) * p.rate)
  const gains = want.map((target, i) => {
    const seg = p.left.slice(i * len, (i + 1) * len)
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
  gains.forEach((g, i) => { const k = quiet.includes(i) ? median : g; for (let j = i * len; j < Math.min(x.length, (i + 1) * len); j++) x[j] *= k })
  return { pcm: { rate: p.rate, left: x, right: x }, quiet }
}

export function shapeOf(x: Float32Array, rate: number, ms: number): number[] {
  const hop = ms / SHAPE_POINTS, e = envelope(x, rate, hop, hop * 2)
  return Array.from({ length: SHAPE_POINTS }, (_, i) => Math.max(SHAPE_FLOOR, Math.round(db20((e.rms[i] ?? 0) / e.peak))))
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

export function flac(p: Pcm, channels: 1 | 2): Buffer {
  return execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-compression_level', '8', '-f', 'flac', 'pipe:1'], { input: encodeWav(p, channels), maxBuffer: 1 << 28 })
}

export type Stage = {
  engine: Engine
  charts: Record<string, Voice>
  parts: string[]
  chartText(voice: string): string
  sprite(voice: string): Pcm
  place(voice: string, pcm: Pcm | null): void
  tune(set: ToneSet, tune: Tune, parts?: string[]): Promise<Pcm>
  close(): Promise<void>
}

export async function stage(commit: string): Promise<Stage> {
  if (!commit) throw new Error('the set names no commit, so there is nothing to render against')
  let music = ''
  const engine = await openEngine(commit, (root) => {
    const file = join(root, 'client', 'music.ts')
    music = readFileSync(file, 'utf8')
    writeFileSync(file, onlyParts(music))
  })
  const band = join(engine.root, 'client', 'public', 'sounds', 'band')
  const { CHARTS } = await import(pathToFileURL(join(engine.root, 'client', 'band', 'charts.ts')).href) as { CHARTS: Record<string, Voice> }
  const own = new Map<string, Pcm>(), floors = new Map<string, Pcm>()
  const render = async (set: ToneSet, tune: Tune, parts?: string[]) => {
    const r = await engine.render({ actions: [{ at: 0, bed: set.bed, intensity: tune.intensity, offsetMs: LEAD_S * 1000 }], seconds: LEAD_S + set.loopMs / 1000 + TAIL_S, seed: SEED, globals: { benchParts: parts, benchSteps: set.bars * 16 } })
    if (r.limiterDb !== null && r.limiterDb < -0.1) throw new Error(`the limiter acted (${r.limiterDb} dB) on ${tune.name}, so its sounds would not add up to the mix`)
    return fold(r.pcm, Math.round(LEAD_S * r.pcm.rate), Math.round((set.loopMs / 1000) * r.pcm.rate))
  }
  const sprite = (voice: string) => {
    if (!own.has(voice)) own.set(voice, decodeWav(readFileSync(join(band, `${voice}.wav`))))
    return own.get(voice)!
  }
  return {
    engine,
    charts: CHARTS,
    parts: partsOf(music),
    chartText: (voice) => readFileSync(join(engine.root, 'client', 'band', `${voice}.strudel`), 'utf8'),
    sprite,
    place(voice, pcm) {
      const was = sprite(voice)
      writeFileSync(join(band, `${voice}.wav`), encodeWav(pcm ?? was, 1))
    },
    async tune(set, tune, parts) {
      const pcm = await render(set, tune, parts)
      if (!parts) return pcm
      const key = `${set.bed}@${tune.intensity}`
      if (!floors.has(key)) floors.set(key, await render(set, tune, []))
      return minus(pcm, floors.get(key)!)
    },
    close: () => engine.close(),
  }
}
