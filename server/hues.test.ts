import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { flushSave, loadState, newState, saveState } from './state.ts'
import { HUE_ORDER, nextHue } from '../shared/hues.ts'

function room() {
  const state = newState()
  const hub = new Hub(state)
  const phone = (playerId?: string): Conn => {
    const conn: Conn = { id: Math.random().toString(36).slice(2), role: 'player', playerId, send: () => {} }
    hub.add(conn)
    return conn
  }
  const join = (name: string, playerId?: string) => {
    const conn = phone(playerId)
    hub.handle(conn, { t: 'hello', role: 'player', name, playerId })
    return conn
  }
  const hueOf = (name: string) => state.players.find((p) => p.name === name)!.hue
  return { state, hub, join, hueOf }
}

test('no two players share a hue while the room fits the ramp', () => {
  const { state, join } = room()
  for (let i = 0; i < HUE_ORDER.length; i++) join(`P${i}`)
  assert.deepEqual(state.players.map((p) => p.hue), HUE_ORDER)
})

test('past the ramp the least-used hue comes next, in ramp order', () => {
  const { state, join } = room()
  for (let i = 0; i < HUE_ORDER.length + 3; i++) join(`P${i}`)
  assert.deepEqual(state.players.slice(HUE_ORDER.length).map((p) => p.hue), HUE_ORDER.slice(0, 3))
  assert.equal(nextHue([7, 7, 9, 9, 8]), HUE_ORDER[3])
  assert.equal(nextHue([...HUE_ORDER, ...HUE_ORDER.filter((h) => h !== 2)]), 2)
})

test('a player keeps their hue through a dropped phone, a rejoin and others leaving', () => {
  const { state, hub, join, hueOf } = room()
  join('Ada')
  const bo = join('Bo')
  join('Cy')
  const before = [hueOf('Ada'), hueOf('Bo'), hueOf('Cy')]
  hub.remove(bo)
  join('Di')
  join('Bo', state.players.find((p) => p.name === 'Bo')!.id)
  hub.dispatch({ a: 'kick', playerId: state.players.find((p) => p.name === 'Ada')!.id })
  join('Eve')
  assert.deepEqual([hueOf('Bo'), hueOf('Cy')], before.slice(1))
  assert.equal(new Set(state.players.map((p) => p.hue)).size, state.players.length)
})

test('undoing a kick after someone took the freed hue gives the returning player a free one', () => {
  const { state, hub, join, hueOf } = room()
  join('Ada')
  join('Bo')
  hub.dispatch({ a: 'kick', playerId: state.players[0].id })
  join('Cy')
  assert.equal(hueOf('Cy'), HUE_ORDER[0], 'Cy took the hue Ada left')
  hub.dispatch({ a: 'undo' })
  assert.equal(hueOf('Cy'), HUE_ORDER[0], 'the live player keeps theirs')
  assert.equal(new Set(state.players.map((p) => p.hue)).size, 3)
})

test('a restart restores each hue, and a save from before hues fills them in ramp order', () => {
  const dir = mkdtempSync(join(tmpdir(), 'buzzer-hues-'))
  try {
    const path = join(dir, 'state.json')
    const { state, join: arrive } = room()
    for (const name of ['Ada', 'Bo', 'Cy']) arrive(name)
    state.players[1].hue = 4
    saveState(path, state)
    flushSave()
    assert.deepEqual(loadState(path).players.map((p) => p.hue), [HUE_ORDER[0], 4, HUE_ORDER[2]])

    const old = { version: 2, state: { players: ['Ada', 'Bo'].map((name) => ({ id: name, name })) } }
    writeFileSync(path, JSON.stringify(old))
    assert.deepEqual(loadState(path).players.map((p) => p.hue), HUE_ORDER.slice(0, 2))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
