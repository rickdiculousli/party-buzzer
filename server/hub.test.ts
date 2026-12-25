import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { buzz } from './e2e.ts'
import { MinigameRuntime } from './minigames/runtime.ts'
import { ARM_DELAY_MS, COLLECT_MS, type Role, type ServerMsg, type State } from '../shared/protocol.ts'
import { momentOf, wallOf, type Local } from '../shared/wall.ts'
import { arrivalPresentation, introductionFor } from '../shared/arrival.ts'
import { answerAct } from '../shared/answers.ts'

function rig() {
  const state = newState()
  const hub = new Hub(state)
  const sent: ServerMsg[][] = []
  const conn = (role: Role, playerId?: string): Conn => {
    const box: ServerMsg[] = []
    sent.push(box)
    const c: Conn = {
      id: Math.random().toString(36).slice(2),
      role,
      playerId,
      send: (m) => box.push(m),
    }
    hub.add(c)
    return c
  }
  const lastState = (c: number): State => sent[c].findLast((m) => m.t === 'state')!.state
  return { state, hub, conn, lastState }
}

function joinAs(hub: Hub, conn: Conn, name: string): void {
  hub.handle(conn, { t: 'hello', role: 'player', name })
}

test('connected reaches phones and the board: a dropped phone is away for everyone', () => {
  const { hub, conn } = rig()
  const ada = conn('player')
  const bo = conn('player')
  joinAs(hub, ada, 'Ada')
  joinAs(hub, bo, 'Bo')
  hub.remove(bo)
  for (const role of ['player', 'board', 'host'] as const) {
    const players = hub.viewFor(role === 'player' ? ada : conn(role)).players
    assert.deepEqual(players.map((p) => [p.name, p.connected]), [['Ada', true], ['Bo', false]], role)
  }
})

test('host acts append fragments and reveal the answer; player acts of that kind are dropped', () => {
  const { hub, conn, lastState } = rig()
  const host = conn('host')
  const phone = conn('player')
  hub.handle(host, { t: 'act', act: 'fragment', data: 'First fragment.' })
  hub.handle(phone, { t: 'act', act: 'fragment', data: 'forged' })
  hub.handle(host, { t: 'act', act: 'revealAnswer', data: 'The answer' })
  const s = lastState(0)
  assert.deepEqual(s.round.fragments, ['First fragment.'])
  assert.equal(s.round.answer, 'The answer')
})

test('player views strip fragments, answer, and module state', () => {
  const { state, hub, conn } = rig()
  state.game.moduleState = { powerEndsAt: 123 }
  state.round.fragments = ['Secret text']
  state.round.answer = 'Secret answer'
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  const view = hub.viewFor(phone)
  assert.equal(view.round.fragments, undefined)
  assert.equal(view.round.answer, undefined)
  assert.equal(view.game.moduleState, undefined)
  const hostView = hub.viewFor(conn('host'))
  assert.deepEqual(hostView.round.fragments, ['Secret text'])
  assert.deepEqual(hostView.game.moduleState, { powerEndsAt: 123 })
})

test('a frozen player\'s buzz never enters the window', () => {
  const { state, hub, conn } = rig()
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  const playerId = phone.playerId!
  state.round.phase = 'ARMED'
  state.round.armedAt = Date.now() - 10
  state.effects = [{ kind: 'frozen', playerId, attemptId: state.round.attemptId }]
  buzz(hub, phone)
  assert.equal(state.round.phase, 'ARMED', 'the window never opened')
  assert.equal(state.round.total, 0)
})

test('a locked-out buzz never opens the window', () => {
  const { state, hub, conn } = rig()
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  state.round.phase = 'ARMED'
  state.round.armedAt = Date.now() - 10
  state.round.lockedOut = [phone.playerId!]
  buzz(hub, phone)
  assert.equal(state.round.phase, 'ARMED')
})

test('a stale socket closing leaves a reconnected player connected; the last one closing does not', () => {
  const { state, hub, conn } = rig()
  const stale = conn('player')
  joinAs(hub, stale, 'Ada')
  const fresh = conn('player')
  hub.handle(fresh, { t: 'hello', role: 'player', playerId: stale.playerId, name: 'Ada' })
  hub.remove(stale)
  assert.equal(state.players[0].connected, true)
  hub.remove(fresh)
  assert.equal(state.players[0].connected, false)
})

test('useItem rides the act channel and broadcast follows', () => {
  const { state, hub, conn } = rig()
  const ada = conn('player')
  const bo = conn('player')
  joinAs(hub, ada, 'Ada')
  joinAs(hub, bo, 'Bo')
  state.items[ada.playerId!] = ['freeze']
  hub.handle(ada, { t: 'act', act: 'useItem', data: { itemId: 'freeze', targetId: bo.playerId } })
  assert.deepEqual(state.effects, [{ kind: 'frozen', playerId: bo.playerId }])
})

test('players see mirrored fragments only when the mirror is on', () => {
  const { state, hub, conn } = rig()
  const phone = conn('player')
  hub.handle(phone, { t: 'hello', role: 'player', name: 'Ada' })
  state.round.fragments = ['First fragment.']
  state.round.answer = 'gold'

  const off = hub.viewFor(phone)
  assert.equal(off.round.fragments, undefined, 'off: the phone sees nothing')
  assert.equal(off.round.answer, undefined)

  state.mirrorFragments = true
  const on = hub.viewFor(phone)
  assert.deepEqual(on.round.fragments, ['First fragment.'], 'on: the phone mirrors the board')
  assert.equal(on.round.answer, 'gold')
})

test('a phone learns the answer is on the board without learning the answer', () => {
  const { state, hub, conn } = rig()
  const phone = conn('player')
  hub.handle(phone, { t: 'hello', role: 'player', name: 'Ada' })
  assert.equal(hub.viewFor(phone).round.answerShown, false)

  state.round.answer = 'The Treaty of Westphalia'
  const view = hub.viewFor(phone)
  assert.equal(view.round.answerShown, true)
  assert.equal(view.round.answer, undefined)
  assert.equal(JSON.stringify(view).includes('Westphalia'), false)
})

test('the unspoken remainder never reaches a phone, mirror or no mirror', () => {
  const { state, hub, conn } = rig()
  const phone = conn('player')
  hub.handle(phone, { t: 'hello', role: 'player', name: 'Ada' })
  state.round.fragments = ['First fragment.']
  state.round.whole = 'First fragment. And the half nobody has heard yet.'

  assert.equal(hub.viewFor(phone).round.whole, undefined, 'off')
  state.mirrorFragments = true
  assert.equal(hub.viewFor(phone).round.whole, undefined, 'on — the mirror is only what was said')
  assert.equal(
    hub.viewFor(conn('board')).round.whole,
    state.round.whole,
    'the board gets all of it, to lay out',
  )
})

test('a question image reaches a phone only with the mirror on', () => {
  const { state, hub, conn } = rig()
  const phone = conn('player')
  hub.handle(phone, { t: 'hello', role: 'player', name: 'Ada' })
  state.round.image = '/pack-media/tower.jpg'

  assert.equal(hub.viewFor(phone).round.image, undefined, 'off')
  assert.equal(hub.viewFor(conn('board')).round.image, state.round.image, 'the board always')
  state.mirrorFragments = true
  assert.equal(hub.viewFor(phone).round.image, state.round.image, 'on')
})

test('a reveal picture reaches a phone only once the question is over, and only with the mirror on', () => {
  const { state, hub, conn } = rig()
  const phone = conn('player')
  hub.handle(phone, { t: 'hello', role: 'player', name: 'Ada' })
  state.mirrorFragments = true
  state.round.kind = 'reveal'
  state.round.phase = 'ARMED'
  state.round.image = '/pack-media/camel.svg'
  assert.equal(hub.viewFor(phone).round.image, undefined, 'sharp on a phone would read ahead of the mosaic')
  assert.equal(hub.viewFor(conn('board')).round.image, state.round.image)
  state.round.phase = 'IDLE'
  assert.equal(hub.viewFor(phone).round.image, state.round.image, 'over: the mirror shows it')
  state.mirrorFragments = false
  assert.equal(hub.viewFor(phone).round.image, undefined, 'a reveal question does not turn the mirror on')
})

