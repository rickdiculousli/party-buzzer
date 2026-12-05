import test from 'node:test'
import assert from 'node:assert/strict'
import { matchPlace, waitingLine, watching } from './match-words.ts'
import { newState } from '../server/state.ts'
import type { MinigameState } from '../shared/protocol.ts'

function room(minigame: Partial<MinigameState> = {}) {
  const state = newState()
  state.players = ['a', 'b', 'c', 'd'].map((id, hue) => ({ id, name: id, connected: true, hue: hue + 1 }))
  state.minigame = {
    id: 'bow', matchId: 'm', phase: 'ready', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b', 'c'],
    lobby: { teams: {}, volunteers: [], ready: ['b'] }, ...minigame,
  }
  return state
}

test('the waiting line follows autoplay, the Ready tap and the count', () => {
  const state = room()
  assert.equal(waitingLine(state, 'a', 0), 'The host starts the match')
  state.autoplay.on = true
  assert.equal(waitingLine(state, 'a', 0), 'Tap Ready when you are set')
  assert.equal(waitingLine(state, 'b', 0), 'Waiting for the others')
  const counting = room({ phase: 'countdown', startsAt: 3_000 })
  assert.equal(waitingLine(counting, 'a', 0), 'Starts in 3')
  assert.equal(waitingLine(counting, 'a', 2_001), 'Starts in 1')
  assert.equal(waitingLine(counting, 'a', 4_000), 'Starts in 0')
  assert.equal(waitingLine(room({ phase: 'playing' }), 'a', 0), null)
})

test('a phone watches when its frame says so or it is outside a match that has started', () => {
  assert.equal(watching(room(), 'd', null), false)
  assert.equal(watching(room({ phase: 'playing' }), 'd', null), true)
  assert.equal(watching(room({ phase: 'playing' }), 'a', null), false)
  assert.equal(watching(room(), 'a', { id: 'bow', matchId: 'm', tick: 0, serverTime: 0, role: 'spectator' }), true)
  assert.equal(watching(room(), 'a', { id: 'bow', matchId: 'old', tick: 0, serverTime: 0, role: 'spectator' }), false)
})

test('places share the better rank on a tie and count crews, not crew mates', () => {
  const bow = room({ phase: 'results', results: [{ playerId: 'a', points: 90, shots: 1 }, { playerId: 'b', points: 50, shots: 1 }, { playerId: 'c', points: 50, shots: 1 }] })
  assert.deepEqual(matchPlace(bow, 'a'), { place: 1, of: 3 })
  assert.deepEqual(matchPlace(bow, 'c'), { place: 2, of: 3 })
  assert.equal(matchPlace(bow, 'd'), null)
  const tank = room({
    id: 'tank', phase: 'results',
    crews: [{ id: 'x', driver: 'a', gunner: 'b' }, { id: 'y', driver: 'c', gunner: 'c' }, { id: 'z', driver: 'd', gunner: 'd' }],
    results: [{ playerId: 'c', points: 120, shots: 1 }, { playerId: 'a', points: 80, shots: 1 }, { playerId: 'b', points: 80, shots: 1 }, { playerId: 'd', points: 10, shots: 1 }],
  })
  assert.deepEqual(matchPlace(tank, 'a'), { place: 2, of: 3 })
  assert.deepEqual(matchPlace(tank, 'b'), { place: 2, of: 3 })
  assert.deepEqual(matchPlace(tank, 'd'), { place: 3, of: 3 })
})
