import { useEffect, useRef, useState } from 'preact/hooks'
import type { ScheduledCue } from './board-cues.ts'
import { play, tune } from './sound.ts'
import { isPenalty } from '../shared/protocol.ts'
import type { State } from '../shared/protocol.ts'
import type { Revealing } from '../shared/wall.ts'
import { revealTimes } from '../shared/choreography.ts'
import { holdStep } from '../shared/reveal-hold.ts'
import { reduced } from './fx.tsx'

export type Reveal = {
  settled: boolean
  retired: boolean
  onSettled: () => void
}

export function useReveal(round?: State['round'], active = true): Reveal {
  const spoken = round?.spoken
  const spokenKey = spoken ? `${round.questionId}:${spoken.name}:${spoken.hit}:${spoken.transcript}` : ''
  const [settledKey, setSettledKey] = useState('')
  const settled = !spokenKey || settledKey === spokenKey
  useEffect(() => {
    if (!spokenKey) setSettledKey('')
  }, [spokenKey])

  const award = round?.award
  const awardKey = award ? `${award.name}:${award.points}:${isPenalty(award) ? 'p' : 'a'}` : ''
  const thudded = useRef('')
  useEffect(() => {
    if (!active) return
    if (!settled) return
    if (!awardKey) {
      thudded.current = ''
      return
    }
    if (awardKey === thudded.current) return
    thudded.current = awardKey
    play(isPenalty(award) ? 'penalty' : 'award')
  }, [awardKey, settled, active])

  const [retiredKey, setRetiredKey] = useState('')
  useEffect(() => {
    if (!active) return
    if (!settled) return
    if (!isPenalty(award)) {
      setRetiredKey('')
      return
    }
    const dwell = tune('--penalty-dwell')
    const t = setTimeout(() => setRetiredKey(awardKey), dwell)
    return () => clearTimeout(t)
  }, [awardKey, settled, active])

  return {
    settled,
    retired: !!awardKey && retiredKey === awardKey,
    onSettled: () => setSettledKey(spokenKey),
  }
}

export function useRevealHold(round: State['round'] | undefined, now: () => number, active: boolean, frozen = false): Revealing | undefined {
  const times = active && round && !((round.kind === 'choice' || round.kind === 'order' || round.kind === 'pin') && reduced()) ? revealTimes(round) : null
  const at = times ? round!.settledAt : undefined
  const [ticks, tick] = useState(0)
  const { step, until } = times && at !== undefined ? holdStep(times, now() - at) : { step: undefined, until: Infinity }
  useEffect(() => {
    if (frozen || at === undefined || until === Infinity) return
    const t = setTimeout(() => tick((n) => n + 1), Math.max(0, until - (now() - at)))
    return () => clearTimeout(t)
  }, [at, until, ticks, frozen])
  return step
}

export const REBOUND_HOLD_MS = 600
const PAUSE_EXIT_MS = 320

export function usePauseVeil(paused: boolean, instant: boolean): { shown: boolean; open: boolean } {
  const [shown, setShown] = useState(paused)
  const [open, setOpen] = useState(paused && instant)
  useEffect(() => {
    if (instant) {
      setShown(paused)
      setOpen(paused)
      return
    }
    if (paused) {
      setShown(true)
      let raf2 = 0
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setOpen(true))
      })
      return () => {
        cancelAnimationFrame(raf1)
        if (raf2) cancelAnimationFrame(raf2)
      }
    }
    setOpen(false)
    const t = setTimeout(() => setShown(false), PAUSE_EXIT_MS)
    return () => clearTimeout(t)
  }, [paused, instant])
  return { shown, open }
}

export function useReboundHold(state: State | null | undefined, shown: boolean, active: boolean): boolean {
  const r = state?.round
  const rebound = active && shown && !!state?.duel?.seated && state.duel.missed.length === 1 && isPenalty(r?.award) && r?.phase === 'ARMED'
  const key = rebound ? r!.attemptId : ''
  const [upKey, setUpKey] = useState('')
  useEffect(() => {
    if (!key) return
    const t = setTimeout(() => setUpKey(key), REBOUND_HOLD_MS)
    return () => clearTimeout(t)
  }, [key])
  return !!key && upKey !== key
}

export function useRevealCues(key: string, sounding: boolean, plan: () => { lag?: number; cues: ScheduledCue[] }): void {
  const heard = useRef('')
  const ranMs = useRef(0)
  const cut = useRef(false)
  useEffect(() => {
    if (!key) {
      heard.current = ''
      cut.current = false
    }
    if (!key || !sounding) return
    const { lag: since, cues } = plan()
    if (heard.current !== key) ranMs.current = 0
    heard.current = key
    const lag = since ?? ranMs.current, began = performance.now(), graceMs = cut.current ? 0 : 80
    const stops = cues
      .map(({ cue, offsetMs = 0, rateScale, gain }) => play(cue, { offsetMs: Math.max(0, offsetMs - lag), intoMs: lag - offsetMs > graceMs ? lag - offsetMs : 0, rateScale, gain }))
    return () => {
      ranMs.current += performance.now() - began
      cut.current = true
      for (const stop of stops) stop()
    }
  }, [key, sounding])
}
