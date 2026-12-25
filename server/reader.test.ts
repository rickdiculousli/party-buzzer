import { test as nodeTest, mock } from 'node:test'
import type { TestOptions } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub } from './hub.ts'
import { newState } from './state.ts'
import { CUTOFF_MAX_MS, NEXT_CUE, nextCueFor, Reader, WRONG_QUIP_MAX_MS } from './reader.ts'
import { buzz } from './e2e.ts'
import type { Speech } from './speech.ts'
import { ARM_DELAY_MS, COLLECT_MS } from '../shared/protocol.ts'
import { momentOf, phoneOf, wallOf } from '../shared/wall.ts'
import { answerAct } from '../shared/answers.ts'
import { LANDSLIDE_MS } from '../shared/landslide.ts'

const STEP_MS = 5

function test(name: string, fn: () => Promise<void>): void
function test(name: string, opts: TestOptions, fn: (t: import('node:test').TestContext) => Promise<void>): void
function test(name: string, a: TestOptions | (() => Promise<void>), b?: (t: import('node:test').TestContext) => Promise<void>) {
  const opts = typeof a === 'function' ? {} : a
  const fn = (typeof a === 'function' ? a : b) as (t: import('node:test').TestContext) => Promise<void>
  nodeTest(name, opts, async (t) => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
    try {
      await fn(t)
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

async function until(ok: () => boolean, ms = 5000) {
  for (let left = ms; !ok(); left -= STEP_MS) {
    assert.ok(left > 0, 'timed out')
    await wait(STEP_MS)
  }
}

async function settled(reader: Reader) {
  let done = false
  const finished = reader.settled().then(() => { done = true })
  while (!done) await wait(STEP_MS)
  await finished
}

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

function rig(packBody: string) {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-'))
  writeFileSync(join(packDir, 'one.txt'), packBody)
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech,
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  return { hub, state, reader, speech }
}

const PACK = 'V: 300\nFirst fragment. / Second fragment.\nA: gold\n'

test('selecting a pack renders every fragment and publishes progress', async () => {
  const { state, reader } = rig(PACK)
  await reader.select('one.txt')
  assert.equal(state.reading?.pack, 'one.txt')
  assert.equal(state.reading?.qTotal, 1)
  assert.equal(state.reading?.rendering, undefined, 'rendering clears when done')
})

test('the host waits for the first question, not the whole pack', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-warm-'))
  writeFileSync(packDir + '/one.txt', 'V: 100\nAlpha.\nA: a\n\nV: 100\nBeta.\nA: b\n')
  const held: (() => void)[] = []
  const state = newState()
  const hub = new Hub(state)
  const speech: Speech = {
    render: async (_dir, text) => {
      if (text.startsWith('Beta')) await new Promise<void>((r) => held.push(r))
      return { path: `/fake/${text}`, durationMs: 10 }
    },
    play: () => ({ done: Promise.resolve(), started: Promise.resolve(), stop: () => {} }),
  }
  const reader = new Reader(hub, { packDir, cacheDir: packDir + '/.cache', speech })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)

  await reader.select('one.txt')
  assert.equal(state.reading?.qTotal, 2)
  assert.deepEqual(state.reading?.rendering, { done: 1, total: 2 }, 'the rest is still coming')

  reader.start()
  while (!state.round.fragments?.length) await wait(5)
  assert.deepEqual(state.round.fragments, ['Alpha.'], 'question one plays against a half-made pack')

  hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'host', action: { a: 'next' } })
  await wait(ARM_DELAY_MS + 40)
  assert.equal(state.round.fragments?.length ?? 0, 0, 'nothing spoken while it is unrendered')

  held.forEach((r) => r())
  while (!state.round.fragments?.length) await wait(5)
  assert.deepEqual(state.round.fragments, ['Beta.'], 'and it reads once the audio lands')
  reader.stop()
  await settled(reader)
})

test('reading a question arms it, speaks each fragment, and pushes them in order', async () => {
  const { state, reader, speech } = rig(PACK)
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 2) await wait(5)
  reader.stop()
  await settled(reader)

  assert.equal(state.round.value, 300, 'the pack value drives the round')
  assert.deepEqual(speech.spoken, ['First fragment.', 'Second fragment.'])
  assert.deepEqual(state.round.fragments, ['First fragment.', 'Second fragment.'])
})

test('power closes after the configured fragment', async () => {
  const { hub, state, reader } = rig(PACK)
  hub.handle({ id: 'h', role: 'host', send: () => {} }, {
    t: 'host',
    action: { a: 'setMode', id: 'quizbowl', options: { powerAfterFragment: 1 } },
  })
  await reader.select('one.txt')
  reader.start()
  while (
    (state.game.moduleState as { powerEndsAt?: number }).powerEndsAt === undefined
  ) {
    await wait(5)
  }
  reader.stop()
  await settled(reader)

  const ms = state.game.moduleState as { powerEndsAt?: number }
  assert.ok(ms.powerEndsAt, 'the mode closed power at the fragment boundary')
})

test('pausing an unfinished fragment does not complete the mode boundary', { timeout: 3000 }, async (t) => {
  const { hub, reader, speech } = rig(PACK)
  t.after(() => reader.stop())
  let finish = () => {}
  speech.play = (path) => {
    speech.spoken.push(path)
    const done = new Promise<void>((resolve) => { finish = resolve })
    return { done, started: Promise.resolve(), stop: finish }
  }
  hub.dispatch({ a: 'setMode', id: 'quizbowl', options: { powerAfterFragment: 1 } })
  const host = { id: 'h', role: 'host' as const, send() {} }
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 1) await wait(5)
  reader.pause()
  await wait(10)
  assert.equal(hub.viewFor(host).game.status?.label, 'Power open')
  reader.resume()
  while (speech.spoken.length < 2) await wait(5)
  assert.equal(hub.viewFor(host).game.status?.label, 'Power open')
  finish()
  while (hub.viewFor(host).game.status?.label !== 'Power ended') await wait(5)
  assert.equal(speech.spoken[0], speech.spoken[1], 'the interrupted fragment was replayed before completion')
})

test('an undo mid-question aborts the reader instead of pushing onto a dead round', async () => {
  const { hub, state, reader, speech } = rig(
    'One. / Two. / Three.\nA: a\n',
  )
  await reader.select('one.txt')
  reader.start()
  await wait(5)
  hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'host', action: { a: 'arm' } })
  await settled(reader)

  assert.ok(
    speech.spoken.length < 3,
    `expected the reader to abort, but it spoke all of ${speech.spoken.length}`,
  )
})

test('replacing a question after its clue ends aborts the old answer wait', async () => {
  const { hub, state, reader } = rig(PACK)
  await reader.select('one.txt')
  reader.start()
  while ((state.round.fragments?.length ?? 0) < 2) await wait(5)
  await wait(5)
  hub.handle({ id: 'h', role: 'host', send() {} }, { t: 'host', action: { a: 'arm' } })
  await settled(reader)
  assert.equal(state.round.answer, undefined)
  assert.equal(state.round.fragments, undefined)
  assert.equal(state.reading, undefined)
  assert.equal(state.round.phase, 'ARMED')
})

