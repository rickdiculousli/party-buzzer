import { test as nodeTest, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Hub, type Conn, type ReaderControls } from './hub.ts'
import { newState } from './state.ts'
import { beginFor } from './night.ts'
import { scoresLeft, titleCardOf } from '../shared/wall.ts'
import { MinigameRuntime } from './minigames/runtime.ts'
import type { HostAction, SetlistBlock } from '../shared/protocol.ts'

function test(name: string, fn: () => void): void {
  nodeTest(name, () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    try {
      fn()
    } finally {
      mock.timers.reset()
    }
  })
}

const tick = (ms: number) => mock.timers.tick(ms)

const QUIZ: SetlistBlock = { game: 'trivia', options: {}, count: 1, pack: 'p.txt' }
const BOW: SetlistBlock = { game: 'bow', options: { durationSec: 5, seed: 1 }, count: 1 }

function room(opts: { introSec?: number; nextSec?: number; autoplay?: boolean } = {}) {
  const state = newState()
  state.players = [
    { id: 'ada', name: 'Ada', hue: 1, connected: true },
    { id: 'bo', name: 'Bo', hue: 1, connected: true },
  ]
  const reads: number[] = []
  const said: string[] = []
  const reader: ReaderControls = {
    async select() {}, start() { reads.push(Date.now()) }, carryOn() { reads.push(Date.now()) }, pause() {}, resume() {}, stop() {}, rewind() {},
    closeChoice() {}, announce(text) { said.push(text) },
  }
  const hub = new Hub(state, { reader })
  const runtime = new MinigameRuntime(state, {
    onState: (cause) => hub.minigameChanged(cause), onFrame() {}, onAck() {},
    onComplete: (matchId, results) => hub.completeMinigame(matchId, results),
  })
  hub.setMinigameRuntime(runtime)
  const conns = Object.fromEntries(['ada', 'bo'].map((id) => {
    const conn: Conn = { id, role: 'player', playerId: id, send() {} }
    hub.add(conn)
    return [id, conn]
  }))
  const dispatch = (action: HostAction) => hub.dispatch(action)
  const go = () => dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })
  if (opts.autoplay !== false) {
    dispatch({ a: 'setAutoplay', on: true, nextSec: opts.nextSec ?? 3, buzzSec: 10, reboundSec: 4, introSec: opts.introSec ?? 5 })
  }
  const ready = (id: string) => hub.handle(conns[id], { t: 'minigameLobby', change: { do: 'ready', on: true } })
  const finishMatch = () => {
    tick(3_100)
    runtime.pump()
    tick(5_000 + 3_100)
    runtime.pump()
  }
  const timers = () => (hub as unknown as { night: Map<string, unknown> }).night.size
  const arrival = () => state.arrival
  return { state, hub, runtime, arrival, dispatch, go, ready, conns, reads, said, finishMatch, timers }
}

function winQuestion(r: ReturnType<typeof room>, id: string) {
  r.dispatch({ a: 'arm' })
  tick(400)
  r.hub.handle(r.conns[id], { t: 'buzz', at: Date.now(), attemptId: r.state.round.attemptId })
  tick(1_100)
  r.dispatch({ a: 'correct' })
}

function playMatch(r: ReturnType<typeof room>, results: { playerId: string; points: number; place?: number }[]) {
  r.dispatch({ a: 'startMinigame' })
  tick(3_100)
  r.runtime.pump()
  r.hub.completeMinigame(r.state.minigame!.matchId, results.map((x) => ({ ...x, shots: 0 })))
  r.dispatch({ a: 'closeMinigame' })
}

const TRIVIA: SetlistBlock = { game: 'trivia', options: {}, count: 1, value: 300 }
const TUG: SetlistBlock = { game: 'tug', options: { durationSec: 10 }, count: 1 }

