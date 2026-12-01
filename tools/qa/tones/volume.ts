export const VOLUME_MIN = -12
export const VOLUME_MAX = 6
export const VOLUME_STEP = 0.5
export const decibels = (db: number) => `${db > 0 ? '+' : ''}${db} dB`

export function volumeError(db: unknown): string | null {
  if (typeof db !== 'number' || !Number.isFinite(db)) return 'a volume is a number of dB'
  if (db < VOLUME_MIN || db > VOLUME_MAX) return `a volume is from ${VOLUME_MIN} to +${VOLUME_MAX} dB over the game's mix`
  if (Math.round(db / VOLUME_STEP) * VOLUME_STEP !== db) return `a volume moves in steps of ${VOLUME_STEP} dB`
  return null
}

export const gainOf = (db: number) => 10 ** (db / 20)