test('pause kills the clip and resume replays that fragment, not the next one', async () => {
  const { reader, speech } = rig(PACK)
  speech.play = (path) => {
    speech.spoken.push(path.replace('/fake/', ''))
    let end = () => {}
    return { done: new Promise<void>((r) => (end = r)), started: Promise.resolve(), stop: () => end() }
  }
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 1) await wait(5)

  reader.pause()
  await wait(20)
  assert.deepEqual(speech.spoken, ['First fragment.'], 'paused, not advanced')

  reader.resume()
  while (speech.spoken.length < 2) await wait(5)
  reader.stop()
  await settled(reader)
  assert.deepEqual(speech.spoken[1], 'First fragment.', 'the same fragment again')
})

test('a buzz cuts the clip at once, and the rest of the clue is never read', async () => {
  const { hub, reader, speech } = rig(PACK)
  let stopped = 0
  speech.play = (path) => {
    speech.spoken.push(path.replace('/fake/', ''))
    let end = () => {}
    return { done: new Promise<void>((r) => (end = r)), started: Promise.resolve(), stop: () => { stopped++; end() } }
  }
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 1) await wait(5)

  const host = { id: 'h', role: 'host' as const, send: () => {} }
  hub.handle({ id: 'p', role: 'player', playerId: 'p1', send: () => {} }, { t: 'hello', role: 'player', name: 'Ada', playerId: 'p1' })
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, { id: 'p', role: 'player', playerId: 'p1', send: () => {} })
  assert.equal(stopped, 1, 'the voice is killed on the buzz itself, not a tick later')

  await wait(40)
  hub.handle(host, { t: 'host', action: { a: 'correct' } })
  await wait(40)
  assert.deepEqual(speech.spoken, ['First fragment.'], 'the clue stops where the buzz did')

  reader.stop()
  await settled(reader)
})

test('a wrong answer rebounds and the interrupted fragment is re-read', async () => {
  const { hub, reader, speech } = rig(PACK)
  speech.play = (path) => {
    speech.spoken.push(path.replace('/fake/', ''))
    let end = () => {}
    return { done: new Promise<void>((r) => (end = r)), started: Promise.resolve(), stop: () => end() }
  }
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 1) await wait(5)

  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const ada = { id: 'p', role: 'player' as const, playerId: 'p1', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada', playerId: 'p1' })
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'wrong', neg: 0 } })

  while (speech.spoken.length < 2) await wait(5)
  reader.stop()
  await settled(reader)
  assert.equal(speech.spoken[1], 'First fragment.', 'the cut fragment, from its start')
})

function autoplay(hub: Hub, nextSec: number, reboundSec: number, introSec = 0.1): void {
  hub.handle({ id: 'h', role: 'host', send: () => {} }, {
    t: 'host',
    action: { a: 'setAutoplay', on: true, nextSec, buzzSec: nextSec, reboundSec, introSec },
  })
}

test('autoplay presses N itself: the payoff sits, then the next question arms', async () => {
  const { hub, state, reader, speech } = rig(
    'One.\nA: gold\n\nTwo.\nA: silver\n',
  )
  autoplay(hub, 1.5, 0)
  await reader.select('one.txt')
  reader.start()

  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const ada = { id: 'p', role: 'player' as const, playerId: 'p1', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada', playerId: 'p1' })
  await wait(ARM_DELAY_MS + 30)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'correct' } })
  assert.ok(state.round.award, 'the payoff is on the wall')

  while (speech.spoken.length < 2) await wait(5)
  reader.stop()
  await settled(reader)
  assert.equal(speech.spoken[1], 'Two.', 'it moved on by itself')
})

test('autoplay passes a question nobody buzzed rather than waiting forever', async () => {
  const { hub, reader, speech } = rig('One.\nA: gold\n\nTwo.\nA: silver\n')
  autoplay(hub, 0.1, 0)
  await reader.select('one.txt')
  reader.start()
  while (!hub.state.round.closesAt) await wait(5)
  while (hub.state.round.phase !== 'IDLE') await wait(5)
  assert.equal(hub.state.round.answer, 'gold', 'the answer goes up as the buzzers shut')
  assert.ok(hub.state.round.questionId, 'the question stays up for it')
  while (speech.spoken.length < 2) await wait(5)
  reader.stop()
  await settled(reader)
  assert.deepEqual(speech.spoken, ['One.', 'Two.'], 'dead air passed on its own')
})

test('with autoplay off, dead air waits for the host and nothing advances', async () => {
  const { reader, speech } = rig('One.\nA: gold\n\nTwo.\nA: silver\n')
  await reader.select('one.txt')
  reader.start()
  await wait(ARM_DELAY_MS + 200)
  assert.deepEqual(speech.spoken, ['One.'], 'still holding on the host')
  reader.stop()
  await settled(reader)
})

test('autoplay pauses before the clue picks up on a rebound', async () => {
  const { hub, reader, speech } = rig(PACK)
  speech.play = (path) => {
    speech.spoken.push(path.replace('/fake/', ''))
    let end = () => {}
    return { done: new Promise<void>((r) => (end = r)), started: Promise.resolve(), stop: () => end() }
  }
  autoplay(hub, 5, 0.3)
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 1) await wait(5)

  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const ada = { id: 'p', role: 'player' as const, playerId: 'p1', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada', playerId: 'p1' })
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'wrong', neg: 0 } })

  await wait(150)
  assert.equal(speech.spoken.length, 1, 'the beat is still running')
  while (speech.spoken.length < 2) await wait(5)
  reader.stop()
  await settled(reader)
  assert.equal(speech.spoken[1], 'First fragment.', 'then the cut fragment resumes')
})

test('a penalty rides the rebound without the reader calling the question over', async () => {
  const { hub, state, reader, speech } = rig(PACK)
  speech.play = (path) => {
    speech.spoken.push(path.replace('/fake/', ''))
    let end = () => {}
    return { done: new Promise<void>((r) => (end = r)), started: Promise.resolve(), stop: () => end() }
  }
  autoplay(hub, 5, 0)
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 1) await wait(5)

  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const ada = { id: 'p', role: 'player' as const, playerId: 'p1', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada', playerId: 'p1' })
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'wrong', neg: 10 } })

  assert.deepEqual(
    state.round.award,
    { name: 'Ada', playerId: 'p1', points: -10, penalty: true },
    'the penalty is up',
  )
  assert.equal(state.round.held, true, 'the rebound is the reader’s to open')
  assert.equal(state.round.phase, 'LOCKED', 'nobody may buzz on the verdict itself')
  assert.equal(state.round.answer, undefined, 'the answer is not revealed mid-rebound')

  while (hub.state.round.phase !== 'ARMED') await wait(5)
  assert.equal(state.round.held, undefined, 'and then the buzzers are open again')

  while (speech.spoken.length < 2) await wait(5)
  assert.equal(speech.spoken[1], 'First fragment.', 'the cut fragment resumes')
  assert.deepEqual(state.round.award, { name: 'Ada', playerId: 'p1', points: -10, penalty: true }, 'still up')
  assert.equal(state.round.answer, undefined, 'still not revealed')
  reader.stop()
  await settled(reader)
})

