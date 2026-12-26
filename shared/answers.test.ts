import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allAnswered } from './answers.ts'
import type { State } from './protocol.ts'

function room(): State {
  return {
    players: [
      { id: 'ada', name: 'Ada', connected: true },
      { id: 'bo', name: 'Bo', connected: true },
    ],
    effects: [],
    round: { questionId: 'q', attemptId: 'a', armedAt: 0, value: 200, phase: 'ARMED', order: [], total: 0, lockedOut: [], kind: 'closest' },
  } as unknown as State
}

test('everyone has answered once every connected picker has, and a dropped phone does not hold it open', () => {
  const s = room()
  s.round.answers = { ada: 10 }
  assert.equal(allAnswered(s), false)
  s.players[1].connected = false
  assert.equal(allAnswered(s), true, 'Bo left; Ada was the last one in')
  s.players[0].connected = false
  assert.equal(allAnswered(s), false, 'an empty room waits for the timer')
})

test('a climber whose phone drops off is still climbing', () => {
  const s = room()
  Object.assign(s.round, { kind: 'landslide', answers: { ada: 0, bo: 1 }, climb: { ledges: { ada: 6, bo: 2 } } })
  s.players[1].connected = false
  assert.equal(allAnswered(s), false, 'Ada is on the summit, Bo is only reloading')
})
