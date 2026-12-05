import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MinigameFrame, MinigamePhase, State } from '../shared/protocol.ts'
import { bowCall, bowEvents, bowLeaders, bowLit, callSize, settleSlots, stampSpots } from './bow-board.ts'
import { bow } from '../server/minigames/bow/definition.ts'
import { createBowWorld, releaseBow, setBowAim, stepBow } from '../server/minigames/bow/world.ts'
import type { BowWorld } from '../server/minigames/bow/types.ts'

const archer = (id: string, score: number) => ({ id, score, origin: { x: 0, y: 850 }, aim: { angle: 0, tension: 0 }, reloadUntilMs: 0 })

test('the leaders are every archer sharing the top score above zero', () => {
  assert.deepEqual(bowLeaders([]), [])
  assert.deepEqual(bowLeaders([archer('a', 0), archer('b', 0)]), [])
  assert.deepEqual(bowLeaders([archer('a', 10), archer('b', 0)]), ['a'])
  assert.deepEqual(bowLeaders([archer('a', 20), archer('b', 30), archer('c', 10)]), ['b'])
  assert.deepEqual(bowLeaders([archer('a', 20), archer('b', 20), archer('c', 10)]), ['a', 'b'])
  assert.deepEqual(bowLeaders([archer('a', 30), archer('b', 20), archer('c', 30)]), ['a', 'c'])
})

test('while a line is in the air the lit plates are the top of the scores shown, with its archer at the score held', () => {
  const players = [archer('a', 90), archer('b', 100)]
  assert.deepEqual(bowLit(players, []), ['b'])
  assert.deepEqual(bowLit(players, [{ playerId: 'b', held: 70 }]), ['a'])
  assert.deepEqual(bowLit(players, [{ playerId: 'b', held: 90 }]), ['a', 'b'])
  assert.deepEqual(bowLit([archer('a', 0), archer('b', 30)], [{ playerId: 'b', held: 0 }]), [])
  const pair = [archer('a', 20), archer('b', 20), archer('c', 10)]
  assert.deepEqual(bowLit(pair, [{ playerId: 'a', held: 0 }, { playerId: 'b', held: 0 }]), ['c'])
  assert.deepEqual(bowLit(pair, [{ playerId: 'b', held: 0 }]), ['a'])
  assert.deepEqual(bowLit(pair, []), ['a', 'b'])
})

type BoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'bow' }>

const frameOf = (world: BowWorld, matchId = 'm1') =>
  structuredClone({ id: 'bow', role: 'board', matchId, tick: world.tick, serverTime: 0, ...bow.boardFrame(world, (ms) => ms) }) as BoardFrame

test('events: a hit names its archer, target and ring, and a new leader is announced once', () => {
  const w = createBowWorld({ seed: 1, playerIds: ['a', 'b'], targets: [{ id: 't', center: { x: 800, y: 300 }, radius: 100 }] })
  const before = frameOf(w)
  const hit = (x: number, y: number, playerId = 'a', id = 'x') => ({ id, playerId, position: { x, y }, angle: -Math.PI / 2, state: 'lodged-target' as const, tailKick: 0, knocks: 0, hit: { target: 't', points: 30 } })
  const after = (arrows: BoardFrame['arrows'], a = 0, b = 0, tick = 3) => ({
    ...before, tick, arrows, players: before.players.map((p) => ({ ...p, score: p.id === 'a' ? a : b })),
  })
  assert.deepEqual(bowEvents(before, after([hit(810, 300)], 30)), [
    { kind: 'hit', arrowId: 'x', playerId: 'a', at: { x: 810, y: 300 }, target: 't', points: 30 },
    { kind: 'lead', playerId: 'a', at: { x: 810, y: 300 } },
  ])
  const flying = { ...hit(800, 600), state: 'flying' as const, hit: undefined }
  assert.deepEqual(bowEvents(after([flying]), after([hit(810, 300)], 0, 0, 6)).map((e) => e.kind), ['hit'])
  assert.deepEqual(bowEvents(after([hit(810, 300)]), after([hit(810, 300)], 0, 0, 6)), [])
  assert.deepEqual(bowEvents(before, after([{ ...hit(10, 300), state: 'lodged-boundary', hit: undefined }])), [])
  assert.deepEqual(bowEvents(after([], 20, 10), after([], 20, 30, 6)), [{ kind: 'lead', playerId: 'b', at: before.players[1].origin }])
  assert.deepEqual(bowEvents(after([hit(810, 300, 'b', 'old')], 20, 10), after([hit(810, 300, 'b', 'old'), hit(820, 300, 'a', 'y'), hit(850, 300, 'b', 'z')], 30, 40, 6)).at(-1),
    { kind: 'lead', playerId: 'b', at: { x: 850, y: 300 } })
  assert.deepEqual(bowEvents(after([], 20, 10), after([], 30, 10, 6)), [])
})

