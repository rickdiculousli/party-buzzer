import './match.css'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { MinigameState } from '../shared/protocol.ts'
import { countIn } from '../shared/wall.ts'
import { useAudio } from './audio/context.tsx'

const LAST = 5
const LATE = 10

export function useSecondTick(active: boolean, targetMs: number | undefined, now: () => number) {
  const [, bump] = useState(0)
  const nowRef = useRef(now)
  nowRef.current = now
  useEffect(() => {
    if (!active || !targetMs) return
    let timer = 0
    const arm = () => {
      const rem = targetMs - nowRef.current()
      if (rem <= 0) return
      const wait = Math.min(1000, Math.max(40, (rem % 1000) || 1000) + 12)
      timer = window.setTimeout(() => {
        bump((n) => n + 1)
        arm()
      }, wait)
    }
    arm()
    return () => window.clearTimeout(timer)
  }, [active, targetMs])
}

export function useOnChange<T>(value: T, fire: (value: T) => void, mounted: T = value) {
  const seen = useRef(mounted)
  useEffect(() => {
    if (seen.current === value) return
    seen.current = value
    fire(value)
  }, [value])
}

export function useCount(session: MinigameState, now: () => number): number {
  const [, bump] = useState(0)
  useEffect(() => {
    if (session.phase !== 'countdown' || !session.startsAt) return
    const timer = window.setInterval(() => bump((n) => n + 1), 80)
    return () => window.clearInterval(timer)
  }, [session.phase, session.startsAt])
  return session.phase === 'countdown' ? countIn(session.startsAt, now()) : 0
}

export function MatchCount({ session, now, x, y }: { session: MinigameState; now: () => number; x: number; y: number }) {
  const count = useCount(session, now)
  if (!count) return null
  return <text key={count} x={x} y={y} class="match-count fx-pop">{count}</text>
}

export function lastSecond(session: MinigameState, now: () => number, endsAt = session.endsAt) {
  const left = Math.ceil(((endsAt ?? 0) - now()) / 1000)
  return session.phase === 'playing' && left >= 1 && left <= LAST ? left : 0
}

export function MatchClock({ session, now, endsAt = session.endsAt, hidden = false }: {
  session: MinigameState
  now: () => number
  endsAt?: number
  hidden?: boolean
}) {
  const audio = useAudio()
  const shown = session.phase === 'playing' && !hidden
  useSecondTick(shown, endsAt, now)
  const left = Math.max(0, Math.ceil(((endsAt ?? 0) - now()) / 1000))
  const last = shown && left <= LAST
  const counting = last && left >= 1
  useOnChange(session.phase, (phase) => { if (phase === 'playing') audio.play('stamp') })
  useOnChange(counting ? left : null, (second) => { if (second) audio.play('tick') })
  return (
    <span
      key={counting ? left : 'clock'}
      class={`match-clock${shown && left <= LATE ? ' is-late' : ''}${last ? ' is-last' : ''}${counting ? ' fx-pop' : ''}${shown && left === 0 ? ' is-out' : ''}`}
      aria-hidden={!shown}
    >
      {shown ? left : ' '}
    </span>
  )
}