test('a miss nobody follows up shows the answer on the wall and Nobody on the phone', async () => {
  const { hub, state, reader, speech } = rig('V: 300\nWhich ocean is the largest?\nA: The Pacific Ocean\n')
  speech.play = (path) => {
    speech.spoken.push(path.replace('/fake/', ''))
    if (speech.spoken.length > 1) return { done: Promise.resolve(), started: Promise.resolve(), stop: () => {} }
    let end = () => {}
    return { done: new Promise<void>((r) => (end = r)), started: Promise.resolve(), stop: () => end() }
  }
  hub.handle({ id: 'h', role: 'host', send: () => {} }, {
    t: 'host',
    action: { a: 'setAutoplay', on: true, nextSec: 5, buzzSec: 1, reboundSec: 0, introSec: 0.1 },
  })
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 1) await wait(5)

  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const ada = { id: 'p', role: 'player' as const, playerId: 'p1', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada', playerId: 'p1' })
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'wrong', neg: 200 } })
  const phase = () => state.round.phase
  while (phase() !== 'ARMED') await wait(5)
  while (phase() !== 'IDLE') await wait(5)

  assert.equal(state.round.award?.penalty, true, 'the miss is still the award')
  const wall = wallOf(state, { open: false, settled: true, retired: true })
  assert.equal(wall.moment, 'verdict:unanswered')
  assert.deepEqual(wall.call?.headline, { text: 'The Pacific Ocean' })
  const bo = { id: 'b', role: 'player' as const, playerId: 'p2', send: () => {} }
  const view = hub.viewFor(bo)
  const phone = phoneOf(momentOf(view, { open: false, settled: true, retired: true }), {
    frozen: false, barred: false, spectator: false, dead: false,
    won: false, pressed: false, armed: false, open: false, judging: false,
  })
  assert.equal(phone.label, 'Time’s up')
  reader.stop()
  await settled(reader)
})

test('the pack running out turns autoplay off, and leaves the dwells alone', async () => {
  const { hub, state, reader } = rig('Only one.\nA: gold\n')
  autoplay(hub, 0.1, 3)
  await reader.select('one.txt')
  reader.start()
  await settled(reader)

  assert.equal(state.autoplay.on, false, 'nothing advances itself after the last question')
  assert.equal(state.autoplay.reboundSec, 3, 'the numbers survive for the next pack')
  assert.equal(state.reading, undefined, 'and the reader is done')
})

test('a setlist reads each block from its own pack, and keeps each pack its place', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-'))
  writeFileSync(join(packDir, 'a.txt'), 'A one.\nA: a\n\nA two.\nA: a\n')
  writeFileSync(join(packDir, 'b.txt'), 'B one.\nA: b\n')
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)

  hub.handle({ id: 'h', role: 'host', send: () => {} }, {
    t: 'host',
    action: {
      a: 'setSetlist',
      blocks: [
        { game: 'trivia', options: {}, count: 1, pack: 'a.txt' },
        { game: 'trivia', options: {}, count: 1, pack: 'b.txt' },
        { game: 'trivia', options: {}, count: 1, pack: 'a.txt' },
      ],
    },
  })
  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })
  autoplay(hub, 0.1, 0)
  reader.start()
  while (state.autoplay.on) await wait(5)
  await settled(reader)

  assert.deepEqual(speech.spoken, ['A one.', 'B one.', 'A two.'])
})

test('a duel block waits for its pair before the reader arms, then reads on', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-'))
  writeFileSync(join(packDir, 'a.txt'), 'A one.\nA: a\n')
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  const phones = ['Ada', 'Bo'].map((name) => {
    const phone = { id: name, role: 'player' as const, playerId: undefined as string | undefined, send: () => {} }
    hub.add(phone)
    hub.handle(phone, { t: 'hello', role: 'player', name })
    return phone.playerId!
  })

  hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1, pack: 'a.txt', duel: 'vote' }] })
  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })
  autoplay(hub, 0.1, 0)
  reader.start()
  await wait(500)
  assert.equal(state.round.phase, 'IDLE', 'nominating: the reader holds the question')
  assert.deepEqual(speech.spoken, [])

  hub.dispatch({ a: 'closeDuel', playerIds: [phones[0], phones[1]] })
  await until(() => speech.spoken.length >= 1)
  assert.deepEqual(state.round.buzzable, phones, 'armed for the seated pair')
  reader.stop()
  await settled(reader)
})

test('a duel opened while the next-question cue plays holds the question for its pair', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-'))
  writeFileSync(join(packDir, 'a.txt'), 'A one.\nA: a\n')
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech, nextCardMs: 300 })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  const phones = ['Ada', 'Bo'].map((name) => {
    const phone = { id: name, role: 'player' as const, playerId: undefined as string | undefined, send: () => {} }
    hub.add(phone)
    hub.handle(phone, { t: 'hello', role: 'player', name })
    return phone.playerId!
  })

  hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1, pack: 'a.txt' }] })
  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })
  autoplay(hub, 0.1, 0)
  reader.start()
  await wait(100)
  assert.equal(hub.dispatch({ a: 'openDuel', rule: 'vote' }).status, 'applied')
  await wait(600)
  assert.deepEqual(speech.spoken, [], 'nominating: the reader holds the question')

  hub.dispatch({ a: 'closeDuel', playerIds: [phones[0], phones[1]] })
  await until(() => speech.spoken.length >= 1)
  assert.deepEqual(state.round.buzzable, phones, 'armed for the seated pair')
  reader.stop()
  await settled(reader)
})

test('a block with no pack ends the reading rather than reading the wrong one', async () => {
  const { hub, reader, speech } = rig('One.\nA: gold\n\nTwo.\nA: silver\n')
  hub.handle({ id: 'h', role: 'host', send: () => {} }, {
    t: 'host',
    action: {
      a: 'setSetlist',
      blocks: [
        { game: 'trivia', options: {}, count: 1, pack: 'one.txt' },
        { game: 'trivia', options: {}, count: 1 },
      ],
    },
  })
  hub.dispatch({ a: 'closeArrival', arrivalId: hub.state.arrival!.id })
  autoplay(hub, 0.1, 0)
  reader.start()
  await settled(reader)

  assert.deepEqual(speech.spoken, ['One.'], 'it stopped at the block it cannot read')
})

