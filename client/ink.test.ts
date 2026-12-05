import test from 'node:test'
import assert from 'node:assert/strict'
import { quantizePoint } from '../shared/protocol.ts'
import { DRAFT_MS, callLine, draftCanUndo, draftStroke, draftUndo, liveDraft, freshTouches, lastMiss, lobbyColumns, heldMiss, inkLight, MISS_HOLD_MS, nowLine, stepLine, strokePath, teamCap, TOUCH_MS, turnSteps } from './ink.ts'
import type { InkRowView, InkStepView, InkTeamName, MinigameFrame, State } from '../shared/protocol.ts'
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

const ROSTER = { sun: { writer: 'ivy', guessers: ['bo', 'cy'] }, moon: { writer: 'lux', guessers: ['rex'] } }
const NAMES: Record<string, string> = { ivy: 'Ivy', bo: 'Bo', cy: 'Cy', lux: 'Lux', rex: 'Rex' }
const now = (step: InkStepView, playerId: string, turn: InkTeamName = 'sun') => {
  const team = playerId === 'lux' || playerId === 'rex' ? 'moon' : 'sun'
  const role = playerId === 'ivy' || playerId === 'lux' ? 'writer' : 'guesser'
  const line = nowLine({ step, turn, roster: ROSTER, me: { team, role } }, playerId, (id) => NAMES[id])
  return `${line.mine ? 'act' : 'wait'}: ${line.text}`
}

test('the now card tells each seat whether to act and what to do, on turn and off', () => {
  const cases: [InkStepView, string, string][] = [
    [{ at: 'choosing' }, 'ivy', 'act: Agree on the secret word with Lux.'],
    [{ at: 'choosing' }, 'bo', 'wait: Ivy and Lux are picking the secret word.'],
    [{ at: 'choose', canRedraw: true }, 'bo', 'act: Vote: Ask for a clue, or Guess the word.'],
    [{ at: 'choose', canRedraw: true }, 'ivy', 'wait: Your team is voting: ask or guess.'],
    [{ at: 'choose', canRedraw: true }, 'rex', 'wait: Sun is voting: ask or guess.'],
    [{ at: 'choose', canRedraw: true }, 'lux', 'wait: Sun is voting: ask or guess.'],
    [{ at: 'offer' }, 'bo', 'act: Pick two prompts. Ivy answers one of them.'],
    [{ at: 'offer' }, 'ivy', 'wait: Your team is picking two prompts for you.'],
    [{ at: 'offer' }, 'rex', 'wait: Sun is picking prompts.'],
    [{ at: 'keep' }, 'ivy', 'act: Keep the prompt you want to answer.'],
    [{ at: 'keep' }, 'bo', 'wait: Ivy is choosing which of these to answer.'],
    [{ at: 'keep' }, 'lux', 'wait: Ivy is choosing a prompt.'],
    [{ at: 'clue', stopped: false }, 'ivy', 'act: Write your answer, one letter at a time. End clue when it is complete.'],
    [{ at: 'clue', stopped: false }, 'bo', 'act: Press Stop as soon as you know the answer.'],
    [{ at: 'clue', stopped: false }, 'rex', 'wait: Ivy is writing Sun’s clue. You can read it too.'],
    [{ at: 'clue', stopped: true }, 'ivy', 'act: Stop is called. Finish this letter, then press Done.'],
    [{ at: 'clue', stopped: true }, 'cy', 'wait: Ivy is finishing the letter.'],
    [{ at: 'clue', stopped: true }, 'lux', 'wait: Sun called Stop. Ivy is finishing the letter.'],
    [{ at: 'guess', holder: 'bo' }, 'bo', 'act: Spell the secret word. A wrong letter ends your turn.'],
    [{ at: 'guess', holder: null }, 'cy', 'act: Type the first letter to take the guess.'],
    [{ at: 'guess', holder: 'bo' }, 'cy', 'wait: Bo is spelling the guess.'],
    [{ at: 'guess', holder: 'bo' }, 'ivy', 'wait: Your team is spelling the guess.'],
    [{ at: 'guess', holder: null }, 'rex', 'wait: Sun is spelling a guess.'],
    [{ at: 'peekPick', targets: [] }, 'bo', 'act: Pick one clue. Its writer adds a letter to it.'],
    [{ at: 'peekPick', targets: [] }, 'ivy', 'wait: Your team is picking a clue to peek.'],
    [{ at: 'peekPick', targets: [] }, 'lux', 'wait: Sun is picking a clue to peek.'],
    [{ at: 'peekWrite', team: 'moon', row: 0 }, 'lux', 'act: Add one letter to this clue, then press Done.'],
    [{ at: 'peekWrite', team: 'moon', row: 0 }, 'ivy', 'wait: Lux is adding one letter.'],
    [{ at: 'peekWrite', team: 'moon', row: 0 }, 'bo', 'wait: Lux is adding one letter.'],
  ]
  for (const [step, player, want] of cases) assert.equal(now(step, player), want, `${step.at} for ${player}`)
})

