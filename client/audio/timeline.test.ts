import test from 'node:test'
import assert from 'node:assert/strict'
import type { Cue, MomentPlan } from '../../shared/choreography.ts'
import { BedController, type BedDriver } from './bed.ts'
import type { PlayOpts } from './engine.ts'
import { FRESH_GRACE_MS, TimelinePlayer, type TimelinePlayPort } from './timeline.ts'

type Call = { cue: Cue; opts: PlayOpts; stopped: boolean }

function makePort(cold = false) {
  let isCold = cold
  const calls: Call[] = []
  const port: TimelinePlayPort = {
    isCold: () => isCold,
    play(cue, opts = {}) {
      const rec: Call = { cue, opts, stopped: false }
      calls.push(rec)
      return () => { rec.stopped = true }
    },
  }
  return {
    port,
    calls,
    setCold: (next: boolean) => { isCold = next },
  }
}

function planOf(id: string, originMs: number, cues: { cue: Cue; offsetMs: number; gain?: number; rateScale?: number }[]): MomentPlan {
  return {
    id,
    kind: 'choice',
    originMs,
    played: 1,
    milestones: { answerAtMs: 1000, lightAtMs: 1000, doneAtMs: 1000 },
    holds: [],
    cues: cues.map((c) => ({ ...c, semantic: 'step' as const })),
  }
}

test('fresh entry honors FRESH_GRACE_MS so normal WS jitter keeps attacks intact without intoMs', () => {
  const { port, calls } = makePort()
  const player = new TimelinePlayer(port, () => 0)
  const plan = planOf('choice:q1:reveal', 1000, [
    { cue: 'choice-out-1', offsetMs: 0 },
    { cue: 'choice-lit', offsetMs: 500 },
  ])

  player.sync(plan, { nowMs: 1000 + FRESH_GRACE_MS, paused: false, clockMs: 0 })
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.opts.intoMs, undefined)
  assert.deepEqual(calls[0]!.opts, { offsetMs: 0 })
  assert.deepEqual(calls[1]!.opts, { offsetMs: 500 - FRESH_GRACE_MS })
})

test('pause and resume shifts into graceMs 0 so already-elapsed cues rejoin instead of replaying their attack', () => {
  const { port, calls } = makePort()
  const player = new TimelinePlayer(port, () => 0)
  const plan = planOf('choice:q1:reveal', 1000, [
    { cue: 'choice-out-1', offsetMs: 0 },
    { cue: 'choice-lit', offsetMs: 1000 },
  ])

  player.sync(plan, { nowMs: 1020, paused: false, clockMs: 0 })
  assert.equal(calls.length, 2)

  player.sync(plan, { nowMs: 1050, paused: true, clockMs: 30 })
  assert.ok(calls.every((c) => c.stopped), 'pausing stops active cues')

  const shifted = { ...plan, originMs: 6000 }
  player.sync(shifted, { nowMs: 6050, paused: false, clockMs: 5030 })
  assert.equal(calls.length, 4)
  assert.equal(calls[2]!.opts.intoMs, 50, 'resumed cue rejoins at 50 ms even inside FRESH_GRACE_MS')
  assert.equal(calls[3]!.opts.offsetMs, 950)
})

test('reloading mid-reveal joins partway with intoMs when lag exceeds FRESH_GRACE_MS', () => {
  const { port, calls } = makePort()
  const player = new TimelinePlayer(port, () => 0)
  const plan = planOf('choice:q1:reveal', 1000, [
    { cue: 'choice-out-1', offsetMs: 0 },
    { cue: 'choice-lit', offsetMs: 1000 },
  ])

  player.sync(plan, { nowMs: 1400, paused: false, clockMs: 0 })
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.opts.intoMs, 400)
  assert.equal(calls[1]!.opts.offsetMs, 600)
})

test('cold unlock joins mid-reveal at graceMs 0 when unpaused, and stays silent when roomPaused', () => {
  const { port, calls, setCold } = makePort(true)
  let clock = 100
  const player = new TimelinePlayer(port, () => clock)
  const plan = planOf('choice:q1:reveal', 1000, [
    { cue: 'choice-out-1', offsetMs: 0 },
    { cue: 'choice-lit', offsetMs: 1000 },
  ])

  player.sync(plan, { nowMs: 1050, paused: true, clockMs: clock })
  setCold(false)
  clock = 250
  player.onUnlock(clock)
  assert.equal(calls.length, 0, 'unlocking audio while room is paused must not fire cues')

  setCold(true)
  player.sync(plan, { nowMs: 1050, paused: false, clockMs: clock })
  assert.equal(calls.length, 0)
  setCold(false)
  clock = 300
  player.onUnlock(clock)
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.opts.intoMs, 100, 'elapsed wall time since sync advances rejoin offset')
  assert.equal(calls[1]!.opts.offsetMs, 900)

  const late = makePort(true)
  const latePlayer = new TimelinePlayer(late.port, () => 0)
  latePlayer.sync(plan, { nowMs: 1020, paused: false, clockMs: 0 })
  assert.equal(late.calls.length, 0)
  late.setCold(false)
  latePlayer.sync(plan, { nowMs: 1050, paused: false, clockMs: 30 })
  assert.equal(late.calls.length, 2)
  assert.equal(late.calls[0]!.opts.intoMs, 50, 'cold-to-warm sync before onUnlock rejoins at graceMs 0')
})

