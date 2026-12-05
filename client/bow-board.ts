import type { MinigameFrame, State } from '../shared/protocol.ts'
import type { MatchLight } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { colorForPlayer } from './ui.ts'

const LAST_MS = 5000
const STALE_TICKS = 30
const CLANK_PAIR = 100
const HIT_LIGHT_MS = 1400
const LEAD_LIGHT_MS = 2600

type BoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'bow' }>
type Point = { x: number; y: number }

export type BowEvent =
  | { kind: 'hit'; arrowId: string; playerId: string; at: Point; target: string; points: number }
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
    if (!arrow.hit || was.get(arrow.id)?.hit) continue
    events.push({ kind: 'hit', arrowId: arrow.id, playerId: arrow.playerId, at: { ...arrow.position }, target: arrow.hit.target, points: arrow.hit.points })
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

export type BowSpot = { playerId: string; target?: string; until: number }

export function bowSpot(board: BoardFrame, now: number): BowSpot | null {
  const hits = board.arrows.flatMap((arrow) => arrow.hit && arrow.hit.at <= now ? [{ playerId: arrow.playerId, ...arrow.hit }] : []).sort((a, b) => a.at - b.at)
  const leader = bowLeader(board.players)
  if (leader) {
    const scores = board.players.map(({ id, score }) => ({ id, score }))
    for (const hit of hits.toReversed()) {
      if (now - hit.at >= LEAD_LIGHT_MS) break
      scores.find((p) => p.id === hit.playerId)!.score -= hit.points
      if (bowLeader(scores) !== leader) return { playerId: leader, until: hit.at + LEAD_LIGHT_MS }
    }
  }
  let held: (typeof hits)[number] | null = null
  let last = -Infinity
  for (const hit of hits) {
    if (held && hit.at < held.at + HIT_LIGHT_MS) { if (hit.points === 30 && held.points < 30) held = hit }
    else held = hit.at - last >= HIT_LIGHT_MS ? hit : null
    last = hit.at
  }
  return held && now < held.at + HIT_LIGHT_MS ? { playerId: held.playerId, target: held.target, until: held.at + HIT_LIGHT_MS } : null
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
  const spot = board && bowSpot(board, now)
  const last = endsAt - LAST_MS
  return spot ? { light: 'spot', color: colorForPlayer(state, spot.playerId), until: Math.min(spot.until, last) } : { light: 'standby', until: last }
}
