import { answerAct } from '../shared/answers.ts'
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { Reader } from './reader.ts'
import { Judge } from './judge.ts'
import { MinigameRuntime } from './minigames/runtime.ts'
import { buzz } from './e2e.ts'
import { ARM_DELAY_MS, COLLECT_MS, type ServerMsg, type State } from '../shared/protocol.ts'
import { isMidGame } from '../shared/legality.ts'
import type { Speech, StopMode } from './speech.ts'

const ANSWER_1 = 'Zanzibarquux-7'
const ANSWER_2 = 'Quorvexa-3'
const TRUTH = 7319.25
const PACK = [
  `V: 100\nWhich island hides the quiet treasure? / Name it now.\nA: ${ANSWER_1}`,
  `V: 100\nWhich lamp never lit?\nA: ${ANSWER_2}`,
  'Pick the moonlit metal.\nC: Tinflor | Brimwexil | Coppane\nA: Brimwexil',
  `K: closest\nHow many lanterns line the long pier?\nA: ${TRUTH}`,
].join('\n\n') + '\n'

async function wait(ms: number) {
  for (let left = ms; left > 0; left -= 5) {
    mock.timers.tick(Math.min(5, left))
    await new Promise((r) => setImmediate(r))
  }
}

async function until(ok: () => boolean) {
  for (let i = 0; i < 4000 && !ok(); i++) await wait(5)
  assert.ok(ok(), 'condition never held')
}

function makeClient(id: string) {
  const msgs: ServerMsg[] = []
  const raw: string[] = []
  let last: State | undefined
  const conn: Conn = {
    id,
    send: (msg: ServerMsg, json?: string) => {
      msgs.push(msg)
      raw.push(json ?? JSON.stringify(msg))
      if (msg.t === 'state') last = msg.state
    },
  }
  return { conn, msgs, raw, last: () => last! }
}

function setup(packDir: string, opts: { pin?: string; transcribe?: (w: string) => Promise<string | null> } = {}) {
  writeFileSync(join(packDir, 'one.txt'), PACK)
  const state = newState()
  const hub = new Hub(state, { packDir, hostPin: opts.pin ?? '4829' })
  const judge = new Judge(hub, { transcribe: opts.transcribe })
  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    judge,
    speech: {
      render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: 20 }),
      play: () => ({ done: Promise.resolve(), started: Promise.resolve(), stop: () => {} }),
    },
  })
  const minigame = new MinigameRuntime(state, {
    onState: (cause) => hub.minigameChanged(cause),
    onFrame: (boardDue) => hub.broadcastMinigame(boardDue),
    onAck: (playerId, ack) => hub.acknowledgeMinigame(playerId, ack),
    onComplete: (matchId, results) => hub.completeMinigame(matchId, results),
  })
  hub.setReader(reader)
  hub.setJudge(judge)
  hub.setMinigameRuntime(minigame)
  hub.setOnChange((s) => {
    reader.onStateChange(s)
    judge.onStateChange()
  })
  const host = makeClient('host')
  const board = makeClient('board')
  const rick = makeClient('rick')
  const bea = makeClient('bea')
  for (const c of [host, board, rick, bea]) hub.add(c.conn)
  hub.handle(host.conn, { t: 'hello', role: 'host' })
  hub.handle(board.conn, { t: 'hello', role: 'board' })
  hub.handle(rick.conn, { t: 'hello', role: 'player', name: 'Rick' })
  hub.handle(bea.conn, { t: 'hello', role: 'player', name: 'Bea' })
  return { state, hub, reader, judge, minigame, host, board, rick, bea, packDir }
}

async function inEnv(
  run: (env: ReturnType<typeof setup>) => Promise<void>,
  opts?: Parameters<typeof setup>[1],
) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 })
  const packDir = mkdtempSync(join(tmpdir(), 'pb-combine-'))
  try {
    const env = setup(packDir, opts)
    await run(env)
    env.reader.stop()
    env.minigame.stop()
    await env.reader.settled()
  } finally {
    mock.timers.reset()
    rmSync(packDir, { recursive: true, force: true })
  }
}