test('an introduction is raised for each fresh block under autoplay, and only the first without it', () => {
  const quiet = room({ autoplay: false })
  quiet.dispatch({ a: 'setSetlist', blocks: [QUIZ, QUIZ] })
  assert.equal(quiet.arrival()?.kind, 'introduction', 'a fresh start always introduces its first block')
  assert.deepEqual(quiet.said, [], 'and says nothing without autoplay')
  quiet.dispatch({ a: 'closeArrival', arrivalId: quiet.arrival()!.id })
  quiet.dispatch({ a: 'arm' })
  quiet.dispatch({ a: 'next' })
  assert.equal(quiet.state.setlist?.at, 1)
  assert.equal(quiet.arrival(), undefined, 'a later block waits for the host without autoplay')

  const r = room()
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ, QUIZ, BOW] })
  const first = r.arrival()
  assert.equal(first?.kind === 'introduction' && first.blockKey, '0:trivia')
  r.dispatch({ a: 'closeArrival', arrivalId: r.arrival()!.id })
  r.dispatch({ a: 'arm' })
  r.dispatch({ a: 'next' })
  const intro = r.arrival()
  assert.ok(intro?.kind === 'introduction' && intro.blockAt === 1 && intro.blockKey === '1:trivia')
  assert.match(r.said.at(-1)!, /^Next: Trivia\./, 'the voice is asked to read it')
  r.dispatch({ a: 'setlistJump', at: 2 })
  const jumped = r.arrival()
  assert.ok(jumped?.kind === 'introduction' && jumped.blockKey === '2:bow', 'a jump introduces too')
  r.dispatch({ a: 'setlistJump', at: 3 })
  assert.equal(r.arrival(), undefined, 'a spent setlist has no block to introduce')
})

test('the first introduction waits for Continue; later ones dismiss themselves after introSec', () => {
  const r = room({ introSec: 3 })
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ, QUIZ] })
  tick(120_000)
  assert.equal(r.arrival()?.kind, 'introduction', 'block 0 never dismisses itself')
  assert.equal(r.timers(), 0)
  assert.equal(r.reads.length, 0)
  r.go()
  assert.equal(r.reads.length, 1, 'Continue is the one press that starts the night')

  r.dispatch({ a: 'arm' })
  r.dispatch({ a: 'next' })
  assert.equal(r.arrival()?.kind === 'introduction' && (r.arrival() as { blockAt: number }).blockAt, 1)
  tick(2_999)
  assert.equal(r.arrival()?.kind, 'introduction')
  assert.equal(r.reads.length, 1)
  tick(1)
  assert.equal(r.arrival(), undefined)
  assert.equal(r.reads.length, 2, 'the reader carries on once the block may begin')
})

test('the host Continue cancels the timer: one dismissal, one start, nothing doubled', () => {
  const r = room({ introSec: 3 })
  let changes = 0
  r.hub.setOnChange(() => changes++)
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ] })
  tick(1_000)
  r.dispatch({ a: 'closeArrival', arrivalId: r.arrival()!.id })
  assert.equal(r.reads.length, 1)
  const settled = changes
  tick(10_000)
  assert.equal(changes, settled, 'the old timer never fires')
  assert.equal(r.reads.length, 1)
  assert.equal(r.timers(), 0)
})

test('with autoplay off an introduction waits for the host and starts nothing', () => {
  const r = room({ autoplay: false })
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ] })
  tick(120_000)
  assert.equal(r.arrival()?.kind, 'introduction')
  r.dispatch({ a: 'closeArrival', arrivalId: r.arrival()!.id })
  assert.equal(r.reads.length, 0)
  assert.equal(r.timers(), 0)
})

test('undo after a dismissal restores the introduction under a fresh id, with a full timer', () => {
  const r = room({ introSec: 4 })
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ, QUIZ] })
  r.dispatch({ a: 'setlistJump', at: 1 })
  const first = r.arrival()!
  tick(4_000)
  assert.equal(r.arrival(), undefined)

  r.dispatch({ a: 'undo' })
  const back = r.arrival()
  assert.ok(back?.kind === 'introduction')
  assert.notEqual(back.id, first.id)
  assert.equal(back.blockKey, first.kind === 'introduction' ? first.blockKey : '')
  tick(3_999)
  assert.equal(r.arrival()?.id, back.id, 'it holds for the full introSec again')
  tick(1)
  assert.equal(r.arrival(), undefined)
})

