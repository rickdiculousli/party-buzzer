import { test as nodeTest, mock } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { Judge, MID_ATTEMPT_UPLOAD_SLACK_MS, PAUSE_TALKING_FLOOR_MS, RETRY_GRACE_FLOOR_MS, type Transcribe } from './judge.ts'
import { Reader } from './reader.ts'
import { buzz } from './e2e.ts'
import type { Speech } from './speech.ts'
import { ARM_DELAY_MS, MID_ATTEMPT_GRACE_MS } from '../shared/protocol.ts'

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

test('submitting locks the window while transcribing through reentrant broadcasts and later changes', async () => {
  let release!: (text: string) => void
  const { state, hub, judge, ada } = rig(() => new Promise((r) => { release = r }))
  state.answerWindowSec = 10
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  const pending = judge.submit(ada.playerId!, Buffer.from('audio'), false)
  hub.handle(hostConn, { t: 'host', action: { a: 'setValue', value: 200 } })
  assert.deepEqual(state.round.judge, { checking: true }, 'transcribing pauses the deadline while keeping Talk mounted and marked checking')
  assert.deepEqual(await judge.submit(ada.playerId!, Buffer.from('Vermont'), true), { ok: false })
  release('Vermont')
  assert.equal((await pending).ok, true)
  assert.equal(state.round.judge, undefined, 'verdict closes the window')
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
  if (res.ok && 'hit' in res) assert.equal(res.hit, true)

  reader.stop()
  await reader.settled()
  assert.equal(state.round.judge, undefined, 'stop unprimed and closed')
})

test('empty and false-start transcripts retry, pause the countdown during STT, and allow unlimited retries while time remains', async () => {
  let release!: (t: string | null) => void
  const { state, hub, judge, ada } = rig(() => new Promise((r) => { release = r }))
  state.answerWindowSec = 10
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(2000)
  const first = judge.submit(ada.playerId!, Buffer.from('RIFF'), false)
  assert.deepEqual(state.round.judge, { checking: true }, 'countdown paused during STT')
  await sleep(1500)
  release('')
  assert.deepEqual(await first, { ok: true, retry: true, reason: 'empty', transcript: '', finalTry: false })
  assert.equal(state.round.phase, 'LOCKED')
  assert.equal(state.round.spoken, undefined)
  assert.equal(state.scores[ada.playerId!], 0)
  const resumedLeft = (state.round.judge?.until ?? 0) - Date.now()
  assert.ok(resumedLeft >= 7900 && resumedLeft <= 8100, `expected ~8000ms left after pausing STT, got ${resumedLeft}`)

  await sleep(1000)
  const second = judge.submit(ada.playerId!, Buffer.from('RIFF'), false)
  release('uhh wate a secnd, sorry')
  assert.deepEqual(await second, {
    ok: true,
    retry: true,
    reason: 'false-start',
    transcript: 'uhh wate a secnd, sorry',
    finalTry: false,
  })
  assert.equal(state.round.phase, 'LOCKED')

  const third = judge.submit(ada.playerId!, Buffer.from('RIFF'), false)
  release('oops my finger slipped')
  assert.deepEqual(await third, {
    ok: true,
    retry: true,
    reason: 'false-start',
    transcript: 'oops my finger slipped',
    finalTry: false,
  })

  const fourth = judge.submit(ada.playerId!, Buffer.from('RIFF'), false)
  release('Vermont')
  assert.deepEqual(await fourth, { ok: true, hit: true, transcript: 'Vermont' })
  assert.equal(state.round.phase, 'IDLE')
  assert.equal(state.scores[ada.playerId!], 100)
})

