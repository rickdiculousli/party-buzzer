import type { PlayerId, Round, State } from './protocol.ts'
import { closestAwards, closestOff } from './scoring.ts'
import { atSummit, climbPays, nextStatement, seated, type Statement } from './landslide.ts'
import { isValidOrder, orderPays, orderRevealSteps, type Ordering } from './order.ts'
import { nameCleared, nameCount, namePays } from './name.ts'
import { LINK, linkPays, openLink, recordLinkLock, settleLinkFacts } from './link.ts'
import { isValidPin, pinDistanceCodes, pinCaughtKms, pinPays } from './pin.ts'

export type AnswerKind = 'choice' | 'closest' | 'landslide' | 'order' | 'name' | 'link' | 'pin'

export type AnswerValue = number | string

export type AnswerOpen = Pick<Round, 'window' | 'choices' | 'unit' | 'plain' | 'closesAt' | 'named'> & {
  statement?: Statement
  ordering?: Ordering
  cards?: string[]
  nextAt?: number
}

type AnswerRule = {
  valid: (r: Round, value: AnswerValue) => boolean
  validTruth?: (r: Round, truth: number) => boolean
  done: (r: Round, playerId: PlayerId) => boolean
  pays: (r: Round, truth: number, accepted?: string[]) => Record<PlayerId, number>
  hit: (r: Round, playerId: PlayerId) => boolean
  record?: (r: Round, playerId: PlayerId, value: AnswerValue, at: number) => Partial<Round>
  facts?: (r: Round, truth: number, accepted?: string[], answer?: string) => Partial<Round>
  open?: (r: Round, opening: AnswerOpen, who: PlayerId[], at: number) => Partial<Round>
}

const locked = (r: Round, id: PlayerId) => r.answers?.[id] !== undefined

export const ANSWERS: Record<AnswerKind, AnswerRule> = {
  choice: {
    valid: (r, value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < (r.choices?.length ?? 0),
    done: locked,
    pays: (r, truth) => Object.fromEntries(Object.entries(r.answers ?? {}).filter(([, a]) => a === truth).map(([id]) => [id, r.value])),
    hit: () => true,
  },
  closest: {
    valid: (_r, value) => typeof value === 'number' && Number.isFinite(value),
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
    valid: (_r, value) => typeof value === 'number' && isValidOrder(value),
    done: locked,
    pays: (r, truth) => orderPays(r.answers ?? {}, truth, r.value),
    hit: (r, id) => r.truth !== undefined && r.answers?.[id] === r.truth,
    facts: (r, truth) => (r.ordering ? { ordering: { ...r.ordering, steps: orderRevealSteps(truth, r.answers ?? {}) } } : {}),
    open: (_r, { ordering }) => (ordering ? { ordering } : {}),
  },
  name: {
    valid: (_r, value) => typeof value === 'number' && Number.isInteger(value) && value >= 0,
    done: (r) => nameCleared(r.named),
    pays: (r) => (r.named ? namePays(r.named.claims, r.value) : {}),
    hit: (r, id) => nameCount(r.named, id) > 0,
  },
  link: {
    valid: (_r, value) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= LINK.maxChars,
    validTruth: (r, truth) => !!r.link && truth === 1,
    done: locked,
    record: (r, id, value, at) => recordLinkLock(r, id, String(value), at),
    pays: (r, _truth, accepted) => (r.link ? linkPays(r.link, r.value, accepted ?? []) : {}),
    hit: (r, id) => !!r.link?.hits?.[id],
    facts: (r, _truth, accepted, answer) => (r.link ? settleLinkFacts(r.link, accepted ?? [], answer ?? '', r.value) : {}),
    open: (_r, { cards, nextAt }, _who, at) => (cards ? { link: openLink(cards, at, nextAt) } : {}),
  },
  pin: {
    valid: (_r, value) => typeof value === 'number' && isValidPin(value),
    done: locked,
    pays: (r, truth) => pinPays(r.answers ?? {}, truth, r.value),
    hit: (r, id) => {
      if (r.truth === undefined || r.nearest === undefined) return false
      const d = r.answers?.[id] !== undefined ? pinDistanceCodes(r.answers[id]!, r.truth) : null
      return d !== null && d === r.nearest
    },
    facts: (r, truth) => {
      const dists = Object.values(r.answers ?? {})
        .map((c) => pinDistanceCodes(c, truth))
        .filter((d): d is number => d !== null)
      return { guessed: dists.length, ...(dists.length && { nearest: Math.min(...dists), caught: pinCaughtKms(dists) }) }
    },
  },
}

export function everyoneAnswers(kind: string | undefined): kind is AnswerKind {
  return kind !== undefined && Object.hasOwn(ANSWERS, kind)
}

export function answerers(state: State): PlayerId[] {
  const r = state.round
  return state.players
    .filter((p) => p.connected || (r.kind === 'landslide' && r.answers?.[p.id] !== undefined))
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

export type AnswerMsg = { questionId: string; window: number; value: AnswerValue | null; draft?: true; text?: string; seq?: number }

export const answerAct = (r: Pick<Round, 'questionId' | 'window'> | undefined, value: AnswerValue | null, draft?: true) => ({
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
