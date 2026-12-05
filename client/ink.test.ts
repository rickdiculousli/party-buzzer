import test from 'node:test'
import assert from 'node:assert/strict'
import { quantizePoint } from '../shared/protocol.ts'
import { DRAFT_MS, callLine, draftCanUndo, draftStroke, draftUndo, liveDraft, freshTouches, lobbyColumns, missOf, stepLine, strokePath, teamCap, TOUCH_MS, turnSteps, waitLine } from './ink.ts'
import { newState } from '../server/state.ts'

test('team capacity is half the room, rounded up', () => {
  assert.equal(teamCap(0), 0)
  assert.equal(teamCap(5), 3)
  assert.equal(teamCap(6), 3)
})

test('lobby columns count connected members and flag overfill', () => {
  const state = newState()
  state.players = [
    { id: 'a', name: 'Ada', hue: 1, connected: true },
    { id: 'b', name: 'Bo', hue: 1, connected: true },
    { id: 'c', name: 'Cy', hue: 1, connected: true },
    { id: 'd', name: 'Dee', hue: 1, connected: false },
  ]
  state.minigame = {
    id: 'ink', matchId: 'm', phase: 'ready', options: { durationSec: 40, seed: 1 }, participants: [],
    lobby: { teams: { a: 'sun', b: 'sun', c: 'sun', d: 'moon' }, volunteers: ['b'], ready: [] },
  }
  const [sun, moon] = lobbyColumns(state)
  assert.equal(sun.count, 3)
  assert.equal(sun.cap, 2)
  assert.equal(sun.over, true)
  assert.deepEqual(sun.members.map((m) => [m.name, m.volunteer]), [['Ada', false], ['Bo', true], ['Cy', false]])
  assert.equal(moon.count, 0)
  assert.equal(moon.over, false)
})

test('stroke paths scale normalized points; a dot becomes a short segment', () => {
  assert.equal(strokePath([[0, 0], [0.5, 1]], 100, 20), 'M0 0L50 20')
  assert.equal(strokePath([[0.1, 0.5]], 100, 20), 'M10 10l0.01 0')
})

test('points may run past the row, clamp to the reach and round to three decimals', () => {
  assert.deepEqual(quantizePoint(-0.2, 0.12345), [-0.2, 0.123])
  assert.deepEqual(quantizePoint(1.5, 0.9996), [1.5, 1])
  assert.deepEqual(quantizePoint(-3, 9), [-1, 2])
})

test('touches expire after the fade', () => {
  const touch = { playerId: 'a', name: 'Ada', target: 'card:1', x: 0, y: 0 }
  const kept = freshTouches([{ ...touch, at: 0 }, { ...touch, at: 500 }], TOUCH_MS + 1)
  assert.deepEqual(kept.map((t) => t.at), [500])
})

test('step lines name the team, the writer action, and a stopped clue', () => {
  const nameOf = (id: string) => (id === 'ada' ? 'Ada' : '?')
  assert.equal(stepLine({ turn: 'sun', step: { at: 'choosing' } }, nameOf), 'Writers are choosing the secret word')
  assert.equal(stepLine({ turn: 'sun', step: { at: 'clue', stopped: false } }, nameOf), 'Sun writer is writing')
  assert.equal(stepLine({ turn: 'sun', step: { at: 'clue', stopped: true } }, nameOf), 'Sun called Stop')
})

test('an idle phone names the kind of wait, not the room detail', () => {
  assert.equal(waitLine({ at: 'choose', canRedraw: true }, 'sun', 'sun'), 'Your team · deciding')
  assert.equal(waitLine({ at: 'choose', canRedraw: true }, 'sun', 'moon'), 'Other team · deciding')
  assert.equal(waitLine({ at: 'clue', stopped: false }, 'sun', 'moon'), 'Other team · writer writing')
  assert.equal(waitLine({ at: 'keep' }, 'moon', 'moon'), 'Your team · writer picking')
})

