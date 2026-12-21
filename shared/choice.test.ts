import test from 'node:test'
import assert from 'node:assert/strict'
import { CHOICE_GUARD_MS, CHOICE_REVEAL, choiceTimes, pickGuarded } from './choice.ts'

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
  const five = choiceTimes(3, 5)
  const seven = choiceTimes(3, 7)
  const none = choiceTimes(3, 0)
  assert.equal(one.stepMs, CHOICE_REVEAL.nameStepMs)
  assert.equal(five.stampAt - five.namesAt, 5 * CHOICE_REVEAL.nameStepMs, 'five or fewer keep the full step')
  assert.equal(seven.stampAt - seven.namesAt, 7 * seven.stepMs)
  assert.equal(seven.restAt - seven.stampAt, one.restAt - one.stampAt, 'the last line keeps its gap after the stamp')
  assert.equal(none.stampAt, none.namesAt)
  assert.equal(one.lightAt, seven.lightAt, 'the names do not move the landing')
  assert.ok(none.doneAt < one.doneAt && one.doneAt < seven.doneAt)
})

test('a crowd of right names still lands the stamp within about 1.2 s', () => {
  for (const names of [6, 7, 9, 12, 14, 30]) {
    const t = choiceTimes(3, names)
    assert.ok(t.stepMs < CHOICE_REVEAL.nameStepMs, `${names} names step faster`)
    assert.ok(t.stampAt - t.namesAt <= CHOICE_REVEAL.namesMaxMs, `${names} names take at most 1.2 s`)
    assert.ok(t.stampAt - t.namesAt > CHOICE_REVEAL.namesMaxMs - names, `${names} names use the whole 1.2 s`)
  }
})

test('fewer options mean fewer falls and an earlier landing', () => {
  assert.deepEqual(choiceTimes(1, 1).fallAt, [CHOICE_REVEAL.leadMs])
  assert.equal(choiceTimes(3, 1).headlineAt - choiceTimes(1, 1).headlineAt, 2 * CHOICE_REVEAL.fallStepMs)
  assert.equal(choiceTimes(0, 1).litAt, CHOICE_REVEAL.leadMs)
})

test('the pick guard ignores stray taps for at most 100 ms after options mount', () => {
  assert.equal(CHOICE_GUARD_MS, 100)
  assert.equal(pickGuarded(1000, 1000), true)
  assert.equal(pickGuarded(1000, 1099), true)
  assert.equal(pickGuarded(1000, 1100), false)
  assert.equal(pickGuarded(-Infinity, 1000), false)
})
