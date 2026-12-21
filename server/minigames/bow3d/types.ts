import type { Bow3dArrowStateCode, Vec3 } from '../../../shared/bow3d.ts'

export type Bow3dTarget = {
  id: number
  lane: 0 | 1 | 2
  position: Vec3
  radius: number
  baseX: number
  baseY: number
  phase: number
  speed: number
  xSpan: number
  yAmp: number
  recoil: number
  hitFlashUntilMs: number
}

export type Bow3dArrow = {
  id: number
  playerId: string
  playerIdx: number
  position: Vec3
  previous: Vec3
  velocity: Vec3
  state: Bow3dArrowStateCode
  bornAtMs: number
  lodgedAtMs?: number
  targetId?: number
  localOffset?: { x: number; y: number }
  points: number
  ring: 0 | 1 | 2 | 3
}

export type Bow3dPlayer = {
  id: string
  index: number
  origin: Vec3
  aimU: number
  aimV: number
  holding: boolean
  connected: boolean
  chargeStartMs: number | null
  charge: number
  reloadUntilMs: number
  score: number
  shots: number
  hits: number
  misses: number
}

export type Bow3dConfig = {
  reloadMs: number
  chargeMs: number
  flyingLifetimeMs: number
  lodgedLifetimeMs: number
  entityCap: number
  ceaseFireMs: number
}

export type Bow3dWorld = {
  seed: number
  tick: number
  nowMs: number
  nextArrow: number
  config: Bow3dConfig
  playerOrder: string[]
  players: Record<string, Bow3dPlayer>
  targets: Bow3dTarget[]
  arrows: Bow3dArrow[]
}

export type CreateBow3dWorld = {
  seed: number
  playerIds: string[]
  config?: Partial<Bow3dConfig>
}

export type Bow3dReleaseResult =
  | { status: 'accepted'; arrowId: string; reloadUntilMs: number }
  | { status: 'refused'; reason: 'not-participant' | 'reloading' | 'capacity' | 'not-playing' }
