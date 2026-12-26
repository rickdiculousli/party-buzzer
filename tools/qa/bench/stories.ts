import { TUNE } from '../../../client/sound.ts'
import { BEAT } from '../../../client/scores-beat.ts'
import { AWARD_POURS_MS, choiceRevealCues, closestRevealCues, deadAnswerCues, landslideCues, linkRevealCues, nameRevealCues, orderRevealCues, pinRevealCues, pourCues, scoresCues, tickCue, tickGain, type ScheduledCue, VERDICT_NOTE_MS } from '../../../client/board-cues.ts'
import { choiceTimes } from '../../../shared/choice.ts'
import { closestTimes } from '../../../shared/closest.ts'
import { LANDSLIDE, LANDSLIDE_MS } from '../../../shared/landslide.ts'
import { LINK_MS, linkTimes } from '../../../shared/link.ts'
import { NAME_MS, nameWinAt } from '../../../shared/name.ts'
import { ORDER_MS, orderRevealTimes } from '../../../shared/order.ts'
import { pinRevealTimes } from '../../../shared/pin.ts'
import { type QuestionKind, WON_BY } from '../../../shared/protocol.ts'
import type { LandslideWall, ScoresWall } from '../../../shared/wall.ts'
import type { Story } from './story.ts'

const LOCK_BEAT_MS = 1000
const HEARD_FROM_S = 2

const clock = (beatMs: number): ScheduledCue[] => Array.from({ length: HEARD_FROM_S + 1 }, (_, s) => ({ cue: tickCue(s)!, offsetMs: -beatMs - s * 1000, gain: tickGain(s) }))
const paid = (gains: number[], at: number): ScheduledCue[] => pourCues(gains, at)

function round(about: string, kind: QuestionKind, played: number, times: Pick<Story, 'answerAt' | 'doneAt' | 'lands'>, cues: ScheduledCue[], gains: number[] = [], heard?: Story['heard'], beatMs = LOCK_BEAT_MS): Story {
  return { about, cues: [...clock(beatMs), ...cues, ...paid(gains, times.doneAt)], bed: [-beatMs - HEARD_FROM_S * 1000 - 500, -beatMs], ...times, heard, wonBy: WON_BY[kind], played }
}

const choice = (wrong: number, right: number) => {
  const t = choiceTimes(wrong, right)
  return round(right ? `${right} had it` : 'Nobody had it', 'choice', wrong + right, { answerAt: t.litAt, doneAt: t.doneAt, lands: 'choice-lit' }, choiceRevealCues(wrong, right), Array(right).fill(200))
}
export const closest = (guesses: number, gains: number[]) => {
  const t = closestTimes(guesses)
  return round(guesses ? `${guesses} guesses` : 'Nobody guessed', 'closest', guesses, { answerAt: t.lightAt, doneAt: t.doneAt, lands: 'closest-truth' }, closestRevealCues(guesses, gains.length > 0), gains)
}
export const order = (about: string, steps: number[][], left: number[], perfect: boolean, gains: number[]) => {
  const t = orderRevealTimes(steps)
  return round(about, 'order', left[0] ?? 0, { answerAt: t.lightAt, doneAt: gains.length ? t.doneAt : t.lightAt + ORDER_MS.nobodyAfter + ORDER_MS.stamp, lands: perfect ? 'order-row' : gains.length ? 'order-near' : 'order-none' }, orderRevealCues(steps, left, perfect, gains.length > 0), gains)
}
const link = (right: number, wrong: number) => {
  const t = linkTimes(right, wrong)
  return round(right ? `${right} had the link` : 'Nobody had the link', 'link', right + wrong, { answerAt: t.linkAt, doneAt: t.doneAt, lands: right ? 'link-lands' : 'link-bare' }, linkRevealCues(right, wrong), Array(right).fill(200), undefined, LINK_MS.settle)
}
export const name = (about: string, said: number, missed: number, gains: number[]) => {
  const answerAt = nameWinAt(missed)
  const told = round(about, 'name', said, { answerAt, doneAt: said ? NAME_MS.landMs : answerAt + NAME_MS.nobodyAfter, lands: !said ? 'answer-home' : missed ? 'name-won' : 'name-full' }, nameRevealCues(said, missed), gains)
  const cleared: Story = { ...told, cues: told.cues.filter((c) => c.offsetMs === undefined || c.offsetMs >= 0), bed: [-NAME_MS.clearedBeat - 2000, -NAME_MS.clearedBeat] }
  return missed ? told : cleared
}
const PIN_HEARD: Story['heard'] = {
  points: { upTo: -1.5, why: 'he set the darts and the points by ear' },
  loudest: { upTo: -4.5, why: 'he set the darts and the catches by ear' },
  quiet: { upTo: 3200, why: 'the atlas holds on the pins, then zooms in silence' },
}
export const pin = (km: number[], gains: number[]) => {
  const t = pinRevealTimes(km)
  return round(km.length ? `${km.length} pins` : 'Nobody pinned', 'pin', km.length, { answerAt: t.truthAt, doneAt: t.doneAt, lands: km.length ? 'pin-truth' : 'answer-home' }, pinRevealCues(km), gains, km.length ? PIN_HEARD : undefined)
}

