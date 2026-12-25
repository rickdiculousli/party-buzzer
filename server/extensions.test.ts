import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadExtensions } from './extensions.ts'

test('every game folder in every extension repo is found by its name, and a name is used once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'extensions-'))
  const root = pathToFileURL(`${dir}/`)
  const add = (path: string, name: string) => {
    mkdirSync(join(dir, 'extensions', path), { recursive: true })
    writeFileSync(join(dir, 'extensions', path, 'game.ts'), `export default { name: '${name}' }\n`)
  }
  try {
    assert.deepEqual(await loadExtensions('game.ts', root), {})
    add('mine/chess', 'Chess')
    add('shared/darts', 'Darts')
    assert.deepEqual(await loadExtensions('game.ts', root), { chess: { name: 'Chess' }, darts: { name: 'Darts' } })
    add('shared/chess', 'Other chess')
    await assert.rejects(loadExtensions('game.ts', root), /two games are called chess/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
