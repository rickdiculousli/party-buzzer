import { createContext, type ComponentChildren } from 'preact'
import { useContext, useEffect } from 'preact/hooks'
import type { MomentPlan } from '../../shared/choreography.ts'
import { createCoreCatalog } from './catalog.ts'
import { createAudioEngine, type AudioEngine, type AudioPort, type BedSpec } from './engine.ts'

const fallbackCatalog = createCoreCatalog()
const silentEngine = createAudioEngine(fallbackCatalog, {
  surface: null,
  isCold: () => true,
})

const AudioCtx = createContext<AudioEngine>(silentEngine)

export function AudioProvider({ engine, children }: { engine: AudioEngine; children: ComponentChildren }) {
  return <AudioCtx.Provider value={engine}>{children}</AudioCtx.Provider>
}

export function useAudio(): AudioPort {
  return useContext(AudioCtx)
}

export function useAudioEngine(): AudioEngine {
  return useContext(AudioCtx)
}

export function useAudioTimeline(
  plan: MomentPlan | null,
  { now, paused, active }: { now: () => number; paused: boolean; active: boolean },
): void {
  const engine = useAudioEngine()
  const key = plan ? `${plan.id}:${plan.originMs}:${plan.cues.length}` : ''
  useEffect(() => {
    engine.syncTimeline(active ? plan : null, { nowMs: now(), paused })
  }, [engine, key, paused, active])
  useEffect(() => () => engine.syncTimeline(null, { nowMs: now(), paused: false }), [engine])
}

export function useAudioBed(
  spec: BedSpec,
  { now, paused, active }: { now: () => number; paused: boolean; active: boolean },
): void {
  const engine = useAudioEngine()
  const key =
    spec.kind === 'tension'
      ? `tension:${spec.id}:${spec.untilMs}:${spec.totalMs}`
      : spec.kind === 'groove'
        ? `groove:${spec.intensity}`
        : `none:${spec.slow ? 1 : 0}`
  useEffect(() => {
    engine.syncBed(active ? spec : { kind: 'none' }, { nowMs: now(), paused })
  }, [engine, key, paused, active])
  useEffect(() => () => engine.syncBed({ kind: 'none' }, { nowMs: now(), paused: false }), [engine])
}