test('PIN unlock grants spoiler-free host controls to a player and lock revokes them', () => inEnv(async (env) => {
  const { hub, host, board, rick, bea } = env
  assert.equal(host.last().desk?.hostPin, '4829')
  assert.equal(JSON.stringify(board.last()).includes('4829'), false)
  assert.equal(JSON.stringify(rick.last()).includes('4829'), false)

  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  assert.equal(env.state.pausedAt, undefined, 'unauthenticated player cannot run host actions')

  hub.handle(rick.conn, { t: 'unlockHost', pin: '0000' })
  assert.deepEqual(rick.msgs.at(-1), { t: 'hostAuth', ok: false })
  assert.equal(rick.last().hostPanel, undefined)

  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  assert.equal(rick.msgs.some((m) => m.t === 'hostAuth' && m.ok), true)
  assert.ok(rick.last().hostPanel, 'unlocked player receives hostPanel')
  assert.equal(rick.last().desk, undefined, 'unlocked player never receives desk')
  assert.equal(bea.last().hostPanel, undefined, 'other players never receive hostPanel')

  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  assert.ok(env.state.pausedAt !== undefined, 'unlocked player can pause the room')
  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  assert.equal(env.state.pausedAt, undefined)

  hub.handle(rick.conn, { t: 'act', act: 'revealAnswer', data: 'Spoiled' })
  assert.equal(env.state.round.answer, undefined, 'unlocked player still cannot send internal runtime acts')

  hub.handle(rick.conn, { t: 'lockHost' })
  assert.equal(rick.last().hostPanel, undefined)
  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  assert.equal(env.state.pausedAt, undefined, 'locked player can no longer send host actions')

  hub.handle(rick.conn, { t: 'hello', role: 'player', playerId: rick.conn.playerId, pin: '4829' })
  assert.ok(rick.last().hostPanel, 'hello with stored PIN restores hostPanel across reconnects')
}))

for (const mirror of [false, true]) {
  test(`playing host with PIN unlocked receives zero spoilers across all question kinds (mirror ${mirror ? 'on' : 'off'})`, () => inEnv(async (env) => {
    const { state, hub, reader, rick, bea } = env
    hub.dispatch({ a: 'setMirror', on: mirror })
    hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })

    const mark = () => rick.raw.length
    const noLeak = (needle: string, from: number, step: string) => {
      const hit = rick.raw.slice(from).find((s) => s.includes(needle))
      assert.equal(hit, undefined, `${step}: ${needle} leaked to playing host`)
    }

    const q1 = mark()
    await reader.select('one.txt')
    noLeak(ANSWER_1, q1, 'idle with pack')
    assert.equal(rick.last().reading, undefined)
    assert.equal(rick.last().desk, undefined)

    reader.start()
    await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)
    noLeak(ANSWER_1, q1, 'armed')
    assert.equal(rick.last().round.whole, undefined)

    buzz(hub, bea.conn)
    await wait(COLLECT_MS + 20)
    assert.equal(state.round.phase, 'LOCKED')
    assert.equal(rick.last().hostPanel?.leader?.name, 'Bea', 'hostPanel shows locked leader without spoiling answer')
    noLeak(ANSWER_1, q1, 'locked')

    hub.handle(rick.conn, { t: 'host', action: { a: 'correct' } })
    await until(() => state.round.answer === ANSWER_1)

    hub.handle(rick.conn, { t: 'host', action: { a: 'next' } })
    const q2 = mark()
    await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)
    noLeak(ANSWER_2, q2, 'question 2 armed')
    hub.handle(rick.conn, { t: 'host', action: { a: 'timeUp' } })
    hub.handle(rick.conn, { t: 'host', action: { a: 'next' } })

    const q3 = mark()
    await until(() => !!state.round.choices)
    noLeak('"truth":', q3, 'choice picking')
    noLeak('"answer":"Brimwexil"', q3, 'choice picking')
    assert.equal(rick.last().round.truth, undefined)
    hub.handle(rick.conn, answerAct(state.round, 0))
    hub.handle(bea.conn, answerAct(state.round, 1))
    await until(() => state.round.truth === 1)

    hub.handle(rick.conn, { t: 'host', action: { a: 'next' } })
    const q4 = mark()
    await until(() => state.round.kind === 'closest' && state.round.window !== undefined)
    noLeak(String(TRUTH), q4, 'closest guessing')
  }))
}

