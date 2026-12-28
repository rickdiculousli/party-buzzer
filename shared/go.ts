import { isMinigameId, isPenalty, type ClientMsg, type HostAction, type PlayerId, type ScoreKey, type State } from './protocol.ts'
import { eligibleForDuel, readyAsked, refuses, type Refusal } from './legality.ts'
import { finaleStep, finaleTiers, momentOf, scoresStepAt } from './wall.ts'
import { setlistSpent } from './recap.ts'
import { autoPrepares } from './arrival.ts'

export type GoId =
  | 'openLobby' | 'closeLobby' | 'continue' | 'read' | 'arm' | 'timeUp'
  | 'correct' | 'wrong' | 'wrongFree' | 'skip' | 'next' | 'redo' | 'rebound'
  | 'closePicking' | 'closeGuessing' | 'closeOrdering' | 'closePinning' | 'dropRocks' | 'closeNaming' | 'closeLink' | 'seat' | 'cancelDuel' | 'revive'
  | 'openMatch' | 'start' | 'skipIntro' | 'closeMatch' | 'cancelMatch' | 'scores' | 'again'
  | 'newNight' | 'keepPlaying' | 'replayFinale'
  | 'openDuel' | 'drawTwo' | 'seatPick' | 'skipBlock'

export type GoSend = Extract<ClientMsg, { t: 'host' } | { t: 'act' }>

export type Go = { id: GoId; label: string; action: GoSend; refusal?: Refusal; menu?: string }

export type Moves = {
  primary?: Go
  wait?: { title: string; sub: string }
  also: Go[]
  unready: string[]
}

export function willSeat(state: State): [ScoreKey, ScoreKey] | null {
  const duel = state.duel
  const rule = state.duelRules.find((r) => r.id === duel?.rule)
  if (!duel || duel.seated || rule?.resolve !== 'votes') return null

  const eligible = new Set(eligibleForDuel(state).map((p) => p.id))
  const teamOf = (id: string) => state.players.find((p) => p.id === id)?.teamId
  const ranked = duel.pool
    .filter((e) => e.votes.length > 0 && eligible.has(e.playerId))
    .sort((a, b) => b.votes.length - a.votes.length)
    .map((e) => e.playerId)

  const first = ranked[0]
  if (!first) return null
  if (state.grouping !== 'teams') return ranked[1] ? [first, ranked[1]] : null
  const second = ranked.find((id) => id !== first && teamOf(id) !== teamOf(first))
  return second ? [first, second] : null
}

export const STALL_MS = 10_000

export function stalled(state: State, now: number | undefined): boolean {
  const r = state.round
  return r.phase === 'ARMED' && !state.readingActive && r.order.length === 0 && r.closesAt === undefined &&
    now !== undefined && now - r.armedAt >= STALL_MS
}

function host(state: State, id: GoId, label: string, action: HostAction): Go {
  const refusal = refuses(state, action)
  return { id, label, action: { t: 'host', action }, ...(refusal && { refusal }) }
}

const act = (id: GoId, label: string, name: string): Go => ({ id, label, action: { t: 'act', act: name } })

export function goOf(state: State, local: { open?: boolean; now?: number; pick?: PlayerId[] } = {}): Moves {
  const out = stepsOf(state, local)
  const cancel = host(state, 'cancelDuel', 'Cancel duel', { a: 'cancelDuel' })
  const cancels = state.duel?.seated && !cancel.refusal && ![out.primary, ...out.also].some((g) => g?.id === 'cancelDuel')
  return { ...out, also: [...out.also, ...(cancels ? [cancel] : []), ...extrasOf(state, local.pick ?? [])] }
}

function extrasOf(state: State, pick: PlayerId[]): Go[] {
  const s = (id: GoId, label: string, action: HostAction) => host(state, id, label, action)
  const name = (id: PlayerId) => state.players.find((p) => p.id === id)?.name ?? '?'
  const { duel, setlist: list, minigame } = state
  const out: Go[] = []
  const scoreless = !!state.games.find((g) => g.id === state.game.id)?.scoreless
  if (!duel && !minigame && !scoreless && state.round.phase === 'IDLE' && !state.arrival && list?.spentAt === undefined && state.players.length > 0) {
    out.push(...state.duelRules.map((rule) => ({ ...s('openDuel', rule.name, { a: 'openDuel', rule: rule.id }), menu: 'Open a duel…' })))
  }
  if (duel && !duel.seated) {
    if (state.duelRules.find((r) => r.id === duel.rule)?.resolve === 'random') out.push(s('drawTwo', 'Draw two', { a: 'closeDuel' }))
    if (pick.length === 2) out.push(s('seatPick', `Seat ${name(pick[0])} and ${name(pick[1])}`, { a: 'closeDuel', playerIds: [pick[0], pick[1]] }))
  }
  if (list?.blocks[list.at] && !minigame) out.push(s('skipBlock', 'Skip block', { a: 'setlistJump', at: list.at + 1 }))
  return out
}

