import './landslide.css'
import { useEffect, useState } from 'preact/hooks'
import type { Round } from '../shared/protocol.ts'
import { FALSE_SIDE, LANDSLIDE, LANDSLIDE_MS, standing, TRUE_SIDE } from '../shared/landslide.ts'
import { haptic } from './haptics.ts'
import { useAudio } from './audio/context.tsx'
import { InkStamp } from './LandslideBoard.tsx'
import { useSecondsLeft } from './useSocket.ts'

const minus = (n: number) => (n < 0 ? `−${-n}` : `${n}`)
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`)

export function ClimbFinish({ round, playerId }: { round: Round; playerId: string }) {
  const audio = useAudio()
  const climb = round.climb!
  const me = standing(climb, playerId, true)
  const up = me.ledge >= LANDSLIDE.summit
  const paid = round.paid?.[playerId] ?? me.points
  const wave = climb.waves[playerId]
  return (
    <div class={`climb-end ${up ? 'is-summit' : 'is-swept'}`} data-review-id="phone:climb-end">
      <p class="climb-end__state">{up ? 'Summit' : 'Swept off'}</p>
      <p class="climb-end__score">{signed(paid)}</p>
      <p class="climb-end__detail">
        {wave ? `Includes +${wave} summit bonus` : `Reached ledge ${me.ledge} of ${LANDSLIDE.summit}`}
      </p>
    </div>
  )
}

export function ClimbPad({ round, playerId, now, onSide }: {
  round: Round
  playerId: string
  now: () => number
  onSide: (side: number) => void
}) {
  const audio = useAudio()
  const climb = round.climb!
  const mine = round.answers?.[playerId]
  const [side, setSide] = useState(mine)
  const looking = climb.truth === undefined
  useEffect(() => setSide(mine), [mine, looking, climb.no])
  const landed = useSecondsLeft(looking ? 0 : climb.at + LANDSLIDE_MS.rocks, now) === 0
  const count = useSecondsLeft(looking ? round.closesAt ?? 0 : 0, now)
  const me = standing(climb, playerId, looking || landed)
  const up = me.ledge >= LANDSLIDE.summit
  const missed = !looking && mine !== undefined && mine !== climb.truth
  const hit = landed && missed && !up
  useEffect(() => {
    if (hit) haptic('refuse')
  }, [hit, climb.no])

  const tap = (to: number) => {
    if (!looking || up || (round.closesAt !== undefined && now() >= round.closesAt)) {
      haptic('refuse')
      audio.play('phone-refuse')
      return
    }
    if (to === side) return
    setSide(to)
    haptic('pick')
    audio.play('phone-press')
    onSide(to)
  }

  return (
    <div class="climb" data-review-id="phone:climb">
      <div class="climb__top">
        <p class="climb__ledge" data-review-id="phone:climb-ledge">{up ? 'Summit' : `Ledge ${me.ledge} of ${LANDSLIDE.summit}`} · {minus(me.points)}</p>
        <p class="climb__count" data-review-id="phone:climb-count" aria-live="polite">{!up && count > 0 && count <= LANDSLIDE_MS.warn / 1000 ? count : ''}</p>
      </div>
      <p class="climb__news" data-review-id="phone:climb-news">
        {climb.text}
        <InkStamp key={climb.no} truth={!looking && landed ? climb.truth : undefined} />
      </p>
      <div class="climb__pads">
        {[[TRUE_SIDE, 'True'], [FALSE_SIDE, 'False']].map(([value, label]) => (
          <button
            key={value}
            class={side === value && !up ? 'climb__pad is-mine' : 'climb__pad'}
            aria-pressed={side === value}
            aria-disabled={!looking || up}
            onPointerDown={() => tap(value as number)}
            onKeyDown={(e) => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) tap(value as number) }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
