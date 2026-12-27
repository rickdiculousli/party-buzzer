import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadRules } from './bench/rules.ts'
import { type Check, judgeStory, readStory, type Story } from './bench/story.ts'
import { STORIES } from './bench/stories.ts'
import type { ScheduledCue } from '../../client/board-cues.ts'
import type { Cue } from '../../client/sound.ts'

const rules = loadRules().storyRules!, mixRules = loadRules().momentRules!
const failing = (story: Story) => judgeStory(rules, mixRules, story, readStory(rules, mixRules, story)).filter((r) => r.status === 'fail')

const won = STORIES.choice.won!, nobody = STORIES.choice.nobody!, pinned = STORIES.pin.won!, leader = STORIES.scores.leader!
const tuned = (story: Story, change: (c: ScheduledCue) => ScheduledCue | null): Story => ({ ...story, cues: story.cues.flatMap((c) => change(c) ?? []) })
const only = (cue: Cue | RegExp, change: (c: ScheduledCue) => ScheduledCue | null) => (c: ScheduledCue) => ((typeof cue === 'string' ? c.cue === cue : cue.test(c.cue)) ? change(c) : c)
const later = (ms: number) => (c: ScheduledCue): ScheduledCue => ({ ...c, offsetMs: (c.offsetMs ?? 0) + ms })
const louder = (by: number) => (c: ScheduledCue): ScheduledCue => ({ ...c, gain: (c.gain ?? 1) * by })
const played = (cue: Cue) => (c: ScheduledCue): ScheduledCue => ({ ...c, cue })
const FOURTH = 2 ** (5 / 12)

const TRITONE = 2 ** (6 / 12)
const monotone = (story: Story, cues: RegExp): Story => ({ ...story, cues: story.cues.map((c) => (cues.test(c.cue) ? { ...c, cue: story.cues.find((d) => cues.test(d.cue))!.cue, rateScale: 1 } : c)) })
const also = (story: Story, ...cues: ScheduledCue[]): Story => ({ ...story, cues: [...story.cues, ...cues] })

