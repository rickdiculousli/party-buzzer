import test from 'node:test'
import assert from 'node:assert/strict'
import { BOW3D_CAMERA, BOW3D_LANES, decodeBow3dBinary, matchIdHash16 } from '../../../shared/bow3d.ts'
import { Hub, type Conn } from '../../hub.ts'
import { newState } from '../../state.ts'
import { MinigameRuntime } from '../runtime.ts'
import { bow3d } from './definition.ts'
import { bow3dResults, createBow3dWorld, releaseBow3d, setBow3dAim, setBow3dPresence, stepBow3d } from './world.ts'

function projectToUV(x: number, y: number, z: number): { u: number; v: number } {
  const fx = BOW3D_CAMERA.lookAt.x - BOW3D_CAMERA.pos.x
  const fy = BOW3D_CAMERA.lookAt.y - BOW3D_CAMERA.pos.y
  const fz = BOW3D_CAMERA.lookAt.z - BOW3D_CAMERA.pos.z
  const fl = Math.hypot(fx, fy, fz)
  const forward = { x: fx / fl, y: fy / fl, z: fz / fl }
  const rx = -forward.z
  const rz = forward.x
  const rl = Math.hypot(rx, rz)
  const right = { x: rx / rl, y: 0, z: rz / rl }
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  }
  const dx = x - BOW3D_CAMERA.pos.x
  const dy = y - BOW3D_CAMERA.pos.y
  const dz = z - BOW3D_CAMERA.pos.z
  const depth = dx * forward.x + dy * forward.y + dz * forward.z
  const tanHalfY = Math.tan((BOW3D_CAMERA.fovDeg * Math.PI) / 360)
  const ndcX = (dx * right.x + dy * right.y + dz * right.z) / (depth * tanHalfY * BOW3D_CAMERA.aspect)
  const ndcY = (dx * up.x + dy * up.y + dz * up.z) / (depth * tanHalfY)
  return { u: (ndcX + 1) * 0.5, v: (1 - ndcY) * 0.5 }
}

test('bow3d spawns 9 targets across 3 depth lanes and advances charge while holding', () => {
  const world = createBow3dWorld({ seed: 7, playerIds: ['a', 'b'] })
  assert.equal(world.targets.length, 9)
  assert.deepEqual([...new Set(world.targets.map((t) => t.position.z))].sort((a, b) => b - a), BOW3D_LANES.map((l) => l.z))

  setBow3dAim(world, 'a', 0.5, 0.5, true)
  for (let i = 0; i < 30; i++) stepBow3d(world)
  const midCharge = world.players.a.charge
  assert.ok(midCharge > 0.6 && midCharge < 0.75)

  setBow3dAim(world, 'a', 0.85, 0.25, true)
  stepBow3d(world)
  assert.ok(world.players.a.charge > midCharge, 'dragging aim across the pad keeps charging without resetting')

  const res = releaseBow3d(world, 'a', 0.85, 0.25)
  assert.equal(res.status, 'accepted')
  assert.equal(world.players.a.holding, false)
  assert.equal(world.players.a.shots, 1)
  assert.equal(world.arrows.length, 1)
  assert.ok(world.arrows[0].velocity.z < 0, 'arrow flies away into -Z')

  setBow3dAim(world, 'a', 0.4, 0.45, true)
  assert.equal(world.players.a.holding, true, 'immediate re-hold senses touch with zero lockout')
  for (let i = 0; i < 12; i++) stepBow3d(world)
  assert.equal(world.players.a.charge, 0, 'delays draw ramp during default 250 ms draw delay')
  for (let i = 0; i < 6; i++) stepBow3d(world)
  assert.ok(world.players.a.charge > 0, 'starts charging automatically once 250 ms delay passes without re-tapping')

  const nocked = createBow3dWorld({ seed: 7, playerIds: ['a'], config: { reloadMs: 200 } })
  assert.equal(releaseBow3d(nocked, 'a', 0.5, 0.5).status, 'accepted')
  setBow3dAim(nocked, 'a', 0.45, 0.45, true)
  assert.equal(nocked.players.a.holding, true, 'holding during optional nock delay keeps sight live')
  for (let i = 0; i < 6; i++) stepBow3d(nocked)
  assert.equal(nocked.players.a.charge, 0, 'waits until nock delay ends to ramp charge')
  const earlyRelease = releaseBow3d(nocked, 'a', 0.45, 0.45)
  assert.deepEqual(earlyRelease, { status: 'refused', reason: 'reloading' })
  assert.equal(nocked.players.a.holding, false, 'refused release clears holding so no ghost reticle charges on TV')
  assert.equal(nocked.players.a.chargeStartMs, null)

  setBow3dAim(nocked, 'a', 0.45, 0.45, true)
  for (let i = 0; i < 12; i++) stepBow3d(nocked)
  assert.ok(nocked.players.a.charge > 0, 'ramps automatically once nock ends without re-tapping')

  setBow3dPresence(nocked, [])
  assert.equal(nocked.players.a.connected, false)
  assert.equal(nocked.players.a.holding, false, 'disconnect clears active draw so no ghost reticle freezes on TV')
  assert.equal(nocked.players.a.charge, 0)

  assert.equal(bow3d.classify({ kind: 'aim', u: 0.5, v: 0.5, holding: true }), 'continuous')
  assert.equal(bow3d.classify({ kind: 'release', u: 0.5, v: 0.5, at: 100 }), 'discrete')
  assert.equal(bow3d.classify({ kind: 'aim', u: Number.NaN, v: 0.5, holding: true }), null)
  assert.equal(bow3d.classify({ kind: 'bogus' }), null)

  const grace = createBow3dWorld({ seed: 7, playerIds: ['a'], config: { ceaseFireMs: 50 } })
  assert.equal(releaseBow3d(grace, 'a', 0.5, 0.5, 0.5).status, 'accepted')
  for (let i = 0; i < 5; i++) stepBow3d(grace)
  assert.equal(bow3d.finished!(grace), false, 'waits for flying arrows past ceaseFireMs before finishing')
  grace.arrows = []
  assert.equal(bow3d.finished!(grace), true)
})

