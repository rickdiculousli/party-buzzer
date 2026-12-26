import type { PlayerId } from './protocol.ts'

export const LANDSLIDE = { summit: 6, statements: 10, ledge: 10, knock: 5, first: 75, second: 50, after: 2 }

export const LANDSLIDE_MS = { look: 8000, warn: 3000, rocks: 1300, rise: 2300, sweep: 3200, payAfter: 600 }

export const LANDSLIDE_INTRO = 'Left is true, right is false.'

export const LANDSLIDE_TOP = LANDSLIDE.summit * LANDSLIDE.ledge + LANDSLIDE.first

export const TRUE_SIDE = 0
export const FALSE_SIDE = 1

export type Statement = { text: string; no: number; total: number }

export type Climb = Statement & {
  at: number
  ledges: Record<PlayerId, number>
  from: Record<PlayerId, number>
  knocks: Record<PlayerId, number>
  waves: Record<PlayerId, number>
  truth?: number
  left?: number
  leftBefore?: number
}

export const atSummit = (climb: Climb | undefined, id: PlayerId): boolean => (climb?.ledges[id] ?? 0) >= LANDSLIDE.summit

export function nextStatement(climb: Climb | undefined, statement: Statement, who: PlayerId[], at: number): Climb {
  const ledges = { ...Object.fromEntries(who.map((id) => [id, 0])), ...climb?.ledges }
  return {
    ...statement, at, ledges, from: ledges,
    knocks: climb?.knocks ?? {}, waves: climb?.waves ?? {},
    ...(climb?.left !== undefined && { left: climb.left }),
  }
}

export function seated(sides: Record<PlayerId, number> | undefined, who: PlayerId[]): Record<PlayerId, number> {
  const all = { ...sides }
  for (const id of who) all[id] ??= Object.keys(all).length % 2
  return all
}

export function dropRocks(climb: Climb, sides: Record<PlayerId, number>, who: PlayerId[], truth: number, at: number): Climb {
  const ledges = { ...climb.ledges }
  const knocks = { ...climb.knocks }
  const waves = { ...climb.waves }
  for (const id of who) {
    const from = ledges[id] ?? 0
    if (from >= LANDSLIDE.summit || sides[id] === undefined) continue
    if (sides[id] === truth) {
      ledges[id] = from + 1
      if (from + 1 === LANDSLIDE.summit) waves[id] = climb.left === undefined ? LANDSLIDE.first : LANDSLIDE.second
    } else {
      ledges[id] = Math.max(0, from - 1)
      if (from > 0) knocks[id] = (knocks[id] ?? 0) + 1
    }
  }
  const first = climb.left === undefined && Object.keys(waves).length > 0
  const left = first ? Math.min(LANDSLIDE.after, climb.total - climb.no) : climb.left === undefined ? undefined : climb.left - 1
  const over = (left ?? climb.total - climb.no) <= 0 || (who.length > 0 && who.every((id) => ledges[id] >= LANDSLIDE.summit))
  return {
    ...climb, at, truth, ledges, from: Object.fromEntries(Object.keys(ledges).map((id) => [id, climb.ledges[id] ?? 0])), knocks, waves,
    ...(climb.left !== undefined && { leftBefore: climb.left }),
    ...((over || left !== undefined) && { left: over ? 0 : left }),
  }
}

export function climbPays(climb: Climb): Record<PlayerId, number> {
  return Object.fromEntries(Object.entries(climb.ledges).map(([id, ledge]) =>
    [id, ledge * LANDSLIDE.ledge - (climb.knocks[id] ?? 0) * LANDSLIDE.knock + (climb.waves[id] ?? 0)]))
}

export function standing(climb: Climb, id: PlayerId, landed: boolean): { ledge: number; points: number } {
  const from = climb.from[id] ?? 0
  const ledge = climb.ledges[id] ?? 0
  const points = climbPays(climb)[id] ?? 0
  if (landed || climb.truth === undefined || from === ledge) return { ledge: landed ? ledge : from, points }
  const undone = ledge < from ? LANDSLIDE.knock + LANDSLIDE.ledge : -LANDSLIDE.ledge - (ledge >= LANDSLIDE.summit ? climb.waves[id] ?? 0 : 0)
  return { ledge: from, points: points + undone }
}

export const swept = (climb: Climb): boolean => Object.values(climb.ledges).some((ledge) => ledge < LANDSLIDE.summit)
