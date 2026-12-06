import test from 'node:test'
import assert from 'node:assert/strict'
import { deskBandOf, deskBoardOf, deskCastOf, deskNowOf } from './desk.ts'
import { goOf, STALL_MS } from './go.ts'
import type { HostRow, State } from './protocol.ts'
import { room } from './fixtures.ts'
import { scoresLeft } from './wall.ts'



const armed = (s: State) => {
  s.round = { ...s.round, questionId: 'q', attemptId: 't', phase: 'ARMED', armedAt: 5000, played: true }
}
const leader = { playerId: 'a', name: 'Ada', at: 5100, deltaMs: 0 }

const ROWS: [string, (s: State) => void, boolean, { label: string; light: string; clock?: string | null; sub?: string }][] = [
  ['first run', () => {}, false, { label: 'Welcome', light: 'house', clock: null }],
  ['lobby', (s) => { s.arrival = { kind: 'lobby', id: 'l', testedPlayerIds: [] } }, false, { label: 'Lobby', light: 'house' }],
  ['arm delay', armed, false, { label: 'Standing by', light: 'standby', clock: 'Buzzers open' }],
  ['buzzers open', (s) => { armed(s); s.round.closesAt = 9000 }, true, { label: 'Open', light: 'open', clock: 'Buzzers close' }],
  ['judging', (s) => {
    armed(s)
    s.round.phase = 'LOCKED'
    s.round.order = [leader]
    s.round.judge = { until: 8000 }
  }, false, { label: 'Ada', light: 'spot', clock: 'The box calls Wrong', sub: 'Answering' }],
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
  }, false, { label: 'Hold', light: 'red', clock: null }],
  ['award', (s) => {
    s.round = { ...s.round, questionId: 'q', armedAt: 5000, award: { name: 'Ada', points: 200 } }
  }, false, { label: 'Correct', light: 'gold', sub: 'Ada +200' }],
  ['choice picking', (s) => {
    armed(s)
    s.round.kind = 'choice'
    s.round.choices = ['x', 'y']
    s.round.closesAt = 9000
    s.round.picks = { a: 1 }
  }, false, { label: 'Picking', light: 'clock', clock: 'Picking closes', sub: '1 of 1 picked' }],
  ['closest guessing', (s) => {
    armed(s)
    s.round.kind = 'closest'
    s.round.guessing = { closesAt: 9500 }
  }, false, { label: 'Guessing', light: 'clock', clock: 'Guessing closes', sub: '0 of 1 guessed' }],
  ['duel vote', (s) => { s.duel = { rule: 'vote', pool: [], missed: [] } }, false, { label: 'Duel vote', light: 'house' }],
  ['match playing', (s) => {
    s.minigame = { id: 'tug', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a'], startsAt: 1000, endsAt: 31000 }
  }, false, { label: 'Playing', light: 'standby', clock: 'Match ends' }],
  ['match countdown', (s) => {
    s.minigame = { id: 'bow', matchId: 'm', phase: 'countdown', options: { durationSec: 30, seed: 1 }, participants: ['a'], startsAt: 1000 }
  }, false, { label: 'Starting', light: 'standby', clock: 'Match starts' }],
]

