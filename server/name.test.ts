import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { Reader } from './reader.ts'
import type { Speech } from './speech.ts'
import type { ServerMsg } from '../shared/protocol.ts'
import { NAME_MS, namePeekAct, nameSayAct, type NameHint } from '../shared/name.ts'
import { goOf } from '../shared/go.ts'

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const tick = () => new Promise<void>((r) => setImmediate(r))

function fakeSpeech(): Speech {
  return {
    async render(_dir, text) {
      return { path: `fake:${text}`, durationMs: 10 }
    },
    play() {
      const done = new Promise<void>((r) => setTimeout(r, 15))
      return { started: Promise.resolve(), done, stop() {} }
    },
  }
}

function rig(pack: string) {
  const dir = mkdtempSync(join(tmpdir(), 'pb-name-'))
  writeFileSync(join(dir, 'one.txt'), pack)
  const state = newState()
  const hub = new Hub(state, { packDir: dir })
  const reader = new Reader(hub, { packDir: dir, cacheDir: join(dir, '.cache'), speech: fakeSpeech() })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  return { hub, state, reader }
}

function phone(hub: Hub, id: string, name: string) {
  const msgs: ServerMsg[] = []
  const conn: Conn = { id: `c:${id}`, role: 'player', playerId: id, send: (m) => msgs.push(m) }
  hub.add(conn)
  hub.handle(conn, { t: 'hello', role: 'player', playerId: id, name })
  const hints = () => msgs.filter((m): m is Extract<ServerMsg, { t: 'nameHint' }> => m.t === 'nameHint').map((m) => m.hint)
  const lastHint = (): NameHint | undefined => hints().at(-1)
  return { conn, msgs, hints, lastHint }
}

const US_MINI = `V: 200
K: name
Name a state.
A: California | Cali
A: Massachusetts | Mass
A: New Hampshire
A: New Jersey
A: New Mexico
A: New York
A: Niger
A: Nigeria
`

test('first arrival wins an item, bubble never leaks remaining items, and phone views never hold the list', { timeout: 8000 }, async () => {
  const { hub, state, reader } = rig(US_MINI)
  const ada = phone(hub, 'ada', 'Ada')
  const bo = phone(hub, 'bo', 'Bo')
  const cy = phone(hub, 'cy', 'Cy')
  const host: Conn = { id: 'h', role: 'host', send: () => {} }
  await reader.select('one.txt')
  reader.start()
  while (state.round.window === undefined) await tick()

  for (const p of [ada, bo, cy]) {
    const view = hub.viewFor(p.conn)
    assert.equal(view.round.named?.total, 8)
    assert.deepEqual(view.round.named?.claims, [])
    assert.equal(view.round.named?.missed, undefined)
    assert.equal(JSON.stringify(view).includes('Massachusetts'), false)
  }

  hub.handle(ada.conn, namePeekAct(state.round, 1, 'mas'))
  assert.deepEqual(ada.lastHint(), { questionId: state.round.questionId, window: 0, seq: 1, match: 'Massachusetts' })

  hub.handle(ada.conn, nameSayAct(state.round, 2, 'mas'))
  hub.handle(bo.conn, nameSayAct(state.round, 1, 'Massachusetts'))
  assert.equal(ada.lastHint()?.claimed, 'Massachusetts')
  assert.deepEqual(bo.lastHint()?.taken, { item: 'Massachusetts', by: 'ada' })
  assert.deepEqual(state.round.named?.claims, [{ item: 'Massachusetts', by: 'ada' }])

  hub.handle(ada.conn, nameSayAct(state.round, 3, 'New Hampshire'))
  hub.handle(bo.conn, nameSayAct(state.round, 2, 'New Jersey'))
  hub.handle(cy.conn, nameSayAct(state.round, 1, 'New Mexico'))
  hub.handle(ada.conn, namePeekAct(state.round, 4, 'new'))
  assert.equal(ada.lastHint()?.match, undefined)
  assert.equal(ada.lastHint()?.taken, undefined)

  hub.handle(cy.conn, nameSayAct(state.round, 2, 'Niger'))
  hub.handle(ada.conn, namePeekAct(state.round, 5, 'niger'))
  assert.equal(ada.lastHint()?.match, 'Niger')
  assert.equal(ada.lastHint()?.longer, true)
  assert.equal(ada.lastHint()?.taken, undefined)
  hub.handle(ada.conn, nameSayAct(state.round, 6, 'niger'))
  assert.deepEqual(ada.lastHint()?.taken, { item: 'Niger', by: 'cy' })
  hub.handle(ada.conn, namePeekAct(state.round, 7, 'nigeria'))
  assert.equal(ada.lastHint()?.match, 'Nigeria')
  assert.equal(ada.lastHint()?.longer, undefined)

  hub.handle(host, { t: 'act', act: 'closeChoice' })
  while (state.round.truth === undefined) await tick()

  assert.deepEqual(state.round.paid, { ada: 100, bo: 50, cy: 100 })
  assert.deepEqual(state.scores, { ada: 100, bo: 50, cy: 100 })
  assert.deepEqual(state.round.named?.missed, ['California', 'New York', 'Nigeria'])
  const boardView = hub.viewFor({ id: 'b', role: 'board', send: () => {} })
  assert.deepEqual(boardView.round.named?.missed, ['California', 'New York', 'Nigeria'])
  const phoneView = hub.viewFor(ada.conn)
  assert.equal(phoneView.round.named?.missed, undefined)
  assert.equal(JSON.stringify(phoneView).includes('California'), false)

  reader.stop()
  await reader.settled()
})

