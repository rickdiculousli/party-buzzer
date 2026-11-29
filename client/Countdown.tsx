import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useSecondsLeft } from './useSocket.ts'
import { nextTick, tickCue } from './board-cues.ts'
import { play } from './sound.ts'

const AHEAD_MS = 40

export function Countdown({ until, now, tense = false, frozen = false, sound = false, early = false, onZero }: {
  until: number
  now: () => number
  tense?: boolean
  frozen?: boolean
  sound?: boolean
  early?: boolean
  onZero?: () => void
}) {
  const polled = useSecondsLeft(until, now)
  const [struck, setStruck] = useState({ until, second: Infinity })
  const left = struck.until === until ? Math.min(polled, struck.second) : polled
  const from = useMemo(() => Math.max(0, until - now()), [until])
  const quiet = useRef(early)
  quiet.current = early
  const zero = useRef(onZero)
  zero.current = onZero

  useEffect(() => {
    if (frozen || (!sound && !zero.current)) return
    let timer: ReturnType<typeof setTimeout>
    let last = Infinity
    const arm = () => {
      const second = Math.min(nextTick(until - now()), last - 1)
      if (second < 0) return
      timer = setTimeout(() => {
        const offsetMs = Math.max(0, until - second * 1000 - now())
        const cue = tickCue(second)
        if (sound && cue && !quiet.current) play(cue, { offsetMs })
        last = second
        timer = setTimeout(() => {
          setStruck({ until, second })
          if (second === 0) zero.current?.()
          arm()
        }, offsetMs)
      }, Math.max(0, until - second * 1000 - now() - AHEAD_MS))
    }
    arm()
    return () => clearTimeout(timer)
  }, [until, sound, frozen])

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
        key={until}
        class={left === 0 || early ? 'board__rail is-over' : 'board__rail'}
        aria-hidden="true"
        style={{ '--left': `${from}ms` }}
      />
    </>
  )
}
