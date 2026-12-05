import type { MinigameResult, TankCrew } from '../shared/protocol.ts'
import { placed } from '../shared/scoring.ts'

type Point = { x: number; y: number }

const COLS = 160
const CELL = 10
const RING = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]] as const

export function coverOutline(cells: Uint8Array): string {
  const rows = Math.ceil(cells.length / COLS)
  const at = (col: number, row: number) => col >= 0 && col < COLS && row >= 0 && row < rows ? cells[row * COLS + col] : 0
  let d = ''
  for (let row = -1; row < rows; row++) {
    for (let col = -1; col < COLS; col++) {
      const corners = [at(col, row), at(col + 1, row), at(col + 1, row + 1), at(col, row + 1)]
      const x = col * CELL + CELL / 2
      const y = row * CELL + CELL / 2
      if (corners.every(Boolean)) {
        const start = x
        while (col + 1 < COLS - 1 && at(col + 1, row) && at(col + 2, row) && at(col + 2, row + 1) && at(col + 1, row + 1)) col++
        const width = col * CELL + CELL / 2 + CELL - start
        d += `M${start} ${y}h${width}v${CELL}h-${width}z`
        continue
      }
      if (!corners.some(Boolean)) continue
      const points = RING.filter((_, i) => i % 2 === 0 ? corners[i / 2] : corners[(i - 1) / 2] !== corners[((i + 1) / 2) % 4])
      d += `M${points.map(([px, py]) => `${x + px * CELL / 2} ${y + py * CELL / 2}`).join('L')}z`
    }
  }
  return d
}

export function shownScore(score: number, crew: string, lines: { crew: string; points: number; landed: boolean }[]): number {
  return lines.reduce((left, line) => line.crew === crew && !line.landed ? left - line.points : left, score)
}

export function tankLeaders(tanks: { id: string; score: number }[]): Set<string> {
  const top = Math.max(0, ...tanks.map((tank) => tank.score))
  return new Set(top > 0 ? tanks.filter((tank) => tank.score === top).map((tank) => tank.id) : [])
}

export const SAND_GRAIN = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='d'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.95' numOctaves='2' seed='4' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.2 0 0 0 -.62'/%3E%3C/filter%3E%3Cfilter id='l'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.95' numOctaves='2' seed='11' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 .93 0 0 0 0 .78 1 0 0 0 -.56'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23d)'/%3E%3Crect width='100%25' height='100%25' filter='url(%23l)'/%3E%3C/svg%3E"

export const STAMP_CLEAR = 52
export const STAMP_FLIP_Y = 140
const STAMP_TALL = 72
const LINE_CLEAR = 20
const WRECK_RING = 36

export function lineSkip(from: Point, to: Point, label: string): number {
  const reach = Math.hypot(to.x - from.x, to.y - from.y) || 1
  const u = [(to.x - from.x) / reach, (to.y - from.y) / reach]
  const half = 14 * label.length + 4
  const below = from.y < STAMP_FLIP_Y
  const box = [[-half, half], below ? [STAMP_CLEAR, STAMP_CLEAR + STAMP_TALL] : [-STAMP_CLEAR - STAMP_TALL, -STAMP_CLEAR]]
  let enter = 0
  let exit = Infinity
  for (let axis = 0; axis < 2; axis++) {
    const [lo, hi] = box[axis]
    if (u[axis] === 0) {
      if (lo > 0 || hi < 0) exit = -Infinity
      continue
    }
    const a = lo / u[axis]
    const b = hi / u[axis]
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
  }
  const skip = enter <= exit ? Math.max(WRECK_RING, exit) : WRECK_RING
  return Math.min(skip + LINE_CLEAR, reach / 2)
}

export function crewStandings(crews: TankCrew[] | undefined, results: MinigameResult[]): { crew: TankCrew; points: number; place: number | null }[] {
  const units = crews ?? results.map((r) => ({ id: r.playerId, driver: r.playerId, gunner: r.playerId }))
  const rows = units
    .map((crew) => ({ crew, points: results.find((r) => r.playerId === crew.driver || r.playerId === crew.gunner)?.points }))
    .filter((row): row is { crew: TankCrew; points: number } => row.points !== undefined)
    .sort((a, b) => b.points - a.points)
  return placed(rows.map((row) => ({ ...row, score: row.points }))).map(({ crew, points, place }) => ({ crew, points, place: place ?? null }))
}

export function aimReach(cells: Uint8Array, from: Point, angle: number, start: number, end: number): number {
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  for (let d = start; d < end; d += CELL / 4) {
    const col = Math.floor((from.x + dx * d) / CELL)
    const row = Math.floor((from.y + dy * d) / CELL)
    if (col >= 0 && col < COLS && row >= 0 && cells[row * COLS + col]) return d
  }
  return end
}
