import { useEffect, useRef, useState } from 'preact/hooks'
import { chunks, spokenProgress } from '../shared/tunables.ts'
import { tune } from './css-tune.ts'

const partsOf = (transcript: string) => chunks(transcript || 'no answer')

export const settleMs = (transcript: string, scope?: Element) =>
  partsOf(transcript).length * tune('--type-chunk', scope) + tune('--verdict-hold', scope)

export function Spoken({
  transcript,
  hit,
  tail,
  prefix,
  originMs,
  now,
  paused = false,
  onSettled,
  instant = false,
}: {
  transcript: string
  hit: boolean
  tail?: string
  prefix: string
  originMs?: number
  now?: () => number
  paused?: boolean
  onSettled?: () => void
  instant?: boolean
}) {
  const parts = partsOf(transcript)
  const line = useRef<HTMLParagraphElement>(null)
  const fire = useRef(onSettled)
  fire.current = onSettled
  const firedFor = useRef('')

  const [ticks, tick] = useState(0)
  const local = useRef({ transcript: '', elapsed: 0, resumedAt: 0, paused: false })
  if (originMs === undefined) {
    const perf = performance.now()
    if (local.current.transcript !== transcript) {
      local.current = { transcript, elapsed: 0, resumedAt: perf, paused }
    } else if (local.current.paused !== paused) {
      if (paused) local.current.elapsed += Math.max(0, perf - local.current.resumedAt)
      else local.current.resumedAt = perf
      local.current.paused = paused
    }
  }

  const scope = line.current ?? undefined
  const chunkMs = tune('--type-chunk', scope)
  const holdMs = tune('--verdict-hold', scope)
  const elapsedMs = instant
    ? Infinity
    : originMs !== undefined && now
      ? Math.max(0, now() - originMs)
      : local.current.paused
        ? local.current.elapsed
        : local.current.elapsed + Math.max(0, performance.now() - local.current.resumedAt)

  const { shown, settled, nextAtMs } = spokenProgress(elapsedMs, parts.length, chunkMs, holdMs)

  useEffect(() => {
    if (instant || paused || nextAtMs === Infinity) return
    const t = setTimeout(() => tick((n) => n + 1), Math.max(0, nextAtMs - elapsedMs))
    return () => clearTimeout(t)
  }, [transcript, originMs, paused, instant, nextAtMs, shown, settled, ticks])

  useEffect(() => {
    const key = `${transcript}:${originMs ?? ''}`
    if (!settled) {
      if (firedFor.current === key) firedFor.current = ''
      return
    }
    if (instant || firedFor.current === key) return
    firedFor.current = key
    fire.current?.()
  }, [settled, transcript, originMs, instant])

  return (
    <p ref={line} class={`${prefix}__spoken ${settled ? (hit ? 'is-hit' : 'is-miss') : ''}`}>
      “{parts.slice(0, shown).join(' ')}
      {shown >= parts.length && '”'}
      {shown >= parts.length && tail}
    </p>
  )
}
