import type { ActionResult, HostAction, ScoreKey, State } from '../shared/protocol.ts'
import { isMinigameId } from '../shared/protocol.ts'
import type { Refusal } from '../shared/legality.ts'
import { MINIGAME_INFO } from './minigame-info.ts'
import { placed } from '../shared/scoring.ts'
import { ordinal } from '../shared/recap.ts'

export const REFUSAL_TEXT: Record<Refusal, string> = {
  'not-idle': 'Finish the current round first.',
  'no-leader': 'Wait for a buzz before judging.',
  'already-scored': 'Already scored — press Undo first to change it.',
  'nothing-held': 'No rebound waiting.',
  'no-duel': 'No active duel.',
  'duel-seated': 'Duelists are already seated — cancel to end the duel.',
  'duel-no-pair': 'A duel needs two players (on different teams in team mode).',
  'unknown-mode': 'Unknown game mode.',
  'unknown-duel-rule': 'Unknown duel rule.',
  'no-setlist': 'No setlist loaded.',
  'no-players': 'Waiting for players to join.',
  'minigame-active': 'Close the active minigame first.',
  'unpicked': 'Waiting for everyone to pick a team.',
  'team-too-small': 'Each team needs at least two players.',
  'ink-cards': 'Phantom Ink needs packs/phantom-ink.txt with at least 16 P: prompts and one W: word card.',
  'too-few-players': 'This game needs at least two players.',
  'sketch-words': 'Sketch needs packs/sketch-words.txt with at least three words per player.',
  'no-choice': 'No choice question is active.',
  'no-guessing': 'No closest question is active.',
  'not-open': 'Only available while buzzers are open with no buzzes.',
  'arrival-changed': 'Already moved past that screen.',
  'introduction-active': 'Dismiss the title card first.',
  'reading-active': 'Stop the reader first.',
  'duel-active': 'Finish or cancel the active duel first.',
  'duel-nominating': 'Seat two duelists or cancel the duel first.',
  'no-undo-step': 'That step is no longer in history.',
  'no-pack': 'No pack loaded to rewind.',
}

export function actionFeedback(action: HostAction['a'] | 'loadSetlist', result: ActionResult): string | null {
  if (result.status === 'refused') return REFUSAL_TEXT[result.reason]
  if (result.status === 'failed') return result.message
  if (result.status === 'unchanged' && action === 'undo') return 'No steps to undo.'
  return null
}

export const hueColor = (hue: number) => `var(--id-${hue})`

export function chunks(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < words.length; ) {
    const n = out.length % 3 === 0 ? 1 : 2
    out.push(words.slice(i, i + n).join(' '))
    i += n
  }
  return out
}

export type Standing = { key: ScoreKey; label: string; color: string; score: number; away?: boolean; place?: number }

export function standings(state: State, sorted = true): Standing[] {
  const rows: Standing[] =
    state.grouping === 'teams'
      ? state.teams.map((t) => ({ key: t.id, label: t.name, color: t.color, score: 0 }))
      : state.players.map((p) => ({ key: p.id, label: p.name, color: hueColor(p.hue), score: 0, away: !p.connected }))
  const withScores = placed(rows.map((r) => ({ ...r, score: state.scores[r.key] ?? 0 })))
  return sorted ? withScores.sort((a, b) => b.score - a.score) : withScores
}

export function windowAround<T>(rows: readonly T[], at: number, size = 3): { start: number; rows: T[] } {
  const start = Math.max(0, Math.min(Math.max(0, at) - Math.floor(size / 2), rows.length - size))
  return { start, rows: rows.slice(start, start + size) }
}

export function setlistPosition(state: Pick<State, 'setlist' | 'games'>): string | null {
  const list = state.setlist
  const block = list?.blocks[list.at]
  if (!block) return null
  const position = `Block ${list.at + 1}/${list.blocks.length}`
  if (isMinigameId(block.game)) return `${MINIGAME_INFO[block.game].name} · ${position}`
  const mode = state.games.find((game) => game.id === block.game)?.name ?? block.game
  return `${mode} · ${position} · Question ${list.done + 1}/${block.count}`
}

export const playerName = (state: State, playerId: string) =>
  state.players.find((player) => player.id === playerId)?.name ?? '?'

export function colorForPlayer(state: State, playerId: string): string {
  const player = state.players.find((p) => p.id === playerId)
  const team = state.grouping === 'teams' ? state.teams.find((t) => t.id === player?.teamId) : undefined
  return team?.color ?? (player ? hueColor(player.hue) : 'var(--dim)')
}

export function packLabel(state: State, pack: string): string {
  const cost = state.packCost[pack]
  if (cost === undefined) return pack
  return cost ? `${pack} — ~${credits(cost)} credits` : `${pack} — paid`
}

export function credits(chars: number): string {
  return Math.round(chars * 0.55).toLocaleString()
}

export { ordinal }

export const rankClass = (r: { place?: number; score: number }) =>
  r.place && r.place <= 3 && r.score > 0 ? `rank rank--${r.place}` : 'rank'

export const placeLabel = (r: { place?: number }) => (r.place ? ordinal(r.place) : '')
