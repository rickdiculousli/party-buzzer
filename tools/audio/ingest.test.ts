import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CORE_SPECS } from '../../client/audio/kits/index.ts'
import { CORE_MANIFEST } from '../../client/audio/catalog.ts'
import { LIMITER } from '../../client/audio/engine.ts'
import type { CueSpec } from '../../client/audio/spec.ts'
import { extensionGames } from '../../vite.extensions.ts'
import { checkPrivateExtensionLeaks } from '../boundaries.ts'
import { encodeWav } from './dsp.ts'
import { ingestSpecs } from './ingest.ts'

test('ingestSpecs derives durationMs and solves gainDb within target phon and peak ceiling', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-ingest-'))
  try {
    const soundsDir = join(dir, 'sounds/test')
    mkdirSync(soundsDir, { recursive: true })
    const rate = 48000
    const len = Math.round(rate * 0.4)
    const left = new Float32Array(len)
    const right = new Float32Array(len)
    for (let i = 0; i < len; i++) {
      const env = i < 480 ? i / 480 : i > len - 1440 ? (len - i) / 1440 : 1
      const s = 0.5 * env * Math.sin((2 * Math.PI * 523.25 * i) / rate)
      left[i] = s
      right[i] = s
    }
    writeFileSync(join(soundsDir, 'tone.wav'), encodeWav({ rate, left, right }))
    writeFileSync(join(dir, 'sounds/CREDITS.md'), '| `test/tone.wav` | test | CC0 |\n')

    const spec: CueSpec = {
      id: 'test-tone',
      kit: 'test',
      surface: 'board',
      semantic: 'ambient',
      pitched: true,
      level: { tier: 'signal' },
      source: { kind: 'asset', file: '/sounds/test/tone.wav' },
      credit: 'test',
    }
    const { manifest, issues } = ingestSpecs([spec], {
      publicDir: dir,
      creditsPath: join(dir, 'sounds/CREDITS.md'),
    })
    assert.deepEqual(issues.filter((i) => i.severity === 'error'), [])
    const entry = manifest.cues['test-tone']
    assert.ok(entry)
    assert.equal(entry.durationMs, 400)
    assert.ok(Math.abs(entry.phon - 68) <= 0.5, `phon was ${entry.phon}`)
    assert.ok(entry.truePeakDb <= LIMITER.threshold - 0.25)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ingestSpecs flags missing CREDITS.md entries and out-of-phase mono fold-down', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-ingest-bad-'))
  try {
    const soundsDir = join(dir, 'sounds/test')
    mkdirSync(soundsDir, { recursive: true })
    const rate = 48000
    const len = Math.round(rate * 0.25)
    const left = new Float32Array(len)
    const right = new Float32Array(len)
    for (let i = 0; i < len; i++) {
      const s = 0.3 * Math.sin((2 * Math.PI * 440 * i) / rate)
      left[i] = s
      right[i] = -s
    }
    writeFileSync(join(soundsDir, 'anti.wav'), encodeWav({ rate, left, right }))
    writeFileSync(join(dir, 'sounds/CREDITS.md'), '| other | test | CC0 |\n')

    const spec: CueSpec = {
      id: 'anti',
      kit: 'test',
      surface: 'board',
      semantic: 'ambient',
      pitched: true,
      level: { tier: 'signal' },
      source: { kind: 'asset', file: '/sounds/test/anti.wav' },
      credit: 'test',
    }
    const { issues } = ingestSpecs([spec], {
      publicDir: dir,
      creditsPath: join(dir, 'sounds/CREDITS.md'),
    })
    const errors = issues.filter((i) => i.severity === 'error')
    assert.ok(errors.some((e) => e.detail.includes('mono fold-down')))
    assert.ok(errors.some((e) => e.detail.includes('not listed')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('core catalog.generated.json contains only core cues and matches CORE_SPECS count', () => {
  const ids = new Set(CORE_SPECS.map((s) => s.id))
  for (const key of Object.keys(CORE_MANIFEST.cues)) {
    assert.ok(ids.has(key as never), `unexpected manifest cue "${key}"`)
  }
  assert.equal(Object.keys(CORE_MANIFEST.cues).length, CORE_SPECS.length)
})

test('audio:ingest --ext writes an isolated extension manifest and vite.extensions.ts exposes SOUND_KITS without leaking private names', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  const plugin = extensionGames()
  const load = typeof plugin.load === 'function' ? plugin.load : plugin.load?.handler
  const code = load?.call({} as never, join(root, 'client/audio/extensions.ts'))
  assert.ok(typeof code === 'string' && code.includes('sound-kit.ts') && code.includes('EXTENSION_SOUND_KITS'))
  assert.deepEqual(checkPrivateExtensionLeaks(root), [])

  const dir = mkdtempSync(join(tmpdir(), 'pb-ext-ingest-'))
  try {
    mkdirSync(join(dir, 'public/sounds/ext'), { recursive: true })
    const rate = 48000
    const len = Math.round(rate * 0.25)
    const wave = Float32Array.from({ length: len }, (_, i) => {
      const env = i < 480 ? i / 480 : i > len - 1440 ? (len - i) / 1440 : 1
      return 0.4 * env * Math.sin((2 * Math.PI * 523.25 * i) / rate)
    })
    writeFileSync(join(dir, 'public/sounds/ext/ping.wav'), encodeWav({ rate, left: wave, right: wave }))
    writeFileSync(
      join(dir, 'sound-kit.ts'),
      `export const specs = [{ id: 'ext-ping', kit: 'ext', surface: 'board', semantic: 'ambient', pitched: true, level: { tier: 'signal' }, source: { kind: 'asset', file: '/sounds/ext/ping.wav' }, credit: 'test' }]\n`,
    )
    execFileSync(process.execPath, [join(root, 'tools/audio/ingest.ts'), '--ext', dir], { cwd: root })
    const out = JSON.parse(readFileSync(join(dir, 'catalog.generated.json'), 'utf8')) as { cues: Record<string, { durationMs: number; phon: number }> }
    assert.equal(out.cues['ext-ping']?.durationMs, 250)
    assert.ok(Math.abs((out.cues['ext-ping']?.phon ?? 0) - 68) <= 0.5)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
