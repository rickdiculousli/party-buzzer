import test from 'node:test'
import assert from 'node:assert/strict'
import { coverOutline } from './tank-board.ts'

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
