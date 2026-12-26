import { LANDSLIDE, LANDSLIDE_MS } from '../shared/landslide.ts'
import type { Climber, LandslideWall } from '../shared/wall.ts'

type Point = [number, number]
export type View = { unit: number; w: number; h: number; pitch: number }
export type Pose = { x: number; y: number; turn: number; reach: number; stride: number; squash: number; fear: number; won: boolean; named: boolean }

const TOP = LANDSLIDE.summit
const MID = 80
const HOP_MS = 330
const CLIMB_MS = 720
const FALL_MS = 480
const BOUNCE_MS = 1100
const CRACK_MS = 420
const INK = '#1c1520'
const SKIN = '#f0d3b0'
const SNOW = '#fff6e8'

const noise = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return v - Math.floor(v)
}
const grain = (at: number, seed: number) => {
  const i = Math.floor(at)
  return (noise(i + seed) * (1 - at + i) + noise(i + 1 + seed) * (at - i)) * 2 - 1
}
const between = (a: number, b: number) => a + Math.random() * (b - a)
const clamp = (v: number) => Math.min(1, Math.max(0, v))

export function viewOf(width: number, height: number): View {
  const unit = Math.min(width / 160, height / 90)
  const h = height / unit
  return { unit, w: width / unit, h, pitch: 8.7 + Math.min(30, h - 90) * 0.11 }
}

const ledgeY = (v: View, k: number) => 85 - k * v.pitch
const halfWidth = (k: number) => (k >= TOP ? 25 : 73 - k * 6.2)

function place(v: View, c: Climber, ledge: number, slot: number, count: number, top: number, tops: number): Point {
  if (ledge >= TOP) return [MID + (top - (tops - 1) / 2) * Math.min(9, 44 / Math.max(1, tops)), ledgeY(v, TOP)]
  return [MID + (c.side ? 1 : -1) * (15 + ((halfWidth(ledge) - 17) * (slot + 0.5)) / count), ledgeY(v, ledge)]
}

const RUSH = 230
const CRAWL = 0.14
const BRAKE = 2.6
const SWEEP_AT = 500
const TUMBLE_MS = 230
const BOUNCES = [[0, 0.3, 6], [0.3, 0.22, 3.2], [0.52, 0.15, 1.4]] as const
const slowed = (v: View, y: number) => 1 - (1 - CRAWL) * clamp((y - ledgeY(v, BRAKE)) / (BRAKE * v.pitch))
const hitAt = (v: View, ledge: number) => {
  const rush = ledgeY(v, Math.max(ledge, BRAKE)) + v.h - 86
  const braked = -Math.log(slowed(v, ledgeY(v, ledge))) * ((BRAKE * v.pitch) / (1 - CRAWL))
  return ((rush + braked) / RUSH) * 1000
}
const JUMP_MS = 380
const PAY_MS = 350
const paidAt = (wall: LandslideWall) => (wall.swept ? LANDSLIDE_MS.sweep : 0)
const sweptAt = (v: View, ledge: number) => SWEEP_AT + hitAt(v, ledge)

export type Hops = Map<string, { side: number; at: number }>

