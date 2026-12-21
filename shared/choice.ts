import type { PlayerId, State } from './protocol.ts'

export const LETTERS = 'ABCDEF'

export const CHOICE_GUARD_MS = 100

export function pickGuarded(openedAt: number, now: number): boolean {
  return now - openedAt < CHOICE_GUARD_MS
}

export function pickers(state: State): PlayerId[] {
  const r = state.round
  return state.players
    .filter((p) => p.connected)
    .filter((p) => !r.buzzable || r.buzzable.includes(p.id))
    .filter((p) => !state.effects.some((e) => e.kind === 'frozen' && e.playerId === p.id && e.attemptId === r.attemptId))
    .map((p) => p.id)
}

export function allPicked(state: State): boolean {
  const who = pickers(state)
  return who.length > 0 && who.every((id) => state.round.picks?.[id] !== undefined)
}

export const CHOICE_REVEAL = { leadMs: 350, fallStepMs: 420, fallMs: 320, holdMs: 520, travelMs: 620, handoffMs: 150, namesGapMs: 240, nameStepMs: 240, namesMaxMs: 1200, settleMs: 800 }

export type ChoiceTimes = {
  fallAt: number[]
  litAt: number
  headlineAt: number
  lightAt: number
  namesAt: number
  stampAt: number
  restAt: number
  doneAt: number
  stepMs: number
}

export function choiceTimes(wrong: number, names: number): ChoiceTimes {
  const r = CHOICE_REVEAL
  const fallAt = Array.from({ length: Math.max(0, wrong) }, (_, i) => r.leadMs + i * r.fallStepMs)
  const litAt = fallAt.length ? fallAt[fallAt.length - 1] + r.fallMs : r.leadMs
  const headlineAt = litAt + r.holdMs
  const lightAt = headlineAt + r.travelMs
  const namesAt = lightAt + r.namesGapMs
  const stepMs = Math.min(r.nameStepMs, Math.floor(r.namesMaxMs / Math.max(1, names)))
  const stampAt = namesAt + names * stepMs
  const restAt = stampAt + 2 * r.nameStepMs
  return { fallAt, litAt, headlineAt, lightAt, namesAt, stampAt, restAt, doneAt: restAt + r.settleMs, stepMs }
}

export function optionsText(choices: string[]): string {
  return choices.map((c, i) => `${LETTERS[i]}, ${c}.`).join(' ')
}
