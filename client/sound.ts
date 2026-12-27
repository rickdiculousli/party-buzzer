import type { Cue } from '../shared/choreography.ts'
import { TUNE, markGap, parseTune, tune, type Tunable } from './css-tune.ts'
import { createCoreCatalog } from './audio/catalog.ts'
import type { Surface } from './audio/spec.ts'
import type { Bed } from './music.ts'
import type { Recipe } from './synth.ts'
import {
  CLEARS,
  LIMITER,
  createAudioEngine,
  dispatchCueEvent,
  gapAfter,
  limiterTrim,
  masterGain,
  restOf,
  spacedPlan,
  type AudioEngine,
  type Mix,
  type PlayOpts,
} from './audio/engine.ts'

export type { Bed, Cue, Mix, PlayOpts, Tunable }
export { CLEARS, LIMITER, TUNE, gapAfter, limiterTrim, markGap, masterGain, parseTune, restOf, spacedPlan, tune }

export function duckOf(cue: string): number {
  return catalog.get(cue)?.duck ?? 1
}

let dialled: Record<string, Recipe> | null = null
const catalog = createCoreCatalog()
const dynamicCatalog = {
  get(id: string) {
    const base = catalog.get(id)
    const custom = dialled?.[id]
    if (!custom) return base
    return base ? { ...base, recipe: custom } : undefined
  },
  list: () => catalog.list(),
  specs: () => catalog.specs(),
  filesFor: (s: Surface) => catalog.filesFor(s),
  allFiles: () => catalog.allFiles(),
}

let activeEngine: AudioEngine | null = null
let fallbackEngine: AudioEngine | null = null

export function bindActiveEngine(next: AudioEngine | null): void {
  activeEngine = next
}

function current(): AudioEngine {
  if (activeEngine) return activeEngine
  fallbackEngine ??= createAudioEngine(dynamicCatalog, { surface: 'board', onCue: dispatchCueEvent })
  return fallbackEngine
}

export const FILES = catalog.allFiles()
export const filesFor = (on: Surface): string[] => catalog.filesFor(on)
export const unlock = () => current().unlock()
export const onGesture = (fn: () => void) => current().onGesture(fn)
export const hush = (on: boolean) => current().setHushed(on)
export const setMix = (next: Mix) => current().setMix(next)
export const primeFile = (url: string) => current().primeFile(url)
export const primed = (urls?: string[]) => current().primed(urls)
export const bufferFor = (url: string) => current().bufferFor(url)
export const playRecipe = (recipe: Recipe, rateScale = 1, offsetMs = 0, gain = 1, intoMs?: number) =>
  current().playRecipe(recipe, rateScale, offsetMs, gain, intoMs)
export const playOnce = (recipe: Recipe) => current().playOnce(recipe)
export const openChannel = (gain: number, pan = 0) => current().openChannel(gain, pan)
export const play = (cue: Cue, opts?: PlayOpts) => current().play(cue, opts)
export const playSpaced = (...cues: Cue[]) => current().playSpaced(...cues)
export const startBed = (name: Bed, offsetMs = 0, endsInMs?: number) => current().startBed(name, offsetMs, endsInMs)
export const stopBed = (slow = false) => current().stopBed(slow)
export const bedIntensity = (x: number, overMs = 500) => current().bedIntensity(x, overMs)
export function setDialled(recipes: Record<string, Recipe> | null): void {
  dialled = recipes
}
export function prime(...cues: Cue[]): void {
  const e = current()
  for (const c of cues) {
    for (const file of catalog.get(c)?.files ?? []) void e.primeFile(file)
  }
}
