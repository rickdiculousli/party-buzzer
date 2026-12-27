import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { buzz } from './e2e.ts'
import { planMoment } from '../shared/choreography.ts'
import { TUNE } from '../shared/tunables.ts'
import type { Role } from '../shared/protocol.ts'

function rig() {
  const state = newState()
  const hub = new Hub(state, { revealMs: 50, collectMs: 100 })
  const conn = (role: Role, name?: string): Conn => {
    const c: Conn = { id: Math.random().toString(36).slice(2), role, send: () => {} }
    hub.add(c)
    if (role === 'player') hub.handle(c, { t: 'hello', role: 'player', name: name ?? 'P' })
    return c
  }
  const host = conn('host')
  const ada = conn('player', 'Ada')
  const bo = conn('player', 'Bo')
  return { state, hub, host, ada, bo }
}

function withClock(fn: () => void): void {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 10_000 })
  try {
    fn()
  } finally {
    mock.timers.reset()
  }
}

test('autoplay timeUp and revealAnswer stamp settledAt and answerAt together so dead answer lands at dead-answer-at', () => {
  withClock(() => {
    const { state, hub, host } = rig()
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(500)
    hub.handle(host, { t: 'act', act: 'revealAnswer', data: 'Paris' })
    hub.dispatch({ a: 'timeUp' })
    assert.equal(state.round.settledAt, 10_500)
    assert.equal(state.round.answerAt, 10_500)
    const plan = planMoment(state)!
    assert.equal(plan.originMs, 10_500)
    assert.deepEqual(plan.cues.map((c) => [c.cue, c.offsetMs]), [['answer-home', TUNE['--dead-answer-at']]])
  })
})

test('manual two-step timeUp followed later by revealAnswer keeps distinct settledAt and answerAt and lands immediately', () => {
  withClock(() => {
    const { state, hub, host } = rig()
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(500)
    hub.dispatch({ a: 'timeUp' })
    assert.equal(state.round.settledAt, 10_500)
    assert.equal(state.round.answerAt, undefined)
    assert.equal(planMoment(state), null)
    mock.timers.tick(3000)
    hub.handle(host, { t: 'act', act: 'revealAnswer', data: 'Paris' })
    assert.equal(state.round.settledAt, 10_500)
    assert.equal(state.round.answerAt, 13_500)
    const plan = planMoment(state)!
    assert.equal(plan.originMs, 13_500)
    assert.deepEqual(plan.cues.map((c) => [c.cue, c.offsetMs]), [['answer-home', 0]])
  })
})

test('wrong stamps penaltyAt, rebound clears it, and later timeUp + revealAnswer has no stale penalty dwell', () => {
  withClock(() => {
    const { state, hub, host, ada } = rig()
    state.autoplay.on = true
    state.readingActive = true
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(400)
    buzz(hub, ada)
    mock.timers.tick(200)
    hub.dispatch({ a: 'wrong', neg: 100 })
    assert.equal(state.round.penaltyAt, 10_600)
    assert.equal(state.round.settledAt, undefined)
    assert.equal(planMoment(state)?.cues[0]?.cue, 'penalty')

    mock.timers.tick(1500)
    hub.dispatch({ a: 'rebound' })
    assert.equal(state.round.penaltyAt, undefined)
    assert.equal(state.round.settledAt, undefined)
    assert.equal(planMoment(state), null)

    mock.timers.tick(2000)
    hub.handle(host, { t: 'act', act: 'revealAnswer', data: 'Paris' })
    hub.dispatch({ a: 'timeUp' })
    assert.equal(state.round.penaltyAt, undefined)
    assert.equal(state.round.settledAt, 14_100)
    assert.equal(state.round.answerAt, 14_100)
    const plan = planMoment(state)!
    assert.equal(plan.originMs, 14_100)
    assert.deepEqual(plan.cues.map((c) => [c.cue, c.offsetMs]), [['answer-home', TUNE['--dead-answer-at']]])
  })
})

test('overrideCorrect while paused stamps pausedAt and resumeRoom shifts settledAt and answerAt to now', () => {
  withClock(() => {
    const { state, hub, ada } = rig()
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(400)
    buzz(hub, ada)
    mock.timers.tick(200)
    hub.dispatch({ a: 'wrong', neg: 100 })
    const wrongUndoId = hub.viewFor({ id: 'h', role: 'host', send: () => {} }).desk!.undoId!

    mock.timers.tick(500)
    hub.dispatch({ a: 'pause' })
    assert.equal(state.pausedAt, 11_100)

    mock.timers.tick(2000)
    const res = hub.dispatch({ a: 'overrideCorrect', undoId: wrongUndoId })
    assert.equal(res.status, 'applied')
    assert.equal(state.round.settledAt, 11_100)
    assert.equal(state.round.penaltyAt, undefined)

    mock.timers.tick(3000)
    hub.dispatch({ a: 'resume' })
    assert.equal(state.pausedAt, undefined)
    assert.equal(state.round.settledAt, 16_100)
    const plan = planMoment(state)!
    assert.equal(plan.originMs, 16_100)
    assert.equal(plan.cues[0]?.cue, 'award')
  })
})

test('pause during active penalty shifts penaltyAt and revealAnswer while paused shifts answerAt on resume', () => {
  withClock(() => {
    const { state, hub, host, ada } = rig()
    state.autoplay.on = true
    state.readingActive = true
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(400)
    buzz(hub, ada)
    mock.timers.tick(200)
    hub.dispatch({ a: 'wrong', neg: 100 })
    assert.equal(state.round.penaltyAt, 10_600)

    mock.timers.tick(400)
    hub.dispatch({ a: 'pause' })
    assert.equal(state.pausedAt, 11_000)

    mock.timers.tick(1000)
    hub.dispatch({ a: 'timeUp' })
    hub.handle(host, { t: 'act', act: 'revealAnswer', data: 'Paris' })
    assert.equal(state.round.settledAt, 11_000)
    assert.equal(state.round.answerAt, 11_000)

    mock.timers.tick(2000)
    hub.dispatch({ a: 'resume' })
    assert.equal(state.round.penaltyAt, 13_600)
    assert.equal(state.round.settledAt, 14_000)
    assert.equal(state.round.answerAt, 14_000)
  })
})
