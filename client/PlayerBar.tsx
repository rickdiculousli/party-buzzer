import { createContext, type ComponentChildren } from 'preact'
import { useContext } from 'preact/hooks'
import type { State } from '../shared/protocol.ts'
import { ScoreChange } from './fx.tsx'
import type { Link } from './link.ts'
import { colorForPlayer, playerName } from './ui.ts'

export const LinkContext = createContext<Link | undefined>(undefined)

const LINK_WORD: Record<Link, string> = {
  online: 'Connected',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
}

export function PlayerBar({ state, playerId, connected, score, children }: {
  state: State
  playerId: string | null
  connected?: boolean
  score?: number
  children?: ComponentChildren
}) {
  return <div class="player__bar">
    <span class="player__name" style={{ '--id': playerId ? colorForPlayer(state, playerId) : undefined }}>{playerName(state, playerId ?? '')}</span>
    <Lamp connected={connected} />
    {score !== undefined && <ScoreChange class="player__score readout" score={score} />}
    {children}
  </div>
}

export function Lamp({ connected }: { connected?: boolean }) {
  const link = useContext(LinkContext) ?? (connected ? 'online' : 'reconnecting')
  return <span class="player__lamp" data-link={link} role="status">
    <span class="player__lamp-dot" aria-hidden="true" />
    {LINK_WORD[link]}
  </span>
}