const ledges = (rose: number, top = 3): LandslideWall['climbers'] => Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, side: i % 2, ledge: i < rose ? top : 1, from: 2 }))
const slide = (about: string, cues: ScheduledCue[], answerAt: number, doneAt: number): Story => ({ wonBy: WON_BY.landslide, about, cues, answerAt, doneAt, tuneless: true })

export const counted = (about: string, wall: Pick<ScoresWall, 'lead' | 'rows' | 'call'>, heard: Story['heard'] = {}): Story => {
  const cues = scoresCues(wall, BEAT.swing), hit = cues.at(-1)!.offsetMs!
  return { about, cues, answerAt: hit, doneAt: hit, lands: 'scores-lift', heard: { crowd: { upTo: 380, why: 'each step, its beans and the ring of the last' }, paid: { upTo: -4000, why: 'the count is the step, and the call comes after it' }, ...heard } }
}
const beat = (about: string, scores: [before: number, after: number][], kind: 'leader' | 'tie' | 'state', heard: Story['heard'] = {}): Story => {
  const wall: Pick<ScoresWall, 'lead' | 'rows' | 'call'> = {
    lead: 0,
    rows: scores.map(([before, after], i) => ({ key: `p${i}`, name: `P${i}`, before, after, gain: after - before, placeBefore: 1, placeAfter: 1, moved: 0 })),
    call: kind === 'state' ? { kind, text: '' } : { kind, names: ['P1'], keys: ['p1'], fresh: true },
  }
  return counted(about, wall, heard)
}

const race = (story: Omit<Story, 'wonBy' | 'played'>): Story => ({ ...story, wonBy: 'race', played: 1 })
const BUZZED: Record<string, Story> = {
  won: race({ about: 'The first buzz is right', cues: [{ cue: 'award' }, ...paid([200], AWARD_POURS_MS)], answerAt: VERDICT_NOTE_MS, doneAt: AWARD_POURS_MS, lands: 'award' }),
  late: race({ about: 'Nobody buzzed and the answer follows the clock', cues: [...clock(0), ...deadAnswerCues(TUNE['--dead-answer-at'])], bed: [-HEARD_FROM_S * 1000 - 500, 0], answerAt: TUNE['--dead-answer-at'], doneAt: TUNE['--dead-answer-at'], lands: 'answer-home' }),
  missed: race({ about: 'The last player to buzz is wrong', cues: [{ cue: 'penalty', offsetMs: -TUNE['--penalty-dwell'] }, ...deadAnswerCues(TUNE['--dead-answer-at'])], answerAt: TUNE['--dead-answer-at'], doneAt: TUNE['--dead-answer-at'], lands: 'answer-home' }),
  shown: race({ about: 'The host shows the answer to a question nobody got', cues: deadAnswerCues(0), answerAt: 0, doneAt: 0, lands: 'answer-home' }),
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
  pin: { won: pin([240, 570, 880, 1950], [200, 100]), one: pin([500], [200]), far: pin([4200, 6100, 9000], [200, 100]), nobody: pin([], []) },
  landslide: {
    fell: slide('Half the room is knocked down', landslideCues({ at: 0, climbers: ledges(4), rocks: 0 }), LANDSLIDE_MS.rocks, LANDSLIDE_MS.rocks),
    summit: slide('The last climbers reach the top', [...landslideCues({ at: 0, climbers: ledges(4, LANDSLIDE.summit), result: 'over' }), ...paid([200, 200, 200, 200], LANDSLIDE_MS.payAfter)], 0, LANDSLIDE_MS.payAfter),
    'swept-paid': slide('The mountain comes down past the climbers at the top', [...landslideCues({ at: 0, climbers: ledges(3, LANDSLIDE.summit), result: 'over', swept: true }), ...paid([200, 200, 200], LANDSLIDE_MS.sweep + LANDSLIDE_MS.payAfter)], LANDSLIDE_MS.sweep, LANDSLIDE_MS.sweep + LANDSLIDE_MS.payAfter),
    swept: slide('The mountain comes down', landslideCues({ at: 0, climbers: ledges(0), result: 'over', swept: true }), LANDSLIDE_MS.sweep, LANDSLIDE_MS.sweep),
  },
  scores: {
    leader: beat('Three are counted and the lead changes', [[600, 600], [400, 1100], [100, 800], [0, 700]], 'leader'),
    tie: beat('Twelve are counted and the top is tied', Array.from({ length: 12 }, (_, k): [number, number] => [k * 50, 1200 - Math.max(1, k) * 80]), 'tie', { home: { upTo: 0.5, why: 'a tie stays open' }, ending: { upTo: 0.6, why: 'a tie stays open' }, landed: { upTo: 0, why: 'a tie stays open' } }),
    loss: beat('One gains, one loses and the lead stands', [[600, 800], [500, 300]], 'state'),
    still: beat('One is counted and the lead stands', [[600, 900], [100, 100]], 'state'),
  },
}