test('room pause freezes autoplay reader timers, choice timers, night timers, judge window, and minigame clocks', () => inEnv(async (env) => {
  const { state, hub, reader, judge, minigame, rick, bea } = env
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 5, buzzSec: 10, reboundSec: 4, introSec: 12 })
  hub.dispatch({ a: 'setAnswerWindow', sec: 10 })

  await reader.select('one.txt')
  reader.start()
  await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt && state.round.closesAt !== undefined)
  const closesBefore = state.round.closesAt!

  await wait(3000)
  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  assert.ok(state.pausedAt !== undefined)

  buzz(hub, bea.conn)
  assert.equal(state.round.phase, 'ARMED', 'buzzes are ignored while paused')

  await wait(30_000)
  assert.equal(state.round.phase, 'ARMED', 'buzzSec timeout does not fire while paused')

  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  assert.equal(state.pausedAt, undefined)
  assert.ok(state.round.closesAt! >= closesBefore + 29_000, 'closesAt shifts forward by paused duration')

  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  assert.equal(state.round.phase, 'LOCKED')
  assert.ok(state.round.judge?.until !== undefined)

  await wait(4000)
  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  await wait(20_000)
  assert.equal(state.round.phase, 'LOCKED', 'judge answerWindowSec does not lapse while paused')
  const blocked = await judge.submit(bea.conn.playerId!, Buffer.from(ANSWER_1), true)
  assert.equal(blocked.ok, false, 'judge rejects submissions while paused')

  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  const accepted = await judge.submit(bea.conn.playerId!, Buffer.from(ANSWER_1), true)
  assert.equal(accepted.ok, true)
  assert.equal('hit' in accepted && accepted.hit, true)
  assert.equal(state.scores[bea.conn.playerId!], 100)

  hub.dispatch({ a: 'next' })
  reader.stop()
  await reader.settled()

  hub.dispatch({ a: 'prepareMinigame', id: 'tug', options: { durationSec: 15, value: 100 } })
  hub.dispatch({ a: 'startMinigame' })
  const countInEnd = state.minigame!.startsAt!
  await wait(countInEnd - Date.now() + 200)
  minigame.pump()
  assert.equal(state.minigame!.phase, 'playing')
  const endsBefore = state.minigame!.endsAt!

  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  await wait(25_000)
  minigame.pump()
  assert.equal(state.minigame!.phase, 'playing', 'minigame does not expire while paused')

  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  assert.ok(state.minigame!.endsAt! >= endsBefore + 24_000, 'minigame endsAt shifts forward by paused duration')
  minigame.pump()
  assert.equal(state.minigame!.phase, 'playing')
}, { transcribe: async () => '' }))

test('STT misheard override rewinds cleanly, awards the player, and keeps autoplay on the next question', () => inEnv(async (env) => {
  const { state, hub, reader, judge, rick, bea } = env
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 2, buzzSec: 3, reboundSec: 2, introSec: 12 })
  hub.dispatch({ a: 'setAnswerWindow', sec: 10 })

  await reader.select('one.txt')
  reader.start()
  await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)

  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  assert.equal(state.round.phase, 'LOCKED')

  const verdict = await judge.submit(bea.conn.playerId!, Buffer.from('Harris'), true)
  assert.equal(verdict.ok, true)
  assert.equal('hit' in verdict && verdict.hit, false)
  assert.equal(state.scores[bea.conn.playerId!], -100)

  await until(() => state.reading?.qIndex === 1 && state.round.phase === 'ARMED')
  const recent = rick.last().hostPanel?.recentWrong
  assert.ok(recent, 'recentWrong stays available even after autoplay moved to Q2')
  assert.equal(recent.name, 'Bea')
  assert.equal(recent.transcript, 'Harris')

  hub.handle(rick.conn, { t: 'host', action: { a: 'overrideCorrect', undoId: recent.undoId } })
  assert.equal(state.scores[bea.conn.playerId!], 100, 'penalty reversed and +100 awarded')
  assert.equal(state.round.award?.name, 'Bea')
  assert.equal(state.round.award?.points, 100)
  assert.equal(state.round.spoken, undefined, 'garbled STT transcript cleared')
  assert.equal(state.round.answer, ANSWER_1, 'Q1 answer revealed on override')

  await until(() => state.reading?.qIndex === 1 && state.round.phase === 'ARMED' && !!state.round.fragments?.length)
  assert.equal(state.round.fragments?.[0], 'Which lamp never lit?', 'autoplay continues seamlessly onto Q2 without repeating Q1 or skipping Q2')
}, { transcribe: async () => '' }))

