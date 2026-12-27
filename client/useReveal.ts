import { useEffect, useRef, useState } from 'preact/hooks'
import { isPenalty, type State } from '../shared/protocol.ts'
import type { Revealing } from '../shared/wall.ts'
import { revealTimes } from '../shared/choreography.ts'
import { holdStep } from '../shared/reveal-hold.ts'
import { spokenSettleMs } from '../shared/tunables.ts'
import { readTunables, tune } from './css-tune.ts'
import { reduced } from './fx.tsx'

export type BuzzStage = {
  settled: boolean
  retired: boolean
}

export function useBuzzStage(
  round: State['round'] | undefined,
  now: () => number,
  active = true,
  paused = false,
): BuzzStage {
  const spoken = round?.spoken
  const award = round?.award
  const originMs = spoken
    ? (isPenalty(award) ? round?.penaltyAt : round?.settledAt)
    : (isPenalty(award) ? round?.penaltyAt : undefined)
  const spokenKey = spoken ? `${round?.questionId}:${spoken.name}:${spoken.hit}:${spoken.transcript}` : ''
  const awardKey = award ? `${round?.questionId}:${round?.attemptId}:${award.name}:${award.points}:${isPenalty(award) ? 'p' : 'a'}` : ''

  const [ticks, tick] = useState(0)
  const localOrigin = useRef<{ key: string; at: number; elapsed: number }>({ key: '', at: 0, elapsed: 0 })
  const stageKey = spokenKey || awardKey
  const nowMs = now()
  if (originMs === undefined) {
    if (localOrigin.current.key !== stageKey) {
      localOrigin.current = { key: stageKey, at: nowMs, elapsed: 0 }
    } else if (!paused) {
      localOrigin.current.elapsed += Math.max(0, nowMs - localOrigin.current.at)
      localOrigin.current.at = nowMs
    } else {
      localOrigin.current.at = nowMs
    }
  } else {
    localOrigin.current = { key: '', at: 0, elapsed: 0 }
  }

  const tunables = readTunables()
  const spokenMs = spoken ? spokenSettleMs(spoken.transcript, tunables) : 0
  const dwellMs = isPenalty(award) ? tune('--penalty-dwell') : 0
  const elapsed = originMs !== undefined ? Math.max(0, nowMs - originMs) : localOrigin.current.elapsed

  const settled = !active || !spoken || elapsed >= spokenMs
  const retired = active && isPenalty(award) && settled && elapsed >= spokenMs + dwellMs

  const nextAt = !active || paused
    ? Infinity
    : !settled
      ? spokenMs
      : isPenalty(award) && !retired
        ? spokenMs + dwellMs
        : Infinity

  useEffect(() => {
    if (nextAt === Infinity) return
    const wait = Math.max(0, nextAt - elapsed)
    const t = setTimeout(() => tick((n) => n + 1), wait)
    return () => clearTimeout(t)
  }, [stageKey, originMs, nextAt, paused, active, ticks])

  return { settled, retired }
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
