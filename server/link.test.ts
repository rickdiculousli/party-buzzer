import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { Reader } from './reader.ts'
import type { Speech } from './speech.ts'
import { answerAct } from '../shared/answers.ts'
import { LINK_MS } from '../shared/link.ts'
import { goOf } from '../shared/go.ts'
import { momentOf, wallOf } from '../shared/wall.ts'

const PACK = `V: 200
K: link
Crow | Eagles | Swift | Queen | Prince
A: Music acts | musicians | singers | bands | artists
`

const tick = () => new Promise<void>((r) => setTimeout(r, 8))
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function fakeSpeech(): Speech & { spoken: string[] } {
  const spoken: string[] = []
  return {
    spoken,
    render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: 10 }),
    play: (path) => {
      spoken.push(path.replace('/fake/', ''))
      return { done: Promise.resolve(), started: Promise.resolve(), stop: () => {} }
    },
  }
}

function rig(packText = PACK) {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-link-'))
  writeFileSync(join(packDir, 'one.txt'), packText)
  const state = newState()
  const hub = new Hub(state, { packDir })
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  return { hub, state, reader, speech }
}

function addPhones(hub: Hub, ids: string[]): Conn[] {
  return ids.map((id) => {
    const conn: Conn = { id: `c-${id}`, send: () => {} }
    hub.add(conn)
    hub.handle(conn, { t: 'hello', role: 'player', playerId: id, name: id.toUpperCase() })
    return conn
  })
}

function addBoard(hub: Hub): Conn {
  const conn: Conn = { id: 'c-board', send: () => {} }
  hub.add(conn)
  hub.handle(conn, { t: 'hello', role: 'board' })
  return conn
}

test('link question turns cards, scales pay by turn, commits draft at close price, refuses second lock, and redacts text before reveal', { timeout: 8000 }, async () => {
  const saved = { ...LINK_MS, turns: [...LINK_MS.turns] }
  Object.assign(LINK_MS, { turns: [90, 90, 90, 90], hold4: 25, fast: 20, fast4: 30, settle: 20 })
  try {
    const { hub, state, reader } = rig()
    const [ada, bo, cy] = addPhones(hub, ['ada', 'bo', 'cy'])
    const board = addBoard(hub)
    await reader.select('one.txt')
    reader.start()

    while (!state.round.link) await tick()
    assert.deepEqual(state.round.link.cards, ['Crow', 'Eagles'])
    hub.handle(ada, answerAct(state.round, 'musician'))
    hub.handle(ada, answerAct(state.round, 'birds'))
    assert.equal(state.round.link.locks.ada.text, 'musician', 'second lock is refused')

    hub.handle(cy, answerAct(state.round, 'music acts', true))
    assert.equal(state.round.answers?.cy, undefined, 'draft stays unlocked until close')

    const boardBefore = hub.viewFor(board)
    assert.equal(boardBefore.round.link?.locks.ada.shown, 2)
    assert.equal(boardBefore.round.link?.locks.ada.text, undefined, 'board view holds no typed text before reveal')
    const boBefore = hub.viewFor(bo)
    assert.equal(boBefore.round.link?.locks.ada, undefined, 'other phone holds no typed text before reveal')
    const adaBefore = hub.viewFor(ada)
    assert.equal(adaBefore.round.link?.locks.ada.text, 'musician', 'own phone sees own locked text')

    while (state.round.link.cards.length < 3) await tick()
    hub.handle(bo, answerAct(state.round, 'birds'))

    while (state.round.truth === undefined) await tick()
    assert.deepEqual(state.round.link.cards, ['Crow', 'Eagles', 'Swift', 'Queen', 'Prince'])
    assert.equal(state.round.link.locks.ada.shown, 2)
    assert.equal(state.round.link.locks.bo.shown, 3)
    assert.equal(state.round.link.locks.cy.shown, 5, 'draft counts at the price then showing at close')
    assert.equal(state.scores.ada, 500)
    assert.equal(state.scores.bo, 0)
    assert.equal(state.scores.cy, 200)

    const boardAfter = hub.viewFor(board)
    assert.equal(boardAfter.round.link?.locks.bo.text, 'birds', 'board receives typed text at reveal')
    assert.equal(boardAfter.round.answer, 'Music acts')

    assert.equal(hub.dispatch({ a: 'setValue', value: 300 }).status, 'applied')
    const wallAfterBump = wallOf(state, { open: false, settled: true, retired: false })
    assert.equal(wallAfterBump.link?.entries.find((e) => e.id === 'ada')?.pay, 500, 'reveal keeps settled pay after value bump')
    assert.equal(wallAfterBump.link?.entries.find((e) => e.id === 'bo')?.pay, 400)

    const counted = hub.dispatch({ a: 'countLink', playerId: 'bo' })
    assert.equal(counted.status, 'applied')
    assert.equal(state.scores.bo, 400, 'host desk counts a refused answer at its frozen lock price')
    assert.equal(state.round.link.hits?.bo, true)

    assert.equal(hub.dispatch({ a: 'undo' }).status, 'applied')
    assert.equal(state.scores.bo, 0, 'undo reverts counted override')
    assert.equal(state.round.link.hits?.bo, false)

    reader.stop()
    await reader.settled()
  } finally {
    Object.assign(LINK_MS, saved)
  }
})

