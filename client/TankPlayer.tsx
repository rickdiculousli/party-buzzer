import './tank-phone.css'
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { TankFrameWeapon, TankInput } from '../shared/protocol.ts'
import { nextBowSequence } from './bow-control.ts'
import { NEXT_ONE, scoreless, WATCHING, waitingLine, watching } from './match-words.ts'
import { MatchResult } from './MatchResult.tsx'
import type { MinigamePlayerProps } from './minigames.tsx'
import { haptic, PATTERNS, tick } from './haptics.ts'
import { PlayerBar } from './PlayerBar.tsx'
import { useSideways } from './useSideways.ts'
import { reloadProgress, tankFelt, wheelTurns, type TankPlayerTank, type TankViewRotation } from './tank-control.ts'

const CRANK_SPOKES = [0, 60, 120, 180, 240, 300]

function Crank({ label, viewRotation, onAim }: { label: string; viewRotation: TankViewRotation; onAim: (angle: number) => void }) {
  const last = useRef<number | null>(null)
  const unwrapped = useRef(0)
  const [shown, setShown] = useState(0)
  const angleOf = (event: PointerEvent) => {
    const box = (event.currentTarget as Element).getBoundingClientRect()
    const viewportAngle = Math.atan2(event.clientY - (box.top + box.height / 2), event.clientX - (box.left + box.width / 2))
    return viewportAngle - viewRotation * Math.PI / 180
  }
  return (
    <div
      class="tank-wheel"
      aria-label={label}
      onPointerDown={(event) => {
        ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
        const angle = angleOf(event)
        last.current = angle
        unwrapped.current = angle
        setShown(angle)
        onAim(angle)
      }}
      onPointerMove={(event) => {
        if (last.current === null) return
        const next = angleOf(event)
        const before = unwrapped.current
        unwrapped.current += wheelTurns(last.current, next) * Math.PI * 2
        last.current = next
        if (Math.floor(before / (Math.PI / 2)) !== Math.floor(unwrapped.current / (Math.PI / 2))) tick(8)
        setShown(next)
        onAim(next)
      }}
      onPointerUp={() => { last.current = null }}
      onPointerCancel={() => { last.current = null }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <svg viewBox="-105 -105 210 210" aria-hidden="true">
        <g transform={`rotate(${shown * 180 / Math.PI})`}>
          <circle r="80" class="tank-wheel__rim" />
          {CRANK_SPOKES.map((deg) => (
            <line key={deg} x2={80 * Math.cos(deg * Math.PI / 180)} y2={80 * Math.sin(deg * Math.PI / 180)} class="tank-wheel__spoke" />
          ))}
          <circle r="14" class="tank-wheel__hub" />
          <circle cx="80" r="15" class="tank-wheel__knob" />
        </g>
      </svg>
      <span>{label}</span>
    </div>
  )
}

function HoldButton({ class: className, held = false, onHold, children }: {
  class: string
  held?: boolean
  onHold: (down: boolean) => void
  children: ComponentChildren
}) {
  const [down, setDown] = useState(held)
  const hold = (on: boolean) => {
    setDown(on)
    onHold(on)
  }
  return (
    <button
      class={down ? `${className} is-held` : className}
      onPointerDown={(event) => {
        ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
        hold(true)
      }}
      onPointerUp={() => hold(false)}
      onPointerCancel={() => hold(false)}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
    </button>
  )
}

function WeaponButton({ name, weapon, now, held, onHold }: {
  name: string
  weapon: TankFrameWeapon | undefined
  now: number
  held?: boolean
  onHold: (down: boolean) => void
}) {
  const progress = weapon ? reloadProgress(weapon, now) : 1
  const empty = !weapon || weapon.clip === 0
  return (
    <HoldButton class={empty ? 'tank-btn is-empty' : 'tank-btn'} held={held} onHold={onHold}>
      {progress < 1 && <span class="tank-btn__reload" aria-hidden="true" style={{ width: `${progress * 100}%` }} />}
      <span class="tank-btn__text">{name}</span>
      <span class="tank-btn__text">{weapon ? `${weapon.clip}/${weapon.size}` : '–'}</span>
    </HoldButton>
  )
}

export function TankPlayer({ state, playerId, connected, frame, now, send, pressed }: MinigamePlayerProps) {
  const session = state.minigame!
  const mine = frame?.matchId === session.matchId && frame.role === 'player' && frame.id === 'tank' ? frame : null
  const crew = session.crews?.find((c) => c.driver === playerId || c.gunner === playerId)
  const driver = !!crew && crew.driver === playerId
  const gunner = !!crew && crew.gunner === playerId
  const solo = driver && gunner
  const partner = crew && state.players.find((p) => p.id === (driver ? crew.gunner : crew.driver))?.name

  const lastTank = useRef<TankPlayerTank | null>(null)
  const felts = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => () => felts.current.forEach(clearTimeout), [])
  useEffect(() => {
    if (!connected) lastTank.current = null
    if (!connected || !mine) return
    const prev = lastTank.current
    lastTank.current = mine.tank
    if (!prev) return
    let at = 0
    for (const felt of tankFelt(prev, mine.tank)) {
      const play = () => (felt === 'tick' ? tick() : haptic(felt))
      if (at === 0) play()
      else {
        const timer = setTimeout(() => { felts.current.delete(timer); play() }, at)
        felts.current.add(timer)
      }
      at += (felt === 'tick' ? 10 : PATTERNS[felt].reduce<number>((sum, ms) => sum + ms, 0)) + 40
    }
  }, [connected, mine])

  const sendRef = useRef(send)
  sendRef.current = send
  const input = (value: TankInput) =>
    sendRef.current({ t: 'minigameInput', matchId: session.matchId, seq: nextBowSequence(localStorage), input: value })

  const viewRotation = useSideways()
  const held = useRef({ forward: false, back: false })
  const drive = (key: 'forward' | 'back', down: boolean) => {
    held.current[key] = down
    input({ kind: 'drive', dir: held.current.forward ? 1 : held.current.back ? -1 : 0 })
  }
  const trigger = (weapon: 'gun' | 'cannon', down: boolean) => input({ kind: 'trigger', weapon, down, at: now() })

  const respawn = mine?.tank.respawnAt ? Math.max(0, Math.ceil((mine.tank.respawnAt - now()) / 1000)) : null
  const role = solo ? 'Solo crew' : driver ? 'Driver' : 'Gunner'
  const spectator = watching(state, playerId, frame)
  const waiting = waitingLine(state, playerId, now())
  const landing = session.phase === 'playing' && !!session.endsAt && now() >= session.endsAt
  const status = spectator ? WATCHING : waiting ?? (landing ? 'Time' : respawn !== null ? `Respawning in ${respawn}` : role)
  const under = spectator ? NEXT_ONE
    : !crew ? 'Crews are drawn at the start'
    : `${partner && !solo ? `with ${partner} · ` : ''}${mine?.tank.hp ?? 100} HP`
  const rotationClass = viewRotation === 90 ? ' tank-phone--rotate-cw'
    : viewRotation === -90 ? ' tank-phone--rotate-ccw'
    : viewRotation === 180 ? ' tank-phone--rotate-half'
    : ''

  return (
    <main class={`tank-phone${rotationClass}`}>
      <PlayerBar state={state} playerId={playerId} connected={connected} score={mine?.tank.score ?? session.results?.find((r) => r.playerId === crew?.driver || r.playerId === crew?.gunner)?.points ?? 0} />
      {session.phase === 'results' ? <MatchResult state={state} playerId={playerId} frame={frame} headline={scoreless(state) ? 'Draw' : undefined} /> : <>
        <header class="bow-phone__instructions">
          <strong>{status}</strong>
          <span>{under}</span>
          {viewRotation !== 0 && waiting && <span class="tank-orientation-hint">Turn sideways · speaker end left</span>}
        </header>
        <div class={mine && session.phase === 'playing' && !mine.tank.dead ? 'tank-phone__roles is-active' : 'tank-phone__roles'}>
          {driver && (
            <section class="tank-role tank-role--driver">
              <Crank label="Point where you want to go" viewRotation={viewRotation} onAim={(angle) => input({ kind: 'hullAim', angle })} />
              <div class="tank-buttons">
                <HoldButton class="tank-btn" onHold={(down) => drive('forward', down)}><span class="tank-btn__text">Forward</span></HoldButton>
                <HoldButton class="tank-btn" onHold={(down) => drive('back', down)}><span class="tank-btn__text">Back</span></HoldButton>
              </div>
            </section>
          )}
          {gunner && (
            <section class={landing ? 'tank-role tank-role--gunner is-resting' : 'tank-role tank-role--gunner'}>
              {solo
                ? <div class="tank-turret-lock"><strong>Turret forward</strong><span>Aim by steering the hull</span></div>
                : <Crank label="Point where you want to fire" viewRotation={viewRotation} onAim={(angle) => input({ kind: 'turretAim', angle })} />}
              <div class="tank-buttons">
                <WeaponButton name="Gun" weapon={mine?.tank.gun} now={now()} held={pressed} onHold={(down) => trigger('gun', down)} />
                <WeaponButton name="Cannon" weapon={mine?.tank.cannon} now={now()} onHold={(down) => trigger('cannon', down)} />
              </div>
            </section>
          )}
        </div>
      </>}
    </main>
  )
}
