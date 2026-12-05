import test from 'node:test'
import assert from 'node:assert/strict'
import { aimFromDrag, canBowShoot, drawTicks, hardStop, nextBowSequence } from './bow-control.ts'

test('pulling the string horizontally aims in the opposite direction', () => {
  assert.ok(aimFromDrag(100, 100).angle < 0)
  assert.ok(aimFromDrag(-100, 100).angle > 0)
})

test('aim follows the drag direction, not its length', () => {
  assert.equal(aimFromDrag(10, 20).angle, aimFromDrag(100, 200).angle)
})

test('bow input sequences continue across component reloads', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
  assert.equal(nextBowSequence(storage), 1)
  assert.equal(nextBowSequence(storage), 2)
  assert.equal(values.get('bowInputSeq'), '2')
})

test('shooting closes at the match deadline while arrows finish landing', () => {
  assert.equal(canBowShoot('playing', 5_000, 4_999, true, false), true)
  assert.equal(canBowShoot('playing', 5_000, 5_000, true, false), false)
})

test('draw detents crowd together toward full draw and only count on the way back', () => {
  assert.equal(drawTicks(0, 1), 15)
  assert.equal(drawTicks(0, 0.25), 1)
  assert.equal(drawTicks(0.25, 0.25), 0)
  assert.equal(drawTicks(0, 0.5), 4)
  assert.equal(drawTicks(0.9, 1), 3)
  assert.equal(drawTicks(0.8, 0.2), 0)
})

test('a hard stop fires once at the limit and re-arms only back under 0.95', () => {
  let s = { armed: true, hit: false }
  const seen = [0.5, 1, 1, 0.97, 1, 0.9, 1].map((reach) => (s = hardStop(s.armed, reach)).hit)
  assert.deepEqual(seen, [false, true, false, false, false, false, true])
})
