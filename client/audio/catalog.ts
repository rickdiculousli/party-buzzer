import type { Cue } from '../../shared/choreography.ts'
import { GROOVE_FILES } from '../music.ts'
import { onset, type Recipe } from '../synth.ts'
import rawManifest from './catalog.generated.json' with { type: 'json' }
import { EXTENSION_SOUND_KITS } from './extensions.ts'
import { CORE_SPECS } from './kits/index.ts'
import {
  duckDepth,
  filesOfRecipe,
  onsetOfSpec,
  PHONE_GAIN,
  playsOnSurface,
  recipeOfSpec,
  spanOfRecipe,
  type CatalogManifest,
  type CueSpec,
  type IngestedCue,
  type SoundKit,
  type Surface,
} from './spec.ts'

export { PHONE_GAIN }
export type { CatalogManifest, CueSpec, IngestedCue, SoundKit, Surface }

export const CORE_MANIFEST = rawManifest as CatalogManifest

export type CatalogCue = {
  id: Cue | (string & {})
  spec: CueSpec
  ingested: IngestedCue
  surface: Surface | 'both'
  duck: number
  recipe: Recipe
  durationMs: number
  onsetMs: number
  anchorMs?: number
  files: string[]
}

export type AudioCatalog = {
  get(id: string): CatalogCue | undefined
  list(): CatalogCue[]
  specs(): readonly CueSpec[]
  filesFor(surface: Surface): string[]
  allFiles(): string[]
}

function buildEntry(spec: CueSpec, ingested: IngestedCue): CatalogCue {
  const recipe = recipeOfSpec(spec, ingested)
  return {
    id: spec.id,
    spec,
    ingested,
    surface: spec.surface,
    duck: duckDepth(spec),
    recipe,
    durationMs: ingested.durationMs,
    onsetMs: onsetOfSpec(spec, ingested),
    ...(spec.anchorMs !== undefined && { anchorMs: spec.anchorMs }),
    files: filesOfRecipe(recipe),
  }
}

function makeCatalog(entries: Map<string, CatalogCue>, specList: CueSpec[]): AudioCatalog {
  return {
    get: (id) => entries.get(id),
    list: () => [...entries.values()],
    specs: () => specList,
    filesFor(surface) {
      const files: string[] = []
      for (const entry of entries.values()) {
        if (playsOnSurface(entry.surface, surface)) files.push(...entry.files)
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

export function createCatalog(
  specs: readonly CueSpec[],
  manifest: CatalogManifest,
  kits: readonly SoundKit[] = [],
  overrides?: Record<string, Recipe>,
): AudioCatalog {
  const entries = new Map<string, CatalogCue>()
  const specList: CueSpec[] = []

  const add = (list: readonly CueSpec[], m: CatalogManifest) => {
    for (const spec of list) {
      const ingested = m.cues[spec.id]
      if (!ingested) throw new Error(`missing ingested manifest entry for cue "${spec.id}"`)
      entries.set(spec.id, buildEntry(spec, ingested))
      specList.push(spec)
    }
  }

  add(specs, manifest)
  for (const kit of kits) add(kit.specs, kit.manifest)

  if (overrides) {
    for (const [id, recipe] of Object.entries(overrides)) {
      const base = entries.get(id)
      const durationMs = spanOfRecipe(recipe)
      const onsetMs = onset(recipe)
      if (base) {
        entries.set(id, {
          ...base,
          recipe,
          durationMs,
          onsetMs,
          files: filesOfRecipe(recipe),
        })
      } else {
        const spec: CueSpec = {
          id,
          kit: 'override',
          surface: 'board',
          semantic: 'foley',
          pitched: false,
          level: { tier: 'foley' },
          source: { kind: 'synth', layers: recipe },
          credit: 'synthesized',
        }
        entries.set(id, {
          id,
          spec,
          ingested: { durationMs, gainDb: 0, onsetMs, phon: 64, truePeakDb: -6, monoLossDb: 0 },
          surface: 'board',
          duck: 1,
          recipe,
          durationMs,
          onsetMs,
          files: filesOfRecipe(recipe),
        })
      }
    }
  }

  return makeCatalog(entries, specList)
}

export function mergeSoundKits(base: AudioCatalog, ...kits: SoundKit[]): AudioCatalog {
  const entries = new Map<string, CatalogCue>()
  for (const entry of base.list()) entries.set(entry.id, entry)
  const specList = [...base.specs()]
  for (const kit of kits) {
    for (const spec of kit.specs) {
      const ingested = kit.manifest.cues[spec.id]
      if (!ingested) throw new Error(`missing ingested manifest entry for extension cue "${spec.id}" in kit "${kit.id}"`)
      entries.set(spec.id, buildEntry(spec, ingested))
      specList.push(spec)
    }
  }
  return makeCatalog(entries, specList)
}

export function createCoreCatalog(
  overrides?: Record<string, Recipe>,
  kits: readonly SoundKit[] = EXTENSION_SOUND_KITS,
): AudioCatalog {
  return createCatalog(CORE_SPECS, CORE_MANIFEST, kits, overrides)
}

export const CORE_CATALOG = createCoreCatalog()
