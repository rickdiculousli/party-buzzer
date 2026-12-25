import type { PracticeFeedback } from '../arrival-feedback.ts'
import type { TimedReaction } from '../reactions.ts'
import type { MinigameFrame, State } from '../../shared/protocol.ts'
import type { Link } from '../link.ts'
import type { NamePadPreview } from '../NamePad.tsx'

export type ReviewPhone = {
  playerId: string
  label: string
  state: State
  pressed: boolean
  selected?: number
  namePreview?: NamePadPreview
  frame?: MinigameFrame
  connected?: boolean
  link?: Link
}

export type ReviewPresentation = {
  now: number
  open: boolean
  settled: boolean
  retired: boolean
  revealing?: 'dark' | 'lit'
}

export type ReviewScenario = {
  id: string
  label: string
  board: State
  boardFrame?: MinigameFrame
  practice?: PracticeFeedback
  practiceNow?: number
  reactions?: TimedReaction[]
  phones: ReviewPhone[]
  presentation: ReviewPresentation
}

export type ReviewBounds = { x: number; y: number; width: number; height: number }

export type Annotation = {
  id: string
  scenarioId: string
  surface: 'board' | 'phone'
  playerId?: string
  text: string
  targetId?: string
  targetText?: string
  bounds: ReviewBounds
  scroll: { x: number; y: number }
  status: 'open' | 'sent' | 'resolved'
  batchId?: string
  outcome?: string
  message?: string
}

export type ReviewDraft = {
  version: 1
  annotations: Annotation[]
}

export type ReviewSelection = Omit<Annotation, 'id' | 'text' | 'status'>
