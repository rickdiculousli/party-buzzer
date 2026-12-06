import test from 'node:test'
import assert from 'node:assert/strict'
import { blockGains, matchWinners, milestones, milestonesAt, nightKeepsake, nightStart, recapCards, setlistSpent, type RecapCard } from './recap.ts'
import type { Night, NightFact, State } from './protocol.ts'
import { newState } from '../server/state.ts'

type Roster = Pick<State, 'players' | 'teams' | 'grouping' | 'scores'>

const NAMES: Record<string, string> = { a: 'Ada', b: 'Bo', c: 'Cy', d: 'Dee', e: 'Eve', f: 'Fay' }
const roster = (ids = ['a', 'b', 'c'], scores: Record<string, number> = {}): Roster => ({
  players: ids.map((id) => ({ id, name: NAMES[id]!, hue: 1, connected: true })),
  teams: [],
  grouping: 'solo',
  scores,
})

type V = { q: string; key: string; hit?: boolean; ms?: number; margin?: number; source?: 'buzz' | 'choice' }
const verdict = ({ q, key, hit = true, ms, margin, source = 'buzz' }: V): NightFact => ({
  kind: 'verdict', at: 0, questionId: q, playerId: key, key, name: NAMES[key] ?? key,
  points: hit ? 100 : -100, hit, source, reactionMs: ms, marginMs: margin,
})
const standings = (keys: string[], at: { questionId?: string; matchId?: string } = {}): NightFact => ({
  kind: 'standings', at: 0, ...at, order: keys.map((key, i) => ({ key, score: 1000 - i * 100 })),
})
const night = (...facts: NightFact[]): Night => ({ facts })
const card = (cards: RecapCard[], id: string) => cards.find((c) => c.id === id)

test('fastest buzz counts misses too, carries its margin, and joins a tie', () => {
  const r = roster()
  const cards = recapCards(night(
    verdict({ q: '1', key: 'a', ms: 300, margin: 50 }),
    verdict({ q: '2', key: 'b', hit: false, ms: 120, margin: 80 }),
    verdict({ q: '3', key: 'c', ms: 200 }),
  ), r)
  assert.deepEqual(card(cards, 'fastest'), { id: 'fastest', title: 'Fastest buzz', name: 'Bo', detail: '120 ms · 80 ms ahead' })
  const tied = recapCards(night(verdict({ q: '1', key: 'a', ms: 90 }), verdict({ q: '2', key: 'c', ms: 90 })), r)
  assert.deepEqual(card(tied, 'fastest'), { id: 'fastest', title: 'Fastest buzz', name: 'Ada & Cy', detail: '90 ms' })
})

test('choice verdicts have no reaction to be fastest with', () => {
  assert.equal(card(recapCards(night(verdict({ q: '1', key: 'a', source: 'choice' })), roster()), 'fastest'), undefined)
})

test('longest streak: someone else answering breaks a run, minigame facts do not', () => {
  const r = roster()
  const minigame: NightFact = { kind: 'minigame', at: 0, id: 'bow', matchId: 'm', results: [{ playerId: 'b', key: 'b', name: 'Bo', points: 10 }] }
  const cards = recapCards(night(
    verdict({ q: '1', key: 'a' }), verdict({ q: '2', key: 'a' }), minigame, verdict({ q: '3', key: 'a' }),
    verdict({ q: '4', key: 'b' }),
    verdict({ q: '5', key: 'a' }), verdict({ q: '6', key: 'a' }),
  ), r)
  assert.equal(card(cards, 'streak')?.name, 'Ada')
  assert.equal(card(cards, 'streak')?.detail, '3 in a row')
  const broken = recapCards(night(verdict({ q: '1', key: 'a' }), verdict({ q: '2', key: 'b' }), verdict({ q: '3', key: 'a' })), r)
  assert.equal(card(broken, 'streak'), undefined, 'no run of two')
})

test('a miss then another player\'s hit breaks the misser\'s run', () => {
  const cards = recapCards(night(
    verdict({ q: '1', key: 'a' }), verdict({ q: '2', key: 'a', hit: false }), verdict({ q: '2', key: 'b' }), verdict({ q: '3', key: 'a' }),
  ), roster())
  assert.equal(card(cards, 'streak'), undefined)
})

