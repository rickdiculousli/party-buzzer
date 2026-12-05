import { ordinal } from './ui.ts'

export const aimDegrees = (angle: number) => angle * 65

export const MIN_DRAW = 0.15

export const looses = (tension: number) => tension >= MIN_DRAW

export function aimFromDrag(dx: number, dy: number, full = 220) {
  const down = Math.max(0, dy)
  return {
    angle: Math.max(-1, Math.min(1, -Math.atan2(dx, down) * 180 / Math.PI / 65)),
    tension: Math.max(0, Math.min(1, Math.hypot(dx, down) / full)),
  }
}

export function fullDrawPx(width: number): number {
  return Math.min(220, (width / 2 - 30) / Math.sin(65 * Math.PI / 180))
}

export const SNAP_MS = 180
export const EASE_MS = 140

export function springBack(from: number, ms: number, snap: boolean): number | null {
  if (ms >= (snap ? SNAP_MS : EASE_MS)) return null
  return snap ? from * Math.exp(-ms / 40) * Math.cos(ms / 14) : from * (1 - ms / EASE_MS) ** 2
}

export function bowSlot(participants: string[], playerId: string | null): string | null {
  const ids = [...new Set(participants)].sort()
  const i = ids.indexOf(playerId ?? '')
  if (i < 0) return null
  const left = i + 1
  const right = ids.length - i
  if (left === right) return 'in the middle'
  return left < right ? `${ordinal(left)} from the left` : `${ordinal(right)} from the right`
}

type SequenceStorage = Pick<Storage, 'getItem' | 'setItem'>

export function nextBowSequence(storage: SequenceStorage): number {
  const previous = Number(storage.getItem('bowInputSeq'))
  const next = Number.isSafeInteger(previous) && previous >= 0 ? previous + 1 : 1
  storage.setItem('bowInputSeq', String(next))
  return next
}

export function canBowShoot(
  phase: string,
  endsAt: number | undefined,
  now: number,
  participant: boolean,
  reloading: boolean,
): boolean {
  return phase === 'playing' && participant && !reloading && now < (endsAt ?? 0)
}

const DETENTS = Array.from({ length: 15 }, (_, i) => Math.sqrt((i + 1) / 16))

export const drawTicks = (from: number, to: number) => DETENTS.filter((d) => from < d && d <= to).length

export function hardStop(armed: boolean, reach: number): { armed: boolean; hit: boolean } {
  if (reach < 0.95) return { armed: true, hit: false }
  if (reach >= 1 && armed) return { armed: false, hit: true }
  return { armed, hit: false }
}