test('a matching answer still wins immediately even when the answer is a false-start word or preceded by filler', async () => {
  const { state, hub, judge, ada } = rig()
  state.answerWindowSec = 10
  judge.prime(['Sorry'])
  await lockIn(hub, ada)
  const res = await judge.submit(ada.playerId!, Buffer.from('sorry'), true)
  assert.deepEqual(res, { ok: true, hit: true, transcript: 'sorry' })
  assert.equal(state.round.phase, 'IDLE')
  assert.equal(state.scores[ada.playerId!], 100)

  hub.handle(hostConn, { t: 'host', action: { a: 'next' } })
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  const withFiller = await judge.submit(ada.playerId!, Buffer.from("I don't know, Vermont?"), true)
  assert.deepEqual(withFiller, { ok: true, hit: true, transcript: "I don't know, Vermont?" })
  assert.equal(state.round.phase, 'IDLE')
  assert.equal(state.scores[ada.playerId!], 200)

  hub.handle(hostConn, { t: 'host', action: { a: 'next' } })
  judge.prime(['Vermont'])
  await lockIn(hub, ada)
  const wrongAfterFiller = await judge.submit(ada.playerId!, Buffer.from("I don't know, New Hampshire"), true)
  assert.deepEqual(wrongAfterFiller, { ok: true, hit: false, transcript: "I don't know, New Hampshire" })
  assert.equal(state.round.phase, 'ARMED', 'a real wrong guess after filler still scores wrong')
  assert.equal(state.scores[ada.playerId!], 100)
})

test('a retry with less than the grace floor bumps the clock once and makes the next attempt final', async () => {
  const { state, hub, judge, ada } = rig()
  state.answerWindowSec = 10
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(9200)
  const first = await judge.submit(ada.playerId!, Buffer.from('uh'), true)
  assert.deepEqual(first, { ok: true, retry: true, reason: 'false-start', transcript: 'uh', finalTry: true })
  const left = (state.round.judge?.until ?? 0) - Date.now()
  assert.ok(left >= RETRY_GRACE_FLOOR_MS - 50 && left <= RETRY_GRACE_FLOOR_MS + 50, `left=${left}`)
  assert.equal(state.round.phase, 'LOCKED')

  const second = await judge.submit(ada.playerId!, Buffer.from('oops'), true)
  assert.deepEqual(second, { ok: true, hit: false, transcript: 'oops' })
  assert.equal(state.round.phase, 'ARMED', 'grace-triggered retry made this the final try')
  assert.equal(state.scores[ada.playerId!], -100)
})

test('mid-attempt talking gets a 1-second grace past timeout, and counts as final try', async () => {
  const { state, hub, judge, ada } = rig()
  hub.setJudge(judge)
  state.answerWindowSec = 5
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(4600)
  hub.handle(ada, { t: 'talking', active: true })
  await sleep(900)
  assert.equal(state.round.phase, 'LOCKED', 'still open 500 ms into mid-attempt grace')
  hub.handle(ada, { t: 'talking', active: false })
  await sleep(200)
  const res = await judge.submit(ada.playerId!, Buffer.from('Vermont'), true)
  assert.deepEqual(res, { ok: true, hit: true, transcript: 'Vermont' })
  assert.equal(state.scores[ada.playerId!], 100)
})

test('an empty or false-start submission from mid-attempt grace scores wrong with no second grace', async () => {
  const { state, hub, judge, ada } = rig()
  hub.setJudge(judge)
  state.answerWindowSec = 5
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(4800)
  hub.handle(ada, { t: 'talking', active: true })
  await sleep(500)
  assert.equal(state.round.phase, 'LOCKED')
  const res = await judge.submit(ada.playerId!, Buffer.from('uh'), true)
  assert.deepEqual(res, { ok: true, hit: false, transcript: 'uh' })
  assert.equal(state.round.phase, 'ARMED', 'mid-attempt grace is already final try')
  assert.equal(state.scores[ada.playerId!], -100)
})

test('releasing during mid-attempt grace without uploading lapses promptly after upload slack', async () => {
  const { state, hub, judge, ada } = rig()
  hub.setJudge(judge)
  state.answerWindowSec = 5
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(4900)
  hub.handle(ada, { t: 'talking', active: true })
  await sleep(200)
  assert.equal(state.round.phase, 'LOCKED')
  hub.handle(ada, { t: 'talking', active: false })
  await sleep(MID_ATTEMPT_UPLOAD_SLACK_MS + 50)
  assert.equal(state.round.phase, 'ARMED', 'lapsed after upload slack')
  assert.equal(state.scores[ada.playerId!], -100)
})

test('holding past the full 1-second mid-attempt grace and slack lapses', async () => {
  const { state, hub, judge, ada } = rig()
  hub.setJudge(judge)
  state.answerWindowSec = 5
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(4900)
  hub.handle(ada, { t: 'talking', active: true })
  await sleep(100 + MID_ATTEMPT_GRACE_MS + MID_ATTEMPT_UPLOAD_SLACK_MS + 50)
  assert.equal(state.round.phase, 'ARMED')
  assert.equal(state.scores[ada.playerId!], -100)
})

