import { isPenalty, type MinigameId, type MinigamePhase, type QuestionKind, type State } from './protocol.ts'
import { scoresOf, titleFor, wallOf, type Light, type Moment } from './wall.ts'
import { arrivalPresentation } from './arrival.ts'
import { pickers } from './choice.ts'
import { formatNumber } from './closest.ts'

export type DeskClock = { until: number; label: string }

export type DeskBoard = {
  moment: Moment
  light: Light
  label: string
  sub: string
  match: { id: MinigameId; phase: MinigamePhase } | null
  countdown: DeskClock | null
  headline: string | null
  clock: DeskClock | null
  heard: { name: string; transcript: string; hit: boolean } | null
  players: { connected: number; total: number }
  question: {
    read: string
    unread: string
    now: boolean
    answer: string
    onBoard: boolean
    position: string
    kind?: QuestionKind
    choices?: string[]
    correct?: number
  } | null
}

const MATCH_LABEL: Record<MinigamePhase, string> = { ready: 'Ready up', countdown: 'Starting', playing: 'Playing', results: 'Results' }

function words(state: State, m: Moment): [string, string] {
  const r = state.round
  const pts = (n: number) => (n > 0 ? `+${n}` : `${n}`)
  const count = (got: Record<string, number> | undefined, verb: string) => {
    const who = pickers(state)
    return `${who.filter((id) => got?.[id] !== undefined).length} of ${who.length} ${verb}`
  }
  switch (m) {
    case 'arrival:lobby': return ['Lobby', 'Phones test their buzzers']
    case 'arrival:introduction': {
      const shown = arrivalPresentation(state)
      return ['Title card', shown?.kind === 'introduction' ? shown.title : '']
    }
    case 'block:title': return ['Title card', titleFor(state, m)?.title ?? '']
    case 'block:scores': return ['Scores', scoresOf(state)?.title ?? '']
    case 'choice:listening':
    case 'closest:listening': return ['Question', 'The room is listening']
    case 'choice:picking': return ['Picking', count(r.picks, 'picked')]
    case 'choice:reveal': return ['Reveal', r.choices?.[r.correct ?? -1] ?? '']
    case 'closest:guessing': return ['Guessing', count(r.guesses, 'guessed')]
    case 'closest:reveal': return ['Reveal', r.truth === undefined ? '' : formatNumber(r.truth, r.guessing?.plain)]
    case 'answer:judging': return ['Answering', r.spoken?.name ?? '']
    case 'answer:locked': return ['Answering', r.order[0]?.name ?? 'Nobody buzzed']
    case 'verdict:hold': return ['Hold', `${r.award?.name ?? 'A miss'} · rebound next`]
    case 'verdict:award': return ['Correct', r.award ? `${r.award.name} ${pts(r.award.points)}` : '']
    case 'verdict:penalty': return ['Miss', r.award ? `${r.award.name}${r.award.points ? ` ${pts(r.award.points)}` : ''}` : '']
    case 'verdict:unanswered': return ['Unanswered', 'Nobody got it']
    case 'duel:nominating': return ['Duel vote', 'The room picks two']
    case 'duel:dead': return ['Duel dead', 'Both seated players missed']
    case 'duel:faceoff': {
      const seated = (state.duel?.seated ?? r.buzzable ?? []).map((id) => state.players.find((p) => p.id === id)?.name ?? '?')
      return ['Duel', seated.join(' vs ')]
    }
    case 'buzz:collecting': return ['Buzzes', r.order[0]?.name ?? '']
    case 'buzz:open': return ['Open', 'The room can buzz']
    case 'buzz:arming': return ['Standing by', 'The buzzers are about to open']
    case 'idle:finale': return ['Finale', 'The podium']
    case 'idle:ready': return ['Standings', 'Between questions']
    case 'idle:welcome': return ['Welcome', 'Join code up']
  }
}

function countdownOf(state: State, m: Moment, wall: ReturnType<typeof wallOf>): DeskClock | null {
  const mg = state.minigame
  if (mg?.phase === 'countdown' && mg.startsAt !== undefined) return { until: mg.startsAt, label: 'Match starts' }
  if (mg?.phase === 'playing' && mg.endsAt !== undefined) return { until: mg.endsAt, label: 'Match ends' }
  if (mg) return null
  const r = state.round
  if (r.judge?.until !== undefined) return { until: r.judge.until, label: 'Answer window' }
  if (m === 'buzz:arming') return { until: r.armedAt, label: 'Arm delay' }
  if (!wall.countdown) return null
  const label = m === 'choice:picking' ? 'Picking closes' : m === 'closest:guessing' ? 'Guessing closes' : 'Buzzers close'
  return { until: wall.countdown.until, label }
}

function questionOf(state: State): DeskBoard['question'] {
  const q = state.desk?.question
  if (!q) return null
  const r = state.round
  const text = q.fragments.join(' ')
  const shown = q.now ? r.fragments ?? [] : []
  const n = shown.reduce((sum, part, i) => sum + (i ? 1 : 0) + Math.min(part.length, q.fragments[i]?.length ?? 0), 0)
  const answer = q.kind === 'closest' && q.unit ? `${q.answer} ${q.unit}` : q.answer
  const onBoard = q.now && (r.answer !== undefined || r.correct !== undefined || r.truth !== undefined)
  return {
    read: text.slice(0, n),
    unread: text.slice(n),
    now: q.now,
    answer,
    onBoard,
    position: `${q.now ? 'Question' : 'Up next'} ${q.index + 1} of ${q.total}`,
    ...(q.kind && { kind: q.kind }),
    ...(q.choices && { choices: q.choices, correct: q.correct }),
  }
}

function statusOf(state: State): Pick<DeskBoard, 'headline' | 'clock'> {
  const mg = state.minigame
  if (!mg) return { headline: state.game.status?.headline ?? null, clock: null }
  const name = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const head = mg.status?.find((line) => line.role === 'headline')
  const tick = mg.status?.find((line) => line.role === 'clock' && line.until !== undefined)
  return {
    headline: head ? [head.players?.map(name).join(' & '), head.text].filter(Boolean).join(' ') : null,
    clock: tick ? { until: tick.until!, label: tick.text }
      : mg.phase === 'playing' && mg.endsAt !== undefined ? { until: mg.endsAt, label: 'Match clock' } : null,
  }
}

export function deskBoardOf(state: State, open: boolean): DeskBoard {
  const wall = wallOf(state, { open, settled: true, retired: isPenalty(state.round.award) })
  const mg = state.minigame
  const [label, sub] = mg ? [MATCH_LABEL[mg.phase], ''] : words(state, wall.moment)
  const spoken = state.round.spoken
  return {
    moment: wall.moment,
    light: mg ? 'standby' : wall.light,
    label,
    sub,
    match: mg ? { id: mg.id, phase: mg.phase } : null,
    countdown: countdownOf(state, wall.moment, wall),
    ...statusOf(state),
    heard: spoken && !mg ? { name: spoken.name, transcript: spoken.transcript, hit: spoken.hit } : null,
    players: { connected: state.players.filter((p) => p.connected).length, total: state.players.length },
    question: mg ? null : questionOf(state),
  }
}