test('a guess names its holder, or the team while it is open', () => {
  const nameOf = (id: string) => (id === 'ada' ? 'Ada' : '?')
  assert.equal(stepLine({ turn: 'moon', step: { at: 'guess', holder: 'ada' } }, nameOf), 'Ada is spelling the guess')
  assert.equal(stepLine({ turn: 'moon', step: { at: 'guess', holder: null } }, nameOf), 'Moon is guessing')
})

test('the game over line names a winner or says both teams lose', () => {
  const nameOf = () => '?'
  assert.equal(stepLine({ turn: 'sun', step: { at: 'over', winner: 'moon' } }, nameOf), 'Moon wins')
  assert.equal(stepLine({ turn: 'sun', step: { at: 'over', winner: null } }, nameOf), 'Both teams lose')
})

test('a draft keeps stroke then undo hidden until the server has processed both', () => {
  const on = (x: number) => ({ points: [[x, 0]] as [number, number][], author: 'me' })
  const server = { processed: 3, strokes: [on(0)] }
  const drawn = draftStroke(null, server, on(1), 0)
  assert.deepEqual(drawn.strokes, [on(0), on(1)])
  assert.equal(draftCanUndo(drawn, false), true, 'undo is allowed before the server confirms')
  const undone = draftUndo(drawn, server, 10)
  assert.deepEqual(undone.strokes, [on(0)])
  assert.equal(draftCanUndo(undone, true), false, 'one undo per stroke')

  assert.equal(liveDraft(undone, 4, 20), undone)
  assert.equal(liveDraft(undone, 5, 30), null)
  assert.equal(draftCanUndo(liveDraft(undone, 5, 30), false), false)
})

test('an undo of a confirmed stroke hides it until processed, and stale drafts expire', () => {
  const on = (x: number) => ({ points: [[x, 0]] as [number, number][], author: 'me' })
  const undone = draftUndo(null, { processed: 7, strokes: [on(0), on(1)] }, 0)
  assert.deepEqual(undone.strokes, [on(0)])
  assert.equal(liveDraft(undone, 7, 100), undone)
  assert.equal(liveDraft(undone, 7, DRAFT_MS), null, 'a server that never catches up stops being waited on')
})

const roster = { sun: { writer: 'ivy', guessers: ['jax', 'kai', 'tia'] }, moon: { writer: 'lux', guessers: ['rex', 'mo', 'sol', 'zed', 'uma'] } }
const named = (id: string) => id[0].toUpperCase() + id.slice(1)
const row = (kind: 'clue' | 'guess' | null, strokes = 0, ended = false) => ({
  kind, strokes: Array.from({ length: strokes }, () => ({ points: [[0, 0]] as [number, number][], author: 'ivy' })), strikes: [], letters: [], ended,
})
const padWith = (sun: ReturnType<typeof row>[], moon: ReturnType<typeof row>[] = []) => ({
  sun: [...sun, ...Array.from({ length: 8 - sun.length }, () => row(null))],
  moon: [...moon, ...Array.from({ length: 8 - moon.length }, () => row(null))],
})
const states = (steps: { id: string; state: string }[]) => steps.map((s) => `${s.id}:${s.state}`).join(' ')

test('the strip lights the step in play on the ask path, with the guess as the other branch', () => {
  const pad = padWith([row('clue', 2)])
  assert.equal(states(turnSteps({ turn: 'sun', row: 1, step: { at: 'choose', canRedraw: true } }, pad)),
    'vote:now prompts:next keep:next write:next spell:next')
  assert.equal(states(turnSteps({ turn: 'sun', row: 1, step: { at: 'keep' } }, pad)),
    'vote:done prompts:done keep:now write:next spell:skip')
  assert.equal(states(turnSteps({ turn: 'sun', row: 1, step: { at: 'guess', holder: null } }, pad)),
    'vote:done prompts:skip keep:skip write:skip spell:now')
  assert.equal(turnSteps({ turn: 'sun', row: 1, step: { at: 'choose', canRedraw: true } }, pad).at(-1)?.alt, true)
})

