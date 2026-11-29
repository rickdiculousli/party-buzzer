import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WebSocket } from 'ws'
import { startServer } from './index.ts'
import { BEAT_MISSES, type ServerMsg } from '../shared/protocol.ts'

test('a socket that stops answering pings is cut after the allowed misses; one that answers stays', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'buzzer-beat-'))
  const server = await startServer({
    port: 0, statePath: join(dir, 'state.json'), setlistDir: join(dir, 'setlists'), transcribe: null, tls: false, beatMs: 30,
  })
  try {
    const open = (name: string, autoPong: boolean) => new Promise<{ ws: WebSocket; beats: () => number }>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { autoPong })
      let beats = 0
      ws.on('message', (raw) => {
        if (JSON.parse(String(raw)).t === 'beat') beats++
      })
      ws.on('open', () => {
        ws.send(JSON.stringify({ t: 'hello', role: 'player', playerId: name, name }))
        resolve({ ws, beats: () => beats })
      })
    })
    const gone = await open('gone', false)
    const here = await open('here', true)
    await new Promise((resolve) => gone.ws.on('close', resolve))
    assert.equal(gone.beats(), BEAT_MISSES)

    await new Promise((resolve) => setTimeout(resolve, 30 * (BEAT_MISSES + 3)))
    const connected = (id: string) => server.hub.state.players.find((p) => p.id === id)?.connected
    assert.equal(connected('gone'), false)
    assert.equal(connected('here'), true)
    assert.equal(here.ws.readyState, WebSocket.OPEN)
    assert.ok(here.beats() > BEAT_MISSES)
    here.ws.close()
  } finally {
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a new socket first hears which build is being served, read fresh, and every beat carries the server clock', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'buzzer-beat-'))
  const dist = join(dir, 'dist')
  mkdirSync(dist)
  const page = (entry: string) => writeFileSync(
    join(dist, 'index.html'),
    `<head><script type="module" crossorigin src="${entry}"></script><link rel="stylesheet" href="/assets/index-x.css"></head>`,
  )
  page('/assets/index-abc123.js')
  const server = await startServer({
    port: 0, statePath: join(dir, 'state.json'), setlistDir: join(dir, 'setlists'), transcribe: null, tls: false, beatMs: 30, distDir: dist,
  })
  try {
    const untilBeat = () => new Promise<ServerMsg[]>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`)
      const heard: ServerMsg[] = []
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as ServerMsg
        heard.push(msg)
        if (msg.t !== 'beat') return
        ws.close()
        resolve(heard)
      })
    })
    const before = Date.now()
    const heard = await untilBeat()
    assert.deepEqual(heard[0], { t: 'build', entry: '/assets/index-abc123.js' })
    const beat = heard[heard.length - 1]
    assert.ok(beat.t === 'beat' && beat.now >= before && beat.now <= Date.now(), 'the beat is stamped as it leaves')

    page('/assets/index-def456.js')
    assert.deepEqual((await untilBeat())[0], { t: 'build', entry: '/assets/index-def456.js' }, 'a rebuilt dist is named to the next socket')

    rmSync(dist, { recursive: true })
    assert.deepEqual((await untilBeat()).filter((m) => m.t === 'build'), [], 'no dist, no build message')
  } finally {
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
