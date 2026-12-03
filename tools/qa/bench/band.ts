import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { CHARTS, type Chart, isVoice } from '../../../client/band/charts.ts'
import { writtenNotes } from '../../band/reference.ts'
import { withShared } from '../../band/shared.ts'
import { decodeWav } from './audio.ts'
import { levels, type Repeat, repeatsIn, TELEMETRY_FLOOR } from './analysis.ts'
import { db10, mid, type Pcm } from './dsp.ts'
import { ROOT } from './engine.ts'
import { BAND_DIR } from './rules.ts'

export const BEAT = { stepMs: 5, withinDb: 6, reachMs: 300, headMs: 60, headAttackMs: 10, endMs: 40 }

export type Layer = { source?: unknown; delay?: number; attack?: number; sustain?: number; head?: number }
export type BandLayer = { chart: string; arriveMs: number | null; behindMs: number | null; cutDb: number; repeat: Repeat; notes?: [atMs: number, arriveMs: number][] }
export type Band = { arriveMs: number | null; behindMs: number | null; cutDb: number; repeat: Repeat; layers: BandLayer[] }

export type Read = (path: string) => Buffer | null

export const readAt = (commit?: string | null): Read => (path) => {
  if (!commit) return existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path)) : null
  try {
    return execFileSync('git', ['show', `${commit}:${path}`], { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
}

const fileOf = (l: Layer) => (typeof l.source === 'object' && l.source !== null ? String((l.source as { file?: unknown }).file) : '')

export function onsetGroups(at: number[]): number[] {
  const out: number[] = []
  for (const t of [...at].sort((a, b) => a - b)) if (!out.length || t - out[out.length - 1] > 1) out.push(t)
  return out
}

export function arrivals(pcm: Pcm, onsetsMs: number[]): number[] {
  const step = BEAT.stepMs
  const db = Array.from(levels(mid(pcm), pcm.rate, step), (v) => Math.max(TELEMETRY_FLOOR, db10(v)))
  return onsetsMs.map((ms, i) => {
    const from = Math.round(ms / step), to = Math.min(db.length, Math.round(Math.min(onsetsMs[i + 1] ?? Infinity, ms + BEAT.reachMs) / step))
    let top = from
    for (let f = from; f < to; f++) if (db[f] > db[top]) top = f
    let f = from
    while (f < top && db[f] < db[top] - BEAT.withinDb) f++
    return (f - from) * step
  })
}

export function cutDb(pcm: Pcm, closesMs: number): number {
  const step = BEAT.stepMs
  const db = Array.from(levels(mid(pcm), pcm.rate, step), (v) => Math.max(TELEMETRY_FLOOR, db10(v)))
  const top = Math.max(...db)
  const at = (ms: number) => db[Math.max(0, Math.min(db.length - 1, Math.round(ms / step)))]
  const lengthMs = (pcm.left.length / pcm.rate) * 1000
  return Math.round(Math.max(at(Math.min(closesMs, lengthMs - BEAT.endMs)), at(lengthMs - BEAT.endMs)) - top)
}

export async function bandLayer(layer: Layer, recipe: Layer[], read: Read, rateScale = 1): Promise<BandLayer | null> {
  const file = fileOf(layer)
  const chart = basename(file, '.wav')
  const entry = (CHARTS as Record<string, Chart>)[chart]
  if (!file.startsWith(BAND_DIR) || (entry && isVoice(entry))) return null
  const wav = read(join('client', 'public', file)), code = read(join('client', 'band', `${chart}.strudel`))
  if (!wav || !code) return null
  const pcm = decodeWav(wav)
  const headMs = layer.head ?? 0
  const written = onsetGroups((await writtenNotes(withShared(code.toString(), read(join('client', 'band', 'shared.strudel'))?.toString() ?? ''), entry && !isVoice(entry) ? entry.cycles : 1)).map((n) => n.at * 1000)).filter((ms) => ms >= headMs)
  const late = arrivals(pcm, written)
  const heads = recipe.filter((l) => !fileOf(l) && (l.attack ?? 0) <= BEAT.headAttackMs).map((l) => ((l.delay ?? 0) + (l.attack ?? 0)) / rateScale)
  const behind = written.flatMap((ms, i) => {
    const onset = ((layer.delay ?? 0) + ms - headMs) / rateScale
    const near = heads.filter((h) => Math.abs(h - onset) <= BEAT.headMs)
    return near.length ? [Math.round(onset + late[i] / rateScale - Math.max(onset, Math.min(...near)))] : []
  })
  return {
    chart,
    arriveMs: late.length ? Math.round(Math.max(...late) / rateScale) : null,
    behindMs: behind.length ? Math.max(...behind) : null,
    cutDb: cutDb(pcm, headMs + (layer.attack ?? 0) + (layer.sustain ?? 0)),
    repeat: repeatsIn(mid(pcm), pcm.rate, written),
    notes: written.map((ms, i) => [Math.round(ms), Math.round(late[i] / rateScale)]),
  }
}

export async function bandOf(recipe: readonly Layer[] | undefined, read: Read, rateScale = 1): Promise<Band | undefined> {
  const layers = (await Promise.all((recipe ?? []).map((l) => bandLayer(l, [...(recipe ?? [])], read, rateScale)))).filter((l): l is BandLayer => l !== null)
  if (!layers.length) return undefined
  const most = (v: (number | null)[]) => (v.some((x) => x !== null) ? Math.max(...v.filter((x): x is number => x !== null)) : null)
  return {
    arriveMs: most(layers.map((l) => l.arriveMs)),
    behindMs: most(layers.map((l) => l.behindMs)),
    cutDb: Math.max(...layers.map((l) => l.cutDb)),
    repeat: layers.map((l) => l.repeat).reduce((a, b) => (b.strikes > a.strikes ? b : a)),
    layers,
  }
}