export function poseOf(v: View, wall: LandslideWall, slot: number, hops: Hops, t: number, still: boolean): Pose {
  const c = wall.climbers[slot]
  const count = wall.climbers.length
  const since = t - wall.at
  const risen = wall.rocks === undefined || since >= LANDSLIDE_MS.rocks
  const summiteers = wall.climbers.filter((o) => (risen ? o.ledge : o.from) >= TOP)
  const spot = (ledge: number, side = c.side) => place(v, { ...c, side }, ledge, slot, count, Math.max(0, summiteers.indexOf(c)), summiteers.length)
  const sway = still ? 0 : Math.sin(t / 420 + slot * 1.7) * 0.12
  const rest: Pose = { x: 0, y: 0, turn: 0, reach: 0.9 + sway, stride: 0, squash: 0, fear: 0, won: false, named: true }
  const at = ([x, y]: Point, more: Partial<Pose> = {}): Pose => ({ ...rest, x, y, ...more })
  const cheer = { reach: -3.4 + sway * 3, won: true }

  if (wall.result !== undefined) {
    if (c.ledge >= TOP) {
      const [x, y] = spot(c.ledge)
      const ms = since - paidAt(wall)
      const jump = still || ms < 0 || ms > JUMP_MS * 4 ? 0 : Math.abs(Math.sin((ms / JUMP_MS + slot * 0.3) * Math.PI)) * 3.2 * (1 - ms / (JUMP_MS * 4))
      return at([x, y - jump], cheer)
    }
    const [x, y] = spot(c.ledge)
    const gone = (since - sweptAt(v, c.ledge)) / TUMBLE_MS
    if (gone < 0 || still) return at([x, y], { fear: 1, ...(still && since >= LANDSLIDE_MS.sweep && { y: 200 }) })
    const way = c.side ? 1 : -1
    const f = gone % 1
    return at([x + way * gone * 6.2, y + gone * v.pitch - Math.sin(f * Math.PI) * 7], {
      turn: way * gone * 3.4, reach: -2.6, stride: Math.sin(gone * 9), fear: 1, named: false, squash: f < 0.16 ? 1 - f / 0.16 : 0,
    })
  }

  if (wall.rocks !== undefined && c.from < TOP) {
    if (c.ledge > c.from) {
      if (since < LANDSLIDE_MS.rocks) return at(spot(c.from))
      const p = still ? 1 : clamp((since - LANDSLIDE_MS.rocks) / CLIMB_MS)
      const eased = 1 - (1 - clamp((p - 0.45) / 0.55)) ** 3
      const [fx, fy] = spot(c.from)
      const [x, y] = spot(c.ledge)
      if (p >= 1) return at([x, y], c.ledge >= TOP ? cheer : {})
      return at([fx + (x - fx) * eased, fy + (y - fy) * eased], { reach: -3.6 * Math.sin(Math.min(1, p * 1.4) * Math.PI), stride: Math.sin(p * 18) })
    }
    if (c.side !== wall.rocks) {
      const ms = since - hitAt(v, c.from)
      const [fx, fy] = spot(c.from)
      const [x, y] = spot(c.ledge)
      if (ms <= 0) return at([fx, fy], { fear: 1 })
      if (still || ms >= FALL_MS + BOUNCE_MS) return at([x, y])
      const way = c.side ? 1 : -1
      const p = clamp(ms / FALL_MS)
      if (p < 1) return at([fx + (x + way * 3 - fx) * p, fy + (y - fy) * p * p - Math.sin(p * Math.PI) * 3], { turn: way * p * 6.28, stride: 1, fear: 1, named: false })
      const b = (ms - FALL_MS) / BOUNCE_MS
      const hop = BOUNCES.find(([from, long]) => b < from + long)
      if (!hop) return at([x, y])
      const q = (b - hop[0]) / hop[1]
      return at([x + way * 3 * Math.max(0, 1 - b / 0.67), y - Math.sin(q * Math.PI) * hop[2]], {
        turn: hop[0] === 0 ? -way * q * 6.28 : 0, reach: -2.4, stride: Math.sin(q * 12), fear: 1, named: false, squash: q < 0.2 ? 1 - q / 0.2 : 0,
      })
    }
  }

  if (c.ledge >= TOP) return at(spot(c.ledge), cheer)
  const [x, y] = spot(c.ledge)
  const fear = wall.closesAt === undefined ? 0 : clamp(1 - (wall.closesAt - t) / LANDSLIDE_MS.warn)
  const shiver = still ? 0 : fear * Math.sin(t / 22 + slot) * 0.28
  const hop = hops.get(c.id)
  const p = hop && !still ? clamp((t - hop.at) / HOP_MS) : 1
  if (p >= 1) return at([x + shiver, y], { fear })
  const [fx] = spot(c.ledge, c.side ? 0 : 1)
  const way = c.side ? 1 : -1
  return at([fx + (x - fx) * p * p * (3 - 2 * p), y - Math.sin(p * Math.PI) * 7], { turn: way * Math.sin(p * Math.PI) * 0.35, stride: 1, fear })
}

const DEPTH = [0, 0.78, 0.52]
const WALLS = [['#4a2c33', '#8a5646'], ['#37202a', '#643c3b'], ['#261520', '#452833'], ['#180d15', '#2b1822'], ['#0e070c', '#170c13'], ['#060306', '#080407']] as const
const FORKS = [[0, 6, 13, -3], [0, 23, 17, 6], [0, 36, 12, 9], [1, 10, 15, 5], [1, 26, 13, -4], [1, 40, 14, 8]] as const
const CRACK_TEXT = [[], ['LAST', 'QUESTION'], ['TWO MORE', 'QUESTIONS']]

