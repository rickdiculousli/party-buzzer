import {
  BOW3D_CHARGE_MS, BOW3D_GALLERY, BOW3D_GRAVITY, BOW3D_LANES, BOW3D_RING_BULL, BOW3D_RING_INNER,
  BOW3D_STEP_MS, bow3dSpawnPoint, clamp01, solveBow3dLaunch, stationXForIndex,
} from '../../../shared/bow3d.ts'
import type { Bow3dSnapshot } from '../../../shared/bow3d.ts'
import type { MinigameResult } from '../../../shared/protocol.ts'
import { mulberry32 } from '../../../shared/random.ts'
import type { Bow3dArrow, Bow3dConfig, Bow3dPlayer, Bow3dReleaseResult, Bow3dTarget, Bow3dWorld, CreateBow3dWorld } from './types.ts'

export const DEFAULT_BOW3D_CONFIG: Bow3dConfig = {
  reloadMs: 250,
  chargeMs: BOW3D_CHARGE_MS,
  flyingLifetimeMs: 3_500,
  lodgedLifetimeMs: 6_500,
  entityCap: 48,
  ceaseFireMs: 40_000,
}

const TARGETS_PER_LANE = 3
const HIT_FLASH_MS = 220

export function createBow3dWorld(opts: CreateBow3dWorld): Bow3dWorld {
  const rng = mulberry32(opts.seed)
  const config: Bow3dConfig = { ...DEFAULT_BOW3D_CONFIG, ...opts.config }
  const playerOrder = [...new Set(opts.playerIds)]
  const players: Record<string, Bow3dPlayer> = {}
  for (let i = 0; i < playerOrder.length; i++) {
    const id = playerOrder[i]
    players[id] = {
      id,
      index: i,
      origin: {
        x: stationXForIndex(i, playerOrder.length),
        y: BOW3D_GALLERY.stationY,
        z: BOW3D_GALLERY.stationZ,
      },
      aimU: 0.5,
      aimV: 0.45,
      holding: false,
      connected: true,
      chargeStartMs: null,
      charge: 0,
      reloadUntilMs: 0,
      score: 0,
      shots: 0,
      hits: 0,
      misses: 0,
    }
  }

  const targets: Bow3dTarget[] = []
  let id = 0
  for (const laneSpec of BOW3D_LANES) {
    const dir = laneSpec.lane % 2 === 0 ? 1 : -1
    const basePhase = rng() * Math.PI * 2
    for (let k = 0; k < TARGETS_PER_LANE; k++) {
      const slotPhase = basePhase + (k * Math.PI * 2) / TARGETS_PER_LANE
      const yOffset = (k - 1) * 0.28 + (rng() - 0.5) * 0.16
      const target: Bow3dTarget = {
        id: id++,
        lane: laneSpec.lane,
        position: { x: 0, y: laneSpec.yBase + yOffset, z: laneSpec.z },
        radius: laneSpec.radius,
        baseX: 0,
        baseY: laneSpec.yBase + yOffset,
        phase: slotPhase,
        speed: (laneSpec.speed / laneSpec.xSpan) * dir * (0.92 + rng() * 0.16),
        xSpan: laneSpec.xSpan,
        yAmp: laneSpec.yAmp,
        recoil: 0,
        hitFlashUntilMs: -1,
      }
      positionTarget(target, 0)
      targets.push(target)
    }
  }

  return {
    seed: opts.seed,
    tick: 0,
    nowMs: 0,
    nextArrow: 1,
    config,
    playerOrder,
    players,
    targets,
    arrows: [],
  }
}

function positionTarget(target: Bow3dTarget, tSec: number): void {
  const angle = target.phase + target.speed * tSec
  target.position.x = target.baseX + Math.sin(angle) * target.xSpan
  target.position.y = target.baseY + Math.sin(angle * 2) * target.yAmp
}

export function setBow3dPresence(world: Bow3dWorld, connectedIds: readonly string[]): void {
  const online = new Set(connectedIds)
  for (const player of Object.values(world.players)) {
    const isOnline = online.has(player.id)
    player.connected = isOnline
    if (!isOnline) {
      player.holding = false
      player.chargeStartMs = null
      player.charge = 0
    }
  }
}

