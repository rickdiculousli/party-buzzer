export type RawBuzz = {
  playerId: string
  at: number
  arrivedAt: number
}

export type Resolved = {
  playerId: string
  at: number
  deltaMs: number
}

export const STALE_STAMP_MS = 1000

export function resolveBuzzes(
  buzzes: RawBuzz[],
  armedAt: number,
  excluded: string[],
): Resolved[] {
  const barred = new Set(excluded)
  const earliest = new Map<string, { playerId: string; at: number; arrivedAt: number; seq: number }>()

  buzzes.forEach((b, seq) => {
    if (barred.has(b.playerId)) return
    const at = b.at < armedAt - STALE_STAMP_MS ? b.arrivedAt : Math.min(Math.max(b.at, armedAt), b.arrivedAt)
    const prev = earliest.get(b.playerId)
    if (!prev || at < prev.at) {
      earliest.set(b.playerId, { playerId: b.playerId, at, arrivedAt: b.arrivedAt, seq })
    }
  })

  const sorted = [...earliest.values()].sort(
    (x, y) => x.at - y.at || x.arrivedAt - y.arrivedAt || x.seq - y.seq,
  )

  const first = sorted[0]?.at ?? 0
  return sorted.map(({ playerId, at }) => ({ playerId, at, deltaMs: Math.round(at - first) }))
}