test('the mirror never widens the buzz-order redaction', () => {
  const { state, hub, conn } = rig()
  const a = conn('player')
  const b = conn('player')
  hub.handle(a, { t: 'hello', role: 'player', name: 'Ada' })
  hub.handle(b, { t: 'hello', role: 'player', name: 'Bo' })
  state.mirrorFragments = true
  state.round.order = [
    { playerId: a.playerId!, name: 'Ada', at: 1, deltaMs: 0 },
    { playerId: b.playerId!, name: 'Bo', at: 2, deltaMs: 1 },
  ]
  assert.equal(hub.viewFor(a).round.order.length, 1, 'still only your own buzz')
})

test('a phone knows whether its buzz leads even when displayed margins tie', () => {
  const { state, hub, conn } = rig()
  const a = conn('player')
  const b = conn('player')
  joinAs(hub, a, 'Ada')
  joinAs(hub, b, 'Bo')
  state.round.order = [
    { playerId: a.playerId!, name: 'Ada', at: 1, deltaMs: 0 },
    { playerId: b.playerId!, name: 'Bo', at: 1.4, deltaMs: 0 },
  ]
  const first = hub.viewFor(a).round.order
  const second = hub.viewFor(b).round.order
  assert.equal(first.length, 1)
  assert.equal(second.length, 1)
  assert.equal(first[0].leader, true)
  assert.equal(second[0].leader, false)
  assert.equal(state.round.order[0].leader, undefined, 'projection does not change live order')
})

test('reading progress is host/board only, never sent to a player view', () => {
  const { state, hub, conn } = rig()
  state.readingActive = true
  state.reading = {
    pack: 'science.txt',
    qIndex: 1,
    qTotal: 5,
    fragIndex: 2,
    fragTotal: 3,
    paused: false,
  }
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  assert.equal(hub.viewFor(phone).reading, undefined)
  assert.equal(hub.viewFor(phone).readingActive, true)
  assert.deepEqual(hub.viewFor(conn('host')).reading, state.reading)
})

test('board and phones agree throughout an automated rebound without exposing pack progress', () => {
  const { hub, state, conn } = rig()
  const host = conn('host')
  const board = conn('board')
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  hub.handle(host, { t: 'act', act: 'reading', data: {
    active: true,
    progress: { pack: 'private.txt', qIndex: 0, qTotal: 1, fragIndex: 0, fragTotal: 1, paused: false },
  } })
  state.autoplay.on = true
  hub.handle(host, { t: 'host', action: { a: 'arm' } })
  state.round.phase = 'LOCKED'
  state.round.order = [{ playerId: phone.playerId!, name: 'Ada', at: state.round.armedAt, deltaMs: 0 }]
  const same = () => {
    for (const open of [false, true]) for (const settled of [false, true]) for (const retired of [false, true]) {
      const local = { open, settled, retired }
      assert.equal(momentOf(hub.viewFor(phone), local), momentOf(hub.viewFor(board), local))
    }
    assert.equal(hub.viewFor(phone).reading, undefined)
  }
  hub.handle(host, { t: 'host', action: { a: 'wrong', neg: 0 } })
  assert.equal(state.round.held, true)
  same()
  hub.handle(host, { t: 'host', action: { a: 'rebound' } })
  same()
  assert.equal(momentOf(hub.viewFor(phone), { open: true, settled: true, retired: false }), 'buzz:open')
  hub.handle(host, { t: 'act', act: 'reading', data: undefined })
  same()
  assert.equal(hub.viewFor(phone).readingActive, false)
})

test('the reading act is host-scoped and lands in state', () => {
  const { hub, conn, lastState } = rig()
  const host = conn('host')
  const phone = conn('player')
  const reading = {
    pack: 'one.txt', qIndex: 0, qTotal: 3, fragIndex: 1, fragTotal: 2, paused: false,
  }
  hub.handle(phone, { t: 'act', act: 'reading', data: { ...reading, pack: 'forged.txt' } })
  assert.equal(hub.state.reading, undefined, 'a phone cannot fake reading progress')
  hub.handle(host, { t: 'act', act: 'reading', data: { progress: reading, active: true } })
  assert.equal(lastState(0).reading?.pack, 'one.txt')
})

test('unknown acts are dropped and logged once', () => {
  const { hub, conn } = rig()
  const host = conn('host')
  const warnings: string[] = []
  const orig = console.warn
  console.warn = (s: string) => warnings.push(s)
  try {
    hub.handle(host, { t: 'act', act: 'bogus' })
    hub.handle(host, { t: 'act', act: 'bogus' })
  } finally {
    console.warn = orig
  }
  assert.equal(warnings.length, 1)
})

test('a selectPack that fails is logged, not thrown — the process must survive it', async () => {
  const state = newState()
  const hub = new Hub(state, {
    reader: {
      select: () => Promise.reject(new Error('no such pack')),
      start: () => {},
      carryOn: () => {},
      announce: () => {},
      pause: () => {},
      resume: () => {},
      stop: () => {},
      rewind: () => {},
      closeChoice: () => {},
    },
  })
  const host: Conn = { id: 'h', role: 'host', send: () => {} }
  hub.add(host)
  const warnings: string[] = []
  const orig = console.warn
  console.warn = (s: string) => warnings.push(s)
  try {
    hub.handle(host, { t: 'act', act: 'selectPack', data: 'nope.txt' })
    await new Promise((r) => setTimeout(r, 0))
  } finally {
    console.warn = orig
  }
  assert.ok(warnings.some((w) => w.includes('selectPack failed')))
  hub.handle(host, { t: 'act', act: 'fragment', data: 'still alive' })
  assert.deepEqual(hub.state.round.fragments, ['still alive'])
})

test('a duel narrows the window to the seated pair', () => {
  const { state, hub, conn } = rig()
  const a = conn('player')
  const b = conn('player')
  const c = conn('player')
  joinAs(hub, a, 'A')
  joinAs(hub, b, 'B')
  joinAs(hub, c, 'C')
  state.round.buzzable = [a.playerId!, b.playerId!]
  state.round.phase = 'ARMED'
  state.round.armedAt = Date.now() - 10
  buzz(hub, c)
  assert.equal(state.round.phase, 'ARMED', 'a spectator never opens the window')
  buzz(hub, a)
  assert.equal(state.round.phase, 'COLLECTING', 'a seated player buzzes through')
})

test('duel acts ride the act channel from players only', () => {
  const { state, hub, conn } = rig()
  const host = conn('host')
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  state.duel = { rule: 'volunteer-random', pool: [], missed: [] }
  hub.handle(host, { t: 'act', act: 'duelVolunteer' })
  assert.equal(state.duel.pool.length, 0, 'no playerId, no entry')
  hub.handle(phone, { t: 'act', act: 'duelVolunteer' })
  assert.equal(state.duel.pool.length, 1)
  assert.equal(state.duel.pool[0].playerId, phone.playerId)
})

test('the duel pool is visible in player views', () => {
  const { state, hub, conn } = rig()
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  state.duel = {
    rule: 'vote',
    pool: [{ playerId: 'b', votes: ['a'], in: false }],
    missed: [],
  }
  assert.equal(hub.viewFor(phone).duel?.pool.length, 1, 'the room sees the pool')
  assert.equal(hub.viewFor(conn('host')).duel?.pool.length, 1)
})

test('the wall and the phones never disagree about the moment', async () => {
  const { state, hub, conn, lastState } = rig()
  const host = conn('host')
  const ada = conn('player')
  const watcher = conn('player')
  joinAs(hub, ada, 'Ada')
  joinAs(hub, watcher, 'Cy')

  const l: Local = { open: false, settled: true, retired: false }
  const agree = (why: string) => {
    assert.equal(momentOf(hub.state, l), momentOf(lastState(1), l), `${why}: Ada`)
    assert.equal(momentOf(hub.state, l), momentOf(lastState(2), l), `${why}: Cy`)
  }

  agree('idle')
  hub.handle(host, { t: 'act', act: 'fragment', data: 'A clue.' })
  agree('a fragment only the wall can read')

  hub.handle(host, { t: 'host', action: { a: 'arm' } })
  agree('armed')
  await new Promise((r) => setTimeout(r, ARM_DELAY_MS + 5))
  buzz(hub, ada)
  agree('collecting, before the reveal')
  await new Promise((r) => setTimeout(r, COLLECT_MS + 60))
  agree('locked, with an order only the wall sees whole')

  hub.handle(host, { t: 'host', action: { a: 'wrong', neg: 100 } })
  agree('the penalty and its rebound')
  hub.handle(host, { t: 'host', action: { a: 'correct' } })
  agree('a verdict refused for want of a leader')
  assert.equal(state.round.phase, 'ARMED', 'the rebound is still open')
})

