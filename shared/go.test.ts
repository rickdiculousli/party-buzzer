import test from 'node:test'
import assert from 'node:assert/strict'
import { goOf } from './go.ts'
import { scoresLeft } from './wall.ts'
import { room } from './fixtures.ts'
import { nextStatement } from './landslide.ts'
import type { State } from './protocol.ts'

const armed = (s: State) => {
  s.round = { ...s.round, questionId: 'q', attemptId: 't', phase: 'ARMED', armedAt: 5000, played: true }
}
const climbing = (s: State) => {
  armed(s)
  s.readingActive = true
  Object.assign(s.round, { kind: 'landslide', window: 0, closesAt: 9000, climb: nextStatement(undefined, { text: 'x', no: 1, total: 10 }, ['a'], 1000) })
}
const locked = (s: State) => {
  armed(s)
  s.round.phase = 'LOCKED'
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 5100, deltaMs: 0 }]
}
const empty = (s: State) => {
  s.players = []
  s.scores = {}
}
const block = (game: string, pack?: string) => ({ game, options: {}, count: 3, ...(pack && { pack }) })
const voteDuel = (s: State) => {
  s.duelRules = [{ id: 'vote', name: 'Room votes', entry: 'vote', resolve: 'votes' }]
  s.duel = { rule: 'vote', pool: [], missed: [] }
}
const match = (phase: 'ready' | 'countdown' | 'playing' | 'results', id: 'ink' | 'tug' = 'tug') => (s: State) => {
  s.minigame = { id, matchId: 'm', phase, options: { durationSec: 30, seed: 1 }, participants: [], lobby: { teams: {}, volunteers: [], ready: [] } }
}

test('the go on an introduction names what the press does: the first question, the match the box then opens, or the introduction\'s end', () => {
  const label = (game: string, autoplay: boolean) => {
    const s = room()
    s.setlist = { blocks: [block(game)], at: 0, done: 0 }
    s.arrival = { kind: 'introduction', id: 'i', blockAt: 0, blockKey: 'k' }
    s.autoplay = { ...s.autoplay, on: autoplay }
    return goOf(s, { open: true }).primary?.label
  }
  assert.deepEqual([label('trivia', false), label('tug', true), label('tug', false), label('poker', true)], ['Question 1', 'Open match', 'Continue', 'Continue'])
})

test('an unusable pack greys Open match with its reason, and autoplay\'s introduction ends instead of opening it', () => {
  const s = room()
  s.setlist = { blocks: [block('ink')], at: 0, done: 0 }
  s.unplayable = { ink: 'ink-cards' }
  assert.deepEqual(goOf(s, { open: true }).primary, { id: 'openMatch', label: 'Open match', action: { t: 'host', action: { a: 'prepareMinigame', id: 'ink', options: {} } }, refusal: 'ink-cards' })
  s.arrival = { kind: 'introduction', id: 'i', blockAt: 0, blockKey: 'k' }
  s.autoplay = { ...s.autoplay, on: true }
  assert.equal(goOf(s, { open: true }).primary?.label, 'Continue')
})

