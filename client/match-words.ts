import type { MinigameFrame, PlayerId, State } from '../shared/protocol.ts'
import { countIn } from '../shared/wall.ts'

export const WATCHING = 'Watching this match'
export const NEXT_ONE = 'You play the next one'

export function watching(state: State, playerId: PlayerId | null, frame: MinigameFrame | null): boolean {
  const session = state.minigame
  if (!session) return false
  if (frame?.matchId === session.matchId && frame.role === 'spectator') return true
  return session.phase !== 'ready' && !session.participants.includes(playerId ?? '')
}

export function waitingLine(state: State, playerId: PlayerId | null, now: number): string | null {
  const session = state.minigame
  const count = session?.phase === 'countdown' ? countIn(session.startsAt, now) : 0
  if (session?.phase === 'countdown') return count ? `Starts in ${count}` : 'Starting'
  if (session?.phase !== 'ready') return null
  if (!state.autoplay.on) return 'The host starts the match'
  return session.lobby?.ready.includes(playerId ?? '') ? 'Waiting for the others' : 'Tap Ready when you are set'
}

export const scoreless = (state: State) => !!state.minigame?.results?.length && !state.minigame.results.some((r) => r.points > 0)

export function matchPlace(state: State, playerId: PlayerId | null): { place: number; of: number } | null {
  const session = state.minigame
  const results = session?.results ?? []
  const mine = results.find((r) => r.playerId === playerId)
  if (!mine) return null
  const unit = (id: PlayerId) => session?.crews?.find((c) => c.driver === id || c.gunner === id)?.id ?? id
  const best = new Map<string, number>()
  for (const r of results) best.set(unit(r.playerId), Math.max(best.get(unit(r.playerId)) ?? -Infinity, r.points))
  const points = [...best.values()]
  if (Math.max(...points) <= 0) return null
  return { place: 1 + points.filter((p) => p > mine.points).length, of: points.length }
}

export function tugVerdict(state: State, playerId: PlayerId | null): { text: string; color?: string } | null {
  const session = state.minigame
  const results = session?.results ?? []
  const won = results.filter((r) => r.points > 0)
  if (!results.length) return null
  if (!won.length) return (session?.options.value ?? 0) > 0 ? { text: 'Draw' } : null
  const teamOf = (id: PlayerId) => state.players.find((p) => p.id === id)?.teamId
  const winners = new Set(won.map((r) => teamOf(r.playerId)))
  const [teamId] = winners
  const team = state.grouping === 'teams' && winners.size === 1 && !results.some((r) => r.points <= 0 && teamOf(r.playerId) === teamId)
    ? state.teams.find((t) => t.id === teamId) : undefined
  if (team) return { text: `${team.name} wins`, color: team.color }
  const mine = results.find((r) => r.playerId === playerId)
  return mine ? { text: mine.points > 0 ? 'Your side wins' : 'Your side lost the pull' } : null
}
