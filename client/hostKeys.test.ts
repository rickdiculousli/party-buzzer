import test from 'node:test'
import assert from 'node:assert/strict'
import { KEYS, keyHit, capFor, shiftAlone, type KeyContext } from './hostKeys.ts'
import { goOf } from '../shared/go.ts'
import { room } from '../shared/fixtures.ts'
import type { State } from '../shared/protocol.ts'

const ctx: KeyContext = { online: true, panel: null, asleep: false, repeat: false, reading: null, muted: false, undoOff: false }
const judging = () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 't', phase: 'LOCKED', armedAt: 5000, played: true, order: [{ playerId: 'a', name: 'Ada', at: 5100, deltaMs: 0 }] }
  return s
}
const hit = (s: State, key: string, more: Partial<KeyContext> = {}) => keyHit(key, goOf(s), { ...ctx, ...more })

test('keys: judging puts Correct on Space and C, Wrong on W and Shift, no penalty on X, no verdict on N', () => {
  const s = judging()
  assert.deepEqual(hit(s, ' '), { send: { t: 'host', action: { a: 'correct' } } })
  assert.deepEqual(hit(s, 'c'), { send: { t: 'host', action: { a: 'correct' } } })
  assert.deepEqual(hit(s, 'w'), { send: { t: 'host', action: { a: 'wrong', neg: 200 } } })
  assert.deepEqual(hit(s, 'shift'), hit(s, 'w'))
  assert.deepEqual(hit(s, 'x'), { send: { t: 'host', action: { a: 'wrong', neg: 0 } } })
  assert.deepEqual(hit(s, 'n'), { send: { t: 'host', action: { a: 'next' } } })
  assert.equal(hit(s, 'r'), null)
})

test('keys: Space, N and every scoring key sleep after the go or the floor changes; Z and M do not', () => {
  const s = judging()
  for (const key of [' ', 'n', 'c', 'w', 'x', 'shift']) assert.equal(hit(s, key, { asleep: true }), null, `${key} sleeps`)
  assert.ok(hit(s, 'z', { asleep: true }))
  assert.ok(hit(s, 'm', { asleep: true }))
  const held = judging()
  held.round.held = true
  held.round.order = []
  held.round.award = { name: 'Ada', points: -200, penalty: true }
  assert.ok(hit(held, 'r', { asleep: true }), 'R opens the rebound at once')
})

test('keys: after a verdict Space and N move on and R redoes', () => {
  const s = judging()
  s.round.phase = 'IDLE'
  s.round.award = { name: 'Ada', points: 200 }
  assert.deepEqual(hit(s, ' '), { send: { t: 'host', action: { a: 'next' } } })
  assert.deepEqual(hit(s, 'n'), hit(s, ' '))
  assert.deepEqual(hit(s, 'r'), { send: { t: 'host', action: { a: 'arm' } } })
  assert.equal(hit(s, 'c'), null)
})

test('keys: the hold has no go, R opens the rebound, and N names why time up is refused', () => {
  const s = judging()
  s.round.held = true
  s.round.order = []
  s.round.award = { name: 'Ada', points: -200, penalty: true }
  assert.equal(hit(s, ' '), null)
  assert.deepEqual(hit(s, 'r'), { send: { t: 'host', action: { a: 'rebound' } } })
  assert.deepEqual(hit(s, 'n'), { refused: 'not-open' })
})

test('keys: a refused go sends nothing and names its reason', () => {
  const s = room()
  s.minigame = { id: 'ink', matchId: 'm', phase: 'ready', options: { durationSec: 30, seed: 1 }, participants: [], lobby: { teams: {}, volunteers: [], ready: [] } }
  assert.equal(goOf(s).primary?.refusal, 'unpicked')
  assert.deepEqual(hit(s, ' '), { refused: 'unpicked' })
})

test('keys: a panel leaves only Z, M, Esc, G and L', () => {
  const s = judging()
  const live = Object.keys(KEYS).filter((key) => hit(s, key, { panel: 'games', reading: 'on' }) !== null)
  assert.deepEqual(live.sort(), ['escape', 'g', 'l', 'm', 'z'])
  assert.equal(hit(s, ' ', { panel: 'games' }), null)
  assert.equal(hit(s, 'w', { panel: 'games' }), null)
  assert.deepEqual(hit(s, 'escape', { panel: 'games' }), { panel: null })
  assert.deepEqual(hit(s, 'g', { panel: 'games' }), { panel: null })
  assert.deepEqual(hit(s, 'l', { panel: 'games' }), { panel: 'players' })
  assert.deepEqual(hit(s, 'z', { panel: 'games' }), { send: { t: 'host', action: { a: 'undo' } } })
  assert.equal(hit(s, 'escape'), null)
})

test('keys: offline, repeats and a running match turn keys off', () => {
  const s = judging()
  assert.equal(hit(s, ' ', { online: false }), null)
  assert.equal(hit(s, 'z', { online: false }), null)
  assert.deepEqual(hit(s, 'g', { online: false }), { panel: 'games' })
  assert.deepEqual(hit(s, 'escape', { online: false, panel: 'games' }), { panel: null })
  assert.equal(hit(s, 'z', { repeat: true }), null)
  assert.equal(hit(s, 'm', { repeat: true }), null)
  assert.equal(hit(s, 'z', { undoOff: true }), null)
  assert.deepEqual(hit(s, 'm', { muted: true }), { send: { t: 'act', act: 'sound', data: { muted: false } } })
})

test('keys: P pauses and resumes the reader only while it runs', () => {
  const s = room()
  assert.equal(hit(s, 'p'), null)
  assert.deepEqual(hit(s, 'p', { reading: 'on' }), { send: { t: 'act', act: 'pauseRead' } })
  assert.deepEqual(hit(s, 'p', { reading: 'paused' }), { send: { t: 'act', act: 'resumeRead' } })
})

test('keys: a button shows the key that reaches it', () => {
  const s = judging()
  const m = goOf(s)
  assert.deepEqual(m.also.map((step) => capFor(step, m)), ['W', 'X', 'N'])
})

test('keys: Shift counts only when pressed and released alone within a second', () => {
  const tap = (...evs: ['down' | 'other' | 'up', number][]) => evs.reduce((h, [ev, at]) => shiftAlone(h.heldAt, ev, at), { heldAt: null as number | null, fire: false })
  assert.equal(tap(['down', 0], ['up', 120]).fire, true)
  assert.equal(tap(['down', 0], ['down', 500], ['up', 900]).fire, true)
  assert.equal(tap(['down', 0], ['other', 50], ['up', 120]).fire, false)
  assert.equal(tap(['down', 0], ['up', 1400]).fire, false)
  assert.equal(tap(['up', 10]).fire, false)
})
