import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { ARM_DELAY_MS } from './state.ts'
import { COLLECT, FakeClient, REVEAL, SETTLE, withServer } from './e2e.ts'

test('the player who pressed first wins despite arriving last', async () => {
  await withServer(async (url) => {
    const host = new FakeClient(url, 'host')
    const amy = new FakeClient(url, 'player', 0)
    const bea = new FakeClient(url, 'player', 40)
    await host.open()
    await amy.open('Amy')
    await bea.open('Bea')
    await amy.sync()
    await bea.sync()

    host.send({ t: 'host', action: { a: 'arm' } })
    await sleep(30)

    amy.buzz()
    await sleep(ARM_DELAY_MS)

    bea.buzz()
    await sleep(20)
    amy.buzz()

    await sleep(SETTLE)

    const order = host.last.round.order
    assert.equal(host.last.round.phase, 'LOCKED')
    assert.deepEqual(
      order.map((b) => b.name),
      ['Bea', 'Amy'],
      'arrival order would have put Amy first; press order must win',
    )
    assert.ok(order[1].deltaMs >= 10, `expected ~20ms gap, got ${order[1].deltaMs}`)

    for (const c of [host, amy, bea]) c.close()
  })
})

test('the leader shows early, and a slow packet with an early stamp takes the lead', async () => {
  await withServer(async (url) => {
    const host = new FakeClient(url, 'host')
    const amy = new FakeClient(url, 'player')
    const bea = new FakeClient(url, 'player')
    await host.open()
    await amy.open('Amy')
    await bea.open('Bea')
    await amy.sync()
    await bea.sync()

    host.send({ t: 'host', action: { a: 'arm' } })
    await sleep(ARM_DELAY_MS + 20)

    amy.buzz()

    await sleep(60)
    assert.equal(host.last.round.order.length, 0, 'the room waits a beat')
    assert.equal(host.last.round.phase, 'COLLECTING')

    await sleep(REVEAL)
    assert.equal(host.last.round.phase, 'COLLECTING', 'the window is still open')
    assert.equal(host.last.round.order[0]?.name, 'Amy', 'the leader shows early')

    bea.buzz(-400)
    await sleep(80)
    assert.equal(host.last.round.phase, 'COLLECTING')
    assert.equal(host.last.round.order[0]?.name, 'Bea', 'the trickle can take the lead')

    host.send({ t: 'host', action: { a: 'correct' } })
    await sleep(60)
    assert.equal(host.last.round.phase, 'COLLECTING', 'mid-window judging is refused')
    assert.equal(host.last.round.award, undefined)
    assert.equal(host.last.scores[bea.playerId] ?? 0, 0)

    await sleep(SETTLE)
    const round = host.last.round
    assert.equal(round.phase, 'LOCKED')
    assert.deepEqual(
      round.order.map((b) => b.name),
      ['Bea', 'Amy'],
    )

    host.send({ t: 'host', action: { a: 'correct' } })
    await sleep(50)
    assert.equal(host.last.scores[bea.playerId], 100)
    assert.equal(host.last.scores[amy.playerId], 0, 'only the winner scores')
    assert.deepEqual(host.last.round.award, { name: 'Bea', playerId: bea.playerId, points: 100 })
    assert.equal(host.last.round.order.length, 2, 'the order stays up after scoring')

    for (const c of [host, amy, bea]) c.close()
  })
})

test('host command results cross the socket and rejected clicks do not consume undo', async () => {
  await withServer(async (url) => {
    const host = new FakeClient(url, 'host')
    await host.open()
    try {
      host.send({ t: 'host', action: { a: 'setValue', value: 400 } })
      host.send({ t: 'host', action: { a: 'setValue', value: 400 } })
      host.send({ t: 'host', action: { a: 'correct' } })
      host.send({ t: 'host', action: { a: 'undo' } })
      for (let tries = 0; host.results.length < 4 && tries < 100; tries++) await sleep(5)
      assert.deepEqual(host.results.map((r) => r.result), [
        { status: 'applied' },
        { status: 'unchanged' },
        { status: 'refused', reason: 'no-leader' },
        { status: 'applied' },
      ])
      assert.equal(host.last.round.value, 100)
    } finally {
      host.close()
    }
  })
})

