import './bow3d-phone.css'
import { useEffect, useRef, useState } from 'preact/hooks'
import { BOW3D_LANES, chargeLaneIndex } from '../../shared/bow3d.ts'
import { haptic, tick } from '../haptics.ts'
import { NEXT_ONE, scoreless, WATCHING, waitingLine, watching } from '../match-words.ts'
import { MatchResult } from '../MatchResult.tsx'
import type { MinigamePlayerProps } from '../minigames.tsx'
import { PlayerBar } from '../PlayerBar.tsx'
import { colorForPlayer } from '../ui.ts'
import { sidewaysClass, useSideways } from '../useSideways.ts'
import {
  applyTrackpadDelta, canBow3dShoot, chargeForHoldMs, edgeScrollVelocity, laneHapticCrossed,
  pointerDeltaToLogical, pointerToPadCoords, stepEdgeScroll, type EdgeScroll,
} from './control.ts'

const AIM_SEND_MS = 33
const TRIG_R = 76
const TRIG_CIRC = 2 * Math.PI * TRIG_R
const IDLE_SCROLL: EdgeScroll = { vx: 0, vy: 0, active: false, angleDeg: 0, edges: { left: false, right: false, top: false, bottom: false } }

export function Bow3dPlayer({ state, playerId, connected, frame, now, send, ack }: MinigamePlayerProps) {
  const session = state.minigame!
  const mine = frame?.matchId === session.matchId && frame.role === 'player' && frame.id === 'bow3d' ? frame : null
  const spectator = watching(state, playerId, frame)
  const rotation = useSideways()

  const padRef = useRef<HTMLDivElement>(null)
  const aimPtrRef = useRef<number | null>(null)
  const lastClientRef = useRef<{ x: number; y: number; t: number } | null>(null)
  const padPosRef = useRef<{ u: number; v: number }>({ u: 0.5, v: 0.5 })
  const scrollRef = useRef<EdgeScroll>(IDLE_SCROLL)

  const firePtrRef = useRef<number | null>(null)
  const drawingRef = useRef(false)
  const chargeStartRef = useRef(0)
  const localReloadUntilRef = useRef(0)
  const chargeRef = useRef(0)

  const aimRef = useRef({ u: 0.5, v: 0.45 })
  const aimSentAt = useRef(0)
  const flushTimerRef = useRef(0)
  const seqRef = useRef(1)
  const rafRef = useRef(0)
  const lastFrameRef = useRef(0)
  const tally = useRef<{ hits: number; misses: number; score: number } | null>(null)

  const [hud, setHud] = useState<{
    u: number
    v: number
    charge: number
    drawing: boolean
    readyToCharge: boolean
    aiming: boolean
    scroll: EdgeScroll
    thumbU: number
    thumbV: number
  }>({
    u: 0.5,
    v: 0.45,
    charge: 0,
    drawing: false,
    readyToCharge: false,
    aiming: false,
    scroll: IDLE_SCROLL,
    thumbU: 0.5,
    thumbV: 0.5,
  })
  const [ripple, setRipple] = useState(0)
  const [verdict, setVerdict] = useState<{ n: number; text: string; hit: boolean } | null>(null)
  const [, setEndedTick] = useState(0)

  const isShootOpen = () => canBow3dShoot(session.phase, session.endsAt, now(), !spectator)
  const isControlLive = () => (session.phase === 'countdown' || isShootOpen()) && !spectator
  const landing = session.phase === 'playing' && !!session.endsAt && now() >= session.endsAt

  const sendAimNow = (holding: boolean) => {
    window.clearTimeout(flushTimerRef.current)
    flushTimerRef.current = 0
    aimSentAt.current = performance.now()
    send({ t: 'minigameInput', matchId: session.matchId, seq: 0, input: { kind: 'aim', u: aimRef.current.u, v: aimRef.current.v, holding } })
  }

  const sendAim = (holding: boolean, force = false) => {
    const t = performance.now()
    const elapsed = t - aimSentAt.current
    if (force || elapsed >= AIM_SEND_MS) {
      sendAimNow(holding)
      return
    }
    if (!flushTimerRef.current) {
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = 0
        sendAimNow(drawingRef.current)
      }, Math.max(4, AIM_SEND_MS - elapsed))
    }
  }

  const syncHud = () => {
    const t = performance.now()
    setHud({
      u: aimRef.current.u,
      v: aimRef.current.v,
      charge: chargeRef.current,
      drawing: drawingRef.current,
      readyToCharge: drawingRef.current && t >= chargeStartRef.current,
      aiming: aimPtrRef.current !== null,
      scroll: scrollRef.current,
      thumbU: padPosRef.current.u,
      thumbV: padPosRef.current.v,
    })
  }

  const stopLoop = () => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    lastFrameRef.current = 0
  }

  const ensureLoop = () => {
    if (rafRef.current) return
    lastFrameRef.current = performance.now()
    const step = (t: number) => {
      const activeAim = aimPtrRef.current !== null && scrollRef.current.active
      const activeDraw = drawingRef.current
      if (!activeAim && !activeDraw) {
        rafRef.current = 0
        lastFrameRef.current = 0
        return
      }
      const dtSec = Math.min(0.05, Math.max(0.001, (t - lastFrameRef.current) / 1000))
      lastFrameRef.current = t
      let aimChanged = false
      if (activeAim) {
        const nextAim = stepEdgeScroll(aimRef.current, scrollRef.current, dtSec)
        if (nextAim.u !== aimRef.current.u || nextAim.v !== aimRef.current.v) {
          aimRef.current = nextAim
          aimChanged = true
        }
      }
      if (activeDraw) {
        const nextCharge = chargeForHoldMs(t - chargeStartRef.current)
        const feedback = laneHapticCrossed(chargeRef.current, nextCharge)
        chargeRef.current = nextCharge
        if (feedback === 'stop') haptic('stop')
        else if (feedback === 'tick') tick(10)
      }
      if (aimChanged) sendAim(drawingRef.current)
      syncHud()
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
  }

  useEffect(() => {
    if (ack?.matchId === session.matchId && ack.status === 'refused') haptic('refuse')
  }, [ack])

  useEffect(() => () => {
    stopLoop()
    window.clearTimeout(flushTimerRef.current)
  }, [])

  useEffect(() => {
    if (session.phase !== 'playing' || !session.endsAt) return
    const rem = session.endsAt - now()
    if (rem <= 0) return
    const timer = window.setTimeout(() => setEndedTick((n) => n + 1), rem + 20)
    return () => window.clearTimeout(timer)
  }, [session.phase, session.endsAt])

  useEffect(() => {
    if (session.phase === 'results') {
      aimPtrRef.current = null
      firePtrRef.current = null
      lastClientRef.current = null
      scrollRef.current = IDLE_SCROLL
      drawingRef.current = false
      chargeStartRef.current = 0
      chargeRef.current = 0
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = 0
      stopLoop()
      syncHud()
      return
    }
    if (session.phase === 'playing' && drawingRef.current) {
      const waitMs = mine ? Math.max(0, mine.player.reloadUntilMs - now()) : 0
      chargeStartRef.current = Math.min(chargeStartRef.current, performance.now() + waitMs)
      sendAim(true, true)
      ensureLoop()
    }
  }, [session.phase])

  useEffect(() => {
    const resetAll = () => {
      let changed = false
      if (aimPtrRef.current !== null) {
        aimPtrRef.current = null
        lastClientRef.current = null
        scrollRef.current = IDLE_SCROLL
        changed = true
      }
      if (drawingRef.current) {
        firePtrRef.current = null
        drawingRef.current = false
        chargeStartRef.current = 0
        chargeRef.current = 0
        sendAim(false, true)
        changed = true
      }
      if (changed) {
        stopLoop()
        syncHud()
      }
    }
    window.addEventListener('blur', resetAll)
    return () => window.removeEventListener('blur', resetAll)
  }, [])

  useEffect(() => {
    if (!connected) tally.current = null
    if (!connected || !mine) return
    const { hits, misses, score } = mine.player
    const last = tally.current
    tally.current = { hits, misses, score }
    if (!last) return
    if (hits > last.hits) {
      setVerdict((v) => ({ n: (v?.n ?? 0) + 1, text: `+${score - last.score}`, hit: true }))
      haptic('award')
    } else if (misses > last.misses) {
      setVerdict((v) => ({ n: (v?.n ?? 0) + 1, text: 'Miss', hit: false }))
      tick(12)
    }
  }, [connected, mine?.player.hits, mine?.player.misses])

  useEffect(() => {
    if (!verdict) return
    const t = setTimeout(() => setVerdict(null), 950)
    return () => clearTimeout(t)
  }, [verdict?.n])

  const color = colorForPlayer(state, playerId ?? '')
  const score = mine?.player.score ?? session.results?.find((r) => r.playerId === playerId)?.points ?? 0

  if (session.phase === 'results') {
    return (
      <main class="bow-phone" style={{ '--bow-color': color }}>
        <PlayerBar state={state} playerId={playerId} connected={connected} score={score} />
        <MatchResult state={state} playerId={playerId} frame={frame} headline={scoreless(state) ? 'No hits' : undefined} />
      </main>
    )
  }

  const wait = spectator ? WATCHING : waitingLine(state, playerId, now())
  const laneIdx = hud.readyToCharge ? chargeLaneIndex(hud.charge) : -1

  const updateScrollFromClient = (clientX: number, clientY: number) => {
    const box = padRef.current?.getBoundingClientRect()
    if (!box) return
    const padPos = pointerToPadCoords(clientX, clientY, box, rotation)
    padPosRef.current = padPos
    scrollRef.current = edgeScrollVelocity(padPos.u, padPos.v)
  }

  const onPadDown = (event: PointerEvent) => {
    if (!isControlLive() || aimPtrRef.current !== null) return
    try {
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    } catch {
    }
    aimPtrRef.current = event.pointerId
    lastClientRef.current = { x: event.clientX, y: event.clientY, t: performance.now() }
    updateScrollFromClient(event.clientX, event.clientY)
    sendAim(drawingRef.current, true)
    syncHud()
    if (scrollRef.current.active) ensureLoop()
  }

  const onPadMove = (event: PointerEvent) => {
    if (aimPtrRef.current !== event.pointerId) return
    const box = padRef.current?.getBoundingClientRect()
    if (!box) return
    const t = performance.now()
    const prev = lastClientRef.current
    lastClientRef.current = { x: event.clientX, y: event.clientY, t }
    if (prev) {
      const { du, dv } = pointerDeltaToLogical(event.clientX - prev.x, event.clientY - prev.y, box, rotation)
      aimRef.current = applyTrackpadDelta(aimRef.current, du, dv, t - prev.t)
    }
    updateScrollFromClient(event.clientX, event.clientY)
    sendAim(drawingRef.current)
    syncHud()
    if (scrollRef.current.active) ensureLoop()
  }

  const endPad = (event: PointerEvent) => {
    if (aimPtrRef.current !== event.pointerId) return
    aimPtrRef.current = null
    lastClientRef.current = null
    scrollRef.current = IDLE_SCROLL
    sendAim(drawingRef.current, true)
    syncHud()
  }

  const onFireDown = (event: PointerEvent) => {
    if (!isControlLive() || firePtrRef.current !== null) return
    try {
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    } catch {
    }
    const t = performance.now()
    const startDelay = session.phase === 'countdown' && session.startsAt ? Math.max(0, session.startsAt - now()) : 0
    const localReloadDelay = Math.max(0, localReloadUntilRef.current - t)
    const serverReloadDelay = mine ? Math.max(0, mine.player.reloadUntilMs - now()) : 0
    firePtrRef.current = event.pointerId
    drawingRef.current = true
    chargeStartRef.current = t + Math.max(startDelay, localReloadDelay, serverReloadDelay)
    chargeRef.current = 0
    tick(6)
    sendAim(true, true)
    syncHud()
    ensureLoop()
  }

  const cancelFire = (event: PointerEvent) => {
    if (firePtrRef.current !== event.pointerId) return
    firePtrRef.current = null
    drawingRef.current = false
    chargeStartRef.current = 0
    chargeRef.current = 0
    sendAim(false, true)
    syncHud()
  }

  const onFireUp = (event: PointerEvent) => {
    if (firePtrRef.current !== event.pointerId) return
    const t = performance.now()
    const ready = t >= chargeStartRef.current
    const charge = chargeForHoldMs(t - chargeStartRef.current)
    firePtrRef.current = null
    drawingRef.current = false
    chargeStartRef.current = 0
    chargeRef.current = 0
    syncHud()
    if (!isShootOpen() || !ready) {
      sendAim(false, true)
      return
    }
    const reloadMs = Math.max(0, session.options.reloadMs ?? 250)
    localReloadUntilRef.current = t + reloadMs
    const seq = seqRef.current++
    send({ t: 'minigameInput', matchId: session.matchId, seq, input: { kind: 'release', u: aimRef.current.u, v: aimRef.current.v, charge, at: now() } })
    haptic('loose')
    setRipple((r) => r + 1)
  }

  const rxPct = hud.u * 100
  const ryPct = hud.v * 100
  const chevXPct = Math.max(9, Math.min(91, hud.thumbU * 100))
  const chevYPct = Math.max(12, Math.min(88, hud.thumbV * 100))
  const dash = TRIG_CIRC * Math.max(0.05, hud.charge)

  return (
    <main class={`bow3d-phone ${sidewaysClass(rotation)}`} style={{ '--bow-color': color }}>
      <header class="bow3d-phone__head">
        <PlayerBar state={state} playerId={playerId} connected={connected} score={score} />
      </header>
      <div class="bow3d-phone__wrap">
        {spectator ? (
          <p class="match-phone__wait">{NEXT_ONE}</p>
        ) : (
          <div class="bow3d-deck" onContextMenu={(e) => e.preventDefault()}>
            <div
              ref={padRef}
              class={[
                'bow3d-trackpad',
                hud.aiming ? 'is-aiming' : '',
                hud.scroll.edges.left ? 'is-edge-left' : '',
                hud.scroll.edges.right ? 'is-edge-right' : '',
                hud.scroll.edges.top ? 'is-edge-top' : '',
                hud.scroll.edges.bottom ? 'is-edge-bottom' : '',
              ].filter(Boolean).join(' ')}
              data-autoscroll={hud.scroll.active ? 'true' : 'false'}
              data-scroll-angle={hud.scroll.active ? Math.round(hud.scroll.angleDeg) : ''}
              aria-label="Aim trackpad"
              onPointerDown={onPadDown}
              onPointerMove={onPadMove}
              onPointerUp={endPad}
              onPointerCancel={endPad}
              onLostPointerCapture={endPad}
            >
              <svg class="bow3d-trackpad__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
                <line x1={500} y1={40} x2={500} y2={560} class="bow3d-pad__axis" />
                <line x1={50} y1={300} x2={950} y2={300} class="bow3d-pad__axis" />
                <rect x={90} y={54} width={820} height={492} rx={14} class="bow3d-trackpad__inner" />
              </svg>
              <span
                class={hud.drawing ? 'bow3d-pad__reticle-outer is-drawing' : 'bow3d-pad__reticle-outer'}
                style={{ left: `${rxPct}%`, top: `${ryPct}%` }}
                aria-hidden="true"
              >
                <span class="bow3d-pad__reticle-dot" />
              </span>
              {hud.scroll.active && (
                <svg
                  class="bow3d-chevrons"
                  viewBox="-34 -22 68 44"
                  style={{ left: `${chevXPct}%`, top: `${chevYPct}%`, transform: `translate(-50%, -50%) rotate(${hud.scroll.angleDeg}deg)` }}
                  aria-hidden="true"
                >
                  <polyline points="-22,-15 -8,0 -22,15" class="bow3d-chev bow3d-chev--1" />
                  <polyline points="-9,-15 5,0 -9,15" class="bow3d-chev bow3d-chev--2" />
                  <polyline points="4,-15 18,0 4,15" class="bow3d-chev bow3d-chev--3" />
                </svg>
              )}
              {!hud.aiming && !hud.drawing && (
                <p class="bow3d-pad__hint">
                  {wait ?? (landing ? 'Last arrows flying' : <><strong>Slide</strong> to aim · hold edge to pan</>)}
                </p>
              )}
              {verdict && (
                <span key={verdict.n} class={verdict.hit ? 'bow3d-pad__verdict fx-pop' : 'bow3d-pad__verdict is-miss fx-pop'}>
                  {verdict.text}
                </span>
              )}
            </div>

            <div
              class={hud.drawing ? 'bow3d-trigger is-drawing' : 'bow3d-trigger'}
              data-drawing={hud.drawing ? 'true' : 'false'}
              aria-label="Hold to draw and release to fire"
              onPointerDown={onFireDown}
              onPointerUp={onFireUp}
              onPointerCancel={cancelFire}
              onLostPointerCapture={cancelFire}
            >
              <svg class="bow3d-trigger__svg" viewBox="0 0 200 200" aria-hidden="true">
                <circle cx={100} cy={100} r={TRIG_R} class="bow3d-trigger__track" />
                {hud.drawing && hud.charge > 0.01 && (
                  <circle
                    cx={100}
                    cy={100}
                    r={TRIG_R}
                    class="bow3d-trigger__arc"
                    stroke-dasharray={`${dash} ${TRIG_CIRC}`}
                    transform="rotate(-90 100 100)"
                  />
                )}
                {ripple > 0 && (
                  <g key={ripple} transform="translate(100 100)">
                    <circle r={42} class="bow3d-pad__ripple" />
                  </g>
                )}
              </svg>
              <div class="bow3d-trigger__copy">
                <span class="bow3d-trigger__label">{hud.drawing ? (session.phase === 'countdown' ? 'WAIT' : 'RELEASE') : 'DRAW'}</span>
                <span class="bow3d-trigger__sub">{hud.drawing ? (hud.readyToCharge ? BOW3D_LANES[Math.max(0, laneIdx)].label : session.phase === 'countdown' ? 'READY' : 'NOCK') : 'HOLD'}</span>
              </div>
              <div class="bow3d-trigger__lanes" aria-hidden="true">
                {[...BOW3D_LANES].reverse().map((lane) => (
                  <span key={lane.lane} class={laneIdx === lane.lane ? 'bow3d-pad__step is-lit' : 'bow3d-pad__step'}>
                    {lane.label}<strong>{lane.points.bull}</strong>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