test('link question: everyone finishing early turns remaining cards quickly, and late joiner + phone refresh work', { timeout: 8000 }, async () => {
  const saved = { ...LINK_MS, turns: [...LINK_MS.turns] }
  Object.assign(LINK_MS, { turns: [5000, 5000, 5000, 5000], hold4: 25, fast: 25, fast4: 40, settle: 20 })
  try {
    const { hub, state, reader } = rig()
    const [ada, bo] = addPhones(hub, ['ada', 'bo'])
    await reader.select('one.txt')
    reader.start()

    while (!state.round.link) await tick()
    hub.handle(ada, answerAct(state.round, 'musicians'))

    const [cy] = addPhones(hub, ['cy'])
    assert.equal(state.round.link.cards.length, 2, 'late joiner enters while round is open')

    const adaReconnected: Conn = { id: 'c-ada-2', send: () => {} }
    hub.add(adaReconnected)
    hub.remove(ada)
    hub.handle(adaReconnected, { t: 'hello', role: 'player', playerId: 'ada', name: 'ADA' })
    const refreshedView = hub.viewFor(adaReconnected)
    assert.equal(refreshedView.round.link?.locks.ada.text, 'musicians', 'refreshed phone restores its lock')
    assert.equal(refreshedView.round.answers?.ada, 2)

    const t0 = Date.now()
    hub.handle(bo, answerAct(state.round, 'birds'))
    hub.handle(cy, answerAct(state.round, 'singers'))
    while (state.round.truth === undefined) await tick()
    assert.ok(Date.now() - t0 < 1500, 'remaining cards turned quickly once everyone locked')
    assert.equal(state.round.link.cards.length, 5)
    assert.equal(state.scores.ada, 500)
    assert.equal(state.scores.bo, 0)
    assert.equal(state.scores.cy, 500)

    reader.stop()
    await reader.settled()
  } finally {
    Object.assign(LINK_MS, saved)
  }
})

test('link question: room pause holds card turns and shifts link timestamps on resume', { timeout: 8000 }, async () => {
  const saved = { ...LINK_MS, turns: [...LINK_MS.turns] }
  Object.assign(LINK_MS, { turns: [140, 140, 140, 140], hold4: 25, fast: 20, fast4: 30, settle: 20 })
  try {
    const { hub, state, reader } = rig()
    const [ada] = addPhones(hub, ['ada'])
    await reader.select('one.txt')
    reader.start()

    while (!state.round.link) await tick()
    const { closesAt } = state.round
    const { at, nextAt } = state.round.link

    hub.dispatch({ a: 'pause' })
    hub.handle(ada, answerAct(state.round, 'musicians'))
    await wait(220)
    assert.equal(state.round.link.cards.length, 2, 'no card turns while paused')
    assert.equal(state.round.answers?.ada, undefined, 'no lock accepted while paused')

    hub.dispatch({ a: 'resume' })
    const shifted = state.round.closesAt! - closesAt!
    assert.ok(shifted >= 200, `closesAt shifted by ${shifted} ms`)
    assert.equal(state.round.link.at - at, shifted, 'link.at shifted with pause')
    assert.equal(state.round.link.nextAt! - nextAt!, shifted, 'link.nextAt shifted with pause')

    while (state.round.link.cards.length < 3) await tick()
    reader.stop()
    await reader.settled()
  } finally {
    Object.assign(LINK_MS, saved)
  }
})

