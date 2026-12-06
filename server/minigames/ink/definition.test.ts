import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../bow/world.ts'
import { inkTeamWord, makeInk } from './definition.ts'
import { CARDS } from './fixtures.ts'
import type { InkStep, InkWorld } from './types.ts'
import type { InkShared } from '../../../shared/protocol.ts'

const lobby = { teams: { sw: 'sun', s1: 'sun', mw: 'moon', m1: 'moon' } as const, volunteers: ['sw', 'mw'], ready: [] }
const clock = (ms: number) => ms

function setup() {
  const ink = makeInk(() => CARDS, mulberry32(5))
  assert.equal(ink.prepare?.(), null)
  const { world } = ink.create(1, ['m1', 'mw', 's1', 'sw'], {}, { teams: { ...lobby.teams }, volunteers: [...lobby.volunteers], ready: [] })
  return { ink, world }
}

test('prepare reports missing cards', () => {
  assert.equal(makeInk(() => 'missing').prepare?.(), 'ink-cards')
})

test('start uses the lobby rules', () => {
  const ink = makeInk(() => CARDS)
  assert.equal(ink.startable?.({ teams: { a: 'sun' }, volunteers: [], ready: [] }, ['a', 'b']), 'unpicked')
})

test('classify accepts well-formed inputs only', () => {
  const { ink } = setup()
  assert.equal(ink.classify({ kind: 'ink', points: [[0, 0]] }), 'continuous')
  assert.equal(ink.classify({ kind: 'stroke', points: [[0, 0]], at: 1 }), 'discrete')
  assert.equal(ink.classify({ kind: 'letter', value: 'S', at: 1 }), 'discrete')
  assert.equal(ink.classify({ kind: 'letter', value: 3, at: 1 }), null)
  assert.equal(ink.classify({ kind: 'judge', correct: true, at: 1 }), null)
  assert.equal(ink.classify({ kind: 'vote', choice: 3, at: 1 }), null)
  assert.equal(ink.classify({ kind: 'stop' }), null)
  assert.equal(ink.classify({ kind: 'nope', at: 1 }), null)
})

test('the board never sees the secret word, hands or word card', () => {
  const { ink, world } = setup()
  ink.apply(world, 'sw', { kind: 'pickWord', index: 0, at: 1 })
  ink.apply(world, 'mw', { kind: 'pickWord', index: 0, at: 2 })
  ink.apply(world, 's1', { kind: 'vote', choice: 'ask', at: 3 })
  const board = JSON.stringify(ink.boardFrame(world, clock))
  assert.ok(!board.includes('Apple'))
  assert.ok(!board.includes('"hand"'))
  const shared = ink.boardFrame(world, clock) as { secret: string | null }
  assert.equal(shared.secret, null)
})

function crowd() {
  const ink = makeInk(() => CARDS, mulberry32(5))
  ink.prepare?.()
  const teams = { sw: 'sun', s1: 'sun', s2: 'sun', mw: 'moon', m1: 'moon' } as const
  const { world } = ink.create(1, Object.keys(teams), {}, { teams: { ...teams }, volunteers: ['sw', 'mw'], ready: [] })
  ink.apply(world, 'sw', { kind: 'pickWord', index: 0, at: 1 })
  ink.apply(world, 'mw', { kind: 'pickWord', index: 0, at: 2 })
  const ballot = (playerId?: string) => (playerId ? ink.playerFrame(world, playerId, clock) : ink.boardFrame(world, clock)) as Pick<InkShared, 'ballot'>
  return { ink, world, ballot }
}

test('the board frame carries the standing ask-or-guess vote and the option a hold would take, and no ballot for a peek pick', () => {
  const { ink, world, ballot } = crowd()
  const choosing = setup()
  assert.equal((choosing.ink.boardFrame(choosing.world, clock) as InkShared).ballot, null)
  assert.deepEqual(ballot().ballot, { votes: [], leading: null })
  ink.apply(world, 's1', { kind: 'vote', choice: 'guess', at: 3 })
  ink.apply(world, 's2', { kind: 'vote', choice: 'ask', at: 4 })
  assert.deepEqual(ballot().ballot, { votes: [{ player: 's1', choice: 'guess' }, { player: 's2', choice: 'ask' }], leading: 'guess' })
  assert.deepEqual(ballot('m1').ballot, ballot().ballot, 'the other team reads the same vote the wall shows')
  world.step = { at: 'peekPick' }
  assert.equal(ballot().ballot, null, 'a peek pick sends no ballot: its rows are the vote')
})