test('Read after a pack is spent starts it again', async () => {
  const { hub, reader, speech } = rig('Only one.\nA: gold\n')
  autoplay(hub, 0.1, 0)
  await reader.select('one.txt')
  reader.start()
  await settled(reader)
  assert.deepEqual(speech.spoken, ['Only one.'])

  reader.start()
  while (speech.spoken.length < 2) await wait(5)
  reader.stop()
  await settled(reader)
  assert.deepEqual(speech.spoken, ['Only one.', 'Only one.'], 'not a no-op button')
})

test('Read starts every spent pack over, not only the one it left off in', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-'))
  writeFileSync(join(packDir, 'a.txt'), 'A one.\nA: a\n')
  writeFileSync(join(packDir, 'b.txt'), 'B one.\nA: b\n')
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  hub.handle({ id: 'h', role: 'host', send: () => {} }, {
    t: 'host',
    action: {
      a: 'setSetlist',
      blocks: [
        { game: 'trivia', options: {}, count: 1, pack: 'a.txt' },
        { game: 'trivia', options: {}, count: 1, pack: 'b.txt' },
      ],
    },
  })
  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })
  autoplay(hub, 0.1, 0)

  reader.start()
  while (state.autoplay.on) await wait(5)
  await settled(reader)
  assert.deepEqual(speech.spoken, ['A one.', 'B one.'])

  hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'host', action: { a: 'setlistJump', at: 0 } })
  autoplay(hub, 0.1, 0)
  reader.start()
  while (state.autoplay.on) await wait(5)
  await settled(reader)
  assert.deepEqual(
    speech.spoken,
    ['A one.', 'B one.', 'A one.', 'B one.'],
    'a second Read is the same night again, not a stall on a spent pack',
  )
})

test('stop halts the loop and clears reading progress', async () => {
  const { state, reader } = rig(PACK)
  await reader.select('one.txt')
  reader.start()
  reader.stop()
  await settled(reader)
  assert.equal(state.reading, undefined)
})

const tick = () => wait(5)

test('a shown question is on the board whole before the voice starts, and is still read', async () => {
  const { state, reader, speech } = rig('K: shown\nFirst fragment. / Second fragment.\nA: gold\n')
  let atFirstClip: string[] | undefined
  const play = speech.play
  speech.play = (path, at) => {
    atFirstClip ??= [...(state.round.fragments ?? [])]
    return play(path, at)
  }
  await reader.select('one.txt')
  reader.start()
  while (speech.spoken.length < 2) await tick()
  reader.stop()
  await settled(reader)
  assert.equal(state.round.kind, 'shown')
  assert.deepEqual(atFirstClip, ['First fragment.', 'Second fragment.'])
  assert.deepEqual(speech.spoken, ['First fragment.', 'Second fragment.'])
})

test('a shown question still closes quizbowl power as the voice passes the fragment', async () => {
  const { hub, state, reader } = rig('K: shown\nFirst fragment. / Second fragment.\nA: gold\n')
  hub.dispatch({ a: 'setMode', id: 'quizbowl', options: { powerAfterFragment: 1 } })
  await reader.select('one.txt')
  reader.start()
  while ((state.game.moduleState as { powerEndsAt?: number }).powerEndsAt === undefined) await tick()
  reader.stop()
  await settled(reader)
})

const CHOICE = 'V: 200\nC: Mars | Venus | Saturn\nWhich planet has the most moons?\nA: Saturn\n'

function withPhones(hub: Hub, ids: string[]) {
  return ids.map((id) => {
    const conn = { id, playerId: id, role: 'player' as const, send() {} }
    hub.handle(conn, { t: 'hello', role: 'player', name: id, playerId: id })
    return conn
  })
}

test('choices go up after the question, the options are read, and it settles when everyone has picked', async () => {
  const { hub, state, reader, speech } = rig(CHOICE)
  const [ada, bo] = withPhones(hub, ['ada', 'bo'])
  await reader.select('one.txt')
  reader.start()
  while (!state.round.choices) await tick()
  assert.equal(state.round.kind, 'choice')
  assert.equal(speech.spoken[0], 'Which planet has the most moons?', 'choices wait for the question')
  hub.handle(ada, answerAct(state.round, 2))
  const lastPick = Date.now()
  hub.handle(bo, answerAct(state.round, 0))
  while (state.round.truth === undefined) await tick()
  assert.ok(Date.now() - lastPick >= 900, 'the room sees the bar full first')
  assert.equal(state.round.truth, 2)
  assert.equal(state.scores.ada, 200)
  assert.equal(state.scores.bo ?? 0, 0)
  assert.ok(speech.spoken.includes('A, Mars. B, Venus. C, Saturn.'))
  reader.stop()
  await settled(reader)
})

test('a choice question settles when the timer runs out after the options are read', async () => {
  const { hub, state, reader } = rig(CHOICE)
  withPhones(hub, ['ada'])
  state.choiceSec = 0.05
  await reader.select('one.txt')
  reader.start()
  while (state.round.truth === undefined) await tick()
  assert.ok(state.round.closesAt, 'the countdown was published')
  reader.stop()
  await settled(reader)
})

test('the host closes picking early', async () => {
  const { hub, state, reader } = rig(CHOICE)
  hub.setReader(reader)
  withPhones(hub, ['ada'])
  await reader.select('one.txt')
  reader.start()
  while (!state.round.choices) await tick()
  hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'act', act: 'closeChoice' })
  while (state.round.truth === undefined) await tick()
  reader.stop()
  await settled(reader)
})

test('the host closing picking refuses a pick in the beat before the answer', async () => {
  const { hub, state, reader } = rig(CHOICE)
  const [ada] = withPhones(hub, ['ada'])
  await reader.select('one.txt')
  reader.start()
  while (!state.round.choices) await tick()
  hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'act', act: 'closeChoice' })
  await wait(20)
  assert.equal(state.round.truth, undefined, 'still in the beat')
  hub.handle(ada, answerAct(state.round, 0))
  assert.equal(state.round.answers, undefined)
  reader.stop()
  await settled(reader)
})

test('a highlighted draft pick auto-commits when picking closes and earns points', async () => {
  const { hub, state, reader } = rig(CHOICE)
  hub.setReader(reader)
  const [ada] = withPhones(hub, ['ada'])
  await reader.select('one.txt')
  reader.start()
  while (!state.round.choices) await tick()
  assert.equal(state.round.choiceCount, 3)
  hub.handle(ada, answerAct(state.round, 2, true))
  assert.equal(state.round.answers, undefined, 'still unlocked until close or Lock in')
  hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'act', act: 'closeChoice' })
  while (state.round.truth === undefined) await tick()
  assert.deepEqual(state.round.answers, { ada: 2 })
  assert.equal(state.scores.ada, 200)
  reader.stop()
  await settled(reader)
})

