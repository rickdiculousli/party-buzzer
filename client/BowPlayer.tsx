import './bow-phone.css'
import { matchCardOf } from '../shared/wall.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { aimFromDrag, bowSlot, canBowShoot, drawTicks, fullDrawPx, hardStop, looses, MIN_DRAW, nextBowSequence, SNAP_MS, springBack } from './bow-control.ts'
import { bowShape } from './bow-shape.ts'
import { reduced } from './fx.tsx'
import { haptic, tick } from './haptics.ts'
import { NEXT_ONE, scoreless, WATCHING, waitingLine, watching } from './match-words.ts'
import { MatchResult } from './MatchResult.tsx'
import type { MinigamePlayerProps } from './minigames.tsx'
import { PlayerBar } from './PlayerBar.tsx'
import { matchEyebrow, TitleSheet } from './TitlePhone.tsx'
import { colorForPlayer } from './ui.ts'

const AIM_HOLD_MS = 100
const AIM_SEND_MS = 33

type Point = { x: number; y: number }

function Arrow({ nock, head, class: cls }: { nock: Point; head: Point; class: string }) {
  const long = Math.hypot(head.x - nock.x, head.y - nock.y) || 1
  const u = { x: (head.x - nock.x) / long, y: (head.y - nock.y) / long }
  const back = { x: head.x - u.x * 18, y: head.y - u.y * 18 }
  const barb = (side: number) => `${back.x - u.y * 8 * side},${back.y + u.x * 8 * side}`
  return (
    <g class={cls}>
      <line x1={nock.x} y1={nock.y} x2={back.x} y2={back.y} />
      <polygon points={`${head.x},${head.y} ${barb(1)} ${barb(-1)}`} />
    </g>
  )
}