const BROKEN: [fault: string, check: Check, story: Story][] = [
  ['the answer is not on the home note', 'home', tuned(won, only('choice-lit', (c) => ({ ...c, rateScale: FOURTH })))],
  ['home comes after the answer shows', 'landed', tuned(won, only('choice-lit', later(350)))],
  ['a wrong answer already sounds home', 'early', tuned(won, only('choice-out-2', played('choice-lit')))],
  ['the sad ending drifts to another key', 'ending', tuned(nobody, only('choice-none', (c) => ({ ...c, rateScale: FOURTH })))],
  ['the encore is louder than the answer', 'loudest', tuned(won, only('choice-won', louder(2)))],
  ['a step is louder than the answer', 'loudest', tuned(won, only('choice-out-1', louder(3)))],
  ['the points drown the answer', 'points', tuned(won, only(/^points/, louder(4)))],
  ['the points pour before the answer', 'paid', tuned(won, only(/^points/, later(won.answerAt - won.doneAt - 200)))],
  ['the points are lost under the encore', 'points', tuned(won, only(/^points/, (c) => louder(0.1)(later(won.answerAt + 1600 - won.doneAt)(c))))],
  ['nothing plays between the answer and the points', 'quiet', tuned(won, only('choice-won', () => null))],
  ['the reveal starts late', 'breath', { ...tuned(won, (c) => ((c.offsetMs ?? 0) >= 0 ? later(1500)(c) : c)), answerAt: won.answerAt + 1500, doneAt: won.doneAt + 1500 }],
  ['the last step runs into the answer', 'rushed', tuned(won, only('choice-out-1', later(200)))],
  ['every step is one note', 'same-note', { ...STORIES.choice.crowd!, cues: STORIES.choice.crowd!.cues.map(only(/^choice-out/, played('choice-out-3'))).flatMap((c) => c ?? []) }],
  ['every guess on the wire is one note', 'same-note', monotone(STORIES.closest.crowd!, /^closest-guess$/)],
  ['the tiles hold one note between their turns', 'same-note', monotone(STORIES.order.won!, /^order-place/)],
  ['the steps wander out of key', 'key', tuned(won, only(/^choice-out/, (c) => ({ ...c, rateScale: TRITONE })))],
  ['a verdict bell answers before the answer', 'early', tuned(won, only('choice-out-2', played('award')))],
  ['the answer is many times louder than its steps', 'jump', tuned(won, only(/^choice-out/, louder(0.25)))],
  ['the points cannot be heard', 'points', tuned(won, only(/^points/, louder(0.002)))],
  ['a step plays under the answer', 'buried', also(won, { cue: 'choice-out-1', offsetMs: won.answerAt + 20, gain: 0.25 })],
  ['four payoffs pile up', 'crowd', also(won, { cue: 'order-row', offsetMs: won.answerAt + 1190, gain: 0.4 }, { cue: 'closest-won', offsetMs: won.answerAt + 1240, gain: 0.4 }, { cue: 'stamp', offsetMs: won.answerAt + 1290, gain: 0.5 })],
  ['a string of sounds lands too close to tell apart', 'smear', also(won, ...[0, 1, 2, 3, 4, 5].map((i): ScheduledCue => ({ cue: i % 2 ? 'choice-out-3' : 'order-place-1', offsetMs: won.doneAt + 3500 + i * 60 })))],
  ['three sounds talk over each other', 'crowd', also(won, { cue: 'order-row', offsetMs: won.answerAt + 1140 }, { cue: 'closest-won', offsetMs: won.answerAt + 1140 })],
  ['the last sound is quiet and in another key', 'ending', tuned(nobody, only('choice-none', (c) => ({ ...c, rateScale: FOURTH, gain: 0.2 })))],
  ['a held silence runs on past its time', 'hold', { ...pinned, answerAt: pinned.answerAt + 1000, doneAt: pinned.doneAt + 1000, holds: pinned.holds!.map(([from, to]) => [from, to + 1000]), cues: pinned.cues.map((c) => ((c.offsetMs ?? 0) >= pinned.answerAt - 10 ? later(1000)(c) : c)) }],
  ['a sound plays in a held silence', 'hold', also(pinned, { cue: 'pin-drop', offsetMs: pinned.answerAt - 1200 })],
  ['a held silence ends on nothing', 'hold', tuned(pinned, only('pin-truth', later(600)))],
  ['the catches shout over an answer out of silence', 'loudest', tuned(pinned, only(/^pin-catch/, louder(2.5)))],
  ['the points shout over an answer out of silence', 'points', tuned(pinned, only(/^points/, louder(2)))],
  ['the same silence is not held', 'quiet', { ...pinned, holds: undefined }],
  ['a player is paid with no step of the count', 'paid', tuned(leader, only('scores-step-2', () => null))],
  ['a tie rests on home as if it were won', 'home', tuned(STORIES.scores.tie!, only('scores-tie', played('scores-leader')))],
  ['one step is a whisper between two others', 'jump', tuned(won, only('choice-out-2', louder(0.05)))],
  ['two different sounds hold one note', 'same-note', { ...STORIES.choice.crowd!, cues: STORIES.choice.crowd!.cues.map((c, i) => (/^choice-out/.test(c.cue) ? { ...c, cue: i % 2 ? 'choice-out-1' : 'order-place-2' } : c)) }],
  ['the encore is out of key', 'key', tuned(won, only('choice-won', (c) => ({ ...c, rateScale: TRITONE })))],
  ['the points pour over the encore', 'paid', tuned(won, (c) => (/^points/.test(c.cue) ? later(won.cues.find((d) => d.cue === 'choice-won')!.offsetMs! - won.doneAt)(c) : c))],
  ['time up lands on the first step', 'breath', tuned(won, only('time-up', later(1000)))],
  ['a contest people played is told as a loss', 'fits', { ...STORIES.name.few!, cues: STORIES.name.few!.cues.map(only('name-won', played('answer-home'))).flatMap((c) => c ?? []) }],
  ['the points pour before the encore is done', 'paid', tuned(won, (c) => (/^points/.test(c.cue) ? later(won.cues.find((d) => d.cue === 'choice-won')!.offsetMs! + 260 - won.doneAt)(c) : c))],
  ['the points pour between the answer and its encore', 'paid', tuned(won, only(/^points/, later(won.answerAt + 200 - won.doneAt)))],
  ['a contest is won and no sound says so', 'fits', tuned(STORIES.name.some!, only('name-won', () => null))],
  ['a contest somebody won stumbles', 'fits', also(STORIES.name.some!, { cue: 'order-lost', offsetMs: 300 })],
  ['nobody had it and the winners\' tune plays', 'fits', also(nobody, { cue: 'choice-won', offsetMs: nobody.answerAt + 3000 })],
  ['a contest with a winner ends on the sad fall', 'fits', also(STORIES.pin.far!, { cue: 'choice-none', offsetMs: STORIES.pin.far!.doneAt })],
  ['nobody had it and nothing says so', 'fits', tuned(nobody, only('choice-none', () => null))],
  ['a buzz gets a second win', 'fits', also(STORIES.shown.won!, { cue: 'choice-won', offsetMs: 900 })],
  ['everything is too loud at once', 'peak', tuned(won, louder(4))],
]

test('a leading step on G does not pass for home', () => {
  const led = tuned(won, only('choice-out-1', (c) => ({ cue: 'order-place-2', offsetMs: c.offsetMs, gain: 0.5 })))
  assert.deepEqual(failing(led).map((r) => r.id).filter((id) => id === 'landed' || id === 'early'), [])
})

for (const [fault, check, story] of BROKEN) test(`the ${check} check hears it when ${fault}`, () => {
  const found = failing(story).map((r) => r.id)
  assert.ok(found.includes(check), `it reported ${found.join(', ') || 'nothing'}`)
})
