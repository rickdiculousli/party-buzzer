import { FINAL_AFTER_BUST_MS } from '../../client/poker.ts'
import { newState } from '../../server/state.ts'
import {
  JOIN_GAP_MS,
  duelCues,
  joinGain,
  joinRate,
  nameClaimCue,
  planMoment,
  pourCues,
  tickCue,
  tickGain,
  type MomentPlan,
  type ScheduledCue,
} from '../../shared/choreography.ts'
import { LANDSLIDE, LANDSLIDE_MS } from '../../shared/landslide.ts'
import { LINK_MS } from '../../shared/link.ts'
import { NAME_MS } from '../../shared/name.ts'
import { encodeOrder } from '../../shared/order.ts'
import { encodePin, pinCaughtKms } from '../../shared/pin.ts'
import type { Player, QuestionKind, Round, State } from '../../shared/protocol.ts'
import type { ScoresWall } from '../../shared/wall.ts'
import type { MomentAction, Story } from './story.ts'

const LOCK_BEAT_MS = 1000
const HEARD_FROM_S = 2

const clock = (beatMs: number): ScheduledCue[] =>
  Array.from({ length: HEARD_FROM_S + 1 }, (_, s) => ({
    cue: tickCue(s)!,
    offsetMs: -beatMs - s * 1000,
    gain: tickGain(s),
  }))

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

const choicePlan = (wrong: number, right: number): MomentPlan => {
  const choices = Array.from({ length: wrong + 1 }, (_, i) => `Opt ${i}`)
  const answers: Record<string, number> = {}
  for (let i = 0; i < right; i++) answers[`p${i}`] = 0
  for (let i = 0; i < wrong; i++) answers[`p${right + i}`] = 1
  return planMoment(room(wrong + right, { kind: 'choice', choices, truth: 0, answers, paid: paidMap(Array(right).fill(200)) }))!
}

const choice = (wrong: number, right: number): Story =>
  storyOf(choicePlan(wrong, right), { about: right ? `${right} had it` : 'Nobody had it', countdownBeatMs: LOCK_BEAT_MS })

const closestPlan = (guesses: number, gains: number[]): MomentPlan => {
  const answers = Object.fromEntries(Array.from({ length: guesses }, (_, i) => [`p${i}`, 100 + i * 10]))
  return planMoment(room(Math.max(guesses, gains.length), { kind: 'closest', truth: 100, guessed: guesses, answers, paid: paidMap(gains) }))!
}

export const closest = (guesses: number, gains: number[]): Story =>
  storyOf(closestPlan(guesses, gains), { about: guesses ? `${guesses} guesses` : 'Nobody guessed', countdownBeatMs: LOCK_BEAT_MS })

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

const orderPlan = (steps: number[][], left: number[], perfect: boolean, gains: number[]): MomentPlan => {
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
  return planMoment(
    room(total, {
      kind: 'order',
      truth: encodeOrder([1, 2, 3, 4]),
      ordering: { items: ['A', 'B', 'C', 'D'], steps },
      answers,
      paid: paidMap(gains),
    }),
  )!
}

export const order = (about: string, steps: number[][], left: number[], perfect: boolean, gains: number[]): Story =>
  storyOf(orderPlan(steps, left, perfect, gains), { about, countdownBeatMs: LOCK_BEAT_MS })

const linkPlan = (right: number, wrong: number): MomentPlan => {
  const total = right + wrong
  const locks = Object.fromEntries(Array.from({ length: total }, (_, i) => [`p${i}`, { shown: 3, at: 1000 + i, text: i < right ? 'hit' : 'miss' }]))
  const hits = Object.fromEntries(Array.from({ length: total }, (_, i) => [`p${i}`, i < right]))
  return planMoment(
    room(total, {
      kind: 'link',
      truth: 1,
      guessed: total,
      answer: 'Link',
      paid: paidMap(Array(right).fill(200)),
      link: { cards: ['A', 'B', 'C', 'D', 'E'], total: 5, at: 0, locks, hits, answer: 'Link' },
    }),
  )!
}