test('while prompts are picked the board frame names who has picked and never a prompt', () => {
  const { ink, world, ballot } = crowd()
  for (const id of ['s1', 's2']) ink.apply(world, id, { kind: 'vote', choice: 'ask', at: 3 })
  assert.deepEqual(ballot().ballot, { picked: [], same: true })
  const [a, b, c] = world.hands.sun
  ink.apply(world, 's1', { kind: 'vote', choice: `${a},${b}`, at: 4 })
  assert.deepEqual(ballot().ballot, { picked: ['s1'], same: true })
  ink.apply(world, 's2', { kind: 'vote', choice: `${b},${c}`, at: 5 })
  assert.deepEqual(ballot().ballot, { picked: ['s1', 's2'], same: false })
  for (const frame of [ink.boardFrame(world, clock), ink.playerFrame(world, 'm1', clock)]) {
    const sent = JSON.stringify(frame)
    for (const id of world.hands.sun) assert.ok(!sent.includes(JSON.stringify(CARDS.prompts[id])), `prompt ${id} left the server`)
  }
  ink.apply(world, 's2', { kind: 'vote', choice: `${a},${b}`, at: 6 })
  assert.equal(world.step.at, 'keep')
  assert.equal(ballot().ballot, null)
  for (const frame of [ink.boardFrame(world, clock), ink.playerFrame(world, 'm1', clock)] as InkShared[]) {
    assert.deepEqual(frame.decided, { step: { at: 'offer' }, ballot: { picked: ['s1', 's2'], same: true }, at: 0 }, 'the decided pick names who picked and never a pair')
    const sent = JSON.stringify(frame)
    for (const id of [...world.hands.sun, a, b]) assert.ok(!sent.includes(JSON.stringify(CARDS.prompts[id])), `prompt ${id} left the server`)
  }
})

test('the step after a resolved vote carries how it ended, by the last vote, a hold or a redraw, and only that step', () => {
  const { ink, world } = crowd()
  const decided = () => (ink.boardFrame(world, clock) as InkShared).decided
  assert.equal(decided(), null)
  ink.apply(world, 's1', { kind: 'vote', choice: 'redraw', at: 3 })
  world.tick = 4
  ink.apply(world, 's2', { kind: 'vote', choice: 'redraw', at: 4 })
  assert.deepEqual(decided(), { step: { at: 'choose', options: ['ask', 'guess', 'redraw'] }, ballot: { votes: [{ player: 's1', choice: 'redraw' }, { player: 's2', choice: 'redraw' }], leading: 'redraw' }, at: 200 })
  assert.deepEqual((ink.boardFrame(world, clock) as InkShared).step, { at: 'choose', options: ['ask', 'guess'] })
  ink.apply(world, 's1', { kind: 'vote', choice: 'guess', at: 5 })
  assert.deepEqual(decided()?.ballot, { votes: [{ player: 's1', choice: 'redraw' }, { player: 's2', choice: 'redraw' }], leading: 'redraw' }, 'a new vote on the same step keeps the fact until the step changes')
  world.tick = 9
  ink.apply(world, 's2', { kind: 'force', at: 6 })
  assert.equal(world.step.at, 'guess')
  assert.deepEqual(decided(), { step: { at: 'choose', options: ['ask', 'guess'] }, ballot: { votes: [{ player: 's1', choice: 'guess' }], leading: 'guess' }, at: 450 })
  ink.apply(world, 's1', { kind: 'letter', value: 'Q', at: 7 })
  assert.equal(world.turn, 'moon')
  assert.equal(decided(), null, 'a miss moves the step on and the fact goes with it')
})

