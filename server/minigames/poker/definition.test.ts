import test from 'node:test'
import assert from 'node:assert/strict'
import { poker } from './definition.ts'
import { act, createTable, legal, stepTable } from './table.ts'
import type { PokerWorld } from './types.ts'

const clock = (worldMs: number) => 1_000 + worldMs
const lobby = { teams: {}, volunteers: [], ready: [] }
const OPTS = { durationSec: 40, seed: 3, stack: 1500, bigBlind: 20, levelMin: 10, shotSec: 30 }
const TABLE = { stack: 1500, bigBlind: 20, levelMin: 10, shotSec: 30 }
const start = (players = ['a', 'b', 'c']) => createTable(3, players, TABLE, 7)
const untilBet = (w: PokerWorld) => { for (let i = 0; i < 2_000 && w.phase.at !== 'bet'; i++) poker.step(w) }
const actorId = (w: PokerWorld) => w.seats[w.actor!].player

test('hole cards are private', () => {
  const w = start()
  const holeOf = (id: string) => w.seats.find((seat) => seat.player === id)!.hole!
  const shows = (frame: object | null, id: string) => holeOf(id).every((card) => JSON.stringify(frame).includes(`"${card}"`))
  for (const id of ['a', 'b', 'c']) {
    assert.equal(shows(poker.boardFrame(w, clock), id), false, `board shows ${id}`)
    for (const other of ['a', 'b', 'c']) {
      assert.equal(shows(poker.playerFrame(w, other, clock), id), other === id, `${other} sees ${id}`)
    }
  }
  const late = poker.playerFrame(w, 'zed', clock) as { seats: unknown[]; hole: unknown; legal: unknown }
  assert.deepEqual([late.seats.length, late.hole, late.legal], [3, null, null], 'a player without a seat watches the table')
})

test('malformed raise amounts are dropped or refused', () => {
  const w = start()
  untilBet(w)
  const id = actorId(w)
  for (const to of [NaN, Infinity, '100']) assert.equal(poker.classify({ kind: 'raise', to, at: 1 }), null)
  assert.equal(poker.classify({ kind: 'raise', to: 100, at: 1 }), 'discrete')
  assert.equal(poker.classify({ kind: 'dance', at: 1 }), null)
  assert.deepEqual(poker.apply(w, id, { kind: 'raise', to: -5, at: 1 }), { status: 'refused', reason: 'invalid' })
  assert.deepEqual(poker.apply(w, id, { kind: 'raise', to: 12.5, at: 1 }), { status: 'refused', reason: 'invalid' })
  assert.deepEqual(poker.apply(w, id, { kind: 'raise', to: 30, at: 1 }), { status: 'refused', reason: 'not-allowed' })
  assert.deepEqual(poker.apply(w, id, { kind: 'raise', to: 99_999, at: 1 }), { status: 'refused', reason: 'not-allowed' })
  assert.deepEqual(poker.apply(w, id, { kind: 'raise', to: legal(w, id)!.minTo, at: 1 }), { status: 'accepted' })
})

test('a fold keeps only a well-formed flick', () => {
  const w = start()
  untilBet(w)
  poker.apply(w, actorId(w), { kind: 'fold', flick: { dx: NaN, dy: -1, speed: 2 }, at: 1 })
  assert.equal(w.feed.at(-1)?.flick, undefined)
  poker.apply(w, actorId(w), { kind: 'fold', flick: { dx: 3, dy: -4, speed: 2 }, at: 1 })
  const folds = w.feed.filter((entry) => entry.kind === 'fold')
  assert.deepEqual(folds.at(-1)?.flick, { dx: 0.6, dy: -0.8, speed: 1 })
})

test('reactions: a busted player may react; a second within 3 s is too-soon', () => {
  const w = start()
  w.seats[0].out = true
  const id = w.seats[0].player
  assert.deepEqual(poker.apply(w, id, { kind: 'react', react: 'wow', at: 1 }), { status: 'accepted' })
  assert.deepEqual(poker.apply(w, id, { kind: 'react', react: 'ouch', at: 1 }), { status: 'refused', reason: 'too-soon' })
  assert.deepEqual(poker.apply(w, id, { kind: 'react', react: 'boo', at: 1 }), { status: 'refused', reason: 'invalid' })
  for (let i = 0; i < 60; i++) stepTable(w)
  assert.deepEqual(poker.apply(w, id, { kind: 'react', react: 'ouch', at: 1 }), { status: 'accepted' })
  assert.deepEqual(w.reactions.map((r) => r.kind), ['wow', 'ouch'])
})

function allInHeadsUp(holes: Record<string, [string, string]>, board: string[]) {
  const w = start(['a', 'b'])
  for (const seat of w.seats) seat.hole = holes[seat.player]
  w.deck = board
  untilBet(w)
  while (w.phase.at === 'bet') act(w, actorId(w), { kind: 'allIn' })
  for (let i = 0; i < 10_000 && w.phase.at !== 'showdown'; i++) poker.step(w)
  return w
}