test('room pause freezes Hub night block-introduction auto-dismiss timer', () => inEnv(async (env) => {
  const { state, hub, rick } = env
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 2, buzzSec: 5, reboundSec: 2, introSec: 10 })
  hub.dispatch({
    a: 'setSetlist',
    blocks: [
      { game: 'trivia', options: {}, count: 1, pack: 'one.txt' },
      { game: 'tug', options: { durationSec: 20, value: 100 }, count: 1 },
    ],
  })
  hub.dispatch({ a: 'setlistJump', at: 1 })
  assert.equal(state.arrival?.kind, 'introduction')
  assert.equal(state.arrival.blockAt, 1)

  await wait(4000)
  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  await wait(30_000)
  assert.equal(state.arrival?.kind, 'introduction', 'intro auto-dismiss does not fire while paused')

  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  await wait(4000)
  assert.equal(state.arrival?.kind, 'introduction', 'still has ~6s remaining right after resume')
  await wait(3000)
  assert.equal(state.arrival, undefined, 'intro auto-dismisses after remaining duration elapses')
  assert.equal(state.minigame?.id, 'tug', 'tug match prepares once intro dismisses')
}))

test('undoTo jumps directly back to a wrong verdict and rewindQuestion re-reads the current or prior question', () => inEnv(async (env) => {
  const { state, hub, reader, rick, bea } = env
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  await reader.select('one.txt')
  reader.start()
  await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)

  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  hub.dispatch({ a: 'wrong', neg: 100 })
  const wrongEntry = rick.last().hostPanel!.undo[0]!
  assert.equal(wrongEntry.step, 'wrong')

  hub.dispatch({ a: 'timeUp' })
  hub.dispatch({ a: 'next' })
  assert.equal(state.round.phase, 'IDLE')
  assert.equal(state.scores[bea.conn.playerId!], -100)

  hub.handle(rick.conn, { t: 'host', action: { a: 'undoTo', id: wrongEntry.id } })
  assert.equal(state.round.phase, 'LOCKED', 'restored right before the wrong call')
  assert.equal(state.scores[bea.conn.playerId!], 0)
  assert.equal(rick.last().hostPanel?.leader?.name, 'Bea')

  hub.handle(rick.conn, { t: 'host', action: { a: 'correct' } })
  assert.equal(state.scores[bea.conn.playerId!], 100)

  hub.handle(rick.conn, { t: 'host', action: { a: 'rewindQuestion' } })
  await until(() => state.round.phase === 'ARMED' && !!state.round.fragments?.length)
  assert.ok(state.round.fragments![0].includes('Which island hides'), 'rewindQuestion re-reads Q1 from the start')
}))

test('undoTo + manual correct under autoplay keeps cursor aligned and continues onto Q2', () => inEnv(async (env) => {
  const { state, hub, reader, rick, bea } = env
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 1, buzzSec: 5, reboundSec: 2, introSec: 12 })
  await reader.select('one.txt')
  reader.start()
  await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)

  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  hub.dispatch({ a: 'wrong', neg: 100 })
  const wrongId = rick.last().hostPanel!.undo[0]!.id

  hub.handle(rick.conn, { t: 'host', action: { a: 'undoTo', id: wrongId } })
  assert.equal(state.round.phase, 'LOCKED')
  hub.handle(rick.conn, { t: 'host', action: { a: 'correct' } })
  assert.equal(state.scores[bea.conn.playerId!], 100)

  await until(() => state.reading?.qIndex === 1 && state.round.phase === 'ARMED' && !!state.round.fragments?.length)
  assert.equal(state.round.fragments?.[0], 'Which lamp never lit?', 'autoplay continues onto Q2 without stalling or re-reading Q1')
}))