test('link question: kicked player unblocks early finish, undo mid-question restores idle, and Stop before window leaves Next available', { timeout: 8000 }, async () => {
  const saved = { ...LINK_MS, turns: [...LINK_MS.turns] }
  Object.assign(LINK_MS, { turns: [5000, 5000, 5000, 5000], hold4: 25, fast: 20, fast4: 30, settle: 20 })
  try {
    const { hub, state, reader } = rig()
    const [ada] = addPhones(hub, ['ada', 'bo'])
    await reader.select('one.txt')
    reader.start()

    while (!state.round.link) await tick()
    hub.handle(ada, answerAct(state.round, 'musicians'))
    hub.dispatch({ a: 'kick', playerId: 'bo' })
    while (state.round.truth === undefined) await tick()
    assert.equal(state.scores.ada, 500, 'kicking the only unlocked player triggers fast-turn and settle')

    assert.equal(hub.dispatch({ a: 'undo' }).status, 'applied')
    assert.equal(state.round.truth, undefined, 'undo after settle removes verdict')
    assert.equal(state.scores.ada, 0)

    reader.stop()
    await reader.settled()

    hub.dispatch({ a: 'next' })
    hub.dispatch({ a: 'arm', kind: 'link' })
    assert.equal(momentOf(state, { open: true, settled: true, retired: true }), 'link:listening')
    assert.equal(goOf(state).primary?.id, 'next', 'Stop before window opens leaves Next question as primary action')

    assert.equal(hub.dispatch({ a: 'undo' }).status, 'applied')
    assert.equal(state.round.phase, 'IDLE', 'undo mid-question takes back the whole question')
  } finally {
    Object.assign(LINK_MS, saved)
  }
})

test('link question: rewindQuestion reverts settled scores, and pause blocks early finish on disconnect or closeChoice', { timeout: 8000 }, async () => {
  const saved = { ...LINK_MS, turns: [...LINK_MS.turns] }
  Object.assign(LINK_MS, { turns: [5000, 5000, 5000, 5000], hold4: 25, fast: 20, fast4: 30, settle: 20 })
  try {
    const { hub, state, reader } = rig()
    const [ada, bo] = addPhones(hub, ['ada', 'bo'])
    await reader.select('one.txt')
    reader.start()

    while (!state.round.link) await tick()
    ada.canHost = true
    assert.equal(hub.viewFor(ada).hostPanel?.go?.label, 'Close early', 'host phone exposes Close early during link:playing')

    hub.handle(ada, answerAct(state.round, 'musicians'))
    hub.handle(bo, answerAct(state.round, 'birds', true))
    hub.dispatch({ a: 'pause' })
    hub.remove(bo)
    reader.closeChoice()
    await wait(120)
    assert.equal(state.round.link.cards.length, 2, 'disconnect and closeChoice do not advance round while paused')
    assert.equal(state.round.link.fast, undefined, 'fast-turn does not start behind the pause veil')

    hub.dispatch({ a: 'resume' })
    while (state.round.truth === undefined) await tick()
    assert.equal(state.scores.ada, 500)
    assert.equal(state.scores.bo, 0, 'disconnected player draft is skipped on settle')

    hub.dispatch({ a: 'setValue', value: 300 })
    assert.equal(state.round.link.value, 200, 'settled link freezes the question value')
    assert.equal(hub.viewFor(ada).round.link?.value, 200)

    const redo = goOf(state).also.find((step) => step.id === 'redo')
    assert.deepEqual(redo?.action, { t: 'host', action: { a: 'rewindQuestion' } }, 'Redo on link:reveal dispatches rewindQuestion')
    assert.equal(hub.dispatch({ a: 'rewindQuestion' }).status, 'applied')
    assert.equal(state.scores.ada, 0, 'rewindQuestion rolls back settled link points')
    reader.stop()
    await reader.settled()
  } finally {
    Object.assign(LINK_MS, saved)
  }
})
