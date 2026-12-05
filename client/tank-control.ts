import type { MinigameFrame, TankFrameWeapon } from '../shared/protocol.ts'
import type { Haptic } from './haptics.ts'

const radians = (degrees: number) => degrees * Math.PI / 180
const degrees = (value: number) => value * 180 / Math.PI

export function wheelTurns(from: number, to: number): number {
  let delta = to - from
  if (delta > Math.PI) delta -= 2 * Math.PI
  else if (delta < -Math.PI) delta += 2 * Math.PI
  return delta / (2 * Math.PI)
}

export type TankViewRotation = -90 | 0 | 90 | 180

export function tankViewRotation(screenAngleDeg: number, viewportLandscape: boolean): TankViewRotation {
  const angle = ((screenAngleDeg % 360) + 360) % 360
  if (viewportLandscape) return angle === 270 ? 180 : 0
  return angle === 180 ? -90 : 90
}

export function nearestAngleDegrees(previous: number | undefined, radiansValue: number): number {
  const next = degrees(radiansValue)
  if (previous === undefined) return next
  let delta = (next - previous) % 360
  if (delta > 180) delta -= 360
  else if (delta < -180) delta += 360
  return previous + delta
}

export function reloadProgress(weapon: TankFrameWeapon, now: number): number {
  if (now >= weapon.reloadUntil) return 1
  return Math.max(0, 1 - (weapon.reloadUntil - now) / weapon.reloadMs)
}

export type TankPlayerTank = Extract<MinigameFrame, { id: 'tank'; role: 'player' }>['tank']

export function tankFelt(prev: TankPlayerTank, next: TankPlayerTank): (Haptic | 'tick')[] {
  const felt: (Haptic | 'tick')[] = []
  if (next.cannon.clip < prev.cannon.clip) felt.push('thud')
  for (let i = 0; i < Math.min(3, prev.gun.clip - next.gun.clip); i++) felt.push('tick')
  for (const weapon of ['gun', 'cannon'] as const) if (prev[weapon].clip === 0 && next[weapon].clip > 0) felt.push('tick')
  if (!prev.dead && next.dead) felt.push('out')
  else if (next.hp < prev.hp && !next.dead) felt.push('hurt')
  return felt
}
