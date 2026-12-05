import test from 'node:test'
import assert from 'node:assert/strict'
import { SCORES_SCHEDULE } from '../shared/wall.ts'
import { BEAT, countSlot, leaveDelay, reached, slideMs } from './scores-beat.ts'

test('gains count one row at a time inside the count step', () => {
  for (const gainers of [1, 2, 3, 6, 12]) {
    const slots = Array.from({ length: gainers }, (_, i) => countSlot(gainers, i))
    slots.forEach((s, i) => {
      if (i > 0) assert.ok(s.delay >= slots[i - 1]!.delay + slots[i - 1]!.ms, `${gainers} gainers: row ${i} starts after row ${i - 1} ends`)
    })
    const last = slots.at(-1)!
    assert.ok(last.delay + last.ms <= SCORES_SCHEDULE.count, `${gainers} gainers finish before the climb`)
  }
})

test('the row that lands highest lands last, and every slide ends inside the climb step', () => {
  for (const rows of [1, 4, 6, 12]) {
    const ms = Array.from({ length: rows }, (_, i) => slideMs(rows, i))
    for (let i = 1; i < rows; i++) assert.ok(ms[i - 1]! > ms[i]!, `${rows} rows: row ${i - 1} slides longer than row ${i}`)
    assert.ok(Math.max(...ms) < SCORES_SCHEDULE.climb, `${rows} rows land before the call`)
  }
})

test('rows leave bottom to top and are gone well before the beat ends, so the call stands alone', () => {
  const left = SCORES_SCHEDULE.call
  for (const per of [1, 4, 6]) {
    const delays = Array.from({ length: per }, (_, i) => leaveDelay(left, per, i))
    for (let i = 1; i < per; i++) assert.ok(delays[i - 1]! > delays[i]!, `row ${i} leaves before the row above it`)
    assert.ok(delays[0]! + 240 <= left - 500, 'the call is alone for half a second')
    assert.ok(delays.at(-1)! >= 1200, 'the call holds still before anything leaves')
  }
  assert.equal(leaveDelay(BEAT.leave - 600, 6, 5), 0, 'a board that mounts late leaves at once')
  assert.ok(reached('call', 'count') && !reached('rows', 'count'))
})
