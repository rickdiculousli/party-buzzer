import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { CUE_SEMANTIC, VERDICT_NOTE_MS } from '../../shared/choreography.ts'
import { GROOVE_FILES } from '../music.ts'
import { CORE_CATALOG, CORE_MANIFEST, createCoreCatalog, mergeSoundKits } from './catalog.ts'
import { CORE_SPECS } from './kits/index.ts'
import { playsOnSurface, type SoundKit } from './spec.ts'

test('every cue in CUE_SEMANTIC has a matching CueSpec and ingested manifest entry', () => {
  const specMap = new Map(CORE_SPECS.map((s) => [s.id, s]))
  assert.equal(specMap.size, CORE_SPECS.length, 'duplicate CueSpec ids')
  const semanticIds = Object.keys(CUE_SEMANTIC).sort()
  const specIds = CORE_SPECS.map((s) => s.id).sort()
  const manifestIds = Object.keys(CORE_MANIFEST.cues).sort()
  assert.deepEqual(specIds, semanticIds)
  assert.deepEqual(manifestIds, semanticIds)
  for (const spec of CORE_SPECS) {
    assert.equal(spec.semantic, CUE_SEMANTIC[spec.id], `${spec.id} semantic drift`)
    const entry = CORE_CATALOG.get(spec.id)
    assert.ok(entry, `${spec.id} missing from CORE_CATALOG`)
    assert.ok(entry.recipe.length > 0, `${spec.id} recipe is empty`)
    assert.ok(entry.durationMs > 0, `${spec.id} durationMs must be positive`)
  }
})

test('verdict cues keep VERDICT_NOTE_MS as their declarative anchorMs', () => {
  assert.equal(CORE_CATALOG.get('award')?.anchorMs, VERDICT_NOTE_MS)
  assert.equal(CORE_CATALOG.get('penalty')?.anchorMs, VERDICT_NOTE_MS)
})

test('every catalog file exists on disk and every shipped file is credited', () => {
  for (const file of CORE_CATALOG.allFiles()) {
    assert.ok(existsSync(new URL(`../public${file}`, import.meta.url)), `${file} is missing`)
  }
  const sounds = new URL('../public/sounds/', import.meta.url)
  const credits = readFileSync(new URL('CREDITS.md', sounds), 'utf8')
  const shipped = readdirSync(sounds, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(wav|flac|ogg)$/.test(f) && !f.startsWith('demo-'))
  assert.ok(shipped.length > 0)
  for (const file of shipped) {
    assert.ok(credits.includes(`\`${file}\``), `${file} missing from CREDITS.md`)
  }
})

test('surface file lists prime only the files played on that surface', () => {
  for (const surface of ['board', 'phone'] as const) {
    const list = CORE_CATALOG.filesFor(surface)
    for (const entry of CORE_CATALOG.list()) {
      if (playsOnSurface(entry.surface, surface)) {
        for (const file of entry.files) {
          assert.ok(list.includes(file), `${surface} plays ${entry.id} without priming ${file}`)
        }
      }
    }
    for (const file of list) {
      assert.ok(
        GROOVE_FILES.includes(file) ||
          CORE_CATALOG.list().some((e) => playsOnSurface(e.surface, surface) && e.files.includes(file)),
        `${surface} primes unused file ${file}`,
      )
    }
  }
  for (const file of GROOVE_FILES) {
    assert.ok(CORE_CATALOG.filesFor('board').includes(file))
    assert.ok(!CORE_CATALOG.filesFor('phone').includes(file))
  }
})

test('mergeSoundKits adds an extension SoundKit without mutating CORE_CATALOG', () => {
  const kit: SoundKit = {
    id: 'sample-ext',
    specs: [
      {
        id: 'ext-ping',
        kit: 'sample-ext',
        surface: 'phone',
        semantic: 'ambient',
        pitched: true,
        level: { tier: 'signal' },
        source: { kind: 'asset', file: '/sounds/sample-ext/ping.flac', room: 0.1 },
        credit: 'test',
      },
    ],
    manifest: {
      version: 1,
      cues: {
        'ext-ping': { durationMs: 420, gainDb: -6, onsetMs: 0, phon: 68, truePeakDb: -10, monoLossDb: 0 },
      },
    },
  }
  const merged = mergeSoundKits(createCoreCatalog(), kit)
  const ping = merged.get('ext-ping')
  assert.ok(ping)
  assert.equal(ping.durationMs, 420)
  assert.equal(ping.surface, 'phone')
  assert.ok(merged.filesFor('phone').includes('/sounds/sample-ext/ping.flac'))
  assert.ok(!merged.filesFor('board').includes('/sounds/sample-ext/ping.flac'))
  assert.ok(merged.allFiles().includes('/sounds/sample-ext/ping.flac'))
  assert.equal(CORE_CATALOG.get('ext-ping'), undefined)
})
