import { EXTENSION_GAMES } from './extensions.ts'
import { isMinigameId, type PlayerId, type SetlistBlock, type State } from './protocol.ts'

export const PRACTICE_PULSE_MS = 600

export type IntroductionCopy = { title: string; goal: string; phone: string }

export type ArrivalPresentation =
  | { kind: 'lobby' }
  | ({
    kind: 'introduction'
    detail?: string
    next: boolean
  } & IntroductionCopy)

export const NEXT_LABEL = 'Next:'

const INTRODUCTIONS: Record<string, IntroductionCopy> = {
  trivia: {
    title: 'Trivia',
    goal: 'Answer questions to earn points',
    phone: 'Buzz to answer. If choices appear, pick one.',
  },
  quizbowl: {
    title: 'Quizbowl-lite',
    goal: 'Buzz when you know the answer',
    phone: 'Listen to the clues, then buzz to answer.',
  },
  bow: {
    title: 'Bow',
    goal: 'Hit targets to earn points',
    phone: 'Drag down and release when the match starts.',
  },
  bow3d: {
    title: 'Bow 3D',
    goal: 'Hit targets across near, mid, and far lanes',
    phone: 'Turn sideways — slide left pad to aim, hold right trigger to draw and release.',
  },
  tank: {
    title: 'Tank battle',
    goal: 'Work with your crew to earn points',
    phone: 'Your controls appear when the match opens.',
  },
  ink: {
    title: 'Phantom Ink',
    goal: 'Help your team find the secret word',
    phone: 'Choose a team when the match opens.',
  },
  buzzer: {
    title: 'Pure buzzer',
    goal: 'Buzz first to answer',
    phone: 'Buzz when you know it.',
  },
  sketch: {
    title: 'Sketch',
    goal: 'Draw the word, or guess it fast',
    phone: 'Draw when it is your turn; otherwise type guesses.',
  },
  tug: {
    title: 'Tug of war',
    goal: 'Drag the flag past your mark',
    phone: 'Tap to pull when the match starts.',
  },
  poker: {
    title: 'Poker',
    goal: 'Win every stack at the table',
    phone: 'Your cards and bets appear when the host starts the match.',
  },
  ...Object.fromEntries(Object.entries(EXTENSION_GAMES).map(([id, { name, goal, phone }]) => [id, { title: name, goal, phone }])),
}

export function practiceAllowed(state: State, playerId: PlayerId, lobbyId: string): boolean {
  const a = state.arrival
  if (a?.kind !== 'lobby' || a.id !== lobbyId) return false
  if (state.readingActive || state.minigame) return false
  return state.players.some((p) => p.id === playerId && p.connected)
}

export function arrivalBlocksPlay(state: State): boolean {
  return state.arrival?.kind === 'introduction'
}

export function endLobby(state: State): void {
  if (state.arrival?.kind === 'lobby') delete state.arrival
}

export function introductionFor(gameId: string): IntroductionCopy {
  return Object.hasOwn(INTRODUCTIONS, gameId)
    ? INTRODUCTIONS[gameId]
    : { title: gameId, goal: 'The host will explain this game', phone: 'Wait for the host to begin' }
}

export function autoPrepares(state: State, block: SetlistBlock): boolean {
  return state.autoplay.on && isMinigameId(block.game) && block.game !== 'poker' && !state.unplayable?.[block.game]
}

export function autoStarts(state: State): boolean {
  const session = state.minigame
  return state.autoplay.on && session?.phase === 'ready' && session.matchId === state.autoMatch
}

function blockDetail(state: State, block: SetlistBlock): string | undefined {
  if (isMinigameId(block.game)) return autoPrepares(state, block) && !state.minigame ? 'Tap Ready when the match opens' : undefined
  const parts = [`${block.count} ${block.count === 1 ? 'question' : 'questions'}`]
  if (block.value !== undefined) parts.push(`${block.value} points`)
  if (block.duel) parts.push(`Duels: ${state.duelRules.find((rule) => rule.id === block.duel)?.name ?? block.duel}`)
  return parts.join(' · ')
}

export function blockStakes(state: State, block: SetlistBlock): string | null {
  return isMinigameId(block.game) ? block.stakes ?? null : blockDetail(state, block) ?? null
}

export function introductionLine(p: Extract<ArrivalPresentation, { kind: 'introduction' }>): string {
  const stop = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`)
  return [...(p.next ? [NEXT_LABEL] : []), `${p.title}.`, stop(p.goal), ...(p.detail ? [stop(p.detail)] : [])].join(' ')
}

export function arrivalPresentation(state: State): ArrivalPresentation | null {
  const a = state.arrival
  if (!a) return null
  if (a.kind === 'lobby') return { kind: 'lobby' }
  const { game, ...copy } = blockCopy(state, a.blockAt)
  return { kind: 'introduction', ...copy, next: a.blockAt > 0 }
}

export function blockCopy(state: State, blockAt: number): IntroductionCopy & { game: string; detail?: string } {
  const block = state.setlist?.blocks[blockAt]
  const game = block?.game ?? state.game.id
  const detail = block && blockDetail(state, block)
  return { game, ...introductionFor(game), ...(detail && { detail }) }
}

export function titleWaits(state: State, blockAt: number | null, blocking: boolean): string {
  const block = blockAt === null ? undefined : state.setlist?.blocks[blockAt]
  const minigame = !!block && isMinigameId(block.game)
  const ready = state.minigame?.phase === 'ready' ? state.minigame : undefined
  if (ready?.checkpoint) return `Waiting for the host to resume from ${ready.checkpoint.label}`
  if (ready) return autoStarts(state) ? 'Starts when everyone is ready' : 'Waiting for the host to start'
  const itself = blocking ? state.autoplay.on && blockAt !== null && blockAt > 0 : !!block && !minigame && state.autoplay.on && !!block.pack
  if (itself) return 'Starting in a moment'
  return minigame && !blocking ? 'Waiting for the host to open the match' : 'Waiting for the host'
}
