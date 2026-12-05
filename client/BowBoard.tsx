import './bow-board.css'
import type { MinigameFrame } from '../shared/protocol.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { MatchClock, MatchCount } from './MatchClock.tsx'
import { matchFrame } from './minigame-info.ts'
import { colorForPlayer, playerName } from './ui.ts'
import { ScoreChange } from './fx.tsx'
import { bowShape } from './bow-shape.ts'
import { bowLeader } from './bow-board.ts'

type BoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'bow' }>

const SHAFT = 48

function Arrow({ arrow, color }: { arrow: BoardFrame['arrows'][number]; color: string }) {
  const { x, y } = arrow.position
  const ux = Math.cos(arrow.angle)
  const uy = Math.sin(arrow.angle)
  const head = `${x + ux * 9},${y + uy * 9} ${x - ux * 5 - uy * 7},${y - uy * 5 + ux * 7} ${x - ux * 5 + uy * 7},${y - uy * 5 - ux * 7}`
  return (
    <g style={{ color }}>
      <line x1={x - ux * SHAFT} y1={y - uy * SHAFT} x2={x} y2={y} class="bow-gallery__arrow" />
      <polygon points={head} class="bow-gallery__head" />
    </g>
  )
}

function Target({ target }: { target: BoardFrame['targets'][number] }) {
  const { center: { x, y }, radius: r } = target
  const near = 0.6 + 0.4 * y / 900
  return (
    <g>
      <line x1={x} y1={2} x2={x} y2={y - r - 5} class="bow-gallery__wire" />
      <ellipse cx={x} cy={894} rx={r * 1.1 * near} ry={7 * near} fill-opacity={0.35 * near} class="bow-gallery__shadow" />
      <circle cx={x} cy={y} r={r + 5} class="bow-gallery__backing" />
      <circle cx={x} cy={y} r={r} class="bow-gallery__ring" />
      <circle cx={x} cy={y} r={r * 0.62} class="bow-gallery__inner" />
      <circle cx={x} cy={y} r={r * 0.28} class="bow-gallery__bull" />
    </g>
  )
}

function Bow({ player, color, reloading }: { player: BoardFrame['players'][number]; color: string; reloading: boolean }) {
  const shape = bowShape(player.origin, player.aim, 44, 36)
  const dx = shape.head.x - shape.nock.x
  const dy = shape.head.y - shape.nock.y
  const k = SHAFT / Math.hypot(dx, dy)
  return (
    <g style={{ color }}>
      <path d={shape.string} class="bow-gallery__string" />
      <line x1={shape.nock.x} y1={shape.nock.y} x2={shape.nock.x + dx * k} y2={shape.nock.y + dy * k} class={`bow-gallery__nocked${reloading ? ' is-reloading' : ''}`} />
      <path d={shape.body} class="bow-gallery__limbs" />
    </g>
  )
}

export function BowBoard({ state, frame, now, join }: MinigameBoardProps) {
  const session = state.minigame!
  const board = matchFrame(frame, 'bow', 'board', session.matchId)

  if (session.phase === 'results') return (
    <main class="bow-results">
      <p class="eyebrow">Bow results</p>
      <ol class="bow-results__list">
        {session.results?.map((result, index) => (
          <li key={result.playerId}>
            <span>{index + 1}. {playerName(state, result.playerId)}</span>
            <strong>{result.points}</strong>
          </li>
        ))}
      </ol>
      {join && <JoinCode small />}
    </main>
  )

  const players = board?.players ?? []
  const leader = bowLeader(players)
  const clock = now()
  return (
    <main class="bow-board">
      <header class="bow-board__header">
        <strong>Bow</strong>
        <MatchClock session={session} now={now} />
      </header>
      <div class="bow-board__field">
        <div class="bow-gallery">
          <svg viewBox="0 0 1600 1010" aria-label="Shared bow field">
            <defs>
              <linearGradient id="bow-gallery-glow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" class="bow-gallery__glow-top" />
                <stop offset="1" class="bow-gallery__glow-end" />
              </linearGradient>
            </defs>
            <rect x="0" y="900" width="1600" height="110" fill="url(#bow-gallery-glow)" />
            <line x1="0" y1="2" x2="1600" y2="2" class="bow-gallery__rail" />
            <line x1="0" y1="900" x2="1600" y2="900" class="bow-gallery__rail" />
            {board?.targets.map((target) => <Target key={target.id} target={target} />)}
            {players.map((player) => (
              <Bow key={player.id} player={player} color={colorForPlayer(state, player.id)} reloading={player.reloadUntilMs > clock} />
            ))}
            {board?.arrows.map((arrow) => <Arrow key={arrow.id} arrow={arrow} color={colorForPlayer(state, arrow.playerId)} />)}
            <MatchCount session={session} now={now} x={800} y={527} />
          </svg>
          <div class="bow-gallery__over" data-overlap style={{ '--count': players.length }}>
            {players.map((player) => (
              <div
                key={player.id}
                class={`bow-plate${player.id === leader ? ' is-leader' : ''}`}
                style={{ left: `${player.origin.x / 16}%`, '--id': colorForPlayer(state, player.id) }}
              >
                <span class="bow-plate__name">{playerName(state, player.id)}</span>
                <ScoreChange score={player.score} class="bow-plate__score" />
              </div>
            ))}
          </div>
        </div>
      </div>
      {join && <JoinCode small />}
    </main>
  )
}
