import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Busy, guarded, hostAllowed } from './devroutes.ts'

test('only this machine, its own name, an IP or a host the config allows reach the dev routes', () => {
  for (const host of ['localhost:5173', 'LOCALHOST', 'app.localhost:5173', '127.0.0.1:5173', '192.168.1.20:5173', '[::1]:5173', 'k16:5173', 'K16']) assert.equal(hostAllowed(host, [], 'k16'), true, host)
  for (const host of ['evil.example:5173', 'k16.evil.example', 'localhost.evil.example', '[::1', '', undefined]) assert.equal(hostAllowed(host, [], 'k16'), false, String(host))
  assert.equal(hostAllowed('studio.lan:5173', ['studio.lan'], 'k16'), true)
  assert.equal(hostAllowed('a.studio.lan', ['.studio.lan'], 'k16'), true)
  assert.equal(hostAllowed('studio.lan', ['.studio.lan'], 'k16'), true)
  assert.equal(hostAllowed('evil.example', true, 'k16'), true, 'a config that allows every host is kept')
})

const response = () => {
  const res = { statusCode: 200, headersSent: false, writableEnded: false, body: '', headers: {} as Record<string, string>, setHeader(k: string, v: string) { this.headers[k] = v }, end(b: string) { this.body = b; this.writableEnded = true } }
  return res
}

test('a route that throws answers with a sentence instead of taking the server down', async () => {
  const cases: [() => unknown, number][] = [[() => { throw new Error('boom') }, 500], [async () => { throw new Error('late') }, 500], [() => { throw new Busy('held') }, 503]]
  for (const [fn, code] of cases) {
    const res = response()
    guarded(fn)({} as never, res as never, () => {})
    await new Promise((done) => setImmediate(done))
    assert.equal(res.statusCode, code)
    assert.match(JSON.parse(res.body).error, code === 503 ? /busy/ : /failed: (boom|late)/)
  }
  const ended = { ...response(), writableEnded: true, headersSent: true }
  guarded(async () => { throw new Error('after the answer') })({} as never, ended as never, () => {})
  await new Promise((done) => setImmediate(done))
  assert.equal(ended.body, '', 'an answer already sent is left alone')
})