for (const [name, set, open, want] of ROWS) {
  test(`desk board: ${name}`, () => {
    const s = room()
    set(s)
    const d = deskBoardOf(s, open)
    assert.equal(d.label, want.label)
    assert.equal(d.light, want.light)
    if (want.clock !== undefined) assert.equal(d.clock?.label ?? null, want.clock)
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

test('desk board: a minigame headline names its players, and its clock line is the one clock, saying what happens at zero', () => {
  const s = room()
  s.minigame = {
    id: 'sketch', matchId: 'm', phase: 'playing', options: { durationSec: 0, seed: 1 }, participants: ['a', 'b'],
    status: [
      { text: 'drawing', players: ['a'], role: 'headline' },
      { text: 'Turn 3 of 8' },
      { text: 'Turn ends', until: 9000, role: 'clock' },
    ],
  }
  const d = deskBoardOf(s, false)
  assert.equal(d.headline, 'Ada drawing')
  assert.deepEqual(d.clock, { until: 9000, label: 'Turn ends' })
  s.minigame.endsAt = 31000
  assert.deepEqual(deskBoardOf(s, false).clock, { until: 9000, label: 'Turn ends' }, 'the game\'s own clock line wins over the match clock')
})

test('desk board: a timed match with no clock line counts down to its end; a mode headline rides game status', () => {
  const s = room()
  s.minigame = { id: 'tug', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a'], endsAt: 31000, status: [{ text: 'Level', role: 'headline' }] }
  assert.deepEqual(deskBoardOf(s, false).clock, { until: 31000, label: 'Match ends' })
  assert.equal(deskBoardOf(s, false).headline, 'Level')
  delete s.minigame
  s.game.status = { label: 'Power open', tone: 'active', headline: 'Power open · correct buzz worth 250' }
  assert.equal(deskBoardOf(s, false).headline, 'Power open · correct buzz worth 250')
})

const band = (s: State) => {
  const board = deskBoardOf(s, true)
  return deskBandOf(s, board, false, deskNowOf(s, goOf(s, { open: true, now: 6000 }), board, 6000))
}

test('desk band: after Correct the board card names the verdict and leaves the points to the centre', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', armedAt: 5000, award: { name: 'Ada', playerId: 'a', points: 200 } }
  assert.deepEqual(band(s), { label: 'Correct', sub: '' })
})

test('desk band: a running match is titled by its game, with its phase and not the centre headline', () => {
  const s = room()
  s.minigame = { id: 'tug', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a'], endsAt: 31000, status: [{ text: 'Level', role: 'headline' }] }
  assert.deepEqual(band(s), { label: 'Tug of war', sub: 'Playing' })
})

test('desk band: a title card does not repeat the block the centre names', () => {
  const s = room()
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 3 }], at: 0, done: 0 }
  s.arrival = { kind: 'introduction', id: 'i', blockAt: 0, blockKey: '0:trivia' }
  assert.deepEqual(band(s), { label: 'Title card', sub: '' })
  assert.deepEqual(deskBandOf(s, deskBoardOf(s, true), true, { eyebrow: '', headline: '' }), { label: 'No board yet', sub: 'No TV has the board open' })
})

const third = (s: State) => {
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true })
  s.scores.c = 0
}
const nowOf = (s: State, at = 6000) => deskNowOf(s, goOf(s, { open: true, now: at }), deskBoardOf(s, true), at)
const tagOf = (s: State, id: string) => deskCastOf(s, null).rows.find((r) => r.key === id)?.tag

const waiting = (id: 'tug' | 'bow'): NonNullable<State['minigame']> =>
  ({ id, matchId: 'm', phase: 'ready', options: { durationSec: 30, seed: 1 }, participants: [], lobby: { teams: {}, volunteers: [], ready: [] } })

