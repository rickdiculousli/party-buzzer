import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { Hub, type Conn } from './hub.ts'
import { applyHostAction, newState } from './state.ts'
import { gameSnapshot } from './snapshot.ts'
import { undoLabel, type UndoStep } from './undo.ts'
import { catalog } from './modes/index.ts'
import { buzz } from './e2e.ts'
import { ARM_DELAY_MS, COLLECT_MS, type HostAction, type State } from '../shared/protocol.ts'

function room(): State {
  const state = newState()
  state.games = catalog()
  state.players = [
    { id: 'b', name: 'Bea', hue: 1, connected: true },
    { id: 'm', name: 'Milo', hue: 2, connected: true },
    { id: 'r', name: 'Ruth', hue: 3, connected: true },
  ]
  state.scores = { b: 0, m: 0, r: 0 }
  return state
}

function lockOn(state: State, playerId: string, name: string): void {
  state.round = { ...state.round, questionId: 'q', attemptId: 'a', phase: 'LOCKED', armedAt: 1, order: [{ playerId, name, at: 1, deltaMs: 0 }], total: 1 }
}

function label(state: State, action: HostAction): string {
  const before = gameSnapshot(state)
  assert.equal(applyHostAction(state, action).status, 'applied', action.a)
  return undoLabel(action, before, state)
}

test('each undo step is named past tense, object, amount', () => {
  let s = room()
  lockOn(s, 'b', 'Bea')
  assert.equal(label(s, { a: 'correct' }), 'Correct · Bea +100')
  s = room()
  lockOn(s, 'm', 'Milo')
  assert.equal(label(s, { a: 'wrong', neg: 100 }), 'Wrong · Milo −100')
  s = room()
  lockOn(s, 'm', 'Milo')
  assert.equal(label(s, { a: 'wrong', neg: 0 }), 'Wrong · Milo')

  s = room()
  const cases: [HostAction, string][] = [
    [{ a: 'setValue', value: 300 }, 'Value 300'],
    [{ a: 'setScore', key: 'r', score: 200 }, 'Score · Ruth 200'],
    [{ a: 'rename', playerId: 'm', name: 'Mo' }, 'Renamed Milo to Mo'],
    [{ a: 'openDuel', rule: 'vote' }, 'Opened duel'],
    [{ a: 'closeDuel', playerIds: ['r', 'b'] }, 'Seated Ruth and Bea'],
    [{ a: 'cancelDuel' }, 'Cancelled duel'],
    [{ a: 'arm' }, 'Armed'],
    [{ a: 'resetRound' }, 'Reset the round'],
    [{ a: 'setGrouping', grouping: 'teams' }, 'Teams on'],
    [{ a: 'addTeam', name: 'Team 1', color: 'red' }, 'Added Team 1'],
    [{ a: 'setMirror', on: true }, 'Mirror on'],
    [{ a: 'setAutoplay', on: true, nextSec: 5, buzzSec: 10, reboundSec: 4, introSec: 12 }, 'Autoplay on'],
    [{ a: 'setAutoplay', on: true, nextSec: 7, buzzSec: 10, reboundSec: 4, introSec: 12 }, 'Changed autoplay times'],
    [{ a: 'setAnswerWindow', sec: 12 }, 'Answer window 12 s'],
    [{ a: 'setChoiceTime', sec: 30 }, 'Choice time 30 s'],
    [{ a: 'setRevealTime', sec: 8 }, 'Reveal time 8 s'],
    [{ a: 'setMode', id: 'quizbowl', options: {}, keepScores: true }, 'Mode · Quizbowl-lite'],
    [{ a: 'kick', playerId: 'b' }, 'Removed Bea'],
    [{ a: 'clearNight' }, 'Cleared night'],
  ]
  s.night = { facts: [{ at: 0 } as never] }
  for (const [action, want] of cases) assert.equal(label(s, action), want)
  const team = s.teams[0].id
  assert.equal(label(s, { a: 'assign', playerId: 'r', teamId: team }), 'Ruth to Team 1')
  assert.equal(label(s, { a: 'assign', playerId: 'r' }), 'Ruth off teams')
  assert.equal(label(s, { a: 'setGrouping', grouping: 'solo' }), 'Teams off')

  s = room()
  const blocks = [{ game: 'trivia', options: {}, count: 1 }, { game: 'quizbowl', options: {}, count: 1 }]
  assert.equal(label(s, { a: 'setSetlist', blocks }), 'Setlist edited')
  assert.equal(label(s, { a: 'setlistJump', at: 1 }), 'Skipped to block 2')
  assert.equal(label(s, { a: 'setlistJump', at: 2 }), 'Skipped to the finale')
  assert.equal(label(s, { a: 'clearSetlist' }), 'Cleared setlist')

  const snap = gameSnapshot(s)
  const named = (step: UndoStep) => undoLabel(step, snap, s)
  assert.equal(named({ a: 'prepareMinigame', id: 'tug', options: {} }), 'Opened Tug of war')
  assert.equal(named({ a: 'results', id: 'tug' }), 'Tug of war results')
  snap.minigame = { id: 'tug' } as State['minigame']
  assert.equal(named({ a: 'startMinigame' }), 'Started Tug of war')
  assert.equal(named({ a: 'cancelMinigame' }), 'Cancelled Tug of war')
  assert.equal(named({ a: 'closeMinigame' }), 'Closed Tug of war')
  assert.equal(named({ a: 'closeArrival', arrivalId: 'x' }), 'Continued')
  assert.equal(named({ a: 'next' }), 'Next question')
  snap.setlist = { blocks, at: 0, done: 0 }
  s.setlist = { blocks, at: 1, done: 0 }
  assert.equal(named({ a: 'next' }), 'Ended block 1 · Trivia', 'a Next that closed a block is named by the block, since the scores and the next title card stand on the screen')
  assert.equal(named({ a: 'closeMinigame' }), 'Ended block 1 · Trivia', 'and so is the close of a match that ended its block')
  assert.equal(named({ a: 'timeUp' }), 'Time up')
  assert.equal(named({ a: 'rebound' }), 'Reopened')
  assert.equal(named({ a: 'settleChoice', correct: 0 }), 'Settled the question')
})

