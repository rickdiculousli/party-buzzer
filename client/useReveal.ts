import { useEffect, useRef, useState } from 'preact/hooks'
import { play, tune } from './sound.ts'
import { isPenalty } from '../shared/protocol.ts'
import type { State } from '../shared/protocol.ts'
import { revealTimes, type Revealing } from '../shared/wall.ts'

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

export function useRevealHold(round: State['round'] | undefined, active: boolean): Revealing | undefined {
  const times = active && round ? revealTimes(round) : null
  const key = times ? round!.questionId : ''
  const [seen, setSeen] = useState<{ key: string; step: Revealing | 'done' }>({ key: '', step: 'dark' })
  useEffect(() => {
    if (!key || !times) return
    const lit = setTimeout(() => setSeen({ key, step: 'lit' }), times.lightAt)
    const done = setTimeout(() => setSeen({ key, step: 'done' }), times.doneAt)
    return () => {
      clearTimeout(lit)
      clearTimeout(done)
    }
  }, [key])
  if (!key) return undefined
  if (seen.key !== key) return 'dark'
  return seen.step === 'done' ? undefined : seen.step
}

export const REBOUND_HOLD_MS = 600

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