test('nextCueFor names multiple choice and closest guess before arming', async () => {
  assert.equal(nextCueFor(undefined, NEXT_CUE), 'Next question.')
  assert.equal(nextCueFor('choice', NEXT_CUE), 'Next question. Multiple choice.')
  assert.equal(nextCueFor('closest', NEXT_CUE), 'Next question. Closest guess.')
  assert.equal(nextCueFor('choice', undefined), undefined)
  const packDir = mkdtempSync(join(tmpdir(), 'pb-next-cue-'))
  writeFileSync(join(packDir, 'one.txt'), `${CHOICE}\nK: closest\nHow many?\nA: 10\n`)
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech, nextCue: NEXT_CUE })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  withPhones(hub, ['ada'])
  state.choiceSec = 0.05
  await reader.select('one.txt')
  reader.start()
  while (!state.round.choices) await tick()
  assert.equal(speech.spoken[0], 'Next question. Multiple choice.')
  reader.stop()
  await settled(reader)
})

test('Stop then Read while the old loop waits out its quip leaves one loop', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-loops-'))
  writeFileSync(join(packDir, 'one.txt'), 'One.\nA: gold\nR: Nice.\n\nTwo.\nA: silver\n')
  const state = newState()
  const hub = new Hub(state)
  let endQuip = () => {}
  const speech: Speech = {
    render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: 10 }),
    play: (path) => ({
      done: path.endsWith('Nice.') ? new Promise<void>((r) => { endQuip = r }) : Promise.resolve(),
      started: Promise.resolve(),
      stop: () => {},
    }),
  }
  const reader = new Reader(hub, {
    packDir, cacheDir: join(packDir, '.cache'), speech, perform: true, quips: { pools: { correct: [], wrong: [], nobody: [] } },
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 0.01, buzzSec: 60, reboundSec: 0, introSec: 12 })
  await reader.select('one.txt')
  reader.start()
  const [ada] = withPhones(hub, ['ada'])
  await wait(ARM_DELAY_MS + 30)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.dispatch({ a: 'correct' })
  await wait(50)

  const dispatch = hub.dispatch.bind(hub)
  let arms = 0
  hub.dispatch = (action) => {
    if (action.a === 'arm') arms++
    return dispatch(action)
  }
  reader.stop()
  reader.start()
  endQuip()
  await wait(ARM_DELAY_MS + 30)
  assert.equal(arms, 1, 'only the new loop arms')
  assert.equal(state.readingActive, true)
  reader.stop()
  await settled(reader)
})

test('Next during a held miss\'s quip moves on to the next question', { timeout: 5000 }, async (t) => {
  t.mock.method(Math, 'random', () => 0)
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-next-'))
  writeFileSync(join(packDir, 'one.txt'), 'One.\nA: gold\n\nTwo.\nA: silver\n')
  const state = newState()
  const hub = new Hub(state)
  let endQuip = () => {}
  const spoken: string[] = []
  const speech: Speech = {
    render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: 10 }),
    play: (path) => {
      spoken.push(path.replace('/fake/', ''))
      let stop = () => {}
      const done = new Promise<void>((r) => {
        stop = r
        if (path.endsWith('Ouch.')) endQuip = r
      })
      return { done, started: Promise.resolve(), stop }
    },
  }
  const reader = new Reader(hub, {
    packDir, cacheDir: join(packDir, '.cache'), speech, perform: true,
    quips: { pools: { correct: [], wrong: [{ text: 'Ouch.', sincere: false }], nobody: [] } },
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 0.01, buzzSec: 60, reboundSec: 0, introSec: 12 })
  await reader.select('one.txt')
  reader.start()
  const [ada] = withPhones(hub, ['ada'])
  await wait(ARM_DELAY_MS + 30)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.dispatch({ a: 'wrong', neg: 0 })
  await wait(50)
  assert.ok(spoken.includes('Ouch.'))

  hub.dispatch({ a: 'next' })
  endQuip()
  await wait(ARM_DELAY_MS + 50)
  assert.equal(state.readingActive, true, 'the reader carries on')
  assert.ok(spoken.includes('Two.'))
  reader.stop()
  await settled(reader)
})

test('autoplay moves on from a settled choice question', async () => {
  const { hub, state, reader, speech } = rig(CHOICE + '\nV: 100\nNext.\nA: x\n')
  const [ada] = withPhones(hub, ['ada'])
  hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 0.01, buzzSec: 0.01, reboundSec: 0.01, introSec: 12 })
  await reader.select('one.txt')
  reader.start()
  while (!state.round.choices) await tick()
  hub.handle(ada, answerAct(state.round, 2))
  while (!speech.spoken.includes('Next.')) await tick()
  reader.stop()
  await settled(reader)
})

const CLOSEST = 'V: 200\nK: closest\nU: steps\nHow many steps are in the Eiffel Tower?\nA: 1,665\n'

test('guessing opens once the question is read and settles when everyone has guessed', async () => {
  const { hub, state, reader, speech } = rig(CLOSEST)
  const [ada, bo] = withPhones(hub, ['ada', 'bo'])
  await reader.select('one.txt')
  reader.start()
  while (state.round.window === undefined) await tick()
  assert.equal(state.round.kind, 'closest')
  assert.equal(state.round.unit, 'steps')
  assert.ok(state.round.closesAt! > Date.now(), 'the countdown starts with guessing')
  assert.deepEqual(speech.spoken, ['How many steps are in the Eiffel Tower?'])
  hub.handle(ada, answerAct(state.round, 1700))
  const last = Date.now()
  hub.handle(bo, answerAct(state.round, 1200))
  while (state.round.truth === undefined) await tick()
  assert.ok(Date.now() - last >= 900, 'the room sees the slots full first')
  assert.equal(state.round.truth, 1665)
  assert.equal(state.scores.ada, 200)
  assert.equal(state.scores.bo ?? 0, 0)
  reader.stop()
  await settled(reader)
})

test('a disconnected phone does not hold guessing open', async () => {
  const { hub, state, reader } = rig(CLOSEST)
  const [ada, bo] = withPhones(hub, ['ada', 'bo'])
  await reader.select('one.txt')
  reader.start()
  while (state.round.window === undefined) await tick()
  hub.handle(ada, answerAct(state.round, 1600))
  hub.remove(bo)
  while (state.round.truth === undefined) await tick()
  assert.equal(state.scores.ada, 200)
  reader.stop()
  await settled(reader)
})

test('a number typed but not locked counts when guessing closes', async () => {
  const { hub, state, reader } = rig(CLOSEST)
  const [ada, bo] = withPhones(hub, ['ada', 'bo'])
  state.choiceSec = 0.1
  await reader.select('one.txt')
  reader.start()
  while (state.round.window === undefined) await tick()
  hub.handle(ada, answerAct(state.round, 1600, true))
  hub.handle(bo, answerAct(state.round, 1660, true))
  hub.handle(bo, answerAct(state.round, null, true))
  assert.equal(state.round.answers, undefined, 'still unlocked until close or Lock in')
  while (state.round.truth === undefined) await tick()
  assert.deepEqual(state.round.answers, { ada: 1600 }, 'an emptied box is no guess')
  reader.stop()
  await settled(reader)
})

