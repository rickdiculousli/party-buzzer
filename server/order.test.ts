import { test as nodeTest, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { Reader } from './reader.ts'
import type { Speech } from './speech.ts'
import { answerAct } from '../shared/answers.ts'
import { decodeOrder, encodeOrder, ORDER_MS } from '../shared/order.ts'
import { momentOf, wallOf } from '../shared/wall.ts'

const STEP_MS = 10

const PACK = `V: 200
K: order
Oldest first
O: Nintendo = 1889
O: Betty White = 1922
O: Sliced bread = 1928
O: Chocolate chip cookies = 1938
`

function test(name: string, fn: () => Promise<void>): void {
  nodeTest(name, async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
    try {
      await fn()
    } finally {
      mock.timers.reset()
    }
  })
}

async function wait(ms: number) {
  for (let left = ms; left > 0; left -= STEP_MS) {
    mock.timers.tick(Math.min(STEP_MS, left))
    await new Promise((r) => setImmediate(r))
  }
}

async function until(ok: () => boolean, ms = 10_000) {
  for (let left = ms; !ok(); left -= STEP_MS) {
    assert.ok(left > 0, 'timed out waiting for condition')
    await wait(STEP_MS)
  }
}

function fakeSpeech(holdSpeak?: { gate: Promise<void> }): Speech {
  return {
    render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: 10 }),
    play: () => ({
      done: holdSpeak ? holdSpeak.gate : Promise.resolve(),
      started: Promise.resolve(),
      stop: () => {},
    }),
  }
}

function makeRoom(packBody = PACK, holdSpeak?: { gate: Promise<void> }) {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-order-'))
  writeFileSync(join(packDir, 'order.txt'), packBody)
  const state = newState()
  const hub = new Hub(state)
  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech: fakeSpeech(holdSpeak),
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)

  const joinPlayer = (id: string, name: string): Conn => {
    const conn: Conn = { id: `c-${id}`, send: () => {} }
    hub.add(conn)
    hub.send(conn, { t: 'hello', role: 'player', playerId: id, name })
    return conn
  }

  return {
    hub,
    state,
    reader,
    joinPlayer,
    cleanup: () => {
      reader.stop()
      rmSync(packDir, { recursive: true, force: true })
    },
  }
}

function trueOrderFor(items: readonly string[]): number {
  const trueNames = ['Nintendo', 'Betty White', 'Sliced bread', 'Chocolate chip cookies']
  const stamps = items.map((label) => trueNames.indexOf(label) + 1)
  return encodeOrder(stamps)
}

test('full order round: early finish, redaction before reveal, partial draft at close, and scoring', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    const bo = room.joinPlayer('bo', 'Bo')
    const cy = room.joinPlayer('cy', 'Cy')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && !!room.state.round.ordering)

    const items = room.state.round.ordering!.items
    assert.equal(items.length, 4)
    assert.notDeepEqual(items, ['Nintendo', 'Betty White', 'Sliced bread', 'Chocolate chip cookies'])
    assert.equal(room.state.round.ordering!.facts, undefined)

    const truth = trueOrderFor(items)
    const truthStamps = decodeOrder(truth)!
    const partialTwo = encodeOrder([truthStamps[0]!, truthStamps[1]!, 0, 0])

    room.hub.send(ada, answerAct(room.state.round, truth))
    room.hub.send(bo, answerAct(room.state.round, partialTwo, true))

    const boView = room.hub.viewFor(bo)
    assert.equal(boView.round.answers?.ada, undefined)
    assert.equal(boView.round.ordering?.facts, undefined)
    const adaView = room.hub.viewFor(ada)
    assert.equal(adaView.round.answers?.ada, truth)

    const wrongAll = encodeOrder(truthStamps.map((s) => (s % 4) + 1))
    room.hub.send(cy, answerAct(room.state.round, wrongAll))

    assert.equal(room.state.round.truth, undefined)
    await wait(ORDER_MS.window + 1500)
    await until(() => room.state.round.truth !== undefined)

    assert.equal(room.state.scores.ada, 400)
    assert.equal(room.state.scores.bo, 100)
    assert.equal(room.state.scores.cy, 0)
    const after = room.state.round.ordering as typeof room.state.round.ordering
    assert.equal(after?.facts?.length, 4)
    assert.ok(after?.steps && after.steps.length >= 2)
  } finally {
    room.cleanup()
  }
})

