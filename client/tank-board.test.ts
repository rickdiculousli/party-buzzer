import test from 'node:test'
import assert from 'node:assert/strict'
import { coverOutline, crewStandings, tankLeader } from './tank-board.ts'

function polygons(d: string): [number, number][][] {
  const out: [number, number][][] = []
  let x = 0
  let y = 0
  for (const [, op, args] of d.matchAll(/([MLhvz])([^MLhvz]*)/g)) {
    const n = args.trim().split(/\s+/).filter(Boolean).map(Number)
    if (op === 'M') out.push([])
    if (op === 'M' || op === 'L') [x, y] = n
    if (op === 'h') x += n[0]
    if (op === 'v') y += n[0]
    if (op !== 'z') out.at(-1)!.push([x, y])
  }
  return out
}

function inside(shapes: [number, number][][], px: number, py: number): boolean {
  let winding = 0
  for (const shape of shapes) {
    for (let i = 0; i < shape.length; i++) {
      const [ax, ay] = shape[i]
      const [bx, by] = shape[(i + 1) % shape.length]
      const side = (bx - ax) * (py - ay) - (px - ax) * (by - ay)
      if (ay <= py && by > py && side > 0) winding++
      else if (ay > py && by <= py && side < 0) winding--
    }
  }
  return winding !== 0
}

test('the cover outline holds every solid cell and leaves every empty one, cutting steps on the diagonal', () => {
  let seed = 3
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const cells = Uint8Array.from({ length: 160 * 12 }, () => random() < 0.45 ? 1 : 0)
  const shapes = polygons(coverOutline(cells))
  for (let i = 0; i < cells.length; i++) {
    const cx = (i % 160) * 10 + 5
    const cy = Math.floor(i / 160) * 10 + 5
    for (const [dx, dy] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) {
      assert.equal(inside(shapes, cx + dx, cy + dy), cells[i] === 1, `cell ${i} at ${dx},${dy}`)
    }
  }
  const step = new Uint8Array(160 * 3)
  step[0] = step[160] = step[161] = 1
  assert.ok(polygons(coverOutline(step)).some((shape) => shape.some(([x, y], i) => {
    const [nx, ny] = shape[(i + 1) % shape.length]
    return nx !== x && ny !== y
  })))
})

test('the leader is the one crew strictly ahead with points; a tie or a scoreless field has none', () => {
  const tanks = (...scores: number[]) => scores.map((score, i) => ({ id: `t${i}`, score }))
  assert.equal(tankLeader(tanks(150, 300, 100)), 't1')
  assert.equal(tankLeader(tanks(300, 300, 100)), null)
  assert.equal(tankLeader(tanks(0, 0)), null)
  assert.equal(tankLeader(tanks(40)), 't0')
  assert.equal(tankLeader([]), null)
})

test('standings are one row per crew, in points order, equal points sharing a place', () => {
  const crews = [
    { id: 'c0', driver: 'a', gunner: 'b' },
    { id: 'c1', driver: 'c', gunner: 'd' },
    { id: 'c2', driver: 'e', gunner: 'e' },
    { id: 'c3', driver: 'f', gunner: 'g' },
  ]
  const results = [['a', 300], ['b', 300], ['c', 450], ['d', 450], ['e', 300], ['f', 0], ['g', 0]]
    .map(([playerId, points]) => ({ playerId: playerId as string, points: points as number, shots: 0 }))
  assert.deepEqual(crewStandings(crews, results).map((row) => [row.crew.id, row.points, row.place]), [
    ['c1', 450, 1], ['c0', 300, 2], ['c2', 300, 2], ['c3', 0, 4],
  ])
  assert.deepEqual(crewStandings(undefined, results.slice(0, 2)).map((row) => [row.crew.driver, row.place]), [['a', 1], ['b', 1]])
})
