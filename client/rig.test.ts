import test from 'node:test'
import assert from 'node:assert/strict'
import { FIXTURE, POOL, SHAFT, aimOf, type Box, type Spot } from './rig.ts'

const W = 1920
const H = 1080
const plate: Box = { x: 780, y: 700, w: 360, h: 60 }
const panel: Box = { x: 32, y: 188, w: 968, h: 725 }

const poolSize = (a: NonNullable<ReturnType<typeof aimOf>>) => ({ w: a.pool.sx * POOL.edge * W, h: a.pool.sy * POOL.edge * H })
const end = (s: Spot, side: 'l' | 'r') => {
  const fx = FIXTURE[side] * W
  const fy = FIXTURE.y * H
  const d = Math.hypot(s.x - fx, s.y - fy)
  const len = s.reach * SHAFT * Math.max(W, H)
  return { x: fx + ((s.x - fx) * len) / d, y: fy + ((s.y - fy) * len) / d }
}
const inside = (p: { x: number; y: number }, b: Box) =>
  p.x >= b.x - 0.5 && p.x <= b.x + b.w + 0.5 && p.y >= b.y - 0.5 && p.y <= b.y + b.h + 0.5

test('nothing marked aims at nothing', () => {
  assert.equal(aimOf(W, H, null, null), null)
  assert.equal(aimOf(0, 0, plate, plate), null)
})

test('the pool centres on the marked object', () => {
  const a = aimOf(W, H, panel, panel)!
  assert.deepEqual([a.pool.x, a.pool.y], [panel.x + panel.w / 2, panel.y + panel.h / 2])
  assert.deepEqual([a.l!.x, a.l!.y], [a.pool.x, a.pool.y])
  assert.deepEqual([a.r!.x, a.r!.y], [a.pool.x, a.pool.y])
})

test('a seat plate still gets a pool that reads as a pool', () => {
  const { w, h } = poolSize(aimOf(W, H, plate, plate)!)
  assert.ok(w >= POOL.min * W - 0.01 && w > plate.w)
  assert.ok(h >= POOL.min * H - 0.01 && h > plate.h)
})

test('a panel half the wall wide gets no pool wider than itself', () => {
  const { w, h } = poolSize(aimOf(W, H, panel, panel)!)
  assert.ok(w <= panel.w + 0.01 && h <= panel.h + 0.01)
  const wall = poolSize(aimOf(W, H, { x: 0, y: 0, w: W, h: H }, null)!)
  assert.ok(wall.w <= POOL.max * W + 0.01 && wall.h <= POOL.max * H + 0.01)
})

test('each shaft ends on its object, at its far edge when the beam reaches it', () => {
  for (const box of [plate, panel, { x: 1500, y: 80, w: 300, h: 200 }]) {
    const a = aimOf(W, H, box, box)!
    for (const side of ['l', 'r'] as const) {
      const p = end(a[side]!, side)
      assert.ok(inside(p, box), `${side} ends at ${p.x},${p.y}`)
      const near = Math.min(Math.abs(p.x - box.x), Math.abs(p.x - box.x - box.w), Math.abs(p.y - box.y), Math.abs(p.y - box.y - box.h))
      if (a[side]!.reach < 1) assert.ok(near < 0.5, `${side} ends inside the face, not at its edge`)
    }
  }
})

test('a reach never outruns the beam', () => {
  const a = aimOf(W, H, { x: 0, y: H - 10, w: 10, h: 10 }, { x: W - 10, y: H - 10, w: 10, h: 10 })!
  assert.ok(a.l!.reach <= 1 && a.r!.reach <= 1)
})

test('an object off the wall is aimed at the nearest point on it', () => {
  const a = aimOf(W, H, { x: W + 100, y: -300, w: 200, h: 100 }, null)!
  assert.deepEqual([a.l!.x, a.l!.y, a.pool.x, a.pool.y], [W, 0, W, 0])
})

test('split beams aim each at its own side and pool on both', () => {
  const left: Box = { x: 400, y: 230, w: 540, h: 840 }
  const right: Box = { x: 980, y: 230, w: 520, h: 840 }
  const a = aimOf(W, H, left, right)!
  assert.equal(a.l!.x, 670)
  assert.equal(a.r!.x, 1240)
  assert.equal(a.pool.x, 950)
  const one = aimOf(W, H, null, right)!
  assert.equal(one.l, undefined)
  assert.equal(one.pool.x, 1240)
})