test('play-starting actions while paused never cause phantom lockouts and in-flight STT waits for resume', () => inEnv(async (env) => {
  const { state, hub, reader, judge, rick, bea } = env
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  hub.dispatch({ a: 'setAnswerWindow', sec: 10 })
  let finishHear!: (text: string) => void
  const hearPending = new Promise<string>((r) => { finishHear = r })
  const slowJudge = new Judge(hub, { transcribe: () => hearPending })
  hub.setJudge(slowJudge)
  hub.setOnChange((s) => {
    reader.onStateChange(s)
    slowJudge.onStateChange()
  })
  slowJudge.prime([ANSWER_1])

  hub.dispatch({ a: 'arm' })
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  assert.equal(state.round.phase, 'LOCKED')

  const pendingSubmit = slowJudge.submit(bea.conn.playerId!, Buffer.from('wav'), false)
  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  finishHear(ANSWER_1)
  const submitRes = await pendingSubmit
  assert.equal(submitRes.ok, true)
  assert.equal(state.round.phase, 'LOCKED', 'in-flight STT verdict does not dispatch while paused')
  assert.equal(state.scores[bea.conn.playerId!], 0)

  await wait(60_000)
  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  assert.equal(state.scores[bea.conn.playerId!], 100, 'buffered STT verdict applies on resume')

  hub.dispatch({ a: 'next' })
  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  await wait(120_000)
  hub.handle(rick.conn, { t: 'host', action: { a: 'arm' } })
  assert.equal(state.pausedAt, undefined, 'arm auto-resumes')
  assert.ok(state.round.armedAt - Date.now() <= ARM_DELAY_MS + 10, 'no 2-minute phantom lockout')
  void judge
}))

test('rewindQuestion reverts penalties on the current question and recentWrong stays visible on rebound buzz', () => inEnv(async (env) => {
  const { state, hub, reader, rick, bea } = env
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  await reader.select('one.txt')
  reader.start()
  await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)

  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  hub.dispatch({ a: 'wrong', neg: 100 })
  assert.equal(state.scores[bea.conn.playerId!], -100)

  await wait(ARM_DELAY_MS + 20)
  buzz(hub, rick.conn)
  await wait(COLLECT_MS + 20)
  assert.equal(rick.last().hostPanel?.leader?.name, 'Rick')
  assert.equal(rick.last().hostPanel?.recentWrong?.name, 'Bea', 'recentWrong stays visible when another player buzzes on rebound')

  hub.handle(rick.conn, { t: 'host', action: { a: 'rewindQuestion' } })
  assert.equal(state.scores[bea.conn.playerId!], 0, 'rewindQuestion reverts the penalty from the current question')
  await until(() => state.round.phase === 'ARMED' && !!state.round.fragments?.length)
  assert.ok(state.round.fragments![0].includes('Which island hides'))
}))

test('isMidGame distinguishes active play from between-game states', () => {
  const s = newState()
  assert.equal(isMidGame(s), false, 'idle quiz floor is between games')

  s.readingActive = true
  assert.equal(isMidGame(s), true, 'active autoplay/reader is mid-game')
  s.readingActive = false

  s.round.phase = 'ARMED'
  assert.equal(isMidGame(s), true, 'armed question is mid-game')

  s.arrival = { id: 'a1', kind: 'lobby', testedPlayerIds: [] }
  assert.equal(isMidGame(s), false, 'arrival lobby is between games')
  s.arrival = undefined

  s.scoresBeat = { id: 'sb1', at: 0, game: 'Quiz', gains: {}, winners: [] }
  assert.equal(isMidGame(s), false, 'scores beat is between games')
  s.scoresBeat = undefined
  s.round.phase = 'IDLE'

  s.minigame = { id: 'tug', matchId: 'm1', phase: 'ready', options: { durationSec: 20, seed: 1 }, participants: [] }
  assert.equal(isMidGame(s), false, 'minigame lobby is between games')
  s.minigame.phase = 'countdown'
  assert.equal(isMidGame(s), true, 'minigame countdown is mid-game')
  s.minigame.phase = 'playing'
  assert.equal(isMidGame(s), true, 'minigame playing is mid-game')
  s.minigame.phase = 'results'
  assert.equal(isMidGame(s), false, 'minigame results is between games')
})