test('desk: a title card is named on a block at rest and in a waiting match, and Space opens the match', () => {
  const s = room()
  s.setlist = { blocks: [{ game: 'tug', options: {}, count: 1 }], at: 0, done: 0 }
  assert.equal(deskBoardOf(s, true).label, 'Title card')
  assert.deepEqual([nowOf(s).eyebrow, nowOf(s).headline], ['Now · the title card is up', 'Tug of war'])
  assert.equal(goOf(s, { open: true, now: 6000 }).primary?.label, 'Open match')
  s.minigame = waiting('tug')
  assert.equal(deskBoardOf(s, true).label, 'Title card')
  assert.deepEqual([nowOf(s).eyebrow, nowOf(s).headline], ['Now · the match waits to start', 'Title card · Tug of war'], 'the headline names what the room sees')
  assert.deepEqual(band(s), { label: 'Title card', sub: '' }, 'every title card is Title card on the band; the game stands in the headline here')
  s.autoplay.on = true
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true })
  s.scores = { a: 0, b: 200, c: 100 }
  s.players[1]!.connected = true
  s.minigame.lobby!.ready = ['b']
  const cast = deskCastOf(s, null)
  assert.equal(nowOf(s).headline, 'Title card · 1 of 3 ready')
  assert.deepEqual(band(s), { label: 'Title card', sub: 'Tug of war' })
  assert.deepEqual([cast.column, cast.rows.map((r) => [r.key, r.score, r.tag?.text])], ['ready', [['a', null, 'not ready'], ['b', null, 'ready'], ['c', null, 'not ready']]], 'while the room readies the rows stand in join order with no score')
  assert.equal(nowOf(s).then, 'Starting now takes Ada and Cy in as they are.', 'in the rows\' order')
  s.minigame.sides = [{ id: '0', name: 'Red', color: 'var(--id-2)', members: [{ id: 'a' }, { id: 'c' }] }, { id: '1', name: 'Blue', color: 'var(--id-3)', members: [{ id: 'b' }] }]
  assert.deepEqual(deskCastOf(s, null).rows.map((r) => [r.key, r.side, r.sideColor]), [['a', 'Red', 'var(--id-2)'], ['b', 'Blue', 'var(--id-3)'], ['c', 'Red', 'var(--id-2)']], 'before the start each row names its side, still in join order')
  s.autoplay.on = false
  assert.deepEqual(deskCastOf(s, null).rows.map((r) => [r.key, r.score]), [['b', 200], ['c', 100], ['a', 0]], 'a waiting match that asks no Ready keeps the score order')
})

test('desk: the scores beat is a wait named by its headline whose clock names what the board shows at zero, and Space holds the next step once it has run out', () => {
  const s = room()
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 2 }, { game: 'tug', options: {}, count: 1 }], at: 1, done: 0 }
  s.scores.a = 200
  s.scoresBeat = { id: 'beat', at: 10_000, game: 'trivia', gains: { a: 200 }, winners: [] }
  const end = 10_000 + scoresLeft(s.scoresBeat, 10_000)
  const card = (at: number) => deskNowOf(s, goOf(s, { open: true, now: at }), deskBoardOf(s, true, at), at)
  assert.deepEqual([deskBoardOf(s, true, 10_500).label, deskBoardOf(s, true, 10_500).clock], ['Scores', { until: end, label: 'Title card' }])
  assert.deepEqual([card(10_500).eyebrow, card(10_500).headline, card(10_500).then], ['Now · the scores are up', 'Scores after Trivia', ''], 'the rail already names the block that follows')
  const during = goOf(s, { open: true, now: 10_500 })
  assert.deepEqual([during.primary, during.also.map((step) => step.id)], [undefined, ['openMatch', 'skipBlock']], 'the next step waits in the row, so a stray Space cannot cut the scores')
  assert.equal(goOf(s, { open: true, now: end }).primary?.id, 'openMatch')
  assert.deepEqual([deskBoardOf(s, true, end).label, deskBoardOf(s, true, end).clock], ['Title card', null])
  assert.equal(card(end).eyebrow, 'Now · the title card is up')
  s.setlist = undefined
  assert.equal(deskBoardOf(s, true, 10_500).clock?.label, 'Standings', 'after a match opened by hand the standings come back')
})

test('desk now: under autoplay a waiting match says whether the box or Space starts it', () => {
  const s = room()
  s.autoplay.on = true
  s.minigame = waiting('bow')
  assert.equal(nowOf(s).sub, 'This match starts on Space, not by itself.')
  s.autoMatch = 'm'
  assert.equal(nowOf(s).sub, 'The box starts it once everyone is ready, or after a minute.')
  for (const p of s.players) p.connected = false
  assert.equal(nowOf(s).sub, 'The box cannot start it yet.', 'a start the box would be refused is not promised')
  s.autoplay.on = false
  assert.equal(nowOf(s).sub, '')
})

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
  s.round = { ...s.round, questionId: 'q', armedAt: 5000, award: { name: 'Ada', playerId: 'a', points: 200 }, order: [leader, { playerId: 'b', name: 'Bo', at: 5150, deltaMs: 50 }] }
  s.scores.a = 200
  s.desk = { undo: ['Correct · Ada +200'], boards: 1 }
  const n = nowOf(s)
  assert.equal(n.eyebrow, 'Done · correct')
  assert.equal(n.headline, 'Ada +200')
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
  s.round.award = { name: 'Ada', playerId: 'a', points: -200, penalty: true }
  const n = nowOf(s)
  assert.equal(n.headline, 'Ada −200')
  assert.deepEqual(n.facts.at(-1), { k: 'Still in', v: 'Cy' })
  assert.deepEqual(tagOf(s, 'a'), { text: 'out', kind: 'out' })
})

