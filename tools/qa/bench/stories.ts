import { newState } from '../../../server/state.ts'
import { planMoment, tickCue, tickGain, type MomentPlan, type ScheduledCue } from '../../../shared/choreography.ts'
import { LANDSLIDE } from '../../../shared/landslide.ts'
import { LINK_MS } from '../../../shared/link.ts'
import { NAME_MS } from '../../../shared/name.ts'
import { encodeOrder } from '../../../shared/order.ts'
import { encodePin, pinCaughtKms } from '../../../shared/pin.ts'
import type { Player, QuestionKind, Round, State } from '../../../shared/protocol.ts'
import type { ScoresWall } from '../../../shared/wall.ts'
import type { Story } from './story.ts'

const LOCK_BEAT_MS = 1000
const HEARD_FROM_S = 2

const clock = (beatMs: number): ScheduledCue[] =>
  Array.from({ length: HEARD_FROM_S + 1 }, (_, s) => ({ cue: tickCue(s)!, offsetMs: -beatMs - s * 1000, gain: tickGain(s) }))

export function storyOf(
  plan: MomentPlan,
  { about, countdownBeatMs, bed }: { about: string; countdownBeatMs?: number; bed?: [number, number] },
): Story {
  const shift = plan.storyOriginMs ?? 0
  const prefix = countdownBeatMs !== undefined ? clock(countdownBeatMs) : []
  const bedSpan: [number, number] | undefined =
    bed ?? (countdownBeatMs !== undefined ? [-countdownBeatMs - HEARD_FROM_S * 1000 - 500, -countdownBeatMs] : undefined)
  return {
    about,
    cues: [...prefix, ...plan.cues.map((c): ScheduledCue => ({ ...c, offsetMs: c.offsetMs - shift }))],
    ...(bedSpan && { bed: bedSpan }),
    answerAt: plan.milestones.answerAtMs - shift,
    doneAt: plan.milestones.doneAtMs - shift,
    ...(plan.lands && { lands: plan.lands }),
    ...(plan.tuneless && { tuneless: true as const }),
    ...(plan.wonBy && { wonBy: plan.wonBy }),
    played: plan.played,
    ...(plan.holds.length > 0 && { holds: plan.holds.map(([a, b]): [number, number] => [a - shift, b - shift]) }),
    ...(plan.counts && { counts: true as const }),
    ...(plan.open && { open: true as const }),
  }
}

function players(count: number): Player[] {
  return Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `P${i}`, hue: i % 8, connected: true }))
}

function room(count: number, round: Partial<Round>): State {
  const s = newState()
  s.players = players(count)
  Object.assign(s.round, { questionId: 'q1', attemptId: 'a1', settledAt: 10_000, phase: 'IDLE' as const, ...round })
  return s
}

function paidMap(gains: number[]): Record<string, number> {
  return Object.fromEntries(gains.map((g, i) => [`p${i}`, g]))
}

const choice = (wrong: number, right: number): Story => {
  const choices = Array.from({ length: wrong + 1 }, (_, i) => `Opt ${i}`)
  const answers: Record<string, number> = {}
  for (let i = 0; i < right; i++) answers[`p${i}`] = 0
  for (let i = 0; i < wrong; i++) answers[`p${right + i}`] = 1
  const s = room(wrong + right, { kind: 'choice', choices, truth: 0, answers, paid: paidMap(Array(right).fill(200)) })
  return storyOf(planMoment(s)!, { about: right ? `${right} had it` : 'Nobody had it', countdownBeatMs: LOCK_BEAT_MS })
}

export const closest = (guesses: number, gains: number[]): Story => {
  const answers = Object.fromEntries(Array.from({ length: guesses }, (_, i) => [`p${i}`, 100 + i * 10]))
  const s = room(Math.max(guesses, gains.length), { kind: 'closest', truth: 100, guessed: guesses, answers, paid: paidMap(gains) })
  return storyOf(planMoment(s)!, { about: guesses ? `${guesses} guesses` : 'Nobody guessed', countdownBeatMs: LOCK_BEAT_MS })
}

function orderPerm(keep: Set<number>): number {
  const perm = [0, 0, 0, 0]
  const miss = [0, 1, 2, 3].filter((p) => !keep.has(p))
  for (const p of keep) perm[p] = p + 1
  if (miss.length === 1) {
    perm[miss[0]!] = 0
    return encodeOrder(perm)
  }
  miss.forEach((p, i) => {
    perm[p] = miss[(i + 1) % miss.length]! + 1
  })
  return encodeOrder(perm)
}

