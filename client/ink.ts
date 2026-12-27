import { voteTitle, type InkChoice } from '../shared/ink.ts'
export { voteTitle }
import type { InkBallotView, InkDecidedView, InkMissView, InkPoint, InkRoster, InkRowView, InkStepView, InkStrokeView, InkTeamName, MinigameTouch, PlayerId, State } from '../shared/protocol.ts'
import type { Cue } from '../shared/choreography.ts'
import type { PlayOpts } from './audio/engine.ts'

export const TOUCH_MS = 600
export const FORCE_MS = 2_000
export const ROW_ASPECT = 4.5
export const TEAM_LABEL: Record<InkTeamName, string> = { sun: 'Sun', moon: 'Moon' }

export type TimedTouch = MinigameTouch & { at: number }

export const teamCap = (connected: number) => Math.ceil(connected / 2)

export function lobbyColumns(state: State) {
  const lobby = state.minigame?.lobby ?? { teams: {}, volunteers: [], ready: [] }
  const connected = state.players.filter((player) => player.connected)
  const cap = teamCap(connected.length)
  return (['sun', 'moon'] as const).map((team) => {
    const members = connected
      .filter((player) => lobby.teams[player.id] === team)
      .map((player) => ({ id: player.id, name: player.name, volunteer: lobby.volunteers.includes(player.id) }))
    return { team, members, count: members.length, cap, over: members.length > cap }
  })
}

const round = (n: number) => Math.round(n * 100) / 100

export function strokePath(points: InkPoint[], width: number, height: number): string {
  const [first, ...rest] = points.map(([x, y]) => `${round(x * width)} ${round(y * height)}`)
  if (!first) return ''
  return rest.length ? `M${first}L${rest.join('L')}` : `M${first}l0.01 0`
}

export const freshTouches = (touches: TimedTouch[], now: number) => touches.filter((touch) => now - touch.at <= TOUCH_MS)

type NowFrame = { step: InkStepView; turn: InkTeamName; row: number; roster: InkRoster; me: { team: InkTeamName; role: 'writer' | 'guesser' }; ballot?: InkBallotView | null }