test('most first buzzes needs two, counts the first buzz verdict per question, and joins a tie', () => {
  const r = roster()
  const cards = recapCards(night(
    verdict({ q: '1', key: 'a', hit: false }), verdict({ q: '1', key: 'b' }),
    verdict({ q: '2', key: 'a' }),
    verdict({ q: '3', key: 'b' }), verdict({ q: '4', key: 'b' }),
  ), r)
  assert.deepEqual(card(cards, 'first-buzzes'), { id: 'first-buzzes', title: 'Most first buzzes', name: 'Ada & Bo', detail: 'first to buzz 2 times' })
  assert.equal(card(recapCards(night(verdict({ q: '1', key: 'a' }), verdict({ q: '2', key: 'b' })), r), 'first-buzzes'), undefined)
})

test('comeback: bottom half to the podium, once per key, four keys or more, ranks shared on a tie', () => {
  const r = roster(['a', 'b', 'c', 'd', 'e', 'f'])
  const facts = night(
    standings(['a', 'b', 'c', 'd', 'e', 'f']),
    standings(['a', 'b', 'f', 'c', 'd', 'e'], { questionId: 'q1' }),
    standings(['f', 'a', 'b', 'c', 'd', 'e'], { questionId: 'q2' }),
  )
  const found = milestones(facts, r).filter((m) => m.kind === 'comeback')
  assert.deepEqual(found.map((m) => m.text), ['Comeback: Fay, 6th to 3rd'])
  assert.equal(found[0]!.questionId, 'q1')
  assert.deepEqual(card(recapCards(facts, r), 'comeback-f'), { id: 'comeback-f', title: 'Comeback', name: 'Fay', detail: '6th to 1st' })
  const small = roster(['a', 'b', 'c'])
  assert.deepEqual(milestones(night(standings(['a', 'b', 'c']), standings(['c', 'a', 'b'])), small).filter((m) => m.kind === 'comeback'), [])
  const four = roster(['a', 'b', 'c', 'd'])
  const level = (scores: number[], at?: { questionId: string }): NightFact => ({
    kind: 'standings', at: 0, ...at, order: ['a', 'b', 'c', 'd'].map((key, i) => ({ key, score: scores[i]! })).sort((x, y) => y.score - x.score),
  })
  const noClimb = night(level([0, 0, 0, 0]), level([100, 0, 0, 0], { questionId: 'q1' }), level([100, 200, 0, 0], { questionId: 'q2' }), level([100, 200, 50, 0], { questionId: 'q3' }))
  assert.deepEqual(milestones(noClimb, four).filter((m) => m.kind === 'comeback'), [], 'Cy stays 3rd: a shared 3rd becoming an outright 3rd is not the podium')
  const climb = night(level([0, 0, 0, 0]), level([100, 200, 0, 0], { questionId: 'q1' }), level([100, 200, 0, 300], { questionId: 'q2' }))
  assert.deepEqual(milestones(climb, four).filter((m) => m.kind === 'comeback').map((m) => m.text), ['Comeback: Dee, 3rd to 1st'])
})

test('a teams night labels teams and groups minigame results by team', () => {
  const r: Roster = {
    grouping: 'teams',
    players: [
      { id: 'a', name: 'Ada', teamId: 'red', hue: 1, connected: true },
      { id: 'b', name: 'Bo', teamId: 'red', hue: 1, connected: true },
      { id: 'c', name: 'Cy', teamId: 'blue', hue: 1, connected: true },
    ],
    teams: [{ id: 'red', name: 'Reds', color: '#f00' }, { id: 'blue', name: 'Blues', color: '#00f' }],
    scores: { red: 300, blue: 500 },
  }
  const mini: NightFact = {
    kind: 'minigame', at: 0, id: 'ink', matchId: 'm1',
    results: [
      { playerId: 'a', key: 'red', name: 'Ada', points: 30 },
      { playerId: 'b', key: 'red', name: 'Bo', points: 40 },
      { playerId: 'c', key: 'blue', name: 'Cy', points: 60 },
    ],
  }
  const cards = recapCards(night(mini), r)
  assert.deepEqual(card(cards, 'minigame-m1'), { id: 'minigame-m1', title: 'Phantom Ink', name: 'Reds', detail: '70 points' })
  assert.deepEqual(card(cards, 'closest'), { id: 'closest', title: 'Closest finish', name: 'Blues over Reds', detail: 'by 200 points' })
  const lead = milestones(night(verdict({ q: '1', key: 'red' })), r)
  assert.equal(lead[0]!.text, 'First correct: Reds')
})

