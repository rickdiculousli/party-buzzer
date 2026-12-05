import { useRef } from 'preact/hooks'
import { tapWorth } from '../server/minigames/tug/world.ts'
import { scoreKey } from '../shared/scoring.ts'
import { tick } from './haptics.ts'
import { NEXT_ONE, tugVerdict, WATCHING, waitingLine, watching } from './match-words.ts'
import { MatchResult } from './MatchResult.tsx'
import type { MinigamePlayerProps } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { PlayerBar } from './PlayerBar.tsx'

export function TugPlayer({ state, playerId, connected, frame, now, send }: MinigamePlayerProps) {
  const session = state.minigame!
  const mine = matchFrame(frame, 'tug', 'player', session.matchId)
  const spectator = watching(state, playerId, frame)
  const seq = useRef(Date.now())
  const handle = useRef<HTMLDivElement>(null)
  const tired = useRef({ fatigue: 0, at: -Infinity })

  const stopped = session.phase === 'results' || mine?.winner !== undefined
  const pulling = session.phase === 'playing' && !!mine && !stopped
  const side = mine ? mine.sides[mine.side] : null

  const pull = (event: PointerEvent) => {
    event.preventDefault()
    if (!pulling) return
    send({ t: 'minigameInput', matchId: session.matchId, seq: seq.current++, input: { kind: 'pull' } })
    const { worth, fatigue } = tapWorth(tired.current.fatigue, event.timeStamp - tired.current.at)
    tired.current = { fatigue, at: event.timeStamp }
    tick(8 + Math.round(30 * worth))
    const el = handle.current
    if (el) {
      el.style.setProperty('--fx-amp', String(0.05 * worth))
      el.classList.remove('fx-squash')
      void el.offsetWidth
      el.classList.add('fx-squash')
    }
  }

  const winner = mine?.winner
  const title = spectator ? WATCHING
    : waitingLine(state, playerId, now())
    ?? (winner === null ? 'Draw'
    : winner !== undefined && mine ? `${mine.sides[winner].name} wins` + (winner === mine.side ? ` · +${session.options.value}` : '')
    : stopped ? 'Rope stopped'
    : 'Tap to pull')
  const flag = mine?.flag ?? 0
  const bar = <PlayerBar state={state} playerId={playerId} connected={connected} score={state.scores[scoreKey(state, playerId ?? '')] ?? 0} />

  const ending = winner === undefined ? tugVerdict(state, playerId)
    : winner === null ? { text: 'Draw' } : { text: `${mine!.sides[winner].name} wins`, color: mine!.sides[winner].color }

  if (session.phase === 'results') return (
    <main class="tug-phone">
      <div class="tug-phone__top">{bar}</div>
      <MatchResult state={state} playerId={playerId} frame={frame} headline={ending?.text} color={ending?.color} />
    </main>
  )

  return (
    <main class="tug-phone">
      <div class="tug-phone__top">
        {bar}
        <header class="bow-phone__instructions">
          <strong>{title}</strong>
          <span>{spectator ? NEXT_ONE : side ? `You're on ${side.name}` : '\u00a0'}</span>
        </header>
      </div>
      <div ref={handle} class="tug-press">
        <div
          class={pulling ? 'tug-handle is-active' : 'tug-handle'}
          style={{ '--tug-side': side?.color ?? 'var(--dim)' }}
          onPointerDown={pull}
          onContextMenu={(event) => event.preventDefault()}
        >
          <span class="tug-handle__grip">{pulling ? 'PULL' : ''}</span>
        </div>
      </div>
      {mine && (
        <div
          class="tug-mini"
          style={{ '--tug-left': mine.sides[0].color, '--tug-right': mine.sides[1].color }}
          aria-label="Where the flag is"
        >
          <span class="tug-mini__flag" style={{ left: `${(flag + 1) * 50}%` }} />
        </div>
      )}
    </main>
  )
}
