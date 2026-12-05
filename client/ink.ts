import { INK_PEEK_ROWS, type InkMissView, type InkPoint, type InkRoster, type InkRowView, type InkStepView, type InkStrokeView, type InkTeamName, type MinigameFrame, type MinigameTouch, type State } from '../shared/protocol.ts'
import type { MatchLight } from './minigames.tsx'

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

export function stepLine(frame: { step: InkStepView; turn: InkTeamName }, nameOf: (id: string) => string): string {
  const team = TEAM_LABEL[frame.turn]
  const s = frame.step
  switch (s.at) {
    case 'choosing': return 'Writers are choosing the secret word'
    case 'peekPick': return `${team} is picking a clue to peek`
    case 'peekWrite': return `${TEAM_LABEL[s.team]} writer adds one letter`
    case 'choose': return `${team}: Ask or Guess?`
    case 'offer': return `${team} is choosing prompts`
    case 'keep': return `${team} writer is picking a prompt`
    case 'clue': return s.stopped ? `${team} called Stop` : `${team} writer is writing`
    case 'guess': return s.holder ? `${nameOf(s.holder)} is spelling the guess` : `${team} is guessing`
    case 'over': return s.winner ? `${TEAM_LABEL[s.winner]} wins` : 'Both teams lose'
  }
}

type NowFrame = { step: InkStepView; turn: InkTeamName; roster: InkRoster; me: { team: InkTeamName; role: 'writer' | 'guesser' } }

export function nowLine(frame: NowFrame, playerId: string, nameOf: (id: string) => string): { mine: boolean; text: string } {
  const s = frame.step
  const team = TEAM_LABEL[frame.turn]
  const ours = frame.me.team === frame.turn
  const writer = frame.me.role === 'writer'
  const guesser = ours && !writer
  const turnWriter = nameOf(frame.roster[frame.turn].writer)
  const wait = (text: string) => ({ mine: false, text })
  const act = (text: string) => ({ mine: true, text })
  switch (s.at) {
    case 'choosing': {
      const other = frame.me.team === 'sun' ? 'moon' : 'sun'
      return writer
        ? act(`Agree on the secret word with ${nameOf(frame.roster[other].writer)}.`)
        : wait(`${nameOf(frame.roster.sun.writer)} and ${nameOf(frame.roster.moon.writer)} are picking the secret word.`)
    }
    case 'choose':
      if (guesser) return act('Vote: Ask for a clue, or Guess the word.')
      return wait(ours ? 'Your team is voting: ask or guess.' : `${team} is voting: ask or guess.`)
    case 'offer':
      if (guesser) return act(`Pick two prompts. ${turnWriter} answers one of them.`)
      return wait(ours ? 'Your team is picking two prompts for you.' : `${team} is picking prompts.`)
    case 'keep':
      if (ours && writer) return act('Keep the prompt you want to answer.')
      return wait(ours ? `${turnWriter} is choosing which of these to answer.` : `${turnWriter} is choosing a prompt.`)
    case 'clue':
      if (ours && writer) return act(s.stopped ? 'Stop is called. Finish this letter, then press Done.' : 'Write your answer, one letter at a time. End clue when it is complete.')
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
    case 'over': return wait(s.winner ? `${TEAM_LABEL[s.winner]} wins` : 'Both teams lose')
  }
}

