import { mulberry32 } from '../../../shared/random.ts'
import { add, sub, scale, dot, length, normalize, segmentCircleHit, sweptSegmentHit, tipCapsuleHit } from './geometry.ts'
import { BOW_FIELD, BOW_STEP_MS } from './types.ts'
import { BOW_GRAVITY, BOW_LAUNCH_Y, BOW_MAX_SPEED, BOW_MIN_SPEED, BOW_TURN_DEG, bowSpeed } from '../../../shared/bow.ts'
import type {
  BowResult, BowArrow, Vec2, BowAim, BowCommandResult, BowConfig, BowPlayer, BowReleaseResult,
  BowTarget, BowWorld, CreateBowWorld,
} from './types.ts'

const DEFAULT_CONFIG: Readonly<BowConfig> = {
  reloadMs: 450,
  gravity: BOW_GRAVITY,
  minSpeed: BOW_MIN_SPEED,
  maxSpeed: BOW_MAX_SPEED,
  flyingLifetimeMs: 6000,
  lodgedLifetimeMs: 8000,
  entityCap: 128,
}

export { mulberry32 }

function createTargets(seed: number, players: BowPlayer[]): BowTarget[] {
  const random = mulberry32(seed)
  const targets: BowTarget[] = []
  const laneWidth = BOW_FIELD.width / 5
  for (let lane = 0; lane < 5; lane++) {
    let target: BowTarget = {
      id: `target-${lane}`, center: { x: (lane + 0.5) * laneWidth, y: 280 }, radius: 50,
    }
    for (let attempt = 0; attempt < 32; attempt++) {
      const candidate: BowTarget = {
        id: target.id,
        center: { x: lane * laneWidth + 80 + random() * (laneWidth - 160), y: 120 + random() * 320 },
        radius: 40 + random() * 20,
      }
      if (targets.some(other => Math.hypot(
        candidate.center.x - other.center.x, candidate.center.y - other.center.y,
      ) <= candidate.radius + other.radius)) continue
      if (players.some(player => Math.hypot(
        candidate.center.x - player.origin.x, candidate.center.y - player.origin.y,
      ) <= candidate.radius)) continue
      target = candidate
      break
    }
    targets.push(target)
  }
  return targets
}

export function createBowWorld(input: CreateBowWorld): BowWorld {
  const ids = [...new Set(input.playerIds)].sort()
  const players: Record<string, BowPlayer> = Object.fromEntries(ids.map((id, index) => [id, {
    id,
    origin: { x: BOW_FIELD.width * (index + 1) / (ids.length + 1), y: 850 },
    aim: { angle: 0, tension: 0 },
    reloadUntilMs: 0,
    score: 0,
    shots: 0,
    hits: 0,
    misses: 0,
  }]))
  return {
    seed: input.seed,
    tick: 0,
    nowMs: 0,
    nextArrow: 0,
    config: { ...DEFAULT_CONFIG, ...input.config },
    players,
    targets: input.targets?.map(target => ({ ...target, center: { ...target.center } }))
      ?? createTargets(input.seed, Object.values(players)),
    arrows: [],
  }
}

export function setBowAim(world: BowWorld, playerId: string, aim: BowAim): BowCommandResult {
  if (!Object.hasOwn(world.players, playerId)) return { status: 'refused', reason: 'unknown-player' }
  if (!Number.isFinite(aim.angle) || !Number.isFinite(aim.tension)) {
    return { status: 'refused', reason: 'invalid-aim' }
  }
  const angle = Math.max(-1, Math.min(1, aim.angle))
  const tension = Math.max(0, Math.min(1, aim.tension))
  const player = world.players[playerId]
  if (player.aim.angle === angle && player.aim.tension === tension) return { status: 'unchanged' }
  player.aim = { angle, tension }
  return { status: 'applied' }
}

