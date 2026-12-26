import { TUNE } from '../../../client/sound.ts'
import { BEAT } from '../../../client/scores-beat.ts'
import { AWARD_POURS_MS, choiceRevealCues, closestRevealCues, deadAnswerCues, landslideCues, linkRevealCues, nameRevealCues, orderRevealCues, pinRevealCues, pourCues, scoresCues, tickCue, tickGain, type ScheduledCue, VERDICT_NOTE_MS } from '../../../client/board-cues.ts'
import { choiceTimes } from '../../../shared/choice.ts'
import { closestTimes } from '../../../shared/closest.ts'
import { LANDSLIDE_MS } from '../../../shared/landslide.ts'
import { linkTimes } from '../../../shared/link.ts'
import { NAME_MS } from '../../../shared/name.ts'
import { orderRevealTimes } from '../../../shared/order.ts'
import { pinRevealTimes } from '../../../shared/pin.ts'
import type { QuestionKind } from '../../../shared/protocol.ts'
import type { LandslideWall, ScoresWall } from '../../../shared/wall.ts'
import type { Story } from './story.ts'

const LOCK_BEAT_MS = 1000
const HEARD_FROM_S = 2

const clock: ScheduledCue[] = Array.from({ length: HEARD_FROM_S + 1 }, (_, s) => ({ cue: tickCue(s)!, offsetMs: -LOCK_BEAT_MS - s * 1000, gain: tickGain(s) }))
const paid = (gains: number[], at: number): ScheduledCue[] => pourCues(gains, at)

function round(about: string, times: Pick<Story, 'answerAt' | 'doneAt' | 'lands'>, cues: ScheduledCue[], gains: number[] = [], heard?: Story['heard']): Story {
  return { about, cues: [...clock, ...cues, ...paid(gains, times.doneAt)], bed: [-LOCK_BEAT_MS - HEARD_FROM_S * 1000 - 500, -LOCK_BEAT_MS], ...times, heard }
}

const choice = (wrong: number, right: number) => {
  const t = choiceTimes(wrong, right)
  return round(right ? `${right} had it` : 'Nobody had it', { answerAt: t.litAt, doneAt: t.doneAt }, choiceRevealCues(wrong, right), Array(right).fill(200))
}
const closest = (guesses: number, gains: number[]) => {
  const t = closestTimes(guesses)
  return round(guesses ? `${guesses} guesses` : 'Nobody guessed', { answerAt: t.lightAt, doneAt: t.doneAt, lands: 'closest-truth' }, closestRevealCues(guesses, gains.length > 0), gains)
}
const order = (about: string, steps: number[][], left: number[], perfect: boolean, gains: number[]) => {
  const t = orderRevealTimes(steps)
  return round(about, { answerAt: t.lightAt, doneAt: t.doneAt }, orderRevealCues(steps, left, perfect, gains.length > 0), gains)
}
const link = (right: number, wrong: number) => {
  const t = linkTimes(right, wrong)
  return round(right ? `${right} had the link` : 'Nobody had the link', { answerAt: t.linkAt, doneAt: t.doneAt }, linkRevealCues(right, wrong), Array(right).fill(200))
}
const PIN_HEARD: Story['heard'] = { points: 'he set the darts and the points by ear', loudest: 'he set the darts by ear', quiet: 'the atlas holds on the pins, then zooms in silence' }
const pin = (km: number[], gains: number[]) => {
  const t = pinRevealTimes(km)
  return round(km.length ? `${km.length} pins` : 'Nobody pinned', { answerAt: t.truthAt, doneAt: t.doneAt }, pinRevealCues(km), gains, km.length ? PIN_HEARD : undefined)
}

const ledges = (rose: number): LandslideWall['climbers'] => Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, side: i % 2, ledge: i < rose ? 3 : 1, from: 2 }))
const slide = (about: string, cues: ScheduledCue[], answerAt: number, doneAt: number): Story => ({ about, cues, answerAt, doneAt, tuneless: true })