function stepsOf(state: State, local: { open?: boolean; now?: number }): Moves {
  const r = state.round
  const s = (id: GoId, label: string, action: HostAction) => host(state, id, label, action)
  const moves = (primary: Go | undefined, also: Go[] = [], wait?: Moves['wait']): Moves =>
    ({ ...(primary && { primary }), ...(wait && { wait }), also, unready: [] })
  const waiting = (title: string, sub: string, also: Go[] = []) => moves(undefined, also, { title, sub })

  const mg = state.minigame
  if (mg) {
    if (mg.phase === 'ready') {
      const ready = mg.lobby?.ready ?? []
      return {
        primary: s('start', mg.checkpoint ? `Resume from ${mg.checkpoint.label}` : 'Start match', { a: 'startMinigame' }),
        also: [s('closeMatch', 'Close match', { a: 'closeMinigame' })],
        unready: readyAsked(state) ? state.players.filter((p) => p.connected && !ready.includes(p.id)).map((p) => p.name) : [],
      }
    }
    if (mg.phase === 'results') {
      return moves(s('scores', 'Show scores', { a: 'closeMinigame' }), [s('again', 'Play again', { a: 'cancelMinigame' })])
    }
    if (mg.canSkip) {
      return moves(s('skipIntro', 'Skip tutorial', { a: 'skipMinigameIntro' }), [s('cancelMatch', 'Cancel match', { a: 'cancelMinigame' })])
    }
    return waiting(mg.phase === 'countdown' ? 'Starting' : 'Match live', 'Match in progress', [s('cancelMatch', 'Cancel match', { a: 'cancelMinigame' })])
  }

  const arrival = state.arrival
  if (arrival?.kind === 'lobby') return moves(s('closeLobby', 'Close lobby', { a: 'closeArrival', arrivalId: arrival.id }))

  const m = momentOf(state, { open: local.open ?? true, settled: true, retired: isPenalty(r.award), scoresStep: scoresStepAt(state.scoresBeat, local.now) })
  if (m === 'block:scores') {
    const after = stepsOf({ ...state, scoresBeat: undefined }, local)
    return waiting('Scores', 'Scores are up', [...(after.primary ? [after.primary] : []), ...after.also])
  }
  if (arrival?.kind === 'introduction') {
    const block = state.setlist?.blocks[arrival.blockAt]
    const label = !block || !isMinigameId(block.game) ? 'Question 1' : autoPrepares(state, block) ? 'Open match' : 'Continue'
    return moves(s('continue', label, { a: 'closeArrival', arrivalId: arrival.id }))
  }

  const block = state.setlist?.blocks[state.setlist.at]
  if (block && isMinigameId(block.game) && !state.duel) {
    return moves(s('openMatch', 'Open match', { a: 'prepareMinigame', id: block.game, options: block.options }))
  }

  const nextQ = s('next', 'Next question', { a: 'next' })
  const redo = s('redo', 'Redo this question', { a: 'arm' })
  const timeUp = s('timeUp', 'Time up', { a: 'timeUp' })
  const readable = state.setlist ? !!block?.pack : !!state.reading?.pack
  const begin = () => readable
    ? moves(act('read', 'Read', 'read'), [s('arm', 'Arm', { a: 'arm' })])
    : moves(s('arm', 'Arm', { a: 'arm' }))

  const answering = ['choice:listening', 'choice:picking', 'closest:listening', 'closest:guessing', 'landslide:listening', 'landslide:climbing', 'order:listening', 'order:ordering', 'name:listening', 'name:naming', 'link:listening', 'link:playing', 'pin:listening', 'pin:pinning'].includes(m)
  if (answering && !state.readingActive) return moves(nextQ)

  switch (m) {
    case 'choice:listening':
    case 'closest:listening':
    case 'landslide:listening':
    case 'order:listening':
    case 'name:listening':
    case 'link:listening':
    case 'pin:listening':
      return waiting('Reading', 'Listening')
    case 'choice:picking':
      return waiting('Picking', 'Players are picking', [act('closePicking', 'Close picking', 'closeChoice')])
    case 'closest:guessing':
      return waiting('Guessing', 'Players are guessing', [act('closeGuessing', 'Close guessing', 'closeChoice')])
    case 'order:ordering':
      return waiting('Ordering', 'Players are ordering', [act('closeOrdering', 'Close ordering', 'closeChoice')])
    case 'pin:pinning':
      return waiting('Pinning', 'Players are pinning', [act('closePinning', 'Close pinning', 'closeChoice')])
    case 'landslide:climbing':
      return waiting('Climbing', 'Players are climbing', r.climb?.truth === undefined ? [act('dropRocks', 'Drop the rocks', 'closeChoice')] : [])
    case 'name:naming':
      return waiting('Naming', 'Players are naming', [act('closeNaming', 'Close naming', 'closeChoice')])
    case 'link:playing':
      return waiting('Missing link', 'Players are locking', !r.link?.fast ? [act('closeLink', 'Close early', 'closeChoice')] : [])
    case 'choice:reveal':
    case 'closest:reveal':
    case 'landslide:reveal':
    case 'order:reveal':
    case 'pin:reveal':
      return moves(nextQ, [redo])
    case 'name:reveal':
    case 'link:reveal':
      return moves(nextQ, [s('redo', 'Redo this question', { a: 'rewindQuestion' })])
    case 'answer:judging':
    case 'answer:locked':
      if (!refuses(state, { a: 'correct' })) {
        return moves(s('correct', 'Correct', { a: 'correct' }), [
          s('wrong', 'Wrong', { a: 'wrong', neg: r.value }),
          s('wrongFree', 'Wrong, no penalty', { a: 'wrong', neg: 0 }),
          s('skip', 'Skip', { a: 'next' }),
        ])
      }
      return moves(nextQ, [redo])
    case 'verdict:hold':
      return waiting('Hold', 'Rebound opening next', [s('rebound', 'Open rebound now', { a: 'rebound' }), timeUp])
    case 'duel:nominating': {
      const arm = s('arm', 'Arm', { a: 'arm' })
      const cancel = s('cancelDuel', 'Cancel duel', { a: 'cancelDuel' })
      return willSeat(state) ? moves(s('seat', 'Seat them', { a: 'closeDuel' }), [cancel]) : moves(arm, [cancel])
    }
    case 'duel:dead':
      return moves(nextQ, [s('revive', 'Put both back in', { a: 'arm' }), s('cancelDuel', 'Cancel duel', { a: 'cancelDuel' })])
    case 'buzz:collecting':
      return waiting('Buzzes', 'Settling buzz order')
    case 'buzz:arming':
      return waiting('Standing by', 'Buzzers opening')
    case 'idle:finale': {
      const spentAt = state.setlist?.spentAt
      const running = local.now !== undefined && spentAt !== undefined &&
        finaleStep(finaleTiers(state), local.now - spentAt).until !== Infinity
      if (running) return waiting('Finale', 'Playing finale')
      return moves(undefined, [
        s('keepPlaying', 'Keep playing', { a: 'clearSetlist' }),
        s('replayFinale', 'Replay finale', { a: 'setlistJump', at: state.setlist!.blocks.length }),
        s('newNight', 'New night', { a: 'clearNight' }),
      ])
    }
  }

  if (r.phase === 'ARMED') {
    if (state.readingActive) return waiting('Reading', 'Buzzers are live', [timeUp])
    if (stalled(state, local.now)) return moves(timeUp)
    return waiting(r.lockedOut.length || r.award ? 'Rebound open' : 'Buzzers open', 'Buzzers are live', [timeUp])
  }
  if (r.phase !== 'IDLE') return waiting('Buzzes', 'Settling buzz order')
  if (r.award || (r.questionId && r.armedAt > 0)) return moves(nextQ, [redo])
  if (state.readingActive) return waiting('Reading', 'Next question coming up')
  if (!state.players.length && !r.played && !setlistSpent(state)) {
    return moves(s('openLobby', 'Open lobby', { a: 'openLobby' }))
  }
  return begin()
}