export function crackOf(wall: LandslideWall, t: number, still: boolean): { depth: number; left: number } {
  const since = t - wall.at
  const grown = (from: number) => {
    const p = still ? Number(since >= from) : clamp((since - from) / CRACK_MS)
    return 1 - (1 - p) ** 3
  }
  const { left = 0, leftBefore = 0 } = wall
  if (wall.result !== undefined) return { depth: DEPTH[leftBefore] + (wall.swept ? 1 - DEPTH[leftBefore] : 0) * grown(0), left: 0 }
  if (wall.rocks === undefined) return { depth: DEPTH[left], left }
  if (!left) return { depth: DEPTH[leftBefore], left: leftBefore }
  const p = grown(LANDSLIDE_MS.rocks + (leftBefore ? 0 : CLIMB_MS))
  return { depth: DEPTH[leftBefore] + (DEPTH[left] - DEPTH[leftBefore]) * p, left: p > 0.3 ? left : leftBefore }
}

function crack(g: CanvasRenderingContext2D, v: View, { depth, left }: { depth: number; left: number }): void {
  if (!depth) return
  const top = ledgeY(v, TOP) + 2.4
  const long = depth * (92 - top)
  const steps = 60
  const open = Math.min(1, depth / DEPTH[2])
  const edge = (s: number, layer: number) => Array.from({ length: steps + 1 }, (_, i): Point => {
    const y = top + (long * i) / steps
    const deep = (y - top) / v.pitch
    const wide = deep < 0.4 ? 10.5 + deep * 11 : deep < 1.35 ? 15 : Math.max(2.6, 15 - (deep - 1.35) * 9)
    const seed = layer * 37 + (s + 1) * 211
    const rough = grain(y * 0.42, seed) * 1.7 + grain(y * 1.3, seed + 70) * 0.9 + grain(y * 3.7, seed + 140) * 0.45
    const end = Math.min(1, ((1 - i / steps) * long) / 9)
    const drift = grain(y * 0.13, 7) * 3.4 * clamp(deep - 1.35)
    return [MID + drift + s * Math.max(0, wide * (1 - layer * 0.048) - layer * 0.35 + rough * Math.min(1, wide / 7)) * end * open, Math.min(y + layer * 0.55, top + long)]
  })
  const sides = [edge(-1, 0), edge(1, 0)]
  for (const [side, at, dx, dy] of FORKS) {
    const [x, y] = sides[side][at]
    const s = side ? 1 : -1
    const reach = open * (0.6 + depth * 0.6)
    const spine = Array.from({ length: 9 }, (_, i): Point => [x + s * (dx * (i / 8) * reach - 1), y + dy * (i / 8) ** 1.4 * reach + (i % 8 ? grain(i * 1.7, at * 9 + side) * 1.1 : 0)])
    const half = (i: number) => 1.5 * open * (1 - i / 8) * (0.7 + noise(i + at) * 0.6)
    poly(g, [...spine.map(([px, py], i): Point => [px, py - half(i)]), ...spine.map(([px, py], i): Point => [px, py + half(i)]).reverse()], '#1b0f18')
  }
  for (const [layer, [shade, lit]] of WALLS.entries()) {
    const light = g.createLinearGradient(MID - 16, 0, MID + 16, 0)
    light.addColorStop(0, shade)
    light.addColorStop(1, lit)
    poly(g, [...edge(-1, layer), ...edge(1, layer).reverse()], light)
  }
  for (const [side, s] of [[0, -1], [1, 1]]) {
    const lip = sides[side].map(([x, y]): Point => [x + s * Math.max(0, grain(y * 0.8, 400 + side * 50) + 0.25) * 0.9, y])
    poly(g, [...sides[side], ...lip.reverse()], s < 0 ? '#c98a63' : '#9a5f49')
  }
  const [first, second] = CRACK_TEXT[left]
  if (!first) return
  const mid = top + v.pitch * 0.62
  text(g, first, MID, mid + 1.9, left === 1 ? 7 : 5.4, '#ffd75e')
  text(g, second, MID, mid + 7, left === 1 ? 5.1 : 4.7, '#ffd75e')
}