test('lobby picks broadcast state and touches reach only the named audience', () => {
  const { state, hub, conn, lastState } = rig()
  const runtime = new MinigameRuntime(state, {
    onState: (cause) => hub.minigameChanged(cause), onFrame: () => {}, onAck: () => {}, onComplete: () => {},
  })
  hub.setMinigameRuntime(runtime)
  const board = conn('board')
  const ada = conn('player')
  const bo = conn('player')
  joinAs(hub, ada, 'Ada')
  joinAs(hub, bo, 'Bo')
  state.minigame = { id: 'bow', matchId: 'm', phase: 'ready', options: { durationSec: 40, seed: 1 }, participants: [], lobby: { teams: {}, volunteers: [], ready: [] } }
  hub.handle(ada, { t: 'minigameLobby', change: { do: 'join', team: 'sun' } })
  assert.equal(lastState(1).minigame?.lobby?.teams[ada.playerId!], 'sun')

  const sentTo = (c: typeof ada) => {
    const msgs: unknown[] = []
    c.send = (m) => { msgs.push(m) }
    return msgs
  }
  const boardMsgs = sentTo(board)
  const adaMsgs = sentTo(ada)
  const boMsgs = sentTo(bo)
  runtime.touch = () => ({ players: [ada.playerId!], board: true })
  hub.handle(ada, { t: 'minigameTouch', matchId: 'm', target: 'row:sun:0', x: 0.1, y: 0.2 })
  const expected = { t: 'minigameTouch', touch: { playerId: ada.playerId, name: 'Ada', target: 'row:sun:0', x: 0.1, y: 0.2 } }
  assert.deepEqual(boardMsgs, [expected])
  assert.deepEqual(adaMsgs, [expected])
  assert.deepEqual(boMsgs, [])
})

function pickRig() {
  const state = newState()
  const hub = new Hub(state, { collectMs: 30, revealMs: 10 })
  const host: Conn = { id: 'h', role: 'host', send() {} }
  const phone = (id: string): Conn => {
    const conn: Conn = { id, playerId: id, role: 'player', send() {} }
    hub.handle(conn, { t: 'hello', role: 'player', name: id, playerId: id })
    return conn
  }
  const ada = phone('ada')
  const bo = phone('bo')
  hub.dispatch({ a: 'arm', kind: 'choice' })
  state.round.armedAt = Date.now() - 10
  return { state, hub, host, ada, bo }
}

test('a pick is taken once, only while picking is open, and a buzz is refused', () => {
  const { state, hub, host, ada, bo } = pickRig()
  hub.handle(ada, answerAct(state.round, 0))
  assert.equal(state.round.answers, undefined, 'no pick before the choices are up')
  hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, choices: ['Mars', 'Saturn'] } })
  hub.handle(ada, answerAct(state.round, 1))
  hub.handle(ada, answerAct(state.round, 0))
  hub.handle(bo, answerAct(state.round, 7))
  assert.deepEqual(state.round.answers, { ada: 1 }, 'locked in; out of range ignored')
  buzz(hub, bo)
  assert.equal(state.round.phase, 'ARMED', 'nobody buzzes a choice question')
  hub.handle(host, { t: 'act', act: 'closesAt', data: Date.now() - 1 })
  hub.handle(bo, answerAct(state.round, 0))
  assert.deepEqual(state.round.answers, { ada: 1 }, 'late pick ignored')
})

test('a phone sees only its own pick, and the text of a choice question without the mirror', () => {
  const { state, hub, host, ada, bo } = pickRig()
  hub.handle(host, { t: 'act', act: 'fragment', data: 'Which planet?' })
  hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, choices: ['Mars', 'Saturn'] } })
  hub.handle(ada, answerAct(state.round, 1))
  hub.handle(bo, answerAct(state.round, 0))
  assert.equal(state.mirrorFragments, false)
  const view = hub.viewFor(ada)
  assert.deepEqual(view.round.answers, { ada: 1 })
  assert.deepEqual(view.round.fragments, ['Which planet?'])
  assert.deepEqual(view.round.choices, ['Mars', 'Saturn'])
  assert.deepEqual(hub.viewFor(host).round.answers, { ada: 1, bo: 0 })
})

test('a phone may not publish choices', () => {
  const { state, hub, ada } = pickRig()
  hub.handle(ada, { t: 'act', act: 'openAnswers', data: { window: 0, choices: ['x', 'y'] } })
  assert.equal(state.round.choices, undefined)
})

test('a draft holds a highlighted option without locking it, updates on change, and auto-commits on close', () => {
  const { state, hub, host, ada, bo } = pickRig()
  hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, choices: ['Mars', 'Saturn', 'Venus'] } })
  hub.handle(ada, answerAct(state.round, 0, true))
  hub.handle(ada, answerAct(state.round, 1, true))
  hub.handle(bo, answerAct(state.round, 2, true))
  assert.equal(state.round.answers, undefined, 'drafts do not publish or lock early')
  hub.handle(bo, answerAct(state.round, 0))
  assert.deepEqual(state.round.answers, { bo: 0 }, 'explicit lock overrides draft')
  hub.handle(host, { t: 'act', act: 'closesAt', data: Date.now() - 1 })
  hub.handle(ada, answerAct(state.round, 2, true))
  assert.equal(hub.dispatch({ a: 'settleAnswers', truth: 99 }).status, 'refused')
  assert.deepEqual(state.round.answers, { bo: 0 }, 'refused settleAnswers leaves drafts untouched')
  hub.commitDrafts()
  assert.deepEqual(state.round.answers, { bo: 0, ada: 1 }, 'pre-close draft commits; post-close draft is ignored')
  hub.dispatch({ a: 'arm', kind: 'choice', choiceCount: 2 })
  hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, choices: ['A', 'B'] } })
  hub.handle(ada, answerAct(state.round, 1, true))
  hub.dispatch({ a: 'arm', kind: 'choice', choiceCount: 2 })
  hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, choices: ['A', 'B'] } })
  hub.commitDrafts()
  assert.equal(state.round.answers, undefined, 'drafts never leak to a new question')
})

test('an answer meant for an earlier question or window is refused', () => {
  const { state, hub, host, ada } = pickRig()
  const open = (window: number) => hub.handle(host, { t: 'act', act: 'openAnswers', data: { window, choices: ['Mars', 'Saturn'] } })
  open(0)
  const first = { ...state.round }
  open(1)
  hub.handle(ada, answerAct(first, 1))
  assert.equal(state.round.answers, undefined, 'earlier window')
  hub.dispatch({ a: 'arm', kind: 'choice', choiceCount: 2 })
  open(1)
  hub.handle(ada, answerAct({ ...first, window: 1 }, 1))
  assert.equal(state.round.answers, undefined, 'earlier question')
  hub.handle(ada, answerAct(state.round, 1))
  assert.deepEqual(state.round.answers, { ada: 1 })
})

test('viewFor exposes nextKind on idle rounds from the reader’s upcoming question', () => {
  const { state, hub, host, ada } = pickRig()
  hub.dispatch({ a: 'next' })
  const board: Conn = { id: 'b', role: 'board', send() {} }
  hub.setReader({
    select: async () => {}, start() {}, carryOn() {}, pause() {}, resume() {}, stop() {}, rewind() {}, closeChoice() {}, announce() {},
    deskQuestion: () => ({ pack: 'p.txt', index: 0, total: 1, fragments: ['Q?'], read: 0, now: false, answer: 'Mars', kind: 'choice', choices: ['Mars', 'Venus'], correct: 0 }),
  })
  assert.equal(hub.viewFor(board).round.nextKind, 'choice')
  assert.equal(hub.viewFor(host).round.nextKind, 'choice')
  assert.equal(hub.viewFor(ada).round.nextKind, 'choice')
  assert.equal(state.round.nextKind, undefined, 'derived in viewFor, not mutated onto live state')
})

test('viewFor peeks upcoming question value while reading is active so NextBill never flashes stale stakes', () => {
  const { state, hub, ada } = pickRig()
  hub.dispatch({ a: 'next' })
  state.readingActive = true
  const board: Conn = { id: 'b', role: 'board', send() {} }
  hub.setReader({
    select: async () => {}, start() {}, carryOn() {}, pause() {}, resume() {}, stop() {}, rewind() {}, closeChoice() {}, announce() {},
    deskQuestion: () => ({ pack: 'p.txt', index: 1, total: 2, fragments: ['Q2?'], read: 0, now: false, answer: 'Canada', value: 500, kind: 'choice' }),
  })
  assert.equal(hub.viewFor(board).round.value, 500)
  assert.equal(hub.viewFor(ada).round.value, 500)
  assert.equal(state.round.value, 100, 'derived in viewFor without mutating live state')
  state.readingActive = false
  assert.equal(hub.viewFor(board).round.value, 100, 'manual direct play keeps host-chosen value')
})

