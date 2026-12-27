import test from 'node:test'
import assert from 'node:assert/strict'
import { Hub, type Conn } from '../server/hub.ts'
import { newState } from '../server/state.ts'
import { answerAct } from '../shared/answers.ts'
import {
  AWARD_POURS_MS,
  arrivals,
  choiceRevealCues,
  closestRevealCues,
  duelCues,
  finaleCue,
  joinRate,
  landslideCues,
  linkRevealCues,
  nameClaimCue,
  nameRevealCues,
  nextTick,
  orderRevealCues,
  pinRevealCues,
  planMoment,
  pourCues,
  revealTimes,
  scoresCues,
  semanticOf,
  tickCue,
  tickGain,
  VERDICT_NOTE_MS,
} from './choreography.ts'
import { encodeOrder } from './order.ts'
import { encodePin, pinRevealTimes } from './pin.ts'
import { TUNE, chunks, spokenSettleMs } from './tunables.ts'
import { scoresBeforeReveal } from './wall.ts'
import type { Role, State } from './protocol.ts'

function makeRoom() {
  const state = newState()
  const hub = new Hub(state)
  const conn = (role: Role, name?: string): Conn => {
    const c: Conn = { id: Math.random().toString(36).slice(2), role, send: () => {} }
    hub.add(c)
    if (role === 'player') hub.handle(c, { t: 'hello', role: 'player', name: name ?? 'P' })
    return c
  }
  const board = conn('board')
  const host = conn('host')
  const ada = conn('player', 'Ada')
  const bo = conn('player', 'Bo')
  const cy = conn('player', 'Cy')
  return { state, hub, board, host, ada, bo, cy }
}

function assertBoardPhoneParity(hub: Hub, board: Conn, players: Conn[], label: string): void {
  const boardPlan = planMoment(hub.viewFor(board))
  assert.ok(boardPlan, `${label}: board plan exists`)
  for (const p of players) {
    const phonePlan = planMoment(hub.viewFor(p))
    assert.ok(phonePlan, `${label}: phone plan exists for ${p.playerId}`)
    assert.deepEqual(phonePlan.milestones, boardPlan.milestones, `${label}: milestones match on phone ${p.playerId}`)
    assert.deepEqual(phonePlan.holds, boardPlan.holds, `${label}: holds match on phone ${p.playerId}`)
    assert.equal(phonePlan.originMs, boardPlan.originMs, `${label}: originMs matches on phone ${p.playerId}`)
  }
}