test('a closest question settles when the timer runs out, or on the host\'s Close', async () => {
  for (const close of [false, true]) {
    const { hub, state, reader } = rig(CLOSEST)
    hub.setReader(reader)
    withPhones(hub, ['ada'])
    state.choiceSec = close ? 60 : 0.05
    await reader.select('one.txt')
    reader.start()
    while (state.round.window === undefined) await tick()
    if (close) hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'act', act: 'closeChoice' })
    while (state.round.truth === undefined) await tick()
    assert.deepEqual(state.round.paid, {}, 'nobody guessed, nobody paid')
    reader.stop()
    await settled(reader)
  }
})

test('pausing the room mid-climb holds the statement, and resuming gives back what was left', { timeout: 8000 }, async () => {
  const real = { ...LANDSLIDE_MS }
  Object.assign(LANDSLIDE_MS, { look: 200, rocks: 4, rise: 4 })
  try {
    const { hub, state, reader } = rig(`K: landslide\n${Array.from({ length: 6 }, (_, i) => `T: Number ${i}`).join('\n')}\n`)
    hub.setReader(reader)
    const [ada] = withPhones(hub, ['ada'])
    await reader.select('one.txt')
    reader.start()
    while (!state.round.climb) await tick()
    const { closesAt, climb } = state.round
    hub.handle({ id: 'h', role: 'host', send: () => {} }, { t: 'act', act: 'pauseRead' })
    hub.handle(ada, answerAct(state.round, 1))
    await wait(300)
    assert.deepEqual([state.round.climb!.truth, state.round.answers?.ada], [undefined, 0], 'no rocks and no hops while paused')
    hub.dispatch({ a: 'resume' })
    const held = state.round.closesAt! - closesAt!
    assert.ok(held >= 290, `${held} ms held`)
    assert.equal(state.round.climb!.at - climb.at, held, 'the scene moves with the clock')
    while (state.round.climb!.truth === undefined) await tick()
    assert.ok(Date.now() >= state.round.closesAt! - 20)
    reader.stop()
    await settled(reader)
  } finally {
    Object.assign(LANDSLIDE_MS, real)
  }
})

test('a landslide runs statement by statement, refuses a hop meant for an earlier one, ends when everyone is up, and undo takes it back', { timeout: 8000 }, async () => {
  const real = { ...LANDSLIDE_MS }
  Object.assign(LANDSLIDE_MS, { rocks: 4, rise: 4 })
  try {
    const { hub, state, reader } = rig(`K: landslide\n${Array.from({ length: 10 }, (_, i) => `${i % 2 ? 'F' : 'T'}: Number ${i}`).join('\n')}\n`)
    hub.setReader(reader)
    const phones = withPhones(hub, ['ada', 'bo'])
    const host = { id: 'h', role: 'host' as const, send: () => {} }
    await reader.select('one.txt')
    reader.start()
    let earlier: ReturnType<typeof answerAct> | undefined
    for (let no = 1; no <= 6; no++) {
      while (state.round.climb?.no !== no || state.round.climb.truth !== undefined) await tick()
      const truth = no % 2 ? 0 : 1
      const right = answerAct(state.round, truth)
      for (const phone of phones) hub.handle(phone, right)
      if (earlier) hub.handle(phones[0], earlier)
      assert.deepEqual(state.round.answers, { ada: truth, bo: truth }, `statement ${no}`)
      earlier = right
      hub.handle(host, { t: 'act', act: 'closeChoice' })
    }
    while (state.round.truth === undefined) await tick()
    assert.deepEqual(state.scores, { ada: 135, bo: 135 })
    hub.handle(host, { t: 'host', action: { a: 'undo' } })
    assert.deepEqual([state.scores.ada ?? 0, state.round.truth, state.readingActive], [0, undefined, false])
    reader.stop()
    await settled(reader)
  } finally {
    Object.assign(LANDSLIDE_MS, real)
  }
})

test('a quip on a right answer does not stall autoplay', { timeout: 5000 }, async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-quip-'))
  writeFileSync(join(packDir, 'one.txt'), 'One.\nR: Nice.\nA: gold\n\nTwo.\nA: silver\n')
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech,
    perform: true,
    quips: { pools: { correct: [], wrong: [], nobody: [] } },
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  autoplay(hub, 0.2, 0)
  await reader.select('one.txt')
  reader.start()

  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const ada = { id: 'p', role: 'player' as const, playerId: 'p1', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada', playerId: 'p1' })
  await wait(ARM_DELAY_MS + 30)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'correct' } })

  while (speech.spoken.length < 3) await wait(5)
  reader.stop()
  await settled(reader)
  assert.deepEqual(speech.spoken, ['One.', 'Nice.', 'Two.'], 'the quip played and the next question followed')
})

test('a pool quip plays its own whole take, not a cut of the pool', { timeout: 5000 }, async (t) => {
  t.mock.method(Math, 'random', () => 0)
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-pool-'))
  writeFileSync(join(packDir, 'one.txt'), 'One.\nA: gold\n\nTwo.\nA: silver\n')
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech,
    perform: true,
    quips: { pools: { correct: [{ text: '[snickers] Okay.', sincere: false }, { text: 'Fine.', sincere: false }], wrong: [], nobody: [] } },
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  autoplay(hub, 0.2, 0)
  await reader.select('one.txt')
  reader.start()

  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const ada = { id: 'p', role: 'player' as const, playerId: 'p1', send: () => {} }
  hub.handle(ada, { t: 'hello', role: 'player', name: 'Ada', playerId: 'p1' })
  await wait(ARM_DELAY_MS + 30)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'correct' } })

  while (speech.spoken.length < 3) await wait(5)
  reader.stop()
  await settled(reader)
  assert.deepEqual(speech.spoken, ['One.', '[snickers] Okay.', 'Two.'], 'the line was its own clip, played whole')
})

test('its own Next into a fresh block keeps autoplay on, waits out the introduction, then reads on', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-seam-'))
  writeFileSync(join(packDir, 'a.txt'), 'A one.\nA: a\n')
  writeFileSync(join(packDir, 'b.txt'), 'B one.\nA: b\n')
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  hub.dispatch({
    a: 'setSetlist',
    blocks: [
      { game: 'trivia', options: {}, count: 1, pack: 'a.txt' },
      { game: 'trivia', options: {}, count: 1, pack: 'b.txt' },
    ],
  })
  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })
  autoplay(hub, 0.1, 0, 2)
  reader.start()

  while (state.arrival?.kind !== 'introduction') await wait(5)
  assert.equal(state.arrival.blockAt, 1)
  assert.equal(state.autoplay.on, true, 'the seam is not the end of the pack')
  assert.equal(state.readingActive, false, 'the introduction stopped the reader')
  await wait(1_500)
  assert.deepEqual(speech.spoken, ['A one.'], 'nothing is read over the introduction')

  await wait(600)
  assert.equal(state.arrival, undefined)
  while (speech.spoken.length < 2) await wait(5)
  assert.deepEqual(speech.spoken, ['A one.', 'B one.'], 'and the next block resumes by itself')
  while (state.autoplay.on) await wait(5)
  await settled(reader)
})