test('auto-pause then overrideCorrect + resume advances autoplay cleanly and Reader.pause uses slow stop', () => inEnv(async (env) => {
  const { state, hub, reader, rick, bea, packDir } = env
  const stopModes: (StopMode | undefined)[] = []
  const trackedSpeech: Speech = {
    async render(dir, text) {
      return { path: `${dir}/${text}`, durationMs: 200 }
    },
    play() {
      let end!: () => void
      const done = new Promise<void>((r) => { end = r })
      return {
        done,
        started: Promise.resolve(),
        stop(mode?: StopMode) {
          stopModes.push(mode)
          end()
        },
      }
    },
  }
  const slowReader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech: trackedSpeech, nextCardMs: 0 })
  hub.setReader(slowReader)
  hub.setOnChange((s) => slowReader.onStateChange(s))
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 1, buzzSec: 5, reboundSec: 2, introSec: 12 })

  await slowReader.select('one.txt')
  slowReader.start()
  await until(() => state.round.phase === 'ARMED' && !!state.round.fragments?.length)

  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  assert.equal(stopModes.at(-1), 'slow', 'pausing requests slow speech wind-down')
  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)

  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  hub.dispatch({ a: 'wrong', neg: 100 })
  const wrongId = rick.last().hostPanel!.recentWrong!.undoId

  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  hub.handle(rick.conn, { t: 'host', action: { a: 'overrideCorrect', undoId: wrongId } })
  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  assert.equal(state.pausedAt, undefined)
  assert.equal(state.scores[bea.conn.playerId!], 100)
  await until(() => state.reading?.qIndex === 1 && state.round.phase === 'ARMED' && !!state.round.fragments?.length)
  assert.equal(state.round.fragments?.[0], 'Which lamp never lit?')

  slowReader.stop()
  void reader
}))

test('pause/resume in lobby or idle with autoplay on does not start reading; rewindQuestion keeps Q1 when reader stopped; recentWrong hides in minigames', () => inEnv(async (env) => {
  const { state, hub, reader, rick, bea } = env
  hub.handle(rick.conn, { t: 'unlockHost', pin: '4829' })
  await reader.select('one.txt')
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 1, buzzSec: 5, reboundSec: 2, introSec: 12 })

  hub.dispatch({ a: 'openLobby' })
  assert.equal(state.arrival?.kind, 'lobby')
  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  assert.equal(state.arrival?.kind, 'lobby', 'resuming in lobby does not yank players out of lobby')
  assert.equal(state.readingActive, false)

  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })
  hub.handle(rick.conn, { t: 'host', action: { a: 'pause' } })
  hub.handle(rick.conn, { t: 'host', action: { a: 'resume' } })
  assert.equal(state.readingActive, false, 'resuming on idle floor without prior reading does not auto-start reader')

  reader.start()
  await until(() => state.round.phase === 'ARMED' && Date.now() >= state.round.armedAt)
  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  hub.dispatch({ a: 'wrong', neg: 100 })
  reader.stop()
  assert.equal(state.readingActive, false)
  assert.equal(state.scores[bea.conn.playerId!], -100)

  const rw = hub.dispatch({ a: 'rewindQuestion' })
  assert.equal(rw.status, 'applied', 'rewindQuestion succeeds on Q1 even when reader was stopped')
  assert.equal(state.scores[bea.conn.playerId!], 0)
  await until(() => state.round.phase === 'ARMED' && !!state.round.fragments?.length)
  assert.ok(state.round.fragments![0].includes('Which island hides'))

  buzz(hub, bea.conn)
  await wait(COLLECT_MS + 20)
  hub.dispatch({ a: 'wrong', neg: 100 })
  reader.stop()
  hub.dispatch({ a: 'next' })
  assert.ok(rick.last().hostPanel?.recentWrong, 'recentWrong visible on quiz floor')

  hub.dispatch({ a: 'prepareMinigame', id: 'tug', options: { durationSec: 20, seed: 1 } })
  assert.equal(rick.last().hostPanel?.recentWrong, undefined, 'stale trivia recentWrong is hidden during minigame')
}))
