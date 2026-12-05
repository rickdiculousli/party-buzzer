import test from 'node:test'
import assert from 'node:assert/strict'
import { deskBoardOf, deskCastOf, deskNowOf } from './desk.ts'
import { goOf, STALL_MS } from './go.ts'
import type { HostRow, State } from './protocol.ts'
import { room } from './fixtures.ts'



const armed = (s: State) => {
  s.round = { ...s.round, questionId: 'q', attemptId: 't', phase: 'ARMED', armedAt: 5000, played: true }
}
const leader = { playerId: 'a', name: 'Ada', at: 5100, deltaMs: 0 }

const ROWS: [string, (s: State) => void, boolean, { label: string; light: string; countdown?: string | null; sub?: string }][] = [
  ['first run', () => {}, false, { label: 'Welcome', light: 'house', countdown: null }],
  ['lobby', (s) => { s.arrival = { kind: 'lobby', id: 'l', testedPlayerIds: [] } }, false, { label: 'Lobby', light: 'house' }],
  ['arm delay', armed, false, { label: 'Standing by', light: 'standby', countdown: 'Arm delay' }],
  ['buzzers open', (s) => { armed(s); s.round.closesAt = 9000 }, true, { label: 'Open', light: 'open', countdown: 'Buzzers close' }],
  ['judging', (s) => {
    armed(s)
    s.round.phase = 'LOCKED'
    s.round.order = [leader]
    s.round.judge = { until: 8000 }
  }, false, { label: 'Ada', light: 'spot', countdown: 'Answer window', sub: 'Answering' }],
  ['buzzes coming in', (s) => {
    armed(s)
    s.round.phase = 'COLLECTING'
    s.round.order = [leader]
  }, true, { label: 'Ada', light: 'spot', sub: 'Answering' }],
  ['a miss held', (s) => {
    armed(s)
    s.round.phase = 'LOCKED'
    s.round.held = true
    s.round.award = { name: 'Ada', points: -200, penalty: true }
  }, false, { label: 'Hold', light: 'red', countdown: null }],
  ['award', (s) => {
    s.round = { ...s.round, questionId: 'q', armedAt: 5000, award: { name: 'Ada', points: 200 } }
  }, false, { label: 'Correct', light: 'gold', sub: 'Ada +200' }],
  ['choice picking', (s) => {
    armed(s)
    s.round.kind = 'choice'
    s.round.choices = ['x', 'y']
    s.round.closesAt = 9000
    s.round.picks = { a: 1 }
  }, false, { label: 'Picking', light: 'clock', countdown: 'Picking closes', sub: '1 of 1 picked' }],
  ['closest guessing', (s) => {
    armed(s)
    s.round.kind = 'closest'
    s.round.guessing = { closesAt: 9500 }
  }, false, { label: 'Guessing', light: 'clock', countdown: 'Guessing closes', sub: '0 of 1 guessed' }],
  ['duel vote', (s) => { s.duel = { rule: 'vote', pool: [], missed: [] } }, false, { label: 'Duel vote', light: 'house' }],
  ['match playing', (s) => {
    s.minigame = { id: 'tug', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a'], startsAt: 1000, endsAt: 31000 }
  }, false, { label: 'Playing', light: 'standby', countdown: 'Match ends' }],
  ['match countdown', (s) => {
    s.minigame = { id: 'bow', matchId: 'm', phase: 'countdown', options: { durationSec: 30, seed: 1 }, participants: ['a'], startsAt: 1000 }
  }, false, { label: 'Starting', light: 'standby', countdown: 'Match starts' }],
]

for (const [name, set, open, want] of ROWS) {
  test(`desk board: ${name}`, () => {
    const s = room()
    set(s)
    const d = deskBoardOf(s, open)
    assert.equal(d.label, want.label)
    assert.equal(d.light, want.light)
    if (want.countdown !== undefined) assert.equal(d.countdown?.label ?? null, want.countdown)
    if (want.sub !== undefined) assert.equal(d.sub, want.sub)
    assert.deepEqual(d.players, { connected: 1, total: 2 })
  })
}

test('desk board: the question splits at what the room has heard, and the answer is tagged until it is up', () => {
  const s = room()
  armed(s)
  s.desk = { undo: [], boards: 1, question: { pack: 'p', index: 2, total: 8, fragments: ['One two.', 'Three four.'], read: 2, now: true, answer: 'Gold' } }
  s.round.fragments = ['One two.', 'Thr']
  s.round.spoken = { name: 'Ada', transcript: 'gold', hit: true }
  const d = deskBoardOf(s, false)
  assert.equal(d.question?.read, 'One two. Thr')
  assert.equal(d.question?.unread, 'ee four.')
  assert.equal(d.question?.onBoard, false)
  assert.equal(d.question?.position, 'Question 3 of 8')
  assert.deepEqual(d.heard, { name: 'Ada', transcript: 'gold', hit: true })
  s.round.answer = 'Gold'
  assert.equal(deskBoardOf(s, false).question?.onBoard, true)
})

test('desk board: an upcoming question is all unread', () => {
  const s = room()
  s.desk = { undo: [], boards: 1, question: { pack: 'p', index: 0, total: 3, fragments: ['A b.'], read: 0, now: false, answer: '12', kind: 'closest', truth: 12, unit: 'eggs' } }
  s.round.fragments = ['stale']
  const q = deskBoardOf(s, false).question
  assert.equal(q?.read, '')
  assert.equal(q?.unread, 'A b.')
  assert.equal(q?.answer, '12 eggs')
  assert.equal(q?.position, 'Up next 1 of 3')
})

test('desk board: a minigame headline names its players, and its clock line is the clock', () => {
  const s = room()
  s.minigame = {
    id: 'poker', matchId: 'm', phase: 'playing', options: { durationSec: 0, seed: 1 }, participants: ['a', 'b'],
    status: [
      { text: 'to act · pot 240', players: ['a'], role: 'headline' },
      { text: 'Hand 3' },
      { text: 'Blinds 10 / 20', until: 9000, role: 'clock' },
    ],
  }
  const d = deskBoardOf(s, false)
  assert.equal(d.headline, 'Ada to act · pot 240')
  assert.deepEqual(d.clock, { until: 9000, label: 'Blinds 10 / 20' })
})

test('desk board: a timed match with no clock line uses the match clock; a mode headline rides game status', () => {
  const s = room()
  s.minigame = { id: 'tug', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a'], endsAt: 31000, status: [{ text: 'Level', role: 'headline' }] }
  assert.deepEqual(deskBoardOf(s, false).clock, { until: 31000, label: 'Match clock' })
  assert.equal(deskBoardOf(s, false).headline, 'Level')
  delete s.minigame
  s.game.status = { label: 'Power open', tone: 'active', headline: 'Power open · correct buzz worth 250' }
  assert.equal(deskBoardOf(s, false).headline, 'Power open · correct buzz worth 250')
})

const third = (s: State) => {
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true })
  s.scores.c = 0
}
const nowOf = (s: State, at = 6000) => deskNowOf(s, goOf(s, { open: true, now: at }), deskBoardOf(s, true), at)
const tagOf = (s: State, id: string) => deskCastOf(s, null).rows.find((r) => r.key === id)?.tag

