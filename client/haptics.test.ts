import test from 'node:test'
import assert from 'node:assert/strict'
import { PATTERNS, haptic, pulses, tick } from './haptics.ts'

test('every pattern is whole milliseconds that start and end on a vibration', () => {
  for (const [name, pattern] of Object.entries(PATTERNS)) {
    assert.equal(pattern.length % 2, 1, `${name} ends on a pause`)
    for (const ms of pattern) assert.ok(Number.isInteger(ms) && ms > 0, `${name} has a ${ms} ms step`)
  }
})

test('a refused press is the shortest pattern and bad news the longest', () => {
  const total = (name: keyof typeof PATTERNS) => PATTERNS[name].reduce<number>((sum, ms) => sum + ms, 0)
  const names = Object.keys(PATTERNS) as (keyof typeof PATTERNS)[]
  assert.equal(names.reduce((a, b) => (total(a) <= total(b) ? a : b)), 'refuse')
  assert.equal(names.reduce((a, b) => (total(a) >= total(b) ? a : b)), 'out')
})

test('the tick fallback fires once at the start of each vibration, never in a pause', () => {
  assert.deepEqual(pulses([60]), [0])
  assert.deepEqual(pulses([40, 40, 40]), [0, 80])
  assert.deepEqual(pulses([120, 60, 120]), [0, 180])
  assert.deepEqual(pulses([20, 70, 20, 70, 20]), [0, 90, 180])
  assert.deepEqual(pulses([]), [])
})

test('outside a browser a haptic is a no-op', () => {
  assert.doesNotThrow(() => haptic('press'))
  assert.doesNotThrow(() => tick())
})
