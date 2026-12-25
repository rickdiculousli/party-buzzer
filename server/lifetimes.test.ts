import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Hub, type Conn } from './hub.ts'
import { newState } from './state.ts'
import { gameSnapshot, persistedSnapshot, restoreGame } from './snapshot.ts'
import type { State } from '../shared/protocol.ts'
import { momentOf } from '../shared/wall.ts'

type Lifetime = { undo: 'yes' | 'no' | 'live'; disk: 'yes' | 'no' | 'reset'; phone: 'full' | 'own' | 'none' }

const lifetimes = {
  grouping: { undo: 'yes', disk: 'yes', phone: 'full' },
  players: { undo: 'yes', disk: 'reset', phone: 'full' },
  teams: { undo: 'yes', disk: 'yes', phone: 'full' },
  scores: { undo: 'yes', disk: 'yes', phone: 'full' },
  round: { undo: 'yes', disk: 'reset', phone: 'own' },
  game: { undo: 'yes', disk: 'reset', phone: 'own' },
  items: { undo: 'yes', disk: 'yes', phone: 'full' },
  effects: { undo: 'yes', disk: 'reset', phone: 'full' },
  games: { undo: 'live', disk: 'no', phone: 'full' },
  duel: { undo: 'yes', disk: 'no', phone: 'full' },
  duelRules: { undo: 'live', disk: 'no', phone: 'full' },
  setlist: { undo: 'yes', disk: 'yes', phone: 'full' },
  setlists: { undo: 'live', disk: 'no', phone: 'full' },
  packs: { undo: 'live', disk: 'no', phone: 'full' },
  packSizes: { undo: 'live', disk: 'no', phone: 'full' },
  packCost: { undo: 'live', disk: 'no', phone: 'full' },
  mirrorFragments: { undo: 'yes', disk: 'yes', phone: 'full' },
  answerWindowSec: { undo: 'yes', disk: 'yes', phone: 'full' },
  choiceSec: { undo: 'yes', disk: 'yes', phone: 'full' },
  revealSec: { undo: 'yes', disk: 'yes', phone: 'full' },
  autoplay: { undo: 'yes', disk: 'yes', phone: 'full' },
  sound: { undo: 'live', disk: 'yes', phone: 'full' },
  readingActive: { undo: 'no', disk: 'no', phone: 'full' },
  reading: { undo: 'no', disk: 'no', phone: 'none' },
  typed: { undo: 'live', disk: 'no', phone: 'none' },
  minigame: { undo: 'yes', disk: 'reset', phone: 'full' },
  arrival: { undo: 'yes', disk: 'no', phone: 'full' },
  night: { undo: 'yes', disk: 'yes', phone: 'none' },
  desk: { undo: 'no', disk: 'no', phone: 'none' },
  scoresBeat: { undo: 'yes', disk: 'no', phone: 'full' },
  autoMatch: { undo: 'no', disk: 'no', phone: 'full' },
  unplayable: { undo: 'live', disk: 'no', phone: 'full' },
  saveWrongSpoken: { undo: 'live', disk: 'no', phone: 'none' },
  pausedAt: { undo: 'live', disk: 'no', phone: 'full' },
  hostPanel: { undo: 'no', disk: 'no', phone: 'none' },
} satisfies Record<keyof State, Lifetime> as Record<keyof State, Lifetime>

function everyField(): State {
  const state = newState()
  state.players = [{ id: 'a', name: 'Ada', hue: 1, connected: true }, { id: 'b', name: 'Bo', hue: 1, connected: true }]
  state.scores = { a: 300, b: 100 }
  state.items = { a: ['steal'] }
  state.effects = [{ kind: 'frozen', playerId: 'b' }, { kind: 'steal', playerId: 'a', attemptId: 'att' }]
  state.games = [{ id: 'trivia' } as State['games'][number]]
  state.duelRules = [{ id: 'vote' } as State['duelRules'][number]]
  state.packs = ['one.txt']
  state.packSizes = { 'one.txt': 3 }
  state.packCost = { 'one.txt': 0 }
  state.unplayable = { ink: 'ink-cards' }
  state.setlists = ['night.json']
  state.sound = { volume: 0.4, music: false, muted: true }
  state.round = {
    ...state.round,
    questionId: 'q',
    attemptId: 'att',
    phase: 'LOCKED',
    order: [{ playerId: 'b', name: 'Bo', at: 1, deltaMs: 0 }, { playerId: 'a', name: 'Ada', at: 2, deltaMs: 1 }],
    total: 2,
    whole: 'the unspoken remainder',
    judge: {},
  }
  state.duel = { rule: 'vote', pool: [{ playerId: 'a', votes: [], in: true }], missed: [] }
  state.setlist = { blocks: [{ game: 'trivia', options: {}, count: 2 }], at: 0, done: 1 }
  state.readingActive = true
  state.reading = { pack: 'one.txt', qIndex: 1, qTotal: 3, fragIndex: 2, fragTotal: 5, paused: false }
  state.typed = 'Which Beatle was the youngest?'
  state.minigame = {
    id: 'poker',
    matchId: 'm',
    phase: 'playing',
    options: { durationSec: 60, seed: 1 },
    participants: ['a', 'b'],
    startsAt: 1,
    endsAt: 2,
    checkpoint: { version: 1, label: 'Hand 3', data: { deckSeed: 42 } },
  }
  state.arrival = { kind: 'introduction', id: 'arr', blockAt: 0, blockKey: 'k' }
  state.scoresBeat = { id: 'beat', at: 1, game: 'trivia', gains: { a: 100 }, winners: [] }
  state.autoMatch = 'm'
  state.saveWrongSpoken = true
  state.pausedAt = 12345
  state.night = {
    facts: [{
      kind: 'verdict', at: 1, questionId: 'q', playerId: 'a', key: 'a', name: 'Ada',
      points: 100, hit: true, source: 'buzz', reactionMs: 300,
    }],
  }
  state.desk = { undo: ['Correct · Ada +100'], boards: 1 }
  state.hostPanel = { undo: [{ id: 1, label: 'Correct · Ada +100', step: 'correct' }], canRewindQuestion: false, boards: 1 }
  return state
}

