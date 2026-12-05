import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { Reader } from './reader.ts'
import { buzz } from './e2e.ts'
import { persistedSnapshot } from './snapshot.ts'
import { ARM_DELAY_MS, COLLECT_MS, type ServerMsg, type State } from '../shared/protocol.ts'

const ANSWER = 'Zanzibarquux-7'
const UNSAID = 'Quorvexa-3'
const TRUTH = 7319.25
const PACK = [
  'V: 100\nWhich island hides the quiet treasure? / Name it now.\nA: ' + ANSWER,
  'Which lamp never lit?\nA: ' + UNSAID,
  'Pick the moonlit metal.\nC: Tinflor | Brimwexil | Coppane\nA: Brimwexil',
  'K: closest\nHow many lanterns line the long pier?\nA: ' + TRUTH,
].join('\n\n') + '\n'

async function wait(ms: number) {
  for (let left = ms; left > 0; left -= 5) {
    mock.timers.tick(Math.min(5, left))
    await new Promise((r) => setImmediate(r))
  }
}

async function until(ok: () => boolean) {
  for (let i = 0; i < 2000 && !ok(); i++) await wait(5)
  assert.ok(ok(), 'condition never held')
}

function listener(id: string) {
  const log: string[] = []
  let last: State | undefined
  const conn: Conn = {
    id,
    send: (msg: ServerMsg, json?: string) => {
      log.push(json ?? JSON.stringify(msg))
      if (msg.t === 'state') last = msg.state
    },
  }
  return { conn, log, last: () => last! }
}

for (const mirror of [false, true]) {
  test(`only the host desk carries the pack answer before the reveal, mirror ${mirror ? 'on' : 'off'}`, async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
    const packDir = mkdtempSync(join(tmpdir(), 'pb-desk-'))
    try {
      writeFileSync(join(packDir, 'one.txt'), PACK)
      const state = newState()
      const hub = new Hub(state)
      const reader = new Reader(hub, {
        packDir,
        cacheDir: join(packDir, '.cache'),
        speech: {
          render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: 10 }),
          play: () => ({ done: Promise.resolve(), started: Promise.resolve(), stop: () => {} }),
        },
      })
      hub.setOnChange((s) => reader.onStateChange(s))
      hub.setReader(reader)

      const host = listener('host')
      const board = listener('board')
      const phone = listener('phone')
      const second = listener('second')
      for (const l of [host, board, phone, second]) hub.add(l.conn)
      hub.handle(host.conn, { t: 'hello', role: 'host' })
      hub.handle(board.conn, { t: 'hello', role: 'board' })
      hub.handle(phone.conn, { t: 'hello', role: 'player', name: 'Ada' })
      hub.handle(second.conn, { t: 'hello', role: 'player', name: 'Bo' })
      hub.dispatch({ a: 'setMirror', on: mirror })

      const others = [['board', board], ['phone', phone], ['second phone', second]] as const
      const mark = () => others.map(([, l]) => l.log.length)
      const unseen = (needle: string, from: number[], step: string) => {
        others.forEach(([who, l], i) => {
          const leak = l.log.slice(from[i]).find((json) => json.includes(needle))
          assert.equal(leak, undefined, `${step}: ${needle} reached the ${who}`)
        })
      }
      const desk = () => host.last().desk?.question

      const q1 = mark()
      await reader.select('one.txt')
      assert.equal(desk()?.answer, ANSWER, 'idle: the desk shows the next answer')
      assert.equal(desk()?.now, false)
      unseen(ANSWER, q1, 'idle with a pack')

      reader.start()
      await until(() => !!state.round.fragments?.length)
      assert.equal(desk()?.now, true)
      assert.ok(desk()!.read >= 1, 'reading: the desk knows how far the reader is')
      unseen(ANSWER, q1, 'reading')

      await wait(ARM_DELAY_MS + 50)
      assert.equal(state.round.phase, 'ARMED')
      unseen(ANSWER, q1, 'buzzers open')

      buzz(hub, phone.conn)
      await wait(COLLECT_MS + 50)
      assert.equal(state.round.phase, 'LOCKED')
      assert.equal(desk()?.answer, ANSWER)
      unseen(ANSWER, q1, 'judging')

      assert.equal(hub.dispatch({ a: 'wrong', neg: 0 }).status, 'applied')
      unseen(ANSWER, q1, 'after a miss')
      await wait(ARM_DELAY_MS + 50)
      assert.equal(state.round.phase, 'ARMED')
      unseen(ANSWER, q1, 'rebound open')
      buzz(hub, second.conn)
      await wait(COLLECT_MS + 50)
      assert.equal(state.round.phase, 'LOCKED')
      unseen(ANSWER, q1, 'judging the rebound')

      hub.dispatch({ a: 'correct' })
      await until(() => board.last().round.answer === ANSWER)

      const q2 = mark()
      hub.dispatch({ a: 'next' })
      assert.equal(desk()?.answer, UNSAID, 'after Next the desk shows the next question, not the one just played')
      await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)
      unseen(UNSAID, q2, 'buzzers open on the second question')
      assert.equal(hub.dispatch({ a: 'timeUp' }).status, 'applied')
      unseen(UNSAID, q2, 'time up with no verdict')

      hub.dispatch({ a: 'next' })
      const q3 = mark()
      await until(() => !!state.round.choices)
      assert.equal(desk()?.kind, 'choice')
      assert.equal(desk()?.correct, 1, 'picking: the desk knows the right option')
      assert.equal(board.last().round.correct, undefined)
      unseen('"correct"', q3, 'choice picking')
      unseen('"answer":"Brimwexil"', q3, 'choice picking')

      hub.handle(phone.conn, { t: 'act', act: 'pick', data: 0 })
      hub.handle(second.conn, { t: 'act', act: 'pick', data: 1 })
      await until(() => board.last().round.correct === 1)

      hub.dispatch({ a: 'next' })
      const q4 = mark()
      await until(() => !!state.round.guessing)
      assert.equal(desk()?.truth, TRUTH, 'guessing: the desk knows the true number')
      unseen(String(TRUTH), q4, 'closest guessing')

      assert.equal(state.desk, undefined, 'desk is never written into State')
      assert.ok(!JSON.stringify(persistedSnapshot(state)).includes(String(TRUTH)), 'nor saved')
      reader.stop()
      await reader.settled()
    } finally {
      mock.timers.reset()
      rmSync(packDir, { recursive: true, force: true })
    }
  })
}