test('desk now: judging names who answers, the answer, what was heard, and who Wrong reopens for', () => {
  const s = room()
  third(s)
  armed(s)
  s.round.phase = 'LOCKED'
  s.round.order = [leader, { playerId: 'c', name: 'Cy', at: 5140, deltaMs: 40 }]
  s.round.spoken = { name: 'Ada', transcript: 'gold', hit: false }
  s.desk = { undo: [], boards: 1, question: { pack: 'p', index: 0, total: 3, fragments: ['Q?'], read: 1, now: true, answer: 'Gold' } }
  const n = nowOf(s)
  assert.equal(n.headline, 'Ada')
  assert.equal(n.waits, false)
  assert.equal(n.playerId, 'a')
  assert.deepEqual(n.facts.map((f) => f.k), ['Answer', 'Heard'])
  assert.deepEqual(n.heard, { hit: false, text: 'Heard does not match the answer' })
  assert.equal(n.then, 'Wrong puts Ada out and reopens for Cy.')
  assert.deepEqual(tagOf(s, 'a'), { text: 'answering', kind: 'floor' })
  assert.deepEqual(tagOf(s, 'c'), { text: 'buzzed +40 ms', kind: 'cold' })
})

test('desk now: the card shows the answer only for the question in play', () => {
  const s = room()
  armed(s)
  s.round.phase = 'LOCKED'
  s.round.order = [leader]
  s.desk = { undo: [], boards: 1, question: { pack: 'p', index: 0, total: 3, fragments: ['Q?'], read: 0, now: false, answer: 'Gold' } }
  assert.equal(nowOf(s).headline, 'Ada')
  assert.deepEqual(nowOf(s).facts, [])
  assert.equal(deskBoardOf(s, true).question?.answer, 'Gold')
  s.desk.question!.now = true
  assert.deepEqual(nowOf(s).facts.map((f) => f.k), ['Answer'])
})