test('events: a lead is announced for each archer who scores into the top, not for one already there', () => {
  const w = createBowWorld({ seed: 1, playerIds: ['a', 'b', 'c'], targets: [{ id: 't', center: { x: 800, y: 300 }, radius: 100 }] })
  const base = frameOf(w)
  const at = (scores: number[], tick: number) => ({ ...base, tick, players: base.players.map((p, i) => ({ ...p, score: scores[i] })) })
  const leads = (from: number[], to: number[]) => bowEvents(at(from, 3), at(to, 6)).flatMap((e) => e.kind === 'lead' ? [e.playerId] : [])
  assert.deepEqual(leads([0, 0, 0], [10, 0, 0]), ['a'])
  assert.deepEqual(leads([20, 10, 0], [20, 20, 0]), ['b'])
  assert.deepEqual(leads([20, 20, 0], [30, 20, 0]), [])
  assert.deepEqual(leads([20, 10, 10], [20, 20, 20]), ['b', 'c'])
  assert.deepEqual(leads([20, 20, 0], [20, 20, 30]), ['c'])
  assert.deepEqual(leads([30, 20, 0], [30, 20, 10]), [])
})

test('stamps on a target stack straight above it, then down its sides, never nearer another target', () => {
  const layouts = [
    [[170, 280, 48], [480, 170, 42], [800, 330, 56], [1120, 200, 44], [1430, 300, 50]],
    ...Array.from({ length: 500 }, (_, seed) => createBowWorld({ seed, playerIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] }).targets.map((t) => [t.center.x, t.center.y, t.radius])),
  ].map((rows) => rows.map(([x, y, radius]) => ({ center: { x, y }, radius })))
  for (const targets of layouts) {
    for (const target of targets) {
      const spots = stampSpots(target, targets)
      assert.ok(spots.length >= 1 && spots.length <= 3)
      const above = spots.filter((s) => !s.side)
      assert.ok(above.every((s, k) => s.x === target.center.x && (k === 0 || s.y < above[k - 1].y)))
      for (const s of spots) {
        const mid = s.side ? { x: s.x + s.side * 50, y: s.y } : { x: s.x, y: s.y - 33 }
        const away = (t: typeof target) => Math.hypot(mid.x - t.center.x, mid.y - t.center.y)
        assert.ok(targets.every((t) => t === target || away(t) > away(target)))
      }
    }
  }
})

