import type { InkPrivate, InkShared, InkStepView, InkTeamName, PlayerId } from '../../../shared/protocol.ts'
import type { Clock, MinigameDefinition } from '../definition.ts'
import { validPoints } from '../../../shared/protocol.ts'
import { lobbyStartable, teamMembers } from '../../../shared/legality.ts'
import { INK_CARDS_PATH, INK_SAMPLE_PATH, loadInkDeck, type InkCards } from './cards.ts'
import { TEAMS, type InkStep, type InkWorld } from './types.ts'
import {
  INK_WIN_POINTS, applyInk, createInkWorld, inkFinished, inkResults, inkTarget, peekTargets, roleOf,
} from './world.ts'

const STEP_MS = 50
const PAD_EVERY_TICKS = 20
const DISCRETE = new Set(['pickWord', 'vote', 'force', 'keep', 'stroke', 'undo', 'stop', 'done', 'endClue', 'letter'])

const sendsPad = (w: InkWorld) => w.padVersion !== w.sentVersion || w.tick >= w.nextPadTick

function stepView(w: InkWorld): InkStepView {
  const s = w.step
  switch (s.at) {
    case 'peekPick': return { at: 'peekPick', targets: peekTargets(w) }
    case 'peekWrite': return { at: 'peekWrite', team: s.team, row: s.row, from: s.from }
    case 'choose': return { at: 'choose', canRedraw: !w.redrawn[w.turn] }
    case 'keep': return { at: 'keep' }
    case 'clue': return { at: 'clue', stopped: s.stopped }
    default: return s
  }
}

function shared(w: InkWorld, clock: Clock): InkShared {
  const live: InkShared['live'] = []
  for (const [player, points] of Object.entries(w.live)) {
    const target = inkTarget(w, player)
    if (target) live.push({ player, team: target.team, row: target.row, points })
  }
  return {
    roster: w.roster,
    turn: w.turn,
    row: w.row,
    step: stepView(w),
    ...(sendsPad(w) ? { pad: w.pad } : {}),
    live,
    discard: { sun: w.discard.sun.map((id) => w.cards.prompts[id]), moon: w.discard.moon.map((id) => w.cards.prompts[id]) },
    deck: w.deck.length,
    secret: w.step.at === 'over' ? w.secret : null,
    miss: w.miss && { team: w.miss.team, row: w.miss.row, holder: w.miss.holder, at: clock(w.miss.tick * STEP_MS) },
  }
}

const voting = (step: InkStep) => step.at === 'choose' || step.at === 'offer' || step.at === 'peekPick'

const teamName = (team: InkTeamName | null) => team === 'sun' ? 'Sun' : team === 'moon' ? 'Moon' : 'Nobody'

export function inkTeamWord(step: InkStep, turn: InkTeamName, team: InkTeamName): string {
  switch (step.at) {
    case 'choosing': return 'choosing'
    case 'over': return step.winner === null ? 'out of rows' : step.winner === team ? 'won' : 'lost'
    case 'peekWrite': return step.team === team ? 'peeking' : 'waiting'
    case 'peekPick': return team === turn ? 'picking a peek' : 'waiting'
    case 'choose': return team === turn ? 'voting' : 'waiting'
    case 'offer': return team === turn ? 'offering' : 'waiting'
    case 'keep': return team === turn ? 'keeping' : 'waiting'
    case 'clue': return team === turn ? 'drawing' : 'waiting'
    case 'guess': return team === turn ? 'guessing' : 'waiting'
  }
}

function personal(w: InkWorld, playerId: PlayerId): InkPrivate | null {
  const me = roleOf(w, playerId)
  if (!me) return null
  const card = (id: number) => ({ id, text: w.cards.prompts[id] })
  const s = w.step
  const ours = me.team === w.turn
  const writer = me.role === 'writer'
  const undo = w.undoable
  const target = inkTarget(w, playerId)
  return {
    me,
    hand: writer ? [] : w.hands[me.team].map(card),
    votes: w.votes.filter(() => ours).map(({ player, choice }) => ({ player, choice })),
    asked: w.asked[me.team].map((id) => w.cards.prompts[id]),
    offered: ours && s.at === 'keep' ? s.offered.map(card) : [],
    kept: ours && s.at === 'clue' ? w.cards.prompts[s.prompt] : null,
    wordCard: writer && s.at === 'choosing' ? w.wordCard : [],
    picks: writer && s.at === 'choosing' ? w.picks : {},
    canUndo: !!undo && !!target && undo.player === playerId && undo.team === target.team && undo.row === target.row,
    inkOps: w.inkOps[playerId] ?? 0,
  }
}

function touchable(w: InkWorld, playerId: PlayerId, target: string): boolean {
  const me = roleOf(w, playerId)
  if (!me) return false
  const [kind, ...rest] = target.split(':')
  const value = rest.join(':')
  if (w.step.at === 'choosing') {
    return me.role === 'writer' && kind === 'word' && w.wordCard[Number(value)] !== undefined
  }
  if (me.role !== 'guesser' || me.team !== w.turn) return false
  if (w.step.at === 'choose') return kind === 'vote' && (value === 'ask' || value === 'guess' || (value === 'redraw' && !w.redrawn[w.turn]))
  if (w.step.at === 'offer') return kind === 'card' && w.hands[w.turn].includes(Number(value))
  if (w.step.at === 'peekPick') return kind === 'row' && peekTargets(w).includes(value)
  return false
}

