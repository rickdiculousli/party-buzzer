import './title-phone.css'
import type { ComponentChildren } from 'preact'
import type { ClientMsg, State } from '../shared/protocol.ts'
import type { CastGroup, TitleCard } from '../shared/wall.ts'
import type { Link } from './link.ts'
import { Buzzer, lostWhy, type Look } from './Buzzer.tsx'
import { PlayerBar } from './PlayerBar.tsx'
import { Clauses, eyebrowOf, partsOf } from './TitleCard.tsx'
import { haptic } from './haptics.ts'
import { play } from './sound.ts'

export const and = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

function sideOf(cast: CastGroup[], playerId: string | null) {
  const side = cast.find((g) => g.name && g.members.some((m) => m.id === playerId))
  if (!side || cast.length < 2 || (!side.color && cast.some((g) => g.color))) return null
  const mates = side.members.filter((m) => m.id !== playerId).map((m) => m.name)
  const role = side.members.find((m) => m.id === playerId)?.role
  return { side, role, with: mates.length ? and(mates) : '' }
}

export function SideWords({ name, color, role, mates }: { name: string; color?: string; role?: string; mates: string }) {
  const side = <b style={{ color }}>{name}</b>
  return role ? <>{side} · {role}{mates && `, with ${mates}`}</> : <>You’re on {side}{mates && ` with ${mates}`}</>
}

export function TitleSheet({ eyebrow, title, zoom = false, line, stakes, side, review = false }: {
  eyebrow: string
  title: string
  zoom?: boolean
  line?: ComponentChildren
  stakes?: string | null
  side?: ComponentChildren
  review?: boolean
}) {
  return (
    <div class="title-phone__card" data-review-id={review ? 'phone:title' : undefined}>
      <p class="eyebrow title-phone__eyebrow">{eyebrow}</p>
      <h2 key={title} class={zoom ? 'title-phone__name fx-zoom' : 'title-phone__name'}>{title}</h2>
      {line !== undefined && <p class="title-phone__line">{line}</p>}
      {(stakes || side) && (
        <div class="title-phone__facts">
          {stakes && <span class="chip title-phone__stakes"><Clauses text={stakes} /></span>}
          {side && <p class="title-phone__side" data-review-id={review ? 'phone:title-side' : undefined}>{side}</p>}
        </div>
      )}
    </div>
  )
}

export const matchEyebrow = (card: TitleCard | null) => !card ? '' : card.place === 'only' ? 'Now' : eyebrowOf(card)

const unpickedIn = (cast: CastGroup[], playerId: string | null) =>
  cast.some((g) => g.color) && cast.some((g) => !g.color && g.members.some((m) => m.id === playerId))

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
  const unpicked = !!ready && !on && unpickedIn(card.cast, playerId)
  const look: Look = !ready || unpicked ? 'waiting' : on ? 'first' : 'primary'
  const sub = unpicked ? 'Join a team above' : ready && on ? `${ready.count} of ${ready.of} ready · tap to undo` : card.waits
  const Part = state.minigame?.phase === 'ready' ? partsOf(card)?.phone : undefined
  const mine = Part ? null : sideOf(card.cast, playerId)
  const press = () => {
    if (still || !ready || unpicked) return
    send({ t: 'minigameLobby', change: { do: 'ready', on: !on } })
    haptic('press')
    play('phone-press')
  }
  return (
    <main class="player title-phone" data-review-id="phone:root" data-mood={look} data-link={link} data-unpicked={unpicked ? '' : undefined}>
      <PlayerBar state={state} playerId={playerId} score={score} />
      <TitleSheet
        eyebrow={eyebrowOf(card)}
        title={card.title}
        zoom={!still}
        line={Part ? undefined : card.phone}
        stakes={card.stakes}
        side={mine && <SideWords name={mine.side.name ?? ''} color={mine.side.color} role={mine.role} mates={mine.with} />}
        review
      />
      {Part && <div class="title-phone__part"><Part state={state} card={card} playerId={playerId} send={send} /></div>}
      <Buzzer
        id="phone:ready"
        look={look}
        label={unpicked ? 'Pick a team' : !ready ? 'Wait' : on ? 'Ready' : 'Ready?'}
        sub={sub}
        lost={lostWhy(link)}
        live={!!ready && !unpicked && link === 'online'}
        still={still}
        onPress={press}
      />
    </main>
  )
}
