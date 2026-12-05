import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MinigameFrame, MinigamePhase, State } from '../shared/protocol.ts'
import { bowEvents, bowLeader, bowLight, type BowEvent } from './bow-board.ts'
import { bow } from '../server/minigames/bow/definition.ts'
import { createBowWorld, releaseBow, setBowAim, stepBow } from '../server/minigames/bow/world.ts'
import type { BowWorld } from '../server/minigames/bow/types.ts'

const archer = (id: string, score: number) => ({ id, score, origin: { x: 0, y: 850 }, aim: { angle: 0, tension: 0 }, reloadUntilMs: 0, hits: 0, misses: 0 })

test('the leader is the one archer strictly ahead with points', () => {
  assert.equal(bowLeader([]), null)
  assert.equal(bowLeader([archer('a', 0), archer('b', 0)]), null)
  assert.equal(bowLeader([archer('a', 10), archer('b', 0)]), 'a')
  assert.equal(bowLeader([archer('a', 20), archer('b', 30), archer('c', 10)]), 'b')
  assert.equal(bowLeader([archer('a', 20), archer('b', 20), archer('c', 10)]), null)
  assert.equal(bowLeader([archer('a', 20), archer('b', 20), archer('c', 30)]), 'c')
  assert.equal(bowLeader([archer('a', 30), archer('b', 20), archer('c', 30)]), null)
})

test('the light follows the match from ready to results', () => {
  const endsAt = 60_000
  const room = (phase: MinigamePhase) => ({
    grouping: 'solo',
    teams: [],
    players: [{ id: 'a', name: 'Ada', hue: 3, connected: true }, { id: 'b', name: 'Bo', hue: 5, connected: true }],
    minigame: { id: 'bow', matchId: 'm1', phase, endsAt },
  }) as unknown as State
  const frame = (a: number, b: number, matchId = 'm1') => ({
    id: 'bow', role: 'board', matchId, tick: 1, serverTime: 0,
    field: { width: 1600, height: 900 }, targets: [], arrows: [], players: [archer('a', a), archer('b', b)],
  }) as MinigameFrame
  const playing = room('playing')

  assert.deepEqual(bowLight(room('ready'), null, 0), { light: 'house' })
  assert.deepEqual(bowLight(room('countdown'), null, 0), { light: 'standby' })
  assert.deepEqual(bowLight(playing, frame(0, 0), 10_000), { light: 'standby', until: 55_000 })
  assert.deepEqual(bowLight(playing, frame(10, 10), 10_000), { light: 'standby', until: 55_000 })
  assert.deepEqual(bowLight(playing, frame(10, 20), 10_000), { light: 'spot', color: 'var(--id-5)', until: 55_000 })
  assert.deepEqual(bowLight(playing, frame(10, 20, 'old'), 10_000), { light: 'standby', until: 55_000 })
  assert.deepEqual(bowLight(playing, frame(10, 20), 55_000), { light: 'clock', until: endsAt })
  assert.deepEqual(bowLight(playing, frame(10, 20), 59_999), { light: 'clock', until: endsAt })
  assert.deepEqual(bowLight(playing, frame(10, 20), 60_000), { light: 'standby' })
  assert.deepEqual(bowLight(room('results'), frame(10, 20), 61_000), { light: 'show' })
})

type BoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'bow' }>
const frameOf = (world: BowWorld, matchId = 'm1') =>
  structuredClone({ id: 'bow', role: 'board', matchId, tick: world.tick, serverTime: 0, ...bow.boardFrame(world, (ms) => ms) }) as BoardFrame

test('events: a hit names its archer, target and ring, and a new leader is announced once', () => {
  const w = createBowWorld({ seed: 1, playerIds: ['a', 'b'], targets: [{ id: 't', center: { x: 800, y: 300 }, radius: 100 }] })
  const before = frameOf(w)
  const hit = (x: number, y: number, playerId = 'a', id = 'x') => ({ id, playerId, position: { x, y }, angle: -Math.PI / 2, state: 'lodged-target' as const, tailKick: 0, knocks: 0 })
  const after = (arrows: BoardFrame['arrows'], a = 0, b = 0, tick = 3) => ({
    ...before, tick, arrows, players: before.players.map((p) => ({ ...p, score: p.id === 'a' ? a : b })),
  })
  assert.deepEqual(bowEvents(before, after([hit(810, 300)], 30)), [
    { kind: 'hit', arrowId: 'x', playerId: 'a', at: { x: 810, y: 300 }, target: 't', points: 30 },
    { kind: 'lead', playerId: 'a', at: { x: 810, y: 300 } },
  ])
  const points = (x: number) => (bowEvents(before, after([hit(x, 300)])).find((e) => e.kind === 'hit') as Extract<BowEvent, { kind: 'hit' }>).points
  assert.deepEqual([828.4, 829, 862.4, 863, 899].map(points), [30, 20, 20, 10, 10])
  const flying = { ...hit(800, 600), state: 'flying' as const }
  assert.deepEqual(bowEvents(after([flying]), after([hit(810, 300)], 0, 0, 6)).map((e) => e.kind), ['hit'])
  assert.deepEqual(bowEvents(after([hit(810, 300)]), after([hit(810, 300)], 0, 0, 6)), [])
  assert.deepEqual(bowEvents(before, after([{ ...hit(10, 300), state: 'lodged-boundary' }])), [])
  assert.deepEqual(bowEvents(after([], 20, 10), after([], 20, 30, 6)), [{ kind: 'lead', playerId: 'b', at: before.players[1].origin }])
  assert.deepEqual(bowEvents(after([hit(810, 300, 'b', 'old')], 20, 10), after([hit(810, 300, 'b', 'old'), hit(820, 300, 'a', 'y'), hit(850, 300, 'b', 'z')], 30, 40, 6)).at(-1),
    { kind: 'lead', playerId: 'b', at: { x: 850, y: 300 } })
  assert.deepEqual(bowEvents(after([], 20, 10), after([], 30, 10, 6)), [])
  assert.deepEqual(bowEvents(after([], 20, 10), after([], 20, 20, 6)), [])
})