test('an announcement is spoken only by a performing voice, and never throws', async () => {
  const quiet = rig(PACK)
  quiet.reader.announce('Next: Sketch.')
  await wait(20)
  assert.deepEqual(quiet.speech.spoken, [])

  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-announce-'))
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech, perform: true })
  reader.announce('Next: Sketch.')
  await wait(20)
  assert.deepEqual(speech.spoken, ['Next: Sketch.'])

  const broken = new Reader(hub, {
    packDir, cacheDir: join(packDir, '.cache'), perform: true,
    speech: { render: async () => { throw new Error('no voice') }, play: () => { throw new Error('unreachable') } },
  })
  broken.announce('Next: Tank battle.')
  await wait(20)
})

test('the night carries on without rewinding a pack it already read to the end', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-carry-'))
  writeFileSync(join(packDir, 'a.txt'), 'A one.\nA: a\n')
  writeFileSync(join(packDir, 'b.txt'), 'B one.\nA: b\n')
  const state = newState()
  const hub = new Hub(state)
  const speech = fakeSpeech()
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  const block = (pack: string) => ({ game: 'trivia' as const, options: {}, count: 1, pack })
  hub.dispatch({ a: 'setSetlist', blocks: [block('a.txt'), block('b.txt'), block('a.txt')] })
  autoplay(hub, 0.1, 0, 0.1)
  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })

  const deadline = Date.now() + 5_000
  while (state.autoplay.on && Date.now() < deadline) await wait(5)
  await settled(reader)
  assert.equal(state.autoplay.on, false, 'a spent pack still ends the night')
  assert.deepEqual(speech.spoken, ['A one.', 'B one.'], 'the third block finds a.txt spent and reads nothing')
})

test('carrying on cuts an introduction announcement that is still rendering or playing', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-cut-'))
  writeFileSync(join(packDir, 'a.txt'), 'A one.\nA: a\n')
  const state = newState()
  const hub = new Hub(state)
  const played: string[] = []
  let stopped = 0
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => { release = resolve })
  const speech: Speech = {
    render: async (_dir, text) => {
      if (text === 'Slow.') await gate
      return { path: `/fake/${text}`, durationMs: 10 }
    },
    play: (path) => {
      played.push(path.replace('/fake/', ''))
      return { done: new Promise<void>(() => {}), started: Promise.resolve(), stop: () => { stopped++ } }
    },
  }
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech, perform: true })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1, pack: 'a.txt' }] })
  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })

  reader.announce('Playing.')
  await wait(20)
  assert.deepEqual(played, ['Playing.'])
  reader.announce('Slow.')
  await wait(10)
  await reader.select('a.txt')
  reader.carryOn()
  assert.ok(stopped >= 1, 'the announcement that was playing is cut')
  release()
  await wait(20)
  assert.ok(!played.includes('Slow.'), 'and the one still rendering is dropped')
  reader.stop()
  await settled(reader)
})

test('a picture reveal holds on a miss, resumes for the rebound, and pays by where it stood', async () => {
  const { hub, state, reader } = rig('V: 200\nK: reveal\nI: images/camel.svg\nWhat animal is this?\nA: camel\n')
  hub.dispatch({ a: 'setRevealTime', sec: 4 })
  autoplay(hub, 5, 0.3)
  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const [ada, bo] = withPhones(hub, ['ada', 'bo'])
  await reader.select('one.txt')
  reader.start()
  while (!state.round.reveal || state.round.phase !== 'ARMED') await wait(5)
  const first = { ...state.round.reveal }
  assert.equal(first.from, state.round.armedAt)
  assert.equal(first.until - first.from, 4000)

  await wait(first.from + 1500 - Date.now())
  assert.equal(state.round.image, '/pack-media/images/camel.svg')
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  const heldAt = state.round.order[0].at
  hub.handle(host, { t: 'host', action: { a: 'wrong', neg: 0 } })
  assert.equal(state.round.reveal?.heldAt, heldAt, 'the miss holds the picture where the press stopped it')
  await wait(150)
  assert.equal(state.round.reveal?.heldAt, heldAt, 'and it stays held through the beat')

  while (state.round.phase !== 'ARMED' || state.round.held) await wait(5)
  const resumed = state.round.reveal!
  assert.equal(resumed.heldAt, undefined)
  assert.equal(resumed.until - resumed.from, 4000, 'the same length of reveal')
  assert.equal(state.round.armedAt - resumed.from, heldAt - first.from, 'carried on from where it stood, as the buzzers open')

  await wait(state.round.armedAt + 1000 - Date.now())
  buzz(hub, bo)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'correct' } })
  assert.deepEqual(state.round.award, { name: 'bo', playerId: 'bo', points: 300 })
  assert.equal(state.scores.bo, 300)
  reader.stop()
  await settled(reader)
})

test('wrong quips over the rebound cap are skipped and fall back to snappy or plain lines', {}, async (t) => {
  t.mock.method(Math, 'random', () => 0)
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-wrong-cap-'))
  writeFileSync(join(packDir, 'one.txt'), 'One.\nA: gold\n')
  const state = newState()
  const hub = new Hub(state)
  const played: string[] = []
  const durations: Record<string, number> = {
    'Slow wrong.': WRONG_QUIP_MAX_MS + 100,
    'Fast wrong.': WRONG_QUIP_MAX_MS,
    'No.': 800,
  }
  const speech: Speech = {
    render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: durations[text] ?? 10 }),
    play: (path) => {
      played.push(path.replace('/fake/', ''))
      return { done: Promise.resolve(), started: Promise.resolve(), stop: () => {} }
    },
  }
  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech,
    perform: true,
    quips: {
      pools: {
        correct: [],
        wrong: [{ text: 'Slow wrong.', sincere: false }, { text: 'Fast wrong.', sincere: false }],
        nobody: [],
      },
      plain: { correct: [], wrong: [{ text: 'No.', sincere: false }], nobody: [] },
    },
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  autoplay(hub, 5, 0.2)
  const host = { id: 'h', role: 'host' as const, send: () => {} }
  const [ada] = withPhones(hub, ['ada'])
  await reader.select('one.txt')
  reader.start()
  while (state.round.phase !== 'ARMED') await wait(5)
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, ada)
  await wait(COLLECT_MS + 30)
  hub.handle(host, { t: 'host', action: { a: 'wrong', neg: 0 } })
  while (state.round.held) await wait(10)
  assert.ok(played.includes('Fast wrong.'), 'snappy wrong quip within 2.75s plays')
  assert.ok(!played.includes('Slow wrong.'), 'slow wrong quip over 2.75s is excluded')
  reader.stop()
  await settled(reader)

  const played2: string[] = []
  const hub2 = new Hub(newState())
  const reader2 = new Reader(hub2, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech: {
      render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: durations[text] ?? 10 }),
      play: (path) => {
        played2.push(path.replace('/fake/', ''))
        return { done: Promise.resolve(), started: Promise.resolve(), stop: () => {} }
      },
    },
    perform: true,
    quips: {
      pools: { correct: [], wrong: [{ text: 'Slow wrong.', sincere: false }], nobody: [] },
      plain: { correct: [], wrong: [{ text: 'No.', sincere: false }], nobody: [] },
    },
  })
  hub2.setOnChange((s) => reader2.onStateChange(s))
  hub2.setReader(reader2)
  autoplay(hub2, 5, 0.2)
  const [bo] = withPhones(hub2, ['bo'])
  await reader2.select('one.txt')
  reader2.start()
  while (hub2.state.round.phase !== 'ARMED') await wait(5)
  await wait(ARM_DELAY_MS + 20)
  buzz(hub2, bo)
  await wait(COLLECT_MS + 30)
  hub2.handle(host, { t: 'host', action: { a: 'wrong', neg: 0 } })
  while (hub2.state.round.held) await wait(10)
  assert.ok(played2.includes('No.'), 'falls back to plain wrong when every wrong quip exceeds 2.75s')
  assert.ok(!played2.includes('Slow wrong.'))
  reader2.stop()
  await settled(reader2)
})