test('clearing the whole list ends early, and undo takes back the settled scores', { timeout: 8000 }, async () => {
  const { hub, state, reader } = rig(`V: 200\nK: name\nName two.\nA: Alpha\nA: Beta\n`)
  const ada = phone(hub, 'ada', 'Ada')
  const bo = phone(hub, 'bo', 'Bo')
  await reader.select('one.txt')
  reader.start()
  while (state.round.window === undefined) await tick()

  hub.handle(ada.conn, nameSayAct(state.round, 1, 'Alpha'))
  hub.handle(bo.conn, nameSayAct(state.round, 1, 'Beta'))
  while (state.round.truth === undefined) await tick()
  assert.deepEqual(state.round.named?.missed, [])
  assert.deepEqual(state.scores, { ada: 50, bo: 50 })

  hub.dispatch({ a: 'undo' })
  assert.equal(state.round.truth, undefined)
  assert.deepEqual(state.scores, { ada: 0, bo: 0 })
  reader.stop()
  await reader.settled()
})

test('pause holds the 45s clock and blocks typing, resume shifts closesAt', { timeout: 8000 }, async () => {
  const real = NAME_MS.window
  NAME_MS.window = 220
  try {
    const { hub, state, reader } = rig(`V: 200\nK: name\nName two.\nA: Alpha\nA: Beta\n`)
    const ada = phone(hub, 'ada', 'Ada')
    await reader.select('one.txt')
    reader.start()
    while (state.round.window === undefined) await tick()
    const beforeClose = state.round.closesAt!
    hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'act', act: 'pauseRead' })
    hub.handle(ada.conn, nameSayAct(state.round, 1, 'Alpha'))
    await wait(300)
    assert.deepEqual(state.round.named?.claims, [])
    assert.equal(state.round.truth, undefined)
    hub.dispatch({ a: 'resume' })
    assert.ok(state.round.closesAt! - beforeClose >= 280)
    while (state.round.truth === undefined) await tick()
    reader.stop()
    await reader.settled()
  } finally {
    NAME_MS.window = real
  }
})