function poly(g: CanvasRenderingContext2D, points: Point[], fill: string | CanvasGradient): void {
  g.beginPath()
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
  g.fillStyle = fill
  g.fill()
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, fill: string, outline = 0): void {
  const m = g.getTransform()
  g.save()
  g.setTransform(1, 0, 0, 1, m.a * x + m.e, m.d * y + m.f)
  g.font = `800 ${(size * m.a).toFixed(1)}px 'Big Shoulders', sans-serif`
  g.textAlign = 'center'
  if (outline) {
    g.lineWidth = outline * m.a
    g.lineJoin = 'round'
    g.strokeStyle = INK
    g.strokeText(s, 0, 0)
  }
  g.fillStyle = fill
  g.fillText(s, 0, 0)
  g.restore()
}

function boulder(g: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number, seed: number): void {
  g.save()
  g.translate(x, y)
  g.rotate(turn)
  const p = Array.from({ length: 7 }, (_, i): Point => {
    const z = r * (0.78 + 0.3 * noise(seed * 7 + i))
    const a = (i / 7) * 2 * Math.PI
    return [Math.cos(a) * z, Math.sin(a) * z]
  })
  poly(g, p, '#5d4a49')
  poly(g, [p[4], p[5], p[6], [r * 0.15, 0]], '#8d6f64')
  g.restore()
}

function cloud(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')!
  const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  for (const [at, alpha] of [[0, 'd0'], [0.4, '80'], [1, '00']] as const) fill.addColorStop(at, `#e0b48e${alpha}`)
  g.fillStyle = fill
  g.fillRect(0, 0, 64, 64)
  return canvas
}

function sky(g: CanvasRenderingContext2D, v: View): void {
  const left = MID - v.w / 2
  const top = 90 - v.h
  const fill = g.createLinearGradient(0, top, 0, 90)
  for (const [at, colour] of [[0, '#2a1f3a'], [0.45, '#7a4152'], [0.8, '#d98a55'], [1, '#f0b56a']] as const) fill.addColorStop(at, colour)
  g.fillStyle = fill
  g.fillRect(left, top, v.w, v.h)
  const peaks = Math.ceil(v.w / 10) + 1
  for (const [base, height, colour, seed] of [[58, 15, '#6b3d50', 3], [68, 11, '#54324a', 9]] as const) {
    poly(g, [[left, 90], ...Array.from({ length: peaks }, (_, i): Point => [left + i * 10, base - noise(i + seed) * height]), [left + v.w, 90]], colour)
  }
}

function mountain(g: CanvasRenderingContext2D, v: View): void {
  const top = ledgeY(v, TOP)
  const edge = (s: number) => Array.from({ length: TOP + 1 }, (_, k): Point[] => [
    [MID + s * (halfWidth(k) + 3 + noise(k + s * 5) * 2), ledgeY(v, k) + 2],
    [MID + s * (halfWidth(Math.min(TOP, k + 1)) + 4 + noise(k + s * 9) * 2), ledgeY(v, k) - v.pitch * 0.86],
  ]).flat()
  const left = edge(-1).slice(0, -1)
  const right = edge(1).reverse().slice(1)
  poly(g, [[2, 92], ...left, [55, top], [105, top], ...right, [158, 92]], '#4a3440')
  poly(g, [[MID, 92], [MID, top], [105, top], ...right, [158, 92]], '#3d2b39')
  for (let i = 0; i < 46; i++) {
    const k = noise(i) * TOP
    const s = i % 2 ? 1 : -1
    const x = MID + s * (9 + noise(i + 50) * (halfWidth(k) - 16))
    const y = ledgeY(v, k) + 4
    poly(g, [[x, y], [x + 3 + noise(i + 9) * 4, y - 2 - noise(i + 3) * 2], [x + 5, y + 2]], s < 0 ? '#5a404a' : '#4a3542')
  }
  for (const s of [-1, 1]) {
    poly(g, [[MID + s * 37, ledgeY(v, 3)], [MID + s * 41, ledgeY(v, 5)], [MID + s * 43, top + 1], [MID + s * 52, top], [MID + s * 56, ledgeY(v, 4)], [MID + s * 62, ledgeY(v, 2)]], s < 0 ? '#5a404a' : '#432f3d')
  }
  poly(g, [[77.4, 92], [78.6, 60], [77, 42], [79, top], [81.5, top], [82.6, 44], [81.2, 62], [83, 92]], '#241824')
}

