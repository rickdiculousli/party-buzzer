import test from 'node:test'
import assert from 'node:assert/strict'
import { deskBoardOf } from './desk.ts'
import type { State } from './protocol.ts'
import { room } from './fixtures.ts'



const armed = (s: State) => {
  s.round = { ...s.round, questionId: 'q', attemptId: 't', phase: 'ARMED', armedAt: 5000, played: true }
}
const leader = { playerId: 'a', name: 'Ada', at: 5100, deltaMs: 0 }

const ROWS: [string, (s: State) => void, boolean, { label: string; light: string; countdown?: string | null; sub?: string }][] = [
  ['first run', () => {}, false, { label: 'Welcome', light: 'house', countdown: null }],
  ['lobby', (s) => { s.arrival = { kind: 'lobby', id: 'l', testedPlayerIds: [] } }, false, { label: 'Lobby', light: 'house' }],
  ['arm delay', armed, false, { label: 'Standing by', light: 'standby', countdown: 'Arm delay' }],
  ['buzzers open', (s) => { armed(s); s.round.closesAt = 9000 }, true, { label: 'Open', light: 'open', countdown: 'Buzzers close' }],
  ['judging', (s) => {
    armed(s)
    s.round.phase = 'LOCKED'
    s.round.order = [leader]
    s.round.judge = { until: 8000 }
  }, false, { label: 'Answering', light: 'spot', countdown: 'Answer window', sub: 'Ada' }],
  ['a miss held', (s) => {
    armed(s)
    s.round.phase = 'LOCKED'
    s.round.held = true
    s.round.award = { name: 'Ada', points: -200, penalty: true }
  }, false, { label: 'Hold', light: 'red', countdown: null }],
  ['award', (s) => {
    s.round = { ...s.round, questionId: 'q', armedAt: 5000, award: { name: 'Ada', points: 200 } }
  }, false, { label: 'Correct', light: 'gold', sub: 'Ada +200' }],
  ['choice picking', (s) => {
    armed(s)
    s.round.kind = 'choice'
    s.round.choices = ['x', 'y']
    s.round.closesAt = 9000
    s.round.picks = { a: 1 }
  }, false, { label: 'Picking', light: 'clock', countdown: 'Picking closes', sub: '1 of 1 picked' }],
  ['closest guessing', (s) => {
    armed(s)
    s.round.kind = 'closest'
    s.round.guessing = { closesAt: 9500 }
  }, false, { label: 'Guessing', light: 'clock', countdown: 'Guessing closes', sub: '0 of 1 guessed' }],
  ['duel vote', (s) => { s.duel = { rule: 'vote', pool: [], missed: [] } }, false, { label: 'Duel vote', light: 'house' }],
  ['match playing', (s) => {
    s.minigame = { id: 'tug', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a'], startsAt: 1000, endsAt: 31000 }
  }, false, { label: 'Playing', light: 'standby', countdown: 'Match ends' }],
  ['match countdown', (s) => {
    s.minigame = { id: 'bow', matchId: 'm', phase: 'countdown', options: { durationSec: 30, seed: 1 }, participants: ['a'], startsAt: 1000 }
  }, false, { label: 'Starting', light: 'standby', countdown: 'Match starts' }],
]

for (const [name, set, open, want] of ROWS) {
  test(`desk board: ${name}`, () => {
    const s = room()
    set(s)
    const d = deskBoardOf(s, open)
    assert.equal(d.label, want.label)
    assert.equal(d.light, want.light)
    if (want.countdown !== undefined) assert.equal(d.countdown?.label ?? null, want.countdown)
    if (want.sub !== undefined) assert.equal(d.sub, want.sub)
    assert.deepEqual(d.players, { connected: 1, total: 2 })
  })
}

test('desk board: the question splits at what the room has heard, and the answer is tagged until it is up', () => {
  const s = room()
  armed(s)
  s.desk = { undo: [], question: { pack: 'p', index: 2, total: 8, fragments: ['One two.', 'Three four.'], read: 2, now: true, answer: 'Gold' } }
  s.round.fragments = ['One two.', 'Thr']
  s.round.spoken = { name: 'Ada', transcript: 'gold', hit: true }
  const d = deskBoardOf(s, false)
  assert.equal(d.question?.read, 'One two. Thr')
  assert.equal(d.question?.unread, 'ee four.')
  assert.equal(d.question?.onBoard, false)
  assert.equal(d.question?.position, 'Question 3 of 8')
  assert.deepEqual(d.heard, { name: 'Ada', transcript: 'gold', hit: true })
  s.round.answer = 'Gold'
  assert.equal(deskBoardOf(s, false).question?.onBoard, true)
})

test('desk board: an upcoming question is all unread', () => {
  const s = room()
  s.desk = { undo: [], question: { pack: 'p', index: 0, total: 3, fragments: ['A b.'], read: 0, now: false, answer: '12', kind: 'closest', truth: 12, unit: 'eggs' } }
  s.round.fragments = ['stale']
  const q = deskBoardOf(s, false).question
  assert.equal(q?.read, '')
  assert.equal(q?.unread, 'A b.')
  assert.equal(q?.answer, '12 eggs')
  assert.equal(q?.position, 'Up next 1 of 3')
})