test('one Undo takes back a dismissal and the match it opened, and automation runs again from it', () => {
  const r = room({ introSec: 4 })
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ, BOW] })
  r.dispatch({ a: 'setlistJump', at: 1 })
  tick(4_000)
  assert.equal(r.state.minigame?.phase, 'ready')

  assert.equal(r.dispatch({ a: 'undo' }).status, 'applied')
  assert.equal(r.state.minigame, undefined, 'no match')
  const back = r.arrival()
  assert.ok(back?.kind === 'introduction' && back.blockAt === 1)
  tick(4_000)
  assert.equal((r.state.minigame as { phase?: string } | undefined)?.phase, 'ready', 'the restored introduction opens the match again')
})

test('a jump or a clear while an introduction is pending cancels its timer', () => {
  const r = room({ introSec: 4 })
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ, QUIZ] })
  tick(3_000)
  r.dispatch({ a: 'setlistJump', at: 2 })
  assert.equal(r.arrival(), undefined)
  assert.equal(r.timers(), 0)
  tick(10_000)
  assert.equal(r.reads.length, 0, 'nothing fires later')

  r.dispatch({ a: 'setlistJump', at: 1 })
  assert.equal(r.timers(), 1)
  r.dispatch({ a: 'clearSetlist' })
  assert.equal(r.timers(), 0)
  tick(10_000)
  assert.equal(r.reads.length, 0)
})

test('the board goes from the introduction straight to the opened match, with no frame of the block at rest between', () => {
  for (const by of ['host', 'timer'] as const) {
    const r = room({ introSec: 2 })
    const seen: { arrival: boolean; match: boolean; waits?: string }[] = []
    r.hub.add({ id: 'board', role: 'board', send(msg) { if (msg.t === 'state') seen.push({ arrival: !!msg.state.arrival, match: !!msg.state.minigame, waits: titleCardOf(msg.state)?.waits }) } })
    r.dispatch({ a: 'setSetlist', blocks: by === 'host' ? [BOW, QUIZ] : [QUIZ, BOW] })
    if (by === 'timer') r.dispatch({ a: 'setlistJump', at: 1 })
    seen.length = 0
    if (by === 'host') r.go()
    else tick(2_000)
    assert.equal(r.state.minigame?.phase, 'ready', by)
    assert.ok(seen.length > 0, by)
    assert.deepEqual(seen.filter((f) => !f.arrival && !f.match), [], `${by}: every frame has the introduction or the match`)
  }
  const r = room({ introSec: 2 })
  r.state.unplayable = { bow: 'ink-cards' }
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ, BOW] })
  r.dispatch({ a: 'setlistJump', at: 1 })
  tick(2_000)
  assert.equal(r.state.minigame, undefined, 'a match whose pack is unusable is not opened')
  assert.equal(titleCardOf(r.state)?.waits, 'Waiting for the host to open the match')
})

test('a minigame block opens itself, starts when everyone is ready, and closes after its results', () => {
  const r = room({ introSec: 2, nextSec: 3 })
  r.dispatch({ a: 'setSetlist', blocks: [BOW, QUIZ] })
  assert.match(r.said.at(-1)!, /Bow\. .*Tap Ready when the match opens\.$/)
  tick(120_000)
  assert.equal(r.arrival()?.kind, 'introduction', 'the first introduction holds for Continue')
  r.go()
  assert.equal(r.arrival(), undefined)
  assert.equal(r.state.minigame?.id, 'bow', 'prepared with the block as its only input')
  assert.equal(r.state.minigame?.options.durationSec, 5)
  assert.equal(r.state.minigame?.phase, 'ready')
  assert.equal(r.reads.length, 0, 'a minigame block does not start the reader')

  r.ready('ada')
  assert.equal(r.state.minigame?.phase, 'ready', 'one of two is not everyone')
  r.ready('bo')
  tick(699)
  assert.equal(r.state.minigame?.phase, 'ready', 'the last Ready is shown before the match starts')
  tick(1)
  assert.equal(r.state.minigame?.phase, 'countdown')

  r.finishMatch()
  assert.equal(r.state.minigame?.phase, 'results')
  tick(2_999)
  assert.equal(r.state.minigame?.phase, 'results')
  tick(1)
  assert.equal(r.state.minigame, undefined, 'closed after nextSec')
  assert.equal(r.state.setlist?.at, 1, 'and the setlist moved on')
  const second = r.arrival()
  assert.ok(second?.kind === 'introduction' && second.blockAt === 1)
  assert.match(r.said.at(-1)!, /^Next: Trivia\./)

  tick(2_000)
  assert.equal(r.reads.length, 1, 'the next block reads once its introduction is done')
  assert.equal(r.timers(), 0)
})

