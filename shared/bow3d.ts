export type Vec3 = { x: number; y: number; z: number }

export const BOW3D_MAGIC = 0xb3
export const BOW3D_VERSION = 1
export const BOW3D_STEP_MS = 1000 / 60
export const BOW3D_GRAVITY = 4.9
export const BOW3D_CHARGE_MS = 750
export const BOW3D_ASPECT = 16 / 9
export const BOW3D_FOV_DEG = 44

export const BOW3D_CAMERA = {
  pos: { x: 0, y: 3.35, z: 4.5 },
  lookAt: { x: 0, y: 2.35, z: -16 },
  fovDeg: BOW3D_FOV_DEG,
  aspect: BOW3D_ASPECT,
} as const

export const BOW3D_GALLERY = {
  backstopZ: -27.5,
  wallX: 11.2,
  floorY: 0,
  ceilingY: 8.6,
  stationY: 3.15,
  stationZ: 1.45,
} as const

export const BOW3D_LANES = [
  { lane: 0, label: 'Near', z: -5.5, xSpan: 4.8, yBase: 1.65, yAmp: 0.2, radius: 0.68, speed: 1.85, points: { outer: 10, inner: 20, bull: 30 } },
  { lane: 1, label: 'Mid', z: -13.5, xSpan: 7.2, yBase: 2.55, yAmp: 0.32, radius: 0.86, speed: 2.55, points: { outer: 20, inner: 35, bull: 50 } },
  { lane: 2, label: 'Far', z: -23.5, xSpan: 9.4, yBase: 3.35, yAmp: 0.42, radius: 1.06, speed: 3.35, points: { outer: 30, inner: 50, bull: 75 } },
] as const

export const BOW3D_RING_BULL = 0.3
export const BOW3D_RING_INNER = 0.64

export const BOW3D_MIN_SPEED = 20
export const BOW3D_MAX_SPEED = 56
export const BOW3D_AIM_BOUNDS = { minU: 0.04, maxU: 0.96, minV: 0.06, maxV: 0.86 } as const

export function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n))
}

export function clampBow3dAim(u: number, v: number): { u: number; v: number } {
  return {
    u: Math.max(BOW3D_AIM_BOUNDS.minU, Math.min(BOW3D_AIM_BOUNDS.maxU, u)),
    v: Math.max(BOW3D_AIM_BOUNDS.minV, Math.min(BOW3D_AIM_BOUNDS.maxV, v)),
  }
}

export function matchIdHash16(matchId: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < matchId.length; i++) {
    h ^= matchId.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return (h ^ (h >>> 16)) & 0xffff
}

function cameraBasis(): { forward: Vec3; right: Vec3; up: Vec3; tanHalfY: number } {
  const fx = BOW3D_CAMERA.lookAt.x - BOW3D_CAMERA.pos.x
  const fy = BOW3D_CAMERA.lookAt.y - BOW3D_CAMERA.pos.y
  const fz = BOW3D_CAMERA.lookAt.z - BOW3D_CAMERA.pos.z
  const fl = Math.hypot(fx, fy, fz) || 1
  const forward = { x: fx / fl, y: fy / fl, z: fz / fl }
  const rx = -forward.z
  const ry = 0
  const rz = forward.x
  const rl = Math.hypot(rx, ry, rz) || 1
  const right = { x: rx / rl, y: ry / rl, z: rz / rl }
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  }
  const tanHalfY = Math.tan((BOW3D_CAMERA.fovDeg * Math.PI) / 360)
  return { forward, right, up, tanHalfY }
}

const BASIS = cameraBasis()

export function aimRayDirection(u: number, v: number): Vec3 {
  const ndcX = clamp01(u) * 2 - 1
  const ndcY = 1 - clamp01(v) * 2
  const sx = ndcX * BASIS.tanHalfY * BOW3D_CAMERA.aspect
  const sy = ndcY * BASIS.tanHalfY
  const dx = BASIS.forward.x + BASIS.right.x * sx + BASIS.up.x * sy
  const dy = BASIS.forward.y + BASIS.right.y * sx + BASIS.up.y * sy
  const dz = BASIS.forward.z + BASIS.right.z * sx + BASIS.up.z * sy
  const len = Math.hypot(dx, dy, dz) || 1
  return { x: dx / len, y: dy / len, z: dz / len }
}