const link = (right: number, wrong: number): Story =>
  storyOf(linkPlan(right, wrong), { about: right ? `${right} had the link` : 'Nobody had the link', countdownBeatMs: LINK_MS.settle })

const namePlan = (said: number, missed: number, gains: number[]): MomentPlan => {
  const count = Math.max(gains.length, said > 0 ? 1 : 0)
  const claims = Array.from({ length: said }, (_, i) => ({ item: `Item ${i}`, by: `p${i % Math.max(1, count)}` }))
  return planMoment(
    room(count, {
      kind: 'name',
      truth: said,
      named: { total: said + missed, claims, missed: Array.from({ length: missed }, (_, i) => `Miss ${i}`) },
      paid: paidMap(gains),
    }),
  )!
}

export const name = (about: string, said: number, missed: number, gains: number[]): Story =>
  storyOf(
    namePlan(said, missed, gains),
    missed ? { about, countdownBeatMs: LOCK_BEAT_MS } : { about, bed: [-NAME_MS.clearedBeat - 2000, -NAME_MS.clearedBeat] },
  )

const pinPlan = (km: number[], gains: number[]): MomentPlan =>
  planMoment(
    room(Math.max(km.length, gains.length), {
      kind: 'pin',
      truth: encodePin(0, 0),
      guessed: km.length,
      ...(km.length > 0 && { nearest: Math.min(...km), caught: pinCaughtKms(km) }),
      paid: paidMap(gains),
    }),
  )!

export const pin = (km: number[], gains: number[]): Story =>
  storyOf(pinPlan(km, gains), { about: km.length ? `${km.length} pins` : 'Nobody pinned', countdownBeatMs: LOCK_BEAT_MS })

function landslidePlan(mode: 'fell' | 'summit' | 'swept-paid' | 'swept'): MomentPlan {
  const n = 8
  const sides = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, i % 2]))
  if (mode === 'fell') {
    const ledges = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, i < 4 ? 3 : 1]))
    const from = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, 2]))
    return planMoment(
      room(n, {
        kind: 'landslide',
        answers: sides,
        settledAt: undefined,
        climb: { text: 'Stmt', no: 1, total: 6, at: 10_000, ledges, from, knocks: {}, waves: {}, truth: 0 },
      }),
    )!
  }
  const rose = mode === 'summit' ? 8 : mode === 'swept-paid' ? 3 : 0
  const ledges = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, i < rose ? LANDSLIDE.summit : 1]))
  const from = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, 2]))
  const gains = mode === 'summit' ? [200, 200, 200, 200] : mode === 'swept-paid' ? [200, 200, 200] : []
  return planMoment(
    room(n, {
      kind: 'landslide',
      truth: 0,
      answers: sides,
      paid: paidMap(gains),
      climb: { text: 'Stmt', no: 6, total: 6, at: 10_000, ledges, from, knocks: {}, waves: {} },
    }),
  )!
}

const landslideStory = (about: string, mode: 'fell' | 'summit' | 'swept-paid' | 'swept'): Story =>
  storyOf(landslidePlan(mode), { about })

function scoresPlan(wall: Pick<ScoresWall, 'lead' | 'rows' | 'call'>): MomentPlan {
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
  return planMoment(s)!
}

export const counted = (about: string, wall: Pick<ScoresWall, 'lead' | 'rows' | 'call'>): Story =>
  storyOf(scoresPlan(wall), { about })

const wallBeat = (scores: [before: number, after: number][], kind: 'leader' | 'tie' | 'state'): Pick<ScoresWall, 'lead' | 'rows' | 'call'> => ({
  lead: 0,
  rows: scores.map(([before, after], i) => ({
    key: `p${i}`,
    name: `P${i}`,
    before,
    after,
    gain: after - before,
    placeBefore: 1,
    placeAfter: 1,
    moved: 0,
  })),
  call: kind === 'state' ? { kind, text: '' } : { kind, names: ['P1'], keys: ['p1'], fresh: true },
})

