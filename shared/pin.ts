import type { PlayerId } from './protocol.ts'

export const PIN_SEC = 25
export const PIN_RING_KM = 1000
export const PIN_TOP_MULT = 2.5
export const PIN_REDACTED = 0
export const PIN_MAX_LAT = 85
export const PIN_ZOOM = { min: 1, max: 9 }
export const PIN_GLIDE = { windowMs: 90, tauMs: 650, stopDegPerMs: 0.00035, maxStaleMs: 70 }

export const PIN_MS = {
  window: PIN_SEC * 1000,
  drop: 450,
  flight: 210,
  splatter: 700,
  stick: 170,
  truthFlight: 270,
  hold: 2000,
  zoom: 1000,
  plant: 300,
  ring: 1400,
  emptyRing: 500,
  ringOut: 130,
  chimeGap: 150,
  chimesMost: 900,
  leastHold: 1000,
  callLead: 250,
  settle: 700,
}

export type PinCoord = { lat: number; lon: number }

export type PinMeta = { label: string }

const EARTH_RADIUS_KM = 6371
const DEG = Math.PI / 180
const RAD = 180 / Math.PI
const PIN_SCALE = 10_000
const PIN_STRIDE = 4_000_000
const MAX_LAT_INT = 180 * PIN_SCALE
const MAX_LON_INT = 360 * PIN_SCALE

export function clampLat(lat: number, limit = 90): number {
  return Math.max(-limit, Math.min(limit, lat))
}

export function wrapLon(lon: number): number {
  if (!Number.isFinite(lon)) return 0
  if (lon === 180 || lon === -180) return lon
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180
  return wrapped === -180 && lon > 0 ? 180 : wrapped
}

export function deltaLon(from: number, to: number): number {
  let d = to - from
  while (d > 180) d -= 360
  while (d < -180) d += 360
  return d
}

export function encodePin(lat: number, lon: number): number {
  const latInt = Math.round((clampLat(lat, 90) + 90) * PIN_SCALE)
  const lonInt = Math.round((wrapLon(lon) + 180) * PIN_SCALE)
  return 1 + latInt * PIN_STRIDE + lonInt
}

export function decodePin(code: number): PinCoord | null {
  if (!Number.isInteger(code) || code < 1) return null
  const n = code - 1
  const lonInt = n % PIN_STRIDE
  const latInt = Math.floor(n / PIN_STRIDE)
  if (latInt < 0 || latInt > MAX_LAT_INT || lonInt < 0 || lonInt > MAX_LON_INT) return null
  return {
    lat: Math.round((latInt / PIN_SCALE - 90) * PIN_SCALE) / PIN_SCALE,
    lon: Math.round((lonInt / PIN_SCALE - 180) * PIN_SCALE) / PIN_SCALE,
  }
}

export function isValidPin(code: number): boolean {
  return decodePin(code) !== null
}

export function parsePinAnswer(variants: readonly string[]): { lat: number; lon: number; label: string; truth: number } | null {
  if (variants.length !== 2) return null
  const coordPart = variants[0]?.trim() ?? ''
  const label = variants[1]?.trim() ?? ''
  if (!coordPart || !label) return null
  const match = coordPart.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/)
  if (!match) return null
  const lat = Number(match[1])
  const lon = Number(match[2])
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null
  return { lat, lon, label, truth: encodePin(lat, lon) }
}

export function pinDistanceKm(a: PinCoord, b: PinCoord): number {
  const lat1 = a.lat * DEG
  const lat2 = b.lat * DEG
  const dLat = (b.lat - a.lat) * DEG
  const dLon = deltaLon(a.lon, b.lon) * DEG
  const sLat = Math.sin(dLat / 2)
  const sLon = Math.sin(dLon / 2)
  const h = sLat * sLat + Math.cos(lat1) * Math.cos(lat2) * sLon * sLon
  const c = 2 * Math.atan2(Math.sqrt(Math.min(1, h)), Math.sqrt(Math.max(0, 1 - h)))
  return Math.round(EARTH_RADIUS_KM * c * 1000) / 1000
}

export function pinDistanceCodes(aCode: number, bCode: number): number | null {
  const a = decodePin(aCode)
  const b = decodePin(bCode)
  return a && b ? pinDistanceKm(a, b) : null
}

export function formatKm(km: number): string {
  const rounded = Math.max(0, Math.round(km))
  return `${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')} km`
}