test('desk now: after a verdict the card names the points and Undo, and the roster shows the change', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', armedAt: 5000, award: { name: 'Ada', points: 200 }, order: [leader, { playerId: 'b', name: 'Bo', at: 5150, deltaMs: 50 }] }
  s.scores.a = 200
  s.desk = { undo: ['Correct · Ada +200'], boards: 1 }
  const n = nowOf(s)
  assert.equal(n.eyebrow, 'Done · correct')
  assert.equal(n.headline, 'Ada +200')
  assert.equal(n.note, '', 'undo has one home, the strip')
  const row = deskCastOf(s, null).rows[0]
  assert.deepEqual([row.key, row.place, row.delta, row.tag?.kind], ['a', 1, 200, 'gold'])
  assert.equal(tagOf(s, 'b'), undefined, 'the buzz order is spent once the question is settled')
})

test('desk now: a held miss waits, with who is still in', () => {
  const s = room()
  third(s)
  armed(s)
  s.round.phase = 'LOCKED'
  s.round.held = true
  s.round.lockedOut = ['a']
  s.round.award = { name: 'Ada', points: -200, penalty: true }
  const n = nowOf(s)
  assert.equal(n.waits, true)
  assert.equal(n.headline, 'Ada −200')
  assert.deepEqual(n.facts.at(-1), { k: 'Still in', v: 'Cy' })
  assert.deepEqual(tagOf(s, 'a'), { text: 'out', kind: 'bad' })
})

test('desk now: a choice question counts picks and lights who has not picked', () => {
  const s = room()
  third(s)
  armed(s)
  s.round.kind = 'choice'
  s.round.choices = ['x', 'y']
  s.round.closesAt = 9000
  s.round.picks = { a: 1 }
  const n = nowOf(s)
  assert.equal(n.headline, '1 of 2 picked')
  assert.equal(n.sub, 'Cy has not picked.')
  assert.equal(n.waits, true)
  assert.deepEqual(tagOf(s, 'a'), { text: 'picked', kind: 'done' })
  assert.deepEqual(tagOf(s, 'c'), { text: 'no pick yet', kind: 'wait' })
})

test('desk now: a long silence with the buzzers open is a stall', () => {
  const s = room()
  armed(s)
  assert.equal(nowOf(s, 5000 + STALL_MS - 1).stall, false)
  const n = nowOf(s, 5000 + STALL_MS + 4000)
  assert.equal(n.stall, true)
  assert.equal(n.headline, 'No buzz for 14 s')
  assert.equal(n.waits, false)
})

test('desk now: a start the server would refuse is grey and names the players with no team', () => {
  const s = room()
  third(s)
  s.minigame = { id: 'ink', matchId: 'm', phase: 'ready', options: { durationSec: 30, seed: 1 }, participants: [], lobby: { teams: { a: 'sun' }, volunteers: [], ready: [] } }
  const n = nowOf(s)
  assert.equal(n.waits, true)
  assert.equal(n.headline, '1 of 2 on a team')
  assert.equal(n.sub, 'Cy has not picked a team.')
  assert.deepEqual(tagOf(s, 'c'), { text: 'no team', kind: 'wait' })
  const a = deskCastOf(s, null).rows.find((r) => r.key === 'a')
  assert.deepEqual([a?.side, a?.sideKey, a?.sideColor], [undefined, 'sun', undefined], 'the desk passes the lobby key on and builds no name or colour from it')
})

