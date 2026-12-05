import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bowShape } from './bow-shape.ts'
import { BOW_TURN_DEG } from '../shared/bow.ts'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`)

test('at rest the string runs straight through the rest point', () => {
  const shape = bowShape({ x: 200, y: 300 }, { angle: 0, tension: 0 }, 100, 180)
  assert.deepEqual(shape.nock, { x: 200, y: 300 })
  assert.deepEqual(shape.tips, [{ x: 100, y: 300 }, { x: 300, y: 300 }])
  assert.deepEqual(shape.grip, { x: 200, y: 258 })
})

test('a full draw puts the nock the whole draw below the rest point and bends the limbs in', () => {
  const shape = bowShape({ x: 200, y: 300 }, { angle: 0, tension: 1 }, 100, 180)
  near(shape.nock.y, 480)
  near(shape.tips[1].x - shape.tips[0].x, 168)
  near(shape.tips[0].y, 322)
  assert.ok(shape.head.y < shape.grip.y)
})

test('the arrow points where the server launches it', () => {
  const shape = bowShape({ x: 0, y: 0 }, { angle: 1, tension: 0.5 }, 100, 180)
  const along = { x: shape.head.x - shape.nock.x, y: shape.head.y - shape.nock.y }
  const length = Math.hypot(along.x, along.y)
  const launch = BOW_TURN_DEG * Math.PI / 180
  near(along.x / length, Math.sin(launch))
  near(along.y / length, -Math.cos(launch))
  assert.ok(shape.nock.x < 0 && shape.nock.y > 0)
})