export function aimPointAtDepth(u: number, v: number, depthZ: number): Vec3 {
  const dir = aimRayDirection(u, v)
  const t = (depthZ - BOW3D_CAMERA.pos.z) / (dir.z || -1)
  return {
    x: BOW3D_CAMERA.pos.x + dir.x * t,
    y: BOW3D_CAMERA.pos.y + dir.y * t,
    z: depthZ,
  }
}

export function focusDepthForCharge(charge: number): number {
  const c = clamp01(charge)
  return BOW3D_LANES[0].z + (BOW3D_LANES[2].z - BOW3D_LANES[0].z) * c
}

export function launchSpeedForCharge(charge: number): number {
  return BOW3D_MIN_SPEED + (BOW3D_MAX_SPEED - BOW3D_MIN_SPEED) * clamp01(charge)
}

export function bow3dSpawnPoint(u: number, v: number): Vec3 {
  return aimPointAtDepth(u, v, BOW3D_GALLERY.stationZ)
}

export function solveBow3dLaunch(origin: Vec3, u: number, v: number, charge: number): Vec3 {
  const c = clamp01(charge)
  const dir = aimRayDirection(u, v)
  const speed = launchSpeedForCharge(c)
  const vz = Math.min(-0.1, dir.z * speed)
  const tNear = Math.max(0, (BOW3D_LANES[0].z - origin.z) / vz)
  return {
    x: dir.x * speed,
    y: dir.y * speed + 0.5 * BOW3D_GRAVITY * tNear,
    z: vz,
  }
}

export function predictBow3dAtDepth(origin: Vec3, u: number, v: number, charge: number, planeZ: number): Vec3 {
  const vel = solveBow3dLaunch(origin, u, v, charge)
  const vz = Math.min(-0.1, vel.z)
  const t = Math.max(0, (planeZ - origin.z) / vz)
  return {
    x: origin.x + vel.x * t,
    y: origin.y + vel.y * t - 0.5 * BOW3D_GRAVITY * t * t,
    z: planeZ,
  }
}

export type Bow3dBdcRung = {
  lane: 0 | 1 | 2
  localY: number
  halfW: number
  active: boolean
}

const BDC_REF_Z = BOW3D_LANES[1].z
const BDC_REF_DIST = BOW3D_CAMERA.pos.z - BDC_REF_Z
const BDC_REF_SCALE = BDC_REF_DIST / 13.5
const BDC_HALF_W: readonly [number, number, number] = [0.6, 0.42, 0.27]

export function bow3dBdcRungs(u: number, v: number, charge: number): Bow3dBdcRung[] {
  const c = Math.max(0.08, clamp01(charge))
  const origin = bow3dSpawnPoint(u, v)
  const widthTighten = 1 - c * 0.14
  const activeLane = chargeLaneIndex(c)
  return BOW3D_LANES.map((laneSpec, i) => {
    const laneZ = laneSpec.z
    const distL = Math.max(1, BOW3D_CAMERA.pos.z - laneZ)
    const aimAtLane = aimPointAtDepth(u, v, laneZ)
    const pred = predictBow3dAtDepth(origin, u, v, c, laneZ)
    const rawY = ((pred.y - aimAtLane.y) * (BDC_REF_DIST / distL)) / BDC_REF_SCALE
    const localY = i === 0 ? 0 : Math.max(-2.15, Math.min(-0.04 * i, rawY))
    return {
      lane: laneSpec.lane,
      localY,
      halfW: BDC_HALF_W[i] * widthTighten,
      active: laneSpec.lane === activeLane,
    }
  })
}

export function stationXForIndex(index: number, count: number): number {
  if (count <= 1) return 0
  const span = Math.min(4.8, (count - 1) * 0.95)
  return -span / 2 + (span * index) / (count - 1)
}

