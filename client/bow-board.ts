import type { MinigameFrame, State } from '../shared/protocol.ts'
import type { MatchLight } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { colorForPlayer } from './ui.ts'

const LAST_MS = 5000
const STALE_TICKS = 30
const CLANK_PAIR = 100

type BoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'bow' }>
type Point = { x: number; y: number }

export type BowEvent =
  | { kind: 'hit'; arrowId: string; playerId: string; at: Point; target: string; points: 10 | 20 | 30 }
  | { kind: 'lead'; playerId: string; at: Point }
  | { kind: 'clank'; at: Point }

export function bowEvents(prev: BoardFrame | null, next: BoardFrame): BowEvent[] {
  if (!prev || prev.matchId !== next.matchId || next.tick < prev.tick || next.tick - prev.tick > STALE_TICKS) return []
  const was = new Map(prev.arrows.map((arrow) => [arrow.id, arrow]))
  const events: BowEvent[] = []
  const clanks: Point[] = []
  const knocked = next.arrows.filter((arrow) => arrow.knocks > (was.get(arrow.id)?.knocks ?? 0))
  for (const { position: at } of [...knocked.filter((a) => a.state === 'flying'), ...knocked.filter((a) => a.state !== 'flying')]) {
    if (!clanks.some((c) => Math.hypot(c.x - at.x, c.y - at.y) <= CLANK_PAIR)) clanks.push({ ...at })
  }
  for (const arrow of next.arrows) {
    const at = arrow.position
    if (arrow.state !== 'lodged-target' || was.get(arrow.id)?.state === 'lodged-target') continue
    const gap = (t: BoardFrame['targets'][number]) => Math.hypot(at.x - t.center.x, at.y - t.center.y)
    const target = next.targets.reduce<BoardFrame['targets'][number] | null>((best, t) => !best || gap(t) < gap(best) ? t : best, null)
    if (!target) continue
    const off = gap(target) - 0.5
    const points = off <= 0.28 * target.radius ? 30 : off <= 0.62 * target.radius ? 20 : 10
    events.push({ kind: 'hit', arrowId: arrow.id, playerId: arrow.playerId, at: { ...at }, target: target.id, points })
  }
  for (const at of clanks) events.push({ kind: 'clank', at })
  const leader = bowLeader(next.players)
  if (leader && leader !== bowLeader(prev.players)) {
    const hit = events.findLast((e) => e.kind === 'hit' && e.playerId === leader)
    const at = hit?.kind === 'hit' ? hit.at : next.players.find((p) => p.id === leader)!.origin
    events.push({ kind: 'lead', playerId: leader, at: { ...at } })
  }
  return events
}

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