function guessRig() {
  const { state, hub, host, ada, bo } = pickRig()
  hub.dispatch({ a: 'arm', kind: 'closest' })
  state.round.armedAt = Date.now() - 10
  return { state, hub, host, ada, bo }
}

test('a guess is a number, taken once, only while guessing is open, and a buzz is refused', () => {
  const { state, hub, host, ada, bo } = guessRig()
  hub.handle(ada, answerAct(state.round, 1700))
  assert.equal(state.round.answers, undefined, 'no guess before guessing opens')
  hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, unit: 'steps', closesAt: Date.now() + 60_000 } })
  for (const junk of ['1700', null, Number.NaN, Infinity, { n: 1 }]) hub.handle(bo, answerAct(state.round, junk as number))
  assert.equal(state.round.answers, undefined, 'a guess that is not a number is refused')
  hub.handle(ada, answerAct(state.round, 1700))
  hub.handle(ada, answerAct(state.round, 1665))
  assert.deepEqual(state.round.answers, { ada: 1700 }, 'locked in')
  buzz(hub, bo)
  assert.equal(state.round.phase, 'ARMED', 'nobody buzzes a closest question')
  hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, closesAt: Date.now() - 1 } })
  hub.handle(bo, answerAct(state.round, 1200))
  assert.deepEqual(state.round.answers, { ada: 1700 }, 'late guess ignored')
})

test('a phone sees only its own guess, and the result once it is up', () => {
  const { state, hub, host, ada, bo } = guessRig()
  hub.handle(host, { t: 'act', act: 'openAnswers', data: { window: 0, closesAt: Date.now() + 60_000 } })
  hub.handle(ada, answerAct(state.round, 1700))
  hub.handle(bo, answerAct(state.round, 1200))
  assert.deepEqual(hub.viewFor(ada).round.answers, { ada: 1700 })
  assert.deepEqual(hub.viewFor(host).round.answers, { ada: 1700, bo: 1200 })
  state.round.value = 200
  hub.dispatch({ a: 'settleAnswers', truth: 1665 })
  assert.deepEqual(hub.viewFor(bo).round.paid, { ada: 200 }, 'the result is on the wall for everyone')
  assert.deepEqual(hub.viewFor(bo).round.answers, { bo: 1200 })
  assert.equal(hub.viewFor(bo).round.truth, 1665, 'the answer is public once it is up')
  assert.equal(state.scores.ada, 200)
})

test('a phone may not open guessing', () => {
  const { state, hub, ada } = guessRig()
  hub.handle(ada, { t: 'act', act: 'openAnswers', data: { window: 0, closesAt: Date.now() + 60_000 } })
  assert.equal(state.round.window, undefined)
})

test('closing the minigame a setlist block names moves to the next block in one undo step', () => {
  const { state, hub, conn } = rig()
  hub.setMinigameRuntime(new MinigameRuntime(state, {
    onState: () => {}, onFrame: () => {}, onAck: () => {}, onComplete: () => {},
  }))
  const host = conn('host')
  const act = (action: import('../shared/protocol.ts').HostAction) => hub.handle(host, { t: 'host', action })
  act({ a: 'setSetlist', blocks: [{ game: 'bow', options: {}, count: 1 }, { game: 'trivia', options: {}, count: 3 }] })
  act({ a: 'closeArrival', arrivalId: state.arrival!.id })
  act({ a: 'prepareMinigame', id: 'bow', options: {} })
  act({ a: 'closeMinigame' })
  assert.equal(state.minigame?.id, undefined)
  assert.equal(state.setlist!.at, 1)
  act({ a: 'undo' })
  assert.equal(state.minigame?.id, 'bow')
  assert.equal(state.setlist!.at, 0)
})

test('no view carries a minigame checkpoint beyond its label', () => {
  const { state, hub, conn } = rig()
  state.minigame = {
    id: 'poker', matchId: 'm', phase: 'ready', options: { durationSec: 40, seed: 1 }, participants: [],
    checkpoint: { version: 3, label: 'hand 3', data: { deckSeed: 99 } },
  }
  for (const role of ['player', 'board', 'host'] as const) {
    assert.deepEqual(hub.viewFor(conn(role, role === 'player' ? 'a' : undefined)).minigame?.checkpoint, { version: 3, label: 'hand 3' })
  }
  assert.deepEqual(state.minigame.checkpoint?.data, { deckSeed: 99 })
})


test('hello sends a current private or board frame even when poker is quiet', () => {
  const state = newState()
  state.players = [{ id: 'ada', name: 'Ada', hue: 1, connected: true }, { id: 'bo', name: 'Bo', hue: 1, connected: true }]
  const hub = new Hub(state)
  const runtime = new MinigameRuntime(state, { onState() {}, onFrame() {}, onAck() {}, onComplete() {} })
  hub.setMinigameRuntime(runtime)
  runtime.host({ a: 'prepareMinigame', id: 'poker', options: {} })
  runtime.host({ a: 'startMinigame' })
  const messages: ServerMsg[] = []
  const conn: Conn = { id: 'late', role: 'board', send: (msg) => messages.push(msg) }
  hub.add(conn)
  hub.handle(conn, { t: 'hello', role: 'board' })
  const board = messages.findLast((msg) => msg.t === 'minigameFrame')
  assert.ok(board?.t === 'minigameFrame' && board.frame.role === 'board')
  assert.equal('hole' in board.frame, false)
  hub.handle(conn, { t: 'hello', role: 'player', playerId: 'ada' })
  const phone = messages.findLast((msg) => msg.t === 'minigameFrame')
  assert.ok(phone?.t === 'minigameFrame' && phone.frame.id === 'poker' && phone.frame.role === 'player' && phone.frame.hole?.length === 2)
})

function lobbyRig() {
  const state = newState()
  let changes = 0
  const hub = new Hub(state, { onChange: () => changes++ })
  const boxes: ServerMsg[][] = []
  const conn = (role: Role): Conn => {
    const box: ServerMsg[] = []
    boxes.push(box)
    const c: Conn = { id: Math.random().toString(36).slice(2), role, send: (m) => box.push(m) }
    hub.add(c)
    return c
  }
  const ada = conn('player')
  const bo = conn('player')
  joinAs(hub, ada, 'Ada')
  joinAs(hub, bo, 'Bo')
  const host = conn('host')
  const before = changes
  assert.equal(hub.dispatch({ a: 'openLobby' }).status, 'applied')
  const lobby = state.arrival!
  assert.equal(lobby.kind, 'lobby')
  const receipts = (i: number) => boxes[i].flatMap((m) => (m.t === 'practiceBuzz' ? [m.receipt] : []))
  return { state, hub, ada, bo, host, lobbyId: lobby.id, receipts, changes: () => changes - before, boxes }
}

test('practice marks tested once, relays every press, and never touches gameplay or history', () => {
  const { state, hub, ada, lobbyId, receipts, changes } = lobbyRig()
  state.scores[ada.playerId!] = 300
  const round = structuredClone(state.round)
  const scores = structuredClone(state.scores)

  hub.handle(ada, { t: 'practiceBuzz', lobbyId })
  hub.handle(ada, { t: 'practiceBuzz', lobbyId })
  hub.handle(ada, { t: 'practiceBuzz', lobbyId })

  assert.deepEqual(state.arrival, { kind: 'lobby', id: lobbyId, testedPlayerIds: [ada.playerId] })
  assert.deepEqual(receipts(1).map((r) => r.seq), [1, 2, 3], 'every connection sees each press')
  assert.ok(receipts(0).every((r) => r.playerId === ada.playerId && r.lobbyId === lobbyId))
  assert.deepEqual(state.round, round)
  assert.deepEqual(state.scores, scores)
  assert.equal(changes(), 0, 'opening and practising never notify persistence, reader or judge')
  assert.equal(hub.dispatch({ a: 'undo' }).status, 'unchanged', 'nothing entered history')
  assert.equal(state.arrival?.id, lobbyId, 'empty undo keeps the lobby')

  assert.equal(hub.dispatch({ a: 'closeArrival', arrivalId: lobbyId }).status, 'applied')
  assert.equal(state.arrival, undefined)
  assert.equal(changes(), 0, 'closing is runtime too')
})