test('overrideCorrect arriving while paused starts fresh with graceMs 80 when resumed', () => {
  const { port, calls } = makePort()
  const player = new TimelinePlayer(port, () => 0)
  const plan = planOf('buzz:q1:award:a1', 5000, [
    { cue: 'award', offsetMs: 0 },
    { cue: 'points-pour-1', offsetMs: 920 },
  ])

  player.sync(plan, { nowMs: 5000, paused: true, clockMs: 0 })
  assert.equal(calls.length, 0)

  const resumed = { ...plan, originMs: 9000 }
  player.sync(resumed, { nowMs: 9030, paused: false, clockMs: 4000 })
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.opts.intoMs, undefined, 'fresh verdict after pause keeps full attack')
  assert.equal(calls[0]!.opts.offsetMs, 0)
  assert.equal(calls[1]!.opts.offsetMs, 890)
})

test('appending cues to an active plan schedules only new cues without interrupting prior cues', () => {
  const { port, calls } = makePort()
  const player = new TimelinePlayer(port, () => 0)
  const penalty = planOf('buzz:q1:penalty:a1', 1000, [
    { cue: 'penalty', offsetMs: 0 },
  ])

  player.sync(penalty, { nowMs: 1010, paused: false, clockMs: 0 })
  assert.equal(calls.length, 1)

  const withDead = planOf('buzz:q1:penalty:a1', 1000, [
    { cue: 'penalty', offsetMs: 0 },
    { cue: 'answer-home', offsetMs: 2000 },
  ])
  player.sync(withDead, { nowMs: 1200, paused: false, clockMs: 190 })
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.stopped, false, 'active penalty cue keeps playing')
  assert.equal(calls[1]!.cue, 'answer-home')
  assert.equal(calls[1]!.opts.offsetMs, 1800)
})

test('multi-origin landslide sub-moments each replace the previous sub-moment cleanly', () => {
  const { port, calls } = makePort()
  const player = new TimelinePlayer(port, () => 0)

  player.sync(planOf('landslide:q1:warn:1', 1000, [{ cue: 'rumble', offsetMs: 5000 }]), { nowMs: 1020, paused: false })
  assert.equal(calls.length, 1)

  player.sync(planOf('landslide:q1:rocks:1', 9000, [{ cue: 'rockfall', offsetMs: 0 }]), { nowMs: 9030, paused: false })
  assert.equal(calls[0]!.stopped, true)
  assert.equal(calls[1]!.cue, 'rockfall')
  assert.equal(calls[1]!.opts.intoMs, undefined)

  player.sync(planOf('landslide:q1:result', 14000, [{ cue: 'landslide-whoop', offsetMs: 0 }]), { nowMs: 14020, paused: false })
  assert.equal(calls[1]!.stopped, true)
  assert.equal(calls[2]!.cue, 'landslide-whoop')
})

test('BedController preserves tension ramp progress across pause/resume and starts cleanly on unlock', () => {
  let cold = false
  const log: unknown[][] = []
  const driver: BedDriver = {
    isCold: () => cold,
    startBed: (name, offsetMs, endsInMs) => { log.push(['start', name, offsetMs, endsInMs]) },
    stopBed: (slow) => { log.push(['stop', !!slow]) },
    bedIntensity: (x, overMs) => { log.push(['intensity', Number(x.toFixed(3)), overMs]) },
  }
  const beds = new BedController(driver, () => 0)

  beds.sync({ kind: 'tension', id: 'q1:a1:buzz:', untilMs: 20_000, totalMs: 10_000 }, { nowMs: 12_000, paused: false, clockMs: 0 })
  assert.deepEqual(log.slice(0, 3), [
    ['intensity', 0.2, 0],
    ['start', 'tension', 0, 8000],
    ['intensity', 1, 8000],
  ])

  beds.sync({ kind: 'tension', id: 'q1:a1:buzz:', untilMs: 20_000, totalMs: 10_000 }, { nowMs: 15_000, paused: true, clockMs: 3000 })
  assert.deepEqual(log.at(-1), ['stop', true])

  beds.sync({ kind: 'tension', id: 'q1:a1:buzz:', untilMs: 26_000, totalMs: 10_000 }, { nowMs: 21_000, paused: false, clockMs: 9000 })
  assert.deepEqual(log.slice(-3), [
    ['intensity', 0.5, 0],
    ['start', 'tension', 0, 5000],
    ['intensity', 1, 5000],
  ])

  cold = true
  log.length = 0
  const fresh = new BedController(driver, () => 0)
  fresh.sync({ kind: 'tension', id: 'q2:a1:buzz:', untilMs: 10_000, totalMs: 10_000 }, { nowMs: 4000, paused: false, clockMs: 0 })
  assert.equal(log.length, 0)
  cold = false
  fresh.onUnlock(1000)
  assert.deepEqual(log, [
    ['intensity', 0.5, 0],
    ['start', 'tension', 0, 5000],
    ['intensity', 1, 5000],
  ])
})
