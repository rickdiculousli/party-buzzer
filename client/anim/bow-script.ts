import type { MinigameFrame } from '../../shared/protocol.ts'
import { mulberry32 } from '../../shared/random.ts'
import { BOW_GRAVITY, BOW_LAUNCH_Y, BOW_TURN_DEG, bowSpeed } from '../../shared/bow.ts'
import { bow } from '../../server/minigames/bow/definition.ts'
import { BOW_STEP_MS, type BowTarget, type BowWorld, type Vec2 } from '../../server/minigames/bow/types.ts'
import { createBowWorld, releaseBow, setBowAim, stepBow } from '../../server/minigames/bow/world.ts'

export type Shot = { who: number; at: number; draw: number; tension: number; to: Vec2 | number; sway?: number }
export type BowScript = { players: number; targets: BowTarget[]; shots: Shot[]; endsAt: number; loopMs: number; resultsAt?: number }

export const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal']
export const archers = (n: number) => NAMES.slice(0, n).map((name) => name.toLowerCase())

export function aimAt(origin: Vec2, point: Vec2, tension: number): number {
  const v = bowSpeed(tension)
  const dx = point.x - origin.x
  const h = origin.y - BOW_LAUNCH_Y - point.y
  const room = v ** 4 - BOW_GRAVITY * (BOW_GRAVITY * dx * dx + 2 * h * v * v)
  const rise = Math.abs(dx) < 1e-6 ? Math.PI / 2 : Math.atan((v * v - Math.sqrt(Math.max(0, room))) / (BOW_GRAVITY * Math.abs(dx)))
  return Math.sign(dx) * (90 - rise * 180 / Math.PI) / BOW_TURN_DEG
}

const target = (id: number, x: number, y: number, radius: number): BowTarget => ({ id: `target-${id}`, center: { x, y }, radius })
const off = (t: BowTarget, by: number): Vec2 => ({ x: t.center.x + by * t.radius, y: t.center.y })

const GALLERY = [target(0, 330, 300, 46), target(1, 860, 380, 50), target(2, 1250, 250, 44)]

export const BOW_HIT: BowScript = {
  players: 1, targets: GALLERY, endsAt: 60_000, loopMs: 3600,
  shots: [{ who: 0, at: 900, draw: 700, tension: 0.8, to: off(GALLERY[1], 0.45) }],
}

export const BOW_BULLSEYE: BowScript = {
  players: 1, targets: GALLERY, endsAt: 60_000, loopMs: 3600,
  shots: [{ who: 0, at: 900, draw: 700, tension: 0.85, to: off(GALLERY[1], 0) }],
}

export const BOW_LEAD: BowScript = {
  players: 2, targets: GALLERY, endsAt: 60_000, loopMs: 6500,
  shots: [
    { who: 0, at: 900, draw: 600, tension: 0.8, to: off(GALLERY[0], 0.45) },
    { who: 1, at: 3200, draw: 800, tension: 0.85, to: off(GALLERY[2], 0) },
  ],
}

export const BOW_TIE: BowScript = {
  players: 2, targets: GALLERY, endsAt: 60_000, loopMs: 5200,
  shots: [
    { who: 0, at: 800, draw: 600, tension: 0.8, to: off(GALLERY[0], 0.45) },
    { who: 1, at: 2300, draw: 600, tension: 0.8, to: off(GALLERY[2], 0.45) },
    { who: 0, at: 3800, draw: 600, tension: 0.8, to: off(GALLERY[1], 0.45) },
  ],
}

const MIRROR = [target(0, 330, 300, 46), target(1, 800, 380, 50), target(2, 1270, 300, 46)]

export const BOW_DOUBLE: BowScript = {
  players: 2, targets: MIRROR, endsAt: 60_000, loopMs: 4200,
  shots: [
    { who: 0, at: 900, draw: 600, tension: 0.8, to: off(MIRROR[0], 0.45) },
    { who: 1, at: 900, draw: 600, tension: 0.8, to: off(MIRROR[2], -0.45) },
  ],
}

const CLANK_TARGETS = [target(0, 260, 300, 46), target(1, 800, 440, 50), target(2, 1340, 300, 46)]

export const BOW_CLANK: BowScript = {
  players: 3, targets: CLANK_TARGETS, endsAt: 60_000, loopMs: 5000,
  shots: [
    { who: 0, at: 900, draw: 600, tension: 0.7, to: 0.4 },
    { who: 2, at: 900, draw: 600, tension: 0.7, to: -0.4 },
    { who: 1, at: 2200, draw: 500, tension: 0.8, to: off(CLANK_TARGETS[1], 0.2) },
    { who: 1, at: 2600, draw: 300, tension: 0.8, to: off(CLANK_TARGETS[1], 0.2) },
  ],
}

