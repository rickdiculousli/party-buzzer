import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CAPTURE_MARK, emptiable } from './out.ts'

test('a capture tool empties only scratch, an empty folder or its own earlier output', () => {
  const root = mkdtempSync(join(tmpdir(), 'pb-out-'))
  try {
    for (const dir of ['.qa/night', 'cache/shots', 'src', 'earlier', 'empty']) mkdirSync(join(root, dir), { recursive: true })
    for (const dir of ['.qa/night', 'cache/shots', 'src', 'earlier']) writeFileSync(join(root, dir, 'kept.txt'), '')
    writeFileSync(join(root, 'earlier', CAPTURE_MARK), '')
    const ok = (out: string) => emptiable(join(root, out), root)
    assert.deepEqual(['.qa/night', 'cache/shots', 'cache/new/deep', 'empty', 'earlier', 'missing'].map(ok), [true, true, true, true, true, true])
    assert.equal(ok('src'), false, 'a folder of someone else\'s files')
    assert.equal(ok('.'), false, 'the checkout itself')
    assert.equal(ok('cache'), false, 'the scratch root itself, which other tools share')
    assert.equal(ok('.qa/../src'), false, 'a path that only looks like scratch')
  } finally {
    rmSync(root, { recursive: true })
  }
})

test('the night and quiz tours refuse to empty a folder of someone else\'s files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-out-'))
  try {
    writeFileSync(join(dir, 'kept.txt'), '')
    for (const tool of ['night.ts', 'around.ts']) {
      const run = spawnSync(process.execPath, [fileURLToPath(new URL(tool, import.meta.url)), '--out', dir], { encoding: 'utf8' })
      assert.equal(run.status, 1, tool)
      assert.match(run.stderr, /refusing to empty/, tool)
      assert.ok(existsSync(join(dir, 'kept.txt')), tool)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})
