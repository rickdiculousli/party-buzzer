import test from 'node:test'
import assert from 'node:assert/strict'
import { SCORES_SCHEDULE, scoresLead, scoresStart, scoresStep } from '../shared/wall.ts'
import { BEAT, countInto, countOrder, countSlot, leaveDelay, reached, rowLight, slideMs } from './scores-beat.ts'

const paying = (gainers: number, still = false) => ({ gains: Object.fromEntries(Array.from({ length: gainers }, (_, i) => [`p${i}`, 100])), still })

test('gains count one row at a time, each long enough to read, inside a count step that grows with the gainers', () => {
  for (const gainers of [1, 2, 3, 6, 12]) {
    const slots = Array.from({ length: gainers }, (_, i) => countSlot(gainers, i))
    slots.forEach((s, i) => {
      assert.ok(s.ms >= 300, `${gainers} gainers: a row counts for at least 0.3 s`)
      if (i > 0) assert.ok(s.delay >= slots[i - 1]!.delay + slots[i - 1]!.ms, `${gainers} gainers: row ${i} starts after row ${i - 1} ends`)
    })
    const last = slots.at(-1)!
    const beat = paying(gainers)
    const step = scoresStart(beat, 'climb') - scoresStart(beat, 'count')
    assert.equal(step, last.delay + last.ms + SCORES_SCHEDULE.count, `${gainers} gainers: the step ends a short hold after the last count`)
  }
  assert.ok(scoresStart(paying(1), 'climb') < scoresStart(paying(3), 'climb'), 'one gainer does not wait out a count sized for three')
})

test('a block that moved no row skips the climb, and one that paid nobody skips the count too', () => {
  const still = paying(2, true)
  assert.equal(scoresStep(still, scoresStart(still, 'call') - 1).step, 'count')
  assert.equal(scoresStep(still, scoresStart(still, 'call')).step, 'call')
  assert.equal(scoresStart(still, 'over') - scoresStart(still, 'call'), SCORES_SCHEDULE.call)
  const moved = paying(2)
  assert.equal(scoresStep(moved, scoresStart(moved, 'climb')).step, 'climb')
  assert.equal(scoresStart(moved, 'call') - scoresStart(moved, 'climb'), SCORES_SCHEDULE.climb)
  const unpaid = { gains: {} }
  assert.equal(scoresStep(unpaid, SCORES_SCHEDULE.rows).step, 'call')
  assert.equal(scoresStep(unpaid, SCORES_SCHEDULE.rows + SCORES_SCHEDULE.call).step, 'over')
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

test('gains count from the lowest final score up, so the row that ends highest counts last', () => {
  const rows = [
    { name: 'Rick', gain: 0, after: 600 },
    { name: 'Ada', gain: 700, after: 1100 },
    { name: 'Cy', gain: 700, after: 800 },
    { name: 'Zed', gain: 100, after: 100 },
  ]
  assert.deepEqual(countOrder(rows).map((r) => r.name), ['Zed', 'Cy', 'Ada'])
})

test('a board that joins during the count takes up each row where the wall has it', () => {
  for (const match of [false, true]) {
    const beat = { ...paying(3), ...(match && { match: true as const }) }
    const start = scoresStart(beat, 'count')
    assert.equal(countInto(start - 1, scoresLead(beat)), 0, 'a board there before the count starts it from the top')
    const into = countInto(start + 700, scoresLead(beat))
    assert.equal(into, 700)
    const slots = [0, 1, 2].map((i) => countSlot(3, i, into))
    const ms = slots[0]!.ms
    assert.ok(slots[0]!.delay + ms <= 0, 'the first row has counted')
    assert.ok(slots[1]!.delay < 0 && slots[1]!.delay + ms > 0, 'the second is mid-count')
    assert.equal(slots[2]!.delay, 2 * ms - 700, 'the third waits only what is left of its turn')
  }
})

test('a match winner\'s row lights first, the top row lights and takes the beam from the climb, and no beam falls on a row at zero', () => {
  assert.deepEqual(rowLight('a', true, true, [], false), { lit: true, brass: true, aim: true }, 'a quiz block lights its top row')
  assert.deepEqual(rowLight('a', false, true, [], false), { lit: false, brass: false, aim: false }, 'a top row at zero takes no light and no beam')
  assert.deepEqual(rowLight('b', true, false, [], false), { lit: true, brass: true, aim: false }, 'a tied top shares the face, the beam stays on the first')
  assert.deepEqual(rowLight('a', true, true, ['c'], false), { lit: false, brass: false, aim: false }, 'the leader waits while the winner is lit')
  assert.deepEqual(rowLight('c', false, true, ['c'], false), { lit: true, brass: false, aim: false }, 'a winner is lit, the beam is on the whole table')
  assert.deepEqual(rowLight('d', false, false, ['c', 'd'], false), { lit: true, brass: false, aim: false }, 'winners light together')
  assert.deepEqual(rowLight('a', true, true, ['c'], true), { lit: true, brass: true, aim: true }, 'from the climb the light is on the top row')
  assert.deepEqual(rowLight('c', false, false, ['c'], true), { lit: false, brass: false, aim: false })
})
