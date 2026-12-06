import './tank-board.css'
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { MinigameFrame, State, TankCrew, TankFrameTank } from '../shared/protocol.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { MatchClock, MatchCount, lastSecond } from './MatchClock.tsx'
import { matchFrame } from './minigame-info.ts'
import { nearestAngleDegrees } from './tank-control.ts'
import { aimReach, coverOutline, crewStandings, lineSkip, SAND_GRAIN, shownScore, STAMP_CLEAR, STAMP_FLIP_Y, tankLeaders } from './tank-board.ts'
import { Burst, reduced, useDelta } from './fx.tsx'
import { colorForPlayer, playerName } from './ui.ts'

type TankBoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'tank' }>
type Angles = { hull: number; turret: number; heading?: number }
type Point = { x: number; y: number }
type Shot = TankBoardFrame['projectiles'][number]
type Trail = { tip: Point; angle: number }
type FxKind = 'flash' | 'pool' | 'core' | 'spark' | 'scorch' | 'sparks' | 'puff' | 'wreck' | 'ring' | 'stamp' | 'arc'
type Fx = { id: number; kind: FxKind; x: number; y: number; r: number; angle: number; at: number; still: boolean; by?: string; small?: boolean }
type Streak = { id: number; crew: string; from: Point; to: Point; skip: number; points: number; landed: boolean }

const AIM_DASHES = [0, 1, 2, 3, 4, 5, 6, 7]
const BARREL_TIP = 36
const MOTION_MS = { stamp: 900, ring: 500, pool: 600, scorch: 5000, glow: 150, arc: 300 }
const SLACK_MS = 50
const POOL_REACH = 150
const HIT_REACH = 30
const APRON = 24
const AIM_START = 44
const AIM_END = 56 + (AIM_DASHES.length - 1) * 25
const SCORCHES_MAX = 40
const DWELL: Record<FxKind, number> = {
  flash: 240, pool: MOTION_MS.pool + SLACK_MS, core: 160, spark: 180, scorch: MOTION_MS.scorch, sparks: 900, puff: 500, wreck: 1000, ring: MOTION_MS.ring + SLACK_MS, stamp: MOTION_MS.stamp + SLACK_MS, arc: MOTION_MS.arc + SLACK_MS,
}
const TABLE_VARS = { ...Object.fromEntries(Object.entries(MOTION_MS).map(([name, ms]) => [`--tank-${name}`, `${ms}ms`])), '--sand-grain': `url("${SAND_GRAIN}")` }
const STREAK_FALLBACK_MS = 2000
const SETTLE_MS = 900
const TAIL: Record<Shot['weapon'], number> = { cannon: 60, gun: 30 }
const deg = (radians: number) => radians * 180 / Math.PI

function Walls({ path }: { path: string }) {
  return (
    <g class="tank-walls">
      <path d={path} transform="translate(5 8)" class="tank-walls__shadow" />
      <path d={path} transform="translate(3 5)" class="tank-walls__side" />
      <path d={path} transform="translate(-1.5 -1.5)" class="tank-walls__edge" />
      <path d={path} class="tank-walls__top" />
      <path d={path} class="tank-walls__grain" />
    </g>
  )
}