test('the title card says the box starts a match only while the match is the one the box opened', () => {
  const r = room({ introSec: 0 })
  r.dispatch({ a: 'setSetlist', blocks: [BOW, QUIZ] })
  const waits: (string | undefined)[] = []
  r.conns.ada!.send = (m) => { if (m.t === 'state' && m.state.minigame) waits.push(titleCardOf(m.state)?.waits) }
  r.go()
  assert.deepEqual([...new Set(waits)], ['Starts when everyone is ready'], 'no state sent calls the box\'s match the host\'s')
  assert.equal(titleCardOf(r.state)?.waits, 'Starts when everyone is ready')
  r.dispatch({ a: 'startMinigame' })
  r.dispatch({ a: 'cancelMinigame' })
  assert.equal(r.state.minigame?.phase, 'ready')
  assert.equal(titleCardOf(r.state)?.waits, 'Waiting for the host to start', 'the host took the match over')
  r.ready('ada')
  r.ready('bo')
  tick(120_000)
  assert.equal(r.state.minigame?.phase, 'ready', 'and the box leaves it to the host')
})

test('an undo of a step taken while the box\'s match waits leaves the match the box\'s, and the box still starts it', () => {
  const r = room({ introSec: 0 })
  r.dispatch({ a: 'setSetlist', blocks: [BOW] })
  r.go()
  r.dispatch({ a: 'rename', playerId: 'ada', name: 'Adah' })
  r.dispatch({ a: 'undo' })
  assert.deepEqual([r.state.players[0]!.name, r.state.minigame?.phase, titleCardOf(r.state)?.waits], ['Ada', 'ready', 'Starts when everyone is ready'])
  tick(60_000)
  assert.equal(r.state.minigame?.phase, 'countdown', 'the fallback is armed again')

  const taken = room({ introSec: 0 })
  taken.dispatch({ a: 'setSetlist', blocks: [BOW] })
  taken.go()
  taken.dispatch({ a: 'startMinigame' })
  taken.dispatch({ a: 'rename', playerId: 'ada', name: 'Adah' })
  taken.dispatch({ a: 'undo' })
  assert.deepEqual([taken.state.minigame?.phase, taken.state.autoMatch, titleCardOf(taken.state)?.waits], ['ready', undefined, 'Waiting for the host to start'], 'an undo that puts a running match back to its start hands it to the host')
})

test('Ready waits for a connected player to join or leave, and 60 s starts the match anyway', () => {
  const r = room({ introSec: 0 })
  r.dispatch({ a: 'setSetlist', blocks: [BOW] })
  r.go()
  assert.equal(r.state.minigame?.phase, 'ready')
  r.ready('ada')
  assert.equal(r.state.minigame?.phase, 'ready')
  r.hub.remove(r.conns.bo)
  tick(700)
  assert.equal(r.state.minigame?.phase, 'countdown', 'the only connected player is ready')

  const late = room({ introSec: 0 })
  late.dispatch({ a: 'setSetlist', blocks: [BOW] })
  late.go()
  tick(59_999)
  assert.equal(late.state.minigame?.phase, 'ready')
  tick(1)
  assert.equal(late.state.minigame?.phase, 'countdown')
  assert.equal(late.timers(), 0)
})

test('a start nobody can make yet is retried on the next change, not fought', () => {
  const r = room({ introSec: 0 })
  r.dispatch({ a: 'setSetlist', blocks: [BOW] })
  r.go()
  r.state.players.forEach((p) => { p.connected = false })
  tick(60_000)
  assert.equal(r.state.minigame?.phase, 'ready', 'refused: no players')
  r.state.players[0].connected = true
  r.hub.handle(r.conns.ada, { t: 'hello', role: 'player', playerId: 'ada' })
  assert.equal(r.state.minigame?.phase, 'countdown', 'the first change after the wait starts it')
})

