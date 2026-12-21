import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePlaytestSteps } from './playtest.ts'

test('parsePlaytestSteps parses pointer gestures, waits, clicks, reloads, host actions and shots', () => {
  const steps = parsePlaytestSteps(
    'wait:200, down:0.5:0.45, move:0.75:0.3:8, up, tap:0.2:0.8, hold:0.5:0.5:600, cancel, click:Ready, reload, host:start, shot:after-hold',
  )
  assert.deepEqual(steps, [
    { kind: 'wait', ms: 200 },
    { kind: 'down', u: 0.5, v: 0.45 },
    { kind: 'move', u: 0.75, v: 0.3, steps: 8 },
    { kind: 'up' },
    { kind: 'tap', u: 0.2, v: 0.8, ms: 40 },
    { kind: 'hold', u: 0.5, v: 0.5, ms: 600 },
    { kind: 'cancel' },
    { kind: 'click', text: 'Ready' },
    { kind: 'reload' },
    { kind: 'host', action: 'start' },
    { kind: 'shot', label: 'after-hold' },
  ])
})

test('parsePlaytestSteps rejects unknown steps and invalid coordinates', () => {
  assert.throws(() => parsePlaytestSteps('fly:0.5:0.5'), /unknown playtest step/)
  assert.throws(() => parsePlaytestSteps('down:abc:0.5'), /invalid number/)
  assert.throws(() => parsePlaytestSteps('click:'), /click requires label text/)
})