test('guessers see their hand and votes; the other team does not; writers see the secret word', () => {
  const { ink, world } = setup()
  ink.apply(world, 'sw', { kind: 'pickWord', index: 0, at: 1 })
  ink.apply(world, 'mw', { kind: 'pickWord', index: 0, at: 2 })
  const s1 = ink.playerFrame(world, 's1', clock) as { hand: unknown[]; secret: string | null; votes: unknown[] }
  const m1 = ink.playerFrame(world, 'm1', clock) as { hand: { id: number }[]; votes: unknown[] }
  const sw = ink.playerFrame(world, 'sw', clock) as { hand: unknown[]; secret: string | null }
  assert.equal(s1.hand.length, 7)
  assert.equal(s1.secret, null)
  assert.equal(sw.secret, 'Apple')
  assert.deepEqual(sw.hand, [])
  assert.ok(m1.hand.every((card) => world.hands.moon.includes(card.id)))
  assert.equal(ink.playerFrame(world, 'stranger', clock), null)
})

test('the frame offers Ask only while the team holds two prompts, and a phone cannot touch what is not offered', () => {
  const { ink, world } = crowd()
  const step = () => (ink.boardFrame(world, clock) as InkShared).step
  assert.deepEqual(step(), { at: 'choose', options: ['ask', 'guess', 'redraw'] })
  world.deck = []
  world.discard = { sun: [], moon: [] }
  world.hands.sun = [world.hands.sun[0]]
  assert.deepEqual(step(), { at: 'choose', options: ['guess', 'redraw'] })
  assert.equal(ink.touchAudience?.(world, 's1', 'vote:ask'), null)
  assert.deepEqual(ink.touchAudience?.(world, 's1', 'vote:guess'), { players: ['sw', 's1', 's2'], board: false })
  assert.ok(!JSON.stringify(ink.boardFrame(world, clock)).includes('"hand"'))
})

test('a vote for an option not offered is refused and leaves the match as it was', () => {
  const { ink, world } = crowd()
  const snapshot = () => JSON.stringify({ ...world, rand: null })
  const vote = (choice: string) => ink.apply(world, 's1', { kind: 'vote', choice, at: 1 })
  world.deck = []
  world.discard = { sun: [], moon: [] }
  world.hands.sun = [world.hands.sun[0]]
  assert.equal(vote('guess').status, 'accepted')
  for (const choice of ['ask', 'fly', '0,1', 'sun:0']) {
    const before = snapshot()
    assert.deepEqual(vote(choice), { status: 'refused', reason: 'not-allowed' }, choice)
    assert.equal(snapshot(), before, choice)
  }
  world.redrawn.sun = true
  const before = snapshot()
  assert.equal(vote('redraw').status, 'refused')
  assert.equal(snapshot(), before)
})

test('the full pad rides a frame only when it changed or once a second', () => {
  const { ink, world } = setup()
  const hasPad = () => 'pad' in (ink.boardFrame(world, clock) as object)
  assert.equal(hasPad(), true)
  ink.afterFrame!(world)
  assert.equal(hasPad(), false)
  world.padVersion++
  assert.equal(hasPad(), true)
  ink.afterFrame!(world)
  for (let i = 0; i < 20; i++) ink.step(world)
  assert.equal(hasPad(), true)
})

test('touches count only on what the turn team is voting on', () => {
  const { ink, world } = setup()
  const audience = (player: string, target: string) => ink.touchAudience!(world, player, target)
  assert.equal(audience('s1', 'vote:ask'), null, 'nothing to vote on while writers choose')
  assert.deepEqual(audience('sw', 'word:0'), { players: ['sw', 'mw'], board: false }, 'writers tap the word card to each other')
  assert.equal(audience('sw', `word:${world.wordCard.length}`), null, 'no such word')
  assert.equal(audience('s1', 'word:0'), null, 'guessers never see the word card')
  ink.apply(world, 'sw', { kind: 'pickWord', index: 0, at: 1 })
  ink.apply(world, 'mw', { kind: 'pickWord', index: 0, at: 2 })

  assert.deepEqual(audience('s1', 'vote:ask'), { players: ['sw', 's1'], board: false })
  assert.equal(audience('s1', 'vote:fly'), null)
  assert.equal(audience('s1', `card:${world.hands.sun[0]}`), null, 'cards are not options yet')
  assert.equal(audience('m1', 'vote:ask'), null, 'not their turn')
  assert.equal(audience('sw', 'vote:ask'), null, 'writers do not vote')
  assert.equal(audience('sw', 'word:0'), null, 'the word card is gone once it is chosen')
  assert.equal(audience('stranger', 'vote:ask'), null)

  ink.apply(world, 's1', { kind: 'vote', choice: 'ask', at: 3 })
  assert.deepEqual(audience('s1', `card:${world.hands.sun[0]}`), { players: ['sw', 's1'], board: false })
  assert.equal(audience('s1', `card:${world.hands.moon[0]}`), null)
  assert.equal(audience('s1', 'vote:ask'), null)

  world.step = { at: 'clue', prompt: 0, stopped: false }
  assert.equal(audience('s1', 'row:sun:0'), null, 'no touches while a clue is written')

  world.pad.moon[0] = { kind: 'clue', strokes: [{ points: [[0, 0]], author: 'mw' }], letters: [], strikes: [], ended: false }
  world.step = { at: 'peekPick' }
  assert.deepEqual(audience('s1', 'row:moon:0'), { players: ['sw', 's1'], board: true })
  assert.equal(audience('s1', 'row:moon:1'), null)
})