test('undo takes back an award, including the one before it', async () => {
  await withServer(async (url) => {
    const host = new FakeClient(url, 'host')
    const amy = new FakeClient(url, 'player')
    await host.open()
    await amy.open('Amy')

    const award = async (score: number) => {
      await host.request({ t: 'host', action: { a: 'arm' } })
      await sleep(ARM_DELAY_MS + 20)
      amy.buzz()
      await host.until((s) => s.round.phase === 'LOCKED', 'the buzz locked')
      await host.request({ t: 'host', action: { a: 'correct' } })
      await host.until((s) => s.scores[amy.playerId] === score, `score ${score}`)
    }

    await award(100)
    await award(200)

    await host.request({ t: 'host', action: { a: 'undo' } })
    await host.until((s) => s.scores[amy.playerId] === 100, 'the second award undone')
    assert.equal((await host.request({ t: 'host', action: { a: 'undo' } })).status, 'applied')
    assert.equal(host.last.scores[amy.playerId], 100, 'undoing the arm keeps the score')

    for (const c of [host, amy]) c.close()
  })
})

test('a player reconnects with the same identity and score', async () => {
  await withServer(async (url) => {
    const host = new FakeClient(url, 'host')
    const amy = new FakeClient(url, 'player')
    await host.open()
    await amy.open('Amy')

    amy.send({ t: 'hello', role: 'player', name: 'Amy' })
    await sleep(50)
    assert.equal(host.last.players.length, 1, 'a re-hello must not duplicate')

    host.send({ t: 'host', action: { a: 'setScore', key: amy.playerId, score: 700 } })
    await sleep(50)
    amy.close()
    await sleep(50)

    const again = new FakeClient(url, 'player')
    await again.open(undefined, amy.playerId)
    await sleep(50)

    assert.equal(host.last.players.length, 1, 'no duplicate player on reconnect')
    assert.equal(host.last.players[0].connected, true)
    assert.equal(host.last.players[0].name, 'Amy', 'name survived the reconnect')
    assert.equal(host.last.scores[amy.playerId], 700)

    again.close()
    host.close()
  })
})

test('a socket that never says hello hears no state, and the ledger reaches the host with its state and a board that joins later', async () => {
  await withServer(async (url) => {
    const host = new FakeClient(url, 'host')
    const amy = new FakeClient(url, 'player')
    await host.open()
    await amy.open('Amy')
    const silent = new WebSocket(`${url.replace('http', 'ws')}/ws`)
    const heard: string[] = []
    silent.onmessage = (ev) => heard.push(JSON.parse(ev.data as string).t)
    await new Promise((resolve) => { silent.onopen = resolve })

    await host.request({ t: 'host', action: { a: 'arm' } })
    host.send({ t: 'act', act: 'whole', data: 'The unread remainder of the question.' })
    await host.until((s) => s.round.whole !== undefined, 'the whole question on the host')
    await host.untilOpen()
    amy.buzz()
    await host.until((s) => s.round.phase === 'LOCKED', 'the lock')
    await host.request({ t: 'host', action: { a: 'correct' } })
    assert.ok(host.last.night?.facts.some((f) => f.kind === 'verdict'), 'the verdict is in the ledger the host holds with that state')
    assert.equal(amy.last.night, undefined, 'a phone is never sent it')

    silent.send(JSON.stringify({ t: 'ping', t0: 0 }))
    while (!heard.includes('pong')) await sleep(5)
    assert.deepEqual(heard.filter((t) => t !== 'beat' && t !== 'build'), ['pong'], 'only its own pong')

    const late = new FakeClient(url, 'board')
    await late.open()
    assert.deepEqual(late.last.night, host.last.night, 'a board that joins later has the ledger with its first state')

    for (const c of [host, amy, late]) c.close()
    silent.close()
  })
})