export function chargeLaneIndex(charge: number): 0 | 1 | 2 {
  if (charge < 0.36) return 0
  if (charge < 0.72) return 1
  return 2
}

export type Bow3dArrowStateCode = 0 | 1 | 2

export type Bow3dSnapshotPlayer = {
  aimU: number
  aimV: number
  charge: number
  holding: boolean
  reloading: boolean
  connected?: boolean
  score: number
  shots: number
}

export type Bow3dSnapshotTarget = {
  id: number
  lane: number
  hitFlash: boolean
  x: number
  y: number
  z: number
  radius: number
  recoil: number
}

export type Bow3dSnapshotArrow = {
  id: number
  playerIdx: number
  state: Bow3dArrowStateCode
  targetIdx: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  points: number
  ring: number
}

export type Bow3dSnapshot = {
  matchHash: number
  tick: number
  simMs: number
  ended: boolean
  players: Bow3dSnapshotPlayer[]
  targets: Bow3dSnapshotTarget[]
  arrows: Bow3dSnapshotArrow[]
}

const HEADER_BYTES = 20
const PLAYER_BYTES = 12
const TARGET_BYTES = 12
const ARROW_BYTES = 18

const clampI16 = (n: number) => Math.max(-32768, Math.min(32767, Math.round(n)))
const clampU16 = (n: number) => Math.max(0, Math.min(65535, Math.round(n)))

export function encodeBow3dBinary(snap: Bow3dSnapshot): Uint8Array {
  const pCount = Math.min(255, snap.players.length)
  const tCount = Math.min(255, snap.targets.length)
  const aCount = Math.min(255, snap.arrows.length)
  const out = new Uint8Array(HEADER_BYTES + pCount * PLAYER_BYTES + tCount * TARGET_BYTES + aCount * ARROW_BYTES)
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength)
  let o = 0
  dv.setUint8(o++, BOW3D_MAGIC)
  dv.setUint8(o++, BOW3D_VERSION)
  dv.setUint8(o++, pCount)
  dv.setUint8(o++, tCount)
  dv.setUint8(o++, aCount)
  dv.setUint8(o++, snap.ended ? 1 : 0)
  dv.setUint16(o, snap.matchHash & 0xffff, true); o += 2
  dv.setUint32(o, snap.tick >>> 0, true); o += 4
  dv.setFloat64(o, snap.simMs, true); o += 8

  for (let i = 0; i < pCount; i++) {
    const p = snap.players[i]
    dv.setInt16(o, clampI16(p.aimU * 10000), true); o += 2
    dv.setInt16(o, clampI16(p.aimV * 10000), true); o += 2
    dv.setUint16(o, clampU16(p.charge * 10000), true); o += 2
    dv.setUint8(o++, (p.holding ? 1 : 0) | (p.reloading ? 2 : 0) | (p.connected === false ? 0 : 4))
    dv.setUint8(o++, 0)
    dv.setInt16(o, clampI16(p.score), true); o += 2
    dv.setUint16(o, clampU16(p.shots), true); o += 2
  }

  for (let i = 0; i < tCount; i++) {
    const t = snap.targets[i]
    dv.setUint8(o++, t.id & 0xff)
    dv.setUint8(o++, (t.lane & 0x03) | (t.hitFlash ? 0x04 : 0))
    dv.setInt16(o, clampI16(t.x * 100), true); o += 2
    dv.setInt16(o, clampI16(t.y * 100), true); o += 2
    dv.setInt16(o, clampI16(t.z * 100), true); o += 2
    dv.setUint16(o, clampU16(t.radius * 100), true); o += 2
    dv.setInt16(o, clampI16(t.recoil * 1000), true); o += 2
  }

  for (let i = 0; i < aCount; i++) {
    const a = snap.arrows[i]
    dv.setUint16(o, a.id & 0xffff, true); o += 2
    dv.setUint8(o++, a.playerIdx & 0xff)
    const tid = a.targetIdx < 0 ? 63 : Math.min(62, a.targetIdx)
    dv.setUint8(o++, ((a.state & 0x03) << 6) | tid)
    dv.setInt16(o, clampI16(a.x * 100), true); o += 2
    dv.setInt16(o, clampI16(a.y * 100), true); o += 2
    dv.setInt16(o, clampI16(a.z * 100), true); o += 2
    dv.setInt16(o, clampI16(a.vx * 100), true); o += 2
    dv.setInt16(o, clampI16(a.vy * 100), true); o += 2
    dv.setInt16(o, clampI16(a.vz * 100), true); o += 2
    dv.setUint8(o++, Math.max(0, Math.min(255, Math.round(a.points))))
    dv.setUint8(o++, a.ring & 0x03)
  }

  return out
}

