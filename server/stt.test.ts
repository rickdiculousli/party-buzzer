import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from './speech.ts'
import { transcribeSession, sttBinary, parakeetWorker, lazyParakeet, sttDemand, type ParakeetWorker } from './stt.ts'
import { matchAnswer } from './match.ts'
import { newState } from './state.ts'

const SPOKEN = 'This clip keeps the native helper open while its line protocol is tested.'

async function fixture(dir: string): Promise<string | null> {
  const path = join(dir, 'clip.aiff')
  const { ok } = await run('say', ['-o', path, SPOKEN])
  return ok ? path : null
}

test('a held-open helper flushes one reply before being asked for the next', async (t) => {
  const bin = await sttBinary(join(import.meta.dirname, 'stt'))
  if (!bin) return t.skip('no swiftc / no helper source')

  const dir = mkdtempSync(join(tmpdir(), 'stt-'))
  const audio = await fixture(dir)
  if (!audio) {
    rmSync(dir, { recursive: true, force: true })
    return t.skip('no `say` on this box')
  }

  const s = transcribeSession(bin, audio)
  try {
    const answered = <T,>(p: Promise<T>) => new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('no answer in 30s — the helper is not flushing')), 30_000)
      p.then(
        (value) => { clearTimeout(timeout); resolve(value) },
        (error) => { clearTimeout(timeout); reject(error) },
      )
    })

    assert.deepEqual(await answered(s.transcribe(0, 0)), [])
    assert.deepEqual(await answered(s.transcribe(1000, 1000)), [])
  } finally {
    s.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a helper that dies mid-alignment answers everything still queued', async (t) => {
  const bin = await sttBinary(join(import.meta.dirname, 'stt'))
  if (!bin) return t.skip('no swiftc / no helper source')

  const s = transcribeSession(bin, join(import.meta.dirname, 'stt', 'no-such-file.aiff'))
  const answers = await Promise.all([s.transcribe(0, 1000), s.transcribe(0, 2000)])
  assert.deepEqual(answers, [[], []], 'a dead helper resolves rather than hangs')
  s.close()
})

test('parakeet worker transcribes primed rare answers and mispronunciations offline', async (t) => {
  const worker = await parakeetWorker(join(import.meta.dirname, 'stt'))
  if (!worker) return t.skip('no offline parakeet-mlx worker on this box')

  const dir = mkdtempSync(join(tmpdir(), 'parakeet-'))
  try {
    const aglet = join(dir, 'aglet.wav')
    const eeGlet = join(dir, 'ee-glet.wav')
    const eagle = join(dir, 'eagle.wav')
    const ok1 = (await run('say', ['-o', aglet, '--data-format=LEI16@16000', 'aglet'])).ok
    const ok2 = (await run('say', ['-o', eeGlet, '--data-format=LEI16@16000', 'ee glet'])).ok
    const ok3 = (await run('say', ['-o', eagle, '--data-format=LEI16@16000', 'eagle'])).ok
    if (!ok1 || !ok2 || !ok3) return t.skip('no `say` on this box')

    const hints = ['Aglet', 'aglets']
    const heardAglet = await worker.transcribe(aglet, hints)
    const heardEeGlet = await worker.transcribe(eeGlet, hints)
    const heardEagle = await worker.transcribe(eagle, hints)

    assert.ok(heardAglet && matchAnswer(heardAglet, hints), `aglet -> ${heardAglet}`)
    assert.ok(heardEeGlet && matchAnswer(heardEeGlet, hints), `ee glet -> ${heardEeGlet}`)
    assert.equal(matchAnswer(heardEagle ?? '', hints), false, `eagle -> ${heardEagle}`)
  } finally {
    worker.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('lazyParakeet stays cold at boot, deduplicates warmups, cools on demand and idle, and cancels in-flight warmups', async () => {
  let spawns = 0
  let closes = 0
  let releaseBoot: ((w: ParakeetWorker | null) => void) | undefined

  const makeWorker = (): ParakeetWorker => ({
    transcribe: async (wav) => `heard:${wav}`,
    close: () => { closes += 1 },
  })

  const managed = lazyParakeet('/unused', {
    idleMs: 40,
    create: () => {
      spawns += 1
      return new Promise((resolve) => { releaseBoot = resolve })
    },
  })

  assert.equal(spawns, 0, 'cold at creation')

  managed.warm()
  managed.warm()
  assert.equal(spawns, 1, 'concurrent warmups deduplicate')

  managed.cool()
  releaseBoot!(makeWorker())
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(closes, 1, 'worker finishing after cool() is closed immediately')

  const pending = managed.transcribe('q1.wav', ['Aglet'])
  assert.equal(spawns, 2)
  releaseBoot!(makeWorker())
  assert.equal(await pending, 'heard:q1.wav')
  assert.equal(closes, 1)

  await new Promise((r) => setTimeout(r, 80))
  assert.equal(closes, 2, 'idle timer unloads worker')

  managed.close()
  managed.warm()
  assert.equal(spawns, 2, 'closed manager never spawns again')
})

test('sttDemand warms for spoken quiz sessions and cools for minigames and lobby', () => {
  const s = newState()
  assert.equal(sttDemand(s), 'idle')

  s.arrival = { kind: 'lobby', id: 'l1', testedPlayerIds: [] }
  assert.equal(sttDemand(s), 'cool')

  s.setlist = {
    at: 0,
    done: 0,
    blocks: [
      { game: 'trivia', options: {}, count: 5, pack: 'party-30.txt' },
      { game: 'bow', options: {}, count: 1 },
    ],
  }
  s.arrival = { kind: 'introduction', id: 'i1', blockAt: 0, blockKey: 'b0' }
  assert.equal(sttDemand(s), 'warm', 'quiz block intro with pack warms early')

  s.arrival = { kind: 'introduction', id: 'i2', blockAt: 1, blockKey: 'b1' }
  assert.equal(sttDemand(s), 'cool', 'minigame block intro cools')

  delete s.arrival
  s.readingActive = true
  assert.equal(sttDemand(s), 'warm', 'active reading warms')

  s.minigame = { id: 'poker', matchId: 'm1', phase: 'ready', options: { durationSec: 60, seed: 1 }, participants: [] }
  assert.equal(sttDemand(s), 'cool', 'any open minigame cools even if readingActive was stale')
})