test('the game is finished once over', () => {
  const { ink, world } = setup()
  assert.equal(ink.finished!(world), false)
  ;(world as InkWorld).step = { at: 'over', winner: null }
  assert.equal(ink.finished!(world), true)
})

test('host rows: the side whose turn it is stands first, no row lit, each writer tagged, and a guesser who has voted is marked; the headline counts the votes', () => {
  const { ink, world } = setup()
  const w = world as InkWorld
  const look = () => ink.hostRows!(world, clock).map((row) => [row.players[0], row.word])
  const headline = () => ink.hostStatus!(world, clock)[0]!.text
  assert.deepEqual(look(), [['sw', 'writer'], ['s1', undefined], ['mw', 'writer'], ['m1', undefined]], 'a writer is marked, since a writer casts no vote')
  w.turn = 'moon'
  w.step = { at: 'guess', holder: null }
  assert.deepEqual(look().map(([id]) => id), ['mw', 'm1', 'sw', 's1'])
  assert.equal(headline(), "Moon's turn · guessing")
  w.step = { at: 'peekWrite', team: 'sun', row: 2, from: 0 }
  assert.deepEqual(look().map(([id]) => id), ['sw', 's1', 'mw', 'm1'], 'the peeking side is first')
  w.step = { at: 'choose' }
  w.votes = [{ player: 'm1', choice: 'ask', seq: 1 }]
  assert.deepEqual(look(), [['mw', 'writer'], ['m1', 'voted'], ['sw', 'writer'], ['s1', undefined]])
  assert.equal(headline(), "Moon's turn · ask or guess · 1 of 1 voted")
  w.step = { at: 'over', winner: 'sun' }
  assert.deepEqual(look().map(([, word]) => word), ['writer', undefined, 'writer', undefined])
})

test('host rows: a player per row, unscored, with only the writers named while nobody has voted; each team\'s part of the step has its word', () => {
  const { ink, world } = setup()
  assert.deepEqual(ink.hostRows!(world, clock), [
    { players: ['sw'], word: 'writer', side: { name: 'Sun', key: 'sun' } }, { players: ['s1'], side: { name: 'Sun', key: 'sun' } },
    { players: ['mw'], word: 'writer', side: { name: 'Moon', key: 'moon' } }, { players: ['m1'], side: { name: 'Moon', key: 'moon' } },
  ])
  const words: [InkStep, string, string][] = [
    [{ at: 'choosing' }, 'choosing', 'choosing'],
    [{ at: 'peekPick' }, 'picking a peek', 'waiting'],
    [{ at: 'peekWrite', team: 'moon', row: 2, from: 0 }, 'waiting', 'peeking'],
    [{ at: 'choose' }, 'voting', 'waiting'],
    [{ at: 'offer' }, 'offering', 'waiting'],
    [{ at: 'keep', offered: [1, 2] }, 'keeping', 'waiting'],
    [{ at: 'clue', prompt: 1, stopped: false }, 'drawing', 'waiting'],
    [{ at: 'guess', holder: null }, 'guessing', 'waiting'],
    [{ at: 'over', winner: 'sun' }, 'won', 'lost'],
    [{ at: 'over', winner: null }, 'out of rows', 'out of rows'],
  ]
  for (const [step, sun, moon] of words) {
    assert.deepEqual([inkTeamWord(step, 'sun', 'sun'), inkTeamWord(step, 'sun', 'moon')], [sun, moon], step.at)
  }
})