const ARC_TARGETS = [target(0, 300, 300, 46), target(1, 800, 330, 52), target(2, 1300, 260, 44)]

export const BOW_ARCS: BowScript = {
  players: 3, targets: ARC_TARGETS, endsAt: 60_000, loopMs: 5600,
  shots: [
    { who: 0, at: 3000, draw: 2200, tension: 0.8, to: off(ARC_TARGETS[1], 0), sway: 0.12 },
    { who: 1, at: 3400, draw: 2400, tension: 0.9, to: off(ARC_TARGETS[2], 0), sway: 0.1 },
    { who: 2, at: 3700, draw: 2300, tension: 0.75, to: off(ARC_TARGETS[1], 0.2), sway: 0.14 },
  ],
}

const VOLLEY_TARGETS = [target(0, 170, 280, 48), target(1, 480, 170, 42), target(2, 800, 330, 56), target(3, 1120, 200, 44), target(4, 1430, 300, 50)]

function volley(): Shot[] {
  const random = mulberry32(11)
  const shots: Shot[] = []
  for (let who = 0; who < 8; who++) {
    for (let at = 300 + random() * 900; at < 9800; at += 650 + random() * 900) {
      const t = VOLLEY_TARGETS[Math.floor(random() * VOLLEY_TARGETS.length)]
      shots.push({ who, at, draw: 300 + random() * 300, tension: 0.6 + random() * 0.4, to: off(t, (random() - 0.5) * 1.3) })
    }
  }
  return shots
}

export const BOW_VOLLEY: BowScript = { players: 8, targets: VOLLEY_TARGETS, endsAt: 10_000, loopMs: 12_500, shots: volley() }

const ENDING_TARGETS = [target(0, 260, 280, 48), target(1, 800, 330, 54), target(2, 1340, 250, 46)]

export const BOW_ENDING: BowScript = {
  players: 4, targets: ENDING_TARGETS, endsAt: 2000, resultsAt: 3000, loopMs: 7000,
  shots: [
    { who: 0, at: 200, draw: 150, tension: 0.8, to: off(ENDING_TARGETS[0], 0.3) },
    { who: 1, at: 300, draw: 200, tension: 0.8, to: off(ENDING_TARGETS[1], 0.1) },
    { who: 2, at: 500, draw: 250, tension: 0.8, to: off(ENDING_TARGETS[2], 0.6) },
    { who: 1, at: 900, draw: 300, tension: 0.8, to: off(ENDING_TARGETS[1], -0.2) },
    { who: 3, at: 1300, draw: 400, tension: 0.7, to: 0.6 },
    { who: 1, at: 1850, draw: 500, tension: 0.8, to: off(ENDING_TARGETS[2], 0.1) },
  ],
}

export function bowWorld(script: BowScript): BowWorld {
  return createBowWorld({ seed: 1, playerIds: archers(script.players), targets: script.targets })
}

export function drive(world: BowWorld, script: BowScript, done: Set<Shot>) {
  const ids = archers(script.players)
  const t = world.nowMs
  for (const shot of script.shots) {
    if (done.has(shot) || t < shot.at - shot.draw) continue
    const id = ids[shot.who]
    const player = world.players[id]
    const p = Math.min(1, (t - shot.at + shot.draw) / shot.draw)
    const base = typeof shot.to === 'number' ? shot.to : aimAt(player.origin, shot.to, shot.tension)
    const angle = base + (shot.sway ?? 0) * Math.sin(p * Math.PI * 3) * (1 - p)
    if (t < shot.at) {
      setBowAim(world, id, { angle, tension: shot.tension * Math.min(1, p / 0.8) })
      continue
    }
    done.add(shot)
    setBowAim(world, id, { angle: base, tension: shot.tension })
    releaseBow(world, id)
  }
}

export function advance(world: BowWorld, ms: number, step: () => void) {
  while (world.nowMs + BOW_STEP_MS <= ms) {
    step()
    stepBow(world)
  }
}

export function boardFrame(world: BowWorld, matchId: string, clock: (ms: number) => number): MinigameFrame {
  return { id: 'bow', role: 'board', matchId, tick: world.tick, serverTime: clock(world.nowMs), ...bow.boardFrame(world, clock) } as MinigameFrame
}

export function playerFrame(world: BowWorld, playerId: string, matchId: string, clock: (ms: number) => number): MinigameFrame {
  return { id: 'bow', role: 'player', matchId, tick: world.tick, serverTime: clock(world.nowMs), ...bow.playerFrame(world, playerId, clock) } as MinigameFrame
}

export const PHONE_HIT = [target(0, 662, 420, 50), target(1, 1250, 300, 46)]
export const PHONE_MISS = [target(0, 330, 300, 46), target(1, 1250, 300, 46)]
