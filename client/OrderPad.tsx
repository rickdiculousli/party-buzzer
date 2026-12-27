import './order.css'
import { useEffect, useState } from 'preact/hooks'
import { decodeOrder, emptyStamps, encodeOrder, ORDER_COUNT, tapOrder, type OrderStamps } from '../shared/order.ts'
import type { Round } from '../shared/protocol.ts'
import { haptic } from './haptics.ts'
import { useAudio } from './audio/context.tsx'
import { useSecondsLeft } from './useSocket.ts'

export function OrderPad({ round, playerId, now, paused, closed, still, onDraft, onLock }: {
  round: Round
  playerId: string
  now: () => number
  paused?: boolean
  closed: boolean
  still?: boolean
  onDraft: (value: number | null) => void
  onLock: (value: number) => void
}) {
  const audio = useAudio()
  const items = round.ordering?.items ?? []
  const mine = round.answers?.[playerId]
  const locked = mine !== undefined
  const [stamps, setStamps] = useState<OrderStamps>(() => (mine !== undefined ? decodeOrder(mine) : null) ?? emptyStamps())

  useEffect(() => {
    setStamps((mine !== undefined ? decodeOrder(mine) : null) ?? emptyStamps())
  }, [round.questionId, mine])

  const left = useSecondsLeft(round.closesAt ?? 0, now, !!paused || !!still)
  const expired = closed || (round.closesAt !== undefined && left === 0 && now() >= round.closesAt)
  const frozen = locked || expired || !!paused
  const stampedCount = stamps.filter((s) => s > 0).length
  const complete = stampedCount === ORDER_COUNT

  const tap = (index: number) => {
    if (still || frozen || (round.closesAt !== undefined && now() >= round.closesAt)) {
      if (!still) {
        haptic('refuse')
        audio.play('phone-refuse')
      }
      return
    }
    const had = stamps[index] !== 0
    const next = tapOrder(stamps, index)
    setStamps(next)
    const code = encodeOrder(next)
    haptic('pick')
    audio.play('phone-press', { rateScale: had ? 0.78 : 0.94 + next[index]! * 0.05 })
    onDraft(code > 0 ? code : null)
  }

  const lock = () => {
    if (still || frozen || !complete || (round.closesAt !== undefined && now() >= round.closesAt)) {
      if (!still) {
        haptic('refuse')
        audio.play('phone-refuse')
      }
      return
    }
    haptic('pick')
    audio.play('phone-press')
    onLock(encodeOrder(stamps))
  }

  return (
    <div class={`order-pad${locked ? ' is-locked' : ''}`} data-review-id="phone:order">
      <div class="order-pad__cards">
        {items.map((item, i) => {
          const rank = stamps[i] ?? 0
          return (
            <button
              key={i}
              type="button"
              class={`order-pad__card${rank > 0 ? ' is-stamped' : ''}`}
              aria-pressed={rank > 0}
              aria-disabled={frozen}
              onPointerDown={() => tap(i)}
              onKeyDown={(e) => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap(i) } }}
            >
              <span class={`order-pad__badge${rank > 0 ? ' fx-pop' : ''}`} key={`${i}:${rank}`}>
                {rank > 0 ? rank : ''}
              </span>
              <span class="order-pad__label">{item}</span>
            </button>
          )
        })}
      </div>
      {expired && !complete ? (
        <p class="order-pad__done" data-review-id="phone:order-locked">Time’s up</p>
      ) : locked ? (
        <p class="order-pad__done" data-review-id="phone:order-locked">Locked</p>
      ) : expired ? (
        <p class="order-pad__done" data-review-id="phone:order-locked">Time’s up</p>
      ) : (
        <button
          type="button"
          class={complete ? 'btn btn--major btn--primary order-pad__lock' : 'btn btn--major order-pad__lock'}
          data-review-id="phone:lock"
          aria-disabled={!complete}
          onClick={lock}
        >
          {complete ? 'Lock in' : stampedCount > 0 ? `${stampedCount} of ${ORDER_COUNT}` : 'Tap 1 to 4'}
        </button>
      )}
    </div>
  )
}
