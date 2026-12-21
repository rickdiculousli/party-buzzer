import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from './speech.ts'
import { transcribeSession, sttBinary, parakeetWorker } from './stt.ts'
import { matchAnswer } from './match.ts'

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
