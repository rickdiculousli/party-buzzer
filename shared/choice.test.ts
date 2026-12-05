import test from 'node:test'
import assert from 'node:assert/strict'
import { CHOICE_REVEAL, choiceTimes } from './choice.ts'

test('the wrong options fall one at a time, then the right one is lit, travels and lands the light', () => {
  const t = choiceTimes(3, 1)
  assert.equal(t.fallAt.length, 3)
  assert.deepEqual(t.fallAt.map((at, i) => at - (t.fallAt[i - 1] ?? at - CHOICE_REVEAL.fallStepMs)), [CHOICE_REVEAL.fallStepMs, CHOICE_REVEAL.fallStepMs, CHOICE_REVEAL.fallStepMs])
  assert.ok(t.fallAt[2] < t.litAt && t.litAt < t.headlineAt && t.headlineAt < t.lightAt, 'beat 1 ends before the headline leaves the cell')
  assert.equal(t.lightAt - t.headlineAt, CHOICE_REVEAL.travelMs, 'the light arrives on the landing')
  assert.ok(t.lightAt < t.namesAt && t.namesAt < t.stampAt && t.stampAt < t.restAt && t.restAt < t.doneAt)
})

test('each name takes one step, and nobody right goes straight to the stamp', () => {
  const one = choiceTimes(3, 1)
  const seven = choiceTimes(3, 7)
  const none = choiceTimes(3, 0)
  assert.equal(seven.stampAt - one.stampAt, 6 * CHOICE_REVEAL.nameStepMs)
  assert.equal(none.stampAt, none.namesAt)
  assert.equal(one.lightAt, seven.lightAt, 'the names do not move the landing')
  assert.ok(none.doneAt < one.doneAt && one.doneAt < seven.doneAt)
})

test('fewer options mean fewer falls and an earlier landing', () => {
  assert.deepEqual(choiceTimes(1, 1).fallAt, [CHOICE_REVEAL.leadMs])
  assert.equal(choiceTimes(3, 1).headlineAt - choiceTimes(1, 1).headlineAt, 2 * CHOICE_REVEAL.fallStepMs)
  assert.equal(choiceTimes(0, 1).litAt, CHOICE_REVEAL.leadMs)
})
