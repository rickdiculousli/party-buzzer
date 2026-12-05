import './tank-board.css'
import type { ComponentChildren } from 'preact'
import { useRef } from 'preact/hooks'
import type { MinigameFrame, State, TankCrew, TankFrameTank } from '../shared/protocol.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { MatchClock, MatchCount } from './MatchClock.tsx'
import { matchFrame } from './minigame-info.ts'
import { nearestAngleDegrees } from './tank-control.ts'
import { coverOutline, crewStandings, tankLeader } from './tank-board.ts'
import { useDelta } from './fx.tsx'
import { colorForPlayer, playerName } from './ui.ts'

type TankBoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'tank' }>
type Angles = { hull: number; turret: number; heading?: number }

const BLAST_MS = 250
const AIM_DASHES = [0, 1, 2, 3, 4, 5, 6, 7]

function Walls({ path }: { path: string }) {
  return (
    <g class="tank-walls">
      <path d={path} transform="translate(5 8)" class="tank-walls__shadow" />
      <path d={path} transform="translate(3 5)" class="tank-walls__side" />
      <path d={path} transform="translate(-1.5 -1.5)" class="tank-walls__edge" />
      <path d={path} class="tank-walls__top" />
    </g>
  )
}

function Model({ hull, turret, aim }: { hull: number; turret: number; aim?: boolean }) {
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
        {aim && AIM_DASHES.map((i) => (
          <line key={i} x1={44 + i * 25} x2={56 + i * 25} class="tank-model__aim" opacity={0.45 * (1 - i / AIM_DASHES.length)} />
        ))}
        <rect x="4" y="-4" width="32" height="8" rx="1.5" class="tank-model__barrel" />
        <circle r="12" class="tank-model__turret" />
      </g>
    </g>
  )
}

function Tank({ tank, angles, driver, gunner }: { tank: TankFrameTank; angles: Angles; driver: string; gunner: string }) {
  const { x, y } = tank.position
  return (
    <g class="tank-field__position" transform={`translate(${x} ${y})`} style={{ '--driver': driver, '--gunner': gunner }}>
      {tank.dead ? <><circle r="34" class="tank-base__scorch" /><circle r="36" class="tank-base__wreck" /></> : (
        <>
          <circle r="36" class="tank-base" />
          <circle r="36" pathLength={100} stroke-dasharray={`${tank.hp} 100`} transform="rotate(-90)" class="tank-base__gauge" />
          {tank.invulnerable && <circle r="43" class="tank-base__shield" />}
          {angles.heading !== undefined && (
            <g class="tank-field__rotation" transform={`rotate(${angles.heading})`}>
              <path d="M33 -6 L45 0 L33 6 Z" class="tank-base__pointer" />
            </g>
          )}
        </>
      )}
      <g transform="translate(3 5)" class="tank-model is-shadow"><Model hull={angles.hull} turret={angles.turret} /></g>
      <g class={tank.dead ? 'tank-model is-wreck' : 'tank-model'}><Model hull={angles.hull} turret={angles.turret} aim={!tank.dead} /></g>
    </g>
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

function Plate({ state, crew, tank, leader }: { state: State; crew: TankCrew; tank?: TankFrameTank; leader: boolean }) {
  const score = tank?.score ?? 0
  const d = useDelta(score)
  return (
    <div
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
  const top = standings.filter((row) => row.place === 1 && row.points > 0)
  const solo = top[0]?.crew.driver === top[0]?.crew.gunner
  return (
    <div class="tank-call">
      {top.length === 1 ? (
        <p class="tank-call__head"><Names state={state} crew={top[0].crew} /> <span class="tank-call__verb">{solo ? 'wins' : 'win'}</span></p>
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

function Table({ path, low, children, count }: { path: string; low: boolean; children?: ComponentChildren; count?: ComponentChildren }) {
  return (
    <div class="tank-table__set" data-overlap>
      <div class="tank-table__sand" />
      <svg class="tank-table__field" viewBox="0 0 1600 900" aria-label="Shared tank field">
        <defs>
          <radialGradient id="tank-blast-glow">
            <stop offset="0" class="tank-blast__core" />
            <stop offset="0.45" class="tank-blast__mid" />
            <stop offset="1" class="tank-blast__end" />
          </radialGradient>
          <radialGradient id="tank-scorch">
            <stop offset="0.3" class="tank-scorch__core" />
            <stop offset="1" class="tank-scorch__end" />
          </radialGradient>
        </defs>
        <Walls path={path} />
        {children}
      </svg>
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
  const blasts = useRef<{ x: number; y: number; radius: number; at: number }[]>([])
  const seen = useRef<TankBoardFrame | null>(null)
  const angles = useRef(new Map<string, Angles>())
  const angleMatch = useRef('')

  if (angleMatch.current !== session.matchId) {
    angleMatch.current = session.matchId
    angles.current.clear()
  }

  if (board && seen.current !== board) {
    seen.current = board
    if (board.cover) cells.current = Uint8Array.from(board.cover, (digit) => digit === '1' ? 1 : 0)
    if (cells.current && (board.cover || board.coverChanged.length > 0)) {
      for (const index of board.coverChanged) cells.current[index] = 0
      path.current = coverOutline(cells.current)
    }
    for (const blast of board.blasts) blasts.current.push({ ...blast.position, radius: blast.radius, at: now() })
  }
  blasts.current = blasts.current.filter((blast) => now() - blast.at < BLAST_MS)

  if (session.phase === 'results') return (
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
  const leader = board ? tankLeader(board.tanks) : null
  return (
    <main class="bow-board tank-board">
      <header class="bow-board__header tank-board__header">
        <strong>Tank battle</strong>
        <div class="tank-rail">
          {crews.map((crew) => (
            <Plate key={crew.id} state={state} crew={crew} tank={board?.tanks.find((t) => t.id === crew.id)} leader={crew.id === leader} />
          ))}
        </div>
        <MatchClock session={session} now={now} />
      </header>
      <div class="tank-board__field">
        <div class="tank-table">
          <Table path={path.current} low={session.phase === 'countdown'} count={<MatchCount session={session} now={now} x={800} y={527} />}>
            {board?.tanks.map((tank) => {
              const prior = angles.current.get(tank.id)
              const hull = nearestAngleDegrees(prior?.hull, tank.hull)
              const turret = nearestAngleDegrees(prior?.turret, tank.turret)
              const heading = tank.hullTarget === null || tank.dead ? undefined : nearestAngleDegrees(prior?.heading, tank.hullTarget)
              const next = { hull, turret, heading }
              angles.current.set(tank.id, next)
              return <Tank key={tank.id} tank={tank} angles={next} driver={colorForPlayer(state, tank.crew.driver)} gunner={colorForPlayer(state, tank.crew.gunner)} />
            })}
            {board?.projectiles.map((shot) => (
              <circle key={shot.id} transform={`translate(${shot.position.x} ${shot.position.y})`} r={shot.weapon === 'cannon' ? 6 : 3} class="tank-field__shot tank-field__position" />
            ))}
            {blasts.current.map((blast, index) => (
              <circle key={index} cx={blast.x} cy={blast.y} r={blast.radius} class="tank-blast" opacity={1 - (now() - blast.at) / BLAST_MS} />
            ))}
          </Table>
        </div>
      </div>
      {join && <JoinCode small />}
    </main>
  )
}
