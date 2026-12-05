import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { State } from '../shared/protocol.ts'
import { actionFeedback, chunks, placeLabel, rankClass, standings, setlistPosition, sortHostRows, windowAround } from './ui.ts'

test('board setlist position names the mode, block, and question', () => {
  const state = {
    games: [
      { id: 'trivia', name: 'Trivia', options: [] },
      { id: 'quizbowl', name: 'Quizbowl-lite', options: [] },
    ],
    setlist: {
      blocks: [
        { game: 'trivia', options: {}, count: 3 },
        { game: 'quizbowl', options: {}, count: 4 },
        { game: 'ink', options: {}, count: 1 },
      ],
      at: 1,
      done: 2,
    },
  }
  assert.equal(setlistPosition(state), 'Quizbowl-lite · Block 2/3 · Question 3/4')
  state.setlist.at = 2
  state.setlist.done = 0
  assert.equal(setlistPosition(state), 'Phantom Ink · Block 3/3')
  state.setlist.at = 3
  assert.equal(setlistPosition(state), null)
})

test('action feedback explains refusals and empty undo without announcing successful edits', () => {
  assert.match(actionFeedback('correct', { status: 'refused', reason: 'no-leader' })!, /Nobody is locked in/)
  assert.equal(actionFeedback('undo', { status: 'unchanged' }), 'Nothing to undo.')
  assert.equal(actionFeedback('setValue', { status: 'unchanged' }), null)
  assert.equal(actionFeedback('correct', { status: 'applied' }), null)
  assert.equal(actionFeedback('loadSetlist', { status: 'failed', message: 'Cannot load.' }), 'Cannot load.')
})

test('chunks: mostly pairs, a single every third beat', () => {
  assert.deepEqual(chunks('the capital of france is paris'), [
    'the',
    'capital of',
    'france is',
    'paris',
  ])
  assert.deepEqual(chunks('paris'), ['paris'])
  assert.deepEqual(chunks(''), [])
  assert.deepEqual(chunks('  spaced   out '), ['spaced', 'out'])
})

test('host rows sort by score, unscored rows after in the minigame order', () => {
  const rows = [{ players: ['dee'], word: 'waiting' }, { players: ['sam'], score: 80 }, { players: ['cy'] }, { players: ['nia'], score: 120 }]
  assert.deepEqual(sortHostRows(rows).map((row) => row.players[0]), ['nia', 'sam', 'dee', 'cy'])
})

test('standings flag a disconnected player away and keep their rank', () => {
  const state = {
    grouping: 'solo',
    teams: [],
    players: [
      { id: 'a', name: 'Ada', connected: false },
      { id: 'b', name: 'Bo', connected: true },
    ],
    scores: { a: 5, b: 1 },
  } as unknown as State
  assert.deepEqual(standings(state).map((r) => [r.label, r.away]), [['Ada', true], ['Bo', false]])
})

test('the standings window keeps three rows around a player, clamped at both ends', () => {
  const rows = ['a', 'b', 'c', 'd', 'e']
  assert.deepEqual(windowAround(rows, 2), { start: 1, rows: ['b', 'c', 'd'] })
  assert.deepEqual(windowAround(rows, 0), { start: 0, rows: ['a', 'b', 'c'] })
  assert.deepEqual(windowAround(rows, 4), { start: 2, rows: ['c', 'd', 'e'] })
  assert.deepEqual(windowAround(rows, -1), { start: 0, rows: ['a', 'b', 'c'] })
  assert.deepEqual(windowAround(['a', 'b'], 1), { start: 0, rows: ['a', 'b'] })
  assert.deepEqual(windowAround([], -1), { start: 0, rows: [] })
})

test('standings give a tie one shared place, and no place or medal before a first point', () => {
  const room = (scores: Record<string, number>) => ({
    grouping: 'solo',
    teams: [],
    players: ['Ada', 'Bo', 'Cy', 'Di'].map((name) => ({ id: name.toLowerCase(), name, connected: true })),
    scores,
  }) as unknown as State
  const shown = (scores: Record<string, number>) => standings(room(scores)).map((r) => [r.label, placeLabel(r), rankClass(r)])

  assert.deepEqual(shown({ ada: 1100, bo: 600, cy: 1100, di: 0 }), [
    ['Ada', '1st', 'rank rank--1'], ['Cy', '1st', 'rank rank--1'], ['Bo', '3rd', 'rank rank--3'], ['Di', '4th', 'rank'],
  ])
  assert.deepEqual(shown({ ada: 0, bo: 300, cy: 0, di: 0 }), [
    ['Bo', '1st', 'rank rank--1'], ['Ada', '2nd', 'rank'], ['Cy', '2nd', 'rank'], ['Di', '2nd', 'rank'],
  ], 'a three-way tie at zero shares 2nd, with no medal at zero')
  assert.deepEqual(shown({}).map(([, place, cls]) => [place, cls]), [['', 'rank'], ['', 'rank'], ['', 'rank'], ['', 'rank']])
})