test('a missed guess is reported until the next team commits its row', () => {
  const row = (over: Partial<InkRowView> = {}): InkRowView => ({ kind: null, strokes: [], letters: [], strikes: [], ended: false, ...over })
  const pad = { sun: [row({ kind: 'clue' }), row({ kind: 'guess', letters: ['P', 'I', 'C', 'Z'], wrong: true, ended: true }), row()], moon: [row({ kind: 'clue' }), row()] }
  const choose: InkStepView = { at: 'choose', canRedraw: true }
  assert.deepEqual(lastMiss(pad, { step: choose, turn: 'moon', row: 1 }), { team: 'sun', letters: ['P', 'I', 'C', 'Z'] })
  assert.equal(lastMiss({ ...pad, moon: [row({ kind: 'clue' }), row({ kind: 'clue' })] }, { step: { at: 'clue', stopped: false }, turn: 'moon', row: 1 }), null)
  assert.equal(lastMiss({ sun: [row({ kind: 'clue' })], moon: [row()] }, { step: choose, turn: 'moon', row: 0 }), null)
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

test('a wrong letter is held for a second from its own time, and the light follows it', () => {
  const miss = { team: 'sun' as const, row: 4, holder: 'jax', at: 10_000 }
  assert.equal(heldMiss({ miss }, 10_000), miss)
  assert.equal(heldMiss({ miss }, 10_000 + MISS_HOLD_MS - 1), miss)
  assert.equal(heldMiss({ miss }, 10_000 + MISS_HOLD_MS), null)
  assert.equal(heldMiss({ miss: null }, 10_000), null)

  const state = { ...newState(), minigame: { id: 'ink', matchId: 'm', phase: 'playing' } } as unknown as State
  const frame = (over: object) => ({ id: 'ink', role: 'board', matchId: 'm', turn: 'moon', row: 4, step: { at: 'choose', canRedraw: true }, miss: null, ...over }) as unknown as MinigameFrame
  assert.deepEqual(inkLight(state, frame({ miss }), 10_400), { light: 'red', until: 10_000 + MISS_HOLD_MS })
  assert.deepEqual(inkLight(state, frame({ miss }), 11_000), { light: 'spot', color: 'var(--team-moon)' })
  assert.deepEqual(inkLight(state, frame({ step: { at: 'choosing' } }), 0), { light: 'standby' })
  assert.deepEqual(inkLight(state, frame({ step: { at: 'over', winner: 'sun' } }), 0), { light: 'gold' })
  assert.deepEqual(inkLight(state, frame({ step: { at: 'over', winner: null } }), 0), { light: 'red' })
  assert.deepEqual(inkLight(state, null, 0), { light: 'standby' })
  assert.deepEqual(inkLight({ ...state, minigame: { ...state.minigame!, phase: 'ready' } }, null, 0), { light: 'house' })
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