test('a host cancel is not fought, and a refused jump leaves the pending timers alone', () => {
  const r = room({ introSec: 0 })
  r.dispatch({ a: 'setSetlist', blocks: [BOW, QUIZ] })
  r.go()
  assert.deepEqual(r.dispatch({ a: 'setlistJump', at: 1 }), { status: 'refused', reason: 'minigame-active' })
  assert.equal(r.timers(), 1, 'the fallback still waits')
  r.ready('ada')
  r.ready('bo')
  tick(700)
  r.dispatch({ a: 'cancelMinigame' })
  assert.equal(r.state.minigame?.phase, 'ready')
  r.ready('ada')
  r.ready('bo')
  tick(120_000)
  assert.equal(r.state.minigame?.phase, 'ready', 'a cancelled match is the host\'s again')
  assert.equal(r.timers(), 0)
})

test('closing a result by hand leaves no stale dwell to close the next block', () => {
  const r = room({ introSec: 30, nextSec: 2 })
  r.dispatch({ a: 'setSetlist', blocks: [BOW, QUIZ, QUIZ] })
  r.go()
  r.ready('ada')
  r.ready('bo')
  tick(700)
  r.finishMatch()
  assert.equal(r.state.minigame?.phase, 'results')
  r.dispatch({ a: 'closeMinigame' })
  const intro = r.arrival()
  assert.equal(r.state.setlist?.at, 1)
  tick(2_000)
  assert.equal(r.state.setlist?.at, 1)
  assert.equal(r.arrival()?.id, intro?.id, 'the new introduction runs its own clock')
})

test('turning autoplay off cancels everything pending', () => {
  const r = room({ introSec: 4 })
  r.dispatch({ a: 'setSetlist', blocks: [QUIZ, QUIZ] })
  r.dispatch({ a: 'setlistJump', at: 1 })
  assert.equal(r.timers(), 1)
  r.dispatch({ a: 'setAutoplay', on: false, nextSec: 3, buzzSec: 10, reboundSec: 4, introSec: 4 })
  assert.equal(r.timers(), 0)
  tick(10_000)
  assert.equal(r.arrival()?.kind, 'introduction')
})

test('no block begins beside a minigame that is still open, quiz blocks included', () => {
  const state = newState()
  state.autoplay.on = true
  state.setlist = { blocks: [QUIZ, BOW], at: 0, name: 'n' } as unknown as typeof state.setlist
  assert.deepEqual(beginFor(state), { do: 'read' })
  state.minigame = { id: 'bow', matchId: 'm', phase: 'ready', options: {} } as unknown as typeof state.minigame
  assert.equal(beginFor(state), null, 'a jump to a quiz block with a match open reads nothing')
  state.setlist!.at = 1
  assert.equal(beginFor(state), null)
})

test('a quiz block that paid points closes with a scores beat that undo, a jump and the next arm take back', () => {
  const r = room({ autoplay: false })
  r.dispatch({ a: 'setSetlist', blocks: [TRIVIA, TRIVIA, TRIVIA] })
  r.go()
  winQuestion(r, 'ada')
  r.dispatch({ a: 'next' })
  const beat = r.state.scoresBeat!
  assert.deepEqual([beat.game, beat.block, beat.gains, beat.winners, beat.at, beat.match], ['trivia', 0, { ada: 300 }, [], Date.now(), undefined])
  assert.deepEqual(r.hub.viewFor(r.conns.bo!).scoresBeat, beat, 'a phone carries the beat')
  r.dispatch({ a: 'undo' })
  assert.equal(r.state.scoresBeat, undefined, 'undo of the close removes the beat')
  r.dispatch({ a: 'next' })
  assert.ok(r.state.scoresBeat)
  r.dispatch({ a: 'arm' })
  assert.equal(r.state.scoresBeat, undefined, 'play takes the beat away')
  r.dispatch({ a: 'undo' })
  r.dispatch({ a: 'setlistJump', at: 0 })
  assert.equal(r.state.scoresBeat, undefined, 'a jump is not this close')
})

test('a block nobody scored in closes with no beat, and a close that spends the setlist leaves it to the finale', () => {
  const r = room({ autoplay: false })
  r.dispatch({ a: 'setSetlist', blocks: [TRIVIA, TRIVIA] })
  r.go()
  r.dispatch({ a: 'arm' })
  r.dispatch({ a: 'next' })
  assert.equal(r.state.scoresBeat, undefined)
  winQuestion(r, 'bo')
  r.dispatch({ a: 'next' })
  assert.equal(r.state.setlist?.at, 2)
  assert.equal(r.state.scoresBeat, undefined, 'the finale owns a spent setlist')
})