export function setBow3dAim(world: Bow3dWorld, playerId: string, u: number, v: number, holding: boolean): void {
  const player = world.players[playerId]
  if (!player) return
  player.aimU = clamp01(u)
  player.aimV = clamp01(v)
  if (!holding) {
    player.holding = false
    player.chargeStartMs = null
    player.charge = 0
    return
  }
  if (!player.holding || player.chargeStartMs === null) {
    player.holding = true
    player.chargeStartMs = Math.max(world.nowMs, player.reloadUntilMs)
    player.charge = 0
  }
}

export function releaseBow3d(world: Bow3dWorld, playerId: string, u: number, v: number, clientCharge?: number): Bow3dReleaseResult {
  const player = world.players[playerId]
  if (!player) return { status: 'refused', reason: 'not-participant' }
  if (world.nowMs > world.config.ceaseFireMs) {
    player.holding = false
    player.chargeStartMs = null
    player.charge = 0
    return { status: 'refused', reason: 'not-playing' }
  }
  if (world.nowMs < player.reloadUntilMs) {
    player.holding = false
    player.chargeStartMs = null
    player.charge = 0
    return { status: 'refused', reason: 'reloading' }
  }

  const cu = clamp01(u)
  const cv = clamp01(v)
  let charge: number
  if (player.holding && player.chargeStartMs !== null) {
    const held = world.nowMs > player.chargeStartMs ? clamp01((world.nowMs - player.chargeStartMs) / world.config.chargeMs) : 0
    charge = Math.max(0.08, held)
  } else {
    const fallback = typeof clientCharge === 'number' && Number.isFinite(clientCharge) ? clamp01(clientCharge) : 0.14
    charge = Math.max(0.08, Math.max(player.charge, fallback))
  }

  player.aimU = cu
  player.aimV = cv
  player.holding = false
  player.chargeStartMs = null
  player.charge = 0

  if (world.arrows.length >= world.config.entityCap) {
    const lodgedIdx = world.arrows.findIndex((a) => a.state !== 0)
    if (lodgedIdx >= 0) world.arrows.splice(lodgedIdx, 1)
    else return { status: 'refused', reason: 'capacity' }
  }

  const origin = bow3dSpawnPoint(player.aimU, player.aimV)
  const velocity = solveBow3dLaunch(origin, player.aimU, player.aimV, charge)
  const arrowId = world.nextArrow++
  const arrow: Bow3dArrow = {
    id: arrowId,
    playerId,
    playerIdx: player.index,
    position: origin,
    previous: { ...origin },
    velocity,
    state: 0,
    bornAtMs: world.nowMs,
    points: 0,
    ring: 0,
  }
  world.arrows.push(arrow)
  player.shots += 1
  player.reloadUntilMs = world.nowMs + world.config.reloadMs
  return { status: 'accepted', arrowId: `a${arrowId}`, reloadUntilMs: player.reloadUntilMs }
}

function scoreRing(lane: 0 | 1 | 2, ratio: number): { points: number; ring: 1 | 2 | 3 } {
  const pay = BOW3D_LANES[lane].points
  if (ratio <= BOW3D_RING_BULL) return { points: pay.bull, ring: 3 }
  if (ratio <= BOW3D_RING_INNER) return { points: pay.inner, ring: 2 }
  return { points: pay.outer, ring: 1 }
}