test('a minigame result with place only names the first place', () => {
  const mini: NightFact = {
    kind: 'minigame', at: 0, id: 'sketch', matchId: 'm2',
    results: [
      { playerId: 'a', key: 'a', name: 'Ada', points: 0, place: 2 },
      { playerId: 'b', key: 'b', name: 'Bo', points: 0, place: 1 },
    ],
  }
  assert.deepEqual(card(recapCards(night(mini), roster()), 'minigame-m2'), { id: 'minigame-m2', title: 'Sketch', name: 'Bo', detail: '1st place' })
  assert.equal(card(recapCards(night({ ...mini, results: [] } as NightFact), roster()), 'minigame-m2'), undefined)
})

test('closest finish names a tie, and needs two keys', () => {
  assert.deepEqual(card(recapCards(night(), roster(['a', 'b'], { a: 400, b: 400 })), 'closest'), {
    id: 'closest', title: 'Closest finish', name: 'Ada & Bo', detail: 'tied at 400',
  })
  assert.equal(card(recapCards(night(), roster(['a'])), 'closest'), undefined)
})

test('closest finish names every key tied at its margin, and past three says how many more', () => {
  const five = ['a', 'b', 'c', 'd', 'e']
  const name = (scores: Record<string, number>, ids = five) => card(recapCards(night(), roster(ids, scores)), 'closest')?.name
  assert.equal(name({ a: 400, b: 400, c: 400, d: 100 }), 'Ada, Bo & Cy')
  assert.equal(name({ a: 400, b: 400, c: 400, d: 400, e: 100 }), 'Ada, Bo & 2 more')
  assert.equal(name({ a: 500, b: 400, c: 400, d: 100 }), 'Ada over Bo & Cy')
  assert.equal(name({ a: 500, b: 400, c: 400, d: 400, e: 400 }), 'Ada over Bo, Cy & 2 more')
})

test('a match nobody scored in gets no card, and a match card is titled with the game', () => {
  const bow = (points: number[]): NightFact => ({
    kind: 'minigame', at: 0, id: 'bow', matchId: 'b1',
    results: points.map((p, i) => ({ playerId: 'abc'[i]!, key: 'abc'[i]!, name: NAMES['abc'[i]!]!, points: p })),
  })
  assert.equal(card(recapCards(night(bow([0, 0, 0])), roster()), 'minigame-b1'), undefined)
  assert.deepEqual(card(recapCards(night(bow([0, 30, 0])), roster()), 'minigame-b1'), { id: 'minigame-b1', title: 'Bow', name: 'Bo', detail: '30 points' })
  const tug: NightFact = { kind: 'minigame', at: 0, id: 'tug', matchId: 't1', results: [{ playerId: 'a', key: 'a', name: 'Ada', points: 700 }] }
  assert.equal(card(recapCards(night(tug), roster()), 'minigame-t1')?.title, 'Tug of war')
})

test('milestonesAt ranks a question\'s milestones, leader over streak, and has none elsewhere', () => {
  const r = roster()
  const facts = night(
    verdict({ q: '1', key: 'a' }), standings(['a', 'b', 'c'], { questionId: '1' }),
    verdict({ q: '2', key: 'b' }), standings(['b', 'a', 'c'], { questionId: '2' }),
    verdict({ q: '3', key: 'a' }), verdict({ q: '4', key: 'a' }),
    verdict({ q: '5', key: 'a' }), standings(['a', 'b', 'c'], { questionId: '5' }),
  )
  const top = (at: { questionId?: string }) => milestonesAt(facts, r, at)[0]?.text ?? null
  assert.equal(top({ questionId: '1' }), 'First correct: Ada')
  assert.equal(top({ questionId: '2' }), 'New leader: Bo')
  assert.equal(top({ questionId: '4' }), null)
  assert.equal(top({ questionId: '5' }), 'New leader: Ada', 'leader outranks the three in a row on the same question')
  assert.equal(milestones(facts, r).find((m) => m.kind === 'streak')?.text, 'Three in a row: Ada')
  assert.equal(top({}), null)
})

