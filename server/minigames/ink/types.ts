import { INK_PEEK_ROWS } from '../../../shared/protocol.ts'
import type { InkBallotView, InkPoint, InkRoster, InkStepView, InkRowView, InkStrokeView, InkTeamName, PlayerId } from '../../../shared/protocol.ts'
import type { InputOutcome } from '../definition.ts'
import type { InkCards } from './cards.ts'

export const INK_ROWS = 8
export const HAND_SIZE = 7
export const ASK_DRAW = 2
export const PEEK_ROWS = INK_PEEK_ROWS
export const TEAMS: InkTeamName[] = ['sun', 'moon']

export type Outcome = InputOutcome

export type InkStroke = InkStrokeView
export type InkRow = InkRowView

export type InkStep =
  | { at: 'choosing' }
  | { at: 'peekPick' }
  | { at: 'peekWrite'; team: InkTeamName; row: number; from: number }
  | { at: 'choose' }
  | { at: 'offer' }
  | { at: 'keep'; offered: [number, number] }
  | { at: 'clue'; prompt: number; stopped: boolean }
  | { at: 'guess'; holder: PlayerId | null }
  | { at: 'over'; winner: InkTeamName | null }

export type InkVote = { player: PlayerId; choice: string; seq: number }

export type InkWorld = {
  rand: () => number
  tick: number
  cards: InkCards
  roster: InkRoster
  deck: number[]
  discard: Record<InkTeamName, number[]>
  hands: Record<InkTeamName, number[]>
  asked: Record<InkTeamName, number[]>
  redrawn: Record<InkTeamName, boolean>
  wordCard: string[]
  picks: Partial<Record<InkTeamName, number>>
  secret: string | null
  pad: Record<InkTeamName, InkRow[]>
  padVersion: number
  sentVersion: number
  nextPadTick: number
  turn: InkTeamName
  row: number
  step: InkStep
  votes: InkVote[]
  voteSeq: number
  live: Record<PlayerId, InkPoint[]>
  undoable: { team: InkTeamName; row: number; player: PlayerId } | null
  miss: { team: InkTeamName; row: number; holder: PlayerId; tick: number } | null
  decided: { step: InkStepView; ballot: InkBallotView; tick: number; after: InkStep } | null
  inkOps: Record<PlayerId, number>
}