function rig() {
  const state = room()
  const hub = new Hub(state)
  const host: Conn = { id: 'host', role: 'host', send() {} }
  const board: Conn = { id: 'board', role: 'board', send() {} }
  const phone: Conn = { id: 'phone', role: 'player', playerId: 'b', send() {} }
  for (const c of [host, board, phone]) hub.add(c)
  return { state, hub, desk: () => hub.viewFor(host).desk, board, phone }
}

test('a run of value steps is one undo step that names the latest value', () => {
  const { state, hub, desk } = rig()
  hub.dispatch({ a: 'setValue', value: 200 })
  hub.dispatch({ a: 'setValue', value: 300 })
  assert.deepEqual(desk()?.undo, ['Value 300'])
  hub.dispatch({ a: 'undo' })
  assert.equal(state.round.value, 100)
  assert.deepEqual(desk()?.undo, [])
})

test('a verdict, then value steps: two undos reach before the verdict', () => {
  const { state, hub, desk } = rig()
  lockOn(state, 'b', 'Bea')
  hub.dispatch({ a: 'correct' })
  hub.dispatch({ a: 'setValue', value: 200 })
  hub.dispatch({ a: 'setValue', value: 300 })
  assert.deepEqual(desk()?.undo, ['Value 300', 'Correct · Bea +100'])
  hub.dispatch({ a: 'undo' })
  assert.equal(state.round.value, 100)
  assert.equal(state.scores.b, 100)
  hub.dispatch({ a: 'undo' })
  assert.equal(state.scores.b, 0)
  assert.equal(state.round.phase, 'LOCKED')
})