test('a match closes with its gains and winners, in a setlist or opened by hand, and a placed table pays a beat of winners only', () => {
  const r = room({ autoplay: false })
  r.dispatch({ a: 'setSetlist', blocks: [TUG, TRIVIA] })
  r.go()
  r.dispatch({ a: 'prepareMinigame', id: 'tug', options: {} })
  playMatch(r, [{ playerId: 'bo', points: 100 }, { playerId: 'ada', points: 0 }])
  assert.equal(r.state.setlist?.at, 1)
  assert.deepEqual([r.state.scoresBeat?.game, r.state.scoresBeat?.block, r.state.scoresBeat?.gains, r.state.scoresBeat?.winners, r.state.scoresBeat?.match], ['tug', 0, { bo: 100 }, [{ key: 'bo', name: 'Bo' }], true])
  r.dispatch({ a: 'undo' })
  assert.equal(r.state.scoresBeat, undefined)

  const hand = room({ autoplay: false })
  hand.dispatch({ a: 'prepareMinigame', id: 'poker', options: {} })
  playMatch(hand, [{ playerId: 'ada', points: 0, place: 1 }, { playerId: 'bo', points: 0, place: 2 }])
  assert.deepEqual([hand.state.scoresBeat?.game, hand.state.scoresBeat?.block, hand.state.scoresBeat?.gains, hand.state.scoresBeat?.winners], ['poker', undefined, {}, [{ key: 'ada', name: 'Ada' }]])

  hand.dispatch({ a: 'prepareMinigame', id: 'tug', options: {} })
  playMatch(hand, [{ playerId: 'ada', points: 0 }, { playerId: 'bo', points: 0 }])
  assert.equal(hand.state.scoresBeat, undefined, 'a tied tug paid nobody and named nobody')
})

test('a player removed before the block closes leaves no gain in its beat', () => {
  const r = room({ autoplay: false })
  r.dispatch({ a: 'setSetlist', blocks: [TRIVIA, TRIVIA, TRIVIA] })
  r.go()
  winQuestion(r, 'ada')
  r.dispatch({ a: 'kick', playerId: 'ada' })
  r.dispatch({ a: 'next' })
  assert.equal(r.state.scoresBeat, undefined)
})

test('the announcement held for a scores beat is dropped when the beat is undone or cut short', () => {
  const pending = (r: ReturnType<typeof room>) => (r.hub as unknown as { announceTimer?: unknown }).announceTimer !== undefined
  const raised = () => {
    const r = room({ introSec: 5 })
    r.dispatch({ a: 'setSetlist', blocks: [TRIVIA, TRIVIA, TRIVIA] })
    r.go()
    winQuestion(r, 'ada')
    r.dispatch({ a: 'next' })
    assert.ok(r.state.scoresBeat && pending(r), 'the line waits behind the beat')
    return r
  }
  const undone = raised()
  undone.dispatch({ a: 'undo' })
  assert.equal(pending(undone), false, 'undo drops it')
  const cut = raised()
  cut.dispatch({ a: 'clearNight' })
  assert.equal(cut.state.scoresBeat, undefined)
  assert.equal(pending(cut), false, 'an action that removes the beat drops it')
})

test('under autoplay the next introduction waits out the scores beat before its own introSec', () => {
  const r = room({ introSec: 5 })
  r.dispatch({ a: 'setSetlist', blocks: [TRIVIA, TRIVIA, TRIVIA] })
  r.go()
  winQuestion(r, 'ada')
  const said = r.said.length
  r.dispatch({ a: 'next' })
  assert.equal(r.arrival()?.kind, 'introduction')
  const beat = scoresLeft(r.state.scoresBeat, Date.now())
  assert.ok(beat > 0)
  tick(beat - 1)
  assert.equal(r.said.length, said, 'the voice does not name the next block while the scores beat is up')
  tick(1)
  assert.match(r.said[said]!, /^Next: Trivia\./, 'it names it as the title card takes the wall')
  tick(4_900)
  assert.equal(r.arrival()?.kind, 'introduction', 'the card holds its own introSec after the beat')
  tick(200)
  assert.equal(r.arrival(), undefined)
})