test('desk cast: a running match shows its own numbers and no places', () => {
  const s = room()
  s.scores = { a: 500, b: 100 }
  s.minigame = { id: 'bow', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b'], startsAt: 1000, endsAt: 31000 }
  const c = deskCastOf(s, [{ players: ['a'], score: 10, word: 'no shot yet', tone: 'wait' }, { players: ['b'], score: 40, word: 'Blue' }])
  assert.equal(c.column, 'match')
  assert.deepEqual(c.rows.map((r) => [r.key, r.score, r.place]), [['b', 40, null], ['a', 10, null]], 'ordered by the match number')
  assert.deepEqual(c.rows[1].tag, { text: 'no shot yet', kind: 'quiet' })
  assert.deepEqual(c.rows[0].tag, { text: 'Blue', kind: 'cold' })
  for (const [tone, kind] of [['done', 'done'], ['good', 'gold'], ['bad', 'bad']] as const) {
    assert.equal(deskCastOf(s, [{ players: ['a'], word: 'x', tone }]).rows.find((r) => r.key === 'a')?.tag?.kind, kind)
  }
  s.minigame.phase = 'countdown'
  const early = deskCastOf(s, [{ players: ['a'], word: 'no shot yet', tone: 'wait' }, { players: ['b'], word: 'Blue' }]).rows
  assert.deepEqual(early.map((r) => r.tag?.text), [undefined, 'Blue'], 'nobody is waited on before the match starts')
  s.minigame.phase = 'playing'
  const n = nowOf(s)
  assert.equal(n.waits, true)
  assert.equal(n.eyebrow, 'Now · the match is running')
})

test('desk cast: in teams mode a duel that waits for its pair lists players, each with the team score', () => {
  const s = room()
  s.players[1].connected = true
  s.grouping = 'teams'
  s.teams = [{ id: 't1', name: 'Sun', color: '#fff' }, { id: 't2', name: 'Moon', color: '#000' }]
  s.players[0].teamId = 't1'
  s.players[1].teamId = 't2'
  s.scores = { t1: 300, t2: 100 }
  assert.deepEqual(deskCastOf(s, null).rows.map((r) => r.key), ['t1', 't2'])
  s.duelRules = [{ id: 'host-pick', name: 'Host picks two', entry: 'none', resolve: 'host' }]
  s.duel = { rule: 'host-pick', pool: [], missed: [] }
  const rows = deskCastOf(s, null).rows
  assert.deepEqual(rows.map((r) => [r.playerId, r.score]), [['a', 300], ['b', 100]])
  s.duel.seated = ['a', 'b']
  assert.deepEqual(deskCastOf(s, null).rows.map((r) => r.key), ['t1', 't2'])
})

test('desk now: a duel vote names the leading pair and lights who has not voted', () => {
  const s = room()
  third(s)
  s.players[1].connected = true
  s.duelRules = [{ id: 'vote', name: 'Room votes', entry: 'vote', resolve: 'votes' }]
  s.duel = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b'], in: true }, { playerId: 'b', votes: ['a'], in: true }], missed: [] }
  const n = nowOf(s)
  assert.equal(n.headline, 'Ada and Bo')
  assert.equal(n.waits, false)
  assert.deepEqual(tagOf(s, 'a'), { text: '1 vote', kind: 'floor' })
  assert.deepEqual(tagOf(s, 'c'), { text: 'no vote yet', kind: 'wait' })
  assert.equal(deskCastOf(s, null).head, 'Room · votes')
  s.duel.pool = [{ playerId: 'a', votes: ['b'], in: true }, { playerId: 'b', votes: [], in: true }]
  assert.deepEqual(tagOf(s, 'a'), { text: '1 vote', kind: 'cold' }, 'a row holds one fact: the votes it has')
})

test('desk cast: a place is carried only by scores above zero, and ties share it', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true }, { id: 'd', name: 'Di', hue: 4, connected: true })
  s.scores = { a: 200, b: 0, c: 0, d: 200 }
  const places = () => Object.fromEntries(deskCastOf(s, null).rows.map((r) => [r.key, r.place]))
  assert.deepEqual(places(), { a: 1, d: 1, b: null, c: null })
  s.scores = { a: 200, b: 100, c: -100, d: 0 }
  assert.deepEqual(places(), { a: 1, b: 2, c: null, d: null })
})

