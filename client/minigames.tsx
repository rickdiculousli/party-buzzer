import type { ComponentType, JSX } from 'preact'
import type { ClientMsg, MinigameFrame, MinigameId, MinigameInputAck, State } from '../shared/protocol.ts'
import type { Rig } from './Stage.tsx'
import type { CastMember, Light, TitleCard } from '../shared/wall.ts'
import type { TimedTouch } from './ink.ts'
import { MINIGAME_INFO } from './minigame-info.ts'
import { BowBoard } from './BowBoard.tsx'
import { BowPlayer } from './BowPlayer.tsx'
import { Bow3dBoard } from './bow3d/Bow3dBoard.tsx'
import { Bow3dPlayer } from './bow3d/Bow3dPlayer.tsx'
import { TankBoard } from './TankBoard.tsx'
import { TankPlayer } from './TankPlayer.tsx'
import { InkBoard } from './InkBoard.tsx'
import { InkPlayer } from './InkPlayer.tsx'
import { SketchBoard } from './SketchBoard.tsx'
import { SketchPlayer } from './SketchPlayer.tsx'
import { PokerBoard } from './PokerBoard.tsx'
import { PokerPlayer } from './PokerPlayer.tsx'
import { TugBoard } from './TugBoard.tsx'
import { TugPlayer } from './TugPlayer.tsx'
import { InkLobby } from './InkParts.tsx'
import { PokerGestures, PokerTable } from './PokerTitle.tsx'

export type MinigamePlayerProps = {
  state: State
  playerId: string | null
  connected?: boolean
  frame: MinigameFrame | null
  now: () => number
  send: (message: ClientMsg) => void
  ack?: MinigameInputAck | null
  touches: TimedTouch[]
  pressed?: boolean
}

export type MinigameBoardProps = {
  state: State
  frame: MinigameFrame | null
  onBinaryFrame?: (fn: (buf: ArrayBuffer) => void) => () => void
  now: () => number
  touches: TimedTouch[]
  join: boolean
}

export type MatchLight = Rig & { until?: number }

export type TitlePartProps = {
  state: State
  card: TitleCard
  playerId?: string | null
  send?: (message: ClientMsg) => void
  plate?: (member: CastMember) => JSX.Element
}

export type TitleParts = {
  under?: ComponentType<TitlePartProps>
  cast?: ComponentType<TitlePartProps>
  phone?: ComponentType<TitlePartProps>
}

export type MinigameEntry = {
  name: string
  timed: boolean
  picksTeams: boolean
  player: ComponentType<MinigamePlayerProps>
  board: ComponentType<MinigameBoardProps>
  light?: (state: State, frame: MinigameFrame | null, now: number) => MatchLight
  title?: TitleParts
}

export const MINIGAMES: Record<MinigameId, MinigameEntry> = {
  bow: { ...MINIGAME_INFO.bow, player: BowPlayer, board: BowBoard },
  bow3d: { ...MINIGAME_INFO.bow3d, player: Bow3dPlayer, board: Bow3dBoard },
  tank: { ...MINIGAME_INFO.tank, player: TankPlayer, board: TankBoard },
  ink: { ...MINIGAME_INFO.ink, player: InkPlayer, board: InkBoard, title: { phone: InkLobby } },
  sketch: { ...MINIGAME_INFO.sketch, player: SketchPlayer, board: SketchBoard },
  poker: { ...MINIGAME_INFO.poker, player: PokerPlayer, board: PokerBoard, title: { under: PokerGestures, cast: PokerTable } },
  tug: { ...MINIGAME_INFO.tug, player: TugPlayer, board: TugBoard },
}