test('swept 3D hit scores by depth lane and lodged arrow rides with moving target', () => {
  const world = createBow3dWorld({ seed: 11, playerIds: ['a'] })
  const farTarget = world.targets.find((t) => t.lane === 2)!
  farTarget.speed = 0.05
  const { u, v } = projectToUV(farTarget.position.x, farTarget.position.y + 0.35, farTarget.position.z)
  const res = releaseBow3d(world, 'a', u, v, 1)
  assert.equal(res.status, 'accepted')

  let lodged = false
  let xAtHit = 0
  for (let i = 0; i < 90; i++) {
    stepBow3d(world)
    const arrow = world.arrows[0]
    if (arrow?.state === 1) {
      lodged = true
      xAtHit = arrow.position.x
      break
    }
  }
  assert.equal(lodged, true)
  assert.ok(world.players.a.score >= BOW3D_LANES[2].points.outer)
  assert.equal(world.players.a.hits, 1)

  for (let i = 0; i < 30; i++) stepBow3d(world)
  assert.notEqual(world.arrows[0].position.x, xAtHit, 'lodged arrow follows target movement')
  assert.deepEqual(bow3dResults(world)[0].playerId, 'a')
})

test('missed arrow lodges into backstop or floor and counts as a miss', () => {
  const world = createBow3dWorld({ seed: 3, playerIds: ['a'] })
  world.targets = []
  const res = releaseBow3d(world, 'a', 0.5, 0.95, 0.1)
  assert.equal(res.status, 'accepted')
  for (let i = 0; i < 120; i++) stepBow3d(world)
  assert.equal(world.players.a.misses, 1)
  assert.equal(world.players.a.hits, 0)
  assert.equal(world.arrows[0]?.state, 2)
})

test('hub sends 30 Hz binary frames to board while deduplicating JSON phone frames', () => {
  let clock = 10_000
  const state = newState()
  const hub = new Hub(state)
  const runtime = new MinigameRuntime(state, {
    now: () => clock,
    onState: (cause) => hub.minigameChanged(cause),
    onFrame: (boardDue) => hub.broadcastMinigame(boardDue),
    onAck: (id, ack) => hub.acknowledgeMinigame(id, ack),
    onComplete: (id, results) => hub.completeMinigame(id, results),
  })
  hub.setMinigameRuntime(runtime)

  const boardBin: Uint8Array[] = []
  const boardJson: unknown[] = []
  const phoneFrames: unknown[] = []
  const host: Conn = { id: 'h', send: () => {} }
  const board: Conn = {
    id: 'b',
    send: (msg) => { if (msg.t === 'minigameFrame') boardJson.push(msg) },
    sendBinary: (data) => boardBin.push(data),
  }
  const phone: Conn = {
    id: 'p',
    send: (msg) => { if (msg.t === 'minigameFrame') phoneFrames.push(msg) },
  }
  hub.add(host); hub.add(board); hub.add(phone)
  hub.handle(host, { t: 'hello', role: 'host' })
  hub.handle(board, { t: 'hello', role: 'board' })
  hub.handle(phone, { t: 'hello', role: 'player', name: 'Ada' })

  assert.equal(hub.dispatch({ a: 'prepareMinigame', id: 'bow3d', options: { durationSec: 20, seed: 5 } }).status, 'applied')
  assert.equal(hub.dispatch({ a: 'startMinigame' }).status, 'applied')
  const matchId = state.minigame!.matchId

  clock = state.minigame!.startsAt! + 1
  runtime.pump()
  const binStart = boardBin.length
  const phoneStart = phoneFrames.length

  for (let i = 0; i < 10; i++) {
    clock += 17
    runtime.pump()
  }

  assert.equal(boardJson.length, 0, 'binary-capable board never receives JSON minigameFrame spam')
  assert.ok(boardBin.length - binStart >= 4 && boardBin.length - binStart <= 6, `expected ~5 binary frames for 10 ticks at 30 Hz, got ${boardBin.length - binStart}`)
  assert.equal(phoneFrames.length - phoneStart, 0, 'phone receives 0 redundant frames when nothing changed')

  const snap = decodeBow3dBinary(boardBin[boardBin.length - 1])
  assert.ok(snap)
  assert.equal(snap.matchHash, matchIdHash16(matchId))
  assert.equal(snap.players.length, 1)
  assert.equal(snap.targets.length, 9)
  assert.equal(bow3d.boardFrameEveryTicks, 2)
})