test('a tie for first is not a new leader, and a leader returns only after a unique top changes', () => {
  const tie: NightFact = { kind: 'standings', at: 0, questionId: '2', order: [{ key: 'b', score: 100 }, { key: 'a', score: 100 }] }
  const facts = night(standings(['a', 'b']), tie)
  assert.deepEqual(milestones(facts, roster(['a', 'b'])), [])
})

test('a new leader is called when the lead changes hands above zero, and not again while they keep it', () => {
  const at = (q: string, a: number, b: number): NightFact => ({
    kind: 'standings', at: 0, questionId: q, order: [{ key: 'a', score: a }, { key: 'b', score: b }].sort((x, y) => y.score - x.score),
  })
  const called = (...facts: NightFact[]) => milestones(night(...facts), roster(['a', 'b'])).map((m) => [m.questionId, m.text])
  assert.deepEqual(called(at('0', 0, 0), at('1', 100, 0), at('2', -100, 0), at('3', -100, 200), at('4', -100, 300)), [
    ['1', 'New leader: Ada'],
    ['3', 'New leader: Bo'],
  ], 'Bo at zero after Ada’s miss leads nobody; Bo is called once above zero, and scoring again is no news')
  assert.deepEqual(called(at('0', 0, 0), at('1', -100, 0), at('2', -100, -200)), [], 'nobody above zero: no leader, no call')
  assert.deepEqual(called(at('0', 0, 0), at('1', 100, 0), at('2', -100, 0), at('3', 300, 0)), [['1', 'New leader: Ada']], 'Ada takes back a lead nobody else held: no news')
  assert.deepEqual(called(at('0', 0, 0), at('1', 100, 0), at('2', 100, 200), at('3', 300, 200), at('4', 300, 600)), [
    ['1', 'New leader: Ada'],
    ['2', 'New leader: Bo'],
    ['3', 'New leader: Ada'],
    ['4', 'New leader: Bo'],
  ])
})

test('no card ever names a miss, the slowest or the lowest', () => {
  const cards = recapCards(night(
    verdict({ q: '1', key: 'a', hit: false, ms: 900, margin: 5 }),
    verdict({ q: '2', key: 'b', ms: 100 }),
  ), roster(['a', 'b'], { a: -100, b: 100 }))
  const text = JSON.stringify(cards).toLowerCase()
  for (const word of ['slowest', 'wrong', 'fewest', 'lowest', 'last']) assert.ok(!text.includes(word), word)
  assert.ok(!cards.some((c) => c.name === 'Ada' && c.id !== 'closest'))
})

test('the keepsake carries the standings, the cards and the facts', () => {
  const state = newState()
  state.players = [{ id: 'a', name: 'Ada', hue: 1, connected: true }, { id: 'b', name: 'Bo', hue: 1, connected: true }]
  state.scores = { a: 100, b: 300 }
  state.night = night(verdict({ q: '1', key: 'b', ms: 150 }))
  const k = nightKeepsake(state, '2026-10-14')
  assert.equal(k.version, 1)
  assert.equal(k.date, '2026-10-14')
  assert.deepEqual(k.standings, [{ key: 'b', label: 'Bo', score: 300, place: 1 }, { key: 'a', label: 'Ada', score: 100, place: 2 }])
  state.scores = { a: 300, b: 300 }
  assert.deepEqual(nightKeepsake(state, '2026-10-14').standings.map((r) => r.place), [1, 1], 'a tie shares its place on the recap')
  assert.deepEqual(k.players[0], { id: 'a', name: 'Ada', teamId: undefined })
  assert.equal(k.facts.length, 1)
  assert.ok(k.cards.some((c) => c.id === 'fastest'))
})

test('setlistSpent holds once every block has been played, and never with no blocks', () => {
  const block = { game: 'trivia', options: {}, count: 1 }
  assert.equal(setlistSpent({}), false)
  assert.equal(setlistSpent({ setlist: { blocks: [], at: 0, done: 0 } }), false)
  assert.equal(setlistSpent({ setlist: { blocks: [block], at: 0, done: 0 } }), false)
  assert.equal(setlistSpent({ setlist: { blocks: [block], at: 1, done: 0 } }), true)
})

