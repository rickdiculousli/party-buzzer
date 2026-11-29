import './arrival-phone.css'
import { activePracticePlayers, practiceLobbyId, type PracticeFeedback } from './arrival-feedback.ts'
import { NEXT_LABEL, type ArrivalPresentation } from '../shared/arrival.ts'
import type { PlayerId, State } from '../shared/protocol.ts'
import { Buzzer, lostWhy } from './Buzzer.tsx'
import type { Link } from './link.ts'

export function ArrivalPhone({ state, arrival, playerId, link, still, feedback, pulseNow, onPractice }: {
  state: State
  arrival: ArrivalPresentation
  playerId: PlayerId | null
  link: Link
  still: boolean
  feedback: PracticeFeedback
  pulseNow: number
  onPractice: () => void
}) {
  if (arrival.kind === 'introduction') {
    return (
      <div class="arrival-phone" data-review-id="phone:arrival-introduction">
        <p class="eyebrow">{arrival.next ? NEXT_LABEL : 'First block'}</p>
        <h2 class="arrival-phone__title">{arrival.title}</h2>
        <p class="arrival-phone__text">{arrival.phone}</p>
        {arrival.detail && <p class="arrival-phone__text">{arrival.detail}</p>}
        <p class="arrival-phone__wait chip">Waiting for the host</p>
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