test('desk now: a choice question counts picks, and only the rows say who has not picked', () => {
  const s = room()
  third(s)
  armed(s)
  s.round.kind = 'choice'
  s.round.choices = ['x', 'y']
  s.round.closesAt = 9000
  s.round.picks = { a: 1 }
  const n = nowOf(s)
  assert.equal(n.headline, '1 of 2 picked')
  assert.equal(n.sub, '')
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
})

test('desk now: a start the server would refuse says why on the plate, and only the rows say who has no team', () => {
  const s = room()
  third(s)
  s.minigame = { id: 'ink', matchId: 'm', phase: 'ready', options: { durationSec: 30, seed: 1 }, participants: [], lobby: { teams: { a: 'sun' }, volunteers: [], ready: [] } }
  const n = nowOf(s)
  assert.equal(n.headline, 'Title card · 1 of 2 on a team')
  assert.equal(n.plate, 'Everyone needs a team first.')
  assert.equal(n.sub, '')
  assert.deepEqual(tagOf(s, 'c'), { text: 'no team', kind: 'wait' })
  const a = deskCastOf(s, null).rows.find((r) => r.key === 'a')
  assert.deepEqual([a?.side, a?.sideKey, a?.sideColor], [undefined, 'sun', undefined], 'the desk passes the lobby key on and builds no name or colour from it')
})

test('desk now: when the night is over the plate says why Space is off and the line under the steps keeps only Undo', () => {
  const s = room()
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 1 }], at: 1, done: 0, spentAt: 0 }
  const n = nowOf(s, 10_000_000)
  assert.equal(n.headline, 'Good night')
  assert.equal(n.plate, 'Ending a night is never one stray tap.')
  assert.equal(n.then, 'Z takes back a new night.')
})

test('desk now: a match block the server would refuse does not promise what Space does', () => {
  const s = room()
  s.setlist = { blocks: [{ game: 'tug', options: {}, count: 1 }], at: 0, done: 0 }
  armed(s)
  assert.equal(goOf(s, { open: true, now: 6000 }).primary?.refusal, 'not-idle')
  assert.equal(nowOf(s).sub, '')
  assert.equal(nowOf(s).plate, '', 'the plate falls back to the refusal text')
})

