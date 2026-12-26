import './name.css'
import { useEffect, useRef } from 'preact/hooks'
import { gridCols, missDelay, NAME_MS, nameWinAt } from '../shared/name.ts'
import type { NameWall } from '../shared/wall.ts'
import { nameClaimCue, nameRevealCues } from './board-cues.ts'
import { useFlip } from './fx.tsx'
import { useRevealCues } from './useReveal.ts'
import { play } from './sound.ts'
import { useSecondsLeft } from './useSocket.ts'

export function NameBoard({ wall, now, still, sound, late = 0, colorOf }: {
  wall: NameWall
  now: () => number
  still: boolean
  sound: boolean
  late?: number
  colorOf: (id: string) => string
}) {
  const footRef = useRef<HTMLOListElement>(null)
  useFlip(footRef)

  const left = useSecondsLeft(wall.closesAt ?? 0, now, still || !wall.closesAt)

  const seenClaims = useRef(wall.claims.length)
  useEffect(() => {
    const prev = seenClaims.current
    seenClaims.current = wall.claims.length
    if (!sound || still || wall.claims.length <= prev) return
    play(nameClaimCue(wall.claims.map((c) => c.by)))
  }, [wall.claims.length, sound, still])

  useRevealCues(wall.revealed ? `${wall.settledAt ?? 0}` : '', sound && !still, () => ({
    lag: wall.settledAt === undefined ? late : Math.max(0, now() - wall.settledAt),
    cues: nameRevealCues(wall.claims.length, wall.total - wall.claims.length),
  }))

  const cols = gridCols(Math.max(1, wall.total))
  const rows = Math.max(1, Math.ceil(wall.total / cols))
  const missed = wall.revealed ? (wall.missed ?? []) : []
  const winAt = nameWinAt(wall.total - wall.claims.length) - late
  const topCount = Math.max(0, ...wall.counts.map((c) => c.count))

  return (
    <div class="name-board" data-review-id="board:name">
      <p class="name-board__tag" data-review-id="board:name-tag">
        {wall.cleared ? (
          <span class="name-board__stake is-cleared">All {wall.total}</span>
        ) : (
          <>
            {!wall.revealed && wall.each > 0 && <span class="name-board__stake">{wall.each} pts each</span>}
            <span class="name-board__tally">{wall.claims.length}/{wall.total}</span>
            {wall.closesAt !== undefined && left > 0 && (
              <span class="name-board__sec" data-left={Math.min(left, 6)}>{left}s</span>
            )}
          </>
        )}
      </p>
      <p class="name-board__head" data-review-id="board:name-prompt">{wall.prompt}</p>
      <div class="name-board__grid-wrap">
        <ol
          class="name-board__grid"
          data-review-id="board:name-grid"
          style={{ '--cols': cols, '--rows': rows }}
        >
          {Array.from({ length: wall.total }, (_, i) => {
            const claim = wall.claims[i]
            if (claim) {
              return (
                <li
                  key={`c:${claim.item}`}
                  class={still ? 'name-tile is-claimed' : 'name-tile is-claimed is-live'}
                  style={{ '--id': colorOf(claim.by) }}
                >
                  <span class="name-tile__label">{claim.item}</span>
                </li>
              )
            }
            const missIdx = i - wall.claims.length
            const miss = missed[missIdx]
            if (miss !== undefined) {
              const delay = missDelay(missIdx, missed.length) - late
              return (
                <li
                  key={`m:${miss}`}
                  class={still ? 'name-tile is-missed' : 'name-tile is-missed is-live'}
                  style={{ '--miss-delay': `${delay}ms` }}
                >
                  <span class="name-tile__label">{miss}</span>
                </li>
              )
            }
            return <li key={`e:${i}`} class="name-tile is-empty" aria-hidden="true" />
          })}
        </ol>
        {wall.closesAt !== undefined && !wall.cleared && left > 0 && left <= 5 && (
          <p key={left} class="name-board__count fx-pop" data-left={left} data-overlap aria-hidden="true">{left}</p>
        )}
      </div>
      {wall.revealed && !wall.claims.length ? (
        <strong class={still ? 'name-board__none' : 'name-board__none fx-rubber-stamp'} style={{ animationDelay: `${winAt + NAME_MS.nobodyAfter}ms`, animationFillMode: 'backwards' }}>No names</strong>
      ) : (
        <ol ref={footRef} class="name-board__foot" data-review-id="board:name-foot">
          {wall.counts.map((c) => {
            const winner = wall.revealed && topCount > 0 && c.count === topCount
            return (
              <li
                key={c.id}
                data-key={c.id}
                class={winner ? (still ? 'name-foot__item is-winner' : 'name-foot__item is-winner is-live') : c.count === 0 ? 'name-foot__item is-zero' : 'name-foot__item'}
                style={{ '--id': colorOf(c.id), '--win-at': `${winAt}ms` }}
              >
                <span class="name-foot__name">{c.name}</span>
                <span key={c.count} class={still || c.count === 0 ? 'name-foot__count' : 'name-foot__count fx-pop'}>{c.count}</span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