export function pinPays(answers: Record<PlayerId, number>, truth: number, value: number): Record<PlayerId, number> {
  const target = decodePin(truth)
  if (!target) return {}
  const entries = Object.entries(answers).flatMap(([id, code]) => {
    const coord = decodePin(code)
    return coord ? [{ id, km: pinDistanceKm(coord, target) }] : []
  })
  if (entries.length === 0) return {}
  const nearest = Math.min(...entries.map((e) => e.km))
  const topPot = Math.round(value * PIN_TOP_MULT)
  const nearPay = Math.round(topPot / 2)
  const leaders = entries.filter((e) => e.km === nearest)
  const rawLeaderShare = Math.round(topPot / leaders.length)
  const leaderPay = nearest <= PIN_RING_KM ? Math.max(nearPay, rawLeaderShare) : rawLeaderShare
  const paid: Record<PlayerId, number> = {}
  for (const e of leaders) {
    if (leaderPay > 0) paid[e.id] = leaderPay
  }
  for (const e of entries) {
    if (e.km !== nearest && e.km <= PIN_RING_KM && nearPay > 0) {
      paid[e.id] = nearPay
    }
  }
  return paid
}

export function pinRingKm(distances: readonly number[]): number {
  if (distances.length === 0) return PIN_RING_KM
  return Math.max(PIN_RING_KM, Math.min(...distances))
}

export const pinCaughtKms = (distances: readonly number[]): number[] => distances.filter((km) => km <= pinRingKm(distances)).sort((a, b) => a - b)

const DROP_GAPS = [65, 37, 81, 43, 91]

export function pinDropsAt(count: number): number[] {
  const after = Array.from({ length: count }, (_, i) => Array.from({ length: i }, (_, k) => DROP_GAPS[k % DROP_GAPS.length]!).reduce((a, b) => a + b, 0))
  const squeeze = Math.min(1, PIN_MS.splatter / Math.max(1, after.at(-1) ?? 0))
  return after.map((ms) => PIN_MS.flight + Math.round(ms * squeeze))
}

export function pinDropOrder(ids: readonly string[]): number[] {
  const mixed = (id: string) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261)
  const turn = ids.map((id, i) => ({ i, id, key: mixed(id) })).sort((a, b) => a.key - b.key || a.id.localeCompare(b.id))
  const order = new Array<number>(ids.length)
  turn.forEach(({ i }, n) => { order[i] = n })
  return order
}

export type PinRevealTimes = {
  dropsAt: number[]
  holdAt: number
  zoomAt: number
  truthAt: number
  ringAt: number
  ringMs: number
  chimesAt: number[]
  caughtAt: number
  caughtKm: number
  ringEndAt: number
  ringKm: number
  lightAt: number
  doneAt: number
  holds: [fromMs: number, toMs: number][]
}

export function pinRevealTimes(distances: readonly number[]): PinRevealTimes {
  const ringKm = pinRingKm(distances)
  const dropsAt = pinDropsAt(distances.length)
  const holdAt = dropsAt.length ? Math.max(PIN_MS.drop, dropsAt.at(-1)! + PIN_MS.stick) : 0
  const zoomAt = holdAt + (dropsAt.length ? PIN_MS.hold : 0)
  const truthAt = zoomAt + PIN_MS.zoom
  const ringAt = truthAt + PIN_MS.plant
  const extra = ringKm > PIN_RING_KM ? Math.min(600, Math.round(((ringKm - PIN_RING_KM) / 4000) * 600)) : 0
  const ringMs = dropsAt.length ? PIN_MS.ring + extra : PIN_MS.emptyRing
  const caught = pinCaughtKms(distances), caughtKm = caught.at(-1) ?? ringKm
  const catchesAt = caught.map((km) => Math.round(ringAt + (km / ringKm) * ringMs)), caughtAt = catchesAt.at(-1) ?? ringAt + ringMs
  const gap = Math.min(PIN_MS.chimeGap, PIN_MS.chimesMost / Math.max(1, caught.length - 1)), chimesAt: number[] = []
  for (const at of catchesAt) chimesAt.push(Math.round(Math.max(at, (chimesAt.at(-1) ?? -Infinity) + gap)))
  const lastChimeAt = chimesAt.at(-1) ?? caughtAt, ringEndAt = Math.max(lastChimeAt, Math.min(ringAt + ringMs, lastChimeAt + PIN_MS.ringOut))
  const lightAt = ringEndAt + PIN_MS.callLead
  const doneAt = lightAt + PIN_MS.settle
  const waits = catchesAt.map((at, i): [number, number] => [i ? chimesAt[i - 1]! : ringAt, at]).filter(([from, to]) => to - from >= PIN_MS.leastHold)
  const holds: PinRevealTimes['holds'] = dropsAt.length ? [[holdAt, truthAt], ...waits] : []
  return { dropsAt, holdAt, zoomAt, truthAt, ringAt, ringMs, chimesAt, caughtAt, caughtKm, ringEndAt, ringKm, lightAt, doneAt, holds }
}

