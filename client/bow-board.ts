import type { MinigameFrame, State } from '../shared/protocol.ts'
import type { MatchLight } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { colorForPlayer } from './ui.ts'

const LAST_MS = 5000

export function bowLeader(players: { id: string; score: number }[]): string | null {
  let leader: string | null = null
  let top = 0
  for (const player of players) {
    if (player.score > top) { leader = player.id; top = player.score }
    else if (player.score === top && top > 0) leader = null
  }
  return leader
}

export function bowLight(state: State, frame: MinigameFrame | null, now: number): MatchLight {
  const session = state.minigame
  if (session?.phase === 'ready') return { light: 'house' }
  if (session?.phase === 'results') return { light: 'show' }
  if (session?.phase !== 'playing') return { light: 'standby' }
  const endsAt = session.endsAt ?? 0
  if (now >= endsAt) return { light: 'standby' }
  if (now >= endsAt - LAST_MS) return { light: 'clock', until: endsAt }
  const board = matchFrame(frame, 'bow', 'board', session.matchId)
  const leader = board ? bowLeader(board.players) : null
  const until = endsAt - LAST_MS
  return leader ? { light: 'spot', color: colorForPlayer(state, leader), until } : { light: 'standby', until }
}