function shelves(g: CanvasRenderingContext2D, v: View): void {
  const steps = 14
  for (let k = 0; k < TOP; k++) {
    for (const s of [-1, 1]) {
      const y = ledgeY(v, k)
      const x = (i: number) => MID + s * (5 + ((halfWidth(k) - 3) * i) / steps)
      const lip = Array.from({ length: steps + 1 }, (_, i): Point => [x(i), y + noise(i + k * 31 + s * 13) * 0.5])
      const under = lip.map(([px], i): Point => [px, y + (i === steps ? 0.6 : 1.5 + noise(i * 3 + k * 17 + s * 7) * 3.4)])
      poly(g, [...lip, ...under.reverse()], '#2c1f2b')
      poly(g, [...lip, ...lip.map(([px, py], i): Point => [px, py + 0.55 + noise(steps - i + k * 5) * 0.6]).reverse()], s < 0 ? '#e0a06c' : '#bd8260')
    }
  }
  const top = ledgeY(v, TOP)
  poly(g, ([[52, 1.2], [56, 0], [104, 0], [108, 1.2], [100, 3.4], [92, 2], [84, 4], [75, 2.2], [66, 3.8], [58, 2]] as Point[]).map(([x, y]): Point => [x, top + y]), SNOW)
}

function figure(g: CanvasRenderingContext2D, pose: Pose, colour: string): void {
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const [width, stroke] of [[1.5, INK], [0.85, SKIN]] as const) {
    g.lineWidth = width
    g.strokeStyle = stroke
    g.beginPath()
    for (const s of [-1, 1]) {
      g.moveTo(s * 0.7, 1)
      g.lineTo(s * (1 + pose.stride * 0.7), 2.8)
      g.moveTo(s, -1)
      g.lineTo(s * 2.2, pose.reach * (pose.won && s < 0 ? 0.8 : 1))
    }
    g.stroke()
  }
  const disc = (x: number, y: number, r: number, fill: string, from = 0, to = 2 * Math.PI) => {
    g.fillStyle = fill
    g.beginPath()
    g.arc(x, y, r, from, to)
    g.fill()
  }
  const body = (x: number, y: number, w: number, h: number, r: number, fill: string) => {
    g.fillStyle = fill
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
  }
  body(-1.75, -1.95, 3.5, 3.7, 1.1, INK)
  body(-1.4, -1.6, 2.8, 3, 0.8, colour)
  disc(0, -3.2, 1.75, INK)
  disc(0, -3.1, 1.35, SKIN)
  disc(0, -3.35, 1.5, colour, Math.PI, 2 * Math.PI)
  for (const x of [-0.5, 0.5]) disc(x, -2.85, pose.fear > 0.3 ? 0.27 : 0.18, INK)
}

type Rock = { x: number; y: number; r: number; v: number; turn: number; spin: number; seed: number; pebble?: true }
type Dust = { x: number; y: number; vx: number; vy: number; r: number; left: number }

export class LandslideScene {
  private rocks: Rock[] = []
  private dust: Dust[] = []
  private hops: Hops = new Map()
  private fallen = ''
  private struck = new Set<string>()
  private scenery: { back: HTMLCanvasElement; front: HTMLCanvasElement; key: string } | undefined
  private last: number | undefined
  private cloud: HTMLCanvasElement | undefined

  private shake(wall: LandslideWall, t: number): number {
    const since = t - wall.at
    if (wall.result !== undefined) return wall.swept && since < 2400 ? 1.4 + Math.min(1.4, since / 700) : 0
    if (wall.rocks !== undefined) return since < 900 ? 1.5 : this.crackAt(wall) !== undefined && since > this.crackAt(wall)! && since < this.crackAt(wall)! + CRACK_MS ? 1.6 : 0
    return wall.closesAt === undefined ? 0 : 0.5 * clamp(1 - (wall.closesAt - t) / LANDSLIDE_MS.warn)
  }

  private crackAt(wall: LandslideWall): number | undefined {
    if (!wall.left) return undefined
    return LANDSLIDE_MS.rocks + (wall.leftBefore ? 0 : CLIMB_MS)
  }