const keysWhere = (pick: (l: Lifetime) => boolean) =>
  (Object.keys(lifetimes) as (keyof State)[]).filter((k) => pick(lifetimes[k])).sort()

function declaredFields(): string[] {
  const source = readFileSync(new URL('../shared/protocol.ts', import.meta.url), 'utf8')
  const body = source.split('\nexport type State = {\n')[1]!.split('\n}\n')[0]!
  return [...body.matchAll(/^  (\w+)\??:/gm)].map((m) => m[1]!).sort()
}

test('every State field has a lifetime row, and every row names a field', () => {
  const declared = declaredFields()
  const unclassified = declared.filter((k) => !(k in lifetimes))
  assert.deepEqual(unclassified, [], `classify in server/lifetimes.test.ts: ${unclassified.join(', ')}`)
  assert.deepEqual(Object.keys(lifetimes).sort(), declared, 'a row names a field State does not declare')
  assert.deepEqual(Object.keys(everyField()).sort(), declared, 'everyField() must set every field')
})

test('undo keeps exactly the undo: yes fields; live ones survive and the rest reset', () => {
  const state = everyField()
  const snapshot = gameSnapshot(state)
  assert.deepEqual(Object.keys(snapshot).sort(), keysWhere((l) => l.undo === 'yes'))
  const before = structuredClone(state)
  restoreGame(state, snapshot)
  for (const key of keysWhere((l) => l.undo === 'live')) {
    assert.deepEqual(state[key], before[key], `${key} is live across undo`)
  }
  for (const key of keysWhere((l) => l.undo === 'no')) {
    assert.notDeepEqual(state[key], before[key], `${key} is reset by undo`)
  }
})

test('disk keeps exactly the disk: yes and reset fields, the yes ones unchanged', () => {
  const state = everyField()
  const disk = persistedSnapshot(state).state as Record<string, unknown>
  assert.deepEqual(Object.keys(disk).sort(), keysWhere((l) => l.disk !== 'no'))
  for (const key of keysWhere((l) => l.disk === 'yes')) {
    assert.deepEqual(disk[key], state[key], `${key} is written unchanged`)
  }
  for (const key of keysWhere((l) => l.disk === 'reset')) {
    assert.notDeepEqual(disk[key], state[key], `${key} is written reset`)
  }
})

test('a phone sees full fields as the host does, its own projection of others, and none of the rest', () => {
  const hub = new Hub(everyField())
  const phone: Conn = { id: 'pa', role: 'player', playerId: 'a', send() {} }
  const view = hub.viewFor(phone) as Record<string, unknown>
  const host = hub.viewFor({ id: 'h', role: 'host', send() {} }) as Record<string, unknown>
  for (const key of keysWhere((l) => l.phone === 'none')) {
    assert.equal(view[key], undefined, `${key} never reaches a phone`)
  }
  for (const key of keysWhere((l) => l.phone === 'full')) {
    assert.notEqual(host[key], undefined, `${key} is in the fixture`)
    assert.deepEqual(view[key], host[key], `${key} reaches a phone as the host sees it`)
  }
  for (const key of keysWhere((l) => l.phone === 'own')) {
    assert.notEqual(view[key], undefined, `${key} reaches a phone`)
    assert.notDeepEqual(view[key], host[key], `${key} is projected for a phone`)
  }
})

test('a phone picks the same moment as the board when a clue it cannot read is up', () => {
  const state = newState()
  state.players = [{ id: 'a', name: 'Ada', hue: 1, connected: true }]
  state.scores = { a: 100 }
  state.setlist = { blocks: [{ game: 'trivia', options: {}, count: 3 }], at: 0, done: 0 }
  const hub = new Hub(state)
  const phone: Conn = { id: 'pa', role: 'player', playerId: 'a', send() {} }
  const board: Conn = { id: 'b', role: 'board', send() {} }
  const local = { open: false, settled: true, retired: false, scoresStep: 'count' as const }
  const both = () => [momentOf(hub.viewFor(board), local), momentOf(hub.viewFor(phone), local)]
  assert.deepEqual(both(), ['block:title', 'block:title'])
  state.typed = 'Which Beatle was the youngest?'
  assert.equal(hub.viewFor(phone).typed, undefined)
  assert.equal(both()[0], both()[1], 'a typed line takes the title card down on both')
  assert.notEqual(both()[1], 'block:title')
  delete state.typed
  state.scoresBeat = { id: 'beat', at: 1, game: 'trivia', gains: { a: 100 }, winners: [] }
  assert.deepEqual(both(), ['block:scores', 'block:scores'])
  state.round.fragments = ['Which', 'Beatle']
  assert.equal(hub.viewFor(phone).round.fragments, undefined)
  assert.equal(both()[0], both()[1], 'a read fragment ends the scores beat on both')
  assert.notEqual(both()[1], 'block:scores')
})
