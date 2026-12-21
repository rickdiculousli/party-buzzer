import { BOW3D_CHARGE_MS, clamp01, clampBow3dAim } from '../../shared/bow3d.ts'
import type { TankViewRotation } from '../tank-control.ts'

export type RectBox = { left: number; top: number; width: number; height: number }

export const BOW3D_EDGE_ZONE = 0.09
export const BOW3D_SCROLL_SPEED = 0.34
const BOW3D_X_GAIN = 1.35

export type EdgeScroll = {
  vx: number
  vy: number
  active: boolean
  angleDeg: number
  edges: { left: boolean; right: boolean; top: boolean; bottom: boolean }
}

export function pointerToPadCoords(
  clientX: number,
  clientY: number,
  rect: RectBox,
  rotation: TankViewRotation,
): { u: number; v: number } {
  if (rect.width <= 0 || rect.height <= 0) return { u: 0.5, v: 0.5 }
  const nx = (clientX - rect.left) / rect.width
  const ny = (clientY - rect.top) / rect.height
  if (rotation === 90) return { u: ny, v: 1 - nx }
  if (rotation === -90) return { u: 1 - ny, v: nx }
  if (rotation === 180) return { u: 1 - nx, v: 1 - ny }
  return { u: nx, v: ny }
}

export function pointerToZoneUV(
  clientX: number,
  clientY: number,
  rect: RectBox,
  rotation: TankViewRotation,
): { u: number; v: number } {
  const { u, v } = pointerToPadCoords(clientX, clientY, rect, rotation)
  return { u: clamp01(u), v: clamp01(v) }
}

export function pointerDeltaToLogical(
  dx: number,
  dy: number,
  rect: RectBox,
  rotation: TankViewRotation,
): { du: number; dv: number } {
  if (rect.width <= 0 || rect.height <= 0) return { du: 0, dv: 0 }
  const clean = (n: number) => (n === 0 ? 0 : n)
  if (rotation === 90) return { du: clean(dy / rect.height), dv: clean(-dx / rect.width) }
  if (rotation === -90) return { du: clean(-dy / rect.height), dv: clean(dx / rect.width) }
  if (rotation === 180) return { du: clean(-dx / rect.width), dv: clean(-dy / rect.height) }
  return { du: clean(dx / rect.width), dv: clean(dy / rect.height) }
}

export function applyTrackpadDelta(
  aim: { u: number; v: number },
  du: number,
  dv: number,
  dtMs: number,
): { u: number; v: number } {
  const dist = Math.hypot(du, dv)
  if (!Number.isFinite(dist) || dist <= 0) return aim
  const dtSec = Math.max(0.004, Math.min(0.1, (Number.isFinite(dtMs) ? dtMs : 16) / 1000))
  const speed = dist / dtSec
  const t = clamp01((speed - 0.35) / 2.2)
  const gain = 0.72 + t * t * 1.33
  return clampBow3dAim(aim.u + du * gain * BOW3D_X_GAIN, aim.v + dv * gain)
}

function edgeAxis(pos: number, zone: number): number {
  if (pos < zone) return -BOW3D_SCROLL_SPEED
  if (pos > 1 - zone) return BOW3D_SCROLL_SPEED
  return 0
}

export function edgeScrollVelocity(padU: number, padV: number, zone = BOW3D_EDGE_ZONE): EdgeScroll {
  let vx = edgeAxis(padU, zone)
  let vy = edgeAxis(padV, zone)
  const mag = Math.hypot(vx, vy)
  if (mag > BOW3D_SCROLL_SPEED) {
    const s = BOW3D_SCROLL_SPEED / mag
    vx *= s
    vy *= s
  }
  const active = mag > 1e-4
  return {
    vx,
    vy,
    active,
    angleDeg: active ? (Math.atan2(vy, vx) * 180) / Math.PI : 0,
    edges: {
      left: vx < 0,
      right: vx > 0,
      top: vy < 0,
      bottom: vy > 0,
    },
  }
}

export function stepEdgeScroll(
  aim: { u: number; v: number },
  scroll: EdgeScroll,
  dtSec: number,
): { u: number; v: number } {
  if (!scroll.active || !Number.isFinite(dtSec) || dtSec <= 0) return aim
  return clampBow3dAim(aim.u + scroll.vx * dtSec, aim.v + scroll.vy * dtSec)
}

export function chargeForHoldMs(heldMs: number): number {
  if (!Number.isFinite(heldMs) || heldMs <= 0) return 0
  return clamp01(heldMs / BOW3D_CHARGE_MS)
}

export function canBow3dShoot(
  phase: string,
  endsAt: number | undefined,
  nowMs: number,
  participant: boolean,
): boolean {
  return phase === 'playing' && participant && nowMs < (endsAt ?? 0)
}

export function laneHapticCrossed(prevCharge: number, nextCharge: number): 'tick' | 'stop' | null {
  if (prevCharge < 1 && nextCharge >= 1) return 'stop'
  if ((prevCharge < 0.36 && nextCharge >= 0.36) || (prevCharge < 0.72 && nextCharge >= 0.72)) return 'tick'
  return null
}

export function bow3dLeaders(players: readonly { id: string; score: number }[]): string[] {
  const best = Math.max(0, ...players.map((p) => p.score))
  if (best <= 0) return []
  return players.filter((p) => p.score === best).map((p) => p.id)
}