type Want = { primary?: string; wait: boolean; also: string[]; refusal?: string; closed?: true }
const ROWS: [string, (s: State) => void, Want][] = [
  ['first run', empty, { primary: 'openLobby', wait: false, also: [] }],
  ['lobby open', (s) => { empty(s); s.arrival = { kind: 'lobby', id: 'l', testedPlayerIds: [] } }, { primary: 'closeLobby', wait: false, also: [] }],
  ['quiz title card', (s) => {
    s.setlist = { blocks: [block('trivia', 'p.txt')], at: 0, done: 0 }
    s.arrival = { kind: 'introduction', id: 'i', blockAt: 0, blockKey: 'k' }
  }, { primary: 'continue', wait: false, also: ['skipBlock'] }],
  ['idle, a pack ready', (s) => { s.reading = { pack: 'p.txt', qIndex: 0, qTotal: 3, fragIndex: 0, fragTotal: 0, paused: false } }, { primary: 'read', wait: false, also: ['arm'] }],
  ['idle, no pack', () => {}, { primary: 'arm', wait: false, also: [] }],
  ['arm delay', armed, { wait: true, also: [], closed: true }],
  ['buzzers open', (s) => { armed(s); s.round.closesAt = 2_000_000 }, { wait: true, also: ['timeUp'] }],
  ['reader running, buzzers open', (s) => { armed(s); s.readingActive = true }, { wait: true, also: ['timeUp'] }],
  ['judging', locked, { primary: 'correct', wait: false, also: ['wrong', 'wrongFree', 'skip'] }],
  ['after a verdict', (s) => { locked(s); s.round.phase = 'IDLE'; s.round.award = { name: 'Ada', points: 200 } }, { primary: 'next', wait: false, also: ['redo'] }],
  ['a miss held', (s) => {
    locked(s)
    s.round.held = true
    s.round.order = []
    s.round.award = { name: 'Ada', points: -200, penalty: true }
  }, { wait: true, also: ['rebound', 'timeUp'] }],
  ['rebound open', (s) => {
    armed(s)
    s.round.closesAt = 2_000_000
    s.round.lockedOut = ['a']
    s.round.award = { name: 'Ada', points: -200, penalty: true }
  }, { wait: true, also: ['timeUp'] }],
  ['choice picking', (s) => { armed(s); s.round.kind = 'choice'; s.round.choices = ['x', 'y']; s.round.window = 0; s.readingActive = true }, { wait: true, also: ['closePicking'] }],
  ['choice picking, its reader stopped or undone', (s) => { armed(s); s.round.kind = 'choice'; s.round.choices = ['x', 'y']; s.round.window = 0 }, { primary: 'next', wait: false, also: [] }],
  ['closest guessing', (s) => { armed(s); s.round.kind = 'closest'; Object.assign(s.round, { window: 0, closesAt: 9000 }); s.readingActive = true }, { wait: true, also: ['closeGuessing'] }],
  ['landslide stopped before its first statement', (s) => { armed(s); s.round.kind = 'landslide' }, { primary: 'next', wait: false, also: [] }],
  ['landslide climbing', (s) => { climbing(s) }, { wait: true, also: ['dropRocks'] }],
  ['landslide, rocks falling', (s) => { climbing(s); s.round.climb!.truth = 0 }, { wait: true, also: [] }],
  ['landslide undone after the sweep', (s) => { climbing(s); s.round.climb!.truth = 0; s.readingActive = false }, { primary: 'next', wait: false, also: [] }],
  ['duel nominating, no pair', voteDuel, { primary: 'arm', wait: false, also: ['cancelDuel'], refusal: 'duel-nominating' }],
  ['duel nominating, a pair leads', (s) => {
    voteDuel(s)
    s.players[1].connected = true
    s.duel!.pool = [{ playerId: 'a', votes: ['b'], in: true }, { playerId: 'b', votes: ['a'], in: true }]
  }, { primary: 'seat', wait: false, also: ['cancelDuel'] }],
  ['duel seated', (s) => { voteDuel(s); s.duel!.seated = ['a', 'b'] }, { primary: 'arm', wait: false, also: ['cancelDuel'] }],
  ['duel dead', (s) => { voteDuel(s); s.duel!.seated = ['a', 'b']; armed(s); s.round.buzzable = [] }, { primary: 'next', wait: false, also: ['revive', 'cancelDuel'] }],
  ['minigame block up next', (s) => { s.setlist = { blocks: [block('tug')], at: 0, done: 0 } }, { primary: 'openMatch', wait: false, also: ['skipBlock'] }],
  ['a duel opened while a match block is next', (s) => { voteDuel(s); s.setlist = { blocks: [block('tug')], at: 0, done: 0 } }, { primary: 'arm', wait: false, also: ['cancelDuel', 'skipBlock'], refusal: 'duel-nominating' }],
  ['a seated duel while a match block is next', (s) => { voteDuel(s); s.duel!.seated = ['a', 'b']; s.setlist = { blocks: [block('tug')], at: 0, done: 0 } }, { primary: 'arm', wait: false, also: ['cancelDuel', 'skipBlock'] }],
  ['minigame ready', (s) => { s.players[1].connected = true; match('ready')(s) }, { primary: 'start', wait: false, also: ['closeMatch'] }],
  ['Phantom Ink ready, a player on no side', match('ready', 'ink'), { primary: 'start', wait: false, also: ['closeMatch'], refusal: 'unpicked' }],
  ['countdown', match('countdown'), { wait: true, also: ['cancelMatch'] }],
  ['playing', match('playing'), { wait: true, also: ['cancelMatch'] }],
  ['playing with skippable tutorial', (s) => { match('playing')(s); s.minigame!.canSkip = true }, { primary: 'skipIntro', wait: false, also: ['cancelMatch'] }],
  ['results', match('results'), { primary: 'scores', wait: false, also: ['again'] }],
  ['night complete', (s) => { s.setlist = { blocks: [block('trivia')], at: 1, done: 0, spentAt: 0 } }, { wait: false, also: ['keepPlaying', 'replayFinale', 'newNight'] }],
]