test('board and redacted phone views produce identical planMoment milestones and holds across every question kind', () => {
  {
    const { hub, board, host, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm', kind: 'choice' })
    hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, choices: ['A', 'B', 'C', 'D'] } })
    hub.handle(ada, answerAct(hub.state.round, 1))
    hub.handle(bo, answerAct(hub.state.round, 0))
    hub.dispatch({ a: 'settleAnswers', truth: 1 })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'choice')
  }

  {
    const { hub, board, host, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm', kind: 'closest' })
    hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0 } })
    hub.handle(ada, answerAct(hub.state.round, 100))
    hub.handle(bo, answerAct(hub.state.round, 140))
    hub.dispatch({ a: 'settleAnswers', truth: 105 })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'closest')
  }

  {
    const { hub, board, host, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm', kind: 'order' })
    hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, ordering: { items: ['1', '2', '3', '4'] } } })
    hub.handle(ada, answerAct(hub.state.round, encodeOrder([1, 2, 3, 4])))
    hub.handle(bo, answerAct(hub.state.round, encodeOrder([2, 1, 4, 3])))
    hub.dispatch({ a: 'settleAnswers', truth: encodeOrder([1, 2, 3, 4]) })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'order')
  }

  {
    const { hub, board, host, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm', kind: 'link' })
    hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, cards: ['A', 'B', 'C'] } })
    hub.handle(ada, answerAct(hub.state.round, 'music'))
    hub.handle(bo, answerAct(hub.state.round, 'wrong'))
    hub.dispatch({ a: 'settleAnswers', truth: 1, accepted: ['music'], answer: 'Music' })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'link')
  }

  {
    const { hub, board, host, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm', kind: 'name' })
    hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, named: { total: 6, claims: [] } } })
    hub.state.round.named = { total: 6, claims: [{ item: 'Mercury', by: ada.playerId! }, { item: 'Venus', by: bo.playerId! }] }
    hub.dispatch({ a: 'settleAnswers', truth: 2, missed: ['Earth', 'Mars', 'Jupiter', 'Saturn'] })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'name')
  }

  {
    const { hub, board, host, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm', kind: 'pin' })
    hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0 } })
    hub.handle(ada, answerAct(hub.state.round, encodePin(16.8, -3.0)))
    hub.handle(bo, answerAct(hub.state.round, encodePin(40.0, -74.0)))
    hub.dispatch({ a: 'settleAnswers', truth: encodePin(16.7666, -3.0026), label: 'Timbuktu' })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'pin')
  }

  {
    const { hub, board, host, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm', kind: 'landslide' })
    hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, closesAt: Date.now() + 8000, statement: { text: 'Sky is blue', no: 1, total: 6 } } })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'landslide warn')
    hub.handle(host, { t: 'act', act: 'rocks', data: 0 })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'landslide rocks')
    hub.dispatch({ a: 'settleAnswers', truth: 0 })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'landslide result')
  }

  {
    const { hub, board, host, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm' })
    hub.handle(host, { t: 'act', act: 'revealAnswer', data: 'Paris' })
    hub.dispatch({ a: 'timeUp' })
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'buzz dead answer')
  }

  {
    const { hub, board, ada, bo, cy } = makeRoom()
    hub.dispatch({ a: 'arm' })
    hub.state.round.phase = 'LOCKED'
    hub.state.round.order = [{ playerId: ada.playerId!, name: 'Ada', at: Date.now(), deltaMs: 0 }]
    hub.state.round.total = 1
    assert.equal(hub.dispatch({ a: 'wrong', neg: 200 }).status, 'applied')
    assertBoardPhoneParity(hub, board, [ada, bo, cy], 'buzz rebound armed')
    hub.state.round.phase = 'LOCKED'
    hub.state.round.order = [{ playerId: bo.playerId!, name: 'Bo', at: Date.now(), deltaMs: 0 }]
    hub.state.round.total = 1
    assert.equal(planMoment(hub.viewFor(board)), null, 'rebound lock clears penalty plan on board')
    for (const p of [ada, bo, cy]) {
      assert.equal(planMoment(hub.viewFor(p)), null, `rebound lock clears penalty plan on phone ${p.playerId}`)
    }
  }
})

test('spoken verdicts emit type cues, delay award and pours by spokenMs, and subtract award in scoresBeforeReveal', () => {
  const s = newState()
  s.players = [{ id: 'a', name: 'Ada', hue: 0, connected: true }]
  s.scores = { a: 400 }
  const transcript = 'the capital of france is paris'
  const parts = chunks(transcript)
  const spokenMs = spokenSettleMs(transcript)
  Object.assign(s.round, {
    questionId: 'q1',
    attemptId: 'att1',
    phase: 'IDLE' as const,
    settledAt: 5000,
    spoken: { name: 'Ada', transcript, hit: true },
    award: { name: 'Ada', playerId: 'a', points: 200 },
  })
  const plan = planMoment(s)!
  const types = plan.cues.filter((c) => c.cue === 'type')
  assert.equal(types.length, parts.length)
  assert.deepEqual(types.map((c) => c.offsetMs), parts.map((_, i) => (i + 1) * TUNE['--type-chunk']))
  const award = plan.cues.find((c) => c.cue === 'award')!
  assert.equal(award.offsetMs, spokenMs)
  const pour = plan.cues.find((c) => semanticOf(c.cue) === 'points')!
  assert.equal(pour.offsetMs, spokenMs + AWARD_POURS_MS)
  assert.equal(plan.milestones.lightAtMs, spokenMs)
  assert.equal(plan.milestones.answerAtMs, spokenMs + VERDICT_NOTE_MS)
  assert.equal(plan.milestones.doneAtMs, spokenMs + AWARD_POURS_MS)
  assert.deepEqual(scoresBeforeReveal(s), { a: 200 })
})

