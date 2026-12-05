import type { GameModule, ModeContext } from '../../shared/modes/types.ts'
import { bump, leaderValue, scoreKey } from '../../shared/scoring.ts'
import { awardTo } from '../../shared/protocol.ts'

export type QuizbowlState = { powerEndsAt?: number }
export type QuizbowlOptions = {
  powerAfterFragment: number
  powerBonus: number
  neg: number
  bouncebacks: boolean
  itemsEnabled: boolean
}

function endPower(state: ModeContext<QuizbowlOptions, QuizbowlState>, at: number): boolean {
  if (state.game.moduleState.powerEndsAt !== undefined) return false
  state.game.moduleState.powerEndsAt = at
  return true
}

export const quizbowl: GameModule<QuizbowlOptions, QuizbowlState> = {
  id: 'quizbowl',
  name: 'Quizbowl-lite',
  options: [
    {
      kind: 'int',
      key: 'powerAfterFragment',
      label: 'Power ends after fragment',
      hint: '0 turns powers off',
      default: 2,
      min: 0,
      max: 9,
    },
    { kind: 'int', key: 'powerBonus', label: 'Power bonus', hint: 'Extra points for a buzz while the power is open', default: 50, min: 0, max: 500 },
    { kind: 'int', key: 'neg', label: 'Wrong-answer penalty', hint: 'Points lost for a wrong answer', default: 0, min: 0, max: 500 },
    {
      kind: 'bool',
      key: 'bouncebacks',
      label: 'Bouncebacks',
      hint: 'Wrong answerers sit out the rebound',
      default: true,
    },
    { kind: 'bool', key: 'itemsEnabled', label: 'Item drops', hint: 'A correct answer draws a random item', default: false },
  ],

  init: () => ({}),

  onArm: (state) => {
    state.game.moduleState.powerEndsAt = undefined
  },

  onAct(state, act) {
    if (act !== 'powerEnds') return false
    endPower(state, Date.now())
    return true
  },

  onFragmentEnd(state, completed, at) {
    const boundary = state.game.options.powerAfterFragment
    return boundary > 0 && completed >= boundary && endPower(state, at)
  },

  hostStatus(state) {
    if (state.game.options.powerAfterFragment === 0) return undefined
    const value = state.round.value
    return state.game.moduleState.powerEndsAt === undefined
      ? { label: 'Power open', tone: 'active', headline: `Power open · correct buzz worth ${value + state.game.options.powerBonus}` }
      : { label: 'Power ended', tone: 'inactive', headline: `Power ended · correct buzz worth ${value}` }
  },

  onCorrect(state) {
    const leader = state.round.order[0]
    if (!leader) return
    const cutoff = state.game.moduleState.powerEndsAt
    const powered =
      state.game.options.powerAfterFragment > 0 &&
      (cutoff === undefined || leader.at < cutoff)
    const points =
      leaderValue(state.round) + (powered ? state.game.options.powerBonus : 0)
    const key = scoreKey(state, leader.playerId)
    bump(state, key, points)
    state.round.award = awardTo(leader, key, points)
  },

  onWrong(state, neg) {
    const leader = state.round.order[0]
    if (!leader) return
    const key = scoreKey(state, leader.playerId)
    state.scores[key] ??= 0
    const penalty = neg === 0 ? 0 : state.game.options.neg
    if (penalty) bump(state, key, -penalty)
    state.round.award = { ...awardTo(leader, key, -penalty), penalty: true }
    if (state.game.options.bouncebacks !== false) {
      if (!state.round.lockedOut.includes(key)) state.round.lockedOut.push(key)
    }
  },

  grants(state) {
    if (state.game.options.itemsEnabled !== true) return []
    const leader = state.round.order[0]
    if (!leader) return []
    return [{ playerId: leader.playerId, random: true }]
  },

}