export const order = (about: string, steps: number[][], left: number[], perfect: boolean, gains: number[]): Story => {
  const total = Math.max(left[0] ?? 0, gains.length, steps.length > 1 && (left[0] ?? 0) === 0 ? 1 : 0)
  const answers: Record<string, number> = {}
  for (let i = 0; i < total; i++) {
    const keep = new Set<number>()
    let reached = -1
    for (let k = 0; k < steps.length; k++) {
      if (i < (left[k] ?? 0)) reached = k
      else break
    }
    if (perfect && reached === steps.length - 1) {
      for (const p of [0, 1, 2, 3]) keep.add(p)
    } else if (reached >= 0) {
      for (let k = 0; k <= reached; k++) for (const p of steps[k]!) keep.add(p)
    }
    answers[`p${i}`] = orderPerm(keep)
  }
  const s = room(total, {
    kind: 'order',
    truth: encodeOrder([1, 2, 3, 4]),
    ordering: { items: ['A', 'B', 'C', 'D'], steps },
    answers,
    paid: paidMap(gains),
  })
  return storyOf(planMoment(s)!, { about, countdownBeatMs: LOCK_BEAT_MS })
}

const link = (right: number, wrong: number): Story => {
  const total = right + wrong
  const locks = Object.fromEntries(Array.from({ length: total }, (_, i) => [`p${i}`, { shown: 3, at: 1000 + i, text: i < right ? 'hit' : 'miss' }]))
  const hits = Object.fromEntries(Array.from({ length: total }, (_, i) => [`p${i}`, i < right]))
  const s = room(total, {
    kind: 'link',
    truth: 1,
    guessed: total,
    answer: 'Link',
    paid: paidMap(Array(right).fill(200)),
    link: { cards: ['A', 'B', 'C', 'D', 'E'], total: 5, at: 0, locks, hits, answer: 'Link' },
  })
  return storyOf(planMoment(s)!, { about: right ? `${right} had the link` : 'Nobody had the link', countdownBeatMs: LINK_MS.settle })
}

export const name = (about: string, said: number, missed: number, gains: number[]): Story => {
  const count = Math.max(gains.length, said > 0 ? 1 : 0)
  const claims = Array.from({ length: said }, (_, i) => ({ item: `Item ${i}`, by: `p${i % Math.max(1, count)}` }))
  const s = room(count, {
    kind: 'name',
    truth: said,
    named: { total: said + missed, claims, missed: Array.from({ length: missed }, (_, i) => `Miss ${i}`) },
    paid: paidMap(gains),
  })
  return storyOf(
    planMoment(s)!,
    missed
      ? { about, countdownBeatMs: LOCK_BEAT_MS }
      : { about, bed: [-NAME_MS.clearedBeat - 2000, -NAME_MS.clearedBeat] },
  )
}

export const pin = (km: number[], gains: number[]): Story => {
  const s = room(Math.max(km.length, gains.length), {
    kind: 'pin',
    truth: encodePin(0, 0),
    guessed: km.length,
    ...(km.length > 0 && { nearest: Math.min(...km), caught: pinCaughtKms(km) }),
    paid: paidMap(gains),
  })
  return storyOf(planMoment(s)!, { about: km.length ? `${km.length} pins` : 'Nobody pinned', countdownBeatMs: LOCK_BEAT_MS })
}

function landslideStory(about: string, mode: 'fell' | 'summit' | 'swept-paid' | 'swept'): Story {
  const n = 8
  const sides = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, i % 2]))
  if (mode === 'fell') {
    const ledges = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, i < 4 ? 3 : 1]))
    const from = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, 2]))
    const s = room(n, {
      kind: 'landslide',
      answers: sides,
      settledAt: undefined,
      climb: { text: 'Stmt', no: 1, total: 6, at: 10_000, ledges, from, knocks: {}, waves: {}, truth: 0 },
    })
    return storyOf(planMoment(s)!, { about })
  }
  const rose = mode === 'summit' ? 8 : mode === 'swept-paid' ? 3 : 0
  const ledges = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, i < rose ? LANDSLIDE.summit : 1]))
  const from = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, 2]))
  const gains = mode === 'summit' ? [200, 200, 200, 200] : mode === 'swept-paid' ? [200, 200, 200] : []
  const s = room(n, {
    kind: 'landslide',
    truth: 0,
    answers: sides,
    paid: paidMap(gains),
    climb: { text: 'Stmt', no: 6, total: 6, at: 10_000, ledges, from, knocks: {}, waves: {} },
  })
  return storyOf(planMoment(s)!, { about })
}

