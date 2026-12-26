import test from 'node:test'
import assert from 'node:assert/strict'
import { arrivals, choiceRevealCues, closestRevealCues, duelCues, finaleCue, joinRate, landslideCues, linkRevealCues, nameClaimCue, nameRevealCues, nextTick, orderRevealCues, pinRevealCues, pourCues, scoresCues, tickCue, tickGain, VERDICT_NOTE_MS } from './board-cues.ts'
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

const cueNames = (cues: { cue: string }[]) => cues.map((c) => c.cue)

test('a choice reveal puts the wrong lamps out down to the same last one, throws the right one on, and answers it', () => {
  assert.deepEqual(cueNames(choiceRevealCues(3, 2)), ['choice-out-3', 'choice-out-2', 'choice-out-1', 'choice-lit', 'choice-won'])
  assert.deepEqual(cueNames(choiceRevealCues(1, 0)), ['choice-out-1', 'choice-lit', 'choice-none'])
  assert.deepEqual(cueNames(choiceRevealCues(5, 1)).slice(0, 2), ['choice-out-5', 'choice-out-4'])
})

test('a closest reveal plucks every guess up the wire, no louder for a crowd, and winds the truth up to its mark', () => {
  const won = closestRevealCues(8, true)
  assert.deepEqual(cueNames(won), [...Array(8).fill('closest-guess'), 'closest-truth', 'closest-won'])
  assert.equal(won[0].offsetMs, 231)
  for (let i = 1; i < 8; i++) assert.ok(won[i].rateScale! >= won[i - 1].rateScale!)
  const crowd = closestRevealCues(20, true).filter((c) => c.cue === 'closest-guess')
  assert.equal(crowd.length, 12)
  assert.equal(crowd.at(-1)!.offsetMs, 19 * 90 + 231)
  assert.deepEqual(cueNames(closestRevealCues(0, false)), ['closest-truth', 'closest-none'])
})

test("an order reveal sounds each tile's place, knocks over the last perfect row once, and ends on the row", () => {
  const steps = [[3], [2], [0, 1]]
  assert.deepEqual(cueNames(orderRevealCues(steps, [5, 2, 2], true, true)), ['order-turn', 'order-place-4', 'order-turn', 'order-place-3', 'order-turn', 'order-turn', 'order-place-1', 'order-place-2', 'order-row'])
  const near = cueNames(orderRevealCues(steps, [2, 0, 0], false, true))
  assert.deepEqual([near.filter((c) => c === 'order-lost').length, near[3], near.at(-1)], [1, 'order-lost', 'order-near'])
  assert.equal(cueNames(orderRevealCues(steps, [0, 0, 0], false, false)).at(-1), 'order-none')
})

test('a link reveal lands the chord, and folds it again when nobody had it', () => {
  assert.deepEqual(cueNames(linkRevealCues(2, 1)), ['link-lands'])
  assert.deepEqual(cueNames(linkRevealCues(0, 3)), ['link-bare', 'link-none'])
})

test('each player names in a voice of their own, and a streak climbs from it', () => {
  const said = ['a', 'b', 'a', 'a', 'a', 'b']
  assert.deepEqual(said.map((_, i) => nameClaimCue(said.slice(0, i + 1)).at(-1)), ['1', '2', '1', '2', '3', '2'])
  assert.deepEqual([nameRevealCues(3, 4), nameRevealCues(3, 3), nameRevealCues(3, 0), nameRevealCues(0, 9)].map(cueNames), [['name-missed', 'name-won'], ['name-won'], ['name-full'], ['name-missed', 'answer-home', 'choice-none']], 'whoever named the most wins on home, however many went unsaid')
})

test('duel voting sounds on votes and seating without firing on unchanged state', () => {
  const base = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b'], in: false }], missed: [] }
  const next = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b', 'c'], in: false }], missed: [] }
  assert.deepEqual(duelCues(undefined, base), [])
  assert.deepEqual(duelCues(base, base), [])
  assert.equal(duelCues(base, next)[0]?.cue, 'score-tick')
  const seated = { ...next, seated: ['a', 'b'] as [string, string] }
  assert.deepEqual(duelCues(next, seated), [{ cue: 'duel-lights' }, { cue: 'duel-versus', offsetMs: 520 }])
  assert.deepEqual(duelCues(seated, seated), [])
})

test('pourCues pours once per scorer inside one count, a different take each', () => {
  assert.deepEqual(pourCues([0, -50]), [])
  assert.deepEqual(pourCues([200], 160), [{ cue: 'points-pour-1', offsetMs: 160, rateScale: 1, gain: 1 }])
  assert.deepEqual(pourCues([200, 200, 200]).map((c) => [c.cue, c.offsetMs, c.gain]), [['points-pour-1', 0, 1], ['points-pour-2', 48, 1], ['points-pour-3', 96, 1]])
  assert.deepEqual(pourCues([800, 300, 100]).map((c) => c.cue), ['points-pour-heavy-1', 'points-pour-2', 'points-pour-light-3'])
  const crowd = pourCues(Array(12).fill(100))
  assert.equal(new Set(crowd.map((c) => `${c.cue}@${c.rateScale}`)).size, 12)
  assert.ok(crowd.at(-1)!.offsetMs! <= 251)
})

test('scoresCues plays one phrase: a chord per player counted, a run while rows climb, and a landing with the name', () => {
  const rows = (pairs: [before: number, after: number][]) => pairs.map(([before, after], i) => ({ key: `p${i}`, name: `P${i}`, before, after, gain: after - before, placeBefore: 1, placeAfter: 1, moved: 0 }))
  const leader = { kind: 'leader' as const, names: ['P1'], keys: ['p1'] }
  const at = (cues: ReturnType<typeof scoresCues>) => cues.filter((c) => !c.cue.startsWith('points-')).map((c) => [c.cue, c.offsetMs])
  assert.deepEqual(at(scoresCues({ lead: 0, rows: rows([[600, 600], [400, 1100], [100, 800], [0, 700]]), call: leader }, 300)), [['scores-open', 0], ['scores-step-3', 700], ['scores-step-2', 1200], ['scores-step-1', 1700], ['scores-rise', 2600], ['scores-leader', 4200]])
  assert.deepEqual(at(scoresCues({ lead: 700, rows: rows([[600, 900]]), call: { kind: 'state', text: '' } }, 300)), [['scores-open', 700], ['scores-step-1', 1400], ['scores-lift', 2200], ['scores-settle', 2900]])
  assert.deepEqual(at(scoresCues({ lead: 700, rows: rows([[600, 600]]), call: { kind: 'result', winners: [], keys: [] } }, 300)), [['scores-open', 700], ['scores-lift', 1000], ['scores-settle', 1700]])
  const lost = scoresCues({ lead: 0, rows: rows([[600, 500], [100, 400]]), call: leader }, 300)
  assert.deepEqual(lost.filter((c) => /pour/.test(c.cue)).length, 1)
  assert.deepEqual(lost.filter((c) => /step/.test(c.cue)).map((c) => c.rateScale ?? 1), [1, 0.5])
  const gaps = (cues: ReturnType<typeof scoresCues>) => Math.max(...at(cues).slice(1).map(([, t], i) => (t as number) - (at(cues)[i][1] as number)))
  assert.ok(gaps(scoresCues({ lead: 0, rows: rows(Array.from({ length: 12 }, (_, i) => [0, 1200 - i * 100])), call: leader }, 300)) <= 1600)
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
