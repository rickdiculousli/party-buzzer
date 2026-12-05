import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MinigameFrame, MinigamePhase, State } from '../shared/protocol.ts'
import { bowLeader, bowLight } from './bow-board.ts'

const archer = (id: string, score: number) => ({ id, score, origin: { x: 0, y: 850 }, aim: { angle: 0, tension: 0 }, reloadUntilMs: 0, hits: 0, misses: 0 })

test('the leader is the one archer strictly ahead with points', () => {
  assert.equal(bowLeader([]), null)
  assert.equal(bowLeader([archer('a', 0), archer('b', 0)]), null)
  assert.equal(bowLeader([archer('a', 10), archer('b', 0)]), 'a')
  assert.equal(bowLeader([archer('a', 20), archer('b', 30), archer('c', 10)]), 'b')
  assert.equal(bowLeader([archer('a', 20), archer('b', 20), archer('c', 10)]), null)
  assert.equal(bowLeader([archer('a', 20), archer('b', 20), archer('c', 30)]), 'c')
  assert.equal(bowLeader([archer('a', 30), archer('b', 20), archer('c', 30)]), null)
})

test('the light follows the match from ready to results', () => {
  const endsAt = 60_000
  const room = (phase: MinigamePhase) => ({
    grouping: 'solo',
    teams: [],
    players: [{ id: 'a', name: 'Ada', hue: 3, connected: true }, { id: 'b', name: 'Bo', hue: 5, connected: true }],
    minigame: { id: 'bow', matchId: 'm1', phase, endsAt },
  }) as unknown as State
  const frame = (a: number, b: number, matchId = 'm1') => ({
    id: 'bow', role: 'board', matchId, tick: 1, serverTime: 0,
    field: { width: 1600, height: 900 }, targets: [], arrows: [], players: [archer('a', a), archer('b', b)],
  }) as MinigameFrame
  const playing = room('playing')

  assert.deepEqual(bowLight(room('ready'), null, 0), { light: 'house' })
  assert.deepEqual(bowLight(room('countdown'), null, 0), { light: 'standby' })
  assert.deepEqual(bowLight(playing, frame(0, 0), 10_000), { light: 'standby', until: 55_000 })
  assert.deepEqual(bowLight(playing, frame(10, 10), 10_000), { light: 'standby', until: 55_000 })
  assert.deepEqual(bowLight(playing, frame(10, 20), 10_000), { light: 'spot', color: 'var(--id-5)', until: 55_000 })
  assert.deepEqual(bowLight(playing, frame(10, 20, 'old'), 10_000), { light: 'standby', until: 55_000 })
  assert.deepEqual(bowLight(playing, frame(10, 20), 55_000), { light: 'clock', until: endsAt })
  assert.deepEqual(bowLight(playing, frame(10, 20), 59_999), { light: 'clock', until: endsAt })
  assert.deepEqual(bowLight(playing, frame(10, 20), 60_000), { light: 'standby' })
  assert.deepEqual(bowLight(room('results'), frame(10, 20), 61_000), { light: 'show' })
})
