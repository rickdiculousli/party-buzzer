import type { Cue } from '../../shared/choreography.ts'
import { filesOf, HEARD_ON, playsOn, RECIPES, span, STANDARD, type Surface } from '../cues.ts'
import { GROOVE_FILES } from '../music.ts'
import { onset, type Recipe } from '../synth.ts'

export type { Surface }

export const PHONE_GAIN = 0.5

const DUCK: Record<string, number> = { hero: 0.5, event: 0.63 }

export type CatalogCue = {
  id: Cue
  surface: Surface | 'both'
  duck: number
  recipe: Recipe
  durationMs: number
  onsetMs: number
  files: string[]
}

export type AudioCatalog = {
  get(id: string): CatalogCue | undefined
  filesFor(surface: Surface): string[]
  allFiles(): string[]
}

export function duckForTier(tier: string | number | undefined): number {
  return typeof tier === 'string' ? (DUCK[tier] ?? 1) : 1
}

export function createCoreCatalog(overrides?: Record<string, Recipe>): AudioCatalog {
  const entries = new Map<string, CatalogCue>()
  const source = { ...(RECIPES as Record<string, Recipe>), ...overrides }
  for (const [id, recipe] of Object.entries(source)) {
    entries.set(id, {
      id: id as Cue,
      surface: HEARD_ON[id] ?? 'board',
      duck: duckForTier(STANDARD[id]),
      recipe,
      durationMs: span(recipe),
      onsetMs: onset(recipe),
      files: filesOf(recipe),
    })
  }
  return {
    get: (id) => entries.get(id),
    filesFor(surface) {
      const files: string[] = []
      for (const entry of entries.values()) {
        if (playsOn(entry.id, surface)) files.push(...entry.files)
      }
      if (surface === 'board') files.push(...GROOVE_FILES)
      return [...new Set(files)]
    },
    allFiles() {
      const files: string[] = []
      for (const entry of entries.values()) files.push(...entry.files)
      files.push(...GROOVE_FILES)
      return [...new Set(files)]
    },
  }
}
