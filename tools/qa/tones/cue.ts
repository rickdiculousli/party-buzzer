import type { Layer, Recipe } from '../../../client/synth.ts'
import type { Lane, Patch, Synthesized, Take, TuneSet, Voiced } from './set.ts'
import { gainOf } from './volume.ts'
import { playedOf } from './synth.ts'

export const SYNTH = 'synth'
export const isSynth = (row: object): row is Synthesized => (row as { kind?: string }).kind === 'synth'
export const CUE = 'cue'
export const RELEASE_MS = 40
export const synthChart = (set: string) => `${set}-synth`

export type Stem = { file: string; gain: number; ms: number }

export const playsFile = (l: Layer, file: string) => typeof l.source === 'object' && l.source.file === file
export const synthLayers = (r: Recipe) => r.filter((l) => typeof l.source !== 'object')

export function cuesOf(recipes: Record<string, Recipe>, file: string): string[][] {
  const groups = new Map<string, string[]>()
  for (const [cue, r] of Object.entries(recipes)) {
    if (!r.some((l) => playsFile(l, file))) continue
    const k = JSON.stringify(r)
    groups.set(k, [...(groups.get(k) ?? []), cue])
  }
  return [...groups.values()]
}

export function groupsOf(recipes: Record<string, Recipe>, cues: string[]): string[][] {
  const groups = new Map<string, string[]>()
  for (const cue of cues) { const k = JSON.stringify(recipes[cue]); groups.set(k, [...(groups.get(k) ?? []), cue]) }
  return [...groups.values()]
}

const around = (l: Layer) => (l.head ?? 0) + (l.attack ?? 0) + (l.decay ?? 0) + (l.release ?? 0)

export const holdFor = (l: Layer, ms: number) => Math.max(l.sustain ?? 0, Math.round(ms - around(l)))

export const tailFor = (longestMs: number, bodyMs: number, tail: number, capS: number) => Math.min(tail + capS, Math.max(tail, Math.ceil((longestMs - bodyMs) / 10) / 100))

export const scaledLayers = (layers: Layer[], k: number): Layer[] => (k === 1 ? layers : layers.map((l) => ({ ...l, gain: Number(((l.gain ?? 1) * k).toPrecision(4)) })))

export const stemLayer = (file: string, ms: number, delay: number, gain: number, sends: Pick<Layer, 'room' | 'hall'> = {}): Layer =>
  ({ source: { file }, level: 1, sustain: Math.max(0, Math.round(ms - RELEASE_MS)), release: RELEASE_MS, ...(delay ? { delay } : {}), ...sends, gain: Number(gain.toPrecision(4)) })

export function cueRecipe(recipe: Recipe, band: string | null, stems: Stem[], synth: Layer[]): Recipe {
  const played = band ? recipe.filter((l) => playsFile(l, band)) : []
  return [...synth, ...played.flatMap((l) => stems.map((s) => ({ ...l, source: { file: s.file }, gain: (l.gain ?? 1) * s.gain, sustain: holdFor(l, s.ms) })))]
}

export function keptRecipe(recipe: Recipe, band: string | null, ms: number | null, synth: Layer[]): Recipe {
  const played = band ? recipe.filter((l) => playsFile(l, band)) : []
  return [...synth, ...played.map((l) => (ms === null ? l : { ...l, sustain: Math.max(0, Math.round(ms - around(l))) }))]
}

export const sendsOf = (layers: Layer[]): Pick<Layer, 'room' | 'hall'> => {
  const loud = [...layers].sort((a, b) => (b.gain ?? 1) - (a.gain ?? 1))[0]
  return { ...(loud?.room ? { room: loud.room } : {}), ...(loud?.hall ? { hall: loud.hall } : {}) }
}

export type Sounding = { row: Lane; v: Take | Patch; volume: number } | null

export function stemsHeard(s: TuneSet, pick: (p: Voiced) => Sounding, url: (file: string) => string): Stem[] {
  return s.parts.filter((p) => p.part !== SYNTH).flatMap((p) => {
    const x = pick(p)
    const file = x && !isSynth(x.row) ? (x.v as Take).files[s.tune] : undefined
    return x && file ? [{ file: url(file), gain: gainOf(x.volume), ms: (x.v as Take).lengthMs ?? s.loopMs }] : []
  })
}

export const keptPick = (p: Voiced): Sounding => {
  const r = p.rows.find((x) => x.key === p.kept?.row), v = (r?.versions as (Take | Patch)[] | undefined)?.find((x) => x.id === p.kept?.version)
  return r && v && !v.making ? { row: r, v, volume: p.kept!.volume } : null
}

export function factorOf(recipe: Recipe, lane: Voiced, band: string | null, toSynth: boolean): number {
  const k = keptPick(lane)
  if (!k || isSynth(k.row) !== toSynth) return 1
  const now = recipe.filter((l) => !band || !playsFile(l, band))
  const sum = (ls: Layer[]) => ls.reduce((a, l) => a + (l.gain ?? 1), 0)
  const want = isSynth(k.row) ? sum((k.v as Patch).layers) * gainOf(k.volume) : gainOf(k.volume)
  return want > 0 && now.length ? sum(now) / want : 1
}

export function synthHeard(s: TuneSet, recipe: Recipe, band: string | null, pick: (p: Voiced) => Sounding, url: (file: string) => string): Layer[] {
  const lane = s.parts.find((p) => p.part === SYNTH), x = lane && pick(lane)
  if (!lane) return recipe.filter((l) => !band || !playsFile(l, band))
  if (!x) return []
  const k = gainOf(x.volume) * factorOf(recipe, lane, band, isSynth(x.row))
  if (isSynth(x.row)) return scaledLayers((x.v as Patch).layers, k)
  const v = x.v as Take, file = v.files[synthChart(s.name)], game = lane.rows.find(isSynth)?.versions[0]?.layers ?? []
  return file ? [stemLayer(url(file), v.lengthMs ?? s.loopMs, onsetOf(game), k, sendsOf(game))] : []
}

export const onsetOf = (layers: Layer[]) => Math.min(...playedOf(layers).notes.map((n) => n.at))