export function nowLine(frame: NowFrame, playerId: string, nameOf: (id: string) => string): { mine: boolean; text: string } {
  const s = frame.step
  const team = TEAM_LABEL[frame.turn]
  const ours = frame.me.team === frame.turn
  const writer = frame.me.role === 'writer'
  const guesser = ours && !writer
  const turnWriter = nameOf(frame.roster[frame.turn].writer)
  const wait = (text: string) => ({ mine: false, text })
  const act = (text: string) => ({ mine: true, text })
  const ballot = frame.ballot
  const cast = !!ballot && ('picked' in ballot ? ballot.picked.includes(playerId) : ballot.votes.some((vote) => vote.player === playerId))
  const tally = guesser && cast ? voteLine(frame, nameOf) : null
  if (tally && (s.at === 'choose' || s.at === 'offer')) return tally.startsWith('Waiting') ? wait(tally) : act(tally)
  switch (s.at) {
    case 'choosing': {
      const other = frame.me.team === 'sun' ? 'moon' : 'sun'
      return writer
        ? act(`Agree on the secret word with ${nameOf(frame.roster[other].writer)}.`)
        : wait(`${nameOf(frame.roster.sun.writer)} and ${nameOf(frame.roster.moon.writer)} are picking the secret word.`)
    }
    case 'choose': {
      const voting = s.options.length > 1 ? `voting: ${listOf(s.options, 'disjunction')}` : 'voting to guess'
      if (guesser) return act(s.options.includes('ask') ? (s.options.includes('redraw') ? 'Vote: Ask for a clue, Guess the word, or Redraw your hand.' : 'Vote: Ask for a clue, or Guess the word.')
        : s.options.includes('redraw') ? 'Too few prompts to ask. Vote: Guess the word, or Redraw your hand.'
        : 'Too few prompts to ask. Vote to guess the word.')
      return wait(ours ? `Your team is ${voting}.` : `${team} is ${voting}.`)
    }
    case 'offer':
      if (guesser) return act(`Pick two prompts. ${turnWriter} answers one of them.`)
      return wait(ours ? 'Your team is picking two prompts for you.' : `${team} is picking prompts.`)
    case 'keep':
      if (ours && writer) return act('Keep the prompt you want to answer.')
      return wait(ours ? `${turnWriter} is choosing which of these to answer.` : `${turnWriter} is choosing a prompt.`)
    case 'clue':
      if (ours && writer) return act(s.stopped ? 'Stop called! Finish this letter, then tap Done.' : 'Write your answer, one letter at a time. End clue when it is complete.')
      if (s.stopped) return wait(ours ? `${turnWriter} is finishing the letter.` : `${team} called Stop. ${turnWriter} is finishing the letter.`)
      if (guesser) return act('Press Stop as soon as you know the answer.')
      return wait(`${turnWriter} is writing ${team}’s clue. You can read it too.`)
    case 'guess':
      if (s.holder === playerId) return act('Spell the secret word. A wrong letter ends your turn.')
      if (guesser && s.holder === null) return act('Type the first letter to take the guess.')
      if (guesser && s.holder) return wait(`${nameOf(s.holder)} is spelling the guess.`)
      return wait(ours ? 'Your team is spelling the guess.' : `${team} is spelling a guess.`)
    case 'peekPick':
      if (guesser) return act('Pick one clue. Its writer adds a letter to it.')
      return wait(ours ? 'Your team is picking a clue to peek.' : `${team} is picking a clue to peek.`)
    case 'peekWrite': {
      const peeker = frame.roster[s.team].writer
      return peeker === playerId ? act('Add one letter to this clue, then press Done.') : wait(`${nameOf(peeker)} is adding one letter.`)
    }
    case 'over': return wait(s.winner ? `${TEAM_LABEL[s.winner]} wins` : 'No winner')
  }
}

export function lastMiss(pad: Record<InkTeamName, InkRowView[]>, frame: { step: InkStepView; turn: InkTeamName; row: number; miss: InkMissView | null }): { team: InkTeamName; letters: string[] } | null {
  const miss = frame.miss
  if (!miss || miss.team === frame.turn || frame.step.at === 'over' || frame.step.at === 'choosing' || pad[frame.turn][frame.row]?.kind) return null
  return { team: miss.team, letters: pad[miss.team][miss.row]?.letters ?? [] }
}

export const DRAFT_MS = 5_000

export type InkDraft = { sent: number; strokes: InkStrokeView[]; lastOp: 'stroke' | 'undo' | 'clear'; at: number }

export function liveDraft(draft: InkDraft | null, processed: number, now: number): InkDraft | null {
  return draft && processed < draft.sent && now - draft.at < DRAFT_MS ? draft : null
}

export function draftStroke(draft: InkDraft | null, server: { processed: number; strokes: InkStrokeView[] }, stroke: InkStrokeView, now: number): InkDraft {
  const base = draft ?? { sent: server.processed, strokes: server.strokes }
  return { sent: base.sent + 1, strokes: [...base.strokes, stroke], lastOp: 'stroke', at: now }
}

export function draftUndo(draft: InkDraft | null, server: { processed: number; strokes: InkStrokeView[] }, now: number): InkDraft {
  const base = draft ?? { sent: server.processed, strokes: server.strokes }
  return { sent: base.sent + 1, strokes: base.strokes.slice(0, -1), lastOp: 'undo', at: now }
}

export function draftClear(draft: InkDraft | null, server: { processed: number; strokes: InkStrokeView[] }, now: number): InkDraft {
  const base = draft ?? { sent: server.processed, strokes: server.strokes }
  return { sent: base.sent + 1, strokes: [], lastOp: 'clear', at: now }
}

export const draftCanUndo = (draft: InkDraft | null, serverCanUndo: boolean) =>
  draft ? draft.lastOp === 'stroke' : serverCanUndo

