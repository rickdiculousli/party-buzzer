import test from 'node:test'
import assert from 'node:assert/strict'
import { SnapshotBuffer, lerp } from './stage3d/interp.ts'
import {
  BOW3D_SCROLL_SPEED, applyTrackpadDelta, bow3dLeaders, chargeForHoldMs, edgeScrollVelocity,
  laneHapticCrossed, pointerDeltaToLogical, pointerToZoneUV, stepEdgeScroll,
} from './bow3d/control.ts'

test('SnapshotBuffer interpolates smoothly behind latest snapshot and resets on rewind', () => {
  const buf = new SnapshotBuffer<{ simMs: number; x: number }>(50)
  buf.push({ simMs: 100, x: 0 }, 1000)
  buf.push({ simMs: 133, x: 10 }, 1033)
  buf.push({ simMs: 166, x: 20 }, 1066)

  const mid = buf.sample(1066)
  assert.ok(mid)
  assert.equal(mid.a.simMs, 100)
  assert.equal(mid.b.simMs, 133)
  const x = lerp(mid.a.x, mid.b.x, mid.alpha)
  assert.ok(x > 4 && x < 6, `expected interpolated x near 4.8, got ${x}`)

  buf.push({ simMs: 16, x: 99 }, 1100)
  const reset = buf.sample(1100)
  assert.ok(reset)
  assert.equal(reset.b.x, 99)

  const cd = new SnapshotBuffer<{ simMs: number; x: number }>(55)
  for (let t = 0; t <= 2950; t += 50) cd.push({ simMs: 0, x: 0 }, t)
  cd.push({ simMs: 33, x: 10 }, 3033)
  cd.push({ simMs: 66, x: 20 }, 3066)
  cd.push({ simMs: 99, x: 30 }, 3099)
  const firstPlay = cd.sample(3099)
  assert.ok(firstPlay)
  assert.ok(firstPlay.alpha > 0 && firstPlay.alpha < 1, `expected smooth interpolation immediately after countdown, got alpha=${firstPlay.alpha}`)
})

test('pointerToZoneUV maps portrait-rotated and landscape pads accurately', () => {
  const rect = { left: 10, top: 20, width: 200, height: 100 }
  assert.deepEqual(pointerToZoneUV(60, 45, rect, 0), { u: 0.25, v: 0.25 })
  assert.deepEqual(pointerToZoneUV(210, 20, rect, 90), { u: 0, v: 0 })
  assert.deepEqual(pointerToZoneUV(10, 120, rect, 90), { u: 1, v: 1 })
  assert.deepEqual(pointerToZoneUV(10, 120, rect, -90), { u: 0, v: 0 })
  assert.deepEqual(pointerToZoneUV(210, 120, rect, 180), { u: 0, v: 0 })
})

test('charge curve, lane haptic crossings, and leader tie detection', () => {
  assert.equal(chargeForHoldMs(0), 0)
  assert.equal(chargeForHoldMs(750), 1)
  assert.equal(chargeForHoldMs(2000), 1)
  assert.equal(laneHapticCrossed(0.2, 0.4), 'tick')
  assert.equal(laneHapticCrossed(0.6, 0.75), 'tick')
  assert.equal(laneHapticCrossed(0.95, 1), 'stop')
  assert.equal(laneHapticCrossed(0.4, 0.5), null)
  assert.deepEqual(bow3dLeaders([{ id: 'a', score: 0 }, { id: 'b', score: 0 }]), [])
  assert.deepEqual(bow3dLeaders([{ id: 'a', score: 50 }, { id: 'b', score: 50 }, { id: 'c', score: 20 }]), ['a', 'b'])
})

test('relative trackpad scales micro-adjustments gently and RTS edge autoscroll eats past fire divider', () => {
  const rect = { left: 0, top: 0, width: 200, height: 100 }
  assert.deepEqual(pointerDeltaToLogical(20, 10, rect, 0), { du: 0.1, dv: 0.1 })
  assert.deepEqual(pointerDeltaToLogical(0, 20, rect, 90), { du: 0.2, dv: 0 })

  const slowX = applyTrackpadDelta({ u: 0.5, v: 0.5 }, 0.01, 0, 50)
  const slowY = applyTrackpadDelta({ u: 0.5, v: 0.5 }, 0, 0.01, 50)
  const fast = applyTrackpadDelta({ u: 0.5, v: 0.5 }, 0.1, 0, 16)
  assert.ok(slowX.u - 0.5 > slowY.v - 0.5, 'horizontal tracking is livelier than vertical')
  assert.ok((fast.u - 0.5) / 0.1 > 1.5, 'fast flick accelerates to cross gallery quickly')

  assert.equal(edgeScrollVelocity(0.5, 0.5).active, false)
  assert.equal(edgeScrollVelocity(0.86, 0.5).active, false, 'tighter edge zone does not trigger prematurely')
  const rightEdge = edgeScrollVelocity(0.95, 0.5)
  assert.equal(rightEdge.active, true)
  assert.equal(rightEdge.edges.right, true)
  assert.equal(rightEdge.vx, BOW3D_SCROLL_SPEED)
  assert.equal(Math.round(rightEdge.angleDeg), 0)

  const insideFire = edgeScrollVelocity(1.35, 0.5)
  assert.equal(insideFire.active, true, 'dragging into fire bounds keeps right-edge autoscroll active')
  assert.equal(insideFire.vx, BOW3D_SCROLL_SPEED, 'autoscroll holds a steady moderate speed')

  const diag = edgeScrollVelocity(1.2, -0.1)
  assert.equal(diag.edges.right, true)
  assert.equal(diag.edges.top, true)
  assert.ok(Math.abs(Math.hypot(diag.vx, diag.vy) - BOW3D_SCROLL_SPEED) < 1e-6, 'diagonal autoscroll stays at steady speed')

  const panned = stepEdgeScroll({ u: 0.5, v: 0.5 }, insideFire, 0.5)
  assert.ok(panned.u > 0.65 && panned.u < 0.7)
})