test('pausing mid-STT on a retry resumes the window cleanly instead of stashing a verdict', async () => {
  let release!: (t: string | null) => void
  const { state, hub, judge, ada } = rig(() => new Promise((r) => { release = r }))
  hub.setJudge(judge)
  state.answerWindowSec = 10
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(9200)
  const pending = judge.submit(ada.playerId!, Buffer.from('RIFF'), false)
  hub.handle(hostConn, { t: 'host', action: { a: 'pause' } })
  release('oops')
  assert.deepEqual(await pending, { ok: true, retry: true, reason: 'false-start', transcript: 'oops', finalTry: true })
  assert.equal(state.round.phase, 'LOCKED')

  await sleep(5000)
  assert.equal(state.round.phase, 'LOCKED', 'still paused, did not lapse')

  hub.handle(hostConn, { t: 'host', action: { a: 'resume' } })
  const left = (state.round.judge?.until ?? 0) - Date.now()
  assert.ok(left >= RETRY_GRACE_FLOOR_MS - 50 && left <= RETRY_GRACE_FLOOR_MS + 50, `resumed with grace floor, left=${left}`)
  const final = await judge.submit(ada.playerId!, Buffer.from('uh'), true)
  assert.deepEqual(final, { ok: true, hit: false, transcript: 'uh' })
  assert.equal(state.round.phase, 'ARMED', 'graceTriggered survived pause/resume')
})

test('untimed answer windows retry without triggering a grace floor', async () => {
  const { state, hub, judge, ada } = rig()
  state.answerWindowSec = 0
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  const first = await judge.submit(ada.playerId!, Buffer.from(''), true)
  assert.deepEqual(first, { ok: true, retry: true, reason: 'empty', transcript: '', finalTry: false })
  const second = await judge.submit(ada.playerId!, Buffer.from('hold on'), true)
  assert.deepEqual(second, { ok: true, retry: true, reason: 'false-start', transcript: 'hold on', finalTry: false })
  const third = await judge.submit(ada.playerId!, Buffer.from('Vermont'), true)
  assert.deepEqual(third, { ok: true, hit: true, transcript: 'Vermont' })
  assert.equal(state.scores[ada.playerId!], 100)
})

test('pausing during mid-attempt grace resumes as a pressable final try with fresh until', async () => {
  const { state, hub, judge, ada } = rig()
  hub.setJudge(judge)
  state.answerWindowSec = 5
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(4600)
  hub.handle(ada, { t: 'talking', active: true })
  await sleep(700)
  assert.equal(state.round.phase, 'LOCKED', 'in mid-attempt grace')

  hub.handle(hostConn, { t: 'host', action: { a: 'pause' } })
  await sleep(10_000)
  assert.equal(state.round.phase, 'LOCKED', 'did not lapse while paused')

  hub.handle(hostConn, { t: 'host', action: { a: 'resume' } })
  assert.equal(state.round.judge?.final, true, 'marked as final try on resume')
  const left = (state.round.judge?.until ?? 0) - Date.now()
  assert.ok(left >= RETRY_GRACE_FLOOR_MS - 50 && left <= RETRY_GRACE_FLOOR_MS + 50, `fresh pressable window, left=${left}`)

  const miss = await judge.submit(ada.playerId!, Buffer.from('uh'), true)
  assert.deepEqual(miss, { ok: true, hit: false, transcript: 'uh' })
  assert.equal(state.round.phase, 'ARMED', 'final try does not grant another retry')
})

test('pausing while actively talking near timeout gives time to reopen the mic on resume without stripping retries', async () => {
  const { state, hub, judge, ada } = rig()
  hub.setJudge(judge)
  state.answerWindowSec = 10
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(9700)
  hub.handle(ada, { t: 'talking', active: true })
  hub.handle(hostConn, { t: 'host', action: { a: 'pause' } })
  await sleep(5000)
  hub.handle(hostConn, { t: 'host', action: { a: 'resume' } })

  const left = (state.round.judge?.until ?? 0) - Date.now()
  assert.ok(left >= PAUSE_TALKING_FLOOR_MS - 50 && left <= PAUSE_TALKING_FLOOR_MS + 50, `left=${left}`)
  assert.equal(state.round.judge?.final, undefined, 'host pause did not strip retry rights')

  const retry = await judge.submit(ada.playerId!, Buffer.from('oops'), true)
  assert.deepEqual(retry, { ok: true, retry: true, reason: 'false-start', transcript: 'oops', finalTry: true })
})

