import test from 'node:test'
import assert from 'node:assert/strict'
import { holdStep, nextRevealBehind, type RevealBehind } from './reveal-hold.ts'
import { revealTimes } from './choreography.ts'
import type { Round } from './protocol.ts'

const choice = revealTimes({ kind: 'choice', choices: ['Mercury', 'Jupiter', 'Saturn', 'Neptune'], truth: 1, paid: { a: 200, b: 200 } } as Partial<Round> as Round)!
const closest = revealTimes({ kind: 'closest', truth: 42, guessed: 3 } as Round)!
const ORDER = ['dark', 'lit', undefined]

function steps(times: { lightAt: number; doneAt: number }, settledAt: number, from: number, to: number) {
  const out: (string | undefined)[] = []
  for (let now = from; now <= to; now += 10) out.push(holdStep(times, now - settledAt).step)
  return out
}

test('a fresh settle starts dark, lights at its light time and is done at its end', () => {
  assert.ok(choice.lightAt > 0 && choice.doneAt > choice.lightAt)
  assert.deepEqual(holdStep(choice, 0), { step: 'dark', until: choice.lightAt })
  assert.deepEqual(holdStep(choice, choice.lightAt), { step: 'lit', until: choice.doneAt })
  assert.deepEqual(holdStep(choice, choice.doneAt), { step: undefined, until: Infinity })
})

test('a second settle after an undo starts dark from its own stamp and never steps back', () => {
  const first = 1_000
  assert.deepEqual(steps(choice, first, first + choice.doneAt, first + choice.doneAt + 4_000).filter(Boolean), [], 'the first reveal played out')
  const second = first + choice.doneAt + 6_000
  const seen = steps(choice, second, second + 20, second + choice.doneAt + 500)
  assert.equal(seen[0], 'dark')
  assert.equal(seen.at(-1), undefined)
  const ranks = seen.map((s) => ORDER.indexOf(s))
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), 'the steps only go forward')
  assert.ok(seen.includes('lit'))
})

test('a surface that joins after the end shows the result at once', () => {
  assert.deepEqual(holdStep(choice, choice.doneAt + 1), { step: undefined, until: Infinity })
  assert.deepEqual(holdStep(choice, 10 * 60_000), { step: undefined, until: Infinity })
})

test('a surface that joins between the light and the end is lit until the end, as the room is', () => {
  const mid = (choice.lightAt + choice.doneAt) / 2
  assert.deepEqual(holdStep(choice, mid), { step: 'lit', until: choice.doneAt })
})

test('a closest reveal goes from dark to done with no lit frame between', () => {
  assert.equal(closest.lightAt, closest.doneAt)
  assert.ok(!steps(closest, 0, 0, closest.doneAt + 100).includes('lit'))
})

test('nextRevealBehind keeps animation offset across pause and resume when settledAt shifts', () => {
  let b: RevealBehind = { ms: 0, paused: false }
  b = nextRevealBehind(b, 'q1', 10_000, 10_020, false, false)
  assert.equal(b.ms, 20)

  b = nextRevealBehind(b, 'q1', 10_000, 11_000, true, false)
  assert.equal(b.ms, 20)
  assert.equal(b.paused, true)

  b = nextRevealBehind(b, 'q1', 15_000, 16_000, false, false)
  assert.equal(b.at, 15_000)
  assert.equal(b.ms, 20)
  assert.equal(b.paused, false)

  b = nextRevealBehind(b, 'q1', 15_000, 16_500, true, false)
  b = nextRevealBehind(b, 'q1', 19_000, 20_500, false, false)
  assert.equal(b.at, 19_000)
  assert.equal(b.ms, 20)
})

test('nextRevealBehind catches up when mounting while paused, and resets on undo or next question', () => {
  let b: RevealBehind = { ms: 0, paused: false }
  b = nextRevealBehind(b, 'q1', 10_000, 11_000, true, false)
  assert.equal(b.ms, 1000)
  b = nextRevealBehind(b, 'q1', 15_000, 16_000, false, false)
  assert.equal(b.ms, 1000)

  b = nextRevealBehind(b, 'q1', undefined, 17_000, false, false)
  assert.equal(b.ms, 0)
  b = nextRevealBehind(b, 'q1', 18_000, 18_050, false, false)
  assert.equal(b.ms, 50)

  b = nextRevealBehind(b, 'q2', 20_000, 20_400, false, false)
  assert.equal(b.ms, 400)
})
