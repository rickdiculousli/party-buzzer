import test from 'node:test'
import assert from 'node:assert/strict'
import { ACROSS, CONE, FIXTURE, POOL, QUIET_TREE, SHAFT, aimOf, inLight, isRelevantMutation, needsHeadlines, restOf, type Box, type RigNode, type Spot } from './rig.ts'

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
  assert.equal(a.pool.bottom, panel.y + panel.h)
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

test('each shaft enters its object at the near edge and ends at the far edge', () => {
  for (const box of [plate, panel, { x: 1500, y: 80, w: 300, h: 200 }]) {
    const a = aimOf(W, H, box, box)!
    for (const side of ['l', 'r'] as const) {
      const p = end(a[side]!, side)
      assert.ok(inside(p, box), `${side} ends at ${p.x},${p.y}`)
      const near = Math.min(Math.abs(p.x - box.x), Math.abs(p.x - box.x - box.w), Math.abs(p.y - box.y), Math.abs(p.y - box.y - box.h))
      assert.ok(near < 0.5, `${side} ends inside the face, not at its edge`)
      const len = a[side]!.reach * SHAFT * Math.max(W, H)
      const fx = FIXTURE[side] * W
      const fy = FIXTURE.y * H
      const k = a[side]!.enter * len / Math.hypot(a[side]!.x - fx, a[side]!.y - fy)
      const into = { x: fx + (a[side]!.x - fx) * k, y: fy + (a[side]!.y - fy) * k }
      assert.ok(inside(into, box), `${side} enters at ${into.x},${into.y}`)
      const edge = Math.min(Math.abs(into.x - box.x), Math.abs(into.x - box.x - box.w), Math.abs(into.y - box.y), Math.abs(into.y - box.y - box.h))
      assert.ok(edge < 0.5, `${side} enters at the near edge`)
    }
  }
})

test('a far beam goes out only when its lit stretch would run behind a headline', () => {
  const seat: Box = { x: 1573, y: 906, w: 270, h: 66 }
  assert.deepEqual([aimOf(W, H, seat, seat)!.l!.out, aimOf(W, H, seat, seat)!.r!.out], [false, false])
  const across: Box = { x: 1380, y: 720, w: 180, h: 50 }
  const blocked = aimOf(W, H, seat, seat, [across])!
  assert.deepEqual([blocked.l!.out, blocked.r!.out], [true, false])
  const nearFixture: Box = { x: 300, y: 20, w: 200, h: 60 }
  assert.equal(aimOf(W, H, seat, seat, [nearFixture])!.l!.out, false)
  const near: Box = { x: FIXTURE.l * W + (ACROSS - 0.01) * W - 50, y: 900, w: 100, h: 60 }
  const ahead: Box = { x: 700, y: 500, w: 200, h: 60 }
  assert.equal(aimOf(W, H, near, null, [ahead])!.l!.out, false)
})

test('a shaft ends no wider than twice its object\'s short side', () => {
  for (const box of [plate, panel]) {
    const a = aimOf(W, H, box, box)!
    for (const side of ['l', 'r'] as const) {
      const s = a[side]!
      const len = s.reach * SHAFT * Math.max(W, H)
      assert.ok(Math.abs(s.narrow * CONE * len - 2 * Math.min(box.w, box.h)) < 0.5)
    }
  }
  assert.ok(aimOf(W, H, plate, null)!.l!.narrow < 0.7)
  assert.ok(aimOf(W, H, panel, null)!.l!.narrow > 1.4)
})

test('a side is covered by header text in its fixture glow or along its shaft, and the sides are decided apart', () => {
  const s = aimOf(W, H, plate, plate)!
  const title: Box = { x: FIXTURE.l * W - 57, y: 65, w: 267, h: 45 }
  const chip: Box = { x: FIXTURE.r * W - 50, y: 30, w: 120, h: 36 }
  const onPath: Box = { x: 1350, y: 150, w: 150, h: 40 }
  const between: Box = { x: 900, y: 20, w: 100, h: 40 }
  assert.deepEqual(inLight(W, H, 'l', s.l!, [title, chip, onPath, between]), [title])
  assert.deepEqual(inLight(W, H, 'r', s.r!, [title, chip, onPath, between]), [chip, onPath])
  assert.deepEqual(inLight(W, H, 'r', s.r!, [title, between]), [])
})