test('desk cast: a running match shows its own numbers and no places', () => {
  const s = room()
  s.scores = { a: 500, b: 100 }
  s.minigame = { id: 'bow', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b'], startsAt: 1000, endsAt: 31000 }
  const c = deskCastOf(s, [{ players: ['a'], score: 10, word: 'no shot yet', tone: 'wait' }, { players: ['b'], score: 40, word: 'Blue' }], 'points')
  assert.equal(c.column, 'points', 'the header is the game\'s own word for its number')
  assert.deepEqual(c.rows.map((r) => [r.key, r.score, r.place]), [['b', 40, null], ['a', 10, null]], 'ordered by the match number')
  assert.deepEqual(c.rows[1].tag, { text: 'no shot yet', kind: 'quiet' })
  assert.deepEqual(c.rows[0].tag, { text: 'Blue', kind: 'cold' })
  for (const [tone, kind] of [['done', 'done'], ['out', 'out']] as const) {
    assert.equal(deskCastOf(s, [{ players: ['a'], word: 'x', tone }]).rows.find((r) => r.key === 'a')?.tag?.kind, kind)
  }
  s.minigame.phase = 'countdown'
  const early = deskCastOf(s, [{ players: ['a'], word: 'no shot yet', tone: 'wait' }, { players: ['b'], word: 'Blue' }]).rows
  assert.deepEqual(early.map((r) => r.tag?.text), [undefined, 'Blue'], 'nobody is waited on before the match starts')
  s.minigame.phase = 'playing'
  const n = nowOf(s)
  assert.equal(n.eyebrow, 'Now · the match is running')
})

const teamNight = (s: State) => {
  s.players = [{ id: 'c', name: 'Cy', hue: 3, connected: true, teamId: 'sun' }, { id: 'a', name: 'Ada', hue: 1, connected: true, teamId: 'sun' }, { id: 'b', name: 'Bo', hue: 2, connected: true, teamId: 'moon' }]
  s.grouping = 'teams'
  s.teams = [{ id: 'sun', name: 'Sun', color: '#fa0' }, { id: 'moon', name: 'Moon', color: '#08f' }]
  s.scores = { sun: 300, moon: 100 }
}
const look = (s: State) => deskCastOf(s, null).rows.map((r) => [r.key, r.head ?? false, r.tag?.text, r.score, r.place])

test('desk cast: a team night stands one block per team, its head carrying the score and place, its members their own tags', () => {
  const s = room()
  teamNight(s)
  assert.deepEqual(look(s), [
    ['sun', true, undefined, 300, 1], ['c', false, undefined, null, null], ['a', false, undefined, null, null],
    ['moon', true, undefined, 100, 2], ['b', false, undefined, null, null],
  ])
  const ada = deskCastOf(s, null).rows.find((r) => r.key === 'a')
  assert.deepEqual([ada?.sideColor, ada?.side, ada?.playerId], ['#fa0', undefined, 'a'], 'a member is edged in the team colour and names no team')
  s.duel = { rule: 'host-pick', pool: [], missed: [], seated: ['a', 'b'] }
  assert.deepEqual(look(s).map((r) => r[2]), [undefined, 'watching', 'seated', undefined, 'seated'], 'the seated member is lit, not the first')
  delete s.duel
  armed(s)
  s.round.phase = 'LOCKED'
  s.round.order = [leader, { playerId: 'c', name: 'Cy', at: 5140, deltaMs: 40 }]
  assert.deepEqual(look(s).map((r) => r[2]), [undefined, 'buzzed +40 ms', 'answering', undefined, undefined])
  s.round = room().round
  s.minigame = { id: 'bow', matchId: 'm', phase: 'results', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b', 'c'], results: [{ playerId: 'a', place: 1, points: 200, shots: 0 }, { playerId: 'c', place: 2, points: 100, shots: 0 }] }
  const results = deskCastOf(s, null).rows
  assert.deepEqual(results.map((r) => [r.key, r.tag?.text, r.delta]), [['sun', undefined, undefined], ['c', '2nd', 100], ['a', '1st', 200], ['moon', undefined, undefined], ['b', undefined, undefined]])
  delete s.minigame
  s.arrival = { kind: 'lobby', id: 'l', testedPlayerIds: ['c'] }
  assert.deepEqual(look(s).map((r) => r[2]), [undefined, 'tested', 'not tested', undefined, 'not tested'], 'an untested member shows beside a tested one')
})

test('desk cast: while the room readies, team blocks stand in team order, since their scores are hidden', () => {
  const s = room()
  teamNight(s)
  s.scores = { sun: 100, moon: 300 }
  assert.deepEqual(deskCastOf(s, null).rows.filter((r) => r.head).map((r) => r.key), ['moon', 'sun'])
  s.autoplay.on = true
  s.minigame = waiting('bow')
  const c = deskCastOf(s, null)
  assert.equal(c.column, 'ready')
  assert.deepEqual(c.rows.filter((r) => r.head).map((r) => [r.key, r.score]), [['sun', null], ['moon', null]])
})

test('desk cast: on a team night a player with no team has a row after the blocks, and the count agrees', () => {
  const s = room()
  teamNight(s)
  s.players.push({ id: 'd', name: 'Di', hue: 4, connected: true })
  s.scores.d = 200
  const c = deskCastOf(s, null)
  assert.deepEqual(c.rows.map((r) => [r.key, r.score, r.place]), [['sun', 300, 1], ['c', null, null], ['a', null, null], ['moon', 100, 2], ['b', null, null], ['no-team', null, null], ['d', 200, null]], 'the teams are placed as the wall places them, and a player with no team has no place among them')
  assert.deepEqual(c.rows.filter((r) => r.head).map((r) => r.label), ['Sun', 'Moon', 'No team'], 'players with no team stand under a head of their own')
  s.grouping = 'solo'
  assert.equal(deskCastOf(s, null).rows.some((r) => r.head), false)
  s.grouping = 'teams'
  assert.equal(c.count, '4 of 4 here')
  assert.equal(c.rows.filter((r) => !r.head).length, 4)
})

test('desk cast: a team award puts the delta on the head and the tag on the member who scored', () => {
  const s = room()
  teamNight(s)
  s.round = { ...s.round, questionId: 'q', armedAt: 5000, award: { name: 'Ada', playerId: 'a', teamId: 'sun', points: 200 } }
  const rows = deskCastOf(s, null).rows
  assert.deepEqual(rows.filter((r) => r.delta !== undefined || r.tag).map((r) => [r.key, r.delta, r.tag?.text]), [['sun', 200, undefined], ['a', undefined, 'correct']])
})

test('desk cast: in teams mode a duel that waits for its pair keeps the blocks, and member rows can be picked', () => {
  const s = room()
  teamNight(s)
  s.duelRules = [{ id: 'host-pick', name: 'Host picks two', entry: 'none', resolve: 'host' }]
  s.duel = { rule: 'host-pick', pool: [], missed: [] }
  const rows = deskCastOf(s, null).rows
  assert.deepEqual(rows.map((r) => [r.key, r.playerId]), [['sun', null], ['c', 'c'], ['a', 'a'], ['moon', null], ['b', 'b']])
})

test('desk cast: a match with sides of its own stands its sides, not the night teams', () => {
  const s = room()
  teamNight(s)
  s.minigame = { id: 'tug', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b', 'c'], startsAt: 1000, endsAt: 31000 }
  const red = { name: 'Red', color: '#e33' }
  const rows = deskCastOf(s, [{ players: ['a'], score: 4, side: red }, { players: ['b'], score: 6, side: red }, { players: ['c'], score: 9, side: { name: 'Blue', color: '#33e' } }]).rows
  assert.deepEqual(rows.map((r) => [r.key, r.side, r.head]), [['b', 'Red', undefined], ['a', 'Red', undefined], ['c', 'Blue', undefined]])
})

test('desk now: a duel vote names the leading pair and lights who has not voted', () => {
  const s = room()
  third(s)
  s.players[1].connected = true
  s.duelRules = [{ id: 'vote', name: 'Room votes', entry: 'vote', resolve: 'votes' }]
  s.duel = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b'], in: true }, { playerId: 'b', votes: ['a'], in: true }], missed: [] }
  const n = nowOf(s)
  assert.equal(n.headline, 'Ada and Bo')
  assert.deepEqual(tagOf(s, 'a'), { text: '1 vote', kind: 'floor' })
  assert.deepEqual(tagOf(s, 'c'), { text: 'no vote yet', kind: 'wait' })
  assert.equal(deskCastOf(s, null).head, 'Room · votes')
  s.duel.pool = [{ playerId: 'a', votes: ['b'], in: true }, { playerId: 'b', votes: [], in: true }]
  assert.deepEqual(tagOf(s, 'a'), { text: '1 vote', kind: 'cold' }, 'a row holds one fact: the votes it has')
})

test('desk now: a duel that waits for its pair says what it lacks once, on the plate', () => {
  const s = room()
  third(s)
  s.players[1].connected = true
  s.duelRules = [{ id: 'vote', name: 'Room votes', entry: 'vote', resolve: 'votes' }, { id: 'vol', name: 'Volunteers', entry: 'volunteer', resolve: 'random' }, { id: 'pick', name: 'Host picks', entry: 'vote', resolve: 'host' }]
  s.duel = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b'], in: true }], missed: [] }
  let n = nowOf(s)
  assert.deepEqual([n.sub, n.plate], ['', 'No pair leads yet, or click two names.'])
  s.duel = { rule: 'vol', pool: [{ playerId: 'a', votes: [], in: true }], missed: [] }
  n = nowOf(s)
  assert.deepEqual([n.headline, n.sub, n.plate], ['1 of 3 in', '', 'Needs two volunteers, or click two names.'])
  s.duel.pool.push({ playerId: 'b', votes: [], in: true })
  assert.equal(nowOf(s).plate, 'Draw two, or click two names.')
  s.duel = { rule: 'pick', pool: [], missed: [] }
  assert.deepEqual([nowOf(s).sub, nowOf(s).plate], ['', 'Click two names in the room list.'])
})

test('desk cast: places are the shared places the wall and phones show, and nobody is placed before a score', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true }, { id: 'd', name: 'Di', hue: 4, connected: true })
  s.scores = { a: 200, b: 0, c: 0, d: 200 }
  const places = () => Object.fromEntries(deskCastOf(s, null).rows.map((r) => [r.key, r.place]))
  assert.deepEqual(places(), { a: 1, d: 1, b: 3, c: 3 }, 'a tie shares its place and the next place counts everyone above')
  s.scores = { a: 200, b: 100, c: -100, d: 0 }
  assert.deepEqual(places(), { a: 1, b: 2, d: 3, c: 4 })
  s.scores = { a: 0, b: 0, c: -100, d: 0 }
  assert.deepEqual(places(), { a: null, b: null, c: null, d: null }, 'places wait for a score above zero')
  assert.equal(deskCastOf(s, null).head, 'Room', 'and the head does not claim an order by score')
  s.scores = { a: 100, b: 0, c: -100, d: 0 }
  assert.equal(deskCastOf(s, null).head, 'Room · by score')
})

