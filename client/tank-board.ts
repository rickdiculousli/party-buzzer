import type { MinigameResult, TankCrew } from '../shared/protocol.ts'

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

export function tankLeader(tanks: { id: string; score: number }[]): string | null {
  const [first, second] = [...tanks].sort((a, b) => b.score - a.score)
  return first && first.score > 0 && first.score !== second?.score ? first.id : null
}

export function crewStandings(crews: TankCrew[] | undefined, results: MinigameResult[]): { crew: TankCrew; points: number; place: number }[] {
  const units = crews ?? results.map((r) => ({ id: r.playerId, driver: r.playerId, gunner: r.playerId }))
  const rows = units
    .map((crew) => ({ crew, points: results.find((r) => r.playerId === crew.driver || r.playerId === crew.gunner)?.points }))
    .filter((row): row is { crew: TankCrew; points: number } => row.points !== undefined)
    .sort((a, b) => b.points - a.points)
  return rows.map((row) => ({ ...row, place: 1 + rows.filter((other) => other.points > row.points).length }))
}