for (const [name, set, want] of ROWS) {
  test(`go: ${name}`, () => {
    const s = room()
    set(s)
    const c = goOf(s, { open: !want.closed, now: 1_000_000 })
    assert.equal(c.primary?.id, want.primary)
    assert.equal(!!c.wait, want.wait)
    assert.deepEqual(c.also.map((step) => step.id), want.also)
    assert.equal(c.primary?.refusal, want.refusal)
  })
}

test('go: a long silence with no clock running makes Time up the go', () => {
  const s = room()
  armed(s)
  assert.equal(goOf(s, { now: 5000 + 9_000 }).primary, undefined)
  assert.equal(goOf(s, { now: 5000 + 10_000 }).primary?.id, 'timeUp')
  s.round.closesAt = 20_000
  assert.equal(goOf(s, { now: 5000 + 10_000 }).primary, undefined, 'a running clock calls time by itself')
})

test('go: a running finale is a wait', () => {
  const s = room()
  s.setlist = { blocks: [block('trivia')], at: 1, done: 0, spentAt: 0 }
  const c = goOf(s, { now: 100 })
  assert.ok(c.wait)
  assert.equal(c.primary, undefined)
})

test('go: the ready phase names who has not readied', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true })
  match('ready')(s)
  s.minigame!.lobby!.ready = ['a']
  assert.deepEqual(goOf(s).unready, [], 'phones show no Ready button with autoplay off')
  s.autoplay.on = true
  assert.deepEqual(goOf(s).unready, ['Cy'])
  s.minigame!.id = 'poker'
  assert.deepEqual(goOf(s).unready, [], 'nor in Poker')
})

test('go: each button carries the message the desk sends', () => {
  const s = room()
  locked(s)
  const c = goOf(s)
  assert.deepEqual(c.primary?.action, { t: 'host', action: { a: 'correct' } })
  assert.deepEqual(c.also[0].action, { t: 'host', action: { a: 'wrong', neg: 200 } })
})

test('go: an idle room offers each duel rule under one menu and Skip block; an unseated duel offers Draw two and the picked pair', () => {
  const s = room()
  s.duelRules = [{ id: 'host-pick', name: 'Host picks two', entry: 'none', resolve: 'host' }, { id: 'volunteer-random', name: 'Volunteers, random draw', entry: 'volunteer', resolve: 'random' }]
  s.setlist = { blocks: [block('trivia'), block('trivia')], at: 0, done: 0 }
  const steps = (local = {}) => goOf(s, local).also.map((g) => [g.id, g.label, g.menu])
  assert.deepEqual(steps(), [
    ['openDuel', 'Host picks two', 'Open a duel…'],
    ['openDuel', 'Volunteers, random draw', 'Open a duel…'],
    ['skipBlock', 'Skip block', undefined],
  ])
  s.games = [{ id: 'trivia', name: 'Trivia', options: [], scoreless: true }]
  assert.deepEqual(steps(), [['skipBlock', 'Skip block', undefined]], 'a scoreless game has no duels')
  s.games = []
  s.duel = { rule: 'volunteer-random', pool: [], missed: [] }
  assert.deepEqual(steps({ pick: ['a', 'b'] }).map(([id, label]) => [id, label]), [
    ['cancelDuel', 'Cancel duel'],
    ['drawTwo', 'Draw two'],
    ['seatPick', 'Seat Ada and Bo'],
    ['skipBlock', 'Skip block'],
  ])
  assert.deepEqual(goOf(s, { pick: ['a'] }).also.map((g) => g.id), ['cancelDuel', 'drawTwo', 'skipBlock'])
})

test('the go reaches the duel once the scores beat in front of it has run out', () => {
  const s = room()
  voteDuel(s)
  s.players[1].connected = true
  s.duel!.pool = [{ playerId: 'a', votes: ['b'], in: true }, { playerId: 'b', votes: ['a'], in: true }]
  s.scoresBeat = { id: 'beat', at: 10_000, game: 'trivia', gains: { a: 100 }, winners: [] }
  const during = goOf(s, { open: true, now: 10_500 })
  assert.notEqual(during.primary?.id, 'seat')
  const after = goOf(s, { open: true, now: 10_000 + scoresLeft(s.scoresBeat, 10_000) })
  assert.equal(after.primary?.id, 'seat')
  assert.deepEqual(after.also.map((m) => m.id), ['cancelDuel'])
})