export function pinRingRadiusAt(elapsedMs: number, times: PinRevealTimes): number {
  if (elapsedMs <= times.ringAt) return 0
  if (elapsedMs >= times.ringEndAt) return times.ringKm
  if (elapsedMs > times.caughtAt) return times.caughtKm + ((elapsedMs - times.caughtAt) / (times.ringEndAt - times.caughtAt)) * (times.ringKm - times.caughtKm)
  return ((elapsedMs - times.ringAt) / times.ringMs) * times.ringKm
}

export function pinCatchAt(km: number, times: PinRevealTimes): number | null {
  if (km > times.ringKm) return null
  const frac = times.ringKm <= 0 ? 0 : Math.min(1, Math.max(0, km / times.ringKm))
  return Math.round(times.ringAt + frac * times.ringMs)
}

export const NE_MAX_X = 2.73539
export const NE_MAX_Y = 1.42239

export function projectNaturalEarth(lat: number, lon: number): { x: number; y: number } {
  const phi = clampLat(lat, 90) * DEG
  const lam = wrapLon(lon) * DEG
  const p2 = phi * phi
  const p4 = p2 * p2
  const p6 = p4 * p2
  const p8 = p4 * p4
  const p10 = p8 * p2
  const p12 = p6 * p6
  const l = 0.870700 - 0.131979 * p2 - 0.013791 * p4 + 0.003971 * p10 - 0.001529 * p12
  const d = phi * (1.007226 + 0.015085 * p2 - 0.044475 * p6 + 0.028874 * p8 - 0.005916 * p10)
  return { x: lam * l, y: -d }
}

export function geodesicDestination(center: PinCoord, bearingRad: number, distanceKm: number): PinCoord {
  const delta = distanceKm / EARTH_RADIUS_KM
  const phi1 = center.lat * DEG
  const lam1 = center.lon * DEG
  const sinPhi1 = Math.sin(phi1)
  const cosPhi1 = Math.cos(phi1)
  const sinD = Math.sin(delta)
  const cosD = Math.cos(delta)
  const sinPhi2 = Math.max(-1, Math.min(1, sinPhi1 * cosD + cosPhi1 * sinD * Math.cos(bearingRad)))
  const phi2 = Math.asin(sinPhi2)
  const y = Math.sin(bearingRad) * sinD * cosPhi1
  const x = cosD - sinPhi1 * sinPhi2
  const lam2 = lam1 + Math.atan2(y, x)
  return { lat: phi2 * RAD, lon: wrapLon(lam2 * RAD) }
}

export function geodesicRing(center: PinCoord, radiusKm: number, segments = 96): PinCoord[] {
  if (radiusKm <= 0) return [center]
  const pts: PinCoord[] = []
  for (let i = 0; i <= segments; i++) {
    const bearing = (i / segments) * Math.PI * 2
    pts.push(geodesicDestination(center, bearing, radiusKm))
  }
  return pts
}

export function orthoForward(point: PinCoord, center: PinCoord): { x: number; y: number; z: number } {
  const phi = point.lat * DEG
  const phi0 = center.lat * DEG
  const dLam = deltaLon(center.lon, point.lon) * DEG
  const cosPhi = Math.cos(phi)
  const sinPhi = Math.sin(phi)
  const cosPhi0 = Math.cos(phi0)
  const sinPhi0 = Math.sin(phi0)
  const cosDL = Math.cos(dLam)
  return {
    x: cosPhi * Math.sin(dLam),
    y: -(cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosDL),
    z: sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosDL,
  }
}

export function orthoInverse(nx: number, ny: number, center: PinCoord): PinCoord | null {
  const rho2 = nx * nx + ny * ny
  if (rho2 > 1) return null
  const rho = Math.sqrt(rho2)
  if (rho < 1e-9) return { lat: center.lat, lon: center.lon }
  const c = Math.asin(Math.min(1, rho))
  const sinC = Math.sin(c)
  const cosC = Math.cos(c)
  const phi0 = center.lat * DEG
  const lam0 = center.lon * DEG
  const sinPhi0 = Math.sin(phi0)
  const cosPhi0 = Math.cos(phi0)
  const yUp = -ny
  const sinPhi = Math.max(-1, Math.min(1, cosC * sinPhi0 + (yUp * sinC * cosPhi0) / rho))
  const phi = Math.asin(sinPhi)
  const lam = lam0 + Math.atan2(nx * sinC, rho * cosPhi0 * cosC - yUp * sinPhi0 * sinC)
  return { lat: phi * RAD, lon: wrapLon(lam * RAD) }
}

