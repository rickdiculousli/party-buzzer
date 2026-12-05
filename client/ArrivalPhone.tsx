import './arrival-phone.css'
import { activePracticePlayers, practiceLobbyId, type PracticeFeedback } from './arrival-feedback.ts'
import { NEXT_LABEL } from '../shared/arrival.ts'
import type { TitleCard } from '../shared/wall.ts'
import type { PlayerId, State } from '../shared/protocol.ts'
import { Buzzer, lostWhy } from './Buzzer.tsx'
import type { Link } from './link.ts'

export function ArrivalPhone({ state, title, playerId, link, still, feedback, pulseNow, onPractice }: {
  state: State
  title: TitleCard | null
  playerId: PlayerId | null
  link: Link
  still: boolean
  feedback: PracticeFeedback
  pulseNow: number
  onPractice: () => void
}) {
  if (title) {
    return (
      <div class="arrival-phone" data-review-id="phone:arrival-introduction">
        <p class="eyebrow">{title.place === 'next' ? NEXT_LABEL : 'First block'}</p>
        <h2 class="arrival-phone__title">{title.title}</h2>
        <p class="arrival-phone__text">{title.phone}</p>
        {title.detail && <p class="arrival-phone__text">{title.detail}</p>}
        <p class="arrival-phone__wait chip">{title.waits}</p>
      </div>
    )
  }

  const joined = !!playerId && state.players.some((p) => p.id === playerId)
  const can = joined && link === 'online'
  const lobbyId = practiceLobbyId(state)
  const confirmed = !!playerId && activePracticePlayers(feedback, lobbyId, pulseNow).includes(playerId)
  const tested = !!playerId && state.arrival?.kind === 'lobby' && state.arrival.testedPlayerIds.includes(playerId)

  return (
    <div class="arrival-phone" data-review-id="phone:arrival-lobby">
      <Buzzer
        id="phone:practice"
        look={!joined ? 'waiting' : confirmed ? 'first' : 'primary'}
        tone="practice"
        label={confirmed ? 'Buzzer tested' : 'Test buzzer'}
        sub={joined ? 'Practice only · no points' : 'Join the game to test your buzzer'}
        lost={joined ? lostWhy(link) : undefined}
        live={can}
        still={still}
        onPress={onPractice}
      />
      <p class={tested ? 'arrival-phone__status chip chip--won' : 'arrival-phone__status chip'} aria-live="polite">
        {tested ? 'Buzzer tested' : 'Not tested yet'}
      </p>
    </div>
  )
}
