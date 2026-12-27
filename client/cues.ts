import type { Cue } from '../shared/choreography.ts'
import { CORE_CATALOG } from './audio/catalog.ts'
import { CORE_SPECS } from './audio/kits/index.ts'
import { filesOfRecipe, playsOnSurface, spanOfRecipe, type Surface, type Tier } from './audio/spec.ts'
import { RANGE, type Layer, type Recipe, type Source } from './synth.ts'

export type { Surface, Tier }

export const RECIPES = Object.fromEntries(
  CORE_CATALOG.list().map((entry) => [entry.id, entry.recipe]),
) as Record<Cue, Recipe>

export const STANDARD: Record<string, Tier | number> = Object.fromEntries(
  CORE_SPECS.map((spec) => [spec.id, 'ownPhon' in spec.level ? spec.level.ownPhon : spec.level.tier]),
)

export const HEARD_ON: Record<string, 'phone' | 'both'> = Object.fromEntries(
  CORE_SPECS.filter((spec) => spec.surface !== 'board').map((spec) => [spec.id, spec.surface as 'phone' | 'both']),
)

export const playsOn = (cue: string, surface: Surface) => playsOnSurface(HEARD_ON[cue] ?? 'board', surface)

export const filesOf = filesOfRecipe
export const span = spanOfRecipe

export function recipeFor(cue: string): Recipe | undefined {
  return CORE_CATALOG.get(cue)?.recipe
}

export function getPath(
  recipes: Record<string, Recipe>,
  path: string,
): number | undefined {
  const [cue, index, field, part] = path.split('.')
  const layer = recipes[cue]?.[Number(index)]
  const v = part === undefined ? layer?.[field as keyof Layer] : field === 'fm' ? layer?.fm?.[part as FmField] : undefined
  return typeof v === 'number' ? v : undefined
}

export const NUMERIC = [
  'freq', 'freqTo', 'attack', 'decay', 'level', 'sustain', 'release', 'gain', 'delay', 'head',
  'drive', 'pan', 'room', 'hall',
] as const satisfies readonly (keyof Layer)[]

export const PRODUCED = ['drive', 'pan', 'room', 'hall'] as const satisfies readonly (typeof NUMERIC)[number][]
export const FM = ['ratio', 'index', 'decay'] as const

export type FmField = (typeof FM)[number]
export type NumericField = (typeof NUMERIC)[number]
export type Field = NumericField | `fm.${FmField}`

const FIELDS: ReadonlySet<string> = new Set([...NUMERIC, ...FM.map((f) => `fm.${f}`)])
const OPTIONAL: ReadonlySet<string> = new Set(PRODUCED)

export function setPath(
  recipes: Record<string, Recipe>,
  path: string,
  value: number,
): Record<string, Recipe> {
  const [cue, index, ...rest] = path.split('.')
  const field = rest.join('.')
  if (!FIELDS.has(field) || !recipes[cue]?.[Number(index)]) return recipes
  const out = structuredClone(recipes)
  const layer = out[cue][Number(index)]
  if (rest[0] === 'fm') layer.fm = { ratio: 1, index: 0, ...layer.fm, [rest[1]]: value }
  else if (OPTIONAL.has(field) && value === 0) delete layer[field as NumericField]
  else (layer as Record<string, unknown>)[field] = value
  return out
}

export function clampField(field: Field, value: number, maxHead = Infinity): number {
  const range = RANGE[field.replace('fm.', '') as keyof typeof RANGE]
  if (range) return Math.min(range[1], Math.max(range[0], Number(value.toFixed(2))))
  if (field === 'level') return Math.min(1, Math.max(0, Number(value.toFixed(2))))
  if (field === 'gain') return Math.max(0, Number(value.toFixed(2)))
  if (field === 'head') return Math.min(Math.max(0, Math.round(value)), Math.max(0, Math.round(maxHead)))
  return Math.max(0, Math.round(value))
}

export function addLayer(recipe: Recipe, source: Source, durationMs = 0): Recipe {
  const layer: Layer =
    typeof source === 'object'
      ? { source, level: 1, sustain: Math.round(durationMs), release: 40 }
      : { source, freq: 440, attack: 2, decay: 160, level: 0, sustain: 0, release: 40, gain: 0.6 }
  return [...recipe, layer]
}

export function removeLayer(recipe: Recipe, i: number): Recipe {
  return recipe.filter((_, n) => n !== i)
}
