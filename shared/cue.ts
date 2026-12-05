import { isMinigameId, isPenalty, type ClientMsg, type HostAction, type ScoreKey, type State } from './protocol.ts'
import { refuses, type Refusal } from './legality.ts'
import { finaleStep, finaleTiers, momentOf } from './wall.ts'
import { setlistSpent } from './recap.ts'

export type StepId =
  | 'openLobby' | 'closeLobby' | 'continue' | 'read' | 'arm' | 'timeUp'
  | 'correct' | 'wrong' | 'wrongFree' | 'skip' | 'next' | 'redo' | 'rebound'
  | 'closePicking' | 'closeGuessing' | 'seat' | 'cancelDuel' | 'revive'
  | 'openMatch' | 'start' | 'closeMatch' | 'cancelMatch' | 'scores' | 'again'
  | 'newNight' | 'keepPlaying'

export type CueSend = Extract<ClientMsg, { t: 'host' } | { t: 'act' }>

export type Step = { id: StepId; label: string; action: CueSend; refusal?: Refusal }

export type Cue = {
  primary?: Step
  wait?: { title: string; sub: string }
  also: Step[]
  unready: string[]
}

export function readyAsked(state: State): boolean {
  const session = state.minigame
  return state.autoplay.on && session?.phase === 'ready' && session.id !== 'poker'
}

export function eligibleForDuel(state: State) {
  return state.players.filter((p) => p.connected && (state.grouping !== 'teams' || !!p.teamId))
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

function host(state: State, id: StepId, label: string, action: HostAction): Step {
  const refusal = refuses(state, action)
  return { id, label, action: { t: 'host', action }, ...(refusal && { refusal }) }
}

const act = (id: StepId, label: string, name: string): Step => ({ id, label, action: { t: 'act', act: name } })

export function cueOf(state: State, local: { open?: boolean; now?: number } = {}): Cue {
  const r = state.round
  const s = (id: StepId, label: string, action: HostAction) => host(state, id, label, action)
  const cue = (primary: Step | undefined, also: Step[] = [], wait?: Cue['wait']): Cue =>
    ({ ...(primary && { primary }), ...(wait && { wait }), also, unready: [] })
  const waiting = (title: string, sub: string, also: Step[] = []) => cue(undefined, also, { title, sub })

  const mg = state.minigame
  if (mg) {
    if (mg.phase === 'ready') {
      const ready = mg.lobby?.ready ?? []
      return {
        primary: s('start', 'Start match', { a: 'startMinigame' }),
        also: [s('closeMatch', 'Close match', { a: 'closeMinigame' })],
        unready: readyAsked(state) ? state.players.filter((p) => p.connected && !ready.includes(p.id)).map((p) => p.name) : [],
      }
    }
    if (mg.phase === 'results') {
      return cue(s('scores', 'Show scores', { a: 'closeMinigame' }), [s('again', 'Play again', { a: 'cancelMinigame' })])
    }
    return waiting(mg.phase === 'countdown' ? 'Starting' : 'Match on', 'The room is playing', [s('cancelMatch', 'Cancel match', { a: 'cancelMinigame' })])
  }

  const arrival = state.arrival
  if (arrival?.kind === 'lobby') return cue(s('closeLobby', 'Close lobby', { a: 'closeArrival', arrivalId: arrival.id }))
  if (arrival?.kind === 'introduction') {
    const game = state.setlist?.blocks[arrival.blockAt]?.game ?? ''
    return cue(s('continue', isMinigameId(game) ? 'Start match' : 'Question 1', { a: 'closeArrival', arrivalId: arrival.id }))
  }

  const block = state.setlist?.blocks[state.setlist.at]
  if (block && isMinigameId(block.game)) {
    return cue(s('openMatch', 'Next block', { a: 'prepareMinigame', id: block.game, options: block.options }))
  }

  const nextQ = s('next', 'Next question', { a: 'next' })
  const redo = s('redo', 'Redo this question', { a: 'arm' })
  const timeUp = s('timeUp', 'Time up', { a: 'timeUp' })
  const readable = state.setlist ? !!block?.pack : !!state.reading?.pack
  const begin = () => readable
    ? cue(act('read', 'Read', 'read'), [s('arm', 'Arm', { a: 'arm' })])
    : cue(s('arm', 'Arm', { a: 'arm' }))

  const m = momentOf(state, { open: local.open ?? true, settled: true, retired: isPenalty(r.award) })
  switch (m) {
    case 'choice:listening':
    case 'closest:listening':
      return waiting('Reading', 'The room is listening')
    case 'choice:picking':
      return waiting('Picking', 'The room picks on their phones', [act('closePicking', 'Close picking', 'closeChoice')])
    case 'closest:guessing':
      return waiting('Guessing', 'The room guesses on their phones', [act('closeGuessing', 'Close guessing', 'closeChoice')])
    case 'choice:reveal':
    case 'closest:reveal':
      return cue(nextQ, [redo])
    case 'answer:judging':
    case 'answer:locked':
      if (!refuses(state, { a: 'correct' })) {
        return cue(s('correct', 'Correct', { a: 'correct' }), [
          s('wrong', 'Wrong', { a: 'wrong', neg: r.value }),
          s('wrongFree', 'Wrong, no penalty', { a: 'wrong', neg: 0 }),
          s('skip', 'No verdict, next', { a: 'next' }),
        ])
      }
      return cue(nextQ, [redo])
    case 'verdict:hold':
      return waiting('Hold', 'The rebound opens next', [s('rebound', 'Open the rebound now', { a: 'rebound' }), timeUp])
    case 'duel:nominating': {
      const arm = s('arm', 'Arm', { a: 'arm' })
      const cancel = s('cancelDuel', 'Cancel duel', { a: 'cancelDuel' })
      return willSeat(state) ? cue(s('seat', 'Seat them', { a: 'closeDuel' }), [cancel]) : cue(arm, [cancel])
    }
    case 'duel:dead':
      return cue(nextQ, [s('revive', 'Put both back in', { a: 'arm' }), s('cancelDuel', 'Cancel duel', { a: 'cancelDuel' })])
    case 'buzz:collecting':
      return waiting('Buzzes', 'The floor is being decided')
    case 'buzz:arming':
      return waiting('Standing by', 'The buzzers are about to open')
    case 'idle:finale': {
      const spentAt = state.setlist?.spentAt
      const running = local.now !== undefined && spentAt !== undefined &&
        finaleStep(finaleTiers(state), local.now - spentAt).until !== Infinity
      if (running) return waiting('Finale', 'The podium runs itself')
      return cue(undefined, [s('newNight', 'New night', { a: 'clearNight' }), s('keepPlaying', 'Keep playing', { a: 'clearSetlist' })])
    }
  }

  if (r.phase === 'ARMED') {
    if (state.readingActive) return waiting('Reading', 'The room can buzz', [timeUp])
    return waiting(r.lockedOut.length || r.award ? 'Rebound open' : 'Buzzers open', 'The room can buzz', [timeUp])
  }
  if (r.phase !== 'IDLE') return waiting('Buzzes', 'The floor is being decided')
  if (r.award || (r.questionId && r.armedAt > 0)) return cue(nextQ, [redo])
  if (state.readingActive) return waiting('Reading', 'The next question is coming')
  if (!state.players.length && !r.played && !setlistSpent(state)) {
    return cue(s('openLobby', 'Open lobby', { a: 'openLobby' }), [s('arm', 'Arm', { a: 'arm' })])
  }
  return begin()
}