function Model({ hull, turret, aim, glow, reach = AIM_END }: { hull: number; turret: number; aim?: boolean; glow?: boolean; reach?: number }) {
  return (
    <g class="tank-field__rotation" transform={`rotate(${hull})`}>
      <rect x="-25" y="-17" width="50" height="7" rx="2" class="tank-model__track" />
      <rect x="-25" y="10" width="50" height="7" rx="2" class="tank-model__track" />
      <line x1="-23" x2="23" y1="-13.5" y2="-13.5" class="tank-model__tread" />
      <line x1="-23" x2="23" y1="13.5" y2="13.5" class="tank-model__tread" />
      <rect x="-24" y="-10" width="48" height="20" class="tank-model__body" />
      <rect x="-24" y="-10" width="11" height="20" class="tank-model__deck" />
      <rect x="-25" y="-17" width="50" height="34" rx="3" class="tank-model__outline" />
      <g class="tank-field__rotation" transform={`rotate(${turret})`}>
        {aim && AIM_DASHES.filter((i) => AIM_START + i * 25 < reach - 4).map((i) => (
          <line key={i} x1={AIM_START + i * 25} x2={Math.min(56 + i * 25, reach - 4)} class="tank-model__aim" opacity={0.45 * (1 - i / AIM_DASHES.length)} />
        ))}
        <rect x="4" y="-4" width="32" height="8" rx="1.5" class="tank-model__barrel" />
        <circle r="12" class="tank-model__turret" />
        {glow !== undefined && <circle cx={BARREL_TIP + 2} r="10" class={glow ? 'tank-model__glow is-on' : 'tank-model__glow'} />}
      </g>
    </g>
  )
}

function Tank({ tank, angles, driver, gunner, firing, out, leader, reach, arcs }: { tank: TankFrameTank; angles: Angles; driver: string; gunner: string; firing: boolean; out: boolean; leader: boolean; reach: number; arcs: Fx[] }) {
  const { x, y } = tank.position
  return (
    <g class="tank-field__position" transform={`translate(${x} ${y})`} style={{ '--driver': driver, '--gunner': gunner }}>
      {leader && <circle r={tank.invulnerable ? 47 : 42.5} class="tank-base__lead" />}
      {tank.dead ? <><circle r="34" class="tank-base__scorch" /><circle r="36" class="tank-base__wreck" /></> : (
        <>
          <circle r="36" class="tank-base" />
          <circle r="36" pathLength={100} stroke-dasharray={`${tank.hp} 100`} transform="rotate(-90)" class="tank-base__gauge" />
          {arcs.map((arc) => <circle key={arc.id} r="36" pathLength={100} stroke-dasharray={`${arc.r - arc.angle} 100`} stroke-dashoffset={-arc.angle} transform="rotate(-90)" class="tank-base__lost" />)}
          {tank.invulnerable && <circle r="43" class="tank-base__shield" />}
          {angles.heading !== undefined && !out && (
            <g class="tank-field__rotation" transform={`rotate(${angles.heading})`}>
              <path d="M33 -6 L45 0 L33 6 Z" class="tank-base__pointer" />
            </g>
          )}
        </>
      )}
      <g transform="translate(3 5)" class="tank-model is-shadow"><Model hull={angles.hull} turret={angles.turret} /></g>
      <g class={tank.dead ? 'tank-model is-wreck' : 'tank-model'}><Model hull={angles.hull} turret={angles.turret} aim={!tank.dead && !out && !firing} glow={tank.dead ? undefined : firing} reach={reach} /></g>
    </g>
  )
}

function ShotMark({ shot, trail }: { shot: Shot; trail: Trail }) {
  const { x, y } = shot.position
  const dx = x - trail.tip.x
  const dy = y - trail.tip.y
  const travelled = Math.hypot(dx, dy)
  const tail = Math.min(TAIL[shot.weapon], travelled)
  const angle = travelled > 1 ? Math.atan2(dy, dx) : trail.angle
  return (
    <g class="tank-field__position" transform={`translate(${x} ${y})`}>
      <g transform={`rotate(${deg(angle)})`}>
        {shot.weapon === 'cannon' ? (
          <>
            <line x1={-tail} x2="0" class="tank-shell__tail" />
            <circle r="10" class="tank-shell__glow" />
            <circle r="5" class="tank-shell" />
          </>
        ) : (
          <>
            <line x1={-tail} x2="0" class="tank-tracer" />
            <circle r="3" class="tank-tracer__head" />
          </>
        )}
      </g>
    </g>
  )
}

