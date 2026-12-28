import { randomUUID } from 'node:crypto'
import type { State } from '../shared/protocol.ts'
import { everyoneAnswers } from '../shared/answers.ts'
import { resumeReveal, revealHeldAt } from '../shared/scoring.ts'
import { nextHue } from '../shared/hues.ts'

export function gameSnapshot(state: State) {
  const { reading, readingActive, typed, games, duelRules, packs, packSizes, packCost, setlists, sound, desk, hostPanel, pausedAt, autoMatch, unplayable, saveWrongSpoken, ...game } = state
  const snapshot = structuredClone(game)
  delete snapshot.round.judge
  if (snapshot.arrival?.kind === 'lobby') delete snapshot.arrival
  return {
    ...snapshot,
    players: snapshot.players.map(({ connected, ...player }) => player),
  }
}

export type GameSnapshot = ReturnType<typeof gameSnapshot>

export function restoreGame(state: State, snapshot: GameSnapshot): void {
  const connected = new Map(state.players.map((p) => [p.id, p.connected]))
  const joined = state.players.filter((p) => !snapshot.players.some((old) => old.id === p.id))
  const scores = Object.fromEntries(joined.map((p) => [p.id, state.scores[p.id] ?? 0]))
  const restored = structuredClone(snapshot)
  const runtime = new Set(['games', 'duelRules', 'packs', 'packSizes', 'packCost', 'setlists', 'typed', 'sound', 'autoMatch', 'unplayable', 'saveWrongSpoken', 'pausedAt'])
  for (const key of Object.keys(state)) {
    if (!runtime.has(key)) Reflect.deleteProperty(state, key)
  }
  Object.assign(state, restored, {
    players: [...restored.players.map((p) => ({ ...p, connected: connected.get(p.id) ?? false })), ...joined],
    scores: { ...restored.scores, ...scores },
    readingActive: false,
  })
  for (const p of state.players) {
    const clash = state.players.some((q) => q !== p && connected.has(q.id) && q.hue === p.hue)
    if (!connected.has(p.id) && clash) p.hue = nextHue(state.players.filter((q) => q !== p).map((q) => q.hue))
  }
  if (state.round.phase === 'COLLECTING' || state.round.held) {
    const heldAt = revealHeldAt(state.round)
    state.round.phase = 'ARMED'
    state.round.order = []
    state.round.total = 0
    if (state.round.reveal) state.round.reveal = resumeReveal({ ...state.round.reveal, heldAt }, Date.now())
  }
  delete state.round.held
  delete state.round.judge
  if (everyoneAnswers(state.round.kind) && state.round.window !== undefined && state.round.truth === undefined) {
    state.round.closesAt = Date.now()
  }
  if (state.arrival) state.arrival = { ...state.arrival, id: randomUUID() }
  if (state.round.questionId) {
    state.round.attemptId = randomUUID()
    for (const effect of state.effects) {
      if (effect.attemptId !== undefined) effect.attemptId = state.round.attemptId
    }
  }
  if (state.minigame?.phase === 'countdown' || state.minigame?.phase === 'playing') {
    state.minigame = {
      ...state.minigame,
      matchId: randomUUID(),
      phase: 'ready',
      participants: [],
      startsAt: undefined,
      endsAt: undefined,
      endedAt: undefined,
      results: undefined,
      crews: undefined,
      status: undefined,
      canSkip: undefined,
    }
  }
  if (state.minigame?.matchId !== state.autoMatch) delete state.autoMatch
}

export function persistedSnapshot(state: State) {
  return {
    version: 2 as const,
    state: {
      grouping: state.grouping,
      night: state.night,
      players: state.players.map(({ connected, ...player }) => player),
      teams: state.teams,
      scores: state.scores,
      game: { id: state.game.id, options: state.game.options },
      items: state.items,
      effects: state.effects.filter((e) => e.attemptId === undefined),
      setlist: state.setlist,
      round: { value: state.round.value, played: state.round.played },
      mirrorFragments: state.mirrorFragments,
      answerWindowSec: state.answerWindowSec,
      choiceSec: state.choiceSec,
      revealSec: state.revealSec,
      autoplay: state.autoplay,
      sound: state.sound,
      minigame: state.minigame && (state.minigame.phase === 'ready' || state.minigame.phase === 'results')
        ? { ...state.minigame, canSkip: undefined }
        : state.minigame
          ? { ...state.minigame, matchId: randomUUID(), phase: 'ready' as const, participants: [], startsAt: undefined, endsAt: undefined, endedAt: undefined, results: undefined, crews: undefined, status: undefined, canSkip: undefined }
          : undefined,
    },
  }
}
