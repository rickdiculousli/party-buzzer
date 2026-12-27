import type { Cue, CueSemantic } from '../../shared/choreography.ts'
import { onset, type Recipe } from '../synth.ts'

export type Tier = 'hero' | 'event' | 'signal' | 'foley' | 'air'
export type Surface = 'board' | 'phone'

export const TIERS: Record<Tier, number> = {
  hero: 74,
  event: 71,
  signal: 68,
  foley: 64,
  air: 49,
}

export const PHONE_GAIN = 0.5
export const PHONE_GAIN_DB = 20 * Math.log10(PHONE_GAIN)
export const SLACK_PHON = 1
export const AIR_SLACK_PHON = 3
export const TRIM_MAX_PHON = 7
export const TWICE_AS_LOUD_PHON = 10

const DUCK_DEPTH: Record<'hero' | 'event', number> = { hero: 0.5, event: 0.63 }

export type CueLevel =
  | { tier: Tier; trimPhon?: number }
  | { ownPhon: number }

export type AssetSource = {
  kind: 'asset'
  file: string
  room?: number
  hall?: number
  releaseMs?: number
}

export type SynthSource = {
  kind: 'synth'
  layers: Recipe
}

export type CueSource = AssetSource | SynthSource

export type CueSpec<Id extends string = string> = {
  id: Id
  kit: string
  surface: Surface | 'both'
  semantic: CueSemantic
  pitched: boolean
  duck?: 'hero' | 'event'
  level: CueLevel
  anchorMs?: number
  source: CueSource
  credit: string
}

export type CoreCueSpec = CueSpec<Cue>

export type IngestedCue = {
  durationMs: number
  gainDb: number
  onsetMs: number
  phon: number
  truePeakDb: number
  monoLossDb: number
  tvLostDb?: number
  phoneLostDb?: number
  tailCutDb?: number
}

export type CatalogManifest = {
  version: 1
  cues: Record<string, IngestedCue>
}

export type SoundKit = {
  id: string
  specs: readonly CueSpec[]
  manifest: CatalogManifest
}

export function isOwnLevel(spec: Pick<CueSpec, 'level'>): boolean {
  return 'ownPhon' in spec.level
}

export function targetPhon(spec: Pick<CueSpec, 'level'>): number {
  return 'ownPhon' in spec.level
    ? spec.level.ownPhon
    : TIERS[spec.level.tier] + (spec.level.trimPhon ?? 0)
}

export function slackPhon(spec: Pick<CueSpec, 'level'>): number {
  return 'tier' in spec.level && spec.level.tier === 'air' ? AIR_SLACK_PHON : SLACK_PHON
}

export function duckDepth(spec: Pick<CueSpec, 'duck'>): number {
  return spec.duck ? DUCK_DEPTH[spec.duck] : 1
}

export function playsOnSurface(surface: Surface | 'both', target: Surface): boolean {
  return surface === target || surface === 'both'
}

export function spanOfRecipe(recipe: Recipe): number {
  const ends = recipe.map(
    (l) => (l.delay ?? 0) + (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0),
  )
  return Math.max(1, ...ends)
}

export const filesOfRecipe = (recipe: Recipe): string[] =>
  recipe.flatMap((l) => (typeof l.source === 'object' ? [l.source.file] : []))

export function recipeOfSpec(spec: CueSpec, ingested?: Pick<IngestedCue, 'durationMs' | 'gainDb'>): Recipe {
  const scale = ingested ? 10 ** (ingested.gainDb / 20) : 1
  if (spec.source.kind === 'asset') {
    const release = spec.source.releaseMs ?? (spec.source.room || spec.source.hall || spec.source.file.endsWith('.wav') ? 40 : 10)
    const duration = ingested?.durationMs ?? 1000
    return [{
      source: { file: spec.source.file },
      level: 1,
      sustain: Math.max(10, duration - release),
      release,
      gain: Number(scale.toPrecision(4)),
      ...(spec.source.room !== undefined && { room: spec.source.room }),
      ...(spec.source.hall !== undefined && { hall: spec.source.hall }),
    }]
  }
  if (!ingested || Math.abs(ingested.gainDb) < 1e-4) return spec.source.layers
  return spec.source.layers.map((l) => ({
    ...l,
    gain: Number(((l.gain ?? 1) * scale).toPrecision(4)),
  }))
}

export function onsetOfSpec(spec: CueSpec, ingested?: Pick<IngestedCue, 'onsetMs'>): number {
  if (ingested) return ingested.onsetMs
  return spec.source.kind === 'synth' ? onset(spec.source.layers) : 0
}
