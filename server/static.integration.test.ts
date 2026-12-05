import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { etagOf, packMediaFile, sameEtag, startServer } from './index.ts'

test('a static file carries a checksum etag: an unchanged file answers 304 with no body, a changed one is sent whole', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'buzzer-static-'))
  const dist = join(dir, 'dist')
  mkdirSync(join(dist, 'sounds'), { recursive: true })
  const file = join(dist, 'sounds', 'a.wav')
  const first = Buffer.from('RIFF first take')
  writeFileSync(file, first)
  const server = await startServer({
    port: 0, statePath: join(dir, 'state.json'), setlistDir: join(dir, 'setlists'), transcribe: null, tls: false, distDir: dist,
  })
  const get = (etag?: string) => fetch(`http://127.0.0.1:${server.port}/sounds/a.wav`, { cache: 'no-store', headers: etag ? { 'if-none-match': etag } : {} })
  try {
    const fresh = await get()
    const etag = fresh.headers.get('etag')!
    assert.equal(fresh.status, 200)
    assert.equal(etag, etagOf(first))
    assert.equal(fresh.headers.get('cache-control'), 'no-cache')
    assert.deepEqual(Buffer.from(await fresh.arrayBuffer()), first)

    const again = await get(etag)
    assert.equal(again.status, 304)
    assert.equal(again.headers.get('etag'), etag)
    assert.equal((await again.arrayBuffer()).byteLength, 0)

    const second = Buffer.from('RIFF second take')
    writeFileSync(file, second)
    const changed = await get(etag)
    assert.equal(changed.status, 200)
    assert.notEqual(changed.headers.get('etag'), etag)
    assert.deepEqual(Buffer.from(await changed.arrayBuffer()), second)
  } finally {
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('if-none-match is read as a list, with or without the weak mark', () => {
  assert.equal(sameEtag('"a", W/"b"', '"b"'), true)
  assert.equal(sameEtag('"a"', '"b"'), false)
  assert.equal(sameEtag(undefined, '"b"'), false)
})

test('pack media serves a pack image and refuses the pack text, which holds the answers, and any path out of the folder', () => {
  assert.equal(packMediaFile('images/camel.svg'), 'images/camel.svg')
  assert.equal(packMediaFile('sample.txt'), null)
  assert.equal(packMediaFile('pack.json'), null)
  assert.equal(packMediaFile('../secret.png'), null)
  assert.equal(packMediaFile('images/../../secret.png'), null)
})
