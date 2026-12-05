import { useEffect, useRef, useState } from 'preact/hooks'
import { aimDegrees, aimFromDrag, canBowShoot, drawTicks, hardStop, nextBowSequence } from './bow-control.ts'
import { haptic, tick } from './haptics.ts'
import type { MinigamePlayerProps } from './minigames.tsx'
import { PlayerBar } from './PlayerBar.tsx'

export function BowPlayer({ state, playerId, connected, frame, now, send, ack }: MinigamePlayerProps) {
  const session = state.minigame!
  const mine = frame?.matchId === session.matchId && frame.role === 'player' && frame.id === 'bow' ? frame : null
  const spectator = frame?.matchId === session.matchId && frame.role === 'spectator'
  const start = useRef<{ x: number; y: number } | null>(null)
  const [aim, setAim] = useState({ angle: 0, tension: 0 })
  const restAngle = useRef(0)
  const drawn = useRef(0)
  const fullDraw = useRef(true)
  const sideLimit = useRef(true)

  useEffect(() => {
    if (ack?.matchId === session.matchId && ack.status === 'refused') haptic('refuse')
  }, [ack])

  const update = (event: PointerEvent) => {
    if (!start.current) return
    const dx = event.clientX - start.current.x
    const dy = Math.max(0, event.clientY - start.current.y)
    const next = aimFromDrag(dx, dy)
    const ticks = Math.min(2, drawTicks(drawn.current, next.tension))
    drawn.current = next.tension
    for (let i = 0; i < ticks; i++) tick()
    const draw = hardStop(fullDraw.current, next.tension)
    const side = hardStop(sideLimit.current, next.tension >= 0.1 ? Math.abs(next.angle) : 0)
    fullDraw.current = draw.armed
    sideLimit.current = side.armed
    if (draw.hit || side.hit) haptic('stop')
    setAim(next)
    send({ t: 'minigameInput', matchId: session.matchId, seq: nextBowSequence(localStorage), input: { kind: 'aim', ...next } })
    return next
  }

  const release = (event: PointerEvent) => {
    if (!start.current) return
    const shot = update(event)!
    start.current = null
    send({ t: 'minigameInput', matchId: session.matchId, seq: nextBowSequence(localStorage), input: { kind: 'release', at: now() } })
    haptic('loose')
    restAngle.current = shot.angle
    setAim({ angle: shot.angle, tension: 0 })
  }

  const countdown = session.startsAt ? Math.max(0, Math.ceil((session.startsAt - now()) / 1000)) : 0
  const reloading = !!mine && now() < mine.player.reloadUntilMs
  const landing = session.phase === 'playing' && !!session.endsAt && now() >= session.endsAt
  const active = canBowShoot(session.phase, session.endsAt, now(), !!mine, reloading)
  const nockY = 255 + aim.tension * 190
  const shownAngle = restAngle.current + (aim.angle - restAngle.current) * Math.min(1, aim.tension / 0.1)

  return (
    <main class="bow-phone">
      <PlayerBar state={state} playerId={playerId} connected={connected} score={mine?.player.score ?? state.scores[playerId ?? ''] ?? 0} />
      <header class="bow-phone__instructions">
        <strong>{session.phase === 'countdown' ? `Starts in ${countdown}` : landing ? 'Finishing arrows' : session.phase === 'playing' ? 'Drag down and release' : session.phase === 'results' ? 'Match complete' : 'Waiting for host'}</strong>
        {(spectator || reloading) && <span>{spectator ? 'Spectating until the next match' : 'Reloading…'}</span>}
        {ack?.matchId === session.matchId && <small>{ack.status === 'accepted' ? 'Shot sent' : 'Shot refused'}</small>}
      </header>
      <div
        class={active ? 'bow-control is-active' : 'bow-control'}
        onPointerDown={(event) => {
          if (!active) return
          ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
          start.current = { x: event.clientX, y: event.clientY }
          drawn.current = 0
        }}
        onPointerMove={update}
        onPointerUp={release}
        onPointerCancel={() => { start.current = null; setAim((last) => ({ angle: last.angle, tension: 0 })) }}
      >
        <svg viewBox="0 0 400 600" aria-label="Bow control">
          <g transform={`rotate(${aimDegrees(shownAngle)} 200 203)`}>
            <path d="M 95 255 Q 200 150 305 255" class="bow-control__body" />
            <path d={`M 95 255 L 200 ${nockY} L 305 255`} class="bow-control__string" />
            <line x1="200" y1={nockY} x2="200" y2="120" class="bow-control__arrow" />
            <circle cx="200" cy={nockY} r="15" class="bow-control__touch-outer" />
            <circle cx="200" cy={nockY} r="7" class="bow-control__touch-inner" />
          </g>
        </svg>
      </div>
    </main>
  )
}