function Light({ fx }: { fx: Fx }) {
  if (fx.kind === 'flash') return (
    <g transform={`translate(${fx.x} ${fx.y}) rotate(${deg(fx.angle)})`}>
      <circle r="30" class="tank-light__pool is-muzzle" />
      <g class="tank-light__flash">
        <path d="M-4 -9 L34 0 L-4 9 L4 0 Z" />
        <circle r="8" />
      </g>
    </g>
  )
  if (fx.kind === 'pool') return <circle cx={fx.x} cy={fx.y} r={fx.r * 2} class="tank-light__pool" />
  if (fx.kind === 'core') return (
    <g transform={`translate(${fx.x} ${fx.y})`}>
      <circle r={fx.r / 2} class="tank-light__core" />
    </g>
  )
  if (fx.kind === 'ring') return (
    <g transform={`translate(${fx.x} ${fx.y})`} style={{ color: fx.by }}>
      <circle r="40" class="tank-light__ring" />
    </g>
  )
  return (
    <g transform={`translate(${fx.x} ${fx.y}) rotate(${deg(fx.angle)})`}>
      <path d="M0 -9 L2 -2 L9 0 L2 2 L0 9 L-2 2 L-9 0 L-2 -2 Z" class="tank-light__spark" />
    </g>
  )
}

function StreakLine({ streak, color, onLand, onEnd }: { streak: Streak; color: string; onLand: () => void; onEnd: () => void }) {
  const { from, to, skip } = streak
  const dx = to.x - from.x
  const dy = to.y - from.y
  const reach = Math.hypot(dx, dy)
  return (
    <g transform={`translate(${from.x} ${from.y}) rotate(${deg(Math.atan2(dy, dx))})`} style={{ color }}>
      <g class={streak.landed ? 'tank-streak is-landed' : 'tank-streak'} style={{ transformOrigin: `${reach}px 0` }} onAnimationEnd={(e) => e.target === e.currentTarget && onEnd()}>
        <g class="tank-streak__run" style={{ transformOrigin: `${skip}px 0` }} onAnimationEnd={onLand}>
          <line x1={skip} x2={reach} class="tank-streak__line" />
        </g>
      </g>
    </g>
  )
}

function Stamp({ fx, color }: { fx: Fx; color: string }) {
  const below = fx.y < STAMP_FLIP_Y
  return (
    <div class={below ? 'tank-fx is-below' : 'tank-fx'} style={{ left: `${fx.x / 16}%`, top: `${(fx.y + (below ? STAMP_CLEAR : -STAMP_CLEAR)) / 9}%`, '--id': color }}>
      <span class={`tank-stamp${fx.small ? ' is-small' : ''}${fx.still ? ' is-still' : ''}`} data-n={`+${fx.r}`}>+{fx.r}</span>
    </div>
  )
}

function Names({ state, crew }: { state: State; crew: TankCrew }) {
  const name = (id: string) => <span class="tank-names__name" style={{ '--id': colorForPlayer(state, id) }}>{playerName(state, id)}</span>
  return (
    <span class="tank-names">
      {name(crew.driver)}
      {crew.gunner !== crew.driver && <><span class="tank-names__and">&amp;</span>{name(crew.gunner)}</>}
    </span>
  )
}

function Plate({ state, crew, tank, score, leader, lands }: { state: State; crew: TankCrew; tank?: TankFrameTank; score: number; leader: boolean; lands: number }) {
  const d = useDelta(score)
  const plate = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = plate.current
    if (!el || !lands) return
    el.classList.remove('fx-squash', 'is-landed')
    void el.offsetWidth
    el.classList.add('fx-squash', 'is-landed')
  }, [lands])
  return (
    <div
      ref={plate}
      data-crew={crew.id}
      class={`tank-plate${leader ? ' is-leader' : ''}${tank?.dead ? ' is-wreck' : ''}`}
      style={{ '--driver': colorForPlayer(state, crew.driver), '--gunner': colorForPlayer(state, crew.gunner) }}
    >
      <Names state={state} crew={crew} />
      <span key={d.n} class={d.n ? 'tank-plate__score is-lit' : 'tank-plate__score'}>{score}</span>
    </div>
  )
}

