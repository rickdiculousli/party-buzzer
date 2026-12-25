import type { PlayerId, State } from '../shared/protocol.ts'
import { everyoneAnswers } from '../shared/answers.ts'
import { moduleFor } from './modes/index.ts'

export function buzzBlockReason(state: State, playerId: PlayerId): string | null {
  if (everyoneAnswers(state.round.kind)) return state.round.kind
  const frozen = state.effects.some((e) =>
    e.kind === 'frozen' && e.playerId === playerId && e.attemptId === state.round.attemptId,
  )
  if (frozen) return 'frozen'
  return moduleFor(state.game.id).canBuzz?.(state, playerId) ?? null
}

export function reactBlockReason(state: State, playerId: PlayerId): string | null {
  if (state.arrival) return 'arrival'
  if (state.minigame) return 'minigame'
  const r = state.round
  if (r.award) return null
  if (r.phase !== 'LOCKED') return 'not-locked'
  if (r.order[0]?.playerId === playerId) return 'answering'
  return null
}