test('a stale practice press or stale close has no effect on the current arrival', () => {
  const { state, hub, ada, host, lobbyId: oldId, receipts } = lobbyRig()
  hub.dispatch({ a: 'closeArrival', arrivalId: oldId })
  hub.dispatch({ a: 'openLobby' })
  const current = structuredClone(state.arrival)

  hub.handle(ada, { t: 'practiceBuzz', lobbyId: oldId })
  hub.handle(host, { t: 'practiceBuzz', lobbyId: current!.id })
  assert.deepEqual(receipts(0), [], 'old lobby and wrong role emit nothing')
  assert.deepEqual(state.arrival, current)

  assert.deepEqual(hub.dispatch({ a: 'closeArrival', arrivalId: oldId }), { status: 'refused', reason: 'arrival-changed' })
  assert.deepEqual(state.arrival, current)

  hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 2 }] })
  const intro = structuredClone(state.arrival)
  assert.equal(intro?.kind, 'introduction')
  assert.deepEqual(hub.dispatch({ a: 'closeArrival', arrivalId: current!.id }), { status: 'refused', reason: 'arrival-changed' })
  assert.deepEqual(state.arrival, intro)
  assert.equal(hub.dispatch({ a: 'closeArrival', arrivalId: intro!.id }).status, 'applied')
  assert.equal(state.arrival, undefined)
  assert.equal(state.round.phase, 'IDLE', 'Continue does not arm')
})

test('a fresh setlist over a retained verdict or choice reveal shows only the introduction', () => {
  for (const leftover of ['verdict', 'choice'] as const) {
    const { state, hub, ada } = lobbyRig()
    Object.assign(state.round, {
      questionId: 'old', armedAt: 1, phase: 'IDLE', answer: 'Old answer', fragments: ['Old clue'], whole: 'Old clue',
      spoken: { name: 'Ada', transcript: 'old guess', hit: true },
      ...(leftover === 'verdict'
        ? { award: { name: 'Ada', points: 100 } }
        : { kind: 'choice', choices: ['Old A', 'Old B'], truth: 0, answers: { [ada.playerId!]: 0 } }),
    })
    hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'quizbowl', options: {}, count: 2 }] })

    const local: Local = { open: false, settled: true, retired: false }
    const board = hub.viewFor({ id: 'b', role: 'board', send() {} })
    const phone = hub.viewFor(ada)
    assert.equal(momentOf(board, local), 'arrival:introduction', leftover)
    assert.equal(momentOf(phone, local), 'arrival:introduction', leftover)

    const wall = wallOf(board, local)
    assert.deepEqual(wall.arrival, { kind: 'introduction', ...introductionFor('quizbowl'), detail: '2 questions', next: false })
    for (const lane of ['hero', 'clue', 'nominations', 'faceoff', 'prompt', 'finale', 'next',
      'call', 'transcript', 'award', 'value', 'choices'] as const) {
      assert.equal(wall[lane], null, `${leftover}: ${lane}`)
    }
    assert.equal(wall.timeline, false)
    assert.deepEqual(arrivalPresentation(phone), wall.arrival, 'the phone gets the same copy and nothing else')
    assert.ok(!JSON.stringify(wall).includes('Old'), `${leftover}: no old content on the wall`)
  }
})

test('Next on a pending introduction over a played retained round keeps the first question', () => {
  const { state, hub } = lobbyRig()
  Object.assign(state.round, { questionId: 'old', armedAt: 1, phase: 'IDLE' })
  hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 2 }] })
  assert.equal(state.arrival?.kind, 'introduction')
  hub.dispatch({ a: 'next' })
  assert.equal(state.arrival, undefined)
  assert.deepEqual([state.setlist?.at, state.setlist?.done], [0, 0], 'block 0 has not spent a question')
})

test('a fresh setlist forgets the old round: Continue shows no old award, then Next spends nothing', () => {
  const { state, hub } = lobbyRig()
  Object.assign(state.round, { questionId: 'old', armedAt: 1, phase: 'IDLE', award: { name: 'Ada', points: 100 } })
  hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 2 }] })
  hub.dispatch({ a: 'closeArrival', arrivalId: state.arrival!.id })
  assert.equal(state.round.award, undefined)
  hub.dispatch({ a: 'next' })
  assert.deepEqual([state.setlist?.at, state.setlist?.done], [0, 0], 'block 0 has not spent a question')
})

test('a kept-cursor setlist edit keeps the pending introduction; an identical one is unchanged', () => {
  const { state, hub } = lobbyRig()
  hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 2 }, { game: 'trivia', options: {}, count: 1 }] })
  const id = state.arrival?.id
  assert.ok(id)
  assert.equal(hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 2 }, { game: 'trivia', options: {}, count: 4 }] }).status, 'applied')
  assert.equal(state.arrival?.id, id)
  assert.equal(hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 2 }, { game: 'trivia', options: {}, count: 4 }] }).status, 'unchanged')
})

test('clearSetlist clears the night\'s pending timers', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  try {
    const { state, hub } = rig()
    const held = () => (hub as unknown as { night: Map<string, unknown> }).night.size
    hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 5, buzzSec: 10, reboundSec: 4, introSec: 12 })
    hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1 }, { game: 'trivia', options: {}, count: 1 }] })
    hub.dispatch({ a: 'setlistJump', at: 1 })
    assert.equal(held(), 1, 'the introduction is on a clock')
    assert.equal(hub.dispatch({ a: 'clearSetlist' }).status, 'applied')
    assert.equal(state.arrival, undefined)
    assert.equal(held(), 0)
    hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1 }, { game: 'trivia', options: {}, count: 1 }] })
    hub.dispatch({ a: 'setlistJump', at: 1 })
    assert.equal(hub.dispatch({ a: 'closeArrival', arrivalId: 'stale' }).status, 'refused')
    assert.equal(held(), 1)
  } finally {
    mock.timers.reset()
  }
})

test('clearSetlist clears a pending ready or results timer', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  try {
    const { state, hub } = rig()
    state.players = [{ id: 'ada', name: 'Ada', hue: 1, connected: true }]
    hub.setMinigameRuntime(new MinigameRuntime(state, {
      onState: (cause) => hub.minigameChanged(cause), onFrame() {}, onAck() {},
      onComplete: (matchId, results) => hub.completeMinigame(matchId, results),
    }))
    const held = () => (hub as unknown as { night: Map<string, unknown> }).night
    hub.dispatch({ a: 'setAutoplay', on: true, nextSec: 5, buzzSec: 10, reboundSec: 4, introSec: 1 })
    hub.dispatch({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1 }, { game: 'bow', options: { durationSec: 5, seed: 1 }, count: 1 }] })
    hub.dispatch({ a: 'setlistJump', at: 1 })
    mock.timers.tick(1_000)
    assert.equal(state.minigame?.phase, 'ready')
    assert.ok(held().has('ready'), 'the ready fallback is on a clock')
    assert.equal(hub.dispatch({ a: 'clearSetlist' }).status, 'refused', 'an open match holds the setlist')
    assert.ok(held().has('ready'), 'a refusal leaves the fallback alone')
    assert.equal(hub.dispatch({ a: 'closeMinigame' }).status, 'applied')
    assert.ok(!held().has('ready'), 'closing the match ends its fallback')
    assert.equal(hub.dispatch({ a: 'clearSetlist' }).status, 'applied')
    assert.equal(held().size, 0)
    mock.timers.tick(120_000)
    assert.equal(state.minigame, undefined, 'nothing fires after the fallback has elapsed')
    assert.equal(state.arrival, undefined)
    assert.equal(state.setlist, undefined)
  } finally {
    mock.timers.reset()
  }
})

test('the night: a verdict appends a fact, undo retracts it, a refusal appends nothing, a phone never sees it', () => {
  const { state, hub, conn } = rig()
  state.players = [{ id: 'a', name: 'Ada', hue: 1, connected: true }, { id: 'b', name: 'Bo', hue: 1, connected: true }]
  state.round = {
    ...state.round,
    questionId: 'q1',
    phase: 'LOCKED',
    armedAt: 1_000,
    order: [{ playerId: 'b', name: 'Bo', at: 1_240, deltaMs: 0 }, { playerId: 'a', name: 'Ada', at: 1_300, deltaMs: 60 }],
    total: 2,
  }
  assert.equal(hub.dispatch({ a: 'correct' }).status, 'applied')
  const verdict = state.night!.facts.find((f) => f.kind === 'verdict')
  assert.ok(verdict && verdict.kind === 'verdict')
  assert.deepEqual([verdict.name, verdict.hit, verdict.reactionMs, verdict.marginMs], ['Bo', true, 240, 60])

  const count = state.night!.facts.length
  assert.equal(hub.dispatch({ a: 'correct' }).status, 'refused', 'nobody left to score')
  assert.equal(state.night!.facts.length, count, 'a refusal appends nothing')

  const phone = conn('player')
  joinAs(hub, phone, 'Cy')
  assert.equal(hub.viewFor(phone).night, undefined)
  assert.ok(hub.viewFor(conn('host')).night)

  assert.equal(hub.dispatch({ a: 'undo' }).status, 'applied')
  assert.deepEqual(state.night!.facts, [], 'undo takes the verdict and its standings back')
})

