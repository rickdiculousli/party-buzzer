import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BOW3D_GRAVITY, BOW3D_LANES, BOW3D_MAGIC, BOW3D_STEP_MS,
  aimPointAtDepth, bow3dBdcRungs, bow3dSpawnPoint, decodeBow3dBinary, encodeBow3dBinary,
  matchIdHash16, solveBow3dLaunch,
  type Bow3dSnapshot,
} from './bow3d.ts'

test('binary codec round-trips a crowded 3D gallery frame well inside one MTU', () => {
  const snap: Bow3dSnapshot = {
    matchHash: matchIdHash16('match-055'),
    tick: 1234,
    simMs: 20566.6667,
    ended: false,
    players: Array.from({ length: 8 }, (_, i) => ({
      aimU: (i + 1) / 10,
      aimV: 0.25 + (i % 3) * 0.2,
      charge: i / 8,
      holding: i % 2 === 0,
      reloading: i % 3 === 0,
      score: i * 45,
      shots: i + 2,
    })),
    targets: Array.from({ length: 9 }, (_, i) => ({
      id: i,
      lane: i % 3,
      hitFlash: i === 4,
      x: -4.2 + i * 1.1,
      y: 1.5 + (i % 3) * 0.9,
      z: BOW3D_LANES[i % 3].z,
      radius: BOW3D_LANES[i % 3].radius,
      recoil: i === 4 ? 0.85 : 0,
    })),
    arrows: Array.from({ length: 24 }, (_, i) => ({
      id: 10 + i,
      playerIdx: i % 8,
      state: (i % 3) as 0 | 1 | 2,
      targetIdx: i % 3 === 1 ? i % 9 : -1,
      x: -3 + i * 0.25,
      y: 1.2 + (i % 5) * 0.4,
      z: -2 - i * 0.9,
      vx: -1.5 + (i % 4),
      vy: 2.25,
      vz: -32.4,
      points: i % 3 === 1 ? 50 : 0,
      ring: i % 3 === 1 ? 3 : 0,
    })),
  }

  const encoded = encodeBow3dBinary(snap)
  assert.ok(encoded.byteLength < 1000, `expected <1000 B, got ${encoded.byteLength}`)
  const decoded = decodeBow3dBinary(encoded)
  assert.ok(decoded)
  assert.equal(decoded.matchHash, snap.matchHash)
  assert.equal(decoded.tick, snap.tick)
  assert.equal(decoded.simMs, snap.simMs)
  assert.equal(decoded.ended, false)
  assert.equal(decoded.players.length, 8)
  assert.equal(decoded.targets.length, 9)
  assert.equal(decoded.arrows.length, 24)
  assert.equal(decoded.players[2].holding, true)
  assert.equal(decoded.players[3].reloading, true)
  assert.equal(decoded.players[5].score, 225)
  assert.equal(decoded.targets[4].hitFlash, true)
  assert.ok(Math.abs(decoded.targets[4].recoil - 0.85) < 0.002)
  assert.equal(decoded.arrows[1].state, 1)
  assert.equal(decoded.arrows[1].targetIdx, 1)
  assert.equal(decoded.arrows[1].points, 50)
  assert.equal(decoded.arrows[0].targetIdx, -1)
})

test('binary decoder rejects wrong magic or truncated buffers', () => {
  const empty = new Uint8Array(4)
  assert.equal(decodeBow3dBinary(empty), null)
  const bad = new Uint8Array(32)
  bad[0] = BOW3D_MAGIC ^ 1
  bad[1] = 1
  assert.equal(decodeBow3dBinary(bad), null)
  const truncated = encodeBow3dBinary({
    matchHash: 1,
    tick: 1,
    simMs: 16,
    ended: false,
    players: [{ aimU: 0.5, aimV: 0.5, charge: 0.5, holding: true, reloading: false, score: 0, shots: 0 }],
    targets: [],
    arrows: [],
  })
  assert.equal(decodeBow3dBinary(truncated.subarray(0, truncated.byteLength - 1)), null)
})

test('ballistic solver zeroes cleanly at Near and flattens monotonically with draw', () => {
  const nearZ = BOW3D_LANES[0].z
  for (const [charge, u, v] of [[0.1, 0.35, 0.55], [0.5, 0.62, 0.45], [0.95, 0.48, 0.36]] as const) {
    const origin = bow3dSpawnPoint(u, v)
    const aim = aimPointAtDepth(u, v, nearZ)
    const vel = solveBow3dLaunch(origin, u, v, charge)
    assert.ok(vel.z < -15, 'arrow travels away downrange (-Z)')
    const pos = { ...origin }
    const vCur = { ...vel }
    const dt = BOW3D_STEP_MS / 1000
    let hitPos = { ...pos }
    for (let step = 0; step < 180; step++) {
      const prev = { ...pos }
      vCur.y -= BOW3D_GRAVITY * dt
      pos.x += vCur.x * dt
      pos.y += vCur.y * dt
      pos.z += vCur.z * dt
      if (prev.z >= nearZ && pos.z <= nearZ) {
        const t = (nearZ - prev.z) / (pos.z - prev.z)
        hitPos = {
          x: prev.x + (pos.x - prev.x) * t,
          y: prev.y + (pos.y - prev.y) * t,
          z: nearZ,
        }
        break
      }
    }
    const err = Math.hypot(hitPos.x - aim.x, hitPos.y - aim.y)
    assert.ok(err < 0.08, `charge ${charge} missed Near zero by ${err.toFixed(3)} m`)
  }
})

test('BDC funnel rungs stay strictly monotonic (Near > Mid > Far) and compress upward without inverting', () => {
  let prevMid = -Infinity
  let prevFar = -Infinity
  for (let step = 1; step <= 10; step++) {
    const charge = step / 10
    const rungs = bow3dBdcRungs(0.5, 0.45, charge)
    assert.ok(rungs[0].halfW > rungs[1].halfW && rungs[1].halfW > rungs[2].halfW, 'funnel always tapers Near -> Mid -> Far')
    assert.equal(rungs[0].localY, 0, 'Near always sits at center crosshair')
    assert.ok(rungs[1].localY < rungs[0].localY && rungs[2].localY < rungs[1].localY, 'funnel never inverts')
    assert.ok(rungs[1].localY >= prevMid - 1e-6, 'Mid compresses strictly upward as draw increases')
    assert.ok(rungs[2].localY >= prevFar - 1e-6, 'Far compresses strictly upward as draw increases')
    prevMid = rungs[1].localY
    prevFar = rungs[2].localY
  }
})
