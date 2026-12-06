export const CROSS_MARGIN = 0.05
export const CROSS_GAP_MS = 1500
export const ROPE_OMEGA = 9
export const ROPE_ZETA = 0.8
export const SWING_DEG = 22
export const SWING_MAX = 15

export function easeToward(current: number, target: number, dtMs: number, tauMs: number): number {
  if (dtMs <= 0) return current
  return target + (current - target) * Math.exp(-dtMs / tauMs)
}

export type Rope = { x: number; v: number }

export function follow(rope: Rope, target: number, dtMs: number): Rope {
  if (dtMs > 500) return { x: target, v: 0 }
  let { x, v } = rope
  const steps = Math.max(1, Math.ceil(dtMs / 4))
  const h = dtMs / 1000 / steps
  for (let i = 0; i < steps; i++) {
    v += (ROPE_OMEGA * ROPE_OMEGA * (target - x) - 2 * ROPE_ZETA * ROPE_OMEGA * v) * h
    x += v * h
  }
  return { x, v }
}

export const swing = (v: number) => Math.max(-SWING_MAX, Math.min(SWING_MAX, v * SWING_DEG))

export function lean(state: Rope, ropeV: number, dtMs: number): Rope {
  if (dtMs > 500) return { x: swing(ropeV), v: 0 }
  let { x, v } = state
  const target = swing(ropeV), omega = 14, zeta = 0.35
  const steps = Math.max(1, Math.ceil(dtMs / 4)), h = dtMs / 1000 / steps
  for (let i = 0; i < steps; i++) {
    v += (omega * omega * (target - x) - 2 * zeta * omega * v) * h
    x += v * h
  }
  return { x: Math.max(-2 * SWING_MAX, Math.min(2 * SWING_MAX, x)), v }
}

export const TENSE_ON = 0.6
export const TENSE_OFF = 0.5
export const STILL = 0.2
export const tense = (was: boolean, effort: [number, number], ropeV: number) =>
  Math.min(...effort) > (was ? TENSE_OFF : TENSE_ON) && Math.abs(ropeV) < (was ? STILL * 1.5 : STILL)

export type Crossing = { armed: -1 | 0 | 1; at: number }
export const NO_CROSSING: Crossing = { armed: 0, at: -Infinity }

export function watchCrossing(prev: Crossing, flag: number, nowMs: number): { next: Crossing; crossed: boolean } {
  if (prev.armed !== 0 && Math.sign(flag) === -prev.armed) {
    const crossed = nowMs - prev.at >= CROSS_GAP_MS
    return { next: { armed: 0, at: crossed ? nowMs : prev.at }, crossed }
  }
  const armed = flag > CROSS_MARGIN ? 1 : flag < -CROSS_MARGIN ? -1 : prev.armed
  return { next: { armed, at: prev.at }, crossed: false }
}

export const FIELD_W = 1600
export const FIELD_H = 760
export const CENTRE = 800
export const MARK_DISTANCE = 350
export const ROPE_Y = 380
export const POST_TOP = ROPE_Y - 64
export const POST_FOOT = ROPE_Y + 150
export const NAME_MIN = 26
export const NAME_MAX = 38
export const CORD = 44
export const KICK = 14
export const KICK_MS = 150
export const PULSE_MS = 340
export const PULSE_LEN = 140
export const RIBBON = { top: 26, foot: 18, long: 150, notch: 132 }
const INNER = CENTRE + MARK_DISTANCE + 40
const OUTER = FIELD_W - 6 - KICK
const GAP = KICK + 12
const SPAN = OUTER - INNER

export type Station = { x: number; above: boolean }

const slot = (count: number) => count <= 2
  ? (SPAN - GAP * (count - 1)) / count
  : (SPAN - GAP * (count - 1) / 2) / (1 + (count - 1) / 2)

export const nameSize = (count: number) =>
  Math.max(NAME_MIN, Math.min(NAME_MAX, NAME_MIN + (slot(count) - slot(6)) * 0.14))

export function stations(count: number, side: 0 | 1): { width: number; height: number; font: number; at: Station[] } {
  const font = nameSize(count)
  const width = Math.min(slot(count), font * 4.6 + 14)
  const pitch = count <= 1 ? 0 : (SPAN - width) / (count - 1)
  const at = Array.from({ length: count }, (_, k) => {
    const x = count <= 1 ? INNER + SPAN / 2 : INNER + width / 2 + k * pitch
    return { x: side ? x : FIELD_W - x, above: count > 2 && k % 2 === 1 }
  })
  return { width, height: Math.round(font * 1.92), font, at }
}

export function kick(sinceMs: number): number {
  if (!(sinceMs >= 0) || sinceMs >= KICK_MS) return 0
  const u = sinceMs / KICK_MS
  return KICK * (u < 0.25 ? u / 0.25 : ((1 - u) / 0.75) ** 2)
}

export function pulse(sinceMs: number, from: number, to: number): { head: number; tail: number; alpha: number } | null {
  if (!(sinceMs >= 0) || sinceMs >= PULSE_MS) return null
  const q = sinceMs / PULSE_MS
  const head = from + (to - from) * q
  const back = Math.min(PULSE_LEN, Math.abs(head - from))
  return { head, tail: head - Math.sign(to - from) * back, alpha: Math.min(1, (1 - q) / 0.2) }
}

export const glowNear = (x: number) => Math.min(1, Math.max(0, (Math.abs(x) - 0.8) / 0.2))