test('pausing and resuming before STT finishes keeps checking true and delivers retry cleanly', async () => {
  let release!: (t: string | null) => void
  const { state, hub, judge, ada } = rig(() => new Promise((r) => { release = r }))
  hub.setJudge(judge)
  state.answerWindowSec = 10
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(9200)
  const pending = judge.submit(ada.playerId!, Buffer.from('RIFF'), false)
  assert.deepEqual(state.round.judge, { checking: true })

  hub.handle(hostConn, { t: 'host', action: { a: 'pause' } })
  await sleep(2000)
  hub.handle(hostConn, { t: 'host', action: { a: 'resume' } })
  assert.deepEqual(state.round.judge, { checking: true }, 'phone remounts still in Checking while STT runs')
  assert.deepEqual(await judge.submit(ada.playerId!, Buffer.from('Vermont'), true), { ok: false })

  release('uh')
  assert.deepEqual(await pending, { ok: true, retry: true, reason: 'false-start', transcript: 'uh', finalTry: true })
  assert.equal(state.round.judge?.checking, undefined)
  assert.equal(state.round.judge?.final, true)
  const left = (state.round.judge?.until ?? 0) - Date.now()
  assert.ok(left >= RETRY_GRACE_FLOOR_MS - 50 && left <= RETRY_GRACE_FLOOR_MS + 50, `left=${left}`)
})

test('pausing during final-try grace preserves final flag and shifts until on resume', async () => {
  const { state, hub, judge, ada } = rig()
  hub.setJudge(judge)
  state.answerWindowSec = 10
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  await sleep(9200)
  await judge.submit(ada.playerId!, Buffer.from('uh'), true)
  assert.equal(state.round.judge?.final, true)

  await sleep(500)
  hub.handle(hostConn, { t: 'host', action: { a: 'pause' } })
  await sleep(4000)
  hub.handle(hostConn, { t: 'host', action: { a: 'resume' } })

  assert.equal(state.round.judge?.final, true, 'final flag survives pause/resume')
  const left = (state.round.judge?.until ?? 0) - Date.now()
  assert.ok(left >= 2400 && left <= 2600, `left=${left}`)
})

test('pausing mid-STT when STT finishes with a verdict dispatches the verdict on resume', async () => {
  let release!: (t: string | null) => void
  const { state, hub, judge, ada } = rig(() => new Promise((r) => { release = r }))
  hub.setJudge(judge)
  state.answerWindowSec = 10
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  const pending = judge.submit(ada.playerId!, Buffer.from('RIFF'), false)
  hub.handle(hostConn, { t: 'host', action: { a: 'pause' } })
  release('Vermont')
  assert.deepEqual(await pending, { ok: true, hit: true, transcript: 'Vermont' })
  assert.equal(state.round.phase, 'LOCKED', 'verdict held while paused')
  assert.equal(state.round.judge, undefined)

  hub.handle(hostConn, { t: 'host', action: { a: 'resume' } })
  assert.equal(state.round.phase, 'IDLE')
  assert.equal(state.scores[ada.playerId!], 100)
})

test('host scoring wrong into autoplay hold closes the active judge window and timer', async () => {
  const { state, hub, judge, ada } = rig()
  hub.setJudge(judge)
  state.autoplay = { on: true, nextSec: 5, buzzSec: 5, reboundSec: 4, introSec: 12 }
  state.readingActive = true
  state.reading = { pack: 'p.txt', qIndex: 0, qTotal: 1, fragIndex: 0, fragTotal: 1, paused: false }
  state.answerWindowSec = 5
  judge.prime(['Vermont'])
  await lockIn(hub, ada)

  hub.handle(hostConn, { t: 'host', action: { a: 'wrong', neg: 100 } })
  assert.equal(state.round.held, true)
  assert.equal(state.round.phase, 'LOCKED')
  assert.equal(state.round.order.length, 0)
  await sleep(6000)
  assert.equal(state.scores[ada.playerId!], -100, 'no stale lapse fired after held wrong')
})