test('a peek row puts the peek steps in front, and keeps them done once the vote opens', () => {
  const pad = padWith([row('clue', 2), row('clue', 1), row('clue', 3, true)], [row('clue', 1), row('clue', 2)])
  assert.equal(states(turnSteps({ turn: 'sun', row: 3, step: { at: 'peekWrite', team: 'moon', row: 0 } }, pad)),
    'peek:done letter:now vote:next prompts:next keep:next write:next spell:next')
  assert.equal(states(turnSteps({ turn: 'sun', row: 3, step: { at: 'choose', canRedraw: true } }, pad)),
    'peek:done letter:done vote:now prompts:next keep:next write:next spell:next')
})

test('a peek row with no open clue skips the peek, as the server does', () => {
  const pad = padWith([row('clue', 2, true), row('guess'), row('clue', 1, true), row('clue')])
  assert.equal(states(turnSteps({ turn: 'sun', row: 3, step: { at: 'clue', stopped: false } }, pad)),
    'vote:done prompts:done keep:done write:now spell:skip')
})

test('the strip is empty while the writers choose and once the match is over', () => {
  assert.deepEqual(turnSteps({ turn: 'sun', row: 0, step: { at: 'choosing' } }, null), [])
  assert.deepEqual(turnSteps({ turn: 'sun', row: 4, step: { at: 'over', winner: 'sun' } }, null), [])
})

test('a guess followed by the other team on turn is a miss; a win or a clue is not', () => {
  const guessing = { turn: 'sun' as const, row: 4, step: { at: 'guess' as const, holder: 'jax' } }
  assert.deepEqual(missOf(guessing, { turn: 'moon', row: 4, step: { at: 'choose', canRedraw: true } }), { team: 'sun', row: 4, holder: 'jax' })
  assert.deepEqual(missOf(guessing, { turn: 'moon', row: 8, step: { at: 'over', winner: null } }), { team: 'sun', row: 4, holder: 'jax' })
  assert.equal(missOf(guessing, { turn: 'sun', row: 4, step: { at: 'over', winner: 'sun' } }), null)
  assert.equal(missOf(guessing, guessing), null)
  assert.equal(missOf({ turn: 'sun', row: 2, step: { at: 'clue', stopped: true } }, { turn: 'moon', row: 2, step: { at: 'choose', canRedraw: true } }), null)
  assert.equal(missOf(null, { turn: 'moon', row: 4, step: { at: 'choose', canRedraw: true } }), null)
})

test('the call names the team, the action and who does what', () => {
  const view = (step: Parameters<typeof callLine>[0]['step'], turn: 'sun' | 'moon' = 'sun') => ({ turn, row: 2, step, roster })
  assert.deepEqual(callLine(view({ at: 'clue', stopped: false }), named), { team: 'sun', action: 'Writing', line: 'Ivy writes. Jax, Kai and Tia can press Stop.' })
  assert.equal(callLine(view({ at: 'clue', stopped: false }, 'moon'), named).line, 'Lux writes. Rex, Mo and 3 more can press Stop.')
  assert.equal(callLine(view({ at: 'guess', holder: null }), named).line, 'Jax, Kai or Tia spells the word. A wrong letter ends the turn.')
  assert.equal(callLine(view({ at: 'peekWrite', team: 'moon', row: 1 }), named).line, 'Lux adds one letter to row 2 of Moon’s clues.')
  assert.deepEqual(callLine(view({ at: 'choosing' }), named), { team: null, action: 'Choosing the word', line: 'Ivy and Lux pick the secret word together.' })
  assert.deepEqual(callLine(view({ at: 'over', winner: null }), named).team, null)
})

test('a held miss names who spelled what and which letter was wrong', () => {
  const call = callLine({ turn: 'moon', row: 4, step: { at: 'choose', canRedraw: true }, roster }, named, { team: 'sun', row: 4, holder: 'jax', letters: ['P', 'I', 'C', 'Z'] })
  assert.deepEqual(call, { team: 'sun', action: 'Missed', line: 'Jax spelled PICZ: the Z is wrong.', miss: true })
})
