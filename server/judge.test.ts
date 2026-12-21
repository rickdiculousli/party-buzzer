import { test as nodeTest, mock } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { Judge, type Transcribe } from './judge.ts'
import { Reader } from './reader.ts'
import { buzz } from './e2e.ts'
import type { Speech } from './speech.ts'
import { ARM_DELAY_MS } from '../shared/protocol.ts'

const STEP_MS = 5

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

async function sleep(ms: number) {
  for (let left = ms; left > 0; left -= STEP_MS) {
    mock.timers.tick(Math.min(STEP_MS, left))
    await new Promise((r) => setImmediate(r))
  }
}

const hostConn: Conn = { id: 'h', role: 'host', send: () => {} }

function rig(transcribe: Transcribe = async () => 'unused') {
  const state = newState()
  state.answerWindowSec = 0
  const hub = new Hub(state, { collectMs: 40, revealMs: 10 })
  const judge = new Judge(hub, { transcribe })
  hub.setOnChange(() => judge.onStateChange())
  const ada: Conn = { id: 'a', role: 'player', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada' })
  return { state, hub, judge, ada }
}

async function lockIn(hub: Hub, ada: Conn): Promise<void> {
  hub.handle(hostConn, { t: 'host', action: { a: 'arm' } })
  const armedAt = hub.state.round.armedAt
  await sleep(armedAt - Date.now() + 5)
  buzz(hub, ada, armedAt)
  await sleep(80)
  assert.equal(hub.state.round.phase, 'LOCKED')
}

test('a lock while primed opens the window; open-ended when the timeout is off', async () => {
  let primedCalls = 0
  const state = newState()
  state.answerWindowSec = 0
  const hub = new Hub(state, { collectMs: 40, revealMs: 10 })
  const judge = new Judge(hub, { transcribe: async () => 'unused', onPrime: () => { primedCalls += 1 } })
  hub.setOnChange(() => judge.onStateChange())
  const ada: Conn = { id: 'a', role: 'player', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada' })
  judge.prime(['Vermont'])
  assert.equal(primedCalls, 1)
  await lockIn(hub, ada)
  assert.deepEqual(state.round.judge, {})
})

test('a timeout setting puts a server-domain deadline on the window', async () => {
  const { state, hub, judge, ada } = rig()
  state.answerWindowSec = 5
  judge.prime(['Vermont'])
  const before = Date.now()
  await lockIn(hub, ada)
  const until = state.round.judge?.until ?? 0
  assert.ok(until >= before + 5000 && until <= Date.now() + 5000, `until=${until}`)
})

test('a matching answer scores correct through the ordinary host path', async () => {
  const { state, hub, judge, ada } = rig()
  judge.prime(['Vermont', 'VT'])
  await lockIn(hub, ada)
  const res = await judge.submit(ada.playerId!, Buffer.from('uh, vermont?'), true)
  assert.deepEqual(res, { ok: true, hit: true, transcript: 'uh, vermont?' })
  assert.equal(state.round.phase, 'IDLE')
  assert.deepEqual(state.round.award, { name: 'Ada', playerId: ada.playerId, points: 100 })
  assert.equal(state.scores[ada.playerId!], 100)
  assert.deepEqual(state.round.spoken, { name: 'Ada', transcript: 'uh, vermont?', hit: true })
  assert.equal(state.round.judge, undefined, 'the verdict ended the window')
})

test('a miss is a wrong at full value, and the rebound re-arms', async () => {
  const { state, hub, judge, ada } = rig()
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  const res = await judge.submit(ada.playerId!, Buffer.from('new hampshire'), true)
  assert.deepEqual(res, { ok: true, hit: false, transcript: 'new hampshire' })
  assert.equal(state.round.phase, 'ARMED', 'rebound')
  assert.equal(state.scores[ada.playerId!], -100)
  assert.equal(state.round.judge, undefined)
  assert.deepEqual(state.round.spoken, { name: 'Ada', transcript: 'new hampshire', hit: false })
})

test('with the box driving, a miss holds the rebound shut until it is opened', async () => {
  const { state, hub, judge, ada } = rig()
  state.autoplay = { on: true, nextSec: 5, buzzSec: 5, reboundSec: 4, introSec: 12 }
  state.readingActive = true
  state.reading = {
    pack: 'p.txt', qIndex: 0, qTotal: 1, fragIndex: 0, fragTotal: 1,
    paused: false,
  }
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  await judge.submit(ada.playerId!, Buffer.from('new hampshire'), true)

  assert.equal(state.round.held, true, 'held, not armed')
  assert.equal(state.round.phase, 'LOCKED')
  assert.equal(state.scores[ada.playerId!], -100, 'scored all the same')

  await sleep(20)
  assert.equal(state.round.judge, undefined, 'no window reopens during the hold')

  const bo: Conn = { id: 'b', role: 'player', send: () => {} }
  hub.handle(bo, { t: 'hello', role: 'player', name: 'Bo' })
  buzz(hub, bo)
  assert.equal(state.round.order.length, 0, 'the buzz is refused')

  assert.deepEqual(
    state.round.spoken,
    { name: 'Ada', transcript: 'new hampshire', hit: false },
    'up for all of the hold',
  )
  hub.handle(hostConn, { t: 'host', action: { a: 'rebound' } })
  assert.equal(state.round.phase, 'ARMED', 'now it opens')
  assert.equal(state.round.held, undefined)
  assert.ok(state.round.armedAt > Date.now(), 'and it is scheduled ahead, like any arm')
  assert.equal(state.round.spoken, undefined, 'and the miss comes down with it')
})

test('a rebound nobody held keeps the transcript until someone takes the question', async () => {
  const { state, hub, judge, ada } = rig()
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  await judge.submit(ada.playerId!, Buffer.from('new hampshire'), true)
  assert.equal(state.round.phase, 'ARMED', 'rebound, unheld')
  assert.equal(state.round.spoken?.transcript, 'new hampshire')

  const bo: Conn = { id: 'b', role: 'player', send: () => {} }
  hub.handle(bo, { t: 'hello', role: 'player', name: 'Bo' })
  await sleep(ARM_DELAY_MS + 5)
  buzz(hub, bo)
  assert.equal(state.round.phase, 'COLLECTING', 'Bo is in')
  assert.equal(state.round.spoken, undefined, 'and the miss goes with the handover')
})

test('silence past the window lapses to the same wrong', async () => {
  const { state, hub, judge, ada } = rig()
  state.answerWindowSec = 0.05
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  await sleep(150)
  assert.equal(state.round.phase, 'ARMED', 'lapsed to a rebound')
  assert.equal(state.scores[ada.playerId!], -100)
  assert.deepEqual(state.round.spoken, { name: 'Ada', transcript: '', hit: false })
})

test('anything that is not the leader in the open window is refused', async () => {
  const { hub, judge, ada } = rig()
  const bo: Conn = { id: 'b', role: 'player', send: () => {} }
  hub.handle(bo, { t: 'hello', role: 'player', name: 'Bo' })
  judge.prime(['Vermont'])
  assert.deepEqual(await judge.submit(ada.playerId!, Buffer.from('x'), true), { ok: false },
    'no window open yet')
  await lockIn(hub, ada)
  assert.deepEqual(await judge.submit(bo.playerId!, Buffer.from('vermont'), true), { ok: false },
    'not the leader')
})

test('a host W mid-transcription wins; the late verdict drops in the judge', async () => {
  let release: (t: string | null) => void = () => {}
  const slow: Transcribe = () => new Promise((r) => (release = r))
  const { state, hub, judge, ada } = rig(slow)
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  const pending = judge.submit(ada.playerId!, Buffer.from('RIFF….'), false)
  await sleep(10)
  hub.handle(hostConn, { t: 'host', action: { a: 'wrong', neg: 100 } })
  assert.equal(state.round.phase, 'ARMED')
  release('vermont')
  assert.deepEqual(await pending, { ok: false })
  assert.equal(state.round.phase, 'ARMED', 'the late verdict did not score')
  assert.equal(state.round.spoken, undefined, 'nor showed its transcript')
  assert.equal(state.scores[ada.playerId!], -100, 'and did not dock twice')
  assert.equal(state.round.lockedOut.length, 1)
})

test('a transcript cannot score a later question led by the same player', async () => {
  let release!: (text: string) => void
  const { state, hub, judge, ada } = rig(() => new Promise((r) => { release = r }))
  judge.prime(['old answer'])
  await lockIn(hub, ada)
  const old = judge.submit(ada.playerId!, Buffer.from('audio'), false)
  hub.handle(hostConn, { t: 'host', action: { a: 'next' } })
  judge.prime(['new answer'])
  await lockIn(hub, ada)
  release('old answer')
  assert.deepEqual(await old, { ok: false })
  assert.equal(state.round.phase, 'LOCKED')
  assert.equal(state.scores[ada.playerId!], 0)
  assert.equal(state.round.spoken, undefined)
  assert.ok(state.round.judge, 'the new attempt still offers its answer window')
})

test('submitting consumes the window through reentrant broadcasts and later changes', async () => {
  let release!: (text: string) => void
  const { state, hub, judge, ada } = rig(() => new Promise((r) => { release = r }))
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  const pending = judge.submit(ada.playerId!, Buffer.from('audio'), false)
  hub.handle(hostConn, { t: 'host', action: { a: 'setValue', value: 200 } })
  assert.equal(state.round.judge, undefined, 'transcribing does not reopen push-to-talk')
  assert.deepEqual(await judge.submit(ada.playerId!, Buffer.from('Vermont'), true), { ok: false })
  release('Vermont')
  assert.equal((await pending).ok, true)
})

test('undo invalidates a transcript even when it restores the same locked leader', async () => {
  let release!: (text: string) => void
  const { state, hub, judge, ada } = rig(() => new Promise((r) => { release = r }))
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  const pending = judge.submit(ada.playerId!, Buffer.from('audio'), false)
  hub.handle(hostConn, { t: 'host', action: { a: 'correct' } })
  hub.handle(hostConn, { t: 'host', action: { a: 'undo' } })
  release('Vermont')
  assert.deepEqual(await pending, { ok: false })
  assert.equal(state.round.phase, 'LOCKED')
  assert.equal(state.scores[ada.playerId!], 0)
})

test('the audio path hands transcribe a wav file and primed hints, and cleans up', async () => {
  let seen = ''
  let seenHints: string[] | undefined
  const peek: Transcribe = async (path, hints) => {
    seen = path
    seenHints = hints
    assert.ok(existsSync(path), 'the file exists while transcribe runs')
    return 'VT'
  }
  const { state, hub, judge, ada } = rig(peek)
  judge.prime(['Vermont', 'VT'])
  await lockIn(hub, ada)
  const res = await judge.submit(ada.playerId!, Buffer.from('RIFF….'), false)
  assert.equal(res.ok, true)
  assert.ok(seen.endsWith('.wav'))
  assert.deepEqual(seenHints, ['Vermont', 'VT'])
  assert.equal(existsSync(seen), false, 'the temp file is gone afterwards')
  assert.equal(state.round.award?.points, 100)
})

test('wrong audio answers save only when saveWrongSpoken is enabled, while hits never do', async () => {
  const debugDir = mkdtempSync(join(tmpdir(), 'pb-wrong-spoken-'))
  try {
    const state = newState()
    state.answerWindowSec = 0
    const hub = new Hub(state, { collectMs: 40, revealMs: 10 })
    let reply = 'eagle'
    const judge = new Judge(hub, { transcribe: async () => reply, debugDir })
    hub.setOnChange(() => judge.onStateChange())
    const ada: Conn = { id: 'a', role: 'player', send: () => {} }
    hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada' })

    judge.prime(['Aglet', 'aglets'])
    await lockIn(hub, ada)
    const ignored = await judge.submit(ada.playerId!, Buffer.from('RIFF-OFF'), false)
    assert.deepEqual(ignored, { ok: true, hit: false, transcript: 'eagle' })
    assert.equal(readdirSync(debugDir).length, 0, 'off by default')

    hub.handle(hostConn, { t: 'act', act: 'saveWrongSpoken', data: true })
    assert.equal(state.saveWrongSpoken, true)
    hub.handle(hostConn, { t: 'host', action: { a: 'next' } })
    judge.prime(['Aglet', 'aglets'])
    await lockIn(hub, ada)
    const miss = await judge.submit(ada.playerId!, Buffer.from('RIFF-WRONG'), false)
    assert.deepEqual(miss, { ok: true, hit: false, transcript: 'eagle' })

    const files = readdirSync(debugDir)
    const wavs = files.filter((f) => f.endsWith('.wav'))
    assert.equal(wavs.length, 1)
    assert.equal(readFileSync(join(debugDir, wavs[0]), 'utf8'), 'RIFF-WRONG')
    const lines = readFileSync(join(debugDir, 'log.jsonl'), 'utf8').trim().split('\n')
    assert.equal(lines.length, 1)
    const entry = JSON.parse(lines[0]) as {
      player: string
      transcript: string
      answers: string[]
      file: string
      bytes: number
    }
    assert.equal(entry.player, 'Ada')
    assert.equal(entry.transcript, 'eagle')
    assert.deepEqual(entry.answers, ['Aglet', 'aglets'])
    assert.equal(entry.file, wavs[0])
    assert.equal(entry.bytes, 'RIFF-WRONG'.length)

    reply = 'eaglet'
    hub.handle(hostConn, { t: 'host', action: { a: 'next' } })
    judge.prime(['Aglet', 'aglets'])
    await lockIn(hub, ada)
    const hit = await judge.submit(ada.playerId!, Buffer.from('RIFF-RIGHT'), false)
    assert.deepEqual(hit, { ok: true, hit: true, transcript: 'eaglet' })
    assert.equal(readdirSync(debugDir).filter((f) => f.endsWith('.wav')).length, 1)
  } finally {
    rmSync(debugDir, { recursive: true, force: true })
  }
})

test('a transcription slower than the rebound does not score the new leader', async () => {
  let release: (t: string | null) => void = () => {}
  const slow: Transcribe = () => new Promise((r) => (release = r))
  const { state, hub, judge, ada } = rig(slow)
  const bo: Conn = { id: 'b', role: 'player', send: () => {} }
  hub.handle(bo, { t: 'hello', role: 'player', name: 'Bo' })
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  const pending = judge.submit(ada.playerId!, Buffer.from('RIFF….'), false)
  await sleep(10)
  hub.handle(hostConn, { t: 'host', action: { a: 'wrong', neg: 100 } })
  assert.equal(state.round.phase, 'ARMED')
  const armedAt = state.round.armedAt
  await sleep(armedAt - Date.now() + 5)
  buzz(hub, bo, armedAt)
  await sleep(80)
  assert.equal(state.round.phase, 'LOCKED')
  assert.equal(state.round.order[0]?.playerId, bo.playerId)

  release('vermont')
  assert.deepEqual(await pending, { ok: false })
  assert.equal(state.round.spoken, undefined, 'the stale transcript never showed')
  assert.equal(state.round.phase, 'LOCKED', "Bo's round is undisturbed")
  assert.equal(state.scores[bo.playerId!], 0)
  assert.equal(state.scores[ada.playerId!], -100, "Ada's dock stands, no double")
})

function fakeSpeech(): Speech {
  return {
    render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: 10 }),
    play: () => ({ done: Promise.resolve(), started: Promise.resolve(), stop: () => {} }),
  }
}

test('the reader primes at arm and unprimes at stop — the full loop in-process', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-judge-'))
  writeFileSync(join(packDir, 'one.txt'), 'A question. / More of it.\nA: gold | the gold one\n')
  const state = newState()
  state.answerWindowSec = 0
  const hub = new Hub(state, { collectMs: 40, revealMs: 10 })
  const judge = new Judge(hub, { transcribe: async () => 'unused' })
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech: fakeSpeech(), judge })
  hub.setOnChange((s) => {
    reader.onStateChange(s)
    judge.onStateChange()
  })
  const ada: Conn = { id: 'a', role: 'player', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada' })

  await reader.select('one.txt')
  reader.start()
  await sleep(ARM_DELAY_MS + 30)
  buzz(hub, ada, state.round.armedAt)
  await sleep(80)
  assert.ok(state.round.judge !== undefined, 'primed at arm, the window opened')

  const res = await judge.submit(ada.playerId!, Buffer.from('the gold one'), true)
  assert.equal(res.ok, true)
  if (res.ok) assert.equal(res.hit, true)

  reader.stop()
  await reader.settled()
  assert.equal(state.round.judge, undefined, 'stop unprimed and closed')
})
