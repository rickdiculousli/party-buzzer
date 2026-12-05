import './arrival-board.css'
import { activePracticePlayers, practiceLobbyId, type PracticeFeedback } from './arrival-feedback.ts'
import { colorForPlayer } from './ui.ts'
import { NEXT_LABEL } from '../shared/arrival.ts'
import type { TitleCard } from '../shared/wall.ts'
import type { State } from '../shared/protocol.ts'
import { Burst } from './fx.tsx'

export function ArrivalBoard({ state, title, feedback, pulseNow, joins }: {
  state: State
  title: TitleCard | null
  feedback: PracticeFeedback
  pulseNow: number
  joins?: { fresh: (id: string) => boolean; landed: Set<string> }
}) {
  if (title) {
    return (
      <div class="arrival-board" data-review-id="board:arrival-introduction">
        <p class="eyebrow arrival-board__label">{title.place === 'next' ? NEXT_LABEL : 'First block'}</p>
        <h2 class="arrival-board__title fx-rise">{title.title}</h2>
        <p class="arrival-board__goal">{title.goal}</p>
        {title.detail && <p class="arrival-board__goal">{title.detail}</p>}
        <p class="chip arrival-board__wait" data-review-id="board:title-waits">{title.waits}</p>
      </div>
    )
  }

  const lobbyId = practiceLobbyId(state)
  const lit = activePracticePlayers(feedback, lobbyId, pulseNow)
  const tested = state.arrival?.kind === 'lobby' ? state.arrival.testedPlayerIds : []
  return (
    <div class="arrival-board" data-review-id="board:arrival-lobby">
      <h2 class="arrival-board__title">Test buzzer</h2>
      <p class="arrival-board__goal">Practice only · no points</p>
      <ul class="arrival-board__roster" data-review-id="board:arrival-roster">
        {[...state.players].sort((a, b) => Number(b.connected) - Number(a.connected)).map((p) => {
          const on = lit.includes(p.id)
          const seq = feedback.pulses[p.id]?.seq ?? 0
          const fresh = !!joins?.fresh(p.id)
          return (
            <li
              key={p.id}
              class={`arrival-board__player fx-anchor${on ? ' is-lit' : ''}${p.connected ? '' : ' is-away'}${fresh && !joins!.landed.has(p.id) ? ' fx-drop' : ''}`}
              style={{ '--id': colorForPlayer(state, p.id), '--fx-color': colorForPlayer(state, p.id) }}
              onAnimationEnd={(e) => { if (e.target === e.currentTarget && e.animationName === 'fx-drop') joins?.landed.add(p.id) }}
            >
              {on && <span key={seq} class="arrival-board__ring fx-ripple" aria-hidden="true" />}
              {fresh && <Burst kind="sparkle" tint={colorForPlayer(state, p.id)} />}
              <span key={on ? seq : 0} class={on ? 'arrival-board__name fx-flash fx-flash--tint' : 'arrival-board__name'}>
                {p.name}
              </span>
              {!p.connected && <span class="chip chip--away">away</span>}
              <span class={tested.includes(p.id) ? 'chip chip--won' : 'chip'}>
                {tested.includes(p.id) ? 'Tested' : 'Not yet'}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
