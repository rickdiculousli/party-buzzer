export type Box = { x: number; y: number; w: number; h: number }
export type Spot = { x: number; y: number; bottom: number; reach: number; enter: number; narrow: number; out: boolean }
export type Aim = { l?: Spot; r?: Spot; pool: { x: number; y: number; bottom: number; sx: number; sy: number } }
export type Fixture = { l: number; r: number; y: number }

export const FIXTURE: Fixture = { l: 0.28, r: 0.72, y: -0.08 }
export const SHAFT = 0.74 * 1.18
export const POOL = { min: 0.24, max: 0.69, edge: 0.8 }
export const ACROSS = 0.5
export const CONE = 2 * Math.tan((12 * Math.PI) / 180)
export const BRIGHT = 60 / 74
export const HEADLINE = 0.04
export const HEADER = 0.2
export const LAMP = 0.09

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function behind(x0: number, y0: number, x1: number, y1: number, blocks: Box[], m: number) {
  for (let k = 0; k <= 32; k++) {
    const x = x0 + ((x1 - x0) * k) / 32
    const y = y0 + ((y1 - y0) * k) / 32
    if (blocks.some((b) => x > b.x - m && x < b.x + b.w + m && y > b.y - m && y < b.y + b.h + m)) return true
  }
  return false
}

function spot(b: Box, w: number, h: number, side: 'l' | 'r', blocks: Box[], fixture: Fixture): Spot {
  const x = clamp(b.x + b.w / 2, 0, w)
  const y = clamp(b.y + b.h / 2, 0, h)
  const dx = x - fixture[side] * w
  const dy = y - fixture.y * h
  const d = Math.hypot(dx, dy)
  const exit = Math.min(dx ? b.w / 2 / Math.abs(dx / d) : Infinity, b.h / 2 / (dy / d))
  const len = d + exit
  const lit = (BRIGHT * clamp((d - exit) / len, 0, 1) * len) / d
  const fx = fixture[side] * w
  const fy = fixture.y * h
  return {
    x,
    y,
    bottom: clamp(b.y + b.h, 0, h),
    reach: clamp(len / (SHAFT * Math.max(w, h)), 0.1, 2),
    enter: clamp((d - exit) / len, 0, 1),
    narrow: (2 * Math.min(b.w, b.h)) / (CONE * len),
    out: Math.abs(dx) > ACROSS * w && behind(fx + dx * lit, fy + dy * lit, x, y, blocks, 0.02 * w),
  }
}

export function needsHeadlines(w: number, left: Box | null, right: Box | null, fixture = FIXTURE): boolean {
  if (!w) return false
  const far = (b: Box | null, side: 'l' | 'r') =>
    !!b && Math.abs(clamp(b.x + b.w / 2, 0, w) - fixture[side] * w) > ACROSS * w
  return far(left, 'l') || far(right, 'r')
}

export function aimOf(w: number, h: number, left: Box | null, right: Box | null, blocks: Box[] = [], fixture = FIXTURE): Aim | null {
  const boxes = [left, right].filter((b): b is Box => !!b)
  if (!boxes.length || !w || !h) return null
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.w))
  const y1 = Math.max(...boxes.map((b) => b.y + b.h))
  const pw = clamp(x1 - x0, POOL.min * w, POOL.max * w)
  const ph = clamp(y1 - y0, POOL.min * h, POOL.max * h)
  return {
    l: left ? spot(left, w, h, 'l', blocks, fixture) : undefined,
    r: right ? spot(right, w, h, 'r', blocks, fixture) : undefined,
    pool: {
      x: clamp((x0 + x1) / 2, 0, w),
      y: clamp((y0 + y1) / 2, 0, h),
      bottom: clamp(y1, 0, h),
      sx: pw / (POOL.edge * w),
      sy: ph / (POOL.edge * h),
    },
  }
}

export function inLight(w: number, h: number, side: 'l' | 'r', s: Spot, boxes: Box[], spread = 1, fixture = FIXTURE): Box[] {
  const fx = fixture[side] * w
  const fy = fixture.y * h
  const r = LAMP * Math.max(w, h)
  const d = Math.hypot(s.x - fx, s.y - fy)
  const half = (d * CONE * Math.min(spread, s.narrow)) / 2
  return boxes.filter((b) => {
    if (Math.hypot(clamp(fx, b.x, b.x + b.w) - fx, clamp(0, b.y, b.y + b.h)) < r) return true
    for (let k = 0; k <= 32; k++) {
      const x = fx + ((s.x - fx) * k) / 32
      const y = fy + ((s.y - fy) * k) / 32
      const m = (half * k) / 32
      if (x > b.x - m && x < b.x + b.w + m && y > b.y - m && y < b.y + b.h + m) return true
    }
    return false
  })
}

export const QUIET_TREE = '.timeline, .fx-burst, .fx-count, .rig-wash, .board__pills, .board__cannons, .board__finale-bursts, .board__recap, .board__side, .board__warm, .board__countdown, .board__rail, .board__spoken, .board__reveal, .board__next-dial'

export type RigNode = {
  closest?: (selector: string) => unknown
  matches?: (selector: string) => boolean
  parentElement?: RigNode | null
}

export type RigMutation = {
  type: string
  target: RigNode | null
  addedNodes: Iterable<RigNode>
  removedNodes: Iterable<RigNode>
}

export function isRelevantMutation(records: readonly RigMutation[]): boolean {
  return records.some((r) => {
    const t = r.target?.closest ? r.target : r.target?.parentElement
    if (t?.closest?.(QUIET_TREE)) return false
    if (r.type === 'childList') {
      const nodes = [...r.addedNodes, ...r.removedNodes]
      if (nodes.length > 0 && nodes.every((n) => !!n.matches?.(QUIET_TREE))) return false
    }
    return true
  })
}

export function restOf(w: number, h: number, side: 'l' | 'r', tilt: number, b: Box, fixture = FIXTURE): Spot {
  const fx = fixture[side] * w
  const fy = fixture.y * h
  const ax = -Math.sin(tilt)
  const ay = Math.cos(tilt)
  const len = SHAFT * Math.max(w, h)
  const along = (clamp(b.x + b.w / 2, 0, w) - fx) * ax + (clamp(b.y + b.h / 2, 0, h) - fy) * ay
  const exit = Math.min(ax ? b.w / 2 / Math.abs(ax) : Infinity, b.h / 2 / ay)
  return { x: fx + ax * len, y: fy + ay * len, bottom: clamp(b.y + b.h, 0, h), reach: 1, enter: clamp((along - exit) / len, 0, 1), narrow: Infinity, out: false }
}
