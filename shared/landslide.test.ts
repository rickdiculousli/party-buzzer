import { test } from 'node:test'
import assert from 'node:assert/strict'
import { climbPays, dropRocks, nextStatement, seated, standing, swept, type Climb } from './landslide.ts'

const T = 0
const F = 1
const ROOM = ['ada', 'bo', 'cy']

function play(sides: Record<string, number>[], { who = ROOM, total = 10, from }: { who?: string[]; total?: number; from?: Climb } = {}): Climb {
  let climb = from
  for (const [i, side] of sides.entries()) {
    climb = dropRocks(nextStatement(climb, { text: 's', no: (from?.no ?? 0) + i + 1, total }, who, 0), side, who, T, 0)
  }
  return climb!
}
const times = (n: number, side: Record<string, number>) => Array.from({ length: n }, () => side)

test('right climbs a ledge, wrong drops one, and the bottom is the floor at no cost', () => {
  const climb = play([{ ada: T, bo: F, cy: T }, { ada: T, bo: F, cy: F }])
  assert.deepEqual(climb.ledges, { ada: 2, bo: 0, cy: 0 })
  assert.deepEqual(climb.from, { ada: 1, bo: 0, cy: 1 })
  assert.deepEqual(climbPays(climb), { ada: 20, bo: 0, cy: -5 })
})

test('the first to the summit gets 75, the next two statements pay 50, then it ends', () => {
  const up = play(times(6, { ada: T, bo: F, cy: F }))
  assert.equal(up.left, 2)
  assert.deepEqual(up.waves, { ada: 75 })
  const near = { ...up, ledges: { ...up.ledges, bo: 5, cy: 4 } }
  const one = play([{ ada: F, bo: T, cy: T }], { from: near })
  assert.equal(one.left, 1)
  assert.equal(one.ledges.ada, 6, 'the summit is safe')
  const two = play([{ ada: F, bo: F, cy: F }], { from: one })
  assert.equal(two.left, 0)
  assert.deepEqual(climbPays(two), { ada: 135, bo: 110, cy: 35 })
  assert.equal(swept(two), true)
})

test('a tie for first pays the whole first wave', () => {
  assert.deepEqual(play(times(6, { ada: T, bo: T, cy: F })).waves, { ada: 75, bo: 75 })
})

test('a first summit on the ninth leaves one more; on the tenth, none', () => {
  const late = (no: number) => ({ ...play(times(5, { ada: T, bo: F, cy: F })), no })
  assert.equal(play([{ ada: T, bo: F, cy: F }], { from: late(8) }).left, 1)
  const last = play([{ ada: T, bo: F, cy: F }], { from: late(9) })
  assert.equal(last.left, 0)
})

test('nobody up ends on the last statement; everyone up ends at once with nobody to sweep', () => {
  const none = play(times(6, { ada: F, bo: F, cy: F }), { total: 6 })
  assert.equal(none.left, 0)
  assert.deepEqual(none.waves, {})
  const all = play(times(6, { ada: T, bo: T, cy: T }))
  assert.equal(all.left, 0)
  assert.equal(swept(all), false)
  const near = { ...play(times(6, { ada: T, bo: F, cy: F })), ledges: { ada: 6, bo: 5, cy: 5 } }
  const early = play([{ ada: T, bo: T, cy: T }], { from: near })
  assert.deepEqual([early.leftBefore, early.left], [2, 0], 'the crack never claims a last question that is not coming')
})

test('a dropped phone holds its ledge, and a late one starts at the bottom', () => {
  const start = play(times(3, { ada: T, bo: T, cy: T }))
  const gone = play([{ ada: F, bo: F, cy: T, di: T }], { who: ['ada', 'cy', 'di'], from: start })
  assert.deepEqual(gone.ledges, { ada: 2, bo: 3, cy: 4, di: 1 })
  const cold = dropRocks(nextStatement(undefined, { text: 's', no: 1, total: 10 }, ['ada'], 0), { ada: T, di: T }, ['ada', 'di'], T, 0)
  assert.equal(cold.from.di, 0, 'a tap mid-statement climbs from the bottom')
})

test('newcomers are split between the sides, and nobody already standing is moved', () => {
  assert.deepEqual(seated({ ada: F }, ['ada', 'bo', 'cy']), { ada: F, bo: F, cy: T })
})

test('a phone keeps the old ledge and points until the rocks land', () => {
  const both = (climb: Climb, id: string) => [false, true].map((landed) => Object.values(standing(climb, id, landed)))
  const near = { ...play(times(5, { ada: T, bo: T, cy: F })) }
  const six = play([{ ada: T, bo: F, cy: F }], { from: near })
  assert.deepEqual(both(six, 'ada'), [[5, 50], [6, 135]])
  assert.deepEqual(both(six, 'bo'), [[5, 50], [4, 35]])
  assert.deepEqual(both(six, 'cy'), [[0, 0], [0, 0]])
  const second = play([{ ada: F, bo: T, cy: T }], { from: { ...six, ledges: { ...six.ledges, bo: 5 } } })
  assert.deepEqual(both(second, 'bo'), [[5, 45], [6, 105]])
  assert.deepEqual(both(second, 'cy'), [[0, 0], [1, 10]])
})