test('a steal on a picture reveal takes first place but keeps its own press, so the picture never snaps back', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  try {
    const { state, hub, conn } = rig()
    const ada = conn('player')
    const bo = conn('player')
    joinAs(hub, ada, 'Ada')
    joinAs(hub, bo, 'Bo')
    hub.dispatch({ a: 'setValue', value: 200 })
    hub.dispatch({ a: 'arm', kind: 'reveal' })
    const armedAt = state.round.armedAt
    state.effects.push({ kind: 'steal', playerId: bo.playerId!, attemptId: state.round.attemptId })
    mock.timers.tick(ARM_DELAY_MS + 6000)
    buzz(hub, ada)
    mock.timers.tick(100)
    buzz(hub, bo)
    mock.timers.tick(COLLECT_MS)
    assert.equal(state.round.order[0].playerId, bo.playerId, 'the steal still jumps the queue')
    assert.equal(state.round.order[0].at, armedAt + 6100, 'at its own press, not the arm')
    assert.deepEqual(state.round.order.map((b) => b.deltaMs), [0, 0], 'behind first place, never behind the arm')
    hub.dispatch({ a: 'correct' })
    assert.equal(state.round.award?.points, 300, 'priced where the picture stood: 6.1 s of 10 is the third quarter')
  } finally {
    mock.timers.reset()
  }
})

test('a typed question is the wall clue, survives arm and undo, mirrors to phones, and Next clears it', () => {
  const { state, hub, conn, lastState } = rig()
  const host = conn('host')
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  const local: Local = { open: false, settled: true, retired: true }
  const q = 'Which Beatle was the youngest?'

  hub.handle(phone, { t: 'act', act: 'typeClue', data: 'forged' })
  assert.equal(state.typed, undefined, 'a phone cannot type')
  hub.handle(host, { t: 'act', act: 'typeClue', data: `  ${q} ` })
  assert.equal(lastState(0).typed, q)
  assert.deepEqual(wallOf(state, local).clue, { shown: q })
  assert.equal(lastState(1).typed, undefined, 'mirror off: phones get nothing')

  hub.dispatch({ a: 'arm' })
  assert.equal(state.typed, q, 'arming keeps it')
  hub.dispatch({ a: 'setMirror', on: true })
  assert.equal(lastState(1).typed, q, 'mirror on: phones get it')
  hub.dispatch({ a: 'undo' })
  assert.equal(state.typed, q, 'undo does not touch it')

  hub.handle(host, { t: 'act', act: 'typeClue', data: '' })
  hub.dispatch({ a: 'setMirror', on: true })
  assert.equal(lastState(1).typed, undefined, 'a cleared clue leaves no trace, mirror or not')
  assert.equal(wallOf(state, local).clue, null)

  hub.handle(host, { t: 'act', act: 'typeClue', data: q })
  hub.dispatch({ a: 'next' })
  assert.equal(state.typed, undefined, 'Next clears it')
})

test('typing a question is refused during an introduction, a minigame and a read, like Read', () => {
  const { state, hub, conn } = rig()
  const host = conn('host')
  state.arrival = { kind: 'introduction', id: 'i', blockAt: 0, blockKey: 'k' }
  hub.handle(host, { t: 'act', act: 'typeClue', data: 'Q?' })
  assert.equal(state.typed, undefined)
  delete state.arrival
  state.minigame = { id: 'bow', matchId: 'm', phase: 'ready', options: { durationSec: 60, seed: 1 }, participants: [] }
  hub.handle(host, { t: 'act', act: 'typeClue', data: 'Q?' })
  assert.equal(state.typed, undefined)
  delete state.minigame
  state.readingActive = true
  hub.handle(host, { t: 'act', act: 'typeClue', data: 'Q?' })
  assert.equal(state.typed, undefined)
  state.readingActive = false
  hub.handle(host, { t: 'act', act: 'typeClue', data: 'Q?' })
  assert.equal(state.typed, 'Q?')
  hub.handle(host, { t: 'act', act: 'reading', data: { active: true } })
  assert.equal(state.typed, undefined, "a starting reader's clue replaces it")
})

test('undo restores the finale stamp a Replay replaced', () => {
  const { state, hub, conn } = rig()
  const host = conn('host')
  const act = (action: import('../shared/protocol.ts').HostAction) => hub.handle(host, { t: 'host', action })
  act({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1 }] })
  act({ a: 'closeArrival', arrivalId: state.arrival!.id })
  act({ a: 'arm' })
  act({ a: 'next' })
  const first = state.setlist!.spentAt!
  assert.ok(first > 0, 'the spend is stamped')
  state.setlist!.spentAt = first - 10
  assert.equal(hub.dispatch({ a: 'setlistJump', at: 1 }).status, 'applied', 'Replay finale re-stamps')
  assert.ok(state.setlist!.spentAt! > first - 10)
  assert.equal(hub.dispatch({ a: 'undo' }).status, 'applied')
  assert.equal(state.setlist!.spentAt, first - 10, 'undo brings the earlier stamp back')
})

test('a reaction is checked, rate-limited per player on the clock, relayed to boards only, and never gameplay', () => {
  mock.timers.enable({ apis: ['Date'], now: 10_000 })
  try {
    const state = newState()
    let changes = 0
    const hub = new Hub(state, { onChange: () => changes++ })
    const boxes: ServerMsg[][] = []
    const conn = (role: Role): Conn => {
      const box: ServerMsg[] = []
      boxes.push(box)
      const c: Conn = { id: Math.random().toString(36).slice(2), role, send: (m) => box.push(m) }
      hub.add(c)
      return c
    }
    const ada = conn('player')
    const bo = conn('player')
    const board = conn('board')
    const host = conn('host')
    joinAs(hub, ada, 'Ada')
    joinAs(hub, bo, 'Bo')
    const joined = changes
    const receipts = (i: number) => boxes[i].flatMap((m) => (m.t === 'reaction' ? [m.receipt] : []))

    hub.handle(bo, { t: 'react', kind: 'ooh' })
    assert.deepEqual(receipts(2), [], 'nothing to react to while idle')

    state.round = { ...state.round, questionId: 'q1', attemptId: 'a1', phase: 'LOCKED', order: [{ playerId: ada.playerId!, name: 'Ada', at: 1, deltaMs: 0 }], total: 1 }
    const round = structuredClone(state.round)
    hub.handle(ada, { t: 'react', kind: 'ooh' })
    hub.handle(bo, { t: 'react', kind: 'ooh' })
    hub.handle(bo, { t: 'react', kind: 'legend' })
    hub.handle(bo, { t: 'react', kind: 'nope' as never })
    hub.handle(host, { t: 'react', kind: 'ooh' })
    assert.deepEqual(receipts(2), [{ questionId: 'q1', seq: 1, playerId: bo.playerId, kind: 'ooh' }], 'the leader, a repeat inside 3 s, an unknown word and the host emit nothing')

    mock.timers.tick(2999)
    hub.handle(bo, { t: 'react', kind: 'legend' })
    assert.equal(receipts(2).length, 1, 'still cooling')
    mock.timers.tick(1)
    hub.handle(bo, { t: 'react', kind: 'legend' })
    assert.deepEqual(receipts(2).map((r) => [r.seq, r.kind]), [[1, 'ooh'], [2, 'legend']], 'the cooldown is 3 s from the last accepted one')

    assert.deepEqual([receipts(0), receipts(1), receipts(3)], [[], [], []], 'phones and the host never see receipts')
    assert.deepEqual(state.round, round)
    assert.equal(changes, joined, 'never notifies persistence, reader or judge')
    assert.equal(hub.dispatch({ a: 'undo' }).status, 'unchanged', 'nothing entered history')
  } finally {
    mock.timers.reset()
  }
})