test('desk cast: after a choice reveal the players who picked the right option are marked', () => {
  const s = room()
  s.round = { ...s.round, kind: 'choice', choices: ['Mars', 'Jupiter'], picks: { a: 1, b: 0 }, correct: 1 }
  const tags = Object.fromEntries(deskCastOf(s, null).rows.map((r) => [r.key, r.tag]))
  assert.deepEqual(tags, { a: { text: 'correct', kind: 'gold' }, b: undefined })
})

test('desk cast: a match result is tagged by a place only when the game gives one; the points gained are the delta', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true }, { id: 'd', name: 'Di', hue: 4, connected: true })
  s.minigame = { id: 'tug', matchId: 'm', phase: 'results', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b', 'c', 'd'],
    results: [{ playerId: 'a', points: 100, shots: 0 }, { playerId: 'b', points: 300, shots: 0 }, { playerId: 'c', points: 100, shots: 0 }, { playerId: 'd', points: 0, shots: 0 }] }
  const rows = () => Object.fromEntries(deskCastOf(s, null).rows.map((r) => [r.key, [r.tag?.text, r.delta]]))
  assert.deepEqual(rows(), { b: [undefined, 300], a: [undefined, 100], c: [undefined, 100], d: [undefined, undefined] })
  s.minigame.results = [{ playerId: 'a', points: 0, shots: 0, place: 2 }, { playerId: 'b', points: 0, shots: 0, place: 1 }]
  assert.deepEqual(rows(), { b: ['1st', undefined], a: ['2nd', undefined], c: [undefined, undefined], d: [undefined, undefined] })
})

