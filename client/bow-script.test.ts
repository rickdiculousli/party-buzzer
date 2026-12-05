import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MinigameFrame } from '../shared/protocol.ts'
import { bowEvents, type BowEvent } from './bow-board.ts'
import { createBowWorld, releaseBow, setBowAim, stepBow } from '../server/minigames/bow/world.ts'
import { advance, archers, boardFrame, bowWorld, drive, BOW_ARCS, BOW_BULLSEYE, BOW_CLANK, BOW_DOUBLE, BOW_HIT, BOW_LEAD, BOW_TIE, BOW_VOLLEY, PHONE_HIT, PHONE_MISS, type BowScript, type Shot } from './anim/bow-script.ts'

type Board = Extract<MinigameFrame, { role: 'board'; id: 'bow' }>

function play(script: BowScript) {
  const world = bowWorld(script)
  const done = new Set<Shot>()
  const events: BowEvent[] = []
  const frames: Board[] = []
  for (let t = 50; t <= script.loopMs; t += 50) {
    advance(world, t, () => drive(world, script, done))
    const frame = boardFrame(world, 'm', (ms) => ms) as Board
    events.push(...bowEvents(frames.at(-1) ?? null, frame))
    frames.push(frame)
  }
  return { events, frames }
}

const hits = (events: BowEvent[]) => events.flatMap((e) => e.kind === 'hit' ? [`${e.playerId}:${e.target}:${e.points}`] : [])
const leads = (events: BowEvent[]) => events.flatMap((e) => e.kind === 'lead' ? [e.playerId] : [])

test('each Bow scenario script plays the moment it is named for', () => {
  assert.deepEqual(hits(play(BOW_HIT).events), ['ada:target-1:20'])
  assert.deepEqual(hits(play(BOW_BULLSEYE).events), ['ada:target-1:30'])
  assert.deepEqual(leads(play(BOW_LEAD).events), ['ada', 'bo'])
  const tie = play(BOW_TIE).events
  assert.deepEqual(hits(tie), ['ada:target-0:20', 'bo:target-2:20', 'ada:target-1:20'])
  assert.deepEqual(leads(tie), ['ada', 'bo'])

  const double = play(BOW_DOUBLE)
  assert.deepEqual(hits(double.events), ['ada:target-0:20', 'bo:target-2:20'])
  const together = double.frames.map((f, i) => bowEvents(double.frames[i - 1] ?? null, f)).find((e) => leads(e).length)
  assert.deepEqual(together && leads(together), ['ada', 'bo'])

  const clank = play(BOW_CLANK)
  assert.ok(clank.events.filter((e) => e.kind === 'clank').length >= 2)
  assert.ok(clank.frames.some((f) => f.arrows.some((a) => a.state === 'lodged-target' && Math.abs(a.tailKick) > 0.3)))

  const arcs = play(BOW_ARCS)
  assert.ok(arcs.frames.some((f) => f.players.filter((p) => p.arc).length === 3))
  assert.deepEqual(hits(arcs.events).map((h) => h.split(':')[1]).sort(), ['target-1', 'target-1', 'target-2'])

  const volley = play(BOW_VOLLEY)
  assert.ok(hits(volley.events).length >= 30)
  assert.ok(leads(volley.events).length >= 3)
})

test('a full straight draw from the phone archer hits the target above and misses without one', () => {
  for (const [targets, hit] of [[PHONE_HIT, true], [PHONE_MISS, false]] as const) {
    const world = createBowWorld({ seed: 1, playerIds: archers(4), targets })
    setBowAim(world, 'bo', { angle: 0, tension: 1 })
    releaseBow(world, 'bo')
    for (let i = 0; i < 120; i++) stepBow(world)
    const { hits, misses, score } = world.players.bo
    assert.deepEqual({ hits, misses, score }, hit ? { hits: 1, misses: 0, score: 20 } : { hits: 0, misses: 1, score: 0 })
  }
})
