import { test as nodeTest, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { Reader } from './reader.ts'
import type { Speech } from './speech.ts'
import { answerAct } from '../shared/answers.ts'
import { encodePin, PIN_MS, PIN_REDACTED } from '../shared/pin.ts'
import { goOf } from '../shared/go.ts'
import { momentOf, wallOf } from '../shared/wall.ts'
import { revealTimes } from '../shared/choreography.ts'

const STEP_MS = 10

const PACK = `V: 200
K: pin
Where is Timbuktu?
A: 16.7666, -3.0026 | Timbuktu, Mali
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

function makeRoom(packBody = PACK, holdSpeak?: { gate: Promise<void> }, extraFiles?: Record<string, string>) {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-pin-'))
  writeFileSync(join(packDir, 'pin.txt'), packBody)
  for (const [rel, content] of Object.entries(extraFiles ?? {})) {
    const full = join(packDir, rel)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }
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

  const joinRole = (role: 'board' | 'host'): Conn => {
    const conn: Conn = { id: `c-${role}`, send: () => {} }
    hub.add(conn)
    hub.send(conn, { t: 'hello', role })
    return conn
  }

  return {
    hub,
    state,
    reader,
    joinPlayer,
    joinRole,
    cleanup: () => {
      reader.stop()
      rmSync(packDir, { recursive: true, force: true })
    },
  }
}

test('redaction before reveal, draft counts at time-up, untouched globe excluded, and scoring', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    const bo = room.joinPlayer('bo', 'Bo')
    const cy = room.joinPlayer('cy', 'Cy')
    const board = room.joinRole('board')
    const host = room.joinRole('host')

    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && room.state.round.kind === 'pin')

    const nearTimbuktu = encodePin(17.0, -3.0)
    const bamako = encodePin(12.6, -8.0)

    room.hub.send(ada, answerAct(room.state.round, nearTimbuktu))
    room.hub.send(bo, answerAct(room.state.round, bamako, true))

    const adaView = room.hub.viewFor(ada)
    const boView = room.hub.viewFor(bo)
    const cyView = room.hub.viewFor(cy)
    const boardView = room.hub.viewFor(board)
    const hostView = room.hub.viewFor(host)

    assert.equal(adaView.round.answers?.ada, nearTimbuktu)
    assert.equal(adaView.round.answers?.bo, undefined)
    assert.equal(boView.round.answers, undefined)
    assert.equal(cyView.round.answers, undefined)

    assert.equal(boardView.round.answers?.ada, PIN_REDACTED)
    assert.equal(boardView.round.answers?.bo, undefined)
    assert.equal(hostView.round.answers?.ada, PIN_REDACTED)
    assert.equal(hostView.round.answers?.bo, undefined)
    assert.equal(boardView.round.pin, undefined)

    await wait(PIN_MS.window + 1200)
    assert.ok(room.state.round.truth !== undefined)
    assert.equal(room.state.round.pin?.label, 'Timbuktu, Mali')
    assert.equal(room.state.scores.ada, 500)
    assert.equal(room.state.scores.bo, 250)
    assert.equal(room.state.scores.cy, 0)
    assert.equal(room.state.round.answers?.cy, undefined)

    const revealedBoard = room.hub.viewFor(board)
    assert.equal(revealedBoard.round.answers?.ada, nearTimbuktu)
    assert.equal(revealedBoard.round.answers?.bo, bamako)
    const wall = wallOf(revealedBoard, { open: false, settled: true, retired: true })
    assert.equal(wall.moment, 'pin:reveal')
    assert.equal(wall.pin?.reveal?.pins.length, 2)
    assert.deepEqual(revealTimes(room.hub.viewFor(ada).round), revealTimes(revealedBoard.round))
    assert.deepEqual(revealTimes(room.hub.viewFor(cy).round), revealTimes(revealedBoard.round))
  } finally {
    room.cleanup()
  }
})

test('everyone finishing early closes window immediately', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    const bo = room.joinPlayer('bo', 'Bo')
    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0)

    room.hub.send(ada, answerAct(room.state.round, encodePin(16.7, -3.0)))
    room.hub.send(bo, answerAct(room.state.round, encodePin(-25.0, 134.0)))

    await wait(1200)
    assert.ok(room.state.round.truth !== undefined)
    assert.equal(room.state.scores.ada, 500)
    assert.equal(room.state.scores.bo, 0)
  } finally {
    room.cleanup()
  }
})

test('pause and resume hold the pinning window and shift closesAt and settledAt', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    room.joinPlayer('bo', 'Bo')
    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && room.state.round.closesAt !== undefined)

    const closesBefore = room.state.round.closesAt!
    assert.equal(room.hub.dispatch({ a: 'pause' }).status, 'applied')
    await wait(5000)
    assert.equal(room.state.round.truth, undefined)

    assert.equal(room.hub.dispatch({ a: 'resume' }).status, 'applied')
    assert.ok(room.state.round.closesAt! >= closesBefore + 4900)

    room.hub.send(ada, answerAct(room.state.round, encodePin(16.7666, -3.0026)))
    await wait(PIN_MS.window + 1500)
    assert.ok(room.state.round.settledAt !== undefined)
    const settledBefore = room.state.round.settledAt!
    assert.equal(room.hub.dispatch({ a: 'pause' }).status, 'applied')
    await wait(3000)
    assert.equal(room.hub.dispatch({ a: 'resume' }).status, 'applied')
    assert.ok(room.state.round.settledAt! >= settledBefore + 2900)
  } finally {
    room.cleanup()
  }
})

test('undo and rewindQuestion cleanly reverse a settled pin round', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0)

    room.hub.send(ada, answerAct(room.state.round, encodePin(16.7666, -3.0026)))
    await wait(1200)
    assert.equal(room.state.scores.ada, 500)
    assert.ok(room.state.round.truth !== undefined)

    assert.equal(room.hub.dispatch({ a: 'undo' }).status, 'applied')
    assert.equal(room.state.scores.ada, 0)
    assert.equal(room.state.round.truth, undefined)

    assert.equal(room.hub.dispatch({ a: 'settleAnswers', truth: encodePin(16.7666, -3.0026), label: 'Timbuktu, Mali' }).status, 'applied')
    assert.equal(room.state.scores.ada, 500)
    assert.equal(room.hub.dispatch({ a: 'rewindQuestion' }).status, 'applied')
    assert.equal(room.state.scores.ada, 0)
    assert.equal(room.state.round.questionId, '')
  } finally {
    room.cleanup()
  }
})

test('kicked player, late joiner, and phone refresh work cleanly', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    room.joinPlayer('bo', 'Bo')
    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0)

    const pin = encodePin(16.8, -3.0)
    room.hub.send(ada, answerAct(room.state.round, pin))

    const adaRefresh: Conn = { id: 'c-ada-2', send: () => {} }
    room.hub.add(adaRefresh)
    room.hub.send(adaRefresh, { t: 'hello', role: 'player', playerId: 'ada', name: 'Ada' })
    assert.equal(room.hub.viewFor(adaRefresh).round.answers?.ada, pin)

    const cy = room.joinPlayer('cy', 'Cy')
    room.hub.send(cy, answerAct(room.state.round, encodePin(12.6, -8.0)))

    assert.equal(room.hub.dispatch({ a: 'kick', playerId: 'bo' }).status, 'applied')
    await wait(1200)
    assert.ok(room.state.round.truth !== undefined)
    assert.equal(room.state.scores.ada, 500)
    assert.equal(room.state.scores.cy, 250)
  } finally {
    room.cleanup()
  }
})

test('stop before window opens leaves host able to advance cleanly', async () => {
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  const room = makeRoom(PACK, { gate })
  try {
    room.joinPlayer('ada', 'Ada')
    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.kind === 'pin' && !!room.state.round.questionId)
    assert.equal(momentOf(room.state, { open: false, settled: true, retired: true }), 'pin:listening')

    room.reader.stop()
    const moves = goOf(room.state)
    assert.equal(moves.primary?.id, 'next')
    assert.equal(room.hub.dispatch({ a: 'next' }).status, 'applied')
    assert.equal(room.state.round.questionId, '')
  } finally {
    release()
    room.cleanup()
  }
})

test('stale unlocked drafts are cleared on kick and on fresh phone refresh', async () => {
  const room = makeRoom()
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    const bo = room.joinPlayer('bo', 'Bo')
    const cy = room.joinPlayer('cy', 'Cy')
    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0)

    room.hub.send(ada, answerAct(room.state.round, encodePin(16.7, -3.0)))
    room.hub.send(bo, answerAct(room.state.round, encodePin(16.8, -3.0), true))
    room.hub.send(cy, answerAct(room.state.round, encodePin(16.9, -3.0), true))

    assert.equal(room.hub.dispatch({ a: 'kick', playerId: 'bo' }).status, 'applied')
    const boRejoin: Conn = { id: 'c-bo-2', send: () => {} }
    room.hub.add(boRejoin)
    room.hub.send(boRejoin, { t: 'hello', role: 'player', playerId: 'bo', name: 'Bo', rejoin: true })

    const cyRefresh: Conn = { id: 'c-cy-2', send: () => {} }
    room.hub.add(cyRefresh)
    room.hub.send(cyRefresh, { t: 'hello', role: 'player', playerId: 'cy', name: 'Cy' })

    await wait(PIN_MS.window + 1200)
    assert.ok(room.state.round.truth !== undefined)
    assert.equal(room.state.round.answers?.bo, undefined)
    assert.equal(room.state.round.answers?.cy, undefined)
    assert.equal(room.state.scores.ada, 500)
    assert.equal(room.state.scores.bo, 0)
    assert.equal(room.state.scores.cy, 0)
  } finally {
    room.cleanup()
  }
})

test('image-only K: pin question (skyline/landmark) runs through Reader and Hub cleanly', async () => {
  const imagePack = `V: 200
K: pin
I: images/eiffel-tower.jpg
A: 48.8584, 2.2945 | Eiffel Tower, Paris
`
  const room = makeRoom(imagePack, undefined, { 'images/eiffel-tower.jpg': 'stub' })
  try {
    const ada = room.joinPlayer('ada', 'Ada')
    const board = room.joinRole('board')

    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0 && room.state.round.kind === 'pin')

    const boardView = room.hub.viewFor(board)
    const adaView = room.hub.viewFor(ada)
    assert.equal(boardView.round.image, '/pack-media/images/eiffel-tower.jpg')
    assert.equal(adaView.round.image, '/pack-media/images/eiffel-tower.jpg')
    assert.equal(adaView.round.clued, true)
    assert.equal(boardView.round.whole, undefined)
    const wall = wallOf(boardView, { open: true, settled: true, retired: true })
    assert.equal(wall.moment, 'pin:pinning')
    assert.equal(wall.clue?.image, '/pack-media/images/eiffel-tower.jpg')

    room.hub.send(ada, answerAct(room.state.round, encodePin(48.86, 2.3)))
    await wait(1200)
    assert.ok(room.state.round.truth !== undefined)
    assert.equal(room.state.round.pin?.label, 'Eiffel Tower, Paris')
    assert.equal(room.state.scores.ada, 500)
  } finally {
    room.cleanup()
  }
})

test('playing host gets closePinning in hostPanel and sees no other pins before reveal', async () => {
  const room = makeRoom()
  try {
    const hostPlayer: Conn = { id: 'c-hp', send: () => {} }
    room.hub.add(hostPlayer)
    room.hub.send(hostPlayer, { t: 'hello', role: 'player', playerId: 'ada', name: 'Ada', pin: room.hub.hostPin })
    const bo = room.joinPlayer('bo', 'Bo')

    await room.reader.select('pin.txt')
    room.reader.start()
    await until(() => room.state.round.window === 0)

    room.hub.send(bo, answerAct(room.state.round, encodePin(16.7666, -3.0026)))
    const view = room.hub.viewFor(hostPlayer)
    assert.ok(view.hostPanel)
    assert.equal(view.hostPanel.go?.label, 'Close pinning')
    assert.equal(view.desk, undefined)
    assert.equal(view.round.answers?.bo, undefined)
    assert.equal(view.round.truth, undefined)

    room.hub.send(hostPlayer, view.hostPanel.go!.action)
    await wait(1200)
    assert.ok(room.state.round.truth !== undefined)
    assert.equal(room.state.scores.bo, 500)
  } finally {
    room.cleanup()
  }
})
