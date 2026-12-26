import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadRules } from './bench/rules.ts'
import { type Check, judgeStory, readStory, type Story } from './bench/story.ts'
import { STORIES } from './bench/stories.ts'
import type { ScheduledCue } from '../../client/board-cues.ts'
import type { Cue } from '../../client/sound.ts'

const rules = loadRules().storyRules!
const failing = (story: Story) => judgeStory(rules, story, readStory(rules, story)).filter((r) => r.status === 'fail')

for (const [kind, ends] of Object.entries(STORIES)) {
  if (kind === 'reveal') continue
  test(`${kind}: every way it can end sounds finished, heard and in time`, () => {
    for (const [end, story] of Object.entries(ends)) assert.deepEqual(failing(story).map((r) => r.text), [], `${kind}, ${end}: ${story.about}`)
  })
}

const won = STORIES.choice.won!, nobody = STORIES.choice.nobody!
const tuned = (story: Story, change: (c: ScheduledCue) => ScheduledCue | null): Story => ({ ...story, cues: story.cues.flatMap((c) => change(c) ?? []) })
const only = (cue: Cue | RegExp, change: (c: ScheduledCue) => ScheduledCue | null) => (c: ScheduledCue) => ((typeof cue === 'string' ? c.cue === cue : cue.test(c.cue)) ? change(c) : c)
const later = (ms: number) => (c: ScheduledCue): ScheduledCue => ({ ...c, offsetMs: (c.offsetMs ?? 0) + ms })
const louder = (by: number) => (c: ScheduledCue): ScheduledCue => ({ ...c, gain: (c.gain ?? 1) * by })
const played = (cue: Cue) => (c: ScheduledCue): ScheduledCue => ({ ...c, cue })
const FOURTH = 2 ** (5 / 12)

const BROKEN: [fault: string, check: Check, story: Story][] = [
  ['the answer is not on the home note', 'home', tuned(won, only('choice-lit', (c) => ({ ...c, rateScale: FOURTH })))],
  ['home comes after the answer shows', 'landed', tuned(won, only('choice-lit', later(350)))],
  ['a wrong answer already sounds home', 'early', tuned(won, only('choice-out-2', played('choice-lit')))],
  ['the sad ending drifts to another key', 'ending', tuned(nobody, only('choice-none', (c) => ({ ...c, rateScale: FOURTH })))],
  ['the encore is louder than the answer', 'loudest', tuned(won, only('choice-won', louder(2)))],
  ['a step is louder than the answer', 'loudest', tuned(won, only('choice-out-1', louder(3)))],
  ['the points drown the answer', 'points', tuned(won, only(/^points/, louder(4)))],
  ['the points pour before the answer', 'points', tuned(won, only(/^points/, later(won.answerAt - won.doneAt - 200)))],
  ['the points are lost under the encore', 'buried', tuned(won, only(/^points/, (c) => louder(0.1)(later(won.answerAt + 1600 - won.doneAt)(c))))],
  ['nothing plays between the answer and the points', 'quiet', tuned(won, only('choice-won', () => null))],
  ['the reveal starts late', 'breath', { ...tuned(won, (c) => ((c.offsetMs ?? 0) >= 0 ? later(1500)(c) : c)), answerAt: won.answerAt + 1500, doneAt: won.doneAt + 1500 }],
  ['the last step runs into the answer', 'rushed', tuned(won, only('choice-out-1', later(200)))],
  ['every step is one note', 'same-note', { ...STORIES.choice.crowd!, cues: STORIES.choice.crowd!.cues.map(only(/^choice-out/, played('choice-out-3'))).flatMap((c) => c ?? []) }],
  ['everything is too loud at once', 'peak', tuned(won, louder(4))],
]

for (const [fault, check, story] of BROKEN) test(`the ${check} check hears it when ${fault}`, () => {
  const found = failing(story).map((r) => r.id)
  assert.ok(found.includes(check), `it reported ${found.join(', ') || 'nothing'}`)
})
