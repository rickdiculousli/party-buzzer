import test from 'node:test'
import assert from 'node:assert/strict'
import { STALE_STAMP_MS, resolveBuzzes, type RawBuzz } from './resolve.ts'

const buzz = (playerId: string, at: number, arrivedAt = at + 10): RawBuzz =>
  ({ playerId, at, arrivedAt })

test('orders by corrected stamp, not arrival order', () => {
  const out = resolveBuzzes(
    [buzz('amy', 1050, 1060), buzz('bea', 1020, 1080)],
    1000,
    [],
  )
  assert.deepEqual(out.map((b) => b.playerId), ['bea', 'amy'])
})

test('reports deltaMs relative to first place', () => {
  const out = resolveBuzzes([buzz('amy', 1000), buzz('bea', 1038)], 900, [])
  assert.equal(out[0].deltaMs, 0)
  assert.equal(out[1].deltaMs, 38)
})

test('clamps a stamp that predates arming', () => {
  const out = resolveBuzzes(
    [buzz('honest', 1010, 1020), buzz('eager', 940, 1015)],
    1000,
    [],
  )
  assert.deepEqual(out.map((b) => b.playerId), ['eager', 'honest'])
  assert.equal(out[0].at, 1000, 'clamped up to armedAt, not left in the past')
  assert.equal(out[1].deltaMs, 10)
})

test('a stamp from long before the opening is a stalled clock, and ranks by its arrival', () => {
  const out = resolveBuzzes(
    [buzz('honest', 61010, 61020), buzz('slept', 1500, 61015)],
    61000,
    [],
  )
  assert.deepEqual(out.map((b) => [b.playerId, b.at]), [['honest', 61010], ['slept', 61015]])
  const edge = resolveBuzzes([buzz('amy', 61000 - STALE_STAMP_MS, 61015)], 61000, [])
  assert.equal(edge[0].at, 61000, 'a second early is still a press at the opening')
})

test('clamps a stamp later than its own arrival', () => {
  const out = resolveBuzzes([buzz('amy', 5000, 1100)], 1000, [])
  assert.equal(out[0].at, 1100)
})

test('an unsynced client falls back to arrival order without breaking', () => {
  const out = resolveBuzzes(
    [buzz('synced', 9020, 9030), buzz('unsynced', 0, 9005)],
    9000,
    [],
  )
  assert.deepEqual(out.map((b) => b.playerId), ['unsynced', 'synced'])
  assert.equal(out[0].at, 9005)
})

test('breaks equal stamps by arrival, then by arrival sequence, never by id', () => {
  const a = resolveBuzzes([buzz('zoe', 1000, 1020), buzz('amy', 1000, 1010)], 900, [])
  assert.deepEqual(a.map((b) => b.playerId), ['amy', 'zoe'])

  const b = resolveBuzzes([buzz('zoe', 1000, 1010), buzz('amy', 1000, 1010)], 900, [])
  assert.deepEqual(b.map((b) => b.playerId), ['zoe', 'amy'], 'same millisecond: first in wins')

  const c = resolveBuzzes([buzz('amy', 1000, 1010), buzz('zoe', 1000, 1010)], 900, [])
  assert.deepEqual(c.map((b) => b.playerId), ['amy', 'zoe'], 'and the other way round')
})

test('a tie is broken by the buzz that set the stamp, not a later duplicate', () => {
  const out = resolveBuzzes(
    [buzz('amy', 1000, 1010), buzz('zoe', 1000, 1015), buzz('amy', 1000, 1030)],
    900,
    [],
  )
  assert.deepEqual(out.map((b) => b.playerId), ['amy', 'zoe'])
})

test('presses clamped up to the opening tie on it and fall back to arrival', () => {
  const out = resolveBuzzes([buzz('late', 400, 1012), buzz('soon', 700, 1004)], 1000, [])
  assert.deepEqual(out.map((b) => [b.playerId, b.at, b.deltaMs]), [['soon', 1000, 0], ['late', 1000, 0]])
})

test('drops excluded players', () => {
  const out = resolveBuzzes(
    [buzz('locked', 1000), buzz('open', 1050)],
    900,
    ['locked'],
  )
  assert.deepEqual(out.map((b) => b.playerId), ['open'])
  assert.equal(out[0].deltaMs, 0, 'first survivor is the new zero point')
})

test('keeps only the earliest buzz per player', () => {
  const out = resolveBuzzes(
    [buzz('amy', 1080, 1090), buzz('amy', 1010, 1020)],
    900,
    [],
  )
  assert.equal(out.length, 1)
  assert.equal(out[0].at, 1010)
})

test('returns an empty list when everyone is excluded', () => {
  assert.deepEqual(resolveBuzzes([buzz('amy', 1000)], 900, ['amy']), [])
})