export function makeInk(load: () => InkCards | string, rand: () => number = Math.random): MinigameDefinition<InkWorld> {
  let cards: InkCards | null = null
  return {
    stepMs: STEP_MS,
    untimed: true,
    stakes: () => `${INK_WIN_POINTS} ${INK_WIN_POINTS === 1 ? 'point' : 'points'} to each on the winning team`,
    prepare() {
      const loaded = load()
      if (typeof loaded === 'string') return 'ink-cards'
      cards = loaded
      return null
    },
    startable: lobbyStartable,
    sides(_seed, participants, _options, lobby, room) {
      const joined = room.players.map((p) => p.id).filter((id) => participants.includes(id))
      const picking = joined.filter((id) => !lobby.teams[id])
      return [
        { id: 'sun', name: 'Sun', color: 'var(--team-sun)', members: teamMembers(lobby, joined, 'sun').map((id) => ({ id })) },
        { id: 'moon', name: 'Moon', color: 'var(--team-moon)', members: teamMembers(lobby, joined, 'moon').map((id) => ({ id })) },
        ...(picking.length ? [{ id: 'picking', name: 'Picking a team', members: picking.map((id) => ({ id })) }] : []),
      ]
    },
    create(_seed, participants, _options, lobby) {
      return { world: createInkWorld({ rand, cards: cards!, lobby, participants }) }
    },
    finished: inkFinished,
    classify(input) {
      const i = input as { kind?: unknown; at?: unknown; points?: unknown; index?: unknown; choice?: unknown; prompt?: unknown; value?: unknown } | null
      if (i?.kind === 'ink') return validPoints(i.points) ? 'continuous' : null
      if (typeof i?.kind !== 'string' || !DISCRETE.has(i.kind) || typeof i.at !== 'number' || !Number.isFinite(i.at)) return null
      if (i.kind === 'stroke' && !validPoints(i.points)) return null
      if (i.kind === 'pickWord' && !Number.isInteger(i.index)) return null
      if (i.kind === 'vote' && typeof i.choice !== 'string') return null
      if (i.kind === 'keep' && !Number.isInteger(i.prompt)) return null
      if (i.kind === 'letter' && typeof i.value !== 'string') return null
      return 'discrete'
    },
    apply: (world, playerId, input) => applyInk(world, playerId, input),
    step(world) { world.tick++ },
    afterFrame(world) {
      if (!sendsPad(world)) return
      world.sentVersion = world.padVersion
      world.nextPadTick = world.tick + PAD_EVERY_TICKS
    },
    tick: (world) => world.tick,
    boardFrame: (world, clock) => shared(world, clock),
    playerFrame(world, playerId, clock) {
      const mine = personal(world, playerId)
      if (!mine) return null
      const view = shared(world, clock)
      return { ...view, ...mine, secret: mine.me.role === 'writer' ? world.secret : view.secret }
    },
    results: inkResults,
    hostStatus(world) {
      const step = world.step
      const team = step.at === 'peekWrite' ? step.team : world.turn
      const text = step.at === 'choosing' ? 'Writers choosing their cards'
        : step.at === 'over' ? (step.winner === null ? 'Out of rows' : `${teamName(step.winner)} won`)
        : voting(step) ? `${teamName(team)}'s turn · ${new Set(world.votes.map((v) => v.player)).size} of ${world.roster[team].guessers.length} voted`
        : `${teamName(team)}'s turn · ${inkTeamWord(step, world.turn, team)}`
      return [{ text, role: 'headline' }]
    },
    hostRows(world) {
      const step = world.step
      const up = step.at === 'choosing' || step.at === 'over' ? null : step.at === 'peekWrite' ? step.team : world.turn
      const voted = new Set(voting(step) ? world.votes.map((v) => v.player) : [])
      return (up ? [up, ...TEAMS.filter((team) => team !== up)] : TEAMS).flatMap((team) =>
        [world.roster[team].writer, ...world.roster[team].guessers].map((id) => ({
          players: [id],
          ...(id === world.roster[team].writer ? { word: 'writer' } : voted.has(id) && { word: 'voted', tone: 'done' as const }),
          side: { name: teamName(team), key: team },
        })))
    },
    touchAudience(world, playerId, target) {
      if (!touchable(world, playerId, target)) return null
      if (world.step.at === 'choosing') {
        return { players: Object.values(world.roster).map((team) => team.writer), board: false }
      }
      const { writer, guessers } = world.roster[world.turn]
      return { players: [writer, ...guessers], board: target.startsWith('row:') }
    },
  }
}

export const ink = makeInk(() => loadInkDeck(INK_CARDS_PATH, INK_SAMPLE_PATH))
