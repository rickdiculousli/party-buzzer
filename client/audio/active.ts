import type { Cue } from '../../shared/choreography.ts'
import type { Recipe } from '../synth.ts'
import { createCoreCatalog } from './catalog.ts'
import { createAudioEngine, dispatchCueEvent, type AudioEngine, type PlayOpts } from './engine.ts'

let activeEngine: AudioEngine | null = null
let fallbackEngine: AudioEngine | null = null

export function bindActiveEngine(next: AudioEngine | null): void {
  activeEngine = next
}

function current(): AudioEngine {
  if (activeEngine) return activeEngine
  fallbackEngine ??= createAudioEngine(createCoreCatalog(), { surface: 'board', onCue: dispatchCueEvent })
  return fallbackEngine
}

export const play = (cue: Cue, opts?: PlayOpts) => current().play(cue, opts)
export const playSpaced = (...cues: Cue[]) => current().playSpaced(...cues)
export const openChannel = (gain: number, pan = 0) => current().openChannel(gain, pan)
export const playOnce = (recipe: Recipe) => current().playOnce(recipe)
export const primeFile = (url: string) => current().primeFile(url)
export const bufferFor = (url: string) => current().bufferFor(url)
