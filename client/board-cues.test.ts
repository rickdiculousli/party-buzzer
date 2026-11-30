import test from 'node:test'
import assert from 'node:assert/strict'
import { arrivals, finaleCue, joinRate, nextTick, tickCue, VERDICT_NOTE_MS } from './board-cues.ts'
import { bandFile } from './band/charts.ts'
import { RECIPES } from './cues.ts'
import type { Recipe } from './synth.ts'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.002, `${a} is not ${b}`)

test('joins climb the pentatonic by rate and wrap after the octave', () => {
  ;[1, 1.122, 1.26, 1.498, 1.682, 2].forEach((rate, n) => near(joinRate(n), rate))
  near(joinRate(6), 1)
  near(joinRate(13), 1.122)
})

test('only a player the board has not seen arrives, and a first sight of the room is silent', () => {
  assert.deepEqual(arrivals(null, ['ada', 'bo']), [], 'a board that loads into a full room')
  assert.deepEqual(arrivals(new Set(['ada']), ['ada', 'bo', 'cy']), ['bo', 'cy'])
  assert.deepEqual(arrivals(new Set(['ada', 'bo']), ['ada', 'bo']), [], 'a reconnect keeps its id')
})

test('a countdown ticks from ten, weights the last three and ends on time-up', () => {
  assert.equal(tickCue(11), null)
  assert.deepEqual([10, 4].map(tickCue), ['tick', 'tick'])
  assert.deepEqual([3, 2, 1].map(tickCue), ['tick-last', 'tick-last', 'tick-last'])
  assert.equal(tickCue(0), 'time-up')
})

test('the next tick is the next whole second still ahead', () => {
  assert.equal(nextTick(12_300), 12, 'the numeral changes on every second')
  assert.equal(tickCue(nextTick(12_300)), null, 'and nothing sounds above ten')
  assert.equal(nextTick(6_500), 6)
  assert.equal(nextTick(6_000), 6, 'a countdown that mounts on the boundary still ticks it')
  assert.equal(nextTick(400), 0)
  assert.equal(nextTick(-30), -1, 'a countdown that closed early says nothing')
})

test('the finale sounds a step only when the board watched it change', () => {
  assert.equal(finaleCue(null, 5, 1), null, 'a board that loads onto the winner')
  assert.equal(finaleCue({ key: 5, step: 'build' }, 5, 'build'), null)
  assert.deepEqual(finaleCue({ key: 5, step: 'build' }, 5, 3), { cue: 'podium', rateScale: 1 })
  near(finaleCue({ key: 5, step: 3 }, 5, 2)!.rateScale, 1.122)
  assert.equal(finaleCue({ key: 5, step: 2 }, 5, 1)?.cue, 'fanfare')
  assert.equal(finaleCue({ key: 4, step: 2 }, 5, 1), null, 'a replayed finale starts over')
})

test("a phone's verdict waits for the board's first verdict note: the bell of a right answer, the band of a wrong one", () => {
  const recipe = (cue: string) => (RECIPES as Record<string, Recipe>)[cue]
  assert.equal(recipe('award').find((l) => l.freq === 783.99)?.delay, VERDICT_NOTE_MS)
  assert.equal(recipe('penalty').find((l) => typeof l.source === 'object' && l.source.file === bandFile('wrong'))?.delay, VERDICT_NOTE_MS)
})
