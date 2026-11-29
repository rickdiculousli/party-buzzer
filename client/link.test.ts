import test from 'node:test'
import assert from 'node:assert/strict'
import { EARLY_MS, LAG_MAX_MS, LATE_MS, STALL_MS, adopt, backoff, drifted, heldBuzz, pressLag, staleBuild, stalled, type Buzz } from './link.ts'

test('backoff doubles from half a second to a five second ceiling, and jitter only ever shortens it', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map((n) => backoff(n, 1)), [500, 1000, 2000, 4000, 5000, 5000])
  assert.deepEqual([0, 1, 4].map((n) => backoff(n, 0)), [250, 500, 2500])
  const a = backoff(2, 0.1)
  const b = backoff(2, 0.9)
  assert.ok(a < b && a >= 1000 && b <= 2000, 'two phones dropped together retry apart')
})

test('a beat reads as drift when our clock is behind the stamp at all, or far ahead of it', () => {
  assert.equal(drifted(0), false)
  assert.equal(drifted(180), false, 'a beat that waited in the air is not drift')
  assert.equal(drifted(-EARLY_MS), false)
  assert.equal(drifted(-EARLY_MS - 1), true, 'a beat cannot arrive before it was sent')
  assert.equal(drifted(LATE_MS), false)
  assert.equal(drifted(LATE_MS + 1), true)
  assert.ok(EARLY_MS < LATE_MS, 'behind is the direction that wins buzzes, so it is the strict one')
})

test('a resync replaces the clock only when it is tighter or the clock has really moved', () => {
  const held = { offset: 1000, rtt: 8 }
  assert.deepEqual(adopt({ offset: 77, rtt: Infinity }, held), held, 'the first sample always wins over the device clock')
  assert.equal(adopt(held, { offset: 940, rtt: 300 }), held, 'a sample taken through a stall agrees within its own error, so it is noise')
  const tighter = { offset: 1002, rtt: 4 }
  assert.equal(adopt(held, tighter), tighter)
  const slept = { offset: 6000, rtt: 300 }
  assert.equal(adopt(held, slept), slept, 'however slow the round trip, five seconds apart is a clock that moved')
})

test('a page clock that stood still while the phone slept is behind by the sleep, and jitter is not a sleep', () => {
  const since = { at: 5000, wall: 1_000_000 }
  assert.equal(stalled(since, 5200, 1_060_200), 60_000)
  assert.equal(stalled(since, 9000, 1_004_000), 0)
  assert.equal(stalled(since, 9000, 1_004_000 + STALL_MS), 0)
  assert.equal(stalled(since, 9000, 1_003_000), 0, 'a wall clock set back is not a sleep')
})

test('a press is stamped when the finger landed, unless the event clock is not the page clock', () => {
  assert.equal(pressLag(1000, 988), 12)
  assert.equal(pressLag(1000, undefined), 0)
  assert.equal(pressLag(1000, 1003), 0, 'an event from the future is on another clock')
  assert.equal(pressLag(1000, 1000 - LAG_MAX_MS), 0)
  assert.equal(pressLag(1000, 1_700_000_000_000), 0)
})

test('a held buzz lasts as long as its attempt', () => {
  const buzz: Buzz = { t: 'buzz', at: 1234, attemptId: 'a1' }
  assert.equal(heldBuzz(buzz, 'a1'), buzz)
  assert.equal(heldBuzz(buzz, 'a2'), null, 'a rebound or a new question drops it')
  assert.equal(heldBuzz(buzz, ''), null)
  assert.equal(heldBuzz(null, 'a1'), null)
})

test('a page reloads for a newer build once, and only when it runs a hashed bundle', () => {
  const own = '/assets/index-OLD.js'
  assert.equal(staleBuild(own, '/assets/index-NEW.js', null), true)
  assert.equal(staleBuild(own, own, null), false, 'same build')
  assert.equal(staleBuild(own, '/assets/index-NEW.js', '/assets/index-NEW.js'), false, 'already reloaded for it')
  assert.equal(staleBuild(own, '/assets/index-NEWER.js', '/assets/index-NEW.js'), true, 'a later build reloads again')
  assert.equal(staleBuild('/main.tsx', '/assets/index-NEW.js', null), false, 'the dev server')
  assert.equal(staleBuild(null, '/assets/index-NEW.js', null), false, 'no entry script at all')
})
