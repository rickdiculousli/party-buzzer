import type { MinigameFrame } from '../shared/protocol.ts'

const STALE_TICKS = 30
const CLANK_PAIR = 100

type BoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'bow' }>
type Point = { x: number; y: number }

export type BowEvent =
  | { kind: 'hit'; arrowId: string; playerId: string; at: Point; target: string; points: number }
  | { kind: 'lead'; playerId: string; at: Point }
  | { kind: 'clank'; at: Point; playerId: string }

export function bowEvents(prev: BoardFrame | null, next: BoardFrame): BowEvent[] {
  if (!prev || prev.matchId !== next.matchId || next.tick < prev.tick || next.tick - prev.tick > STALE_TICKS) return []
  const was = new Map(prev.arrows.map((arrow) => [arrow.id, arrow]))
  const events: BowEvent[] = []
  const clanks: { at: Point; playerId: string }[] = []
  const knocked = next.arrows.filter((arrow) => arrow.knocks > (was.get(arrow.id)?.knocks ?? 0))
  for (const { position: at, playerId } of [...knocked.filter((a) => a.state === 'flying'), ...knocked.filter((a) => a.state !== 'flying')]) {
    if (!clanks.some((c) => Math.hypot(c.at.x - at.x, c.at.y - at.y) <= CLANK_PAIR)) clanks.push({ at: { ...at }, playerId })
  }
  for (const arrow of next.arrows) {
    if (!arrow.hit || was.get(arrow.id)?.hit) continue
    events.push({ kind: 'hit', arrowId: arrow.id, playerId: arrow.playerId, at: { ...arrow.position }, target: arrow.hit.target, points: arrow.hit.points })
  }
  for (const clank of clanks) events.push({ kind: 'clank', ...clank })
  const led = new Set(bowLeaders(prev.players))
  for (const leader of bowLeaders(next.players)) {
    if (led.has(leader)) continue
    const hit = events.findLast((e) => e.kind === 'hit' && e.playerId === leader)
    const at = hit?.kind === 'hit' ? hit.at : next.players.find((p) => p.id === leader)!.origin
    events.push({ kind: 'lead', playerId: leader, at: { ...at } })
  }
  return events
}

export function bowLeaders(players: { id: string; score: number }[]): string[] {
  const top = Math.max(0, ...players.map((p) => p.score))
  return top > 0 ? players.filter((p) => p.score === top).map((p) => p.id) : []
}

export function bowLit(players: { id: string; score: number }[], held: { playerId: string; held: number }[]): string[] {
  return bowLeaders(players.map((p) => ({ id: p.id, score: held.find((h) => h.playerId === p.id)?.held ?? p.score })))
}

type Disc = { center: Point; radius: number }
export type StampSpot = { x: number; y: number; side: -1 | 0 | 1 }

const FIELD_W = 1600
const STAMP_ROW = 99
const STAMP_H = 67
const STAMP_HALF_W = 50
const SIDE_GAP = 30

export function stampSpots(target: Disc, targets: Disc[]): StampSpot[] {
  const { center: c, radius: r } = target
  const top = c.y - r - 5
  const above = top < 140 ? 0 : 1 + Math.min(2, Math.max(0, Math.floor((top - 130) / 100)))
  const sides: (-1 | 1)[] = c.x < FIELD_W / 2 ? [1, -1] : [-1, 1]
  const spots: StampSpot[] = [
    ...Array.from({ length: above }, (_, k) => ({ x: c.x, y: top - STAMP_ROW * k, side: 0 as const })),
    ...sides.flatMap((side) => [0, 1, 2].map((k) => ({ x: c.x + side * (r + SIDE_GAP), y: c.y + STAMP_ROW * k, side }))),
    ...(!above && top >= 100 ? [{ x: c.x, y: top, side: 0 as const }] : []),
  ]
  const fits = spots.filter((spot) => {
    const mid = spot.side ? { x: spot.x + spot.side * STAMP_HALF_W, y: spot.y } : { x: spot.x, y: spot.y - STAMP_H / 2 }
    const away = (t: Disc) => Math.hypot(mid.x - t.center.x, mid.y - t.center.y)
    return mid.x > STAMP_HALF_W && mid.x < FIELD_W - STAMP_HALF_W && targets.every((t) => t === target || away(t) > away(target))
  })
  return fits.length ? fits.slice(0, 3) : spots.slice(0, 1)
}

export function settleSlots<T extends { slot: number }>(stamps: T[], group: (stamp: T) => string | null): T[] {
  return stamps.map((stamp) => {
    const own = group(stamp)
    if (own === null) return stamp
    const slot = stamps.filter((other) => group(other) === own && other.slot < stamp.slot).length
    return slot === stamp.slot ? stamp : { ...stamp, slot }
  })
}

export type BowCall = { stamp: string; name: string; winners: string[] }

export function bowCall(results: { playerId: string; points: number }[], nameOf: (id: string) => string): BowCall | null {
  const top = Math.max(0, ...results.map((r) => r.points))
  if (top <= 0) return null
  const winners = results.filter((r) => r.points === top).map((r) => r.playerId)
  if (winners.length === 1) {
    const rest = results.filter((r) => r.playerId !== winners[0])
    const stamp = rest.length ? `Wins Bow by ${top - Math.max(0, ...rest.map((r) => r.points))}` : 'Wins Bow'
    return { stamp, name: nameOf(winners[0]), winners }
  }
  const names = winners.map(nameOf)
  const name = names.length > 3 ? `${names.length} archers` : `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`
  return { stamp: 'Share the win', name, winners }
}

export const callSize = (text: string, room = 1100, size = 110) => Math.min(size, Math.floor(room / (0.55 * text.length)))