  private puff(x: number, y: number): void {
    for (let i = 0; i < 9; i++) this.dust.push({ x, y: y - 3, vx: between(-9, 9), vy: between(-9, 2), r: between(0.8, 2), left: 1 })
  }

  private step(v: View, wall: LandslideWall, t: number, dt: number): void {
    const since = t - wall.at
    const shake = this.shake(wall, t)
    const top = 90 - v.h
    const drop = wall.tag ?? `${wall.at}`
    if (wall.rocks !== undefined && since < 1500 && this.fallen !== drop) {
      this.fallen = drop
      this.struck.clear()
      const s = wall.rocks ? -1 : 1
      for (let i = 0; i < 34; i++) {
        this.rocks.push({ x: MID + s * between(8, 68), y: between(top - 14, top + 6), r: i < 4 ? between(4, 5.6) : between(0.9, 2.7), v: RUSH + between(-25, 25), turn: between(0, 6), spin: between(-5, 5), seed: i })
      }
    }
    if (wall.closesAt !== undefined && Math.random() < shake) {
      for (const s of [-1, 1]) this.rocks.push({ x: MID + s * between(10, 66), y: ledgeY(v, TOP), r: between(0.3, 0.7), v: between(22, 34), turn: 0, spin: 3, seed: 9, pebble: true })
    }
    if (wall.swept && since > SWEEP_AT - 100 && since < 1900 && Math.random() < 0.75) {
      for (const s of [-1, 1]) this.rocks.push({ x: MID + s * between(27, 72), y: between(top - 20, top + 6), r: Math.random() < 0.12 ? between(4, 6) : between(1, 3), v: RUSH + between(-25, 25), turn: between(0, 6), spin: between(-6, 6), seed: Math.floor(between(0, 40)) })
    }
    for (const r of this.rocks) {
      if (r.pebble) r.v += 70 * dt
      r.y += r.v * (r.pebble ? 1 : slowed(v, r.y)) * dt
      r.turn += r.spin * dt
      if (!r.pebble && Math.random() < 0.16) this.dust.push({ x: r.x, y: r.y, vx: between(-4, 4), vy: between(-5, 0), r: between(0.8, 2.2), left: 0.8 })
      const k = (ledgeY(v, 0) - r.y) / v.pitch
      if (Math.abs(k - Math.round(k)) < 0.09 && Math.random() < 0.4) {
        r.x += between(-2.4, 2.4)
      }
    }
    this.rocks = this.rocks.filter((r) => r.y < 100)
    for (const d of this.dust) {
      d.x += d.vx * dt
      d.y += d.vy * dt
      d.r += dt * 2
      d.left -= dt * 1.3
    }
    this.dust = this.dust.filter((d) => d.left > 0)
  }

