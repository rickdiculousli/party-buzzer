import './title-phone.css'
import type { ClientMsg, State } from '../shared/protocol.ts'
import type { CastGroup, TitleCard } from '../shared/wall.ts'
import type { Link } from './link.ts'
import { Buzzer, lostWhy, type Look } from './Buzzer.tsx'
import { PlayerBar } from './PlayerBar.tsx'
import { eyebrowOf, partsOf } from './TitleCard.tsx'
import { haptic } from './haptics.ts'
import { play } from './sound.ts'

const and = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

function sideOf(cast: CastGroup[], playerId: string | null) {
  const side = cast.find((g) => g.name && g.members.some((m) => m.id === playerId))
  if (!side || cast.length < 2 || (!side.color && cast.some((g) => g.color))) return null
  const mates = side.members.filter((m) => m.id !== playerId).map((m) => m.name)
  const role = side.members.find((m) => m.id === playerId)?.role
  return { side, role, with: mates.length ? and(mates) : '' }
}

export function TitlePhone({ state, card, playerId, link, score, still, send }: {
  state: State
  card: TitleCard
  playerId: string | null
  link: Link
  score: number
  still: boolean
  send: (message: ClientMsg) => void
}) {
  const on = !!playerId && !!state.minigame?.lobby?.ready.includes(playerId)
  const ready = card.ready
  const look: Look = !ready ? 'waiting' : on ? 'first' : 'primary'
  const sub = ready && on ? `${ready.count} of ${ready.of} ready · tap to undo` : card.waits
  const Part = state.minigame?.phase === 'ready' ? partsOf(card)?.phone : undefined
  const mine = Part ? null : sideOf(card.cast, playerId)
  const press = () => {
    if (still || !ready) return
    send({ t: 'minigameLobby', change: { do: 'ready', on: !on } })
    haptic('press')
    play('phone-press')
  }
  return (
    <main class="player title-phone" data-review-id="phone:root" data-mood={look} data-link={link}>
      <PlayerBar state={state} playerId={playerId} score={score} />
      <div class="title-phone__card" data-review-id="phone:title">
        <p class="eyebrow title-phone__eyebrow">{eyebrowOf(card)}</p>
        <h2 class="title-phone__name">{card.title}</h2>
        {!Part && <p class="title-phone__line">{card.phone}</p>}
        {(card.stakes || mine) && (
          <div class="title-phone__facts">
            {card.stakes && <span class="chip title-phone__stakes">{card.stakes}</span>}
            {mine && (
              <p class="title-phone__side" data-review-id="phone:title-side">
                {mine.role ? (
                  <><b style={{ color: mine.side.color }}>{mine.side.name}</b> · {mine.role}{mine.with && `, with ${mine.with}`}</>
                ) : (
                  <>You’re on <b style={{ color: mine.side.color }}>{mine.side.name}</b>{mine.with && ` with ${mine.with}`}</>
                )}
              </p>
            )}
          </div>
        )}
      </div>
      {Part && <div class="title-phone__part"><Part state={state} card={card} playerId={playerId} send={send} /></div>}
      <Buzzer
        id="phone:ready"
        look={look}
        label={!ready ? 'Wait' : on ? 'Ready' : 'Ready?'}
        sub={sub}
        lost={lostWhy(link)}
        live={!!ready && link === 'online'}
        still={still}
        onPress={press}
      />
    </main>
  )
}