export function decodeBow3dBinary(input: ArrayBuffer | Uint8Array): Bow3dSnapshot | null {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (bytes.byteLength < HEADER_BYTES) return null
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (dv.getUint8(0) !== BOW3D_MAGIC || dv.getUint8(1) !== BOW3D_VERSION) return null
  const pCount = dv.getUint8(2)
  const tCount = dv.getUint8(3)
  const aCount = dv.getUint8(4)
  const expected = HEADER_BYTES + pCount * PLAYER_BYTES + tCount * TARGET_BYTES + aCount * ARROW_BYTES
  if (bytes.byteLength < expected) return null

  const ended = (dv.getUint8(5) & 1) !== 0
  const matchHash = dv.getUint16(6, true)
  const tick = dv.getUint32(8, true)
  const simMs = dv.getFloat64(12, true)
  let o = HEADER_BYTES

  const players: Bow3dSnapshotPlayer[] = new Array(pCount)
  for (let i = 0; i < pCount; i++) {
    const aimU = dv.getInt16(o, true) / 10000; o += 2
    const aimV = dv.getInt16(o, true) / 10000; o += 2
    const charge = dv.getUint16(o, true) / 10000; o += 2
    const flags = dv.getUint8(o++); o++
    const score = dv.getInt16(o, true); o += 2
    const shots = dv.getUint16(o, true); o += 2
    players[i] = { aimU, aimV, charge, holding: (flags & 1) !== 0, reloading: (flags & 2) !== 0, connected: (flags & 4) !== 0, score, shots }
  }

  const targets: Bow3dSnapshotTarget[] = new Array(tCount)
  for (let i = 0; i < tCount; i++) {
    const id = dv.getUint8(o++)
    const meta = dv.getUint8(o++)
    const x = dv.getInt16(o, true) / 100; o += 2
    const y = dv.getInt16(o, true) / 100; o += 2
    const z = dv.getInt16(o, true) / 100; o += 2
    const radius = dv.getUint16(o, true) / 100; o += 2
    const recoil = dv.getInt16(o, true) / 1000; o += 2
    targets[i] = { id, lane: meta & 0x03, hitFlash: (meta & 0x04) !== 0, x, y, z, radius, recoil }
  }

  const arrows: Bow3dSnapshotArrow[] = new Array(aCount)
  for (let i = 0; i < aCount; i++) {
    const id = dv.getUint16(o, true); o += 2
    const playerIdx = dv.getUint8(o++)
    const stateMeta = dv.getUint8(o++)
    const state = ((stateMeta >>> 6) & 0x03) as Bow3dArrowStateCode
    const rawTarget = stateMeta & 0x3f
    const targetIdx = rawTarget === 63 ? -1 : rawTarget
    const x = dv.getInt16(o, true) / 100; o += 2
    const y = dv.getInt16(o, true) / 100; o += 2
    const z = dv.getInt16(o, true) / 100; o += 2
    const vx = dv.getInt16(o, true) / 100; o += 2
    const vy = dv.getInt16(o, true) / 100; o += 2
    const vz = dv.getInt16(o, true) / 100; o += 2
    const points = dv.getUint8(o++)
    const ring = dv.getUint8(o++)
    arrows[i] = { id, playerIdx, state, targetIdx, x, y, z, vx, vy, vz, points, ring }
  }

  return { matchHash, tick, simMs, ended, players, targets, arrows }
}