const beat = (about: string, scores: [before: number, after: number][], kind: 'leader' | 'tie' | 'state'): Story =>
  counted(about, wallBeat(scores, kind))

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
    planMoment(
      room(2, {
        kind: 'shown',
        award: { name: 'P0', playerId: 'p0', points: -200, penalty: true },
        answer: 'Paris',
        penaltyAt: 10_000,
        settledAt: 10_000,
        answerAt: 10_000,
      }),
    )!,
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
  pin: {
    won: pin([240, 570, 880, 1950], [200, 100]),
    one: pin([100], [200]),
    close: pin([60, 70, 80, 90, 100, 110, 120, 130], [200, 100, 100, 100]),
    edge: pin([100, 950, 2900], [200, 100]),
    far: pin([4200, 6100, 9000], [200, 100]),
    nobody: pin([], []),
  },
  landslide: {
    fell: landslideStory('Half the room is knocked down', 'fell'),
    summit: landslideStory('The last climbers reach the top', 'summit'),
    'swept-paid': landslideStory('The mountain comes down past the climbers at the top', 'swept-paid'),
    swept: landslideStory('The mountain comes down', 'swept'),
  },
  scores: {
    leader: beat('Three are counted and the lead changes', [[600, 600], [400, 1100], [100, 800], [0, 700]], 'leader'),
    tie: beat(
      'Twelve are counted and the top is tied',
      Array.from({ length: 12 }, (_, k): [number, number] => [k * 50, 1200 - Math.max(1, k) * 80]),
      'tie',
    ),
    loss: beat('One gains, one loses and the lead stands', [[600, 800], [500, 300]], 'state'),
    still: beat('One is counted and the lead stands', [[600, 900], [100, 100]], 'state'),
  },
}

const LEAD_S = 0.5
const placed = (cues: readonly ScheduledCue[], fromMs = 0, cutMs?: number): MomentAction[] =>
  cues.map(({ cue, rateScale, gain, offsetMs = 0 }) => ({
    at: LEAD_S + (fromMs + offsetMs) / 1000,
    cue,
    ...(rateScale !== undefined && { rateScale }),
    ...(gain !== undefined && { gain }),
    ...(cutMs !== undefined && { cutAt: LEAD_S + cutMs / 1000 }),
  }))

const withoutPours = (plan: MomentPlan) => plan.cues.filter((c) => c.semantic !== 'points')
const CROWD = 8

export type MomentScript = { about: string; actions: MomentAction[] }