test('a buzz names its attempt: one made for the last attempt is dropped after the rebound, one for this attempt lands', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  try {
    const { state, hub, conn } = rig()
    const ada = conn('player')
    const bo = conn('player')
    joinAs(hub, ada, 'Ada')
    joinAs(hub, bo, 'Bo')
    hub.dispatch({ a: 'arm' })
    const first = state.round.attemptId
    const stalled = state.round.armedAt + 50
    mock.timers.tick(ARM_DELAY_MS + 80)
    buzz(hub, ada)
    mock.timers.tick(COLLECT_MS)
    hub.dispatch({ a: 'wrong', neg: 0 })
    assert.notEqual(state.round.attemptId, first, 'the rebound is a new attempt')
    mock.timers.tick(ARM_DELAY_MS + 20)

    hub.handle(bo, { t: 'buzz', at: stalled, attemptId: first })
    hub.handle(bo, { t: 'buzz', at: stalled } as never)
    assert.equal(state.round.phase, 'ARMED', 'a late packet from the last attempt does not open this one')

    buzz(hub, bo)
    mock.timers.tick(COLLECT_MS)
    assert.deepEqual(state.round.order.map((b) => [b.playerId, b.at]), [[bo.playerId, state.round.armedAt + 20]])
  } finally {
    mock.timers.reset()
  }
})

test('a buzz with no finite stamp counts from its arrival', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  try {
    const { state, hub, conn } = rig()
    const ada = conn('player')
    const bo = conn('player')
    const cy = conn('player')
    joinAs(hub, ada, 'Ada')
    joinAs(hub, bo, 'Bo')
    joinAs(hub, cy, 'Cy')
    hub.dispatch({ a: 'arm' })
    const { armedAt, attemptId } = state.round
    mock.timers.tick(ARM_DELAY_MS + 40)
    hub.handle(ada, { t: 'buzz', at: NaN, attemptId })
    mock.timers.tick(15)
    hub.handle(bo, { t: 'buzz', attemptId } as never)
    mock.timers.tick(15)
    hub.handle(cy, { t: 'buzz', at: armedAt + 45, attemptId })
    mock.timers.tick(COLLECT_MS)
    assert.deepEqual(
      state.round.order.map((b) => [b.name, b.at - armedAt, b.deltaMs]),
      [['Ada', 40, 0], ['Cy', 45, 5], ['Bo', 55, 15]],
    )
  } finally {
    mock.timers.reset()
  }
})

test('a connection removed twice publishes its leaving once', () => {
  const { state, hub, conn } = rig()
  const ada = conn('player')
  joinAs(hub, ada, 'Ada')
  let changes = 0
  hub.setOnChange(() => changes++)
  hub.remove(ada)
  hub.remove(ada)
  assert.equal(changes, 1)
  assert.equal(state.players[0].connected, false)
})

test('the sound act: host and board set it, a player cannot, it clamps, an unchanged result is silent, and Undo leaves it', () => {
  const { state, hub, conn, lastState } = rig()
  const host = conn('host')
  const board = conn('board')
  const phone = conn('player')
  joinAs(hub, phone, 'Ada')
  const sound = (from: Conn, data?: unknown) => hub.handle(from, { t: 'act', act: 'sound', data })
  let changes = 0
  hub.setOnChange(() => changes++)

  sound(host, { volume: 0.5 })
  assert.deepEqual(state.sound, { volume: 0.5, music: true, muted: false })
  sound(board, { music: false, muted: true })
  assert.deepEqual(state.sound, { volume: 0.5, music: false, muted: true })
  assert.deepEqual(lastState(2).sound, state.sound, 'a phone is told')
  assert.equal(changes, 2)

  sound(phone, { volume: 0 })
  assert.equal(state.sound.volume, 0.5, 'never from a player')
  sound(host, { volume: 7, music: 'yes', muted: null })
  assert.deepEqual(state.sound, { volume: 1, music: false, muted: true }, 'volume clamps; a value of the wrong type is ignored')
  sound(host, { volume: -3 })
  assert.equal(state.sound.volume, 0)

  const before = changes
  sound(host, { volume: 0 })
  sound(host, { volume: NaN })
  sound(host, 'loud')
  sound(host)
  assert.equal(changes, before, 'an unchanged result publishes nothing')

  hub.dispatch({ a: 'setValue', value: 400 })
  sound(host, { volume: 0.25 })
  assert.equal(hub.dispatch({ a: 'undo' }).status, 'applied')
  assert.equal(state.round.value, 100)
  assert.deepEqual(state.sound, { volume: 0.25, music: false, muted: true }, 'Undo never moves the volume')
  assert.equal(hub.dispatch({ a: 'undo' }).status, 'unchanged', 'and the sound act was never an undo step')
})

function wired(hub: Hub) {
  const wire: Record<string, ServerMsg[]> = {}
  const open = (name: string): Conn => {
    wire[name] = []
    const c: Conn = { id: name, send: (m, json) => wire[name].push(json ? JSON.parse(json) : structuredClone(m)) }
    hub.add(c)
    return c
  }
  const ledgers = (name: string) => wire[name].flatMap((m) => (m.t === 'night' ? [m.night] : []))
  return { wire, open, ledgers }
}

test('the ledger rides its own message: once after a hello, then only when it changed; an append from each source, an undo and a clear all reach the board', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  try {
    const state = newState()
    const hub = new Hub(state)
    const runtime = new MinigameRuntime(state, {
      onState: (cause) => hub.minigameChanged(cause), onFrame() {}, onAck() {},
      onComplete: (matchId, results) => hub.completeMinigame(matchId, results),
    })
    hub.setMinigameRuntime(runtime)
    const { wire, open, ledgers } = wired(hub)
    const board = open('board')
    const host = open('host')
    const ada = open('ada')
    const bo = open('bo')
    hub.handle(board, { t: 'hello', role: 'board' })
    hub.handle(host, { t: 'hello', role: 'host' })
    joinAs(hub, ada, 'Ada')
    joinAs(hub, bo, 'Bo')
    const must = (action: Parameters<Hub['dispatch']>[0]) => assert.equal(hub.dispatch(action).status, 'applied', action.a)
    const facts = () => state.night!.facts.length
    const held = (name: string) => ledgers(name).at(-1)
    const step = (why: string, expect: 'told' | 'quiet', run: () => void) => {
      const before = JSON.stringify(state.night)
      const sent = { board: ledgers('board').length, host: ledgers('host').length }
      run()
      assert.equal(JSON.stringify(state.night) !== before, expect === 'told', `${why}: the ledger ${expect === 'told' ? 'changed' : 'did not change'}`)
      for (const name of ['board', 'host'] as const) {
        assert.equal(ledgers(name).length - sent[name], expect === 'told' ? 1 : 0, `${why}: ledger messages to the ${name}`)
        assert.deepEqual(held(name), JSON.parse(JSON.stringify(state.night)), `${why}: what the ${name} holds`)
      }
    }

    assert.deepEqual(wire.board.slice(0, 2).map((m) => m.t), ['night', 'state'], 'the ledger comes before the state it belongs to')
    assert.deepEqual([ledgers('board'), ledgers('host')], [[{ facts: [] }], [{ facts: [] }]], 'each is told once after its hello')

    step('the first standings', 'told', () => must({ a: 'setValue', value: 200 }))
    step('an arm, a buzz and the lock', 'quiet', () => {
      must({ a: 'arm' })
      mock.timers.tick(ARM_DELAY_MS + 50)
      buzz(hub, ada)
      mock.timers.tick(COLLECT_MS)
      assert.equal(state.round.phase, 'LOCKED')
    })
    const beforeVerdict = facts()
    step('a verdict appends', 'told', () => must({ a: 'correct' }))
    const afterVerdict = facts()
    step('undo replaces the ledger', 'told', () => must({ a: 'undo' }))
    assert.equal(facts(), beforeVerdict)
    step('an append after an undo, to the length the board held before it', 'told', () => must({ a: 'correct' }))
    assert.equal(facts(), afterVerdict)

    step('an item appends', 'told', () => {
      state.items[ada.playerId!] = ['freeze']
      hub.handle(ada, { t: 'act', act: 'useItem', data: { itemId: 'freeze', targetId: bo.playerId } })
    })
    assert.equal(state.night!.facts.at(-1)?.kind, 'item')

    step('opening a match', 'quiet', () => {
      must({ a: 'next' })
      must({ a: 'prepareMinigame', id: 'bow', options: { durationSec: 5 } })
      must({ a: 'startMinigame' })
    })
    step('a finished match appends', 'told', () => {
      mock.timers.tick(3_100)
      runtime.pump()
      mock.timers.tick(5_000 + 3_100)
      runtime.pump()
      assert.equal(state.minigame?.phase, 'results')
    })
    assert.ok(state.night!.facts.some((f) => f.kind === 'minigame'))

    step('closing the match', 'quiet', () => must({ a: 'closeMinigame' }))
    step('a ledger replaced whole at the same length', 'told', () => {
      state.night = { facts: state.night!.facts.map((f) => ({ ...f, at: f.at + 1 })) }
      hub.broadcast()
    })
    step('a cleared night', 'told', () => must({ a: 'clearNight' }))
    assert.equal(facts(), 0)

    const late = open('late')
    step('another board joining', 'quiet', () => hub.handle(late, { t: 'hello', role: 'board' }))
    assert.deepEqual(ledgers('late'), [{ facts: [] }], 'a board that joins late is told once')

    for (const name of ['board', 'host', 'late']) {
      assert.ok(wire[name].every((m) => m.t !== 'state' || !('night' in m.state)), `no state to the ${name} carries the ledger`)
    }
    for (const name of ['ada', 'bo']) assert.deepEqual(ledgers(name), [], 'a phone is never sent the ledger')
    assert.ok(hub.viewFor(host).night, 'the projection itself still holds it')
  } finally {
    mock.timers.reset()
  }
})