test('everyone finishing early closes window before 25s', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    const bo = room.joinPlayer('bo', 'Bo')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && !!room.state.round.ordering)

    const t0 = Date.now()
    const truth = trueOrderFor(room.state.round.ordering!.items)
    room.hub.send(ada, answerAct(room.state.round, truth))
    room.hub.send(bo, answerAct(room.state.round, truth))

    await until(() => room.state.round.truth !== undefined, 3000)
    assert.ok(Date.now() - t0 < 3000, 'window should close well before 25s')
    assert.equal(room.state.scores.ada, 400)
    assert.equal(room.state.scores.bo, 400)
  } finally {
    room.cleanup()
  }
})

test('undo after settle restores scores and unrevealed round in one step', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && !!room.state.round.ordering)

    const truth = trueOrderFor(room.state.round.ordering!.items)
    room.hub.send(ada, answerAct(room.state.round, truth))
    await until(() => room.state.round.truth !== undefined)
    assert.equal(room.state.scores.ada, 400)

    const undone = room.hub.dispatch({ a: 'undo' })
    assert.equal(undone.status, 'applied')
    assert.equal(room.state.scores.ada, 0)
    assert.equal(room.state.round.truth, undefined)
    assert.equal(room.state.round.ordering?.facts, undefined)
  } finally {
    room.cleanup()
  }
})

test('kicked player removes their answer/draft and lets remaining players close early', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    const bo = room.joinPlayer('bo', 'Bo')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && !!room.state.round.ordering)

    const truth = trueOrderFor(room.state.round.ordering!.items)
    room.hub.send(ada, answerAct(room.state.round, truth))
    room.hub.send(bo, answerAct(room.state.round, truth, true))

    room.hub.dispatch({ a: 'kick', playerId: 'bo' })
    await until(() => room.state.round.truth !== undefined, 3000)
    assert.equal(room.state.scores.ada, 400)
    assert.equal(room.state.scores.bo, undefined)
    assert.equal(room.state.round.paid?.bo, undefined)
  } finally {
    room.cleanup()
  }
})

test('late joiner mid-window can answer and phone refresh keeps locked order', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && !!room.state.round.ordering)

    const bo = room.joinPlayer('bo', 'Bo')
    const truth = trueOrderFor(room.state.round.ordering!.items)
    room.hub.send(ada, answerAct(room.state.round, truth))

    room.hub.remove(ada)
    const adaReloaded: Conn = { id: 'c-ada-2', send: () => {} }
    room.hub.add(adaReloaded)
    room.hub.send(adaReloaded, { t: 'hello', role: 'player', playerId: 'ada', name: 'Ada' })
    assert.equal(room.hub.viewFor(adaReloaded).round.answers?.ada, truth)

    room.hub.send(bo, answerAct(room.state.round, truth))
    await until(() => room.state.round.truth !== undefined, 3000)
    assert.equal(room.state.scores.ada, 400)
    assert.equal(room.state.scores.bo, 400)
  } finally {
    room.cleanup()
  }
})

test('stop before window opens leaves clean state without hanging', async () => {
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  const room = makeRoom(PACK, { gate })
  try {
    room.joinPlayer('ada', 'Ada')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.kind === 'order' && room.state.round.phase === 'ARMED')
    assert.equal(room.state.round.window, undefined)
    assert.equal(momentOf(room.state, { open: false, settled: true, retired: false }), 'order:listening')

    room.reader.stop()
    release()
    await wait(50)
    assert.equal(room.state.readingActive, false)
    assert.equal(room.state.round.window, undefined)
    assert.equal(room.state.round.truth, undefined)
  } finally {
    release()
    room.cleanup()
  }
})