test('events: a knock is one clank at the tips, however many arrows it struck', () => {
  const w = createBowWorld({ seed: 1, playerIds: ['a'], targets: [] })
  const base = frameOf(w)
  const shaft = (id: string, x: number, y: number, knocks: number) => ({ id, playerId: 'a', position: { x, y }, angle: 0, state: 'flying' as const, tailKick: 0, knocks })
  const pair = (arrows: BoardFrame['arrows'], tick: number) => ({ ...base, tick, arrows })
  const clanks = (a: BoardFrame['arrows'], b: BoardFrame['arrows']) => bowEvents(pair(a, 3), pair(b, 6))
  assert.deepEqual(clanks([shaft('p', 500, 400, 0), shaft('q', 540, 400, 0)], [shaft('p', 500, 400, 1), shaft('q', 540, 400, 1)]),
    [{ kind: 'clank', at: { x: 500, y: 400 }, playerId: 'a' }])
  assert.deepEqual(clanks([shaft('p', 500, 400, 0), shaft('q', 900, 400, 0)], [shaft('p', 500, 400, 1), shaft('q', 900, 400, 1)]),
    [{ kind: 'clank', at: { x: 500, y: 400 }, playerId: 'a' }, { kind: 'clank', at: { x: 900, y: 400 }, playerId: 'a' }])
  assert.deepEqual(clanks([shaft('p', 500, 400, 1)], [shaft('p', 520, 400, 1)]), [])
  assert.deepEqual(clanks([], [shaft('n', 520, 400, 1)]), [{ kind: 'clank', at: { x: 520, y: 400 }, playerId: 'a' }])
  const stuck = { ...shaft('s', 500, 400, 1), playerId: 'z', state: 'lodged-target' as const }
  assert.deepEqual(clanks([{ ...stuck, knocks: 0 }, shaft('f', 470, 380, 0)], [stuck, shaft('f', 470, 380, 1)]),
    [{ kind: 'clank', at: { x: 470, y: 380 }, playerId: 'a' }])
})

test('events: none on the first frame, across matches, backwards or after a gap a reconnect leaves', () => {
  const w = createBowWorld({ seed: 1, playerIds: ['a'], targets: [{ id: 't', center: { x: 800, y: 300 }, radius: 100 }] })
  const quiet = { ...frameOf(w), tick: 10 }
  const loud = (tick: number, matchId = 'm1') => ({
    ...quiet, tick, matchId, players: quiet.players.map((p) => ({ ...p, score: 30 })),
    arrows: [{ id: 'x', playerId: 'a', position: { x: 800, y: 300 }, angle: 0, state: 'lodged-target' as const, tailKick: 0, knocks: 0, hit: { target: 't', points: 30 } }],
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

test('the call names the winner and the margin over the runner-up, or the archers sharing the win', () => {
  const name = (id: string) => id.toUpperCase()
  const r = (playerId: string, points: number) => ({ playerId, points, shots: 0 })
  assert.equal(bowCall([], name), null)
  assert.equal(bowCall([r('a', 0), r('b', 0)], name), null)
  assert.deepEqual(bowCall([r('a', 90), r('b', 60), r('c', 0)], name), { stamp: 'Wins Bow by 30', name: 'A', winners: ['a'] })
  assert.deepEqual(bowCall([r('a', 40), r('b', 0)], name), { stamp: 'Wins Bow by 40', name: 'A', winners: ['a'] })
  assert.deepEqual(bowCall([r('a', 40)], name), { stamp: 'Wins Bow', name: 'A', winners: ['a'] })
  assert.deepEqual(bowCall([r('a', 50), r('b', 50), r('c', 10)], name), { stamp: 'Share the win', name: 'A & B', winners: ['a', 'b'] })
  assert.equal(bowCall([r('a', 50), r('b', 50), r('c', 50)], name)?.name, 'A, B & C')
  assert.equal(bowCall([r('a', 5), r('b', 5), r('c', 5), r('d', 5)], name)?.name, '4 archers')
})

test('a long call steps its size down to fit the room and a short one keeps the full size', () => {
  assert.equal(callSize('Eve'), 110)
  assert.ok(callSize('Bartholomew-Alexandra & Maximiliana') * 0.55 * 35 <= 1100)
  assert.ok(callSize('Bartholomew-Alexandra & Maximiliana') < 110)
})

test('a stamp drops to the lowest place its target has free once the stamps under it retire', () => {
  const at = (id: number, target: string | null, slot: number) => ({ id, target, slot })
  const group = (s: { target: string | null }) => s.target
  assert.deepEqual(settleSlots([at(2, 't', 1), at(3, 't', 2), at(4, 'u', 1), at(5, null, 4)], group),
    [at(2, 't', 0), at(3, 't', 1), at(4, 'u', 0), at(5, null, 4)])
  const settled = [at(1, 't', 0), at(2, 't', 1)]
  assert.equal(settleSlots(settled, group)[1], settled[1])
})
