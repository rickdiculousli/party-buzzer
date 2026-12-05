import type { GameModule } from '../../shared/modes/types.ts'
import { awardTo } from '../../shared/protocol.ts'
import { scoreKey } from '../../shared/scoring.ts'

export const buzzer: GameModule = {
  id: 'buzzer',
  name: 'Pure buzzer',
  scoreless: true,
  options: [],
  init: () => ({}),
  onCorrect(state) {
    const leader = state.round.order[0]
    if (leader) state.round.award = awardTo(leader, scoreKey(state, leader.playerId), 0)
  },
  onWrong(state) {
    const leader = state.round.order[0]
    if (leader) state.round.award = { ...awardTo(leader, scoreKey(state, leader.playerId), 0), penalty: true }
  },
}