export function releaseBow(world: BowWorld, playerId: string): BowReleaseResult {
  if (!Object.hasOwn(world.players, playerId)) return { status: 'refused', reason: 'unknown-player' }
  const player = world.players[playerId]
  const { velocity, position } = launchBow(player, world.config)
  player.aim = { angle: player.aim.angle, tension: 0 }
  if (world.nowMs < player.reloadUntilMs) return { status: 'refused', reason: 'reloading' }
  if (world.arrows.length >= world.config.entityCap) return { status: 'refused', reason: 'capacity' }

  const arrowId = `arrow-${world.nextArrow++}`
  world.arrows.push({
    id: arrowId,
    playerId,
    position,
    previous: { ...position },
    velocity,
    angle: Math.atan2(velocity.y, velocity.x),
    bornAtMs: world.nowMs,
    state: 'flying',
    tailKick: 0,
    knocks: 0,
  })
  player.shots++
  player.reloadUntilMs = world.nowMs + world.config.reloadMs
  return { status: 'accepted', arrowId, reloadUntilMs: player.reloadUntilMs }
}

function launchBow(player: BowPlayer, config: BowConfig): { position: Vec2; velocity: Vec2 } {
  const fromUp = player.aim.angle * BOW_TURN_DEG * Math.PI / 180
  const speed = bowSpeed(player.aim.tension, config.minSpeed, config.maxSpeed)
  const velocity = { x: Math.sin(fromUp) * speed, y: -Math.cos(fromUp) * speed }
  const position = { x: player.origin.x, y: player.origin.y - BOW_LAUNCH_Y }
  return { position, velocity }
}

type SurfaceHit = { t: number; point: Vec2; target?: BowTarget; bottom?: boolean }

function outsideField(point: Vec2): SurfaceHit | null {
  if (point.y > BOW_FIELD.height) return { t: 0, point: { ...point }, bottom: true }
  if (point.x < 0 || point.x > BOW_FIELD.width || point.y < 0) return {
    t: 0, point: { x: Math.max(0, Math.min(BOW_FIELD.width, point.x)), y: Math.max(0, point.y) },
  }
  return null
}

function surfaceHit(targets: BowTarget[], start: Vec2, velocity: Vec2, seconds: number): SurfaceHit | null {
  const outside = outsideField(start)
  if (outside) return outside
  const end = { x: start.x + velocity.x * seconds, y: start.y + velocity.y * seconds }
  let first: SurfaceHit | null = null
  const take = (hit: SurfaceHit) => {
    if (hit.t >= 0 && hit.t <= 1 && (!first || hit.t < first.t)) first = hit
  }
  for (const [axis, edge, bottom] of [
    ['x', 0, false], ['x', BOW_FIELD.width, false],
    ['y', 0, false], ['y', BOW_FIELD.height, true],
  ] as const) {
    const speed = velocity[axis]
    if (speed === 0 || (edge === 0 ? speed > 0 : speed < 0)) continue
    if (start[axis] === edge) {
      take({ t: 0, point: { ...start }, bottom })
      continue
    }
    const delta = end[axis] - start[axis]
    if (delta === 0) continue
    const t = (edge - start[axis]) / delta
    const point = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t }
    point[axis] = edge
    take({ t, point, bottom })
  }
  for (const target of targets) {
    const hit = segmentCircleHit(start, end, target.center, target.radius)
    if (hit) take({ t: hit.t, point: hit.point, target })
  }
  return first
}

export const BOW_HIT = { bull: 30, inner: 20, outer: 10 }
const lexical = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

function lodge(world: BowWorld, arrow: BowArrow, hit: SurfaceHit): void {
  arrow.position = hit.point
  if (hit.target) {
    const { center, radius, id } = hit.target
    const speed = length(arrow.velocity)
    if (speed > 0) {
      const dir = scale(arrow.velocity, 1 / speed)
      arrow.position = add(hit.point, scale(dir, Math.max(0, dot(sub(center, hit.point), dir))))
    }
    const miss = length(sub(center, arrow.position))
    arrow.points = miss <= 0.28 * radius ? BOW_HIT.bull : miss <= 0.62 * radius ? BOW_HIT.inner : BOW_HIT.outer
    world.players[arrow.playerId].score += arrow.points
    world.players[arrow.playerId].hits++
    arrow.targetId = id
    arrow.state = 'lodged-target'
  } else {
    world.players[arrow.playerId].misses++
    arrow.state = 'lodged-boundary'
  }
  arrow.velocity = { x: 0, y: 0 }
  arrow.lodgedAtMs = world.nowMs
}

function fall(world: BowWorld, removed: Set<BowArrow>, arrow: BowArrow): void {
  removed.add(arrow)
  world.players[arrow.playerId].misses++
}