test('an object off the wall is aimed at the nearest point on it', () => {
  const a = aimOf(W, H, { x: W + 100, y: -300, w: 200, h: 100 }, null)!
  assert.deepEqual([a.l!.x, a.l!.y, a.l!.bottom, a.pool.x, a.pool.y, a.pool.bottom], [W, 0, 0, W, 0, 0])
})

test('split beams aim each at its own side and pool on both', () => {
  const left: Box = { x: 400, y: 230, w: 540, h: 840 }
  const right: Box = { x: 980, y: 230, w: 520, h: 840 }
  const a = aimOf(W, H, left, right)!
  assert.equal(a.l!.x, 670)
  assert.equal(a.r!.x, 1240)
  assert.equal(a.pool.x, 950)
  assert.deepEqual([a.l!.bottom, a.r!.bottom], [1070, 1070])
  const one = aimOf(W, H, null, right)!
  assert.equal(one.l, undefined)
  assert.equal(one.pool.x, 1240)
})

test('an unaimed shaft is tested where it stands, as wide as its spread, and rises to where it meets the subject', () => {
  const hero: Box = { x: 130, y: 490, w: 100, h: 100 }
  const s = restOf(W, H, 'l', 0, hero)
  assert.ok(Math.abs(s.x - FIXTURE.l * W) < 1e-9)
  assert.ok(Math.abs(s.enter - (540 - FIXTURE.y * H - 50) / (SHAFT * W)) < 1e-9)
  const beside: Box = { x: FIXTURE.l * W - 161, y: 200, w: 40, h: 20 }
  assert.deepEqual(inLight(W, H, 'l', s, [beside], 0.5), [])
  assert.deepEqual(inLight(W, H, 'l', s, [beside], 1.4), [beside])
  const tilted = restOf(W, H, 'r', Math.PI / 4, hero)
  assert.ok(tilted.x < FIXTURE.r * W && tilted.y > 0)
})

test('quiet subtrees and quiet burst/cannon child mutations never trigger rig re-measurement', () => {
  const quietClasses = QUIET_TREE.split(',').map((s) => s.trim())
  const el = (cls: string, parent: RigNode | null = null): RigNode => ({
    parentElement: parent,
    matches: (sel) => sel.split(',').map((s) => s.trim()).includes(cls),
    closest(sel) {
      for (let cur: RigNode | null | undefined = this; cur; cur = cur.parentElement) if (cur.matches?.(sel)) return cur
      return null
    },
  })
  const wall = el('.board__wall')
  const recap = el('.board__recap', wall)
  const card = el('.board__recap-card', recap)
  const burst = el('.fx-burst', wall)
  const cannons = el('.board__cannons', wall)
  const hero = el('.board__hero', wall)

  for (const cls of ['.fx-burst', '.fx-count', '.rig-wash', '.board__cannons', '.board__finale-bursts', '.board__recap', '.board__countdown', '.board__spoken', '.board__reveal', '.board__next-dial']) {
    assert.ok(quietClasses.includes(cls), `${cls} belongs in QUIET_TREE`)
  }
  assert.equal(isRelevantMutation([{ type: 'childList', target: recap, addedNodes: [card], removedNodes: [] }]), false)
  assert.equal(isRelevantMutation([{ type: 'childList', target: wall, addedNodes: [burst], removedNodes: [] }]), false)
  assert.equal(isRelevantMutation([{ type: 'childList', target: wall, addedNodes: [], removedNodes: [burst, cannons] }]), false)
  assert.equal(isRelevantMutation([{ type: 'childList', target: wall, addedNodes: [hero], removedNodes: [] }]), true)
  assert.equal(isRelevantMutation([{ type: 'attributes', target: hero, addedNodes: [], removedNodes: [] }]), true)
})

test('needsHeadlines only requests a DOM scan when a beam crosses past ACROSS of the wall', () => {
  const center: Box = { x: 760, y: 400, w: 400, h: 120 }
  const farRight: Box = { x: 1573, y: 906, w: 270, h: 66 }
  assert.equal(needsHeadlines(W, center, center), false)
  assert.equal(needsHeadlines(W, farRight, farRight), true)
  assert.equal(needsHeadlines(W, null, null), false)
})
