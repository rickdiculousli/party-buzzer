import {
  geodesicDestination,
  geodesicRing,
  NE_MAX_X,
  NE_MAX_Y,
  PIN_MS,
  pinCatchAt,
  pinDropOrder,
  pinRevealTimes,
  pinRingRadiusAt,
  projectNaturalEarth,
  formatKm,
  type PinCoord,
} from '../shared/pin.ts'
import type { PinMark, PinWall } from '../shared/wall.ts'

export type AtlasDetail = '110m' | '50m'

type RawCountry = {
  n?: string
  c: number
  lx?: number
  ly?: number
  r?: number
  p: number[][][]
}

type RawAtlas = { s: number; f: RawCountry[] }

export type AtlasPoly = {
  neRings: Float32Array[]
  neBbox: [number, number, number, number]
  xyzRings: Float32Array[]
  cx: number
  cy: number
  cz: number
  sinRadius: number
}

export type AtlasCountry = {
  name: string
  colorIdx: number
  labelX: number
  labelY: number
  labelRank: number
  polys: AtlasPoly[]
}

export type AtlasData = {
  detail: AtlasDetail
  countries: AtlasCountry[]
}

const DEG = Math.PI / 180

const LAND_FILLS = [
  '#8b7a58',
  '#5d7459',
  '#8c6252',
  '#566f73',
  '#7c6d7a',
  '#9a8764',
  '#6c7a56',
]

const LAND_STROKE = 'rgba(15, 13, 10, 0.58)'
const COAST_GLOW = 'rgba(128, 194, 224, 0.22)'
const GRATICULE_COLOR = 'rgba(182, 214, 232, 0.12)'
const GRATICULE_FINE = 'rgba(182, 214, 232, 0.08)'
const DISPLAY_FONT = '"Big Shoulders", sans-serif'
const MONO_FONT = '"Plex Mono", ui-monospace, monospace'

const cache = new Map<AtlasDetail, AtlasData>()
const pending = new Map<AtlasDetail, Promise<AtlasData>>()

function decodeAtlas(detail: AtlasDetail, raw: RawAtlas): AtlasData {
  const scale = raw.s || 100
  const countries: AtlasCountry[] = []
  for (const item of raw.f) {
    const polys: AtlasPoly[] = []
    for (const rawPoly of item.p) {
      const neRings: Float32Array[] = []
      const xyzRings: Float32Array[] = []
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      let sx = 0
      let sy = 0
      let sz = 0

      for (const deltaRing of rawPoly) {
        const n = deltaRing.length >> 1
        const ne = new Float32Array(n * 2)
        const xyz = new Float32Array(n * 3)
        let ix = 0
        let iy = 0
        for (let i = 0; i < n; i++) {
          ix += deltaRing[i * 2]!
          iy += deltaRing[i * 2 + 1]!
          const lon = ix / scale
          const lat = iy / scale
          const p = projectNaturalEarth(lat, lon)
          ne[i * 2] = p.x
          ne[i * 2 + 1] = p.y
          if (p.x < minX) minX = p.x
          if (p.x > maxX) maxX = p.x
          if (p.y < minY) minY = p.y
          if (p.y > maxY) maxY = p.y

          const phi = lat * DEG
          const lam = lon * DEG
          const cosPhi = Math.cos(phi)
          const ux = cosPhi * Math.sin(lam)
          const uy = Math.sin(phi)
          const uz = cosPhi * Math.cos(lam)
          xyz[i * 3] = ux
          xyz[i * 3 + 1] = uy
          xyz[i * 3 + 2] = uz
          sx += ux
          sy += uy
          sz += uz
        }
        neRings.push(ne)
        xyzRings.push(xyz)
      }

      const norm = Math.hypot(sx, sy, sz) || 1
      const cx = sx / norm
      const cy = sy / norm
      const cz = sz / norm
      let minDot = 1
      for (const xyz of xyzRings) {
        for (let i = 0; i < xyz.length; i += 3) {
          const d = xyz[i]! * cx + xyz[i + 1]! * cy + xyz[i + 2]! * cz
          if (d < minDot) minDot = d
        }
      }
      const sinRadius = Math.sqrt(Math.max(0, 1 - Math.max(-1, minDot) * Math.max(-1, minDot)))
      polys.push({
        neRings,
        neBbox: [minX, minY, maxX, maxY],
        xyzRings,
        cx,
        cy,
        cz,
        sinRadius: minDot < 0 ? 1 : sinRadius,
      })
    }
    const labelLon = (item.lx ?? 0) / scale
    const labelLat = (item.ly ?? 0) / scale
    const lp = projectNaturalEarth(labelLat, labelLon)
    countries.push({
      name: item.n ?? '',
      colorIdx: Math.abs(item.c) % LAND_FILLS.length,
      labelX: lp.x,
      labelY: lp.y,
      labelRank: item.r ?? 6,
      polys,
    })
  }
  return { detail, countries }
}

export function cachedAtlas(detail: AtlasDetail): AtlasData | undefined {
  return cache.get(detail)
}

export function loadAtlas(detail: AtlasDetail): Promise<AtlasData> {
  const hit = cache.get(detail)
  if (hit) return Promise.resolve(hit)
  const inflight = pending.get(detail)
  if (inflight) return inflight
  const url = detail === '50m' ? '/maps/atlas-50m.json' : '/maps/atlas-110m.json'
  const job = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`atlas ${detail} failed: ${res.status}`)
      return res.json() as Promise<RawAtlas>
    })
    .then((raw) => {
      const decoded = decodeAtlas(detail, raw)
      cache.set(detail, decoded)
      pending.delete(detail)
      return decoded
    })
    .catch((err) => {
      pending.delete(detail)
      throw err
    })
  pending.set(detail, job)
  return job
}

export function prefetchAtlas(detail: AtlasDetail): void {
  if (cache.has(detail) || pending.has(detail)) return
  void loadAtlas(detail).catch(() => {})
}

let grainPattern: CanvasPattern | null | undefined

function getGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (grainPattern !== undefined) return grainPattern
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = 96
  c.height = 96
  const g = c.getContext('2d')
  if (!g) return null
  const img = g.createImageData(96, 96)
  let seed = 1337
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const v = seed >>> 24
    img.data[i] = v > 128 ? 255 : 0
    img.data[i + 1] = v > 128 ? 245 : 0
    img.data[i + 2] = v > 128 ? 228 : 0
    img.data[i + 3] = 11
  }
  g.putImageData(img, 0, 0)
  grainPattern = ctx.createPattern(c, 'repeat')
  return grainPattern
}

function easeOutBack(t: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function traceNaturalEarthOutline(ctx: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number): void {
  ctx.beginPath()
  const steps = 64
  for (let i = 0; i <= steps; i++) {
    const lat = 90 - (i / steps) * 180
    const p = projectNaturalEarth(lat, 180)
    if (i === 0) ctx.moveTo(sx(p.x), sy(p.y))
    else ctx.lineTo(sx(p.x), sy(p.y))
  }
  for (let i = 0; i <= steps; i++) {
    const lat = -90 + (i / steps) * 180
    const p = projectNaturalEarth(lat, -180)
    ctx.lineTo(sx(p.x), sy(p.y))
  }
  ctx.closePath()
}

function targetCamera(truth: PinCoord, ringKm: number, caughtPins: readonly PinMark[]): { cx: number; cy: number; zoom: number } {
  const tp = projectNaturalEarth(truth.lat, truth.lon)
  const ring = geodesicRing(truth, Math.max(1000, ringKm), 64)
  let minX = tp.x
  let maxX = tp.x
  let minY = tp.y
  let maxY = tp.y
  let wrapped = false
  for (let i = 0; i < ring.length; i++) {
    if (i > 0 && Math.abs(ring[i]!.lon - ring[i - 1]!.lon) > 180) wrapped = true
    const p = projectNaturalEarth(ring[i]!.lat, ring[i]!.lon)
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  for (const pin of caughtPins) {
    const p = projectNaturalEarth(pin.lat, pin.lon)
    if (Math.abs(p.x - tp.x) > NE_MAX_X * 1.1) wrapped = true
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  if (wrapped) return { cx: 0, cy: 0, zoom: 1 }
  const spanX = Math.max(0.28, (maxX - minX) * 1.65)
  const spanY = Math.max(0.18, (maxY - minY) * 1.75)
  const zoomX = (NE_MAX_X * 2) / spanX
  const zoomY = (NE_MAX_Y * 2) / spanY
  const zoom = Math.max(1, Math.min(5.6, Math.min(zoomX, zoomY)))
  const maxCx = Math.max(0, NE_MAX_X * (1 - 1 / zoom))
  const maxCy = Math.max(0, NE_MAX_Y * (1 - 1 / zoom))
  const cx = Math.max(-maxCx, Math.min(maxCx, (minX + maxX) / 2))
  const cy = Math.max(-maxCy, Math.min(maxCy, (minY + maxY) / 2))
  return { cx, cy, zoom }
}

function drawPinTack(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  opts: { scale?: number; dropPx?: number; alpha?: number; glow?: string; air?: boolean; lean?: number; sway?: number; sunk?: number },
): void {
  const s = opts.scale ?? 1
  const lean = opts.lean ?? 0
  const swing = lean + (opts.sway ?? 0)
  const shaft = 18 - (opts.sunk ?? 0)
  const drop = opts.dropPx ?? 0
  const alpha = opts.alpha ?? 1
  ctx.save()
  ctx.globalAlpha = alpha

  if (!opts.air) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
    ctx.beginPath()
    ctx.ellipse(x + 2 * s, y + 1 * s, 6.5 * s * (1 - Math.min(0.45, drop / 120)), 2.8 * s, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  const py = y - drop
  const hx = x + Math.sin(swing) * shaft * s
  const hy = py - Math.cos(swing) * shaft * s

  if (opts.glow) {
    const g = ctx.createRadialGradient(hx, hy, 2 * s, hx, hy, 20 * s)
    g.addColorStop(0, opts.glow)
    g.addColorStop(1, 'rgba(255, 246, 232, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(hx, hy, 20 * s, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.strokeStyle = '#d7d2c8'
  ctx.lineWidth = 2.1 * s
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x, py)
  ctx.quadraticCurveTo(x + Math.sin(lean) * shaft * 0.55 * s, py - Math.cos(lean) * shaft * 0.55 * s, hx, hy)
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(hx, hy, 7.6 * s, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  ctx.lineWidth = 1.6 * s
  ctx.strokeStyle = opts.glow ? '#fff6e8' : 'rgba(11, 10, 8, 0.85)'
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(hx - 2.3 * s, hy - 2.5 * s, 2.3 * s, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 250, 240, 0.55)'
  ctx.fill()

  ctx.restore()
}

const THROW = { near: 4.2, side: 80, above: 120, lean: 0.13, sway: 0.3, swayHz: 14, swayMs: 105, sunk: 3, blur: [0.24, 0.12] }

function drawThrownPin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  throwOf: { sinceMs: number; flightMs: number; side: number },
  opts: { scale: number; dpr: number; alpha?: number; glow?: string },
): void {
  const { sinceMs, flightMs, side } = throwOf
  const { dpr } = opts
  if (sinceMs < -flightMs) return
  const lean = THROW.lean * side
  if (sinceMs >= 0) {
    const sway = THROW.sway * -side * Math.exp(-sinceMs / THROW.swayMs) * Math.sin((2 * Math.PI * THROW.swayHz * sinceMs) / 1000)
    if (sinceMs < 180) {
      const age = sinceMs / 180
      ctx.save()
      ctx.globalAlpha = (1 - age) * 0.55
      ctx.strokeStyle = '#fff6e8'
      ctx.lineWidth = 1.6 * dpr * (1 - age * 0.6)
      ctx.beginPath()
      ctx.ellipse(x, y, (4 + 13 * age) * opts.scale, (2.4 + 8 * age) * opts.scale, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
    drawPinTack(ctx, x, y, color, { ...opts, lean, sway: Math.abs(sway) > 0.002 ? sway : 0, sunk: THROW.sunk })
    return
  }
  const u = 1 + sinceMs / flightMs
  const at = (part: number) => {
    const size = 1 / (1 - (1 - 1 / THROW.near) * (1 - Math.max(0, part)))
    const away = (size - 1) / (THROW.near - 1)
    return { size, px: x + side * THROW.side * dpr * away, py: y - THROW.above * dpr * away }
  }
  const now = at(u)
  const away = (now.size - 1) / (THROW.near - 1)
  ctx.save()
  ctx.globalAlpha = 0.4 * u
  ctx.fillStyle = '#000'
  ctx.beginPath()
  ctx.ellipse(x + side * 26 * dpr * away, y + 34 * dpr * away, (4 + 9 * away) * dpr, (2.4 + 5 * away) * dpr, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  const tilt = Math.atan2(side * THROW.side, THROW.above)
  for (const [k, back] of [...THROW.blur, 0].entries()) {
    if (u - back < 0) continue
    const p = at(u - back)
    const headroom = Math.min(1, Math.max(0, (p.py - 28 * opts.scale * p.size) / (24 * dpr)))
    drawPinTack(ctx, p.px, p.py, color, { scale: opts.scale * p.size, alpha: headroom * (back ? 0.16 + 0.14 * k : Math.min(1, 0.35 + u)), lean: tilt + (lean - tilt) * u, air: true })
  }
}

type LabelBox = { x: number; y: number; w: number; h: number }

function boxesOverlap(a: LabelBox, b: LabelBox, pad = 3): boolean {
  return !(a.x + a.w + pad < b.x || b.x + b.w + pad < a.x || a.y + a.h + pad < b.y || b.y + b.h + pad < a.y)
}

export type BoardAtlasInput = {
  atlas110: AtlasData | null
  atlas50: AtlasData | null
  pin: PinWall | null
  elapsedMs: number
  dim?: boolean
  paintOf: (id: string) => string
}

const grounds = new WeakMap<HTMLCanvasElement, { key: string; canvas: HTMLCanvasElement }>()

function keptGround(board: HTMLCanvasElement, key: string, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement | null {
  const kept = grounds.get(board)
  if (kept?.key === key) return kept.canvas
  const canvas = kept?.canvas ?? document.createElement('canvas')
  canvas.width = board.width
  canvas.height = board.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  draw(ctx)
  grounds.set(board, { key, canvas })
  return canvas
}

export function drawBoardAtlas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  input: BoardAtlasInput,
): void {
  const cssW = Math.max(1, ctx.canvas.clientWidth || width)
  const dpr = width / cssW
  const uiScale = Math.max(1, Math.min(1.55, cssW / 680))
  ctx.save()
  ctx.clearRect(0, 0, width, height)

  const padX = Math.round(14 * dpr)
  const padY = Math.round(10 * dpr)
  const availW = Math.max(10, width - padX * 2)
  const availH = Math.max(10, height - padY * 2)
  const frameR = Math.round(10 * dpr)
  const worldScale = Math.min(availW / (NE_MAX_X * 2), availH / (NE_MAX_Y * 2))

  const rev = input.pin?.reveal
  const times = rev ? pinRevealTimes(rev.pins.map((p) => p.km)) : null
  const elapsed = input.elapsedMs

  let zoom = 1
  let camX = 0
  let camY = 0
  let zoomFrac = 0

  if (rev && times && elapsed > times.zoomAt) {
    const raw = Math.min(1, Math.max(0, (elapsed - times.zoomAt) / (times.truthAt - times.zoomAt)))
    zoomFrac = easeInOutCubic(raw)
    const caught = rev.pins.filter((p) => p.km <= rev.ringKm)
    const tgt = targetCamera(rev.truth, rev.ringKm, caught)
    zoom = 1 + (tgt.zoom - 1) * zoomFrac
    camX = tgt.cx * zoomFrac
    camY = tgt.cy * zoomFrac
  }

  const baseMidX = width / 2
  const baseMidY = height / 2
  const scale = worldScale * zoom
  const sx = (x: number) => baseMidX + (x - camX) * scale
  const sy = (y: number) => baseMidY + (y - camY) * scale
  const framed = zoom > 1.04

  const atlas = zoom > 1.6 && input.atlas50 ? input.atlas50 : (input.atlas110 ?? input.atlas50)

  const viewMinX = camX - (width / 2) / scale - 0.1
  const viewMaxX = camX + (width / 2) / scale + 0.1
  const viewMinY = camY - (height / 2) / scale - 0.1
  const viewMaxY = camY + (height / 2) / scale + 0.1

  const drawGround = (ctx: CanvasRenderingContext2D) => {
    ctx.save()
    if (framed) {
      ctx.beginPath()
      ctx.roundRect(padX, padY, availW, availH, frameR)
      ctx.fillStyle = '#091724'
      ctx.fill()
      ctx.clip()
    }

    traceNaturalEarthOutline(ctx, sx, sy)
    ctx.save()
    if (!framed) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
      ctx.shadowBlur = 24 * dpr
      ctx.shadowOffsetY = 8 * dpr
    }
    const oceanGrad = ctx.createRadialGradient(
      baseMidX - availW * 0.14,
      baseMidY - availH * 0.18,
      availW * 0.08,
      baseMidX,
      baseMidY,
      availW * 0.78,
    )
    oceanGrad.addColorStop(0, '#16354d')
    oceanGrad.addColorStop(0.55, '#10263a')
    oceanGrad.addColorStop(1, '#091724')
    ctx.fillStyle = oceanGrad
    ctx.fill()
    ctx.restore()

    ctx.clip()

    const drawGrid = (step: number, strokeStyle: string, lineWidth: number) => {
      ctx.strokeStyle = strokeStyle
      ctx.lineWidth = lineWidth
      ctx.beginPath()
      for (let lon = -180 + step; lon < 180; lon += step) {
        for (let lat = -85; lat <= 85; lat += 5) {
          const p = projectNaturalEarth(lat, lon)
          if (lat === -85) ctx.moveTo(sx(p.x), sy(p.y))
          else ctx.lineTo(sx(p.x), sy(p.y))
        }
      }
      for (let lat = -60; lat <= 60; lat += step) {
        for (let lon = -180; lon <= 180; lon += 6) {
          const p = projectNaturalEarth(lat, lon)
          if (lon === -180) ctx.moveTo(sx(p.x), sy(p.y))
          else ctx.lineTo(sx(p.x), sy(p.y))
        }
      }
      ctx.stroke()
    }

    drawGrid(30, GRATICULE_COLOR, 0.9 * dpr)
    if (zoom > 2.1) {
      ctx.save()
      ctx.globalAlpha = Math.min(1, (zoom - 2.1) / 1.4)
      drawGrid(10, GRATICULE_FINE, 0.75 * dpr)
      ctx.restore()
    }

    if (atlas) {
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'

      ctx.save()
      ctx.strokeStyle = COAST_GLOW
      ctx.lineWidth = Math.max(1.8, 2.8 / Math.sqrt(zoom)) * dpr
      for (const country of atlas.countries) {
        for (const poly of country.polys) {
          const [bMinX, bMinY, bMaxX, bMaxY] = poly.neBbox
          if (bMaxX < viewMinX || bMinX > viewMaxX || bMaxY < viewMinY || bMinY > viewMaxY) continue
          ctx.beginPath()
          for (const ring of poly.neRings) {
            for (let i = 0; i < ring.length; i += 2) {
              const px = sx(ring[i]!)
              const py = sy(ring[i + 1]!)
              if (i === 0) ctx.moveTo(px, py)
              else ctx.lineTo(px, py)
            }
            ctx.closePath()
          }
          ctx.stroke()
        }
      }
      ctx.restore()

      ctx.strokeStyle = LAND_STROKE
      ctx.lineWidth = Math.max(0.75, 1.05 / Math.pow(zoom, 0.35)) * dpr
      for (const country of atlas.countries) {
        ctx.fillStyle = LAND_FILLS[country.colorIdx]!
        for (const poly of country.polys) {
          const [bMinX, bMinY, bMaxX, bMaxY] = poly.neBbox
          if (bMaxX < viewMinX || bMinX > viewMaxX || bMaxY < viewMinY || bMinY > viewMaxY) continue
          ctx.beginPath()
          for (const ring of poly.neRings) {
            for (let i = 0; i < ring.length; i += 2) {
              const px = sx(ring[i]!)
              const py = sy(ring[i + 1]!)
              if (i === 0) ctx.moveTo(px, py)
              else ctx.lineTo(px, py)
            }
            ctx.closePath()
          }
          ctx.fill('evenodd')
          ctx.stroke()
        }
      }

      const grain = getGrainPattern(ctx)
      if (grain) {
        ctx.fillStyle = grain
        ctx.fillRect(0, 0, width, height)
      }
    }

    if (input.dim) {
      ctx.fillStyle = 'rgba(11, 10, 8, 0.28)'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.restore()
  }

  const groundKey = [width, height, dpr, zoom, camX, camY, atlas?.detail, input.dim].join()
  const ground = keptGround(ctx.canvas, groundKey, drawGround)
  if (ground) ctx.drawImage(ground, 0, 0)
  else drawGround(ctx)

  ctx.save()
  if (framed) {
    ctx.beginPath()
    ctx.roundRect(padX, padY, availW, availH, frameR)
    ctx.clip()
  }
  traceNaturalEarthOutline(ctx, sx, sy)
  ctx.clip()

  const flying: (() => void)[] = []
  if (rev && times) {
    const minBoundX = padX + (framed ? 8 : 18) * dpr
    const maxBoundX = width - padX - (framed ? 8 : 18) * dpr
    const minBoundY = padY + (framed ? 8 : 22) * dpr
    const maxBoundY = height - padY - (framed ? 8 : 22) * dpr
    const ringRadiusKm = pinRingRadiusAt(elapsed, times)
    const truthPt = projectNaturalEarth(rev.truth.lat, rev.truth.lon)
    const truthX = sx(truthPt.x)
    const truthY = sy(truthPt.y)
    const turns = pinDropOrder(rev.pins.map((mark) => mark.id))
    const ringDone = elapsed >= times.ringEndAt
    const callLit = elapsed >= times.lightAt
    const truthPop = elapsed >= times.truthAt ? Math.min(1, (elapsed - times.truthAt) / 240) : 0

    const pinItems = rev.pins.map((mark, i) => {
      const p = projectNaturalEarth(mark.lat, mark.lon)
      const px = sx(p.x)
      const py = sy(p.y)
      const catchAt = pinCatchAt(mark.km, times)
      const caught = catchAt !== null && elapsed >= catchAt
      const catchAge = catchAt !== null && caught ? Math.min(1, (elapsed - catchAt) / 260) : 0
      return { mark, px, py, caught, catchAge, sinceMs: elapsed - times.dropsAt[turns[i]!]!, side: turns[i]! % 2 ? 1 : -1 }
    })

    const occupied: LabelBox[] = []
    for (const item of pinItems) {
      if (item.px < minBoundX - 24 * dpr || item.px > maxBoundX + 24 * dpr || item.py < minBoundY - 24 * dpr || item.py > maxBoundY + 24 * dpr) continue
      occupied.push({
        x: item.px - 11 * dpr,
        y: item.py - 28 * dpr,
        w: 22 * dpr,
        h: 32 * dpr,
      })
    }
    if (truthPop > 0) {
      occupied.push({
        x: truthX - 16 * dpr,
        y: truthY - 40 * dpr,
        w: 32 * dpr,
        h: 56 * dpr,
      })
    }

    let truthPill: { x: number; y: number; w: number; h: number; fs: number } | null = null
    if (truthPop > 0 && rev.truth.label) {
      const fs = Math.round(18 * uiScale * dpr)
      ctx.font = `800 ${fs}px ${DISPLAY_FONT}`
      const tw = ctx.measureText(rev.truth.label.toUpperCase()).width
      const bw = tw + 20 * dpr
      const bh = fs + 10 * dpr
      const candidates: [number, number][] = [
        [0, -bh / 2 - 48 * dpr],
        [0, bh / 2 + 24 * dpr],
        [bw / 2 + 24 * dpr, 0],
        [-bw / 2 - 24 * dpr, 0],
        [bw / 2 + 20 * dpr, -bh / 2 - 20 * dpr],
        [-bw / 2 - 20 * dpr, -bh / 2 - 20 * dpr],
        [bw / 2 + 20 * dpr, bh / 2 + 20 * dpr],
        [-bw / 2 - 20 * dpr, bh / 2 + 20 * dpr],
      ]
      for (const [ox, oy] of candidates) {
        const bx = Math.max(minBoundX, Math.min(maxBoundX - bw, truthX + ox - bw / 2))
        const by = Math.max(minBoundY, Math.min(maxBoundY - bh, truthY + oy - bh / 2))
        const box: LabelBox = { x: bx, y: by, w: bw, h: bh }
        if (!occupied.some((b) => boxesOverlap(b, box, 4 * dpr))) {
          truthPill = { ...box, fs }
          break
        }
      }
      if (!truthPill) {
        const bx = Math.max(minBoundX, Math.min(maxBoundX - bw, truthX - bw / 2))
        const by = Math.max(minBoundY, Math.min(maxBoundY - bh, truthY - bh - 18 * dpr))
        truthPill = { x: bx, y: by, w: bw, h: bh, fs }
      }
      occupied.push({ x: truthPill.x, y: truthPill.y, w: truthPill.w, h: truthPill.h })
    }

    const nameFs = Math.round(16.5 * uiScale * dpr)
    const metaFs = Math.round(12.5 * uiScale * dpr)
    const placedPins: Array<{
      item: (typeof pinItems)[number]
      box: LabelBox
      displaced: boolean
      nameText: string
      kmText: string
      wName: number
    }> = []

    {
      const offsets: [number, number][] = [
        [0, -38],
        [0, 22],
        [48, -28],
        [-48, -28],
        [48, 22],
        [-48, 22],
        [0, -68],
        [0, 50],
        [82, -52],
        [-82, -52],
        [82, 46],
        [-82, 46],
        [108, -14],
        [-108, -14],
        [0, -96],
        [0, 78],
        [124, -64],
        [-124, -64],
        [124, 64],
        [-124, 64],
        [148, -24],
        [-148, -24],
        [148, 24],
        [-148, 24],
      ]
      for (const item of pinItems) {
        if (item.px < minBoundX - 10 * dpr || item.px > maxBoundX + 10 * dpr || item.py < minBoundY - 10 * dpr || item.py > maxBoundY + 10 * dpr) continue
        const nameText = item.mark.name.toUpperCase()
        const kmText = item.caught ? ` ${formatKm(item.mark.km)}` : ''
        ctx.font = `800 ${nameFs}px ${DISPLAY_FONT}`
        const wName = ctx.measureText(nameText).width
        ctx.font = `600 ${metaFs}px ${MONO_FONT}`
        const wKm = kmText ? ctx.measureText(kmText).width : 0
        const bw = wName + wKm + 22 * dpr
        const bh = Math.max(nameFs, metaFs) + 8 * dpr
        let chosen: LabelBox | null = null
        let displaced = false
        for (let idx = 0; idx < offsets.length; idx++) {
          const [ox, oy] = offsets[idx]!
          const x = Math.max(minBoundX, Math.min(maxBoundX - bw, item.px + ox * uiScale * dpr - bw / 2))
          const y = Math.max(minBoundY, Math.min(maxBoundY - bh, item.py + oy * uiScale * dpr - bh / 2))
          const box: LabelBox = { x, y, w: bw, h: bh }
          if (!occupied.some((b) => boxesOverlap(b, box, 4 * dpr))) {
            chosen = box
            displaced = Math.hypot(x + bw / 2 - item.px, y + bh / 2 - (item.py - 18 * dpr)) > 36 * dpr
            break
          }
        }
        if (!chosen) {
          let bestBox: LabelBox = {
            x: Math.max(minBoundX, Math.min(maxBoundX - bw, item.px - bw / 2)),
            y: Math.max(minBoundY, Math.min(maxBoundY - bh, item.py - 42 * dpr - bh / 2)),
            w: bw,
            h: bh,
          }
          let bestHits = Infinity
          for (const [ox, oy] of offsets) {
            const x = Math.max(minBoundX, Math.min(maxBoundX - bw, item.px + ox * uiScale * dpr - bw / 2))
            const y = Math.max(minBoundY, Math.min(maxBoundY - bh, item.py + oy * uiScale * dpr - bh / 2))
            const box: LabelBox = { x, y, w: bw, h: bh }
            const hits = occupied.filter((b) => boxesOverlap(b, box, 2 * dpr)).length
            if (hits < bestHits) {
              bestHits = hits
              bestBox = box
            }
          }
          chosen = bestBox
          displaced = true
        }
        occupied.push(chosen)
        placedPins.push({ item, box: chosen, displaced, nameText, kmText, wName })
      }
    }

    let ringBadge: { x: number; y: number; w: number; h: number; text: string; fs: number } | null = null
    if (ringRadiusKm > 0 && !callLit) {
      const kmText = formatKm(ringRadiusKm)
      const kmFont = Math.round(13.5 * uiScale * dpr)
      ctx.font = `600 ${kmFont}px ${MONO_FONT}`
      const tw = ctx.measureText(kmText).width
      const bw = tw + 16 * dpr
      const bh = kmFont + 8 * dpr
      const bearings = [90, 50, 130, 270, 310, 230, 180, 0]
      let chosen: LabelBox | null = null
      for (const deg of bearings) {
        const pt = geodesicDestination(rev.truth, deg * DEG, ringRadiusKm)
        const p = projectNaturalEarth(pt.lat, pt.lon)
        if (Math.abs(p.x - truthPt.x) > NE_MAX_X * 0.9) continue
        const rx = Math.max(minBoundX, Math.min(maxBoundX - bw, sx(p.x) - bw / 2))
        const ry = Math.max(minBoundY, Math.min(maxBoundY - bh, sy(p.y) - bh / 2))
        const box: LabelBox = { x: rx, y: ry, w: bw, h: bh }
        if (!occupied.some((b) => boxesOverlap(b, box, 5 * dpr))) {
          chosen = box
          break
        }
      }
      if (!chosen) {
        const pt = geodesicDestination(rev.truth, 90 * DEG, ringRadiusKm)
        const p = projectNaturalEarth(pt.lat, pt.lon)
        const fallbackX = Math.abs(p.x - truthPt.x) > NE_MAX_X * 0.9 ? truthX : sx(p.x)
        const fallbackY = Math.abs(p.x - truthPt.x) > NE_MAX_X * 0.9 ? truthY + 26 * dpr : sy(p.y)
        chosen = {
          x: Math.max(minBoundX, Math.min(maxBoundX - bw, fallbackX - bw / 2)),
          y: Math.max(minBoundY, Math.min(maxBoundY - bh, fallbackY - bh / 2)),
          w: bw,
          h: bh,
        }
      }
      occupied.push(chosen)
      ringBadge = { ...chosen, text: kmText, fs: kmFont }
    }

    if (atlas && zoomFrac > 0.25) {
      const labelAlpha = Math.min(1, (zoomFrac - 0.25) / 0.65) * 0.62
      ctx.save()
      ctx.globalAlpha = labelAlpha
      const fontSize = Math.round(13.5 * uiScale * dpr)
      ctx.font = `700 ${fontSize}px ${DISPLAY_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const placedLabels: LabelBox[] = [...occupied]
      const maxRank = zoom < 2.2 ? 3 : zoom < 3.4 ? 4 : 6
      const sorted = [...atlas.countries]
        .filter((c) => c.name && c.labelRank <= maxRank && c.labelX >= viewMinX && c.labelX <= viewMaxX && c.labelY >= viewMinY && c.labelY <= viewMaxY)
        .sort((a, b) => a.labelRank - b.labelRank)

      for (const c of sorted) {
        const lx = sx(c.labelX)
        const ly = sy(c.labelY)
        if (Math.hypot(lx - truthX, ly - truthY) > availW * 0.44) continue
        const text = c.name.toUpperCase()
        const m = ctx.measureText(text)
        const box: LabelBox = { x: lx - m.width / 2 - 4 * dpr, y: ly - fontSize * 0.65, w: m.width + 8 * dpr, h: fontSize * 1.3 }
        if (box.x < minBoundX + 6 * dpr || box.x + box.w > maxBoundX - 6 * dpr || box.y < minBoundY + 6 * dpr || box.y + box.h > maxBoundY - 6 * dpr) continue
        if (!framed) {
          const latEst = Math.min(89, (Math.abs(c.labelY) / NE_MAX_Y) * 90)
          const rimHalfW = projectNaturalEarth(latEst, 180).x * scale - 10 * dpr
          if (box.x < baseMidX - rimHalfW || box.x + box.w > baseMidX + rimHalfW) continue
        }
        if (placedLabels.some((b) => boxesOverlap(b, box, 12 * dpr))) continue
        placedLabels.push(box)
        ctx.lineWidth = 3.2 * dpr
        ctx.strokeStyle = 'rgba(11, 10, 8, 0.72)'
        ctx.strokeText(text, lx, ly)
        ctx.fillStyle = 'rgba(245, 240, 230, 0.78)'
        ctx.fillText(text, lx, ly)
      }
      ctx.restore()
    }

    if (ringRadiusKm > 0) {
      const traceRing = (radiusKm: number): boolean => {
        const pts = geodesicRing(rev.truth, radiusKm, 128)
        ctx.beginPath()
        let broken = false
        let started = false
        for (let i = 0; i < pts.length; i++) {
          const p = projectNaturalEarth(pts[i]!.lat, pts[i]!.lon)
          const px = sx(p.x)
          const py = sy(p.y)
          const wraps = i > 0 && Math.abs(pts[i]!.lon - pts[i - 1]!.lon) > 180
          if (!started || wraps) {
            if (wraps) broken = true
            ctx.moveTo(px, py)
            started = true
          } else {
            ctx.lineTo(px, py)
          }
        }
        return !broken
      }

      if (times.ringKm > 1000 && ringRadiusKm > 1000) {
        ctx.save()
        traceRing(1000)
        ctx.setLineDash([5 * dpr, 5 * dpr])
        ctx.strokeStyle = 'rgba(77, 216, 230, 0.35)'
        ctx.lineWidth = 1.4 * dpr
        ctx.stroke()
        ctx.restore()
      }

      ctx.save()
      const closedRing = traceRing(ringRadiusKm)
      if (closedRing) {
        ctx.fillStyle = 'rgba(77, 216, 230, 0.11)'
        ctx.fill()
      }
      ctx.strokeStyle = '#4dd8e6'
      ctx.lineWidth = 2.4 * dpr
      ctx.shadowColor = 'rgba(77, 216, 230, 0.65)'
      ctx.shadowBlur = 10 * dpr
      ctx.stroke()
      ctx.restore()
    }

    for (const item of pinItems) {
      if (item.px < minBoundX - 30 * dpr || item.px > maxBoundX + 30 * dpr || item.py < minBoundY - 30 * dpr || item.py > maxBoundY + 30 * dpr) continue
      const color = input.paintOf(item.mark.id)
      const dimmed = ringDone && !item.caught && rev.winners.length > 0
      const boost = item.caught ? 1 + Math.sin(item.catchAge * Math.PI) * 0.28 + (item.mark.nearest ? 0.14 : 0.06) : 1
      const thrown = { sinceMs: item.sinceMs, flightMs: PIN_MS.flight, side: item.side }
      if (item.sinceMs < 0) {
        flying.push(() => drawThrownPin(ctx, item.px, item.py, color, thrown, { scale: dpr, dpr }))
        continue
      }
      drawThrownPin(ctx, item.px, item.py, color, thrown, {
        scale: dpr * boost,
        dpr,
        alpha: dimmed ? 0.42 : 1,
        glow: item.caught && item.mark.paid > 0 ? 'rgba(242, 205, 92, 0.6)' : undefined,
      })
    }

    if (truthPop > 0) {
      const s = easeOutBack(truthPop) * dpr
      ctx.save()
      ctx.translate(truthX, truthY)
      ctx.fillStyle = 'rgba(242, 205, 92, 0.24)'
      ctx.beginPath()
      ctx.arc(0, 0, 14 * s, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#f2cd5c'
      ctx.lineWidth = 2.2 * s
      ctx.beginPath()
      ctx.arc(0, 0, 8 * s, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#fff6e8'
      ctx.beginPath()
      ctx.arc(0, 0, 3.4 * s, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()

      if (truthPill) {
        ctx.save()
        ctx.globalAlpha = Math.min(1, truthPop * 1.3)
        ctx.fillStyle = 'rgba(18, 15, 11, 0.94)'
        ctx.strokeStyle = '#f2cd5c'
        ctx.lineWidth = 1.6 * dpr
        ctx.beginPath()
        ctx.roundRect(truthPill.x, truthPill.y, truthPill.w, truthPill.h, 4 * dpr)
        ctx.fill()
        ctx.stroke()
        ctx.font = `800 ${truthPill.fs}px ${DISPLAY_FONT}`
        ctx.fillStyle = '#fff6e8'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(rev.truth.label.toUpperCase(), truthPill.x + truthPill.w / 2, truthPill.y + truthPill.h / 2 + 0.5 * dpr)
        ctx.restore()
      }
    }

    const brass = { sinceMs: elapsed - times.truthAt, flightMs: PIN_MS.truthFlight, side: 1 }
    const drawBrass = () => drawThrownPin(ctx, truthX, truthY, '#f2cd5c', brass, { scale: 1.45 * dpr, dpr, glow: brass.sinceMs >= 0 ? 'rgba(242, 205, 92, 0.45)' : undefined })
    if (brass.sinceMs < 0) flying.push(drawBrass)
    else drawBrass()

    if (placedPins.length > 0) {
      for (const p of placedPins) {
        const { item, box, displaced, nameText, kmText, wName } = p
        const tagAlpha = Math.min(1, Math.max(0, item.sinceMs - 40) / 130)
        if (tagAlpha === 0) continue
        const dimmed = ringDone && !item.caught && rev.winners.length > 0
        const color = input.paintOf(item.mark.id)
        ctx.save()
        ctx.globalAlpha = tagAlpha * (dimmed ? 0.36 : 1)
        if (displaced) {
          ctx.strokeStyle = color
          ctx.lineWidth = 1.15 * dpr
          ctx.beginPath()
          ctx.moveTo(item.px, item.py - 18 * dpr)
          ctx.lineTo(box.x + box.w / 2, box.y + box.h / 2)
          ctx.stroke()
        }
        ctx.fillStyle = item.caught ? 'rgba(16, 13, 10, 0.94)' : 'rgba(16, 13, 10, 0.86)'
        ctx.strokeStyle = item.caught && item.mark.paid > 0 ? '#f2cd5c' : color
        ctx.lineWidth = (item.caught ? 1.6 : 1.2) * dpr
        ctx.beginPath()
        ctx.roundRect(box.x, box.y, box.w, box.h, 4 * dpr)
        ctx.fill()
        ctx.stroke()

        const ty = box.y + box.h / 2
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(box.x + 8 * dpr, ty, 3.2 * dpr, 0, Math.PI * 2)
        ctx.fill()

        let tx = box.x + 15 * dpr
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.font = `800 ${nameFs}px ${DISPLAY_FONT}`
        ctx.fillStyle = '#f5f0e6'
        ctx.fillText(nameText, tx, ty + 0.5 * dpr)
        tx += wName
        if (kmText) {
          ctx.font = `600 ${metaFs}px ${MONO_FONT}`
          ctx.fillStyle = '#4dd8e6'
          ctx.fillText(kmText, tx, ty + 0.5 * dpr)
        }
        ctx.restore()
      }
    }

    if (ringBadge) {
      ctx.save()
      ctx.fillStyle = 'rgba(11, 10, 8, 0.92)'
      ctx.strokeStyle = 'rgba(77, 216, 230, 0.82)'
      ctx.lineWidth = 1.4 * dpr
      ctx.beginPath()
      ctx.roundRect(ringBadge.x, ringBadge.y, ringBadge.w, ringBadge.h, 4 * dpr)
      ctx.fill()
      ctx.stroke()
      ctx.font = `600 ${ringBadge.fs}px ${MONO_FONT}`
      ctx.fillStyle = '#4dd8e6'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(ringBadge.text, ringBadge.x + ringBadge.w / 2, ringBadge.y + ringBadge.h / 2 + 0.5 * dpr)
      ctx.restore()
    }
  }

  ctx.restore()

  ctx.save()
  if (framed) {
    ctx.beginPath()
    ctx.roundRect(padX, padY, availW, availH, frameR)
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.42)'
    ctx.lineWidth = 1.5 * dpr
    ctx.stroke()
  } else {
    traceNaturalEarthOutline(ctx, sx, sy)
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.36)'
    ctx.lineWidth = 1.4 * dpr
    ctx.stroke()
  }
  ctx.restore()

  for (const drawFlight of flying) drawFlight()
  ctx.restore()
}

export type PhoneGlobeView = {
  lat: number
  lon: number
  zoom: number
  dragging?: boolean
  locked?: boolean
  pinColor?: string
}

export function drawPhoneGlobe(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  atlas: AtlasData | null,
  view: PhoneGlobeView,
): void {
  const dpr = width / Math.max(1, ctx.canvas.clientWidth || width)
  const cx = width / 2
  const cy = height / 2
  const baseR = Math.min(width, height) * 0.46
  const R = baseR * view.zoom

  ctx.save()
  ctx.clearRect(0, 0, width, height)

  if (R < Math.max(width, height) * 0.72) {
    const halo = ctx.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 1.1)
    halo.addColorStop(0, 'rgba(255, 180, 84, 0.14)')
    halo.addColorStop(1, 'rgba(255, 180, 84, 0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(cx, cy, R * 1.1, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, Math.PI * 2)
  ctx.clip()

  const ocean = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.28, R * 0.05, cx, cy, R * 1.05)
  ocean.addColorStop(0, '#193e59')
  ocean.addColorStop(0.55, '#10293e')
  ocean.addColorStop(0.88, '#0b1d2e')
  ocean.addColorStop(1, '#071320')
  ctx.fillStyle = ocean
  ctx.fillRect(0, 0, width, height)

  const phi0 = view.lat * DEG
  const lam0 = view.lon * DEG
  const sinPhi0 = Math.sin(phi0)
  const cosPhi0 = Math.cos(phi0)
  const sinLam0 = Math.sin(lam0)
  const cosLam0 = Math.cos(lam0)

  const fx = cosPhi0 * sinLam0
  const fy = sinPhi0
  const fz = cosPhi0 * cosLam0
  const rx = cosLam0
  const rz = -sinLam0
  const tx = -sinPhi0 * sinLam0
  const ty = cosPhi0
  const tz = -sinPhi0 * cosLam0

  const halfW = width / 2
  const halfH = height / 2
  const visSin = Math.min(1, Math.hypot(halfW, halfH) / R + 0.06)
  const minCenterDot = Math.sqrt(Math.max(0, 1 - visSin * visSin))

  const stepDeg = view.zoom >= 5 ? 5 : view.zoom >= 2.3 ? 15 : 30
  ctx.strokeStyle = GRATICULE_COLOR
  ctx.lineWidth = 0.85 * dpr
  ctx.beginPath()
  for (let lon = -180; lon < 180; lon += stepDeg) {
    const lam = lon * DEG
    const sL = Math.sin(lam)
    const cL = Math.cos(lam)
    let pen = false
    for (let lat = -85; lat <= 85; lat += 4) {
      const phi = lat * DEG
      const cP = Math.cos(phi)
      const ux = cP * sL
      const uy = Math.sin(phi)
      const uz = cP * cL
      const z = ux * fx + uy * fy + uz * fz
      if (z <= 0) {
        pen = false
        continue
      }
      const x = cx + (ux * rx + uz * rz) * R
      const y = cy - (ux * tx + uy * ty + uz * tz) * R
      if (!pen) {
        ctx.moveTo(x, y)
        pen = true
      } else {
        ctx.lineTo(x, y)
      }
    }
  }
  for (let lat = -75; lat <= 75; lat += stepDeg) {
    const phi = lat * DEG
    const cP = Math.cos(phi)
    const sP = Math.sin(phi)
    let pen = false
    for (let lon = -180; lon <= 180; lon += 4) {
      const lam = lon * DEG
      const ux = cP * Math.sin(lam)
      const uz = cP * Math.cos(lam)
      const z = ux * fx + sP * fy + uz * fz
      if (z <= 0) {
        pen = false
        continue
      }
      const x = cx + (ux * rx + uz * rz) * R
      const y = cy - (ux * tx + sP * ty + uz * tz) * R
      if (!pen) {
        ctx.moveTo(x, y)
        pen = true
      } else {
        ctx.lineTo(x, y)
      }
    }
  }
  ctx.stroke()

  if (atlas) {
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    const borderWidth = Math.max(0.75, 1.05 * Math.pow(view.zoom, 0.12)) * dpr

    for (const country of atlas.countries) {
      ctx.fillStyle = LAND_FILLS[country.colorIdx]!
      ctx.strokeStyle = LAND_STROKE
      ctx.lineWidth = borderWidth

      for (const poly of country.polys) {
        const dot = poly.cx * fx + poly.cy * fy + poly.cz * fz
        if (dot + poly.sinRadius < 0) continue
        if (view.zoom > 1.35) {
          const polyCos = Math.max(0, Math.sqrt(Math.max(0, 1 - poly.sinRadius * poly.sinRadius)))
          const limit = minCenterDot * polyCos - visSin * poly.sinRadius
          if (dot < limit) continue
        }

        let anyFront = false
        ctx.beginPath()
        for (const xyz of poly.xyzRings) {
          const n = xyz.length / 3
          if (n < 3) continue
          let ringFront = false
          for (let i = 0; i < n; i++) {
            const o = i * 3
            const ux = xyz[o]!
            const uy = xyz[o + 1]!
            const uz = xyz[o + 2]!
            const z = ux * fx + uy * fy + uz * fz
            let px = ux * rx + uz * rz
            let py = -(ux * tx + uy * ty + uz * tz)
            if (z < 0) {
              const m = Math.hypot(px, py) || 1
              px /= m
              py /= m
            } else {
              ringFront = true
            }
            const sx = cx + px * R
            const sy = cy + py * R
            if (i === 0) ctx.moveTo(sx, sy)
            else ctx.lineTo(sx, sy)
          }
          ctx.closePath()
          if (ringFront) anyFront = true
        }
        if (anyFront) {
          ctx.fill('evenodd')
          ctx.stroke()
        }
      }
    }

    const grain = getGrainPattern(ctx)
    if (grain) {
      ctx.fillStyle = grain
      ctx.fillRect(0, 0, width, height)
    }
  }

  const shade = ctx.createRadialGradient(cx - R * 0.22, cy - R * 0.22, R * 0.35, cx, cy, R)
  shade.addColorStop(0, 'rgba(255, 246, 232, 0.07)')
  shade.addColorStop(0.65, 'rgba(0, 0, 0, 0)')
  shade.addColorStop(1, 'rgba(4, 8, 14, 0.42)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, width, height)

  ctx.restore()

  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(201, 162, 39, 0.36)'
  ctx.lineWidth = 1.4 * dpr
  ctx.stroke()
  ctx.restore()

  const lift = view.dragging ? 6 * dpr : 0
  ctx.save()
  ctx.strokeStyle = 'rgba(255, 246, 232, 0.5)'
  ctx.lineWidth = 1.2 * dpr
  const gap = 5 * dpr
  const arm = 11 * dpr
  ctx.beginPath()
  ctx.moveTo(cx - arm, cy)
  ctx.lineTo(cx - gap, cy)
  ctx.moveTo(cx + gap, cy)
  ctx.lineTo(cx + arm, cy)
  ctx.moveTo(cx, cy - arm)
  ctx.lineTo(cx, cy - gap)
  ctx.moveTo(cx, cy + gap)
  ctx.lineTo(cx, cy + arm)
  ctx.stroke()
  ctx.restore()

  drawPinTack(ctx, cx, cy, view.pinColor ?? '#ffb454', {
    scale: dpr * 1.15,
    dropPx: lift,
    glow: view.locked ? 'rgba(255, 246, 232, 0.5)' : undefined,
  })

  ctx.restore()
}
