import './match.css'
import type { ComponentChildren } from 'preact'
import type { MinigameFrame, State } from '../shared/protocol.ts'
import { CountUp } from './fx.tsx'
import { matchPlace, watching } from './match-words.ts'
import { ordinal } from './ui.ts'

export function MatchResult({ state, playerId, frame, headline, color }: {
  state: State
  playerId: string | null
  frame: MinigameFrame | null
  headline?: ComponentChildren
  color?: string
}) {
  const watched = watching(state, playerId, frame)
  const place = matchPlace(state, playerId)
  const points = state.minigame?.results?.find((r) => r.playerId === playerId)?.points ?? 0
  const head = watched ? 'You watched this one'
    : headline ?? (place ? `${ordinal(place.place)} of ${place.of}` : 'Match over')
  const tone = watched ? undefined : headline ? color : place?.place === 1 ? 'var(--brass-lit)' : undefined

  return (
    <section class="match-result">
      <h2 class={watched ? 'match-result__head fx-pop is-watched' : 'match-result__head fx-pop'} style={tone ? { color: tone } : undefined}>{head}</h2>
      {!watched && (points > 0
        ? <p class="match-result__points readout">+<CountUp to={points} /></p>
        : <p class="match-result__none">No points this match</p>)}
    </section>
  )
}
