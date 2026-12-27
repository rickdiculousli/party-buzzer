import test from 'node:test'
import assert from 'node:assert/strict'
import { Hub, type Conn } from '../server/hub.ts'
import { newState } from '../server/state.ts'
import { answerAct } from '../shared/answers.ts'
import { AWARD_POURS_MS, planMoment, revealTimes, semanticOf, VERDICT_NOTE_MS } from './choreography.ts'
import { encodeOrder } from './order.ts'
import { encodePin } from './pin.ts'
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
