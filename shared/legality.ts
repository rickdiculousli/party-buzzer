import { isPenalty, ofExtensions } from './protocol.ts'
import { arrivalBlocksPlay } from './arrival.ts'
import { ANSWERS, everyoneAnswers } from './answers.ts'
import type { HostAction, InkTeamName, MinigameId, MinigameLobby, PlayerId, State } from './protocol.ts'

export type Refusal =
  | 'not-idle'
  | 'no-leader'
  | 'already-scored'
  | 'nothing-held'
  | 'no-duel'
  | 'duel-seated'
  | 'duel-no-pair'
  | 'unknown-mode'
  | 'unknown-duel-rule'
  | 'no-setlist'
  | 'no-players'
  | 'minigame-active'
  | 'unpicked'
  | 'team-too-small'
  | 'ink-cards'
  | 'too-few-players'
  | 'sketch-words'
  | 'no-answers'
  | 'not-open'
  | 'arrival-changed'
  | 'introduction-active'
  | 'reading-active'
  | 'duel-active'
  | 'duel-nominating'
  | 'no-undo-step'
  | 'no-pack'

export function teamMembers(lobby: MinigameLobby, connected: PlayerId[], team: InkTeamName): PlayerId[] {
  return connected.filter((id) => lobby.teams[id] === team)
}

export function lobbyStartable(lobby: MinigameLobby, connected: PlayerId[]): Refusal | null {
  if (connected.some((id) => !lobby.teams[id])) return 'unpicked'
  if (teamMembers(lobby, connected, 'sun').length < 2 || teamMembers(lobby, connected, 'moon').length < 2) return 'team-too-small'
  return null
}

const twoOrMore = (_lobby: MinigameLobby, connected: PlayerId[]): Refusal | null => connected.length < 2 ? 'too-few-players' : null

export function readyAsked(state: State): boolean {
  const session = state.minigame
  return state.autoplay.on && session?.phase === 'ready' && session.id !== 'poker'
}

export const START_RULES: Partial<Record<MinigameId, (lobby: MinigameLobby, connected: PlayerId[]) => Refusal | null>> = {
  ink: lobbyStartable,
  sketch: twoOrMore,
  poker: twoOrMore,
  tug: twoOrMore,
  ...ofExtensions((game) => (game.picksTeams ? lobbyStartable : undefined)),
}

export function eligibleForDuel(state: State) {
  return state.players.filter((p) => p.connected && (state.grouping !== 'teams' || !!p.teamId))
}

const closingRule = (s: State) => s.duelRules.find((d) => d.id === s.duel?.rule)

function pairable(s: State, among?: PlayerId[]): boolean {
  const pool = eligibleForDuel(s).filter((p) => !among || among.includes(p.id))
  return s.grouping === 'teams' ? new Set(pool.map((p) => p.teamId)).size >= 2 : pool.length >= 2
}