const beat = (about: string, scores: [before: number, after: number][], kind: 'leader' | 'tie' | 'state', heard: Story['heard'] = {}): Story => {
  const wall: Pick<ScoresWall, 'lead' | 'rows' | 'call'> = {
    lead: 0,
    rows: scores.map(([before, after], i) => ({ key: `p${i}`, name: `P${i}`, before, after, gain: after - before, placeBefore: 1, placeAfter: 1, moved: 0 })),
    call: kind === 'state' ? { kind, text: '' } : { kind, names: ['P1'], keys: ['p1'], fresh: true },
  }
  const cues = scoresCues(wall, BEAT.swing), hit = cues.at(-1)!.offsetMs!
  return { about, cues, answerAt: hit, doneAt: hit, lands: 'scores-lift', heard: { early: 'the scores open on home and climb back to it', points: 'the count is the step, and the call comes after it', ...heard } }
}

const BUZZED: Record<string, Story> = {
  won: { about: 'The first buzz is right', cues: [{ cue: 'award' }, ...paid([200], AWARD_POURS_MS)], answerAt: VERDICT_NOTE_MS, doneAt: AWARD_POURS_MS, lands: 'award' },
  late: { about: 'Nobody buzzed and the answer follows the clock', cues: [...clock.map((c) => ({ ...c, offsetMs: c.offsetMs! + LOCK_BEAT_MS })), ...deadAnswerCues(TUNE['--dead-answer-at'])], bed: [-HEARD_FROM_S * 1000 - 500, 0], answerAt: TUNE['--dead-answer-at'], doneAt: TUNE['--dead-answer-at'] },
  missed: { about: 'The last player to buzz is wrong', cues: [{ cue: 'penalty', offsetMs: -TUNE['--penalty-dwell'] }, ...deadAnswerCues(TUNE['--dead-answer-at'])], answerAt: TUNE['--dead-answer-at'], doneAt: TUNE['--dead-answer-at'] },
  shown: { about: 'The host shows the answer to a question nobody got', cues: deadAnswerCues(0), answerAt: 0, doneAt: 0 },
}

export const STORIES: Record<QuestionKind | 'scores', Record<string, Story>> = {
  choice: { won: choice(3, 3), crowd: choice(5, 8), one: choice(1, 1), nobody: choice(3, 0) },
  closest: { won: closest(6, [200, 100]), crowd: closest(12, [200, 100]), one: closest(1, [200]), nobody: closest(0, []) },
  order: {
    won: order('Two had the row', [[3], [2], [0, 1]], [5, 2, 2], true, [200, 200, 100, 50]),
    near: order('No perfect row, some places pay', [[3], [2], [0, 1]], [2, 0, 0], false, [100, 50]),
    nobody: order('Nobody had a place', [[0], [1, 2, 3]], [0, 0], false, []),
  },
  link: { won: link(3, 3), crowd: link(8, 4), nobody: link(0, 6) },
  name: {
    few: round('Two answers went unsaid', { answerAt: NAME_MS.fewAt, doneAt: NAME_MS.landMs }, nameRevealCues(2, false), [200, 100, 100]),
    some: round('Ten answers went unsaid', { answerAt: NAME_MS.homeAt, doneAt: NAME_MS.landMs, lands: 'name-missed' }, nameRevealCues(10, false), [200, 100, 100]),
    all: round('Every answer was said', { answerAt: 0, doneAt: NAME_MS.landMs }, nameRevealCues(0, true), [200, 100, 100]),
  },
  shown: BUZZED,
  reveal: BUZZED,
  pin: { won: pin([240, 570, 880, 1950], [200, 100]), one: pin([500], [200]), nobody: pin([], []) },
  landslide: {
    fell: slide('Half the room is knocked down', landslideCues({ at: 0, climbers: ledges(4), rocks: 0 }), LANDSLIDE_MS.rocks, LANDSLIDE_MS.rocks),
    swept: slide('The mountain comes down', landslideCues({ at: 0, climbers: ledges(0), result: 'over', swept: true }), LANDSLIDE_MS.sweep, LANDSLIDE_MS.sweep),
  },
  scores: {
    leader: beat('Three are counted and the lead changes', [[600, 600], [400, 1100], [100, 800], [0, 700]], 'leader'),
    tie: beat('Twelve are counted and the top is tied', Array.from({ length: 12 }, (_, k): [number, number] => [k * 50, 1200 - Math.max(1, k) * 80]), 'tie', { home: 'a tie stays open', ending: 'a tie stays open' }),
    still: beat('One is counted and the lead stands', [[600, 900], [100, 100]], 'state'),
  },
}