type TurnView = { turn: InkTeamName; row: number; step: InkStepView; ballot?: InkBallotView | null }

const listOf = (names: string[], type: 'conjunction' | 'disjunction' = 'conjunction') =>
  new Intl.ListFormat('en-GB', { type }).format(names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names)

export type InkCall = { team: InkTeamName | null; action: string; line: string; miss?: true; stop?: true }

export function callLine(
  view: TurnView & { roster: InkRoster },
  nameOf: (id: string) => string,
  miss?: Omit<InkMissView, 'at'> & { letters: string[] },
): InkCall {
  const team = view.turn
  const writer = nameOf(view.roster[team].writer)
  const guessers = view.roster[team].guessers.map(nameOf)
  const crew = guessers.length ? listOf(guessers) : TEAM_LABEL[team]
  if (miss) {
    const who = miss.holder ? nameOf(miss.holder) : TEAM_LABEL[miss.team]
    const wrong = miss.letters.at(-1) ?? ''
    return { team: miss.team, action: 'Missed', line: `${who} spelled ${miss.letters.join('')}: the ${wrong} is wrong.`, miss: true }
  }
  const s = view.step
  switch (s.at) {
    case 'choosing': return { team: null, action: 'Choosing the word', line: `${listOf([nameOf(view.roster.sun.writer), nameOf(view.roster.moon.writer)])} pick the secret word together.` }
    case 'peekPick': return { team, action: 'Peeking', line: `${crew} pick a clue to get one more letter.` }
    case 'peekWrite': return { team, action: 'Peeking', line: `${nameOf(view.roster[s.team].writer)} adds one letter to row ${s.row + 1} of ${TEAM_LABEL[s.team]}’s clues.` }
    case 'choose': return { team, action: voteTitle(s.options), line: voteLine(view, nameOf) ?? (
      s.options.includes('ask') ? `${crew} vote: ask ${writer} for a clue, ${s.options.includes('redraw') ? 'guess the word, or redraw the hand' : 'or guess the word'}.`
      : s.options.includes('redraw') ? `Too few prompts to ask. ${crew} vote: guess, or redraw the hand.`
      : `Too few prompts to ask. ${crew} guess the word.`) }
    case 'offer': return { team, action: 'Picking prompts', line: voteLine(view, nameOf) ?? `Each guesser picks two prompts for ${writer}.` }
    case 'keep': return { team, action: 'Keeping one', line: `${writer} keeps one of the two prompts.` }
    case 'clue': return s.stopped
      ? { team, action: 'Stop', line: `Stop called! ${writer} is finishing the letter.`, stop: true }
      : { team, action: 'Writing', line: `${writer} writes. ${crew} can press Stop.` }
    case 'guess': return { team, action: 'Guessing', line: `${s.holder ? nameOf(s.holder) : guessers.length ? listOf(guessers, 'disjunction') : TEAM_LABEL[team]} spells the word. A wrong letter ends the turn.` }
    case 'over': return s.winner
      ? { team: s.winner, action: 'Wins', line: `${listOf([view.roster[s.winner].writer, ...view.roster[s.winner].guessers].map(nameOf))} found the word.` }
      : { team: null, action: 'No winner', line: 'Out of rows — both teams lose.' }
  }
}


const BALLOT_WORD: Record<InkChoice, string> = { ask: 'Ask', guess: 'Guess', redraw: 'Redraw' }

function voteLine(view: TurnView & { roster: InkRoster }, nameOf: (id: string) => string): string | null {
  const ballot = view.ballot
  const guessers = view.roster[view.turn].guessers
  if (!ballot) return null
  if ('picked' in ballot) return guessers.every((id) => ballot.picked.includes(id)) && !ballot.same ? 'Different pairs: hold to take the leading pair.' : null
  if (!ballot.votes.length) return null
  const waiting = guessers.filter((id) => !ballot.votes.some((vote) => vote.player === id))
  if (waiting.length) return `Waiting for ${listOf(waiting.map(nameOf))}.`
  return new Set(ballot.votes.map((vote) => vote.choice)).size > 1 && ballot.leading ? `Split vote: hold to take ${BALLOT_WORD[ballot.leading]}.` : null
}