  private backdrop(v: View, width: number, height: number): { back: HTMLCanvasElement; front: HTMLCanvasElement } {
    const key = `${width}x${height}`
    if (this.scenery?.key === key) return this.scenery
    const layer = (paint: (g: CanvasRenderingContext2D) => void) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const g = canvas.getContext('2d')!
      this.frame(g, v, width, height)
      paint(g)
      return canvas
    }
    this.scenery = { key, back: layer((g) => sky(g, v)), front: layer((g) => { mountain(g, v); shelves(g, v) }) }
    return this.scenery
  }

  private frame(g: CanvasRenderingContext2D, v: View, width: number, height: number): void {
    g.setTransform(v.unit, 0, 0, v.unit, width / 2 - MID * v.unit, height - 90 * v.unit)
  }

  draw(g: CanvasRenderingContext2D, wall: LandslideWall, colourOf: (id: string) => string, t: number, still: boolean): void {
    const { width, height } = g.canvas
    if (!width || !height) return
    const v = viewOf(width, height)
    const dt = this.last === undefined ? 0 : Math.min(0.05, Math.max(0, (t - this.last) / 1000))
    this.last = t
    for (const c of wall.climbers) {
      const was = this.hops.get(c.id)
      if (was?.side !== c.side) this.hops.set(c.id, { side: c.side, at: was ? t : -Infinity })
    }
    if (!still && dt > 0) this.step(v, wall, t, dt)

    const { back, front } = this.backdrop(v, width, height)
    const since = t - wall.at
    const shake = still ? 0 : this.shake(wall, t)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.drawImage(back, 0, 0)
    const dx = Math.sin(t / 19) * shake * 0.45 * v.unit
    const dy = Math.cos(t / 23) * shake * 0.4 * v.unit
    g.drawImage(front, dx, dy)
    g.setTransform(v.unit, 0, 0, v.unit, width / 2 - MID * v.unit + dx, height - 90 * v.unit + dy)

    crack(g, v, crackOf(wall, t, still))
    const shown = wall.rocks !== undefined && since >= LANDSLIDE_MS.rocks ? wall.rocks : undefined
    for (const [side, word] of [[0, 'TRUE'], [1, 'FALSE']] as const) {
      g.globalAlpha = wall.result !== undefined ? 0 : shown === side ? 0.95 : shown === undefined ? 0.3 : 0.08
      text(g, word, MID + (side ? 37 : -37), ledgeY(v, 2) - 2.6, 14, shown === side ? '#f2cd5c' : SNOW)
    }
    g.globalAlpha = 1

    const top = ledgeY(v, TOP)
    const poses = wall.climbers.map((_, i) => poseOf(v, wall, i, this.hops, t, still))
    const flag = wall.climbers.find((c, i) => c.ledge >= TOP && poses[i].won)
    g.fillStyle = INK
    g.fillRect(MID - 0.3, top - 9, 0.6, 9)
    const wave = still ? 0 : Math.sin(t / 260) * 0.5
    poly(g, [[80.3, top - 9], [86, top - 8 + wave], [80.3, top - 5.6]], flag ? colourOf(flag.id) : '#c9a227')
    const loose = wall.closesAt === undefined ? 0 : clamp(1 - (wall.closesAt - t) / LANDSLIDE_MS.warn)
    for (const side of [0, 1]) {
      const down = wall.swept || (wall.rocks !== undefined && wall.rocks !== side && since < LANDSLIDE_MS.rocks + 800)
      if (!down) boulder(g, MID + (side ? 48 : -48), top - 4.6, 5.4, still ? 0 : Math.sin(t / 45 + side) * loose * 0.13, side + 2)
    }

    wall.climbers.forEach((c, i) => {
      const pose = poses[i]
      if (pose.y > 112) return
      const tumbling = !pose.named && !this.struck.has(c.id) && !still
      if (tumbling) {
        this.struck.add(c.id)
        this.puff(pose.x, pose.y)
      }
      g.save()
      g.translate(pose.x, pose.y - 2.9)
      g.translate(0, pose.squash * 1.2)
      g.scale(1 + pose.squash * 0.4, 1 - pose.squash * 0.42)
      g.rotate(pose.turn)
      figure(g, pose, colourOf(c.id))
      g.restore()
    })
    const size = wall.climbers.length > 6 ? 2.6 : 3
    const paid = wall.result === undefined ? 0 : still ? Number(since >= paidAt(wall)) : clamp((since - paidAt(wall)) / PAY_MS)
    const level: Point[] = []
    wall.climbers.forEach((c, i) => {
      const pose = poses[i]
      if (!pose.named) return
      const y = pose.y - (pose.reach < -0.7 ? 9.4 : 8.2)
      const beside = level.some(([lx, ly]) => Math.abs(lx - pose.x) < 7.5 && Math.abs(ly - y) < 2)
      if (!beside) level.push([pose.x, y])
      const line = y - (beside ? (paid ? 5.6 : 2.4) : 0)
      text(g, c.name, pose.x, line, size, colourOf(c.id), 0.9)
      if (!paid || !c.wave) return
      g.globalAlpha = paid
      text(g, `+${c.wave}`, pose.x, line - 2.8 + (1 - paid) * 3, size * 1.15, '#f2cd5c', 0.9)
      g.globalAlpha = 1
    })
    for (const r of this.rocks) boulder(g, r.x, r.y, r.r, r.turn, r.seed)
    this.cloud ??= cloud()
    for (const d of this.dust) {
      g.globalAlpha = Math.max(0, d.left) * 0.55
      g.drawImage(this.cloud, d.x - d.r * 2, d.y - d.r * 2, d.r * 4, d.r * 4)
    }
    g.globalAlpha = 1
  }
}