test('team mode aggregates reveal point pours by scoreKey and scoreless mode emits no pours', () => {
  const s = newState()
  s.grouping = 'teams'
  s.teams = [
    { id: 'red', name: 'Red', color: 'red' },
    { id: 'blue', name: 'Blue', color: 'blue' },
  ]
  s.players = [
    { id: 'a', name: 'Ada', teamId: 'red', hue: 0, connected: true },
    { id: 'b', name: 'Bo', teamId: 'red', hue: 1, connected: true },
    { id: 'c', name: 'Cy', teamId: 'blue', hue: 2, connected: true },
  ]
  Object.assign(s.round, {
    questionId: 'q1',
    attemptId: 'att1',
    kind: 'choice' as const,
    choices: ['A', 'B'],
    truth: 0,
    settledAt: 1000,
    answers: { a: 0, b: 0, c: 0 },
    paid: { a: 200, b: 200, c: 200 },
  })
  const teamPlan = planMoment(s)!
  const pours = teamPlan.cues.filter((c) => semanticOf(c.cue) === 'points')
  assert.equal(pours.length, 2, 'two teammates on Red aggregate into one pour, plus one for Blue')
  assert.equal(pours[0]!.cue, 'points-pour-heavy-1', 'Red team gained 400 vs Blue 200')

  const buzzer: State = {
    ...s,
    game: { id: 'buzzer', options: {}, moduleState: {} },
    games: [{ id: 'buzzer', name: 'Pure buzzer', options: [], scoreless: true }],
  }
  const buzzerPours = planMoment(buzzer)!.cues.filter((c) => semanticOf(c.cue) === 'points')
  assert.equal(buzzerPours.length, 0)
})

test('revealTimes agrees with planMoment milestones across every everyoneAnswers kind', () => {
  const s = newState()
  s.players = [{ id: 'a', name: 'Ada', hue: 0, connected: true }]
  Object.assign(s.round, {
    questionId: 'q1',
    attemptId: 'att1',
    kind: 'choice' as const,
    choices: ['A', 'B', 'C', 'D'],
    truth: 0,
    settledAt: 2000,
    answers: { a: 0 },
    paid: { a: 200 },
  })
  const plan = planMoment(s)!
  const times = revealTimes(s.round)!
  assert.deepEqual(times, { lightAt: plan.milestones.lightAtMs, doneAt: plan.milestones.doneAtMs })
})

test('finale schedules podium steps and fanfare with correct rates and skips missing places', () => {
  const s = newState()
  s.players = [
    { id: 'a', name: 'Ada', hue: 0, connected: true },
    { id: 'b', name: 'Bo', hue: 1, connected: true },
    { id: 'c', name: 'Cy', hue: 2, connected: true },
  ]
  s.scores = { a: 500, b: 300, c: 100 }
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 1 }], at: 1, done: 0, spentAt: 8000 }
  const plan = planMoment(s)!
  assert.equal(plan.kind, 'finale')
  assert.equal(plan.originMs, 8000)
  assert.deepEqual(plan.cues.map((c) => [c.cue, c.offsetMs]), [
    ['podium', 2400],
    ['podium', 5000],
    ['fanfare', 7600],
  ])
  assert.equal(plan.cues[0]!.rateScale, 1)
  assert.ok(Math.abs(plan.cues[1]!.rateScale! - 2 ** (2 / 12)) < 0.001)
})

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.002, `${a} is not ${b}`)
const cueNames = (cues: { cue: string }[]) => cues.map((c) => c.cue)

test('joins climb the pentatonic by rate, arrivals ignore existing players, and ticks scale cleanly', () => {
  ;[1, 1.122, 1.26, 1.498, 1.682, 2].forEach((rate, n) => near(joinRate(n), rate))
  near(joinRate(6), 1)
  near(joinRate(13), 1.122)

  assert.deepEqual(arrivals(null, ['ada', 'bo']), [])
  assert.deepEqual(arrivals(new Set(['ada']), ['ada', 'bo', 'cy']), ['bo', 'cy'])
  assert.deepEqual(arrivals(new Set(['ada', 'bo']), ['ada', 'bo']), [])

  assert.equal(tickCue(11), null)
  assert.deepEqual([10, 4].map(tickCue), ['tick', 'tick'])
  assert.deepEqual([3, 2, 1].map(tickCue), ['tick-last', 'tick-last', 'tick-last'])
  assert.equal(tickCue(0), 'time-up')
  const gains = [10, 9, 8, 7, 6, 5, 4, 3].map(tickGain)
  assert.ok(gains.every((g, i) => i === 0 || g > gains[i - 1]!))
  assert.deepEqual([3, 2, 1, 0].map(tickGain), [1, 1, 1, 1])

  assert.equal(nextTick(12_300), 12)
  assert.equal(tickCue(nextTick(12_300)), null)
  assert.equal(nextTick(6_500), 6)
  assert.equal(nextTick(6_000), 6)
  assert.equal(nextTick(400), 0)
  assert.equal(nextTick(-30), -1)

  assert.equal(finaleCue(null, 5, 1), null)
  assert.equal(finaleCue({ key: 5, step: 'build' }, 5, 'build'), null)
  assert.deepEqual(finaleCue({ key: 5, step: 'build' }, 5, 3), { cue: 'podium', rateScale: 1 })
  near(finaleCue({ key: 5, step: 3 }, 5, 2)!.rateScale, 1.122)
  assert.equal(finaleCue({ key: 5, step: 2 }, 5, 1)?.cue, 'fanfare')
  assert.equal(finaleCue({ key: 4, step: 2 }, 5, 1), null)
})

