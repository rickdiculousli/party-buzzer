import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unplayable } from './registry.ts'
import { makeInk } from './ink/definition.ts'
import { loadInkCards } from './ink/cards.ts'

test('a pack check reads the file again, so a pack fixed mid-night makes the game playable', () => {
  const dir = mkdtempSync(join(tmpdir(), 'unplayable-'))
  try {
    const path = join(dir, 'phantom-ink.txt')
    const ink = makeInk(() => loadInkCards(path))
    assert.deepEqual(unplayable({ ink }), { ink: 'ink-cards' }, 'a missing pack')
    writeFileSync(path, 'P: only one prompt\n')
    assert.deepEqual(unplayable({ ink }), { ink: 'ink-cards' }, 'a broken pack')
    writeFileSync(path, `${Array.from({ length: 16 }, (_, i) => `P: Prompt ${i}?`).join('\n')}\nW: a | b | c | d | e | f\n`)
    assert.deepEqual(unplayable({ ink }), {})
    assert.equal(ink.prepare?.(), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