test('room pause holds closesAt and settledAt clocks and shifts them cleanly on resume', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && !!room.state.round.ordering)

    const closesBefore = room.state.round.closesAt!
    room.hub.dispatch({ a: 'pause' })
    await wait(5000)
    assert.equal(room.state.round.truth, undefined)
    room.hub.dispatch({ a: 'resume' })
    assert.ok(room.state.round.closesAt! >= closesBefore + 4900)

    const truth = trueOrderFor(room.state.round.ordering!.items)
    room.hub.send(ada, answerAct(room.state.round, truth))
    await until(() => room.state.round.truth !== undefined)

    const settledBefore = room.state.round.settledAt!
    room.hub.dispatch({ a: 'pause' })
    await wait(2000)
    room.hub.dispatch({ a: 'resume' })
    assert.ok(room.state.round.settledAt! >= settledBefore + 1900)

    const w = wallOf(room.state, { open: false, settled: true, retired: false })
    assert.equal(w.moment, 'order:reveal')
    assert.equal(w.light, 'gold')
  } finally {
    room.cleanup()
  }
})

test('pause holds answerWindow across disconnect/reconnect and closeChoice without losing drafts', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    const bo = room.joinPlayer('bo', 'Bo')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && !!room.state.round.ordering)

    const truth = trueOrderFor(room.state.round.ordering!.items)
    const truthStamps = decodeOrder(truth)!
    const partialTwo = encodeOrder([truthStamps[0]!, truthStamps[1]!, 0, 0])
    room.hub.send(ada, answerAct(room.state.round, truth))
    room.hub.send(bo, answerAct(room.state.round, partialTwo, true))

    room.hub.dispatch({ a: 'pause' })
    room.hub.remove(bo)
    room.reader.closeChoice()
    await wait(2000)
    assert.equal(room.state.round.truth, undefined, 'disconnect/closeChoice during pause must not close window')

    const boBack: Conn = { id: 'c-bo-2', send: () => {} }
    room.hub.add(boBack)
    room.hub.send(boBack, { t: 'hello', role: 'player', playerId: 'bo', name: 'Bo' })
    room.hub.dispatch({ a: 'resume' })
    await wait(500)
    assert.equal(room.state.round.truth, undefined, 'window stays open after resume with remaining time')

    room.reader.closeChoice()
    await until(() => room.state.round.truth !== undefined, 3000)
    assert.equal(room.state.scores.ada, 400)
    assert.equal(room.state.scores.bo, 100, 'Bo partial draft survives pause disconnect/reconnect')
  } finally {
    room.cleanup()
  }
})

test('rewindQuestion after order settle rolls back awarded points', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && !!room.state.round.ordering)

    const truth = trueOrderFor(room.state.round.ordering!.items)
    room.hub.send(ada, answerAct(room.state.round, truth))
    await until(() => room.state.round.truth !== undefined, 3000)
    assert.equal(room.state.scores.ada, 400)

    const res = room.hub.dispatch({ a: 'rewindQuestion' })
    assert.equal(res.status, 'applied')
    assert.equal(room.state.scores.ada, 0, 'rewindQuestion must roll back points from settled order question')
  } finally {
    room.cleanup()
  }
})

test('next during active order question skips to the next question instead of stalling', async () => {
  const twoPack = `${PACK}
V: 200
K: order
Smallest to largest
O: Vatican City = 0.49 km²
O: Monaco = 2.0 km²
O: Central Park = 3.4 km²
O: Gibraltar = 6.8 km²
`
  const room = makeRoom(twoPack)
  try {
    room.joinPlayer('ada', 'Ada')
    await room.reader.select('order.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && room.state.round.fragments?.[0] === 'Oldest first')

    room.hub.dispatch({ a: 'next' })
    await until(() => room.state.round.window === 0 && room.state.round.fragments?.[0] === 'Smallest to largest', 3000)
    assert.equal(room.state.readingActive, true)
  } finally {
    room.cleanup()
  }
})