export function refuses(s: State, a: HostAction): Refusal | null {
  const r = s.round

  if (s.minigame && ![
    'undo', 'undoTo', 'overrideCorrect', 'pause', 'resume',
    'setScore', 'rename', 'kick', 'assign', 'addTeam',
    'prepareMinigame', 'startMinigame', 'skipMinigameIntro', 'cancelMinigame', 'closeMinigame',
  ].includes(a.a)) return 'minigame-active'

  const idle: Refusal | null = r.phase === 'IDLE' ? null : 'not-idle'

  switch (a.a) {
    case 'arm':
      if (arrivalBlocksPlay(s)) return 'introduction-active'
      return s.duel && !s.duel.seated ? 'duel-nominating' : null

    case 'correct':
    case 'wrong':
      if (r.phase !== 'LOCKED' || !r.order[0]) return 'no-leader'
      return r.award && !isPenalty(r.award) ? 'already-scored' : null

    case 'timeUp':
      return r.phase === 'ARMED' && !everyoneAnswers(r.kind) && r.order.length === 0 ? null : 'not-open'

    case 'settleAnswers':
      return everyoneAnswers(r.kind) && r.window !== undefined && r.truth === undefined && (ANSWERS[r.kind].validTruth ?? ANSWERS[r.kind].valid)(r, a.truth)
        ? null
        : 'no-answers'

    case 'countLink':
      if (r.kind !== 'link' || r.truth === undefined || !r.link?.locks[a.playerId]) return 'no-answers'
      if (r.link.hits?.[a.playerId]) return 'already-scored'
      return s.players.some((p) => p.id === a.playerId) ? null : 'no-answers'

    case 'rebound':
      return r.held ? null : 'nothing-held'

    case 'setMode':
      if (idle) return idle
      if (s.games.length > 0 && !s.games.some((g) => g.id === a.id)) return 'unknown-mode'
      return null

    case 'openDuel': {
      if (idle) return idle
      const rule = s.duelRules.find((r) => r.id === a.rule)
      if (s.duelRules.length > 0 && !rule) return 'unknown-duel-rule'
      return rule?.entry === 'none' && rule.resolve === 'random' && !pairable(s) ? 'duel-no-pair' : null
    }

    case 'closeDuel':
      if (!s.duel) return 'no-duel'
      if (s.duel.seated) return 'duel-seated'
      if (idle) return idle
      if (a.playerIds) return pairable(s, a.playerIds) ? null : 'duel-no-pair'
      if (closingRule(s)?.resolve !== 'random') return null
      return pairable(s, closingRule(s)?.entry === 'none' ? undefined : s.duel.pool.filter((e) => e.in).map((e) => e.playerId)) ? null : 'duel-no-pair'

    case 'setSetlist':
    case 'clearSetlist':
      return idle

    case 'setlistJump':
      return idle ?? (s.setlist ? null : 'no-setlist')

    case 'undo':
    case 'undoTo':
    case 'overrideCorrect':
    case 'pause':
    case 'resume':
    case 'rewindQuestion':
      return null

    case 'prepareMinigame':
      if (arrivalBlocksPlay(s)) return 'introduction-active'
      if (s.duel) return s.duel.seated ? 'duel-active' : 'duel-nominating'
      return idle ?? (s.minigame?.phase === 'playing' || s.minigame?.phase === 'countdown' ? 'not-idle' : s.unplayable?.[a.id] ?? null)

    case 'startMinigame': {
      const connected = s.players.filter((player) => player.connected).map((player) => player.id)
      if (!connected.length) return 'no-players'
      const mg = s.minigame
      return mg?.phase === 'ready' ? START_RULES[mg.id]?.(mg.lobby ?? { teams: {}, volunteers: [], ready: [] }, connected) ?? null : null
    }
    case 'skipMinigameIntro':
    case 'cancelMinigame':
    case 'closeMinigame':
      return null

    case 'openLobby':
      if (arrivalBlocksPlay(s)) return 'introduction-active'
      if (s.readingActive) return 'reading-active'
      if (s.duel) return 'duel-active'
      return idle

    case 'closeArrival':
      return s.arrival?.id === a.arrivalId ? null : 'arrival-changed'

    case 'next':
    case 'resetRound':
    case 'cancelDuel':
      return null

    case 'setValue':
    case 'setAnswerWindow':
    case 'setChoiceTime':
    case 'setRevealTime':
    case 'setScore':
    case 'rename':
    case 'kick':
    case 'setGrouping':
    case 'addTeam':
    case 'assign':
    case 'setMirror':
    case 'setAutoplay':
    case 'clearNight':
      return null
  }
}

export function clueBlockReason(s: State): Refusal | null {
  if (s.minigame) return 'minigame-active'
  if (arrivalBlocksPlay(s)) return 'introduction-active'
  if (s.readingActive) return 'reading-active'
  return null
}

export function isMidGame(s: State): boolean {
  if (s.minigame) {
    return s.minigame.phase === 'countdown' || s.minigame.phase === 'playing'
  }
  if (s.arrival || s.scoresBeat || s.setlist?.spentAt !== undefined) return false
  const r = s.round
  return (
    s.readingActive ||
    r.phase !== 'IDLE' ||
    !!r.held ||
    r.closesAt !== undefined
  )
}