const SHAFT_LENGTH = 48
const PAIR_RADIUS = 8
const TIP_RADIUS = 4
const RESTITUTION = 0.35
const tail = (arrow: BowArrow): Vec2 => ({
  x: arrow.position.x - SHAFT_LENGTH * Math.cos(arrow.angle),
  y: arrow.position.y - SHAFT_LENGTH * Math.sin(arrow.angle),
})
const motion = (arrow: BowArrow): Vec2 => arrow.state === 'flying' ? arrow.velocity : { x: 0, y: 0 }

function collide(a: BowArrow, b: BowArrow, normal: Vec2): number {
  const aFree = a.state === 'flying', bFree = b.state === 'flying'
  const relativeNormal = dot(sub(motion(a), motion(b)), normal)
  if (relativeNormal < 0) {
    a.knocks++
    b.knocks++
    const impulse = -(1 + RESTITUTION) * relativeNormal / (Number(aFree) + Number(bFree))
    const speedA = length(a.velocity), speedB = length(b.velocity)
    if (aFree) a.velocity = add(a.velocity, scale(normal, impulse))
    if (bFree) b.velocity = sub(b.velocity, scale(normal, impulse))
    if (!aFree || !bFree) {
      const flying = aFree ? a : b, fixed = aFree ? b : a
      flying.velocity = scale(normalize(flying.velocity), 0.8 * (aFree ? speedA : speedB))
      fixed.tailKick = Math.max(-1, Math.min(1, fixed.tailKick + (aFree ? 1 : -1) * impulse / 1500))
    }
  }
  if (aFree) a.angle = Math.atan2(a.velocity.y, a.velocity.x)
  if (bFree) b.angle = Math.atan2(b.velocity.y, b.velocity.x)
  const bMax = Math.max(dot(b.position, normal), dot(tail(b), normal))
  const separation = aFree && bFree
    ? Math.max(0, PAIR_RADIUS + 1e-7 - (Math.min(dot(a.position, normal), dot(tail(a), normal)) - bMax))
    : Math.max(0, TIP_RADIUS + 1e-7 - (dot(a.position, normal) - bMax))
  return separation / (Number(aFree) + Number(bFree))
}

type Contact =
  | { t: number; arrow: BowArrow; surface: SurfaceHit }
  | { t: number; a: BowArrow; b: BowArrow; normal: Vec2; key: string }