export function lastMiss(pad: Record<InkTeamName, InkRowView[]>, frame: { step: InkStepView; turn: InkTeamName; row: number }): { team: InkTeamName; letters: string[] } | null {
  if (frame.step.at === 'over' || frame.step.at === 'choosing' || pad[frame.turn][frame.row]?.kind) return null
  const team = frame.turn === 'sun' ? 'moon' : 'sun'
  const last = pad[team].findLast((row) => row.kind !== null)
  return last?.kind === 'guess' && last.wrong ? { team, letters: last.letters } : null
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

type TurnView = { turn: InkTeamName; row: number; step: InkStepView }
type InkPadView = Record<InkTeamName, InkRowView[]>


export type StepState = 'done' | 'now' | 'next' | 'skip' | 'miss'
export type TurnStep = { id: string; label: string; state: StepState; alt?: true }

const STEP_ORDER = [
  { at: 'peekPick', id: 'peek', label: 'Peek a clue' },
  { at: 'peekWrite', id: 'letter', label: 'Add a letter' },
  { at: 'choose', id: 'vote', label: 'Ask or guess' },
  { at: 'offer', id: 'prompts', label: 'Pick prompts' },
  { at: 'keep', id: 'keep', label: 'Keep one' },
  { at: 'clue', id: 'write', label: 'Write' },
] as const

function peeksThisTurn(view: TurnView, pad: InkPadView | null, peekRows: Record<InkTeamName, number[]>): boolean {
  if (!peekRows[view.turn].includes(view.row + 1)) return false
  if (view.step.at === 'peekPick' || view.step.at === 'peekWrite') return true
  return !!pad && (['sun', 'moon'] as const).some((team) => pad[team].some((row, i) =>
    row.kind === 'clue' && !row.ended && row.strokes.length > 0 && !(team === view.turn && i === view.row)))
}

export function turnSteps(view: TurnView, pad: InkPadView | null, peekRows: Record<InkTeamName, number[]> = INK_PEEK_ROWS): TurnStep[] {
  const at = view.step.at
  if (at === 'choosing' || at === 'over') return []
  const path = STEP_ORDER.filter((step) => step.at !== 'peekPick' && step.at !== 'peekWrite' || peeksThisTurn(view, pad, peekRows))
  const vote = path.findIndex((step) => step.at === 'choose')
  const now = at === 'guess' ? vote + 0.5 : path.findIndex((step) => step.at === at)
  const steps: TurnStep[] = path.map((step, i) => ({
    id: step.id, label: step.label,
    state: i < now ? 'done' : i === now ? 'now' : at === 'guess' ? 'skip' : 'next',
  }))
  const spell: StepState = at === 'guess' ? 'now' : now > vote ? 'skip' : 'next'
  return [...steps, { id: 'spell', label: 'Spell the word', state: spell, alt: true }]
}

const listOf = (names: string[], type: 'conjunction' | 'disjunction' = 'conjunction') =>
  new Intl.ListFormat('en-GB', { type }).format(names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names)

export type InkCall = { team: InkTeamName | null; action: string; line: string; miss?: true }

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
    case 'choose': return { team, action: 'Ask or guess', line: `${crew} vote: ask ${writer} for a clue, or guess the word.` }
    case 'offer': return { team, action: 'Picking prompts', line: `${crew} pick two prompts for ${writer}.` }
    case 'keep': return { team, action: 'Keeping one', line: `${writer} keeps one of the two prompts.` }
    case 'clue': return s.stopped
      ? { team, action: 'Stop', line: `Stop is called. ${writer} ends the clue.` }
      : { team, action: 'Writing', line: `${writer} writes. ${crew} can press Stop.` }
    case 'guess': return { team, action: 'Guessing', line: `${s.holder ? nameOf(s.holder) : guessers.length ? listOf(guessers, 'disjunction') : TEAM_LABEL[team]} spells the word. A wrong letter ends the turn.` }
    case 'over': return s.winner
      ? { team: s.winner, action: 'Wins', line: `${listOf([view.roster[s.winner].writer, ...view.roster[s.winner].guessers].map(nameOf))} found the word.` }
      : { team: null, action: 'Nobody found it', line: 'The pad is full. Both teams lose.' }
  }
}

export const MISS_HOLD_MS = 1_000

export const heldMiss = (frame: { miss: InkMissView | null }, now: number): InkMissView | null =>
  frame.miss && now < frame.miss.at + MISS_HOLD_MS ? frame.miss : null

export function inkLight(state: State, frame: MinigameFrame | null, now: number): MatchLight {
  if (state.minigame?.phase === 'ready') return { light: 'house' }
  if (frame?.id !== 'ink' || frame.role !== 'board') return { light: 'standby' }
  const miss = heldMiss(frame, now)
  if (miss) return { light: 'red', until: miss.at + MISS_HOLD_MS }
  const s = frame.step
  if (s.at === 'choosing') return { light: 'standby' }
  if (s.at === 'over') return { light: s.winner ? 'gold' : 'red' }
  return { light: 'spot', color: `var(--team-${frame.turn})` }
}
