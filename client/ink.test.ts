import test from 'node:test'
import assert from 'node:assert/strict'
import { quantizePoint } from '../shared/protocol.ts'
import { DRAFT_MS, ballotCells, ballotNames, callLine, draftCanUndo, draftStroke, draftUndo, liveDraft, freshTouches, inkCues, lastMiss, lobbyColumns, heldMiss, heldPad, heldVote, queueVote, MISS_HOLD_MS, VOTE_HOLD_MS, nowLine, strokePath, teamCap, TOUCH_MS, liveRow, signalType, type InkCueFrame } from './ink.ts'
import type { InkChoice } from '../shared/ink.ts'
import type { InkBallotView, InkRowView, InkStepView, InkTeamName } from '../shared/protocol.ts'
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

const ROSTER = { sun: { writer: 'ivy', guessers: ['bo', 'cy'] }, moon: { writer: 'lux', guessers: ['rex'] } }
const NAMES: Record<string, string> = { ivy: 'Ivy', bo: 'Bo', cy: 'Cy', lux: 'Lux', rex: 'Rex' }
const now = (step: InkStepView, playerId: string, turn: InkTeamName = 'sun') => {
  const team = playerId === 'lux' || playerId === 'rex' ? 'moon' : 'sun'
  const role = playerId === 'ivy' || playerId === 'lux' ? 'writer' : 'guesser'
  const line = nowLine({ step, turn, row: 0, roster: ROSTER, me: { team, role } }, playerId, (id) => NAMES[id])
  return `${line.mine ? 'act' : 'wait'}: ${line.text}`
}

test('the now card tells each seat whether to act and what to do, on turn and off', () => {
  const cases: [InkStepView, string, string][] = [
    [{ at: 'choosing' }, 'ivy', 'act: Agree on the secret word with Lux.'],
    [{ at: 'choosing' }, 'bo', 'wait: Ivy and Lux are picking the secret word.'],
    [{ at: 'choose', options: ['ask', 'guess', 'redraw'] }, 'bo', 'act: Vote: Ask for a clue, Guess the word, or Redraw your hand.'],
    [{ at: 'choose', options: ['ask', 'guess', 'redraw'] }, 'ivy', 'wait: Your team is voting: ask, guess or redraw.'],
    [{ at: 'choose', options: ['ask', 'guess', 'redraw'] }, 'rex', 'wait: Sun is voting: ask, guess or redraw.'],
    [{ at: 'choose', options: ['ask', 'guess', 'redraw'] }, 'lux', 'wait: Sun is voting: ask, guess or redraw.'],
    [{ at: 'choose', options: ['guess', 'redraw'] }, 'bo', 'act: Too few prompts to ask. Vote: Guess the word, or Redraw your hand.'],
    [{ at: 'choose', options: ['guess'] }, 'bo', 'act: Too few prompts to ask. Vote to guess the word.'],
    [{ at: 'choose', options: ['guess'] }, 'rex', 'wait: Sun is voting to guess.'],
    [{ at: 'offer' }, 'bo', 'act: Pick two prompts. Ivy answers one of them.'],
    [{ at: 'offer' }, 'ivy', 'wait: Your team is picking two prompts for you.'],
    [{ at: 'offer' }, 'rex', 'wait: Sun is picking prompts.'],
    [{ at: 'keep' }, 'ivy', 'act: Keep the prompt you want to answer.'],
    [{ at: 'keep' }, 'bo', 'wait: Ivy is choosing which of these to answer.'],
    [{ at: 'keep' }, 'lux', 'wait: Ivy is choosing a prompt.'],
    [{ at: 'clue', stopped: false }, 'ivy', 'act: Write your answer, one letter at a time. End clue when it is complete.'],
    [{ at: 'clue', stopped: false }, 'bo', 'act: Press Stop as soon as you know the answer.'],
    [{ at: 'clue', stopped: false }, 'rex', 'wait: Ivy is writing Sun’s clue. You can read it too.'],
    [{ at: 'clue', stopped: true }, 'ivy', 'act: Stop called! Finish this letter, then tap Done.'],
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
    [{ at: 'peekWrite', team: 'moon', row: 0, from: 1 }, 'lux', 'act: Add one letter to this clue, then press Done.'],
    [{ at: 'peekWrite', team: 'moon', row: 0, from: 1 }, 'ivy', 'wait: Lux is adding one letter.'],
    [{ at: 'peekWrite', team: 'moon', row: 0, from: 1 }, 'bo', 'wait: Lux is adding one letter.'],
  ]
  for (const [step, player, want] of cases) assert.equal(now(step, player), want, `${step.at} for ${player}`)
})