export function dragCenterForAnchor(anchor: PinCoord, nx: number, ny: number, fallback: PinCoord): PinCoord {
  const phi = anchor.lat * DEG
  const cosPhi = Math.cos(phi)
  const sinPhi = Math.sin(phi)
  if (cosPhi < 1e-4) return fallback
  const ratioX = Math.max(-0.995, Math.min(0.995, nx / cosPhi))
  const a1 = Math.asin(ratioX)
  const a2 = (ratioX >= 0 ? Math.PI : -Math.PI) - a1
  const dLams = [a1, a2]
  const yUp = -ny

  let best: PinCoord | null = null
  let bestScore = Infinity

  for (const dLam of dLams) {
    const b = cosPhi * Math.cos(dLam)
    const m = Math.hypot(sinPhi, b)
    if (m < 1e-6) continue
    const ratioY = yUp / m
    if (Math.abs(ratioY) > 1.0001) continue
    const clampedY = Math.max(-1, Math.min(1, ratioY))
    const alpha = Math.atan2(sinPhi, b)
    const s1 = Math.asin(clampedY)
    const s2 = (clampedY >= 0 ? Math.PI : -Math.PI) - s1
    const lonCand = wrapLon(anchor.lon - dLam * RAD)

    for (const s of [s1, s2]) {
      const phi0Raw = alpha - s
      const phi0Norm = Math.atan2(Math.sin(phi0Raw), Math.cos(phi0Raw))
      if (Math.abs(phi0Norm) > Math.PI / 2 + 1e-4) continue
      const latCand = clampLat(phi0Norm * RAD, PIN_MAX_LAT)
      const cand = { lat: latCand, lon: lonCand }
      const fwd = orthoForward(anchor, cand)
      if (fwd.z < -0.02) continue
      const dLat = cand.lat - fallback.lat
      const dLon = deltaLon(fallback.lon, cand.lon) * Math.max(0.15, Math.cos(fallback.lat * DEG))
      const errScreen = Math.hypot(fwd.x - nx, fwd.y - ny)
      const score = Math.hypot(dLat, dLon) + errScreen * 60
      if (score < bestScore) {
        bestScore = score
        best = cand
      }
    }
  }
  return best ?? fallback
}

export type DragSample = { t: number; lat: number; lon: number }

export function glideVelocity(samples: readonly DragSample[], releaseAt: number): { vLat: number; vEast: number } {
  if (samples.length < 2) return { vLat: 0, vEast: 0 }
  const last = samples[samples.length - 1]!
  if (releaseAt - last.t > PIN_GLIDE.maxStaleMs) return { vLat: 0, vEast: 0 }
  const cutoff = releaseAt - PIN_GLIDE.windowMs
  const window = samples.filter((s) => s.t >= cutoff)
  const first = window.length >= 2 ? window[0]! : samples[samples.length - 2]!
  const dt = Math.max(last.t - first.t, releaseAt - first.t)
  if (dt < 8) return { vLat: 0, vEast: 0 }
  const midLat = (first.lat + last.lat) / 2
  const cosLat = Math.max(Math.cos(PIN_MAX_LAT * DEG), Math.cos(midLat * DEG))
  return {
    vLat: (last.lat - first.lat) / dt,
    vEast: (deltaLon(first.lon, last.lon) * cosLat) / dt,
  }
}

export type GlideState = { lat: number; lon: number; vLat: number; vEast: number }

export function stepGlide(state: GlideState, dtMs: number): GlideState & { moving: boolean } {
  if (dtMs <= 0) {
    const speed = Math.hypot(state.vLat, state.vEast)
    return { ...state, moving: speed > PIN_GLIDE.stopDegPerMs }
  }
  const decay = Math.exp(-dtMs / PIN_GLIDE.tauMs)
  const integral = PIN_GLIDE.tauMs * (1 - decay)
  const nextLatRaw = state.lat + state.vLat * integral
  const clampedLat = clampLat(nextLatRaw, PIN_MAX_LAT)
  const hitPole = clampedLat !== nextLatRaw
  const midLat = (state.lat + clampedLat) / 2
  const cosLat = Math.max(Math.cos(PIN_MAX_LAT * DEG), Math.cos(midLat * DEG))
  const nextLon = wrapLon(state.lon + (state.vEast * integral) / cosLat)
  const vLat = hitPole ? 0 : state.vLat * decay
  const vEast = state.vEast * decay
  const moving = Math.hypot(vLat, vEast) > PIN_GLIDE.stopDegPerMs
  return {
    lat: clampedLat,
    lon: nextLon,
    vLat: moving ? vLat : 0,
    vEast: moving ? vEast : 0,
    moving,
  }
}