test('a socket that never says hello is sent no state, frame or receipt, and cannot set the sound', () => {
  const state = newState()
  const hub = new Hub(state)
  const runtime = new MinigameRuntime(state, {
    onState: (cause) => hub.minigameChanged(cause), onFrame: () => hub.broadcastMinigame(), onAck() {},
    onComplete: (matchId, results) => hub.completeMinigame(matchId, results),
  })
  hub.setMinigameRuntime(runtime)
  const { wire, open } = wired(hub)
  const silent = open('silent')
  const host = open('host')
  const board = open('board')
  const ada = open('ada')
  hub.handle(host, { t: 'hello', role: 'host' })
  hub.handle(board, { t: 'hello', role: 'board' })
  joinAs(hub, ada, 'Ada')

  hub.handle(host, { t: 'host', action: { a: 'openLobby' } })
  hub.handle(ada, { t: 'practiceBuzz', lobbyId: state.arrival!.id })
  hub.handle(host, { t: 'host', action: { a: 'arm' } })
  hub.handle(host, { t: 'act', act: 'whole', data: 'The unread remainder of the question.' })
  hub.handle(host, { t: 'act', act: 'fragment', data: 'The unread' })
  hub.handle(silent, { t: 'act', act: 'sound', data: { volume: 0 } })
  hub.handle(silent, { t: 'hello', role: 'referee' as never })
  hub.handle(host, { t: 'host', action: { a: 'resetRound' } })
  hub.handle(host, { t: 'host', action: { a: 'prepareMinigame', id: 'bow', options: {} } })
  hub.handle(host, { t: 'host', action: { a: 'startMinigame' } })
  hub.broadcastMinigame()

  assert.ok(wire.board.some((m) => m.t === 'state' && m.state.round.whole), 'the board held the whole question')
  assert.ok(wire.board.some((m) => m.t === 'practiceBuzz') && wire.board.some((m) => m.t === 'minigameFrame'), 'and the relays ran')
  const heard = () => wire.silent.map((m) => m.t)
  assert.deepEqual(heard(), [], 'the silent socket heard none of it')
  assert.equal(state.sound.volume, 1)

  hub.handle(silent, { t: 'ping', t0: 5 })
  assert.deepEqual(heard(), ['pong'], 'it may still sync its clock')
  runtime.stop()
})

test('a removed player\'s phone stays bound but none of its input counts, and its buzz leaves the round untouched', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  try {
    const { state, hub, conn } = rig()
    const ada = conn('player')
    const bea = conn('player')
    joinAs(hub, ada, 'Ada')
    joinAs(hub, bea, 'Bea')
    hub.dispatch({ a: 'kick', playerId: bea.playerId! })
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(ARM_DELAY_MS + 80)
    const before = structuredClone(state.round)
    buzz(hub, bea)
    hub.handle(bea, { t: 'act', act: 'duelVolunteer' })
    mock.timers.tick(COLLECT_MS)
    assert.deepEqual(state.round, before, 'no window, no order, no "?" on the floor')
    assert.equal(state.players.some((p) => p.id === bea.playerId), false)
    hub.handle(bea, { t: 'hello', role: 'player', playerId: bea.playerId, name: 'Bea' })
    assert.equal(state.players.some((p) => p.id === bea.playerId), false, 'a reconnect does not bring the player back')
    hub.handle(bea, { t: 'hello', role: 'player', playerId: bea.playerId, name: 'Bea', rejoin: true })
    assert.equal(state.players.find((p) => p.id === bea.playerId)?.name, 'Bea', 'joining by hand does, under the same id')
  } finally {
    mock.timers.reset()
  }
})

test('a leader removed before the verdict scores nothing', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  try {
    const { state, hub, conn } = rig()
    const ada = conn('player')
    const bea = conn('player')
    joinAs(hub, ada, 'Ada')
    joinAs(hub, bea, 'Bea')
    hub.dispatch({ a: 'arm' })
    mock.timers.tick(ARM_DELAY_MS + 80)
    buzz(hub, bea)
    mock.timers.tick(COLLECT_MS)
    hub.dispatch({ a: 'kick', playerId: bea.playerId! })
    hub.dispatch({ a: 'correct' })
    assert.equal(bea.playerId! in state.scores, false)
  } finally {
    mock.timers.reset()
  }
})

test('undo after a removal brings back the player, the score and a lamp that matches the socket', () => {
  const { state, hub, conn } = rig()
  const ada = conn('player')
  const bea = conn('player')
  joinAs(hub, ada, 'Ada')
  joinAs(hub, bea, 'Bea')
  state.scores[bea.playerId!] = 300
  hub.dispatch({ a: 'kick', playerId: bea.playerId! })
  hub.remove(ada)
  hub.dispatch({ a: 'undo' })
  const lamps = Object.fromEntries(state.players.map((p) => [p.name, p.connected]))
  assert.deepEqual(lamps, { Ada: false, Bea: true })
  assert.equal(state.scores[bea.playerId!], 300)
})

test('broadcastMinigame deduplicates unchanged host and phone frames while board frames still stream', () => {
  let now = 1_000
  const state = newState()
  const hub = new Hub(state)
  const runtime = new MinigameRuntime(state, {
    now: () => now,
    onState: (cause) => hub.minigameChanged(cause),
    onFrame: () => hub.broadcastMinigame(),
    onAck: (playerId, ack) => hub.acknowledgeMinigame(playerId, ack),
    onComplete: (matchId, results) => hub.completeMinigame(matchId, results),
  })
  hub.setMinigameRuntime(runtime)
  const { wire, open } = wired(hub)
  const host = open('host')
  const board = open('board')
  const ada = open('ada')
  const bo = open('bo')
  hub.handle(host, { t: 'hello', role: 'host' })
  hub.handle(board, { t: 'hello', role: 'board' })
  joinAs(hub, ada, 'Ada')
  joinAs(hub, bo, 'Bo')

  hub.handle(host, { t: 'host', action: { a: 'prepareMinigame', id: 'bow', options: { durationSec: 10, seed: 7 } } })
  hub.handle(host, { t: 'host', action: { a: 'startMinigame' } })
  now = state.minigame!.startsAt!
  runtime.pump()
  const framesOf = (name: string) => wire[name].filter((m) => m.t === 'minigameFrame').length
  const b0 = framesOf('board')
  const h0 = framesOf('host')
  const a0 = framesOf('ada')
  const bo0 = framesOf('bo')
  for (let i = 0; i < 10; i++) { now += 16; runtime.pump() }
  assert.equal(framesOf('board'), b0 + 10)
  assert.equal(framesOf('host'), h0)
  assert.equal(framesOf('ada'), a0)
  assert.equal(framesOf('bo'), bo0)

  runtime.input(ada.playerId!, { t: 'minigameInput', matchId: state.minigame!.matchId, seq: 1, input: { kind: 'release', at: now } })
  now += 17
  runtime.pump()
  assert.equal(framesOf('host'), h0 + 1)
  assert.equal(framesOf('ada'), a0 + 1)
  assert.equal(framesOf('bo'), bo0)
  runtime.stop()
})
