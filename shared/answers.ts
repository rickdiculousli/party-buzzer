import type { PlayerId, Round, State } from './protocol.ts'
import { closestAwards, closestOff } from './scoring.ts'
import { atSummit, climbPays, nextStatement, seated, type Statement } from './landslide.ts'
import { isValidOrder, orderPays, orderRevealSteps, type Ordering } from './order.ts'
import { nameCleared, nameCount, namePays } from './name.ts'

export type AnswerKind = 'choice' | 'closest' | 'landslide' | 'order' | 'name'

export type AnswerOpen = Pick<Round, 'window' | 'choices' | 'unit' | 'plain' | 'closesAt' | 'named'> & { statement?: Statement; ordering?: Ordering }

type AnswerRule = {
  valid: (r: Round, value: number) => boolean
  done: (r: Round, playerId: PlayerId) => boolean
  pays: (r: Round, truth: number) => Record<PlayerId, number>
  hit: (r: Round, playerId: PlayerId) => boolean
  facts?: (r: Round, truth: number) => Partial<Round>
  open?: (r: Round, opening: AnswerOpen, who: PlayerId[], at: number) => Partial<Round>
}

const locked = (r: Round, id: PlayerId) => r.answers?.[id] !== undefined

export const ANSWERS: Record<AnswerKind, AnswerRule> = {
  choice: {
    valid: (r, value) => Number.isInteger(value) && value >= 0 && value < (r.choices?.length ?? 0),
    done: locked,
    pays: (r, truth) => Object.fromEntries(Object.entries(r.answers ?? {}).filter(([, a]) => a === truth).map(([id]) => [id, r.value])),
    hit: () => true,
  },
  closest: {
    valid: (_r, value) => Number.isFinite(value),
    done: locked,
    pays: (r, truth) => closestAwards(r.answers ?? {}, truth, r.value),
    hit: (r, id) => closestOff(r.answers?.[id] ?? NaN, r.truth ?? NaN) === r.nearest,
    facts: (r, truth) => {
      const offs = Object.values(r.answers ?? {}).map((a) => closestOff(a, truth))
      return { guessed: offs.length, ...(offs.length && { nearest: Math.min(...offs) }) }
    },
  },
  landslide: {
    valid: (_r, value) => value === 0 || value === 1,
    done: (r, id) => atSummit(r.climb, id),
    pays: (r) => (r.climb ? climbPays(r.climb) : {}),
    hit: (r, id) => atSummit(r.climb, id),
    open: (r, { statement }, who, at) => (statement ? { climb: nextStatement(r.climb, statement, who, at), answers: seated(r.answers, who) } : {}),
  },
  order: {
    valid: (_r, value) => isValidOrder(value),
    done: locked,
    pays: (r, truth) => orderPays(r.answers ?? {}, truth, r.value),
    hit: (r, id) => r.truth !== undefined && r.answers?.[id] === r.truth,
    facts: (r, truth) => (r.ordering ? { ordering: { ...r.ordering, steps: orderRevealSteps(truth, r.answers ?? {}) } } : {}),
    open: (_r, { ordering }) => (ordering ? { ordering } : {}),
  },
  name: {
    valid: (_r, value) => Number.isInteger(value) && value >= 0,
    done: (r) => nameCleared(r.named),
    pays: (r) => (r.named ? namePays(r.named.claims, r.value) : {}),
    hit: (r, id) => nameCount(r.named, id) > 0,
  },
}

export function everyoneAnswers(kind: string | undefined): kind is AnswerKind {
  return kind !== undefined && Object.hasOwn(ANSWERS, kind)
}

export function answerers(state: State): PlayerId[] {
  const r = state.round
  return state.players
    .filter((p) => p.connected)
    .filter((p) => !r.buzzable || r.buzzable.includes(p.id))
    .filter((p) => !state.effects.some((e) => e.kind === 'frozen' && e.playerId === p.id && e.attemptId === r.attemptId))
    .map((p) => p.id)
}

export function allAnswered(state: State): boolean {
  const r = state.round
  if (!everyoneAnswers(r.kind)) return false
  const { done } = ANSWERS[r.kind]
  const who = answerers(state)
  return who.length > 0 && who.every((id) => done(r, id))
}

export type AnswerMsg = { questionId: string; window: number; value: number | null; draft?: true; text?: string; seq?: number }

export const answerAct = (r: Pick<Round, 'questionId' | 'window'> | undefined, value: number | null, draft?: true) => ({
  t: 'act' as const,
  act: 'answer',
  data: { questionId: r?.questionId ?? '', window: r?.window ?? 0, value, ...(draft && { draft }) } satisfies AnswerMsg,
})

export function answerBlockReason(state: State, playerId: PlayerId, msg: AnswerMsg, at = Date.now()): string | null {
  const r = state.round
  if (!everyoneAnswers(r.kind) || r.window === undefined || r.truth !== undefined) return 'not-answering'
  if (msg.questionId !== r.questionId || msg.window !== r.window) return 'stale'
  if (msg.value !== null && !ANSWERS[r.kind].valid(r, msg.value)) return 'invalid'
  if (r.closesAt !== undefined && at >= r.closesAt) return 'closed'
  if (ANSWERS[r.kind].done(r, playerId)) return 'answered'
  if (!answerers(state).includes(playerId)) return 'not-eligible'
  return null
}
