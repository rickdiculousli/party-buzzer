import test from 'node:test'
import assert from 'node:assert/strict'
import { BOW_TURN_DEG } from '../shared/bow.ts'
import { aimFromDrag, bowSlot, canBowShoot, drawTicks, fullDrawPx, hardStop, looses, MIN_DRAW, nextBowSequence, springBack } from './bow-control.ts'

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
  assert.equal(canBowShoot('playing', 5_000, 4_999, true), true)
  assert.equal(canBowShoot('playing', 5_000, 5_000, true), false)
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

test('the full draw is the distance given, and a narrow phone keeps the nock on screen at the side limit', () => {
  assert.equal(aimFromDrag(0, 110, 220).tension, 0.5)
  assert.equal(aimFromDrag(0, 110, 110).tension, 1)
  assert.equal(aimFromDrag(0, 500, 110).tension, 1)
  assert.equal(fullDrawPx(1000), 220)
  const full = fullDrawPx(360)
  assert.ok(Math.abs(full * Math.sin(BOW_TURN_DEG * Math.PI / 180) - (180 - 30)) < 1e-9)
})

test('a draw under the minimum shoots nothing', () => {
  assert.equal(MIN_DRAW, 0.15)
  assert.equal(looses(0.149), false)
  assert.equal(looses(0.15), true)
  assert.equal(looses(1), true)
})

test('a loosed string overshoots past rest and settles; a let-go string eases back without one', () => {
  const snap = [0, 20, 44, 100, 179].map((ms) => springBack(1, ms, true)!)
  assert.equal(snap[0], 1)
  assert.ok(snap[2] < -0.2 && snap[2] > -0.4)
  assert.ok(Math.abs(snap[4]) < 0.02)
  assert.equal(springBack(1, 180, true), null)
  const ease = [0, 50, 100, 139].map((ms) => springBack(0.1, ms, false)!)
  assert.ok(ease.every((t, i) => t >= 0 && (i === 0 || t < ease[i - 1])))
  assert.equal(springBack(0.1, 140, false), null)
})

test('a bow is named by its place from the nearer side of the board', () => {
  const five = ['e', 'a', 'c', 'b', 'd']
  assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map((id) => bowSlot(five, id)),
    ['1st from the left', '2nd from the left', 'in the middle', '2nd from the right', '1st from the right'])
  assert.deepEqual(['a', 'b', 'c', 'd'].map((id) => bowSlot(['d', 'c', 'b', 'a'], id)),
    ['1st from the left', '2nd from the left', '2nd from the right', '1st from the right'])
  assert.equal(bowSlot(['a'], 'a'), 'in the middle')
  assert.equal(bowSlot(['a', 'b'], 'z'), null)
  assert.equal(bowSlot(['a', 'b'], null), null)
  assert.equal(bowSlot(['p10', 'p9', 'p2'], 'p10'), '1st from the left')
})
