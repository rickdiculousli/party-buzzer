import './pin.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import {
  clampLat,
  decodePin,
  deltaLon,
  dragCenterForAnchor,
  encodePin,
  glideVelocity,
  orthoInverse,
  PIN_GLIDE,
  PIN_MAX_LAT,
  PIN_ZOOM,
  stepGlide,
  wrapLon,
  type DragSample,
  type PinCoord,
} from '../shared/pin.ts'
import type { Round } from '../shared/protocol.ts'
import { haptic } from './haptics.ts'
import { useAudio } from './audio/context.tsx'
import { useSecondsLeft } from './useSocket.ts'
import { cachedAtlas, drawPhoneGlobe, loadAtlas, type AtlasData } from './pin-atlas.ts'

const START_VIEW = { lat: 15, lon: -35, zoom: 1 }
const DRAFT_THROTTLE_MS = 150
const SLOW_FRAME_MS = 8
const DEG = Math.PI / 180

type Ptr = { x: number; y: number }

export function PinGlobe({ round, playerId, color, now, connected = true, paused, closed, still, onDraft, onLock }: {
  round: Round
  playerId: string
  color: string
  now: () => number
  connected?: boolean
  paused?: boolean
  closed: boolean
  still?: boolean
  onDraft: (value: number) => void
  onLock: (value: number) => void
}) {
  const audio = useAudio()
  const canvas = useRef<HTMLCanvasElement>(null)
  const mine = round.answers?.[playerId]
  const locked = mine !== undefined
  const initialSaved = mine !== undefined ? decodePin(mine) : null
  const [atlas110, setAtlas110] = useState<AtlasData | null>(() => cachedAtlas('110m') ?? null)
  const [atlas50, setAtlas50] = useState<AtlasData | null>(() => cachedAtlas('50m') ?? null)
  const [moved, setMoved] = useState(() => locked)
  const [uiView, setUiView] = useState(() => ({
    lat: initialSaved?.lat ?? START_VIEW.lat,
    lon: initialSaved?.lon ?? START_VIEW.lon,
    zoom: START_VIEW.zoom,
    gliding: false,
  }))

  const stateRef = useRef({
    lat: initialSaved?.lat ?? START_VIEW.lat,
    lon: initialSaved?.lon ?? START_VIEW.lon,
    zoom: START_VIEW.zoom,
    vLat: 0,
    vEast: 0,
    gliding: false,
    dragging: false,
    moved: locked,
    fineTooSlow: false,
    lastDraftAt: 0,
    lastDraftCode: 0,
    anchor: null as PinCoord | null,
    lastPt: null as Ptr | null,
    pointers: new Map<number, Ptr>(),
    pinchDist: 0,
    pinchMid: null as Ptr | null,
    samples: [] as DragSample[],
  })

  const callbacksRef = useRef({ onDraft, onLock, now, paused, closed, still, locked, round, color })
  callbacksRef.current = { onDraft, onLock, now, paused, closed, still, locked, round, color }

  const atlasRef = useRef({ atlas110, atlas50 })
  atlasRef.current = { atlas110, atlas50 }

  useEffect(() => {
    let alive = true
    if (!atlas110) {
      void loadAtlas('110m').then((d) => { if (alive) setAtlas110(d) }).catch(() => {})
    }
    if (!atlas50) {
      void loadAtlas('50m').then((d) => { if (alive) setAtlas50(d) }).catch(() => {})
    }
    return () => { alive = false }
  }, [atlas110, atlas50])

  const left = useSecondsLeft(round.closesAt ?? 0, now, !!paused || !!still)
  const expired = closed || (round.closesAt !== undefined && left === 0 && now() >= round.closesAt)
  const frozen = locked || expired || !!paused

  const drawNow = useRef<() => void>(() => {})

  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    const ctx = el.getContext('2d')
    if (!ctx) return
    let raf = 0
    let lastFrameAt = 0

    const isShut = () => {
      const cb = callbacksRef.current
      return cb.still || cb.locked || cb.paused || cb.closed || (cb.round.closesAt !== undefined && cb.now() >= cb.round.closesAt)
    }

    const resolvePinPaint = () => {
      el.style.color = callbacksRef.current.color
      return getComputedStyle(el).color || '#ffb454'
    }

    const syncUi = () => {
      const st = stateRef.current
      setUiView({
        lat: Math.round(st.lat * 1000) / 1000,
        lon: Math.round(st.lon * 1000) / 1000,
        zoom: Math.round(st.zoom * 100) / 100,
        gliding: st.gliding,
      })
    }

    const sendDraft = (force = false) => {
      const st = stateRef.current
      if (!st.moved || isShut()) return
      const t = performance.now()
      const code = encodePin(st.lat, st.lon)
      if (!force && (code === st.lastDraftCode || t - st.lastDraftAt < DRAFT_THROTTLE_MS)) return
      st.lastDraftAt = t
      st.lastDraftCode = code
      callbacksRef.current.onDraft(code)
    }

    const paint = () => {
      const st = stateRef.current
      const { atlas110: coarse, atlas50: fine } = atlasRef.current
      const moving = st.dragging || st.gliding
      const useFine = !!fine && (!moving ? true : st.zoom >= 2 && !st.fineTooSlow)
      const chosen = useFine ? fine : (coarse ?? fine)
      const t0 = performance.now()
      drawPhoneGlobe(ctx, el.width, el.height, chosen, {
        lat: st.lat,
        lon: st.lon,
        zoom: st.zoom,
        dragging: st.dragging,
        locked: callbacksRef.current.locked,
        pinColor: resolvePinPaint(),
      })
      const elapsed = performance.now() - t0
      if (useFine && moving && elapsed > SLOW_FRAME_MS) {
        st.fineTooSlow = true
      }
    }

    const stepLoop = (t: number) => {
      raf = 0
      const st = stateRef.current
      if (st.gliding && !isShut()) {
        const dt = lastFrameAt ? Math.min(64, Math.max(0, t - lastFrameAt)) : 16
        lastFrameAt = t
        const next = stepGlide(st, dt)
        st.lat = next.lat
        st.lon = next.lon
        st.vLat = next.vLat
        st.vEast = next.vEast
        st.gliding = next.moving
        sendDraft(!next.moving)
        syncUi()
      } else {
        st.gliding = false
        st.vLat = 0
        st.vEast = 0
      }
      paint()
      if (st.gliding && !isShut()) {
        raf = requestAnimationFrame(stepLoop)
      }
    }

    const schedule = () => {
      if (!raf) {
        lastFrameAt = performance.now()
        raf = requestAnimationFrame(stepLoop)
      }
    }

    drawNow.current = () => {
      paint()
      if (stateRef.current.gliding && !isShut()) schedule()
    }

    const fit = () => {
      const ratio = Math.min(2, devicePixelRatio || 1)
      el.width = Math.max(1, Math.round(el.clientWidth * ratio))
      el.height = Math.max(1, Math.round(el.clientHeight * ratio))
      paint()
    }

    const ro = new ResizeObserver(fit)
    ro.observe(el)
    fit()

    const localCoord = (e: PointerEvent | WheelEvent): Ptr => {
      const rect = el.getBoundingClientRect()
      return { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }

    const normCoord = (pt: Ptr): { nx: number; ny: number; R: number } => {
      const rect = el.getBoundingClientRect()
      const cx = rect.width / 2
      const cy = rect.height / 2
      const baseR = Math.min(rect.width, rect.height) * 0.46
      const R = Math.max(1, baseR * stateRef.current.zoom)
      return { nx: (pt.x - cx) / R, ny: (pt.y - cy) / R, R }
    }

    const markMoved = () => {
      const st = stateRef.current
      if (!st.moved) {
        st.moved = true
        setMoved(true)
      }
    }

    const pushSample = () => {
      const st = stateRef.current
      const t = performance.now()
      st.samples.push({ t, lat: st.lat, lon: st.lon })
      const cutoff = t - PIN_GLIDE.windowMs * 2
      while (st.samples.length > 2 && st.samples[0]!.t < cutoff) st.samples.shift()
    }

    const onDown = (e: PointerEvent) => {
      if (isShut()) return
      e.preventDefault()
      el.setPointerCapture?.(e.pointerId)
      const st = stateRef.current
      st.vLat = 0
      st.vEast = 0
      st.gliding = false
      st.samples = []
      const pt = localCoord(e)
      st.pointers.set(e.pointerId, pt)

      if (st.pointers.size === 1) {
        st.dragging = true
        st.lastPt = pt
        const { nx, ny } = normCoord(pt)
        st.anchor = orthoInverse(nx, ny, { lat: st.lat, lon: st.lon })
        pushSample()
      } else if (st.pointers.size === 2) {
        st.dragging = true
        st.anchor = null
        const [a, b] = [...st.pointers.values()]
        st.pinchDist = Math.max(1, Math.hypot(b!.x - a!.x, b!.y - a!.y))
        st.pinchMid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }
      }
      syncUi()
      paint()
    }

    const onMove = (e: PointerEvent) => {
      const st = stateRef.current
      if (!st.pointers.has(e.pointerId)) return
      if (isShut()) {
        st.dragging = false
        st.pointers.clear()
        paint()
        return
      }
      e.preventDefault()
      const pt = localCoord(e)
      st.pointers.set(e.pointerId, pt)

      if (st.pointers.size >= 2) {
        const [a, b] = [...st.pointers.values()]
        const dist = Math.max(1, Math.hypot(b!.x - a!.x, b!.y - a!.y))
        const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }
        if (st.pinchDist > 0) {
          const nextZoom = Math.max(PIN_ZOOM.min, Math.min(PIN_ZOOM.max, st.zoom * (dist / st.pinchDist)))
          if (Math.abs(nextZoom - st.zoom) > 1e-4) {
            st.zoom = nextZoom
            markMoved()
          }
        }
        if (st.pinchMid) {
          const rect = el.getBoundingClientRect()
          const baseR = Math.min(rect.width, rect.height) * 0.46
          const R = Math.max(1, baseR * st.zoom)
          const dx = mid.x - st.pinchMid.x
          const dy = mid.y - st.pinchMid.y
          if (Math.hypot(dx, dy) > 0.25) {
            const degPerPx = (180 / Math.PI) / R
            st.lat = clampLat(st.lat + dy * degPerPx, PIN_MAX_LAT)
            const cosLat = Math.max(0.18, Math.cos(st.lat * DEG))
            st.lon = wrapLon(st.lon - (dx * degPerPx) / cosLat)
            markMoved()
          }
        }
        st.pinchDist = dist
        st.pinchMid = mid
        sendDraft()
        syncUi()
        paint()
        return
      }

      const prevPt = st.lastPt
      st.lastPt = pt
      const { nx, ny, R } = normCoord(pt)
      const prevLat = st.lat
      const prevLon = st.lon
      const anchorCos = st.anchor ? Math.cos(st.anchor.lat * DEG) : 0
      const canAnchor = !!st.anchor && nx * nx + ny * ny < 0.96 && anchorCos > 0.05 && Math.abs(nx / anchorCos) < 0.985
      if (canAnchor && st.anchor) {
        const next = dragCenterForAnchor(st.anchor, nx, ny, { lat: st.lat, lon: st.lon })
        st.lat = next.lat
        st.lon = next.lon
        if (Math.abs(next.lat) >= PIN_MAX_LAT - 0.01) {
          st.anchor = orthoInverse(nx, ny, { lat: st.lat, lon: st.lon })
        }
      } else if (prevPt) {
        const dx = pt.x - prevPt.x
        const dy = pt.y - prevPt.y
        const degPerPx = (180 / Math.PI) / R
        st.lat = clampLat(st.lat + dy * degPerPx, PIN_MAX_LAT)
        const cosLat = Math.max(0.18, Math.cos(st.lat * DEG))
        st.lon = wrapLon(st.lon - (dx * degPerPx) / cosLat)
        st.anchor = orthoInverse(nx, ny, { lat: st.lat, lon: st.lon })
      }
      if (Math.abs(st.lat - prevLat) > 1e-4 || Math.abs(deltaLon(prevLon, st.lon)) > 1e-4) {
        markMoved()
        pushSample()
        sendDraft()
      }
      syncUi()
      paint()
    }

    const onUp = (e: PointerEvent) => {
      const st = stateRef.current
      if (!st.pointers.has(e.pointerId)) return
      st.pointers.delete(e.pointerId)

      if (st.pointers.size === 1) {
        const remaining = [...st.pointers.values()][0]!
        st.lastPt = remaining
        const { nx, ny } = normCoord(remaining)
        st.anchor = orthoInverse(nx, ny, { lat: st.lat, lon: st.lon })
        st.pinchDist = 0
        st.pinchMid = null
        st.samples = []
        pushSample()
        paint()
        return
      }

      if (st.pointers.size === 0) {
        st.dragging = false
        st.anchor = null
        st.lastPt = null
        st.pinchDist = 0
        st.pinchMid = null
        const vel = glideVelocity(st.samples, performance.now())
        st.samples = []
        const speed = Math.hypot(vel.vLat, vel.vEast)
        if (speed > PIN_GLIDE.stopDegPerMs && !isShut()) {
          st.vLat = vel.vLat
          st.vEast = vel.vEast
          st.gliding = true
          sendDraft(true)
          syncUi()
          schedule()
        } else {
          st.vLat = 0
          st.vEast = 0
          st.gliding = false
          sendDraft(true)
          syncUi()
          paint()
        }
      }
    }

    const onWheel = (e: WheelEvent) => {
      if (isShut()) return
      e.preventDefault()
      const st = stateRef.current
      const factor = Math.exp(-e.deltaY * 0.0022)
      const nextZoom = Math.max(PIN_ZOOM.min, Math.min(PIN_ZOOM.max, st.zoom * factor))
      if (Math.abs(nextZoom - st.zoom) > 1e-4) {
        st.zoom = nextZoom
        markMoved()
        sendDraft(true)
        syncUi()
        paint()
      }
    }

    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  useLayoutEffect(() => {
    const saved = mine !== undefined ? decodePin(mine) : null
    const st = stateRef.current
    if (saved) {
      st.lat = saved.lat
      st.lon = saved.lon
      st.vLat = 0
      st.vEast = 0
      st.gliding = false
      st.dragging = false
      st.moved = true
      setMoved(true)
      setUiView({ lat: saved.lat, lon: saved.lon, zoom: st.zoom, gliding: false })
    } else if (!st.moved) {
      st.lat = START_VIEW.lat
      st.lon = START_VIEW.lon
      st.zoom = START_VIEW.zoom
      st.vLat = 0
      st.vEast = 0
      st.gliding = false
      setUiView({ lat: START_VIEW.lat, lon: START_VIEW.lon, zoom: START_VIEW.zoom, gliding: false })
    }
    drawNow.current()
  }, [round.questionId, mine, atlas110, atlas50, locked, paused, expired, color])

  useEffect(() => {
    const st = stateRef.current
    if (!connected) {
      st.lastDraftCode = 0
      return
    }
    if (!st.moved || still || locked || paused || closed || (round.closesAt !== undefined && now() >= round.closesAt)) return
    const code = encodePin(st.lat, st.lon)
    if (code === st.lastDraftCode) return
    st.lastDraftAt = performance.now()
    st.lastDraftCode = code
    onDraft(code)
  }, [connected, paused])

  const lock = () => {
    const st = stateRef.current
    if (still || frozen || !st.moved || (round.closesAt !== undefined && now() >= round.closesAt)) {
      if (!still) {
        haptic('refuse')
        audio.play('phone-refuse')
      }
      return
    }
    st.vLat = 0
    st.vEast = 0
    st.gliding = false
    const code = encodePin(st.lat, st.lon)
    haptic('pick')
    audio.play('phone-press')
    onLock(code)
  }

  return (
    <div
      class={`pin-globe${locked ? ' is-locked' : ''}`}
      data-review-id="phone:pin"
      data-map-ready={atlas110 ? 'true' : undefined}
      data-map-50m={atlas50 ? 'true' : undefined}
      data-lat={uiView.lat.toFixed(3)}
      data-lon={uiView.lon.toFixed(3)}
      data-zoom={uiView.zoom.toFixed(2)}
      data-gliding={uiView.gliding ? 'true' : 'false'}
      data-moved={moved ? 'true' : 'false'}
    >
      <div class="pin-globe__wrap">
        <canvas ref={canvas} class="pin-globe__canvas" data-review-id="phone:globe" aria-label="Spin the globe to aim the centre pin" />
      </div>
      {locked ? (
        <p class="pin-globe__done" data-review-id="phone:pin-locked">Locked</p>
      ) : expired ? (
        <p class="pin-globe__done" data-review-id="phone:pin-locked">Time’s up</p>
      ) : (
        <button
          type="button"
          class={moved ? 'btn btn--major btn--primary pin-globe__lock' : 'btn btn--major pin-globe__lock'}
          data-review-id="phone:lock"
          aria-disabled={!moved}
          onClick={lock}
        >
          {moved ? 'Lock in' : 'Spin to aim'}
        </button>
      )}
    </div>
  )
}