test('kicked player loses claims and scores zero; late joiner and refreshed phone can play; stop before window opens offers next', { timeout: 8000 }, async () => {
  const { hub, state, reader } = rig(`V: 200\nK: name\nName three.\nA: Alpha\nA: Beta\nA: Gamma\n`)
  const ada = phone(hub, 'ada', 'Ada')
  const bo = phone(hub, 'bo', 'Bo')
  const host: Conn = { id: 'h', role: 'host', send: () => {} }
  await reader.select('one.txt')
  reader.start()
  while (state.round.window === undefined) await tick()

  hub.handle(bo.conn, nameSayAct(state.round, 1, 'Alpha'))
  assert.equal(state.round.named?.claims.length, 1)
  hub.dispatch({ a: 'kick', playerId: 'bo' })
  assert.equal(state.round.named?.claims.length, 0)

  const cy = phone(hub, 'cy', 'Cy')
  hub.handle(cy.conn, nameSayAct(state.round, 1, 'Alpha'))
  assert.equal(cy.lastHint()?.claimed, 'Alpha')

  hub.remove(ada.conn)
  assert.equal(state.players.find((p) => p.id === 'ada')?.connected, false)
  const ada2 = phone(hub, 'ada', 'Ada')
  assert.equal(state.players.find((p) => p.id === 'ada')?.connected, true)
  const view = hub.viewFor(ada2.conn)
  assert.deepEqual(view.round.named?.claims, [{ item: 'Alpha', by: 'cy' }])
  hub.handle(ada2.conn, nameSayAct(state.round, 1, 'Beta'))
  assert.equal(ada2.lastHint()?.claimed, 'Beta')

  hub.handle(host, { t: 'act', act: 'closeChoice' })
  while (state.round.truth === undefined) await tick()
  assert.deepEqual(state.round.paid, { cy: 50, ada: 50 })
  assert.equal(state.scores.bo, undefined)
  reader.stop()
  await reader.settled()

  const s2 = newState()
  s2.round.questionId = 'q-stop'
  s2.round.kind = 'name'
  s2.round.phase = 'ARMED'
  s2.readingActive = false
  assert.equal(goOf(s2).primary?.id, 'next')
})

test('undo mid-naming takes back the whole question', { timeout: 8000 }, async () => {
  const { hub, state, reader } = rig(`V: 200\nK: name\nName three.\nA: Alpha\nA: Beta\nA: Gamma\n`)
  const ada = phone(hub, 'ada', 'Ada')
  await reader.select('one.txt')
  reader.start()
  while (state.round.window === undefined) await tick()
  hub.handle(ada.conn, nameSayAct(state.round, 1, 'Alpha'))
  assert.equal(state.round.named?.claims.length, 1)
  hub.dispatch({ a: 'undo' })
  assert.equal(state.round.questionId, '')
  assert.equal(state.round.named, undefined)
  assert.equal(state.readingActive, false)
  reader.stop()
  await reader.settled()
})

test('host phone panel exposes Close naming, closing while paused settles, and rewindQuestion reverts settled points', { timeout: 8000 }, async () => {
  const { hub, state, reader } = rig(`V: 200\nK: name\nName two.\nA: Alpha\nA: Beta\n\nV: 200\nK: name\nName two more.\nA: Gamma\nA: Delta\n`)
  const ada = phone(hub, 'ada', 'Ada')
  ada.conn.canHost = true
  const host: Conn = { id: 'h', role: 'host', send: () => {} }
  await reader.select('one.txt')
  reader.start()
  while (state.round.window === undefined) await tick()

  assert.equal(hub.viewFor(ada.conn).hostPanel?.go?.label, 'Close naming')
  hub.handle(ada.conn, nameSayAct(state.round, 1, 'Alpha'))
  hub.handle(host, { t: 'act', act: 'pauseRead' })
  assert.notEqual(state.pausedAt, undefined)
  hub.handle(host, { t: 'act', act: 'closeChoice' })
  assert.equal(state.pausedAt, undefined)
  while (state.round.truth === undefined) await tick()
  assert.deepEqual(state.scores, { ada: 50 })

  const rewound = hub.dispatch({ a: 'rewindQuestion' })
  assert.equal(rewound.status, 'applied')
  assert.deepEqual(state.scores, { ada: 0 })
  while (state.round.window === undefined) await tick()
  assert.equal(state.round.fragments?.[0], 'Name two.')

  hub.dispatch({ a: 'next' })
  while (state.round.window === undefined) await tick()
  assert.equal(state.round.fragments?.[0], 'Name two more.')

  reader.stop()
  await reader.settled()
})
