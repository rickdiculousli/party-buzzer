import { introductionFor } from '../shared/arrival.ts'
import { scoreKey } from '../shared/scoring.ts'
import type { HostAction, PlayerId, State } from '../shared/protocol.ts'
import type { GameSnapshot } from './snapshot.ts'

export type ReaderSnapshot = { pack: string; pos: [string, number][]; played: boolean }

export type WrongMeta = {
  questionId: string
  playerId: PlayerId
  name: string
  transcript?: string
  points: number
  neg: number
}

export type UndoStep = HostAction | { a: 'results'; id: string }

export type UndoEntry = {
  id: number
  snapshot: GameSnapshot
  label: string
  step: UndoStep['a']
  merge?: string
  reader?: ReaderSnapshot
  wrongMeta?: WrongMeta
}

const signed = (n: number) => (n > 0 ? ` +${n}` : n < 0 ? ` −${-n}` : '')
const onOff = (on: boolean) => (on ? 'on' : 'off')

export function mergeKey(step: UndoStep): string | undefined {
  switch (step.a) {
    case 'setValue':
    case 'setAnswerWindow':
    case 'setChoiceTime':
    case 'setRevealTime':
      return step.a
    case 'setAutoplay':
      return `setAutoplay:${step.on}`
    case 'setScore':
      return `setScore:${step.key}`
    case 'rename':
      return `rename:${step.playerId}`
  }
}

function endedBlock(before: GameSnapshot, after: State): string | null {
  const ended = before.setlist && after.setlist && after.setlist.at > before.setlist.at ? before.setlist.blocks[before.setlist.at] : undefined
  return ended ? `Ended block ${before.setlist!.at + 1} · ${introductionFor(ended.game).title}` : null
}

export function undoLabel(step: UndoStep, before: GameSnapshot, after: State): string {
  const name = (id: string) =>
    after.players.find((p) => p.id === id)?.name ?? before.players.find((p) => p.id === id)?.name ?? '?'
  const keyName = (key: string) =>
    after.teams.find((t) => t.id === key)?.name ?? before.teams.find((t) => t.id === key)?.name ?? name(key)
  const leaderDelta = () => {
    const leader = before.round.order[0]
    if (!leader) return { who: '?', delta: 0 }
    const key = scoreKey(after, leader.playerId)
    return { who: leader.name, delta: (after.scores[key] ?? 0) - (before.scores[key] ?? 0) }
  }
  const minigame = (id: string | undefined) => (id ? introductionFor(id).title : 'the match')

  switch (step.a) {
    case 'correct': {
      const { who, delta } = leaderDelta()
      return `Correct · ${who}${signed(delta)}`
    }
    case 'wrong': {
      const { who, delta } = leaderDelta()
      return `Wrong · ${who}${signed(delta)}`
    }
    case 'arm': return 'Armed'
    case 'next': return endedBlock(before, after) ?? 'Next question'
    case 'timeUp': return 'Time up'
    case 'rebound': return 'Reopened'
    case 'resetRound': return 'Reset the round'
    case 'settleAnswers': return 'Settled the question'
    case 'countLink': {
      const key = scoreKey(after, step.playerId)
      return `Counted ${name(step.playerId)}${signed((after.scores[key] ?? 0) - (before.scores[key] ?? 0))}`
    }
    case 'setValue': return `Value ${after.round.value}`
    case 'setScore': return `Score · ${keyName(step.key)} ${after.scores[step.key] ?? 0}`
    case 'rename': {
      const was = before.players.find((p) => p.id === step.playerId)?.name ?? '?'
      return `Renamed ${was} to ${name(step.playerId)}`
    }
    case 'kick': return `Removed ${before.players.find((p) => p.id === step.playerId)?.name ?? '?'}`
    case 'setGrouping': return `Teams ${onOff(after.grouping === 'teams')}`
    case 'addTeam': return `Added ${step.name}`
    case 'assign':
      return step.teamId ? `${name(step.playerId)} to ${keyName(step.teamId)}` : `${name(step.playerId)} off teams`
    case 'setMode': return `Mode · ${after.games.find((g) => g.id === step.id)?.name ?? step.id}`
    case 'setMirror': return `Mirror ${onOff(after.mirrorFragments)}`
    case 'setAutoplay':
      return before.autoplay.on === after.autoplay.on ? 'Changed autoplay times' : `Autoplay ${onOff(after.autoplay.on)}`
    case 'setAnswerWindow': return `Answer window ${after.answerWindowSec} s`
    case 'setChoiceTime': return `Choice time ${after.choiceSec} s`
    case 'setRevealTime': return `Reveal time ${after.revealSec} s`
    case 'openDuel': return 'Opened duel'
    case 'closeDuel': {
      const pair = after.duel?.seated
      return pair ? `Seated ${name(pair[0])} and ${name(pair[1])}` : 'Seated the duel'
    }
    case 'cancelDuel': return 'Cancelled duel'
    case 'setSetlist': return 'Setlist edited'
    case 'clearSetlist': return 'Cleared setlist'
    case 'setlistJump': {
      const list = after.setlist
      return !list || list.at >= list.blocks.length ? 'Skipped to the finale' : `Skipped to block ${list.at + 1}`
    }
    case 'prepareMinigame': return `Opened ${minigame(step.id)}`
    case 'startMinigame': return `Started ${minigame(before.minigame?.id)}`
    case 'skipMinigameIntro': return `Skipped ${minigame(before.minigame?.id)} tutorial`
    case 'cancelMinigame': return `Cancelled ${minigame(before.minigame?.id)}`
    case 'closeMinigame': return endedBlock(before, after) ?? `Closed ${minigame(before.minigame?.id)}`
    case 'results': return `${minigame(step.id)} results`
    case 'closeArrival': return 'Continued'
    case 'openLobby': return 'Opened the lobby'
    case 'clearNight': return 'Cleared night'
    case 'undo':
    case 'undoTo': return 'Undo'
    case 'overrideCorrect': return 'Awarded correct'
    case 'pause': return 'Paused'
    case 'resume': return 'Resumed'
    case 'rewindQuestion': return 'Rewound question'
  }
}