test('desk cast: the number column is headed by what its number is, and has no header when no row has a number', () => {
  const s = room()
  assert.equal(deskCastOf(s, null).column, 'score')
  s.minigame = { id: 'ink', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b'] }
  assert.equal(deskCastOf(s, [{ players: ['a', 'b'], word: 'guessing', side: { name: 'Sun', key: 'sun' } }]).column, '')
  s.minigame.id = 'poker'
  assert.equal(deskCastOf(s, [{ players: ['a'], score: 1500 }, { players: ['b'], score: 1500 }], 'chips').column, 'chips')
  s.players = []
  delete s.minigame
  assert.equal(deskCastOf(s, null).column, '')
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
  const cast = (rows: HostRow[]) => deskCastOf(s, rows).rows.map((r) => [r.key, r.label, r.side, r.sideColor ?? r.sideKey, r.outside, r.score])
  s.minigame = { id: 'ink', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b'], lobby: { teams: { a: 'sun', b: 'moon' }, volunteers: [], ready: [] } }
  assert.deepEqual(cast([{ players: ['a'], side: { name: 'Sun', key: 'sun' } }, { players: ['b'], side: { name: 'Moon', key: 'moon' } }]), [
    ['a', 'Ada', 'Sun', 'sun', undefined, null], ['b', 'Bo', 'Moon', 'moon', undefined, null], ['c', 'Cy', undefined, undefined, true, null],
  ])
  s.minigame = { id: 'tank', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b', 'c'], crews: [{ id: 'k', driver: 'b', gunner: 'a' }, { id: 'l', driver: 'c', gunner: 'c' }] }
  const tanks = deskCastOf(s, [{ players: ['b', 'a'], score: 2, word: 'destroyed', tone: 'out' }, { players: ['c'], score: 1 }]).rows
  assert.deepEqual(tanks.map((r) => [r.key, r.label, r.playerId, r.connected, r.side, r.outside, r.score, r.tag?.text]), [
    ['b', 'Bo & Ada', 'b', true, undefined, undefined, 2, 'destroyed'], ['c', 'Cy', 'c', true, undefined, undefined, 1, undefined],
  ], 'the driver leads the row and lends it its colour, the number shows once')
  s.minigame = { id: 'bow', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b', 'c'] }
  s.grouping = 'teams'
  s.teams = [{ id: 't', name: 'Owls', color: '#0aa' }]
  s.players[0].teamId = 't'
  assert.deepEqual(cast([{ players: ['a'], score: 1 }]), [
    ['t', 'Owls', undefined, '#0aa', undefined, null], ['a', 'Ada', undefined, '#0aa', undefined, 1], ['no-team', 'No team', undefined, undefined, undefined, null], ['b', 'Bo', undefined, undefined, undefined, null], ['c', 'Cy', undefined, undefined, undefined, null],
  ], 'a match with no sides of its own keeps the night blocks, with match numbers on member rows')
})

test('desk cast: the blocks follow the host rows\' order, and a side\'s done word marks only its own rows', () => {
  const s = room()
  s.players[1]!.connected = true
  s.minigame = { id: 'ink', matchId: 'm', phase: 'playing', options: { durationSec: 30, seed: 1 }, participants: ['a', 'b'] }
  const rows = deskCastOf(s, [{ players: ['b'], word: 'voted', tone: 'done', side: { name: 'Moon', key: 'moon' } }, { players: ['a'], side: { name: 'Sun', key: 'sun' } }]).rows
  assert.deepEqual(rows.map((r) => [r.key, r.tag]), [['b', { text: 'voted', kind: 'done' }], ['a', undefined]])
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
  assert.deepEqual(rows.map((r) => [r.key, r.side, r.sideColor, r.outside, r.tag?.text]), [['a', 'Red', '#e33', undefined, undefined], ['b', 'Red', '#e33', undefined, 'not pulling'], ['c', undefined, undefined, true, undefined]])
})

test('desk cast: the award names its player by id, so two players with one name keep their own tag, delta and card', () => {
  const s = room()
  s.players = [{ id: 'a', name: 'Player', hue: 1, connected: true }, { id: 'b', name: 'Player', hue: 2, connected: true }]
  s.scores = { a: 0, b: 200 }
  s.round = { ...s.round, questionId: 'q', armedAt: 5000, award: { name: 'Player', playerId: 'b', points: 200 } }
  const rows = deskCastOf(s, null).rows
  assert.deepEqual(rows.map((r) => [r.key, r.tag?.text, r.delta]), [['b', 'correct', 200], ['a', undefined, undefined]])
  delete s.round.award!.playerId
  assert.deepEqual(deskCastOf(s, null).rows.map((r) => [r.key, r.tag?.text, r.delta]), [['b', undefined, undefined], ['a', undefined, undefined]], 'an award saved without an id names nobody')
})
