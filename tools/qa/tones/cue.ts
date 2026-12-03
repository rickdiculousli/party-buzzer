import type { Layer, Recipe } from '../../../client/synth.ts'
import type { Take, TuneSet, Voiced } from './set.ts'
import { gainOf } from './volume.ts'

export const SYNTH = 'synth'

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

const around = (l: Layer) => (l.head ?? 0) + (l.attack ?? 0) + (l.decay ?? 0) + (l.release ?? 0)

export const holdFor = (l: Layer, ms: number) => Math.max(l.sustain ?? 0, Math.round(ms - around(l)))

export const tailFor = (longestMs: number, bodyMs: number, tail: number, capS: number) => Math.min(tail + capS, Math.max(tail, Math.ceil((longestMs - bodyMs) / 10) / 100))

export const keptRecipe = (recipe: Recipe, file: string, ms: number | null, synth: number): Recipe =>
  recipe.map((l) => (playsFile(l, file) ? (ms === null ? l : { ...l, sustain: holdFor(l, ms) }) : synth === 1 ? l : { ...l, gain: Number(((l.gain ?? 1) * synth).toPrecision(4)) }))

export function splitRecipe(recipe: Recipe, file: string, stems: Stem[], synth: number): Recipe {
  return recipe.flatMap((l) => {
    if (!playsFile(l, file)) return synth ? [synth === 1 ? l : { ...l, gain: (l.gain ?? 1) * synth }] : []
    return stems.map((s) => ({ ...l, source: { file: s.file }, gain: (l.gain ?? 1) * s.gain, sustain: holdFor(l, s.ms) }))
  })
}

export function stemsHeard(s: TuneSet, pick: (p: Voiced) => { v: Take; volume: number } | null, url: (file: string) => string): Stem[] {
  return s.parts.flatMap((p) => {
    const x = pick(p)
    const file = x?.v.files[s.tune]
    return x && file ? [{ file: url(file), gain: gainOf(x.volume), ms: x.v.lengthMs ?? s.loopMs }] : []
  })
}