test('a mid-read buzz occasionally plays a short cutoff clip and stops it before LOCKED', {}, async (t) => {
  t.mock.method(Math, 'random', () => 0)
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-cutoff-'))
  writeFileSync(join(packDir, 'one.txt'), 'Long question text.\nA: gold\n')
  const state = newState()
  const hub = new Hub(state)
  const played: string[] = []
  let cutoffStopped = 0
  const durations: Record<string, number> = {
    'Too long.': CUTOFF_MAX_MS + 200,
    'Ope.': 500,
  }
  const speech: Speech = {
    render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: durations[text] ?? 10 }),
    play: (path) => {
      const name = path.replace('/fake/', '')
      played.push(name)
      let end = () => {}
      const done = new Promise<void>((r) => { end = r })
      return {
        done,
        started: Promise.resolve(),
        stop: () => {
          if (name === 'Ope.') cutoffStopped += 1
          end()
        },
      }
    },
  }
  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech,
    perform: true,
    quips: {
      pools: {
        correct: [],
        wrong: [],
        nobody: [],
        cutoff: [{ text: 'Too long.', sincere: false }, { text: 'Ope.', sincere: false }],
      },
    },
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  const [ada] = withPhones(hub, ['ada'])
  await reader.select('one.txt')
  reader.start()
  while (played.length < 1) await wait(5)
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, ada)
  assert.equal(state.round.phase, 'COLLECTING')
  assert.ok(played.includes('Ope.'), 'mid-read buzz triggers the snappy cutoff clip')
  assert.ok(!played.includes('Too long.'), 'over-limit cutoff clip is excluded')
  await wait(COLLECT_MS + 30)
  assert.equal(state.round.phase, 'LOCKED')
  assert.equal(cutoffStopped, 1, 'cutoff stops on LOCKED so it never overlaps the player mic')
  reader.stop()
  await settled(reader)
})

test('cutoff clips are pre-warmed via prepare() before Q1 and fired without spawning', {}, async (t) => {
  t.mock.method(Math, 'random', () => 0)
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-warm-cutoff-'))
  writeFileSync(join(packDir, 'one.txt'), 'Long question text.\nA: gold\n')
  const state = newState()
  const hub = new Hub(state)
  let prepared = 0
  let fired = 0
  let disposed = 0
  let fallbackPlays = 0
  const speech: Speech = {
    render: async (_dir, text) => ({ path: `/fake/${text}`, durationMs: text === 'Ope.' ? 230 : 10 }),
    play: (path) => {
      if (path.endsWith('Ope.')) fallbackPlays += 1
      let end = () => {}
      return { done: new Promise<void>((r) => { end = r }), started: Promise.resolve(), stop: end }
    },
    prepare: () => {
      prepared += 1
      let end = () => {}
      const done = new Promise<void>((r) => { end = r })
      return {
        fire: () => {
          fired += 1
          return { done, started: Promise.resolve(), stop: end }
        },
        dispose: () => {
          disposed += 1
          end()
        },
      }
    },
  }
  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech,
    perform: true,
    quips: { pools: { correct: [], wrong: [], nobody: [], cutoff: [{ text: 'Ope.', sincere: false }] } },
  })
  hub.setOnChange((s) => reader.onStateChange(s))
  hub.setReader(reader)
  const [ada] = withPhones(hub, ['ada'])
  await reader.select('one.txt')
  assert.equal(prepared, 1, 'cutoff pre-warmed as soon as pack is selected')
  reader.start()
  while (state.round.phase !== 'ARMED') await wait(5)
  await wait(ARM_DELAY_MS + 20)
  buzz(hub, ada)
  assert.equal(fired, 1, 'fired synchronously through pre-warmed handle')
  assert.equal(fallbackPlays, 0, 'did not fall back to cold play()')
  await wait(COLLECT_MS + 30)
  assert.equal(prepared, 2, 're-warmed after firing')
  reader.stop()
  await settled(reader)
  assert.ok(disposed >= 1, 'disposed standby handle on stop')
})

test('reader publishes valueRange only for packs with varied point values', async () => {
  const varied = rig('V: 200\nOne.\nA: a\n\nV: 500\nTwo.\nA: b\n')
  await varied.reader.select('one.txt')
  assert.deepEqual(varied.state.reading?.valueRange, { min: 200, max: 500 })

  const flat = rig('V: 200\nOne.\nA: a\n\nV: 200\nTwo.\nA: b\n')
  await flat.reader.select('one.txt')
  assert.equal(flat.state.reading?.valueRange, undefined)
})

test('reader publishes unique pack image URLs on reading state for client prewarming', async () => {
  const packDir = mkdtempSync(join(tmpdir(), 'pb-reader-img-'))
  writeFileSync(join(packDir, 'a.jpg'), 'x')
  writeFileSync(join(packDir, 'b c.jpg'), 'x')
  writeFileSync(join(packDir, 'one.txt'), 'I: a.jpg\nOne.\nA: a\n\nI: b c.jpg\nTwo.\nA: b\n\nI: a.jpg\nThree.\nA: c\n')
  const state = newState()
  const hub = new Hub(state)
  const reader = new Reader(hub, { packDir, cacheDir: join(packDir, '.cache'), speech: fakeSpeech() })
  await reader.select('one.txt')
  assert.deepEqual(state.reading?.images, ['/pack-media/a.jpg', '/pack-media/b%20c.jpg'])
})

test('choice and closest publish whole and fragments immediately on arm before armedAt', async () => {
  const { state, reader } = rig(CHOICE)
  await reader.select('one.txt')
  reader.start()
  while (state.round.phase !== 'ARMED') await tick()
  assert.equal(state.round.whole, 'Which planet has the most moons?')
  assert.deepEqual(state.round.fragments, ['Which planet has the most moons?'])
  reader.stop()
  await settled(reader)
})
