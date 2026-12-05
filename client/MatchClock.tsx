import './match.css'
import { useEffect, useRef } from 'preact/hooks'
import type { MinigameState } from '../shared/protocol.ts'
import { play } from './sound.ts'

const LAST = 5
const LATE = 10

export function useOnChange<T>(value: T, fire: (value: T) => void, mounted: T = value) {
  const seen = useRef(mounted)
  useEffect(() => {
    if (seen.current === value) return
    seen.current = value
    fire(value)
  }, [value])
}

export function MatchCount({ session, now, x, y }: { session: MinigameState; now: () => number; x: number; y: number }) {
  const count = session.startsAt ? Math.max(0, Math.ceil((session.startsAt - now()) / 1000)) : 0
  if (session.phase !== 'countdown' || count === 0) return null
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
  const shown = session.phase === 'playing' && !hidden
  const left = Math.max(0, Math.ceil(((endsAt ?? 0) - now()) / 1000))
  const last = shown && left <= LAST
  const counting = last && left >= 1
  useOnChange(session.phase, (phase) => { if (phase === 'playing') play('stamp') })
  useOnChange(counting ? left : null, (second) => { if (second) play('tick') })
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