test('desk cast: after a choice reveal the players who picked the right option are marked', () => {
  const s = room()
  s.round = { ...s.round, kind: 'choice', choices: ['Mars', 'Jupiter'], picks: { a: 1, b: 0 }, correct: 1 }
  const tags = Object.fromEntries(deskCastOf(s, null).rows.map((r) => [r.key, r.tag]))
  assert.deepEqual(tags, { a: { text: 'right', kind: 'gold' }, b: undefined })
})

test('desk cast: a waited-on tag is outlined only while some rows differ', () => {
  const s = room()
  s.players[1].connected = true
  s.arrival = { kind: 'lobby', id: 'l', testedPlayerIds: [] }
  assert.deepEqual([tagOf(s, 'a'), tagOf(s, 'b')], [{ text: 'not tested', kind: 'quiet' }, { text: 'not tested', kind: 'quiet' }])
  s.arrival.testedPlayerIds = ['a']
  assert.deepEqual([tagOf(s, 'a'), tagOf(s, 'b')], [{ text: 'tested', kind: 'done' }, { text: 'not tested', kind: 'wait' }])
})

test('desk cast: a side comes from the host rows; a crew with no side is one row naming everyone in it', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true })
  const cast = (rows: HostRow[]) => deskCastOf(s, rows).rows.map((r) => [r.key, r.label, r.side, r.sideColor ?? r.sideKey, r.out, r.score])
  s.minigame = { id: 'ink', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b'], lobby: { teams: { a: 'sun', b: 'moon' }, volunteers: [], ready: [] } }
  assert.deepEqual(cast([{ players: ['a'], side: { name: 'Sun', key: 'sun' } }, { players: ['b'], side: { name: 'Moon', key: 'moon' } }]), [
    ['a', 'Ada', 'Sun', 'sun', undefined, null], ['b', 'Bo', 'Moon', 'moon', undefined, null], ['c', 'Cy', undefined, undefined, true, null],
  ])
  s.minigame = { id: 'tank', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b', 'c'], crews: [{ id: 'k', driver: 'b', gunner: 'a' }, { id: 'l', driver: 'c', gunner: 'c' }] }
  const tanks = deskCastOf(s, [{ players: ['b', 'a'], score: 2, word: 'destroyed', tone: 'bad' }, { players: ['c'], score: 1 }]).rows
  assert.deepEqual(tanks.map((r) => [r.key, r.label, r.playerId, r.connected, r.side, r.out, r.score, r.tag?.text]), [
    ['b', 'Bo & Ada', 'b', true, undefined, undefined, 2, 'destroyed'], ['c', 'Cy', 'c', true, undefined, undefined, 1, undefined],
  ], 'the driver leads the row and lends it its colour, the number shows once')
  s.minigame = { id: 'bow', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b', 'c'] }
  s.grouping = 'teams'
  s.teams = [{ id: 't', name: 'Owls', color: '#0aa' }]
  s.players[0].teamId = 't'
  assert.deepEqual(cast([{ players: ['a'], score: 1 }]).map((r) => r.slice(0, 5)).sort(), [['a', 'Ada', 'Owls', '#0aa', undefined], ['b', 'Bo', undefined, undefined, undefined], ['c', 'Cy', undefined, undefined, undefined]])
})

test('desk cast: in a team match a row carries its team and colour, and a player outside the match is marked out', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true })
  s.minigame = { id: 'tug', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b'], startsAt: 1000, endsAt: 31000 }
  const red = { name: 'Red', color: '#e33' }
  const blue = { name: 'Blue', color: '#33e' }
  s.players.push({ id: 'd', name: 'Di', hue: 4, connected: true })
  assert.deepEqual(deskCastOf(s, [{ players: ['a'], score: 4, side: red }, { players: ['d'], score: 9, side: blue }, { players: ['b'], score: 6, side: red }]).rows.map((r) => r.key), ['b', 'a', 'd', 'c'], 'each side is one block, in score order inside it')
  s.players.pop()
  const rows = deskCastOf(s, [{ players: ['a'], score: 4, side: red }, { players: ['b'], score: 0, side: red, word: 'not pulling', tone: 'wait' }]).rows
  assert.deepEqual(rows.map((r) => [r.key, r.side, r.sideColor, r.out, r.tag?.text]), [['a', 'Red', '#e33', undefined, undefined], ['b', 'Red', '#e33', undefined, 'not pulling'], ['c', undefined, undefined, true, undefined]])
})
