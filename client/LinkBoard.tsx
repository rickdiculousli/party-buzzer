import './link.css'
import { useEffect, useRef, useState } from 'preact/hooks'
import { LINK, LINK_MS, linkTimes } from '../shared/link.ts'
import type { LinkWall } from '../shared/wall.ts'
import { linkRevealCues } from './board-cues.ts'
import { Burst, reduced } from './fx.tsx'
import { play } from './sound.ts'

function turnDuration(shown: number, fast: boolean): number {
  if (fast) return shown === 3 ? LINK_MS.fast4 : LINK_MS.fast
  return LINK_MS.turns[Math.min(LINK_MS.turns.length - 1, Math.max(0, shown - LINK.start))] ?? LINK_MS.turns[0]
}

export function LinkBoard({ wall, now, still, sound, paused, late = 0, colorOf }: {
  wall: LinkWall
  now: () => number
  still: boolean
  sound: boolean
  paused: boolean
  late?: number
  colorOf: (id: string) => string
}) {
  const revealed = wall.answer !== undefined
  const shown = wall.cards.length
  const quiet = still || reduced()
  const [tick, setTick] = useState(0)
  const prevShown = useRef(shown)
  const prevCount = useRef(wall.entries.length)
  const holdHeard = useRef(false)
  const revealHeard = useRef(false)

  const leftMs = !revealed && wall.nextAt !== undefined ? Math.max(0, wall.nextAt - now()) : null
  const holdWindow = wall.fast ? LINK_MS.fast4 : LINK_MS.hold4
  const holding4 = !revealed && shown === 3 && leftMs !== null && leftMs <= holdWindow

  useEffect(() => {
    if (quiet || paused || revealed || wall.nextAt === undefined) return
    let raf = 0
    const step = () => {
      setTick((n) => (n + 1) & 0x3fffffff)
      if (wall.nextAt !== undefined && now() < wall.nextAt) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [quiet, paused, revealed, wall.nextAt, shown])

  useEffect(() => {
    const was = prevShown.current
    prevShown.current = shown
    if (sound && !still && shown > was && shown > LINK.start) {
      play(shown >= 5 ? 'link-card-5' : shown === 4 ? 'link-card-4' : 'link-card-3')
    }
  }, [shown, sound, still])

  useEffect(() => {
    const was = prevCount.current
    prevCount.current = wall.entries.length
    if (sound && !still && !revealed && wall.entries.length > was) {
      play('stamp')
    }
  }, [wall.entries.length, sound, still, revealed])

  useEffect(() => {
    if (shown < 3) {
      holdHeard.current = false
      return
    }
    if (!holding4 || !sound || still || holdHeard.current) return
    holdHeard.current = true
    play('tick-last')
  }, [holding4, shown, sound, still])

  const rightEntries = wall.entries.filter((e) => e.hit)
  const wrongEntries = wall.entries.filter((e) => !e.hit)
  const times = revealed ? linkTimes(rightEntries.length, wrongEntries.length) : null

  useEffect(() => {
    if (!revealed || !times) {
      revealHeard.current = false
      return
    }
    if (!sound || still || revealHeard.current) return
    revealHeard.current = true
    const lag = wall.settledAt !== undefined ? Math.max(late, now() - wall.settledAt) : late
    const stops: (() => void)[] = []
    for (const { cue, offsetMs = 0, rateScale, gain } of linkRevealCues(rightEntries.length, wrongEntries.length)) {
      if (offsetMs - lag < -80) continue
      stops.push(play(cue, { offsetMs: Math.max(0, offsetMs - lag), rateScale, gain }))
    }
    return () => { for (const stop of stops) stop() }
  }, [revealed, sound, still])

  const spanMs = turnDuration(shown, !!wall.fast)
  const leftFrac = leftMs !== null && spanMs > 0 ? Math.min(1, Math.max(0, leftMs / spanMs)) : 0
  const ms = (n: number) => `${Math.round(n - late)}ms`
  const rightIndex = new Map(rightEntries.map((e, i) => [e.id, i]))
  const wrongIndex = new Map(wrongEntries.map((e, i) => [e.id, i]))

  void tick

  return (
    <div class={quiet ? 'link-board is-still' : 'link-board'} data-review-id="board:link">
      <div class="link-board__head" data-rig-target={revealed ? '' : undefined}>
        {revealed && (
          <p
            class={rightEntries.length > 0 ? 'link-board__answer is-won fx-rubber-stamp fx-anchor' : 'link-board__answer fx-rubber-stamp fx-anchor'}
            data-review-id="board:link-answer"
            style={times ? { '--reveal-delay': ms(times.linkAt) } : undefined}
          >
            {wall.answer}
            {rightEntries.length > 0 && !quiet && <Burst kind="stars" from={['left', 'bottom', 'right']} />}
          </p>
        )}
      </div>

      <div class="link-board__cards" data-review-id="board:link-cards">
        {Array.from({ length: wall.total }, (_, i) => {
          const cardNo = i + 1
          const up = i < shown
          const word = wall.cards[i]
          const price = i >= 1 ? wall.tiers[i - 1] : undefined
          const active = !revealed && !wall.fast && shown === cardNo && cardNo >= LINK.start
          const next = !revealed && i === shown
          const past = !revealed && cardNo >= LINK.start && cardNo < shown
          const fresh = !quiet && up && i === shown - 1 && shown > LINK.start
          const hold = !quiet && i === 3 && holding4
          const showMeter = next && !holding4 && !quiet && leftMs !== null
          const cardClass = [
            'link-card',
            up && 'is-up',
            active && 'is-active',
            fresh && 'is-fresh',
            hold && 'is-holding',
          ].filter(Boolean).join(' ')
          const priceClass = [
            'link-col__price',
            active ? 'is-live' : next ? 'is-next' : past ? 'is-past' : '',
          ].filter(Boolean).join(' ')
          return (
            <div key={cardNo} class="link-col" data-card={cardNo}>
              <div class={priceClass} aria-hidden={price === undefined || undefined}>
                {price !== undefined && (
                  <>
                    <span>{price}</span>
                    {active && <span class="link-col__pip" aria-hidden="true" />}
                  </>
                )}
              </div>
              <div class={showMeter ? 'link-col__meter is-armed' : 'link-col__meter'} aria-hidden="true">
                {showMeter && <span class="link-col__meter-fill" style={{ transform: `scaleX(${leftFrac.toFixed(4)})` }} />}
              </div>
              <div class={cardClass} data-review-id={`board:link-card-${cardNo}`}>
                <div class="link-card__body">
                  <div class="link-card__face link-card__face--front" aria-hidden={!up || undefined}>
                    <span class="link-card__num">{cardNo}</span>
                    {word && <p class={word.length > 13 ? 'link-card__word is-long' : 'link-card__word'}>{word}</p>}
                  </div>
                  <div class="link-card__face link-card__face--back" aria-hidden={up || undefined}>
                    <span class="link-card__num">{cardNo}</span>
                    <span class="link-card__emblem" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <div class="link-board__stacks" data-review-id="board:link-stacks">
        {Array.from({ length: wall.total }, (_, i) => {
          const cardNo = i + 1
          const colEntries = wall.entries.filter((e) => e.shown === cardNo)
          const dense = colEntries.length >= 5
          const crowd = colEntries.length >= 4 && !dense
          const stackClass = ['link-stack', crowd && 'is-crowd', dense && 'is-dense'].filter(Boolean).join(' ')
          return (
            <ol key={cardNo} class={stackClass} data-card={cardNo}>
              {colEntries.map((entry) => {
                const isRight = revealed && !!entry.hit
                const isWrong = revealed && !entry.hit
                const delay = !times ? undefined
                  : entry.overridden ? '0ms'
                  : isRight ? ms(times.rightAt + (rightIndex.get(entry.id) ?? 0) * times.stepMs)
                  : isWrong ? ms(times.wrongAt + (wrongIndex.get(entry.id) ?? 0) * times.wrongStepMs)
                  : undefined
                const cls = ['link-plate', !revealed && 'fx-drop'].filter(Boolean).join(' ')
                return (
                  <li
                    key={entry.id}
                    class={cls}
                    data-review-id={`board:link-plate:${entry.id}`}
                    style={{ '--id': colorOf(entry.id) }}
                  >
                    <span class="link-plate__top" aria-hidden={isRight || undefined}>
                      <span class="link-plate__name">{entry.name}</span>
                      {isWrong && entry.text && (
                        <span class="link-plate__quote fx-pop" style={delay ? { '--reveal-delay': delay } : undefined}>“{entry.text}”</span>
                      )}
                    </span>
                    {isRight && (
                      <span class="link-plate__win" style={delay ? { '--reveal-delay': delay } : undefined}>
                        <span class="link-plate__name">{entry.name}</span>
                        <span class="link-plate__pay">+{entry.pay}</span>
                      </span>
                    )}
                    {isWrong && <span class="link-plate__miss-rim" style={delay ? { '--reveal-delay': delay } : undefined} aria-hidden="true" />}
                  </li>
                )
              })}
            </ol>
          )
        })}
      </div>
    </div>
  )
}