export const MOMENTS: Record<string, MomentScript> = {
  'landslide-fall': {
    about: 'The last three seconds of a statement, the rocks, half the room knocked down and half climbing.',
    actions: [
      ...placed([{ cue: 'rumble', offsetMs: 0 }], 0, LANDSLIDE_MS.warn),
      ...placed(landslidePlan('fell').cues, LANDSLIDE_MS.warn),
    ],
  },
  'landslide-summit': {
    about: 'The last three seconds of a statement, rocks drop, a climber reaches the summit and cracks the mountain.',
    actions: [
      ...placed([{ cue: 'rumble', offsetMs: 0 }], 0, LANDSLIDE_MS.warn),
      ...placed(withoutPours(landslidePlan('summit')), LANDSLIDE_MS.warn),
    ],
  },
  'landslide-sweep': {
    about: 'The mountain comes down and everyone below the summit falls.',
    actions: placed(withoutPours(landslidePlan('swept-paid'))),
  },
  'choice-reveal': { about: 'Three wrong lamps go out and the right one is thrown on.', actions: placed(withoutPours(choicePlan(3, CROWD))) },
  'choice-nobody': { about: 'Five wrong lamps go out, the right one is thrown on and nobody had it.', actions: placed(withoutPours(choicePlan(5, 0))) },
  'closest-reveal': { about: 'Eight guesses are plucked along the wire and the truth is wound up to its mark.', actions: placed(withoutPours(closestPlan(CROWD, [200]))) },
  'closest-nobody': { about: 'Nobody guessed: the truth is wound up and the wire is let go.', actions: placed(withoutPours(closestPlan(0, []))) },
  'order-reveal': { about: 'Tiles turn one by one, the last two together, and the finished row plays.', actions: placed(withoutPours(orderPlan([[3], [2], [0, 1]], [5, 2, 2], true, [200]))) },
  'order-near': { about: 'The last perfect row falls on the second tile, and some places still pay.', actions: placed(withoutPours(orderPlan([[3], [2], [0, 1]], [2, 0, 0], false, [100]))) },
  'order-nobody': { about: 'Every row falls on the first tile and nobody is paid.', actions: placed(withoutPours(orderPlan([[0], [1, 2, 3]], [0, 0], false, []))) },
  'name-race': {
    about: 'Three players take turns naming, one on a streak of three.',
    actions: placed(['a', 'b', 'c', 'a', 'a', 'a', 'b'].map((_, i, by) => ({ cue: nameClaimCue(by.slice(0, i + 1)), offsetMs: i * 900 }))),
  },
  'name-reveal': { about: 'The unsaid tiles riffle over, then whoever named the most lights up on home.', actions: placed(withoutPours(namePlan(6, 10, [200]))) },
  'name-full': { about: 'Every answer was named.', actions: placed(withoutPours(namePlan(8, 0, [200]))) },
  'link-reveal': { about: 'The link lands above the five cards.', actions: placed(withoutPours(linkPlan(4, 4))) },
  'link-nobody': { about: 'The link lands and nobody had it.', actions: placed(withoutPours(linkPlan(0, 6))) },
  'duel-seated': {
    about: 'The lights come up on two players and their names meet.',
    actions: placed(duelCues({ rule: 'vote', pool: [], missed: [] }, { rule: 'vote', pool: [], missed: [], seated: ['a', 'b'] })),
  },
  'ink-guess': {
    about: 'Four letters are typed and the last one is wrong.',
    actions: placed([
      ...[1, 1.122, 1.26, 1.335].map((rateScale, i): ScheduledCue => ({ cue: 'ink-key', rateScale, offsetMs: i * 1100 })),
      { cue: 'ink-brownout', offsetMs: 4400 },
    ]),
  },
  'poker-over': {
    about: 'The last player busts and the winner takes the table.',
    actions: placed([{ cue: 'poker-bust' }, { cue: 'poker-final', offsetMs: FINAL_AFTER_BUST_MS }]),
  },
  'pin-reveal': {
    about: 'Pins drop on the atlas, the wall zooms in, and the ring catches the nearest pins.',
    actions: placed(withoutPours(pinPlan([240, 570, 880, 1950], [200]))),
  },
  'scores-leader': {
    about: 'Three players are counted, the rows climb and a new leader is called.',
    actions: placed(scoresPlan(wallBeat([[600, 600], [400, 1100], [100, 800], [0, 700]], 'leader')).cues),
  },
  'scores-crowd': {
    about: 'Twelve players are counted and the top is tied.',
    actions: placed(scoresPlan(wallBeat(Array.from({ length: 12 }, (_, k) => [k * 50, 1200 - Math.max(1, k) * 80]), 'tie')).cues),
  },
  'scores-still': {
    about: 'One player is counted, nobody changes place and the lead stands.',
    actions: placed(scoresPlan(wallBeat([[600, 900], [100, 100]], 'state')).cues),
  },
  'standings-paid': { about: 'Eight players score at once.', actions: placed(pourCues(Array(CROWD).fill(100))) },
  'lobby-rush': {
    about: 'Eight players join together.',
    actions: placed(Array.from({ length: CROWD }, (_, i) => ({ cue: 'join', offsetMs: i * JOIN_GAP_MS, rateScale: joinRate(i), gain: joinGain(CROWD) }))),
  },
}
