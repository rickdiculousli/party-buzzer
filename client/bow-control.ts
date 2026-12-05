export const aimDegrees = (angle: number) => angle * 65

export function aimFromDrag(dx: number, dy: number) {
  const down = Math.max(0, dy)
  return {
    angle: Math.max(-1, Math.min(1, -Math.atan2(dx, down) * 180 / Math.PI / 65)),
    tension: Math.max(0, Math.min(1, Math.hypot(dx, down) / 220)),
  }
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