function Ending({ state }: { state: State }) {
  const standings = crewStandings(state.minigame?.crews, state.minigame?.results ?? [])
  const top = standings.filter((row) => row.place === 1)
  const solo = top[0]?.crew.driver === top[0]?.crew.gunner
  return (
    <div class="tank-call" data-handover-headline={top.length === 1 ? undefined : ''}>
      {top.length === 1 ? (
        <p class="tank-call__head" data-handover-headline><Names state={state} crew={top[0].crew} /> <span class="tank-call__verb">{solo ? 'wins' : 'win'}</span></p>
      ) : (
        <div class="tank-call__head">
          <p class="tank-call__verb">Draw</p>
          {top.map((row) => <p key={row.crew.id} class="tank-call__tied"><Names state={state} crew={row.crew} /></p>)}
        </div>
      )}
      <ol class="tank-call__list">
        {standings.map((row) => (
          <li key={row.crew.id} class={row.place === 1 ? 'is-first' : undefined}>
            <span class="tank-call__place">{row.place}</span>
            <Names state={state} crew={row.crew} />
            <strong>{row.points}</strong>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Table({ path, low, dusk = false, pulse = 0, floor, children, over, count }: { path: string; low: boolean; dusk?: boolean; pulse?: number; floor?: ComponentChildren; children?: ComponentChildren; over?: ComponentChildren; count?: ComponentChildren }) {
  return (
    <div class="tank-table__set" data-overlap style={TABLE_VARS}>
      <div class="tank-table__sand" />
      {pulse > 0 && <div key={pulse} class="tank-table__pulse match-pulse" />}
      <svg class="tank-table__field" viewBox="0 0 1600 900" aria-label="Shared tank field">
        <defs>
          <radialGradient id="tank-pool">
            <stop offset="0" class="tank-pool__core" />
            <stop offset="0.35" class="tank-pool__mid" />
            <stop offset="1" class="tank-pool__end" />
          </radialGradient>
          <radialGradient id="tank-core">
            <stop offset="0" class="tank-core__core" />
            <stop offset="0.5" class="tank-core__mid" />
            <stop offset="1" class="tank-core__end" />
          </radialGradient>
          <radialGradient id="tank-scorch">
            <stop offset="0.3" class="tank-scorch__core" />
            <stop offset="1" class="tank-scorch__end" />
          </radialGradient>
          <linearGradient id="tank-shell-tail" gradientUnits="userSpaceOnUse" x1={-TAIL.cannon} x2="0" y1="0" y2="0">
            <stop offset="0" class="tank-tail__end" />
            <stop offset="1" class="tank-tail__core" />
          </linearGradient>
          <pattern id="tank-grain" patternUnits="userSpaceOnUse" width="200" height="200"><image href={SAND_GRAIN} width="200" height="200" /></pattern>
          <clipPath id="tank-sand"><rect x={-APRON} y={-APRON} width={1600 + 2 * APRON} height={900 + 2 * APRON} /></clipPath>
          <linearGradient id="tank-tracer" gradientUnits="userSpaceOnUse" x1={-TAIL.gun} x2="0" y1="0" y2="0">
            <stop offset="0" class="tank-tracer__end" />
            <stop offset="1" class="tank-tracer__core" />
          </linearGradient>
        </defs>
        {floor}
        <Walls path={path} />
        <rect x={-APRON} y={-APRON} width={1600 + 2 * APRON} height={900 + 2 * APRON} class={dusk ? 'tank-table__dusk is-low' : 'tank-table__dusk'} />
        {children}
      </svg>
      {over && <div class="tank-table__over">{over}</div>}
      <div class={low ? 'tank-table__lamp is-low' : 'tank-table__lamp'} />
      {count && <svg class="tank-table__count" viewBox="0 0 1600 900">{count}</svg>}
    </div>
  )
}

export function TankBoard({ state, frame, now, join }: MinigameBoardProps) {
  const session = state.minigame!
  const board = matchFrame(frame, 'tank', 'board', session.matchId)
  const cells = useRef<Uint8Array | null>(null)
  const path = useRef('')
  const seen = useRef<TankBoardFrame | null>(null)
  const angles = useRef(new Map<string, Angles>())
  const trails = useRef(new Map<string, Trail>())
  const gunAt = useRef(new Map<string, number>())
  const fx = useRef<Fx[]>([])
  const count = useRef(0)
  const lands = useRef(new Map<string, number>())
  const lines = useRef<Streak[]>([])
  const settling = useRef(0)
  const root = useRef<HTMLElement>(null)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const [, again] = useState(0)
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const arrive = (id: number) => {
    const line = lines.current.find((l) => l.id === id)
    if (!line || line.landed) return
    line.landed = true
    lands.current.set(line.crew, (lands.current.get(line.crew) ?? 0) + 1)
    settling.current++
    const timer = setTimeout(() => { timers.current.delete(timer); settling.current--; again((n) => n + 1) }, SETTLE_MS)
    timers.current.add(timer)
    again((n) => n + 1)
  }
  const fade = (id: number) => {
    lines.current = lines.current.filter((line) => line.id !== id)
    again((n) => n + 1)
  }
  const plateAt = (crew: string): Point => {
    const set = root.current?.querySelector('.tank-table__set')?.getBoundingClientRect()
    const plate = root.current?.querySelector(`[data-crew="${crew}"]`)?.getBoundingClientRect()
    if (!set || !plate || !set.width) return { x: 800, y: -60 }
    return { x: (plate.left + plate.width / 2 - set.left) * 1600 / set.width, y: (plate.bottom - set.top) * 900 / set.height }
  }

  const t = performance.now()

  if (board && seen.current !== board) {
    const prev = seen.current
    const fresh = prev !== null
    seen.current = board
    const still = reduced()
    const add = (kind: FxKind, at: Point, r = 0, angle = 0, by?: string) => fx.current.push({ id: ++count.current, kind, ...at, r, angle, at: t, still, by })
    const known = trails.current
    trails.current = new Map()
    for (const shot of board.projectiles) {
      let trail = known.get(shot.id)
      if (!trail) {
        const tank = board.tanks.find((k) => k.id === shot.by)
        const angle = tank ? Math.atan2(shot.position.y - tank.position.y, shot.position.x - tank.position.x) : 0
        const tip = tank ? { x: tank.position.x + Math.cos(angle) * BARREL_TIP, y: tank.position.y + Math.sin(angle) * BARREL_TIP } : shot.position
        trail = { tip, angle }
        if (fresh && shot.weapon === 'cannon') add('flash', tip, 0, angle)
        if (fresh && shot.weapon === 'gun') gunAt.current.set(shot.by, t)
      }
      trails.current.set(shot.id, trail)
    }
    const was = new Map(prev?.tanks.map((tank) => [tank.id, tank]) ?? [])
    const hits = fresh ? board.hits : []
    const struck = new Set(hits.map((hit) => hit.target))
    const killed = new Set(board.kills.map((kill) => `${kill.victim} ${kill.by}`))
    if (!still) for (const tank of board.tanks) {
      const before = was.get(tank.id)
      if (struck.has(tank.id) && !tank.dead && before && !before.dead && tank.hp < before.hp) add('arc', tank.position, before.hp, tank.hp, tank.id)
    }
    for (const blast of board.blasts) {
      if (blast.weapon === 'gun') {
        add('spark', blast.position, blast.radius, Math.random() * Math.PI)
        continue
      }
      const { x, y } = blast.position
      const near = (p: Point) => Math.hypot(p.x - x, p.y - y) < blast.radius + HIT_REACH
      if (!hits.some((hit) => hit.weapon === 'cannon' && near(hit.position)) && !board.kills.some((kill) => near(kill.position))) {
        add('core', blast.position, blast.radius * 0.5)
        add('puff', blast.position, blast.radius)
        add('scorch', blast.position, blast.radius * 0.45)
        continue
      }
      fx.current = fx.current.filter((f) => f.kind !== 'pool' || t - f.at >= MOTION_MS.pool || Math.hypot(f.x - x, f.y - y) >= POOL_REACH)
      add('pool', blast.position, blast.radius)
      add('core', blast.position, blast.radius)
      add('sparks', blast.position, blast.radius)
      add('scorch', blast.position, blast.radius)
    }
    const gains = new Map<string, Fx>()
    for (const hit of hits) {
      if (hit.weapon !== 'cannon' || hit.points <= 0 || killed.has(`${hit.target} ${hit.by}`)) continue
      const key = `${hit.target} ${hit.by}`
      const stamp = gains.get(key)
      if (stamp) { stamp.r += hit.points; continue }
      const scorer = board.tanks.find((k) => k.id === hit.by)
      const next: Fx = { id: ++count.current, kind: 'stamp', ...hit.position, r: hit.points, angle: 0, at: t, still, by: scorer ? colorForPlayer(state, scorer.crew.driver) : 'var(--chalk)', small: true }
      gains.set(key, next)
      fx.current.push(next)
    }
    for (const kill of fresh ? board.kills : []) {
      add('wreck', kill.position)
      if (kill.by === kill.victim) continue
      const scorer = board.tanks.find((k) => k.id === kill.by)
      const color = scorer ? colorForPlayer(state, scorer.crew.driver) : 'var(--chalk)'
      add('ring', kill.position, 0, 0, color)
      add('stamp', kill.position, kill.points, 0, color)
      if (still) continue
      const to = plateAt(kill.by)
      const streak = { id: ++count.current, crew: kill.by, from: kill.position, to, skip: lineSkip(kill.position, to, `+${kill.points}`), points: kill.points, landed: false }
      lines.current.push(streak)
      const timer = setTimeout(() => { timers.current.delete(timer); arrive(streak.id); fade(streak.id) }, STREAK_FALLBACK_MS)
      timers.current.add(timer)
    }
    if (board.cover) cells.current = Uint8Array.from(board.cover, (digit) => digit === '1' ? 1 : 0)
    if (cells.current && (board.cover || board.coverChanged.length > 0)) {
      for (const index of board.coverChanged) cells.current[index] = 0
      path.current = coverOutline(cells.current)
    }
  }
  fx.current = fx.current.filter((f) => t - f.at < DWELL[f.kind])
  const scorches = fx.current.filter((f) => f.kind === 'scorch').slice(-SCORCHES_MAX)

  if (session.phase === 'results' && lines.current.length === 0 && settling.current === 0) return (
    <main class="bow-board tank-board">
      <header class="bow-board__header">
        <MatchClock session={session} now={now} />
      </header>
      <div class="tank-board__field">
        <div class="tank-table">
          <Table path={path.current} low />
          <Ending state={state} />
          {join && <JoinCode small />}
        </div>
      </div>
    </main>
  )

  const crews = session.crews ?? board?.tanks.map((tank) => tank.crew) ?? []
  const out = session.phase !== 'countdown' && !!session.endsAt && now() >= session.endsAt
  const shown = (crew: string) => shownScore(board?.tanks.find((k) => k.id === crew)?.score ?? 0, crew, lines.current)
  const leaders = tankLeaders(crews.map((crew) => ({ id: crew.id, score: shown(crew.id) })))
  const color = (crew: string) => colorForPlayer(state, crews.find((c) => c.id === crew)?.driver ?? crew)
  return (
    <main ref={root} class="bow-board tank-board">
      <header class="bow-board__header tank-board__header">
        <strong>Tank battle</strong>
        <div class="tank-rail">
          {crews.map((crew) => (
            <Plate
              key={crew.id}
              state={state}
              crew={crew}
              tank={board?.tanks.find((k) => k.id === crew.id)}
              score={shown(crew.id)}
              leader={leaders.has(crew.id)}
              lands={lands.current.get(crew.id) ?? 0}
            />
          ))}
        </div>
        {session.phase === 'results' ? <span class="match-clock is-last is-out" aria-hidden="true">0</span> : <MatchClock session={session} now={now} />}
      </header>
      <div class="tank-board__field">
        <div class="tank-table">
          <Table
            path={path.current}
            low={out}
            dusk={session.phase === 'countdown'}
            pulse={lastSecond(session, now)}
            count={<>
              <MatchCount session={session} now={now} x={800} y={527} />
              {out && <text x={800} y={489} class="match-count tank-table__call fx-pop">Time</text>}
            </>}
            floor={scorches.map((f) => <circle key={f.id} cx={f.x} cy={f.y} r={f.r * 0.8} class={f.still ? 'tank-scorch is-still' : 'tank-scorch'} />)}
            over={fx.current.filter((f) => f.kind === 'sparks' || f.kind === 'puff' || f.kind === 'wreck' || f.kind === 'stamp').map((f) => f.kind === 'stamp'
              ? <Stamp key={f.id} fx={f} color={f.by!} />
              : (
                <div key={f.id} class="tank-fx" style={{ left: `${f.x / 16}%`, top: `${f.y / 9}%` }}>
                  <span class={`tank-fx__sparks fx-anchor is-${f.kind}`}>
                    {f.kind === 'puff' ? <Burst kind="sparks" count={5} tint="var(--paper)" /> : <Burst kind="sparks" tint="var(--brass-lit)" />}
                  </span>
                </div>
              ))}
          >
            {board?.tanks.map((tank) => {
              const prior = angles.current.get(tank.id)
              const hull = nearestAngleDegrees(prior?.hull, tank.hull)
              const turret = nearestAngleDegrees(prior?.turret, tank.turret)
              const heading = tank.hullTarget === null || tank.dead ? undefined : nearestAngleDegrees(prior?.heading, tank.hullTarget)
              const next = { hull, turret, heading }
              angles.current.set(tank.id, next)
              const firing = t - (gunAt.current.get(tank.id) ?? -Infinity) < MOTION_MS.glow
              const reach = cells.current ? aimReach(cells.current, tank.position, tank.hull + tank.turret, AIM_START, AIM_END) : AIM_END
              const arcs = fx.current.filter((f) => f.kind === 'arc' && f.by === tank.id)
              return <Tank key={tank.id} tank={tank} angles={next} driver={colorForPlayer(state, tank.crew.driver)} gunner={colorForPlayer(state, tank.crew.gunner)} firing={firing} out={out} leader={leaders.has(tank.id)} reach={reach} arcs={arcs} />
            })}
            {board?.projectiles.map((shot) => <ShotMark key={shot.id} shot={shot} trail={trails.current.get(shot.id)!} />)}
            <g class="tank-light" clip-path="url(#tank-sand)">
              {fx.current.filter((f) => f.kind === 'flash' || f.kind === 'pool' || f.kind === 'core' || f.kind === 'spark' || f.kind === 'ring').map((f) => <Light key={f.id} fx={f} />)}
            </g>
            {lines.current.map((streak) => (
              <StreakLine key={streak.id} streak={streak} color={color(streak.crew)} onLand={() => arrive(streak.id)} onEnd={() => fade(streak.id)} />
            ))}
          </Table>
          {join && <JoinCode small />}
        </div>
      </div>
    </main>
  )
}