test('a missed guess is reported until the next team commits its row', () => {
  const row = (over: Partial<InkRowView> = {}): InkRowView => ({ kind: null, strokes: [], letters: [], strikes: [], ended: false, ...over })
  const pad = { sun: [row({ kind: 'clue' }), row({ kind: 'guess', letters: ['P', 'I', 'C', 'Z'], wrong: true, ended: true }), row()], moon: [row({ kind: 'clue' }), row()] }
  const choose: InkStepView = { at: 'choose', options: ['ask', 'guess', 'redraw'] }
  const miss = { team: 'sun' as const, row: 1, holder: 'ada', at: 0 }
  assert.deepEqual(lastMiss(pad, { step: choose, turn: 'moon', row: 1, miss }), { team: 'sun', letters: ['P', 'I', 'C', 'Z'] })
  assert.equal(lastMiss({ ...pad, moon: [row({ kind: 'clue' }), row({ kind: 'clue' })] }, { step: { at: 'clue', stopped: false }, turn: 'moon', row: 1, miss }), null)
  assert.equal(lastMiss(pad, { step: choose, turn: 'sun', row: 2, miss }), null)
  assert.equal(lastMiss({ sun: [row({ kind: 'clue' })], moon: [row()] }, { step: choose, turn: 'moon', row: 0, miss: null }), null)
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
test('a wrong letter is held for a second from its own time', () => {
  const miss = { team: 'sun' as const, row: 4, holder: 'jax', at: 10_000 }
  assert.equal(heldMiss({ miss }, 10_000), miss)
  assert.equal(heldMiss({ miss }, 10_000 + MISS_HOLD_MS - 1), miss)
  assert.equal(heldMiss({ miss }, 10_000 + MISS_HOLD_MS), null)
  assert.equal(heldMiss({ miss: null }, 10_000), null)
})

test('the deciding vote holds for its moment, after any miss hold, and never for a board that loads late', () => {
  const decided = { step: { at: 'choose', options: ['ask', 'guess', 'redraw'] } as InkStepView, ballot: { votes: [{ player: 'jax', choice: 'ask' as const }], leading: 'ask' as const }, at: 20_000 }
  assert.equal(heldVote({ miss: null, decided }, 20_000), decided)
  assert.equal(heldVote({ miss: null, decided }, 20_000 + VOTE_HOLD_MS - 1), decided)
  assert.equal(heldVote({ miss: null, decided }, 20_000 + VOTE_HOLD_MS), null)
  assert.equal(heldVote({ miss: null, decided }, 90_000), null, 'a board that loads after the hold shows the step as it stands')
  assert.equal(heldVote({ miss: null, decided: null }, 20_000), null)
  const miss = { team: 'moon' as const, row: 1, holder: 'rex', at: 19_500 }
  const after = { ...decided, at: 19_500 + MISS_HOLD_MS }
  assert.equal(heldVote({ miss, decided }, 20_000), null, 'a vote decided inside a miss hold waits for the miss')
  assert.deepEqual(heldVote({ miss, decided }, after.at), after)
  assert.deepEqual(heldVote({ miss, decided }, after.at + VOTE_HOLD_MS - 1), after)
  assert.equal(heldVote({ miss, decided }, after.at + VOTE_HOLD_MS), null)
  assert.equal(heldVote({ miss: { ...miss, at: 20_500 }, decided }, 20_550), null, 'a fact from before the latest miss belongs to an earlier step')
  assert.equal(heldVote({ miss: { ...miss, at: 10_000 }, decided }, 20_000), decided)
})

test('while a miss or a deciding vote holds, the turn’s row stays as it was before the decision', () => {
  const row = (letters: string[]): InkRowView => ({ kind: letters.length ? 'guess' : null, strokes: [], letters, strikes: [], ended: false })
  const pad = { sun: [row(['P', 'X']), row([])], moon: [row(['P'])] }
  const guess = { turn: 'moon' as const, row: 0, step: { at: 'guess', holder: 'rex' } as InkStepView }
  assert.deepEqual(heldPad(pad, guess, true), { sun: pad.sun, moon: [row([])] })
  assert.equal(heldPad(pad, guess, false), pad)
  assert.equal(heldPad(pad, { ...guess, step: { at: 'over', winner: null } }, true), pad, 'a miss that ends the game keeps every row')
})

test('the call names the team, the action and who does what', () => {
  const view = (step: Parameters<typeof callLine>[0]['step'], turn: 'sun' | 'moon' = 'sun') => ({ turn, row: 2, step, roster })
  assert.deepEqual(callLine(view({ at: 'clue', stopped: false }), named), { team: 'sun', action: 'Writing', line: 'Ivy writes. Jax, Kai and Tia can press Stop.' })
  assert.equal(callLine(view({ at: 'clue', stopped: false }, 'moon'), named).line, 'Lux writes. Rex, Mo and 3 more can press Stop.')
  assert.equal(callLine(view({ at: 'guess', holder: null }), named).line, 'Jax, Kai or Tia spells the word. A wrong letter ends the turn.')
  assert.equal(callLine(view({ at: 'peekWrite', team: 'moon', row: 1, from: 1 }), named).line, 'Lux adds one letter to row 2 of Moon’s clues.')
  assert.equal(callLine(view({ at: 'peekWrite', team: 'moon', row: 1, from: 1 }), named).action, 'Peeking')
  assert.deepEqual(callLine(view({ at: 'choosing' }), named), { team: null, action: 'Choosing the word', line: 'Ivy and Lux pick the secret word together.' })
  assert.deepEqual(callLine(view({ at: 'over', winner: null }), named).team, null)
  assert.deepEqual(callLine(view({ at: 'choose', options: ['ask', 'guess'] }), named), { team: 'sun', action: 'Ask or guess', line: 'Jax, Kai and Tia vote: ask Ivy for a clue, or guess the word.' })
  assert.deepEqual(callLine(view({ at: 'choose', options: ['guess', 'redraw'] }), named), { team: 'sun', action: 'Guess or redraw', line: 'Too few prompts to ask. Jax, Kai and Tia vote: guess, or redraw the hand.' })
  assert.deepEqual(callLine(view({ at: 'choose', options: ['guess'] }), named), { team: 'sun', action: 'Vote to guess', line: 'Too few prompts to ask. Jax, Kai and Tia guess the word.' })
  assert.deepEqual(ballotCells({ at: 'choose', options: ['guess'] }, { votes: [], leading: null }).map((cell) => cell.word), ['Guess'])
})

test('a held miss names who spelled what and which letter was wrong', () => {
  const call = callLine({ turn: 'moon', row: 4, step: { at: 'choose', options: ['ask', 'guess', 'redraw'] }, roster }, named, { team: 'sun', row: 4, holder: 'jax', letters: ['P', 'I', 'C', 'Z'] })
  assert.deepEqual(call, { team: 'sun', action: 'Missed', line: 'Jax spelled PICZ: the Z is wrong.', miss: true })
})

test('the live row is the turn’s row while it is written or spelled, the peeked row while a letter is added, and the missed row while the miss holds', () => {
  const view = (step: InkStepView, turn: InkTeamName = 'sun') => ({ turn, row: 3, step })
  assert.deepEqual(liveRow(view({ at: 'clue', stopped: false }), null), { team: 'sun', row: 3 })
  assert.deepEqual(liveRow(view({ at: 'clue', stopped: true }, 'moon'), null), { team: 'moon', row: 3 })
  assert.deepEqual(liveRow(view({ at: 'guess', holder: null }), null), { team: 'sun', row: 3 })
  assert.deepEqual(liveRow(view({ at: 'peekWrite', team: 'moon', row: 1, from: 1 }), null), { team: 'moon', row: 1 })
  for (const step of [{ at: 'choosing' }, { at: 'peekPick', targets: ['sun:0'] }, { at: 'choose', options: ['ask', 'guess', 'redraw'] }, { at: 'offer' }, { at: 'keep' }, { at: 'over', winner: 'sun' }] as InkStepView[]) {
    assert.equal(liveRow(view(step), null), null, step.at)
  }
  assert.deepEqual(liveRow(view({ at: 'choose', options: ['ask', 'guess', 'redraw'] }, 'moon'), { team: 'sun', row: 2, holder: 'jax', at: 0 }), { team: 'sun', row: 2 })
})

test('the monitor types a guess large and steps down so a long word still fits the row', () => {
  assert.equal(signalType(2, 500), 84)
  assert.equal(signalType(7, 500), 84)
  assert.equal(signalType(9, 500), 71)
  assert.equal(signalType(12, 500), 58)
})

test('the ballot has a cell per open option, each with its voters, and marks the one a hold would take', () => {
  const votes = [{ player: 'bo', choice: 'guess' as const }, { player: 'cy', choice: 'ask' as const }]
  assert.deepEqual(ballotCells({ at: 'choose', options: ['ask', 'guess', 'redraw'] }, { votes, leading: 'guess' }), [
    { choice: 'ask', word: 'Ask', voters: ['cy'], leading: false },
    { choice: 'guess', word: 'Guess', voters: ['bo'], leading: true },
    { choice: 'redraw', word: 'Redraw', voters: [], leading: false },
  ])
  assert.deepEqual(ballotCells({ at: 'choose', options: ['ask', 'guess'] }, { votes: [], leading: null }).map((cell) => cell.word), ['Ask', 'Guess'])
  assert.deepEqual(ballotCells({ at: 'offer' }, { picked: [], same: true }), [])
  assert.deepEqual(ballotCells({ at: 'choose', options: ['ask', 'guess', 'redraw'] }, null), [])
})

test('while a team votes, the line under the head names who is awaited, then says the vote is split', () => {
  const crew = { sun: { writer: 'ada', guessers: ['bo', 'cy'] }, moon: { writer: 'lux', guessers: ['rex', 'mo', 'sol', 'zed', 'uma'] } }
  const choose = (ballot: InkBallotView, turn: InkTeamName = 'sun') => callLine({ turn, row: 2, step: { at: 'choose', options: ['ask', 'guess', 'redraw'] }, roster: crew, ballot }, named).line
  assert.equal(choose({ votes: [], leading: null }), 'Bo and Cy vote: ask Ada for a clue, guess the word, or redraw the hand.')
  assert.equal(choose({ votes: [{ player: 'bo', choice: 'ask' }], leading: 'ask' }), 'Waiting for Cy.')
  assert.equal(choose({ votes: [{ player: 'rex', choice: 'ask' }], leading: 'ask' }, 'moon'), 'Waiting for Mo, Sol and 2 more.')
  assert.equal(choose({ votes: [{ player: 'cy', choice: 'guess' }, { player: 'bo', choice: 'ask' }], leading: 'guess' }), 'Split vote: hold to take Guess.')
})

test('while prompts are picked, the line under the head says what each guesser does, then that the pairs differ', () => {
  const crew = { sun: { writer: 'ada', guessers: ['bo', 'cy'] }, moon: { writer: 'lux', guessers: ['rex'] } }
  const offer = (ballot: InkBallotView) => callLine({ turn: 'sun', row: 2, step: { at: 'offer' }, roster: crew, ballot }, named).line
  assert.equal(offer({ picked: [], same: true }), 'Each guesser picks two prompts for Ada.')
  assert.equal(offer({ picked: ['cy'], same: true }), 'Each guesser picks two prompts for Ada.')
  assert.equal(offer({ picked: ['cy', 'bo'], same: true }), 'Each guesser picks two prompts for Ada.')
  assert.equal(offer({ picked: ['cy', 'bo'], same: false }), 'Different pairs: hold to take the leading pair.')
})

test('each cell fits its own names: the guesser count sets the size, a crowded cell steps down to 20, then shows the first names and a count', () => {
  const cell = (choice: InkChoice, ...voters: string[]) => ({ choice, word: choice[0].toUpperCase() + choice.slice(1), voters, leading: false })
  const name = (id: string) => id
  const open = [cell('ask', 'bo'), cell('guess', 'cy'), cell('redraw')]
  assert.deepEqual([2, 4, 5].map((guessers) => ballotNames(open, name, guessers)[0].size), [27, 24, 20])
  assert.deepEqual(ballotNames(open, name, 2)[2], { size: 27, shown: [], more: 0 })
  const tight = ballotNames([cell('ask', 'gus', 'hal', 'kitty'), cell('guess', 'cy'), cell('redraw')], name, 5)
  assert.equal(tight[0].size, 20)
  assert.equal(tight[0].shown.length + tight[0].more, 3)
  assert.equal(tight[1].size, 20)
  const crowded = ballotNames([cell('ask', 'alexandrina', 'maximilian', 'bartholomew', 'evangeline'), cell('guess', 'cy')], name, 5)
  assert.equal(crowded[0].size, 20)
  assert.ok(crowded[0].shown.length >= 1 && crowded[0].shown.length < 4)
  assert.equal(crowded[0].more, 4 - crowded[0].shown.length)
  assert.deepEqual(crowded[0].shown, ['alexandrina', 'maximilian', 'bartholomew', 'evangeline'].slice(0, crowded[0].shown.length))
  const lone = ballotNames([cell('ask', 'wolfgangamadeusmozart', 'bo'), cell('guess'), cell('redraw')], name, 5)
  assert.deepEqual([lone[0].shown, lone[0].more], [['wolfgangamadeusmozart'], 1])
})

test('two decisions inside one hold each reach the wall, the second after the first', () => {
  const first = { step: { at: 'choose', options: ['ask', 'guess', 'redraw'] } as InkStepView, ballot: { votes: [{ player: 'jax', choice: 'redraw' as const }], leading: 'redraw' as const }, at: 20_000 }
  const second = { step: { at: 'choose', options: ['ask', 'guess'] } as InkStepView, ballot: { votes: [{ player: 'jax', choice: 'guess' as const }], leading: 'guess' as const }, at: 20_200 }
  let queue = queueVote([], first, 20_000)
  queue = queueVote(queue, second, 20_200)
  assert.equal(queueVote(queue, second, 20_300).length, 2, 'the same decision seen again is queued once')
  const frame = { miss: null, decided: second }
  assert.equal(heldVote(frame, 20_300, queue), first, 'the first holds its full time')
  assert.deepEqual(heldVote(frame, 20_000 + VOTE_HOLD_MS, queue), { ...second, at: 20_000 + VOTE_HOLD_MS }, 'then the second holds')
  assert.equal(heldVote(frame, 20_000 + 2 * VOTE_HOLD_MS, queue), null)
  const miss = { team: 'sun' as const, row: 0, holder: 'rex', at: 19_900 }
  assert.equal(heldVote({ miss, decided: second }, 20_300, queue), null, 'both wait for a miss to finish')
  assert.equal(heldVote({ miss, decided: second }, 19_900 + MISS_HOLD_MS, queue)?.step, first.step)
  assert.equal(heldVote({ miss, decided: second }, 19_900 + MISS_HOLD_MS + VOTE_HOLD_MS, queue)?.step, second.step)
  assert.equal(queueVote(queue, null, 40_000).length, 0, 'old decisions leave the queue')
})

test('a guesser who has voted reads the board\'s vote line: who is awaited, then the split and the hold', () => {
  const step: InkStepView = { at: 'choose', options: ['ask', 'guess'] }
  const line = (ballot: InkBallotView, playerId = 'bo') => {
    const said = nowLine({ step, turn: 'sun', row: 0, roster: ROSTER, me: { team: 'sun', role: 'guesser' }, ballot }, playerId, (id) => NAMES[id])
    return `${said.mine ? 'act' : 'wait'}: ${said.text}`
  }
  assert.equal(line({ votes: [{ player: 'bo', choice: 'ask' }], leading: 'ask' }), 'wait: Waiting for Cy.')
  assert.equal(line({ votes: [{ player: 'bo', choice: 'ask' }], leading: 'ask' }, 'cy'), 'act: Vote: Ask for a clue, or Guess the word.', 'a guesser still to vote is asked to vote')
  assert.equal(line({ votes: [{ player: 'bo', choice: 'ask' }, { player: 'cy', choice: 'guess' }], leading: 'ask' }), 'act: Split vote: hold to take Ask.')
  const offer = nowLine({ step: { at: 'offer' }, turn: 'sun', row: 0, roster: ROSTER, me: { team: 'sun', role: 'guesser' }, ballot: { picked: ['bo', 'cy'], same: false } }, 'bo', (id) => NAMES[id])
  assert.equal(offer.text, 'Different pairs: hold to take the leading pair.')
})

test('inkCues fires board and phone audio cues on transitions without firing on first sight', () => {
  const f = (over: Partial<InkCueFrame> = {}): InkCueFrame => ({
    matchId: 'm1', turn: 'sun', row: 0, step: { at: 'choosing' }, miss: null, ballot: null, letters: 0, ...over,
  })
  assert.deepEqual(inkCues(null, f(), 'board'), [])
  assert.deepEqual(inkCues(f(), f({ matchId: 'm2', step: { at: 'over', winner: 'sun' } }), 'board'), [])
  assert.deepEqual(inkCues(f(), f({ step: { at: 'choose', options: ['ask', 'guess'] } }), 'board').map((c) => c.cue), ['ink-channel'])
  assert.deepEqual(
    inkCues(
      f({ step: { at: 'choose', options: ['ask', 'guess'] }, ballot: { votes: [{ player: 'bo', choice: 'ask' }], leading: 'ask' } }),
      f({ step: { at: 'choose', options: ['ask', 'guess'] }, ballot: { votes: [{ player: 'bo', choice: 'ask' }, { player: 'cy', choice: 'ask' }], leading: 'ask' } }),
      'board',
    ).map((c) => c.cue),
    ['tick'],
  )
  assert.deepEqual(inkCues(f({ step: { at: 'keep' } }), f({ step: { at: 'clue', stopped: false } }), 'board').map((c) => c.cue), ['ink-warm'])
  assert.deepEqual(inkCues(f({ step: { at: 'clue', stopped: false } }), f({ step: { at: 'clue', stopped: true } }), 'board').map((c) => c.cue), ['ink-stop'])
  const letter = inkCues(f({ step: { at: 'guess', holder: 'bo' }, letters: 2 }), f({ step: { at: 'guess', holder: 'bo' }, letters: 3 }), 'board')
  assert.equal(letter[0].cue, 'ink-key')
  assert.ok((letter[0].rateScale ?? 1) > 1)
  assert.deepEqual(inkCues(f({ step: { at: 'guess', holder: 'bo' }, letters: 2 }), f({ step: { at: 'choose', options: ['ask', 'guess'] }, turn: 'moon', miss: { team: 'sun', row: 0, holder: 'bo', at: 5000 } }), 'board').map((c) => c.cue), ['ink-brownout'])
  assert.deepEqual(inkCues(f({ step: { at: 'guess', holder: 'bo' } }), f({ step: { at: 'over', winner: 'sun' } }), 'board').map((c) => c.cue), ['ink-win'])
  assert.deepEqual(inkCues(f({ step: { at: 'guess', holder: 'bo' } }), f({ step: { at: 'over', winner: null } }), 'board').map((c) => c.cue), ['time-up'])
  const me = { team: 'sun' as const, role: 'guesser' as const }
  assert.deepEqual(inkCues(f({ me }), f({ me, step: { at: 'choose', options: ['ask', 'guess'] } }), 'bo').map((c) => c.cue), ['phone-up'])
  assert.deepEqual(inkCues(f({ me, step: { at: 'guess', holder: 'bo' } }), f({ me, turn: 'moon', step: { at: 'choose', options: ['ask', 'guess'] }, miss: { team: 'sun', row: 0, holder: 'bo', at: 5000 } }), 'bo').map((c) => c.cue), ['phone-out'])
  assert.deepEqual(inkCues(f({ me, step: { at: 'guess', holder: 'bo' } }), f({ me, step: { at: 'over', winner: 'sun' } }), 'bo').map((c) => c.cue), ['phone-award'])
})
