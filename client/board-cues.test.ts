import test from 'node:test'
import assert from 'node:assert/strict'
import { arrivals, choiceRevealCues, closestRevealCues, duelCues, finaleCue, joinRate, landslideCues, nextTick, pinRevealCues, pourCues, shuffleCues, tickCue, tickGain, VERDICT_NOTE_MS } from './board-cues.ts'
import { RECIPES } from './cues.ts'
import type { Recipe } from './synth.ts'
import { pinRevealTimes } from '../shared/pin.ts'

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
  const gains = [10, 9, 8, 7, 6, 5, 4, 3].map(tickGain)
  assert.ok(gains.every((g, i) => i === 0 || g > gains[i - 1]!), 'each tick is firmer than the one before')
  assert.deepEqual([3, 2, 1, 0].map(tickGain), [1, 1, 1, 1])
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
  const band = (cue: string) => (RECIPES as Record<string, Recipe>)[cue].find((l) => typeof l.source === 'object' && l.source.file === `/sounds/show/${cue}.wav`)
  assert.equal(band('award')?.delay, VERDICT_NOTE_MS)
  assert.equal(band('penalty')?.delay, VERDICT_NOTE_MS)
})

test('choice reveal schedules poofs, right-answer chime, and award or time-up', () => {
  const won = choiceRevealCues(3, 2)
  assert.deepEqual(won.map((c) => c.cue), ['poker-poof', 'poker-poof', 'poker-poof', 'open', 'award'])
  assert.ok((won[3].offsetMs ?? 0) > (won[2].offsetMs ?? 0))
  assert.ok((won[4].offsetMs ?? 0) > (won[3].offsetMs ?? 0))
  assert.equal(choiceRevealCues(3, 0).at(-1)?.cue, 'time-up')
})

test('closest reveal schedules rising drops at contact, truth chime, and award or time-up', () => {
  const won = closestRevealCues(8, true)
  assert.deepEqual(won.map((c) => c.cue), ['score-tick', 'score-tick', 'score-tick', 'score-tick', 'score-tick', 'score-tick', 'open', 'award'])
  assert.ok((won[0].offsetMs ?? 0) >= 200)
  for (let i = 1; i < 6; i++) assert.ok((won[i].rateScale ?? 1) > (won[i - 1].rateScale ?? 1))
  assert.equal(closestRevealCues(2, false).at(-1)?.cue, 'time-up')
})

test('duel voting sounds on votes and seating without firing on unchanged state', () => {
  const base = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b'], in: false }], missed: [] }
  const next = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b', 'c'], in: false }], missed: [] }
  assert.deepEqual(duelCues(undefined, base), [])
  assert.deepEqual(duelCues(base, base), [])
  assert.equal(duelCues(base, next)[0]?.cue, 'score-tick')
  const seated = { ...next, seated: ['a', 'b'] as [string, string] }
  assert.deepEqual(duelCues(next, seated), [{ cue: 'climb' }, { cue: 'stamp', offsetMs: 520 }])
  assert.deepEqual(duelCues(seated, seated), [])
})

test('pourCues pours once per scorer inside one count, a different take each', () => {
  assert.deepEqual(pourCues(0), [])
  assert.deepEqual(pourCues(1, 160), [{ cue: 'points-pour-1', offsetMs: 160, rateScale: 1, gain: 1 }])
  assert.deepEqual(pourCues(3).map((c) => [c.cue, c.offsetMs, c.gain]), [['points-pour-1', 0, 1], ['points-pour-2', 48, 1], ['points-pour-3', 96, 1]])
  const crowd = pourCues(12)
  assert.equal(new Set(crowd.map((c) => `${c.cue}@${c.rateScale}`)).size, 12)
  assert.ok(crowd.at(-1)!.offsetMs! <= 251)
})

test('shuffleCues schedules a decelerating split-flap trickle scaled to row moves', () => {
  assert.deepEqual(shuffleCues(0), [])
  const small = shuffleCues(1, 160)
  assert.equal(small.length, 3)
  assert.equal(small[0].cue, 'flap')
  assert.equal(small[0].offsetMs, 160)
  assert.ok((small[2].offsetMs! - small[1].offsetMs!) > (small[1].offsetMs! - small[0].offsetMs!))
  const big = shuffleCues(12)
  assert.equal(big.length, 8)
  assert.ok((big.at(-1)!.rateScale ?? 1) > (big[0].rateScale ?? 1))
})

test('landslideCues schedules countdown waves, fall yelps or chorus, stamp then climb or summit crack, and collapse', () => {
  const climbers = (sides: [side: number, from: number, ledge: number][]) =>
    sides.map(([side, from, ledge], i) => ({ id: `p${i}`, name: `P${i}`, side, from, ledge }))

  assert.deepEqual(landslideCues({ at: 0, climbers: climbers([[0, 0, 0]]), closesAt: 8000 }), [{ cue: 'rumble', offsetMs: 5000 }])

  const small = landslideCues({ at: 2, climbers: climbers([[0, 1, 2], [1, 1, 0]]), rocks: 0 })
  assert.deepEqual(small.map((c) => c.cue), ['rockfall', 'landslide-yelp-1', 'landslide-stamp', 'landslide-scramble'])

  const crowd = landslideCues({ at: 3, climbers: climbers([[0, 1, 2], [1, 1, 0], [1, 2, 1], [1, 1, 0], [1, 0, 0]]), rocks: 0 })
  assert.deepEqual(crowd.map((c) => c.cue), ['rockfall', 'landslide-chorus', 'landslide-stamp', 'landslide-scramble'])

  const summit = landslideCues({ at: 3, climbers: climbers([[0, 5, 6], [1, 2, 1]]), rocks: 0, left: 2 })
  assert.deepEqual(summit.map((c) => c.cue), ['rockfall', 'landslide-yelp-2', 'landslide-stamp', 'landslide-split', 'landslide-whoop'])

  const sweep = landslideCues({ at: 0, climbers: climbers([[0, 6, 6], [1, 2, 2]]), result: 'P0 +75', swept: true })
  assert.deepEqual(sweep.map((c) => c.cue), ['landslide-split', 'landslide-slide', 'landslide-chorus', 'landslide-whoop'])
})

test('every pin lands on its own dart, the brass pin on its own, and catches stay apart', () => {
  const km = [120, 130, 140, 900, 5200]
  const times = pinRevealTimes(km)
  const cues = pinRevealCues(km)
  const at = (name: RegExp) => cues.filter((c) => name.test(c.cue)).map((c) => c.offsetMs ?? 0)
  assert.deepEqual(at(/^pin-drop$/), times.dropsAt)
  assert.deepEqual(at(/^pin-truth$/), [times.truthAt])
  const catches = at(/^pin-catch/)
  assert.equal(catches.length, 4)
  assert.ok(catches.every((ms, i) => i === 0 || ms - catches[i - 1]! >= 150))
  assert.deepEqual(pinRevealCues([]).filter((c) => c.cue === 'pin-drop'), [])
})