export type BallotCell = { choice: InkChoice; word: string; voters: PlayerId[]; leading: boolean }

export function ballotCells(step: InkStepView, ballot: InkBallotView | null): BallotCell[] {
  if (step.at !== 'choose' || !ballot || !('votes' in ballot)) return []
  return step.options.map((choice) => ({
    choice,
    word: BALLOT_WORD[choice],
    voters: ballot.votes.filter((vote) => vote.choice === choice).map((vote) => vote.player),
    leading: ballot.leading === choice,
  }))
}

export const NAME_UNITS = { large: 27, mid: 24, dense: 20 }
const TUBE_UNITS = 490
const NAME_FLOOR = 20
const NAME_AIR = 8
const WORD_UNITS = 36
const WORD_EM = 0.48
const NAME_EM = 0.46
const NAME_GAP_EM = 0.45

export type BallotNames = { size: number; shown: PlayerId[]; more: number }

export function ballotNames(cells: BallotCell[], nameOf: (id: string) => string, guessers: number): BallotNames[] {
  const words = cells.map((cell) => cell.word.length * WORD_EM * WORD_UNITS)
  const space = (TUBE_UNITS - words.reduce((sum, word) => sum + word, 0)) / (cells.length + 1)
  return cells.map((cell, i) => {
    const room = words[i] + space - NAME_AIR
    const names = cell.voters.map(nameOf)
    const line = (count: number) => count < names.length ? [...names.slice(0, count), `+${names.length - count}`] : names
    const width = (shown: string[], size: number) => size * (NAME_EM * shown.join('').length + NAME_GAP_EM * (shown.length - 1))
    let size = NAME_UNITS[ballotStep(guessers)]
    while (size > NAME_FLOOR && width(names, size) > room) size--
    let count = names.length
    while (count > 1 && width(line(count), size) > room) count--
    return { size, shown: cell.voters.slice(0, count), more: names.length - count }
  })
}

export const ballotStep = (guessers: number): 'large' | 'mid' | 'dense' => guessers <= 2 ? 'large' : guessers <= 4 ? 'mid' : 'dense'

export const MISS_HOLD_MS = 1_000

export const heldMiss = (frame: { miss: InkMissView | null }, now: number): InkMissView | null =>
  frame.miss && now < frame.miss.at + MISS_HOLD_MS ? frame.miss : null

export const VOTE_HOLD_MS = 600

export const queueVote = (queue: InkDecidedView[], decided: InkDecidedView | null, now: number): InkDecidedView[] => {
  const kept = queue.filter((d) => now - d.at < 10_000)
  return !decided || kept.some((d) => d.at === decided.at && d.step.at === decided.step.at) ? kept : [...kept, decided]
}

export function heldVote(frame: { miss: InkMissView | null; decided: InkDecidedView | null }, now: number, queue = frame.decided ? [frame.decided] : []): InkDecidedView | null {
  const { miss } = frame
  let free = miss ? miss.at + MISS_HOLD_MS : -Infinity
  for (const decided of queue) {
    if (miss && decided.at < miss.at) continue
    const at = Math.max(decided.at, free)
    if (now < at) return null
    if (now < at + VOTE_HOLD_MS) return at === decided.at ? decided : { ...decided, at }
    free = at + VOTE_HOLD_MS
  }
  return null
}

export function heldPad(pad: Record<InkTeamName, InkRowView[]>, frame: { turn: InkTeamName; row: number; step: InkStepView }, holding: boolean): Record<InkTeamName, InkRowView[]> {
  if (!holding || frame.step.at === 'over' || frame.step.at === 'choosing') return pad
  const blank: InkRowView = { kind: null, strokes: [], letters: [], strikes: [], ended: false }
  return { ...pad, [frame.turn]: pad[frame.turn].map((row, i) => i === frame.row ? blank : row) }
}