test('events: a knock is one clank at the tips, however many arrows it struck', () => {
  const w = createBowWorld({ seed: 1, playerIds: ['a'], targets: [] })
  const base = frameOf(w)
  const shaft = (id: string, x: number, y: number, knocks: number) => ({ id, playerId: 'a', position: { x, y }, angle: 0, state: 'flying' as const, tailKick: 0, knocks })
  const pair = (arrows: BoardFrame['arrows'], tick: number) => ({ ...base, tick, arrows })
  const clanks = (a: BoardFrame['arrows'], b: BoardFrame['arrows']) => bowEvents(pair(a, 3), pair(b, 6))
  assert.deepEqual(clanks([shaft('p', 500, 400, 0), shaft('q', 540, 400, 0)], [shaft('p', 500, 400, 1), shaft('q', 540, 400, 1)]),
    [{ kind: 'clank', at: { x: 500, y: 400 } }])
  assert.deepEqual(clanks([shaft('p', 500, 400, 0), shaft('q', 900, 400, 0)], [shaft('p', 500, 400, 1), shaft('q', 900, 400, 1)]),
    [{ kind: 'clank', at: { x: 500, y: 400 } }, { kind: 'clank', at: { x: 900, y: 400 } }])
  assert.deepEqual(clanks([shaft('p', 500, 400, 1)], [shaft('p', 520, 400, 1)]), [])
  assert.deepEqual(clanks([], [shaft('n', 520, 400, 1)]), [{ kind: 'clank', at: { x: 520, y: 400 } }])
  const stuck = { ...shaft('s', 500, 400, 1), state: 'lodged-target' as const }
  assert.deepEqual(clanks([{ ...stuck, knocks: 0 }, shaft('f', 470, 380, 0)], [stuck, shaft('f', 470, 380, 1)]),
    [{ kind: 'clank', at: { x: 470, y: 380 } }])
})

test('events: none on the first frame, across matches, backwards or after a gap a reconnect leaves', () => {
  const w = createBowWorld({ seed: 1, playerIds: ['a'], targets: [{ id: 't', center: { x: 800, y: 300 }, radius: 100 }] })
  const quiet = { ...frameOf(w), tick: 10 }
  const loud = (tick: number, matchId = 'm1') => ({
    ...quiet, tick, matchId, players: quiet.players.map((p) => ({ ...p, score: 30 })),
    arrows: [{ id: 'x', playerId: 'a', position: { x: 800, y: 300 }, angle: 0, state: 'lodged-target' as const, tailKick: 0, knocks: 0 }],
  })
  assert.equal(bowEvents(null, loud(13)).length, 0)
  assert.equal(bowEvents(quiet, loud(13, 'm2')).length, 0)
  assert.equal(bowEvents(quiet, loud(9)).length, 0)
  assert.equal(bowEvents(quiet, loud(41)).length, 0)
  assert.equal(bowEvents(quiet, loud(40)).length, 2)
})

test('events: over a real volley the hits pay exactly what the archers scored', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']
  const w = createBowWorld({ seed: 11, playerIds: ids, config: { reloadMs: 300 } })
  const paid = Object.fromEntries(ids.map((id) => [id, 0]))
  let prev = frameOf(w)
  let leads = 0
  for (let tick = 1; tick <= 600; tick++) {
    ids.forEach((id, i) => {
      setBowAim(w, id, { angle: Math.sin(tick * 0.07 + i) * 0.6, tension: 0.4 + 0.6 * ((tick * 0.013 + i * 0.3) % 1) })
      if ((tick + i * 7) % 23 === 0) releaseBow(w, id)
    })
    stepBow(w)
    if (tick % 3) continue
    const next = frameOf(w)
    for (const event of bowEvents(prev, next)) {
      if (event.kind === 'hit') paid[event.playerId] += event.points
      if (event.kind === 'lead') leads++
    }
    prev = next
  }
  const scores = Object.fromEntries(ids.map((id) => [id, w.players[id].score]))
  assert.ok(Object.values(scores).reduce((sum, n) => sum + n, 0) > 300)
  assert.ok(leads > 0)
  assert.deepEqual(paid, scores)
})