export function BowPlayer({ state, playerId, connected, frame, now, send, ack }: MinigamePlayerProps) {
  const session = state.minigame!
  const mine = frame?.matchId === session.matchId && frame.role === 'player' && frame.id === 'bow' ? frame : null
  const spectator = watching(state, playerId, frame)
  const start = useRef<{ x: number; y: number } | null>(null)
  const [aim, setAim] = useState({ angle: 0, tension: 0 })
  const restAngle = useRef(0)
  const drawn = useRef(0)
  const fullDraw = useRef(true)
  const sideLimit = useRef(true)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [recoil, setRecoil] = useState<{ tension: number; snap: boolean; ms: number } | null>(null)
  const raf = useRef(0)
  const [flight, setFlight] = useState<{ n: number; nock: Point; head: Point; by: Point } | null>(null)
  const tally = useRef<{ hits: number; misses: number; score: number } | null>(null)
  const [verdict, setVerdict] = useState<{ n: number; text: string; hit: boolean; short?: boolean; shot?: number } | null>(null)
  const [spent, setSpent] = useState(0)
  const loosed = useRef(0)
  const landed = useRef(0)
  const eased = useRef({ angle: 0, tension: 1 })
  const aimSentAt = useRef(0)

  useEffect(() => {
    if (ack?.matchId === session.matchId && ack.status === 'refused') haptic('refuse')
  }, [ack])

  useLayoutEffect(() => {
    if (!box) return
    const measure = () => setSize({ w: box.clientWidth, h: box.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [box])

  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  useEffect(() => {
    if (!connected) tally.current = null
    if (!connected || !mine) return
    const { hits, misses, score } = mine.player
    const last = tally.current
    tally.current = { hits, misses, score }
    if (!last) return
    landed.current = hits < last.hits || misses < last.misses ? loosed.current : landed.current + hits - last.hits + misses - last.misses
    const shot = landed.current
    if (hits > last.hits) {
      setVerdict((v) => ({ n: (v?.n ?? 0) + 1, text: `+${score - last.score}`, hit: true, shot }))
      haptic('award')
    } else if (misses > last.misses) {
      setVerdict((v) => ({ n: (v?.n ?? 0) + 1, text: 'Miss', hit: false, shot }))
      tick(12)
    }
  }, [connected, mine?.player.hits, mine?.player.misses])

  useEffect(() => {
    if (!verdict?.text) return
    const timer = setTimeout(() => {
      setVerdict((v) => v && { ...v, text: '' })
      setSpent((s) => verdict.shot !== undefined && s <= verdict.shot ? 0 : s)
    }, 1100)
    return () => clearTimeout(timer)
  }, [verdict?.n])

  useEffect(() => {
    if (!spent) return
    const timer = setTimeout(() => {
      landed.current = Math.max(landed.current, spent)
      setSpent(0)
    }, 3000)
    return () => clearTimeout(timer)
  }, [spent])

  const full = fullDrawPx(size.w)
  const span = Math.min(110, size.w * 0.29)
  const rest = { x: size.w / 2, y: Math.min(Math.max(size.h * 0.34, full + span * 0.67 + 16), size.h - full - 44) }
  const blend = (to: { angle: number; tension: number }) =>
    restAngle.current + (to.angle - restAngle.current) * Math.min(1, to.tension / 0.1)

  const settle = (from: number, snap: boolean) => {
    cancelAnimationFrame(raf.current)
    if (reduced() || from <= 0) return setRecoil(null)
    const begin = performance.now()
    const step = () => {
      const ms = performance.now() - begin
      const tension = springBack(from, ms, snap)
      setRecoil(tension === null ? null : { tension, snap, ms })
      if (tension !== null) raf.current = requestAnimationFrame(step)
    }
    step()
  }

  const sendAim = (next: { angle: number; tension: number }, force = false) => {
    const t = performance.now()
    if (!force && t - aimSentAt.current < AIM_SEND_MS) return
    aimSentAt.current = t
    send({ t: 'minigameInput', matchId: session.matchId, seq: 0, input: { kind: 'aim', ...next } })
  }

  const update = (event: PointerEvent, force = false) => {
    if (!start.current) return
    const dx = event.clientX - start.current.x
    const dy = Math.max(0, event.clientY - start.current.y)
    const next = aimFromDrag(dx, dy, full)
    const ticks = Math.min(2, drawTicks(drawn.current, next.tension))
    drawn.current = next.tension
    for (let i = 0; i < ticks; i++) tick()
    const draw = hardStop(fullDraw.current, next.tension)
    const side = hardStop(sideLimit.current, next.tension >= 0.1 ? Math.abs(next.angle) : 0)
    fullDraw.current = draw.armed
    sideLimit.current = side.armed
    if (draw.hit || side.hit) haptic('stop')
    setAim(next)
    sendAim(next, force)
    return next
  }

  const letGo = (last: { angle: number; tension: number }) => {
    start.current = null
    const angle = blend(last)
    eased.current = { angle, tension: Math.max(last.tension, 0.001) }
    restAngle.current = 0
    sendAim({ angle, tension: 0 }, true)
    setAim({ angle: 0, tension: 0 })
    settle(last.tension, false)
  }

  const release = (event: PointerEvent) => {
    if (!start.current) return
    const shot = update(event, true)!
    const armed = canBowShoot(session.phase, session.endsAt, now(), !!mine) && now() >= mine!.player.reloadUntilMs
    if (!armed) return letGo(shot)
    if (!looses(shot.tension)) {
      letGo(shot)
      tick(6)
      if (shot.tension >= 0.05) setVerdict((v) => ({ n: (v?.n ?? 0) + 1, text: 'Draw further back', hit: false, short: true }))
      return
    }
    start.current = null
    send({ t: 'minigameInput', matchId: session.matchId, seq: nextBowSequence(localStorage), input: { kind: 'release', at: now() } })
    haptic('loose')
    const angle = blend(shot)
    eased.current = { angle, tension: Math.max(shot.tension, 0.001) }
    restAngle.current = 0
    setAim({ angle: 0, tension: 0 })
    setSpent(++loosed.current)
    if (!reduced()) {
      const { nock, head } = bowShape(rest, { angle, tension: shot.tension }, span, full)
      const reach = 700 / Math.hypot(head.x - nock.x, head.y - nock.y)
      setFlight((f) => ({ n: (f?.n ?? 0) + 1, nock, head, by: { x: (head.x - nock.x) * reach, y: (head.y - nock.y) * reach } }))
    }
    settle(shot.tension, true)
  }

  const reloading = !!mine && now() < mine.player.reloadUntilMs
  const landing = session.phase === 'playing' && !!session.endsAt && now() >= session.endsAt
  const open = canBowShoot(session.phase, session.endsAt, now(), !!mine)
  const shownAngle = !recoil ? blend(aim) : eased.current.angle * (recoil.snap ? Math.min(1, (SNAP_MS - recoil.ms) / (SNAP_MS - AIM_HOLD_MS)) : recoil.tension / eased.current.tension)
  const tension = recoil?.tension ?? aim.tension
  const shape = bowShape(rest, { angle: shownAngle, tension }, span, full)
  const nocked = open ? !reloading && !recoil?.snap && !spent : !landing
  const slot = !spectator && session.phase !== 'results' ? bowSlot(session.participants, playerId) : null

  const bar = <PlayerBar state={state} playerId={playerId} connected={connected} score={mine?.player.score ?? session.results?.find((r) => r.playerId === playerId)?.points ?? 0} />
  if (session.phase === 'results') return (
    <main class="bow-phone" style={{ '--bow-color': colorForPlayer(state, playerId ?? '') }}>
      {bar}
      <MatchResult state={state} playerId={playerId} frame={frame} headline={scoreless(state) ? 'No hits' : undefined} />
    </main>
  )

  const card = matchCardOf(state)
  return (
    <main class="player match-phone" style={{ '--bow-color': colorForPlayer(state, playerId ?? '') }}>
      {bar}
      <TitleSheet
        eyebrow={matchEyebrow(card)}
        title={card?.title ?? 'Bow'}
        line={spectator ? WATCHING : waitingLine(state, playerId, now()) ?? (landing ? 'Last arrows landing' : 'Draw back and let go')}
        stakes={session.stakes ?? card?.stakes}
      />
      {spectator ? <div class="match-phone__panel"><p class="match-phone__wait">{NEXT_ONE}</p></div> : <div class="match-phone__panel bow-panel">
        <span class="plunger__plate">
          <span class="plunger__why" style={{ '--len': Math.max(24, (slot?.length ?? 0) + 12) }}>{slot ? <><i class="bow-phone__swatch" aria-hidden="true" />Your bow: {slot}</> : '\u00a0'}</span>
        </span>
        <div
          ref={setBox}
          class={open ? 'bow-control is-active' : 'bow-control'}
          onPointerDown={(event) => {
            if (!open) return
            ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
            start.current = { x: event.clientX, y: event.clientY }
            drawn.current = 0
            cancelAnimationFrame(raf.current)
            setRecoil(null)
            setSpent(0)
          }}
          onPointerMove={(e) => update(e)}
          onPointerUp={release}
          onPointerCancel={() => { if (start.current) letGo(aim) }}
        >
          {verdict?.text && <span key={verdict.n} class={verdict.short ? 'bow-phone__verdict fx-pop is-short' : verdict.hit ? 'bow-phone__verdict fx-pop' : 'bow-phone__verdict fx-pop is-miss'}>{verdict.text}</span>}
          {size.w > 0 && (
            <svg aria-label="Bow control">
              <path d={shape.body} class="bow-control__limbs" />
              <path d={shape.string} class="bow-control__string" />
              {nocked && (
                <Arrow
                  nock={shape.nock}
                  head={shape.head}
                  class={tension < MIN_DRAW ? 'bow-control__arrow is-dim' : aim.tension >= 1 ? 'bow-control__arrow is-full' : 'bow-control__arrow'}
                />
              )}
              {flight && (
                <g key={flight.n} class="bow-control__flight" style={{ '--fly-x': `${flight.by.x}px`, '--fly-y': `${flight.by.y}px` }}>
                  <g class="bow-control__flight-fade">
                    <Arrow nock={flight.nock} head={flight.head} class="bow-control__arrow" />
                  </g>
                </g>
              )}
              <circle cx={shape.nock.x} cy={shape.nock.y} r="28" class="bow-control__ring" />
            </svg>
          )}
        </div>
      </div>}
      {verdict?.hit && <div key={verdict.n} class="bow-phone__wash" />}
    </main>
  )
}