test('renames of one player coalesce; another player or another kind starts a new step', () => {
  const { hub, desk } = rig()
  hub.dispatch({ a: 'rename', playerId: 'm', name: 'Mi' })
  hub.dispatch({ a: 'rename', playerId: 'm', name: 'Mo' })
  hub.dispatch({ a: 'rename', playerId: 'r', name: 'Ru' })
  hub.dispatch({ a: 'setScore', key: 'r', score: 200 })
  hub.dispatch({ a: 'setScore', key: 'r', score: 300 })
  assert.deepEqual(desk()?.undo, ['Score · Ru 300', 'Renamed Ruth to Ru', 'Renamed Milo to Mo'])
})

test('history keeps 20 steps', () => {
  const { state, hub } = rig()
  for (let i = 1; i <= 25; i++) hub.dispatch({ a: 'setMirror', on: i % 2 === 1 })
  let undone = 0
  while (hub.dispatch({ a: 'undo' }).status === 'applied') undone++
  assert.equal(undone, 20)
  assert.equal(state.mirrorFragments, true, 'back to the state after the fifth step')
})

test('only the host view carries the desk, newest first, three at most, and never the state', () => {
  const { state, hub, desk, board, phone } = rig()
  for (const on of [true, false, true, false]) hub.dispatch({ a: 'setMirror', on })
  hub.dispatch({ a: 'setValue', value: 200 })
  assert.deepEqual(desk()?.undo, ['Value 200', 'Mirror off', 'Mirror on'])
  assert.equal(hub.viewFor(board).desk, undefined)
  assert.equal(hub.viewFor(phone).desk, undefined)
  for (const conn of [board, phone]) assert.equal(JSON.stringify(hub.viewFor(conn)).includes('Mirror off'), false)
  assert.equal('desk' in state, false)
})

test('a buzz between two value steps keeps them apart: one undo takes back one click', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  try {
    const { state, hub, desk, phone } = rig()
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(ARM_DELAY_MS + 80)
    hub.dispatch({ a: 'setValue', value: 200 })
    buzz(hub, phone)
    mock.timers.tick(COLLECT_MS)
    hub.dispatch({ a: 'setValue', value: 300 })
    assert.deepEqual(desk()?.undo, ['Value 300', 'Value 200', 'Armed'])
    hub.dispatch({ a: 'undo' })
    assert.equal(state.round.value, 200)
    assert.deepEqual(state.round.order.map((b) => b.name), ['Bea'], 'the buzz stands')
  } finally {
    mock.timers.reset()
  }
})

test('autoplay on then off are two steps, and a refused or empty press leaves history alone', () => {
  const { state, hub, desk } = rig()
  hub.dispatch({ ...state.autoplay, a: 'setAutoplay', on: true })
  hub.dispatch({ ...state.autoplay, a: 'setAutoplay', on: false })
  assert.deepEqual(desk()?.undo, ['Autoplay off', 'Autoplay on'])
  assert.equal(desk()?.undoStep, 'setAutoplay')
  assert.notEqual(hub.dispatch({ a: 'correct' }).status, 'applied')
  assert.equal(hub.dispatch({ a: 'setAutoplay', ...state.autoplay }).status, 'unchanged')
  assert.deepEqual(desk()?.undo, ['Autoplay off', 'Autoplay on'])
})

test('a new step is told apart from the one before it even when the labels the desk sees read the same', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  try {
    const { state, hub, desk, phone } = rig()
    hub.dispatch({ a: 'setValue', value: 300 })
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(ARM_DELAY_MS + 80)
    hub.dispatch({ ...state.autoplay, a: 'setAutoplay', buzzSec: 7 })
    const before = desk()
    buzz(hub, phone)
    mock.timers.tick(COLLECT_MS)
    hub.dispatch({ ...state.autoplay, a: 'setAutoplay', buzzSec: 8 })
    assert.deepEqual([before?.undo, desk()?.undo], [['Changed autoplay times', 'Armed', 'Value 300'], ['Changed autoplay times', 'Changed autoplay times', 'Armed']])
    assert.notEqual(desk()?.undoId, before?.undoId)
  } finally {
    mock.timers.reset()
  }
})
