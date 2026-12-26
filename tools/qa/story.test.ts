import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadRules } from './bench/rules.ts'
import { judgeStory, readStory, type Story } from './bench/story.ts'
import { STORIES } from './bench/stories.ts'
import { type QuestionKind, WON_BY } from '../../shared/protocol.ts'

const rules = loadRules().storyRules!, mixRules = loadRules().momentRules!
const failing = (story: Story) => judgeStory(rules, mixRules, story, readStory(rules, mixRules, story)).filter((r) => r.status === 'fail')

for (const [kind, ends] of Object.entries(STORIES)) {
  if (kind === 'reveal') continue
  test(`${kind}: every way it can end sounds finished, heard and in time`, () => {
    for (const [end, story] of Object.entries(ends)) assert.deepEqual(failing(story).map((r) => r.text), [], `${kind}, ${end}: ${story.about}`)
  })
}

test('every kind of question has an ending somebody wins and one nobody does', () => {
  for (const kind of Object.keys(WON_BY) as QuestionKind[]) {
    const paid = Object.values(STORIES[kind]).map((story) => story.cues.some((c) => c.cue === 'award' || c.cue.startsWith('points-pour')))
    assert.deepEqual([...new Set(paid)].sort(), [false, true], kind)
  }
})

test('a night or a match is won on home', () => {
  for (const cue of ['fanfare', 'ink-win', 'poker-final'] as const) {
    const story: Story = { about: cue, cues: [{ cue }], answerAt: 0, doneAt: 0 }
    assert.deepEqual(failing(story).filter((r) => r.id === 'ending' || r.id === 'peak').map((r) => r.text), [], cue)
  }
})