export function stepBow3d(world: Bow3dWorld): void {
  const dt = BOW3D_STEP_MS / 1000
  world.tick += 1
  world.nowMs = world.tick * BOW3D_STEP_MS
  const tSec = world.nowMs / 1000

  for (const player of Object.values(world.players)) {
    if (player.holding && player.chargeStartMs !== null) {
      player.charge = world.nowMs > player.chargeStartMs
        ? clamp01((world.nowMs - player.chargeStartMs) / world.config.chargeMs)
        : 0
    }
  }

  for (const target of world.targets) {
    positionTarget(target, tSec)
    if (target.recoil > 0.001) target.recoil *= Math.exp(-dt * 11)
    else target.recoil = 0
  }

  const targetById = new Map(world.targets.map((t) => [t.id, t]))

  for (const arrow of world.arrows) {
    if (arrow.state === 1 && arrow.targetId !== undefined && arrow.localOffset) {
      const target = targetById.get(arrow.targetId)
      if (target) {
        arrow.position.x = target.position.x + arrow.localOffset.x
        arrow.position.y = target.position.y + arrow.localOffset.y
        arrow.position.z = target.position.z + 0.06
      }
      continue
    }
    if (arrow.state !== 0) continue

    arrow.previous = { ...arrow.position }
    arrow.velocity.y -= BOW3D_GRAVITY * dt
    arrow.position.x += arrow.velocity.x * dt
    arrow.position.y += arrow.velocity.y * dt
    arrow.position.z += arrow.velocity.z * dt

    const p0 = arrow.previous
    const p1 = arrow.position
    const dz = p1.z - p0.z

    let bestHit: { t: number; target: Bow3dTarget; hx: number; hy: number; dist: number } | null = null
    if (dz < -1e-6) {
      for (const target of world.targets) {
        const tz = target.position.z
        if (p0.z >= tz && p1.z <= tz) {
          const t = (tz - p0.z) / dz
          const hx = p0.x + (p1.x - p0.x) * t
          const hy = p0.y + (p1.y - p0.y) * t
          const dist = Math.hypot(hx - target.position.x, hy - target.position.y)
          if (dist <= target.radius && (!bestHit || t < bestHit.t)) {
            bestHit = { t, target, hx, hy, dist }
          }
        }
      }
    }

    if (bestHit) {
      const { target, hx, hy, dist } = bestHit
      const { points, ring } = scoreRing(target.lane, dist / target.radius)
      arrow.state = 1
      arrow.lodgedAtMs = world.nowMs
      arrow.targetId = target.id
      arrow.localOffset = { x: hx - target.position.x, y: hy - target.position.y }
      arrow.position = { x: hx, y: hy, z: target.position.z + 0.06 }
      arrow.points = points
      arrow.ring = ring
      target.recoil = 1
      target.hitFlashUntilMs = world.nowMs + HIT_FLASH_MS
      const owner = world.players[arrow.playerId]
      if (owner) {
        owner.score += points
        owner.hits += 1
      }
      continue
    }

    if (
      p1.z <= BOW3D_GALLERY.backstopZ ||
      p1.y <= BOW3D_GALLERY.floorY + 0.06 ||
      p1.y >= BOW3D_GALLERY.ceilingY ||
      Math.abs(p1.x) >= BOW3D_GALLERY.wallX
    ) {
      arrow.state = 2
      arrow.lodgedAtMs = world.nowMs
      arrow.position.z = Math.max(BOW3D_GALLERY.backstopZ + 0.05, p1.z)
      arrow.position.y = Math.max(BOW3D_GALLERY.floorY + 0.06, Math.min(BOW3D_GALLERY.ceilingY, p1.y))
      arrow.position.x = Math.max(-BOW3D_GALLERY.wallX, Math.min(BOW3D_GALLERY.wallX, p1.x))
      const owner = world.players[arrow.playerId]
      if (owner) owner.misses += 1
    }
  }

  world.arrows = world.arrows.filter((arrow) => {
    if (arrow.state === 0) return world.nowMs - arrow.bornAtMs < world.config.flyingLifetimeMs
    return world.nowMs - (arrow.lodgedAtMs ?? arrow.bornAtMs) < world.config.lodgedLifetimeMs
  })
}

export function snapshotBow3d(world: Bow3dWorld, matchHash: number): Bow3dSnapshot {
  return {
    matchHash,
    tick: world.tick,
    simMs: world.nowMs,
    ended: world.nowMs >= world.config.ceaseFireMs,
    players: world.playerOrder.map((id) => {
      const p = world.players[id]
      return {
        aimU: p.aimU,
        aimV: p.aimV,
        charge: p.charge,
        holding: p.holding,
        reloading: world.nowMs < p.reloadUntilMs,
        connected: p.connected,
        score: p.score,
        shots: p.shots,
      }
    }),
    targets: world.targets.map((t) => ({
      id: t.id,
      lane: t.lane,
      hitFlash: world.nowMs < t.hitFlashUntilMs,
      x: t.position.x,
      y: t.position.y,
      z: t.position.z,
      radius: t.radius,
      recoil: t.recoil,
    })),
    arrows: world.arrows.map((a) => ({
      id: a.id,
      playerIdx: a.playerIdx,
      state: a.state,
      targetIdx: a.targetId ?? -1,
      x: a.position.x,
      y: a.position.y,
      z: a.position.z,
      vx: a.velocity.x,
      vy: a.velocity.y,
      vz: a.velocity.z,
      points: a.points,
      ring: a.ring,
    })),
  }
}

export function bow3dResults(world: Bow3dWorld): MinigameResult[] {
  return world.playerOrder
    .map((id) => world.players[id])
    .map((p) => ({ playerId: p.id, points: p.score, shots: p.shots }))
    .sort((a, b) => b.points - a.points || a.shots - b.shots || a.playerId.localeCompare(b.playerId))
}