export function stepBow(world: BowWorld): void {
  const dt = BOW_STEP_MS / 1000
  world.tick++
  world.nowMs = world.tick * BOW_STEP_MS
  world.arrows = world.arrows.filter(arrow => {
    const flying = arrow.state === 'flying'
    const start = flying ? arrow.bornAtMs : arrow.lodgedAtMs ?? arrow.bornAtMs
    const lifetime = flying ? world.config.flyingLifetimeMs : world.config.lodgedLifetimeMs
    const kept = world.nowMs + 1e-9 < start + lifetime
    if (!kept && flying) world.players[arrow.playerId].misses++
    return kept
  })
  const arrows = [...world.arrows].sort((a, b) => lexical(a.id, b.id))
  const targets = [...world.targets].sort((a, b) => lexical(a.id, b.id))
  for (const arrow of arrows) {
    if (arrow.state !== 'flying') {
      arrow.tailKick *= 0.85
      continue
    }
    arrow.previous = { ...arrow.position }
    arrow.velocity.y += world.config.gravity * dt
    arrow.angle = Math.atan2(arrow.velocity.y, arrow.velocity.x)
  }
  const removed = new Set<BowArrow>()
  const paired = new Set<string>()
  const tails: Vec2[] = new Array(arrows.length)
  const deltas: Vec2[] = new Array(arrows.length)
  const bounds = new Float64Array(arrows.length * 4)
  let remaining = dt
  while (true) {
    let first: Contact | null = null
    for (let i = 0; i < arrows.length; i++) {
      const arrow = arrows[i]
      if (removed.has(arrow)) continue
      const t = tail(arrow)
      tails[i] = t
      const flying = arrow.state === 'flying'
      const dx = flying ? arrow.velocity.x * remaining : 0
      const dy = flying ? arrow.velocity.y * remaining : 0
      deltas[i] = { x: dx, y: dy }
      const px = arrow.position.x
      const py = arrow.position.y
      const o = i * 4
      bounds[o] = Math.min(px, px + dx, t.x, t.x + dx)
      bounds[o + 1] = Math.max(px, px + dx, t.x, t.x + dx)
      bounds[o + 2] = Math.min(py, py + dy, t.y, t.y + dy)
      bounds[o + 3] = Math.max(py, py + dy, t.y, t.y + dy)
      if (!flying) continue
      const hit = surfaceHit(targets, arrow.position, arrow.velocity, remaining)
      if (hit && (!first || hit.t < first.t)) first = { t: hit.t, arrow, surface: hit }
    }
    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i]
      if (removed.has(a)) continue
      const aFly = a.state === 'flying'
      const ao = i * 4
      const aMinX = bounds[ao]
      const aMaxX = bounds[ao + 1]
      const aMinY = bounds[ao + 2]
      const aMaxY = bounds[ao + 3]
      for (let j = i + 1; j < arrows.length; j++) {
        const b = arrows[j]
        const bFly = b.state === 'flying'
        if (removed.has(b) || (!aFly && !bFly)) continue
        const pad = aFly && bFly ? PAIR_RADIUS : TIP_RADIUS
        const bo = j * 4
        if (aMaxX + pad < bounds[bo] || bounds[bo + 1] + pad < aMinX || aMaxY + pad < bounds[bo + 2] || bounds[bo + 3] + pad < aMinY) continue
        const key = `${i}:${j}`
        if (paired.has(key)) continue
        if (aFly && bFly) {
          const hit = sweptSegmentHit(a.position, tails[i], deltas[i], b.position, tails[j], deltas[j], PAIR_RADIUS)
          if (hit && (!first || hit.t < first.t)) first = { ...hit, a, b, key }
          continue
        }
        const [flyer, fixed, fi, xi] = aFly ? [a, b, i, j] : [b, a, j, i]
        const hit = tipCapsuleHit(flyer.position, deltas[fi], fixed.position, tails[xi], TIP_RADIUS)
        if (hit && (!first || hit.t < first.t)) first = { ...hit, a: flyer, b: fixed, key }
      }
    }
    const elapsed = remaining * (first?.t ?? 1)
    for (const arrow of arrows) {
      if (removed.has(arrow) || arrow.state !== 'flying') continue
      arrow.position.x += arrow.velocity.x * elapsed
      arrow.position.y += arrow.velocity.y * elapsed
    }
    if (!first) break
    remaining -= elapsed
    if ('surface' in first) {
      if (first.surface.bottom) fall(world, removed, first.arrow)
      else lodge(world, first.arrow, first.surface)
    } else {
      paired.add(first.key)
      const share = collide(first.a, first.b, first.normal)
      for (const [arrow, sign] of [[first.a, 1], [first.b, -1]] as const) {
        if (arrow.state !== 'flying') continue
        const delta = scale(first.normal, sign * share)
        const hit = surfaceHit(targets, arrow.position, delta, 1)
        if (hit?.bottom) fall(world, removed, arrow)
        else if (hit) lodge(world, arrow, hit)
        else arrow.position = add(arrow.position, delta)
      }
    }
  }
  world.arrows = world.arrows.filter(arrow => !removed.has(arrow))
}

export function sampleBowTrajectory(world: BowWorld, playerId: string, count: number, stride = 1): Vec2[] {
  if (!Object.hasOwn(world.players, playerId) || !Number.isFinite(count)) return []
  const { position, velocity } = launchBow(world.players[playerId], world.config)
  const samples: Vec2[] = []
  const dt = BOW_STEP_MS / 1000
  for (let step = 1; samples.length < Math.min(24, Math.floor(count)); step++) {
    velocity.y += world.config.gravity * dt
    position.x += velocity.x * dt
    position.y += velocity.y * dt
    if (step % stride === 0) samples.push({ ...position })
  }
  return samples
}

export function bowResults(world: BowWorld): BowResult[] {
  return Object.values(world.players).map(player => ({
    playerId: player.id, points: player.score, shots: player.shots,
  })).sort((a, b) => b.points - a.points || a.shots - b.shots || lexical(a.playerId, b.playerId))
}