test('per-format reveal schedules preserve cue order, crowds, duel seating, pours, scores, landslide, and pins', () => {
  assert.deepEqual(cueNames(choiceRevealCues(3, 2)), ['choice-out-3', 'choice-out-2', 'choice-out-1', 'choice-lit', 'choice-won'])
  assert.deepEqual(cueNames(choiceRevealCues(1, 0)), ['choice-out-1', 'choice-lit', 'choice-none'])
  assert.deepEqual(cueNames(choiceRevealCues(5, 1)).slice(0, 2), ['choice-out-5', 'choice-out-4'])

  const won = closestRevealCues(8, true)
  assert.deepEqual(cueNames(won), [...Array(8).fill('closest-guess'), 'closest-truth', 'closest-won'])
  assert.equal(won[0]!.offsetMs, 231)
  for (let i = 1; i < 8; i++) assert.ok(won[i]!.rateScale! >= won[i - 1]!.rateScale!)
  const crowd = closestRevealCues(20, true).filter((c) => c.cue === 'closest-guess')
  assert.equal(crowd.length, 12)
  assert.equal(crowd.at(-1)!.offsetMs, 19 * 90 + 231)
  assert.deepEqual(cueNames(closestRevealCues(0, false)), ['closest-truth', 'closest-none'])

  const steps = [[3], [2], [0, 1]]
  assert.deepEqual(cueNames(orderRevealCues(steps, [5, 2, 2], true, true)), ['order-turn', 'order-place-4', 'order-turn', 'order-place-3', 'order-turn', 'order-turn', 'order-place-1', 'order-place-2', 'order-row'])
  const nearOrder = cueNames(orderRevealCues(steps, [2, 0, 0], false, true))
  assert.deepEqual([nearOrder.filter((c) => c === 'order-lost').length, nearOrder[3], nearOrder.at(-1)], [1, 'order-lost', 'order-near'])
  assert.equal(cueNames(orderRevealCues(steps, [0, 0, 0], false, false)).at(-1), 'order-none')

  assert.deepEqual(cueNames(linkRevealCues(2, 1)), ['link-lands'])
  assert.deepEqual(cueNames(linkRevealCues(0, 3)), ['link-bare', 'link-none'])

  const said = ['a', 'b', 'a', 'a', 'a', 'b']
  assert.deepEqual(said.map((_, i) => nameClaimCue(said.slice(0, i + 1)).at(-1)), ['1', '2', '1', '2', '3', '2'])
  assert.deepEqual([nameRevealCues(3, 4), nameRevealCues(3, 3), nameRevealCues(3, 0), nameRevealCues(0, 9)].map(cueNames), [['name-missed', 'name-won'], ['name-won'], ['name-full'], ['name-missed', 'answer-home', 'choice-none']])

  const base = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b'], in: false }], missed: [] }
  const next = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b', 'c'], in: false }], missed: [] }
  assert.deepEqual(duelCues(undefined, base), [])
  assert.deepEqual(duelCues(base, base), [])
  assert.equal(duelCues(base, next)[0]?.cue, 'score-tick')
  const seated = { ...next, seated: ['a', 'b'] as [string, string] }
  assert.deepEqual(duelCues(next, seated), [{ cue: 'duel-lights' }, { cue: 'duel-versus', offsetMs: 520 }])
  assert.deepEqual(duelCues(seated, seated), [])

  assert.deepEqual(pourCues([0, -50]), [])
  assert.deepEqual(pourCues([200], 160), [{ cue: 'points-pour-1', offsetMs: 160, rateScale: 1, gain: 1 }])
  assert.deepEqual(pourCues([200, 200, 200]).map((c) => [c.cue, c.offsetMs, c.gain]), [['points-pour-1', 0, 1], ['points-pour-2', 48, 1], ['points-pour-3', 96, 1]])
  assert.deepEqual(pourCues([800, 300, 100]).map((c) => c.cue), ['points-pour-heavy-1', 'points-pour-2', 'points-pour-light-3'])
  const pourCrowd = pourCues(Array(12).fill(100))
  assert.equal(new Set(pourCrowd.map((c) => `${c.cue}@${c.rateScale}`)).size, 12)
  assert.ok(pourCrowd.at(-1)!.offsetMs! <= 251)

  const rows = (pairs: [before: number, after: number][]) => pairs.map(([before, after], i) => ({ key: `p${i}`, name: `P${i}`, before, after, gain: after - before, placeBefore: 1, placeAfter: 1, moved: 0 }))
  const leader = { kind: 'leader' as const, names: ['P1'], keys: ['p1'] }
  const at = (cues: ReturnType<typeof scoresCues>) => cues.filter((c) => !c.cue.startsWith('points-')).map((c) => [c.cue, c.offsetMs])
  assert.deepEqual(at(scoresCues({ lead: 0, rows: rows([[600, 600], [400, 1100], [100, 800], [0, 700]]), call: leader }, 300)), [['scores-open', 0], ['scores-step-3', 700], ['scores-step-2', 1200], ['scores-step-1', 1700], ['scores-rise', 2600], ['scores-leader', 4200]])
  assert.deepEqual(at(scoresCues({ lead: 700, rows: rows([[600, 900]]), call: { kind: 'state', text: '' } }, 300)), [['scores-open', 700], ['scores-step-1', 1400], ['scores-lift', 2200], ['scores-settle', 2900]])
  assert.deepEqual(at(scoresCues({ lead: 700, rows: rows([[600, 600]]), call: { kind: 'result', winners: [], keys: [] } }, 300)), [['scores-open', 700], ['scores-lift', 1000], ['scores-settle', 1700]])
  const lost = scoresCues({ lead: 0, rows: rows([[600, 500], [100, 400]]), call: leader }, 300)
  assert.deepEqual(lost.filter((c) => /pour/.test(c.cue)).length, 1)
  assert.deepEqual(lost.filter((c) => /step/.test(c.cue)).map((c) => c.rateScale ?? 1), [1, 0.5])
  const gaps = (cues: ReturnType<typeof scoresCues>) => Math.max(...at(cues).slice(1).map(([, t], i) => (t as number) - (at(cues)[i]![1] as number)))
  assert.ok(gaps(scoresCues({ lead: 0, rows: rows(Array.from({ length: 12 }, (_, i) => [0, 1200 - i * 100])), call: leader }, 300)) <= 1600)

  const climbers = (sides: [side: number, from: number, ledge: number][]) =>
    sides.map(([side, from, ledge], i) => ({ id: `p${i}`, name: `P${i}`, side, from, ledge }))
  assert.deepEqual(landslideCues({ at: 0, climbers: climbers([[0, 0, 0]]), closesAt: 8000 }), [{ cue: 'rumble', offsetMs: 5000 }])
  assert.deepEqual(landslideCues({ at: 2, climbers: climbers([[0, 1, 2], [1, 1, 0]]), rocks: 0 }).map((c) => c.cue), ['rockfall', 'landslide-yelp-1', 'landslide-stamp', 'landslide-scramble'])
  assert.deepEqual(landslideCues({ at: 3, climbers: climbers([[0, 1, 2], [1, 1, 0], [1, 2, 1], [1, 1, 0], [1, 0, 0]]), rocks: 0 }).map((c) => c.cue), ['rockfall', 'landslide-chorus', 'landslide-stamp', 'landslide-scramble'])
  assert.deepEqual(landslideCues({ at: 3, climbers: climbers([[0, 5, 6], [1, 2, 1]]), rocks: 0, left: 2 }).map((c) => c.cue), ['rockfall', 'landslide-yelp-2', 'landslide-stamp', 'landslide-split', 'landslide-whoop'])
  assert.deepEqual(landslideCues({ at: 0, climbers: climbers([[0, 6, 6], [1, 2, 2]]), result: 'P0 +75', swept: true }).map((c) => c.cue), ['landslide-split', 'landslide-slide', 'landslide-chorus', 'landslide-whoop'])

  const km = [120, 130, 140, 900, 5200]
  const times = pinRevealTimes(km)
  const pinCues = pinRevealCues(km)
  const pinAt = (name: RegExp) => pinCues.filter((c) => name.test(c.cue)).map((c) => c.offsetMs ?? 0)
  assert.deepEqual(pinAt(/^pin-drop$/), times.dropsAt)
  assert.deepEqual(pinAt(/^pin-truth$/), [times.truthAt])
  const catches = pinAt(/^pin-catch/)
  assert.equal(catches.length, 4)
  assert.ok(catches.every((ms, i) => i === 0 || ms - catches[i - 1]! >= 150))
  assert.deepEqual(pinRevealCues([]).filter((c) => c.cue === 'pin-drop'), [])
})
