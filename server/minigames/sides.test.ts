import test from 'node:test'
import assert from 'node:assert/strict'
import { newState } from '../state.ts'
import { MinigameRuntime } from './runtime.ts'
import { tug } from './tug/definition.ts'
import { tank } from './tank/definition.ts'
import { poker } from './poker/definition.ts'
import { makeInk } from './ink/definition.ts'
import { CARDS } from './ink/fixtures.ts'
import { mulberry32 } from '../../shared/random.ts'
import type { MinigameLobby, Player, TankCrew } from '../../shared/protocol.ts'
import type { MinigameRoom } from './definition.ts'
import type { TugWorld } from './tug/world.ts'
import type { InkWorld } from './ink/types.ts'
import type { PokerWorld } from './poker/types.ts'

const players: Player[] = ['eve', 'ada', 'cy', 'bo', 'dan'].map((id, i) => ({ id, name: id, hue: i, connected: true }))
const room: MinigameRoom = { grouping: 'solo', players, teams: [], scores: { ada: 300, bo: 100 } }
const ids = players.map((p) => p.id).sort()
const lobby = (): MinigameLobby => ({ teams: { ada: 'sun', bo: 'sun', cy: 'moon', dan: 'moon' }, volunteers: [], ready: [] })
const options = { durationSec: 30, seed: 41, value: 100, stack: 1500, bigBlind: 20, levelMin: 10, shotSec: 30 }

test('tug: the sides at ready are the sides the match is created with', () => {
  const sides = tug.sides!(41, ids, options, lobby(), room)
  const world = tug.create(41, ids, options, lobby(), room).world as TugWorld
  assert.deepEqual(sides.map((s) => [s.name, s.color, s.members.map((m) => m.id)]), world.sides.map((s) => [s.name, s.color, s.members]))
})

test('tank: the crews at ready are the crews the match is created with, with roles', () => {
  for (const seed of [1, 41, 9_999]) {
    const sides = tank.sides!(seed, ids, options, lobby(), room)
    const { crews } = tank.create(seed, ids, options, lobby(), room) as { crews: TankCrew[] }
    assert.deepEqual(sides.map((s) => s.members), crews.map((c) => c.driver === c.gunner ? [{ id: c.driver }] : [{ id: c.driver, role: 'driver' }, { id: c.gunner, role: 'gunner' }]))
    assert.deepEqual(sides.map((s) => s.name), crews.map((_, i) => `Crew ${i + 1}`))
  }
})

test('ink: Sun and Moon at ready hold the players the match puts on each team, and the rest are picking', () => {
  const ink = makeInk(() => CARDS, mulberry32(3))
  ink.prepare?.()
  const sides = ink.sides!(41, ids, options, lobby(), room)
  const world = ink.create(41, ids, options, lobby(), room).world as InkWorld
  const team = (t: 'sun' | 'moon') => [world.roster[t].writer, ...world.roster[t].guessers].sort()
  assert.deepEqual(sides.map((s) => s.name), ['Sun', 'Moon', 'Picking a team'])
  assert.deepEqual(sides[0]!.members.map((m) => m.id).sort(), team('sun'))
  assert.deepEqual(sides[1]!.members.map((m) => m.id).sort(), team('moon'))
  assert.deepEqual(sides[2]!.members, [{ id: 'eve' }])
})

test('poker: the table at ready is in the seat order the match deals to', () => {
  const sides = poker.sides!(41, ids, options, lobby(), room)
  const world = poker.create(41, ids, options, lobby(), room).world as PokerWorld
  assert.deepEqual(sides, [{ id: 'table', name: 'Table', members: world.seats.map((s) => ({ id: s.player })) }])
})

test('the runtime keeps a ready match sides current and drops them when the match starts', () => {
  const state = newState()
  state.players = players.slice(0, 4).map((p) => ({ ...p }))
  const runtime = new MinigameRuntime(state, { now: () => 1_000, onState() {}, onFrame() {}, onAck() {}, onComplete() {} })
  runtime.host({ a: 'prepareMinigame', id: 'tug', options: { seed: 41 } })
  assert.deepEqual(state.minigame?.sides?.flatMap((s) => s.members.map((m) => m.id)).sort(), ['ada', 'bo', 'cy', 'eve'])
  state.players[0]!.connected = false
  runtime.refreshSides()
  assert.deepEqual(state.minigame?.sides?.flatMap((s) => s.members.map((m) => m.id)).sort(), ['ada', 'bo', 'cy'], 'a player who leaves drops out of the sides')
  runtime.host({ a: 'startMinigame' })
  assert.equal(state.minigame?.sides, undefined)
  runtime.refreshSides()
  assert.equal(state.minigame?.sides, undefined, 'a started match keeps no ready sides')
})