test('results give places and night points to champion and runner-up', () => {
  const w = allInHeadsUp({ a: ['Ah', 'As'], b: ['7c', '2d'] }, ['4s', '9h', 'Td', 'Jc', 'Kd'])
  for (let i = 0; i < 10_000 && !poker.finished!(w); i++) poker.step(w)
  assert.ok(poker.finished!(w))
  const results = poker.results(w)
  assert.deepEqual(results.map((row) => [row.playerId, row.points, row.shots, row.place]).sort(), [['a', 200, 0, 1], ['b', 100, 0, 2]])
})

test('a chopped all-in pot busts no one and the match goes on', () => {
  const w = allInHeadsUp({ a: ['Jd', '2d'], b: ['8h', 'Jh'] }, ['Kc', 'Tc', '4h', '4s', 'Th'])
  assert.deepEqual([...w.showdown![0].winners].sort(), ['a', 'b'])
  assert.deepEqual(w.seats.map((seat) => seat.stack), [1500, 1500])
  for (let i = 0; i < 10_000 && w.handNo === 1; i++) poker.step(w)
  assert.equal(poker.finished!(w), false)
  assert.deepEqual(w.busted, [])
  assert.deepEqual(poker.results(w).map((row) => row.place), [1, 1])
})

test('a room of one cannot start', () => {
  assert.equal(poker.startable!(lobby, ['a']), 'too-few-players')
  assert.equal(poker.startable!(lobby, ['a', 'b']), null)
})

test('host lines name the hand, the blinds with the next level, and the seats left', () => {
  const w = start()
  const lines = poker.hostStatus!(w, clock)
  const rest = lines.filter((line) => line.role !== 'headline')
  assert.deepEqual(rest.map((line) => line.text), ['Hand 1', 'Blinds 10 / 20, rising', '3 seats left'])
  assert.equal(rest[1].until, clock(10 * 60_000))
  assert.equal(rest[1].role, undefined, 'the match does not end on the blinds, so they are a line of the card and not the desk\'s countdown')
})

test('the deck is secret: the match seed alone does not decide the cards', () => {
  const holes = (w: PokerWorld) => w.seats.map((seat) => seat.hole!.join()).join('|')
  const create = () => poker.create(3, ['a', 'b', 'c'], OPTS, lobby).world as PokerWorld
  const deals = new Set(Array.from({ length: 4 }, () => holes(create())))
  assert.ok(deals.size > 1, 'same seed dealt the same cards every time')
  const w = create()
  const saved = poker.checkpoint!(w)!.data as { deckSeed: number }
  const back = poker.resume!(saved, OPTS).world as PokerWorld
  assert.equal(holes(back), holes(w))
})

test('a busted seat carries its place, however long ago it went out', () => {
  const w = start(['a', 'b', 'c'])
  w.seats[0].out = true
  w.busted.push({ player: w.seats[0].player, place: 3 })
  w.feed = []
  const seats = (poker.boardFrame(w, clock) as { seats: { player: string; place: number | null }[] }).seats
  assert.equal(seats.find((seat) => seat.player === w.seats[0].player)?.place, 3)
  assert.equal(seats.find((seat) => seat.player === w.seats[1].player)?.place, null)
})

test('host rows: chip stacks, to act for the player whose turn it is, then folded, all in and out as each happens', () => {
  const w = createTable(13, ['a', 'b', 'c', 'd', 'e'], { stack: 1500, bigBlind: 20, levelMin: 10, shotSec: 30, evaluations: 100 })
  const seat = (id: string) => w.seats.find((s) => s.player === id)!
  Object.assign(seat('a'), { stack: 300, startStack: 300 })
  seat('a').hole = ['7c', '2d']
  seat('c').hole = ['Ah', 'As']
  w.deck = ['4s', '9h', 'Td', 'Jc', 'Kd']
  untilBet(w)
  const rowOf = (id: string) => poker.hostRows!(w, clock).find((row) => row.players[0] === id)!
  assert.deepEqual([rowOf(actorId(w)).word, rowOf(actorId(w)).tone], ['to act', 'turn'])
  while (w.phase.at === 'bet') {
    const id = actorId(w)
    act(w, id, { kind: id === 'a' || id === 'c' ? 'allIn' : 'fold' })
    if (id === 'b') assert.deepEqual([rowOf('b').word, rowOf('b').tone], ['folded', 'out'])
    if (id === 'a') assert.deepEqual(rowOf('a'), { players: ['a'], score: 0, word: 'all in' })
  }
  for (let i = 0; i < 2_000 && w.phase.at !== 'deal'; i++) stepTable(w)
  assert.deepEqual(rowOf('a'), { players: ['a'], score: 0, word: 'out', tone: 'out' })
  assert.ok(rowOf('c').score! > 1500)
  assert.equal(rowOf('c').word, undefined)
})
