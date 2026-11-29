import { BEAT_MS, type ClientMsg } from '../shared/protocol.ts'

export type Link = 'connecting' | 'online' | 'reconnecting'
export type Buzz = Extract<ClientMsg, { t: 'buzz' }>
export type Sync = { offset: number; rtt: number }

export const PROBE_MS = 1500
export const EARLY_MS = 40
export const LATE_MS = 400
export const DRIFT_RESYNC_MS = 2 * BEAT_MS
export const STALL_MS = 100
export const LAG_MAX_MS = 500

const RETRY_MS = 500
const RETRY_MAX_MS = 5000

export function backoff(attempt: number, random: number = Math.random()): number {
  const ceiling = Math.min(RETRY_MS * 2 ** attempt, RETRY_MAX_MS)
  return ceiling * (0.5 + random / 2)
}

export function drifted(lagMs: number): boolean {
  return lagMs < -EARLY_MS || lagMs > LATE_MS
}

export function pressLag(at: number, stamp: number | undefined): number {
  const lag = stamp === undefined ? 0 : at - stamp
  return lag > 0 && lag < LAG_MAX_MS ? lag : 0
}

export type Mark = { at: number; wall: number }

export function stalled(since: Mark, at: number, wall: number): number {
  const gap = wall - since.wall - (at - since.at)
  return gap > STALL_MS ? gap : 0
}

export function adopt(held: Sync, fresh: Sync): Sync {
  const apart = Math.abs(fresh.offset - held.offset) > (fresh.rtt + held.rtt) / 2
  return apart || fresh.rtt <= held.rtt ? fresh : held
}

export function heldBuzz(held: Buzz | null, attemptId: string): Buzz | null {
  return held && held.attemptId === attemptId ? held : null
}

export function staleBuild(own: string | null | undefined, serving: string, reloadedFor: string | null): boolean {
  return !!own && own.startsWith('/assets/') && own !== serving && reloadedFor !== serving
}