test('the first correct outranks the leader it makes in the same question', () => {
  const r = roster()
  const facts = night(
    { kind: 'standings', at: 0, order: [{ key: 'a', score: 0 }, { key: 'b', score: 0 }] },
    verdict({ q: 'q1', key: 'b', ms: 300 }),
    { kind: 'standings', at: 0, questionId: 'q1', order: [{ key: 'b', score: 100 }, { key: 'a', score: 0 }] },
  )
  assert.equal(milestonesAt(facts, r, { questionId: 'q1' })[0]?.text, 'First correct: Bo')
})

test('a player who left is still named from the facts, and a tie at nothing makes no closest finish', () => {
  const r = roster(['a', 'b'])
  const facts = night(verdict({ q: 'q1', key: 'c', ms: 120, margin: 20 }), verdict({ q: 'q2', key: 'c', ms: 400 }), verdict({ q: 'q3', key: 'c' }))
  assert.deepEqual(card(recapCards(facts, r), 'fastest'), { id: 'fastest', title: 'Fastest buzz', name: 'Cy', detail: '120 ms · 20 ms ahead' })
  assert.equal(card(recapCards(facts, r), 'streak')?.name, 'Cy')
  assert.equal(card(recapCards(facts, r), 'closest'), undefined)
  assert.equal(card(recapCards(facts, roster(['a', 'b'], { a: 50, b: 50 })), 'closest')?.detail, 'tied at 50')
})

test('nightStart is the first fact, so a party past midnight keeps its evening', () => {
  assert.equal(nightStart(undefined), undefined)
  assert.equal(nightStart(night()), undefined)
  assert.equal(nightStart(night({ ...verdict({ q: 'q1', key: 'a' }), at: 42 })), 42)
})

test('a quiz block gains its own verdicts by standings key, and a replay counts only the latest play', () => {
  const v = (key: string, points: number, block?: number): NightFact =>
    ({ kind: 'verdict', at: 0, questionId: `${key}${points}`, block, playerId: key, key, name: NAMES[key]!, points, hit: points > 0, source: 'buzz' })
  const facts = night(
    v('a', 100, 0), v('b', -100, 0), standings(['a', 'b']), v('a', 200, 0), v('c', 100, 0), v('c', -100, 0),
    v('a', 500, 1),
    v('b', 300, 0),
  )
  assert.deepEqual(blockGains(night(...facts.facts.slice(0, 6)), { block: 0 }), { a: 300, b: -100 }, 'a zero sum is left out')
  assert.deepEqual(blockGains(facts, { block: 0 }), { b: 300 }, 'block 0 played again after block 1')
  assert.deepEqual(blockGains(facts, { block: 1 }), {})
  assert.deepEqual(blockGains(undefined, { block: 0 }), {})
})

test('a match gains its own results summed by key, and its winners are place 1, else the top scorers above 0', () => {
  const match = (matchId: string, results: [string, string, number, number?][]): NightFact => ({
    kind: 'minigame', at: 0, id: 'tug', matchId, block: 0,
    results: results.map(([playerId, key, points, place]) => ({ playerId, key, name: NAMES[playerId]!, points, place })),
  })
  const teams: Roster = { ...roster(['a', 'b', 'c']), grouping: 'teams', teams: [{ id: 'T', name: 'Owls', color: 'gold' }] }
  const facts = night(
    match('m1', [['a', 'T', 100], ['b', 'T', 100], ['c', 'c', 0]]),
    match('m2', [['a', 'a', 0, 2], ['b', 'b', 0, 1]]),
    match('m3', [['a', 'a', 0], ['b', 'b', 0]]),
  )
  assert.deepEqual(blockGains(facts, { matchId: 'm1' }), { T: 200 })
  assert.deepEqual(matchWinners(facts, teams, 'm1'), [{ key: 'T', name: 'Owls' }])
  assert.deepEqual(blockGains(facts, { matchId: 'm2' }), {})
  assert.deepEqual(matchWinners(facts, roster(), 'm2'), [{ key: 'b', name: 'Bo' }])
  assert.deepEqual(matchWinners(facts, roster(), 'm3'), [], 'nobody scored, nobody won')
  assert.deepEqual(matchWinners(facts, roster(), 'gone'), [])
})