export const counted = (about: string, wall: Pick<ScoresWall, 'lead' | 'rows' | 'call'>): Story => {
  const s = newState()
  s.players = wall.rows.map((r, i) => ({ id: r.key, name: r.name, hue: i % 8, connected: true }))
  s.scores = Object.fromEntries(wall.rows.map((r) => [r.key, r.after]))
  const gains = Object.fromEntries(wall.rows.filter((r) => r.gain !== 0).map((r) => [r.key, r.gain]))
  const still = wall.rows.every((r, i) => i === 0 || wall.rows[i - 1]!.after >= r.after)
  const call = wall.call
  s.scoresBeat = {
    id: 'beat-1',
    at: 10_000,
    game: 'trivia',
    gains,
    winners: call.kind === 'leader' || call.kind === 'tie' ? call.keys.map((k, i) => ({ key: k, name: call.names[i]! })) : [],
    still,
    ...(wall.lead > 0 && { match: true as const }),
  }
  return storyOf(planMoment(s)!, { about })
}

const beat = (about: string, scores: [before: number, after: number][], kind: 'leader' | 'tie' | 'state'): Story => {
  const wall: Pick<ScoresWall, 'lead' | 'rows' | 'call'> = {
    lead: 0,
    rows: scores.map(([before, after], i) => ({ key: `p${i}`, name: `P${i}`, before, after, gain: after - before, placeBefore: 1, placeAfter: 1, moved: 0 })),
    call: kind === 'state' ? { kind, text: '' } : { kind, names: ['P1'], keys: ['p1'], fresh: true },
  }
  return counted(about, wall)
}

const BUZZED: Record<string, Story> = {
  won: storyOf(
    planMoment(room(2, { kind: 'shown', award: { name: 'P0', playerId: 'p0', points: 200 }, settledAt: 10_000 }))!,
    { about: 'The first buzz is right' },
  ),
  late: storyOf(
    planMoment(room(2, { kind: 'shown', answer: 'Paris', settledAt: 10_000, answerAt: 10_000 }))!,
    { about: 'Nobody buzzed and the answer follows the clock', countdownBeatMs: 0 },
  ),
  missed: storyOf(
    planMoment(room(2, {
      kind: 'shown',
      award: { name: 'P0', playerId: 'p0', points: -200, penalty: true },
      answer: 'Paris',
      penaltyAt: 10_000,
      settledAt: 10_000,
      answerAt: 10_000,
    }))!,
    { about: 'The last player to buzz is wrong' },
  ),
  shown: storyOf(
    planMoment(room(2, { kind: 'shown', answer: 'Paris', settledAt: 10_000, answerAt: 15_000 }))!,
    { about: 'The host shows the answer to a question nobody got' },
  ),
}

export const STORIES: Record<QuestionKind | 'scores', Record<string, Story>> = {
  choice: { won: choice(3, 3), crowd: choice(5, 8), one: choice(1, 1), nobody: choice(3, 0) },
  closest: { won: closest(6, [200, 100]), crowd: closest(12, [200, 100]), one: closest(1, [200]), nobody: closest(0, []) },
  order: {
    won: order('Two had the row', [[3], [2], [0, 1]], [5, 2, 2], true, [200, 200, 100, 50]),
    near: order('No perfect row, some places pay', [[3], [2], [0, 1]], [2, 0, 0], false, [100, 50]),
    nobody: order('Nobody had a place', [[0], [1, 2, 3]], [0, 0], false, []),
    empty: order('Nobody answered', [[0, 1, 2, 3]], [0], false, []),
  },
  link: { won: link(3, 3), crowd: link(8, 4), nobody: link(0, 6) },
  name: {
    few: name('Two answers went unsaid', 8, 2, [200, 100, 100]),
    some: name('Ten answers went unsaid', 6, 10, [200, 100, 100]),
    all: name('Every answer was said', 8, 0, [200, 100, 100]),
    nobody: name('Nobody said one', 0, 10, []),
  },
  shown: BUZZED,
  reveal: BUZZED,
  pin: { won: pin([240, 570, 880, 1950], [200, 100]), one: pin([100], [200]), close: pin([60, 70, 80, 90, 100, 110, 120, 130], [200, 100, 100, 100]), edge: pin([100, 950, 2900], [200, 100]), far: pin([4200, 6100, 9000], [200, 100]), nobody: pin([], []) },
  landslide: {
    fell: landslideStory('Half the room is knocked down', 'fell'),
    summit: landslideStory('The last climbers reach the top', 'summit'),
    'swept-paid': landslideStory('The mountain comes down past the climbers at the top', 'swept-paid'),
    swept: landslideStory('The mountain comes down', 'swept'),
  },
  scores: {
    leader: beat('Three are counted and the lead changes', [[600, 600], [400, 1100], [100, 800], [0, 700]], 'leader'),
    tie: beat('Twelve are counted and the top is tied', Array.from({ length: 12 }, (_, k): [number, number] => [k * 50, 1200 - Math.max(1, k) * 80]), 'tie'),
    loss: beat('One gains, one loses and the lead stands', [[600, 800], [500, 300]], 'state'),
    still: beat('One is counted and the lead stands', [[600, 900], [100, 100]], 'state'),
  },
}
