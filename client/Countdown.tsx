import { useEffect, useRef, useState } from 'preact/hooks'
import { useSecondsLeft } from './useSocket.ts'
import { startCountdownTicks } from './audio/bed.ts'
import { useAudio } from './audio/context.tsx'

export function Countdown({ until, now, tense = false, frozen = false, sound = false, early = false, onZero }: {
  until: number
  now: () => number
  tense?: boolean
  frozen?: boolean
  sound?: boolean
  early?: boolean
  onZero?: () => void
}) {
  const audio = useAudio()
  const polled = useSecondsLeft(until, now, frozen)
  const [struck, setStruck] = useState({ until, second: Infinity })
  const left = struck.until === until ? Math.min(polled, struck.second) : polled
  const prev = useRef({ until, frozen })
  const rail = useRef({ key: until, from: Math.max(0, until - now()) })
  if (until !== prev.current.until) {
    const resumed = prev.current.frozen && !frozen
    if (!resumed) rail.current = { key: until, from: Math.max(0, until - now()) }
  }
  prev.current = { until, frozen }
  const quiet = useRef(early)
  quiet.current = early
  const zero = useRef(onZero)
  zero.current = onZero

  useEffect(() => {
    if (frozen || (!sound && !zero.current)) return
    return startCountdownTicks({
      until,
      now,
      audio,
      sound,
      early: () => quiet.current,
      onStruck: (second) => setStruck({ until, second }),
      onZero: () => zero.current?.(),
    })
  }, [until, sound, frozen, audio])

  if (!tense) {
    return (
      <p class="board__countdown" data-review-id="board:countdown" data-overlap aria-label={`${left} seconds`}>
        {left}
      </p>
    )
  }
  return (
    <>
      <p class="board__countdown" data-review-id="board:countdown" data-overlap data-left={early ? undefined : Math.min(left, 6)} aria-label={`${left} seconds`}>
        <span key={left} class="board__countdown-n">{left}</span>
      </p>
      <span
        key={rail.current.key}
        class={left === 0 || early ? 'board__rail is-over' : frozen ? 'board__rail is-frozen' : 'board__rail'}
        aria-hidden="true"
        style={{ '--left': `${rail.current.from}ms` }}
      />
    </>
  )
}