export type LiveRow = { team: InkTeamName; row: number }

export const LETTER_TYPE = 58
export const SIGNAL_TYPE = 84
export const letterAdvance = (type: number): number => type * 0.6 + 6
export const signalType = (letters: number, width: number): number =>
  Math.max(LETTER_TYPE, Math.min(SIGNAL_TYPE, Math.floor(((width - 14) / (letters + 1) - 6) / 0.6)))

export function liveRow(view: TurnView, held: InkMissView | null): LiveRow | null {
  if (held) return { team: held.team, row: held.row }
  const s = view.step
  if (s.at === 'peekWrite') return { team: s.team, row: s.row }
  return s.at === 'clue' || s.at === 'guess' ? { team: view.turn, row: view.row } : null
}

export type InkCue = { cue: Cue } & PlayOpts

export type InkCueFrame = {
  matchId: string
  turn: InkTeamName
  row: number
  step: InkStepView
  miss: InkMissView | null
  ballot?: InkBallotView | null
  letters: number
  me?: { team: InkTeamName; role: 'writer' | 'guesser' }
}

const ballotCount = (b?: InkBallotView | null) => !b ? 0 : 'picked' in b ? b.picked.length : b.votes.length

function inkActing(f: InkCueFrame): boolean {
  const me = f.me
  if (!me) return false
  const s = f.step
  if (me.role === 'writer') {
    return (s.at === 'keep' && f.turn === me.team)
      || (s.at === 'clue' && !s.stopped && f.turn === me.team)
      || (s.at === 'peekWrite' && s.team === me.team)
  }
  return f.turn === me.team && (s.at === 'choose' || s.at === 'offer' || s.at === 'guess' || s.at === 'peekPick')
}

const KEY_RATES = [1, 1.122, 1.26, 1.335, 1.498]

export function inkCues(prev: InkCueFrame | null, next: InkCueFrame, who: 'board' | string): InkCue[] {
  if (!prev || prev.matchId !== next.matchId) return []
  const missed = !!next.miss && next.miss.at !== prev.miss?.at
  const ended = prev.step.at !== 'over' && next.step.at === 'over'
  if (who !== 'board') {
    const me = next.me
    if (!me) return []
    const out: InkCue[] = []
    if (ended && next.step.at === 'over' && next.step.winner === me.team) out.push({ cue: 'phone-award' })
    if (missed && next.miss!.team === me.team) out.push({ cue: 'phone-out' })
    if (!ended && inkActing(next) && (!inkActing(prev) || prev.step.at !== next.step.at || prev.turn !== next.turn)) out.push({ cue: 'phone-up' })
    return out
  }
  const out: InkCue[] = []
  if (ended) {
    out.push({ cue: next.step.at === 'over' && next.step.winner ? 'ink-win' : 'time-up' })
    return out
  }
  if (missed) out.push({ cue: 'ink-brownout' })
  if (prev.step.at === 'clue' && !prev.step.stopped && next.step.at === 'clue' && next.step.stopped) out.push({ cue: 'ink-stop' })
  if (prev.step.at === 'choosing' && next.step.at !== 'choosing') out.push({ cue: 'ink-channel' })
  if (prev.step.at !== 'clue' && next.step.at === 'clue') out.push({ cue: 'ink-warm' })
  if (!missed && next.step.at === 'guess') {
    const had = prev.step.at === 'guess' && prev.turn === next.turn && prev.row === next.row ? prev.letters : 0
    if (next.letters > had) out.push({ cue: 'ink-key', rateScale: KEY_RATES[Math.min(next.letters, KEY_RATES.length) - 1] })
  }
  if ((next.step.at === 'choose' || next.step.at === 'offer') && prev.step.at === next.step.at && prev.turn === next.turn) {
    if (ballotCount(next.ballot) > ballotCount(prev.ballot)) out.push({ cue: 'tick' })
  }
  return out
}
