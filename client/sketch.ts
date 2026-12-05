import type { MinigameFrame, SketchEnd, SketchShared, State } from '../shared/protocol.ts'
import type { MatchLight } from './minigames.tsx'
import { recipeFor } from './cues.ts'
import type { Cue, PlayOpts } from './sound.ts'
import type { Layer, Recipe } from './synth.ts'
import { colorForPlayer, ordinal } from './ui.ts'

export { ordinal }

export type SketchView = SketchShared & { matchId: string; tick: number; serverTime: number; close?: number }

export const MISS_GAP_MS = 120
export const COMPLETES_MS = 110
const TICK_FROM = 5
export const LAST_SECONDS = TICK_FROM
const LAST_FROM = 3
const NEAR = 1.03
const PLACE_RATES = [1, 1.122, 1.335, 1.498, 1.682, 2]
const END_CUE: Record<SketchEnd, Cue> = { all: 'sketch-all', timeup: 'sketch-timeup', pass: 'sketch-pass' }

export const SKETCH_RULES = 'One player draws and everyone else types guesses. Faster guesses score more, and the drawer scores for everyone who gets it.'

export type SketchCue = { cue: Cue } & PlayOpts

const bellOf = (place: number) => recipeFor('sketch-got')![0].freq! * PLACE_RATES[Math.min(Math.max(0, place), PLACE_RATES.length - 1)]

const tuned = (l: Layer, k: number): Layer => ({
  ...l,
  ...(l.freq !== undefined && { freq: l.freq * k }),
  ...(l.freqTo !== undefined && { freqTo: l.freqTo * k }),
  ...(l.filter && { filter: { ...l.filter, freq: l.filter.freq * k, ...(l.filter.freqTo !== undefined && { freqTo: l.filter.freqTo * k }) } }),
})

export function rightFrom(bell: number, recipe = recipeFor('sketch-right')!): Recipe {
  const from = recipe[0].freq!
  const land = recipe.find((l) => (l.delay ?? 0) > 0)!.freq!
  const up = 2 ** Math.max(0, Math.floor(Math.log2((bell * NEAR) / land)) + 1)
  return recipe.map((l) => tuned(l, (l.delay ?? 0) > 0 ? up : bell / from))
}

export function allAbove(bell: number, recipe = recipeFor('sketch-all')!): Recipe {
  const tones = recipe.filter((l) => l.fm).map((l) => ({ at: l.delay ?? 0, freq: l.freq! }))
  const first = tones.find((t) => t.freq > bell * NEAR) ?? tones[tones.length - 1]
  const toneOf = (l: Layer) => Math.max(...tones.filter((t) => t.at <= (l.delay ?? 0)).map((t) => t.at))
  return recipe.filter((l) => toneOf(l) >= first.at).map((l) => ({ ...l, delay: (l.delay ?? 0) - first.at }))
}

export const secondsLeft = (endsAt: number, now: number) => Math.max(0, Math.ceil((endsAt - now) / 1000))
const hidden = (blanks: string) => blanks.split('_').length - 1
const newest = (list: { seq: number }[]) => Math.max(0, ...list.map((entry) => entry.seq))

export function sketchCues(prev: SketchView | null, next: SketchView, who: 'board' | string): SketchCue[] {
  if (!prev || prev.matchId !== next.matchId) return []
  const board = who === 'board'
  const drawer = next.drawer === who
  const turnStart = next.step === 'choosing' && (next.turn !== prev.turn || (prev.tick === 0 && next.tick > 0))
  const sameTurn = next.turn === prev.turn
  const out: SketchCue[] = []

  if (turnStart && board) out.push({ cue: 'sketch-turn' })
  if (turnStart && drawer) out.push({ cue: 'sketch-yours' })
  if (!sameTurn) return out

  if (board && prev.step === 'choosing' && next.step === 'drawing') out.push({ cue: 'sketch-go' })
  if (board && newest(next.misses) > newest(prev.misses)) out.push({ cue: 'sketch-miss' })

  const top = newest(prev.correct)
  next.correct.forEach((entry, place) => {
    if (entry.seq <= top) return
    const rateScale = PLACE_RATES[Math.min(place, PLACE_RATES.length - 1)]
    if (board || drawer) out.push({ cue: 'sketch-got', rateScale })
    else if (entry.player === who) out.push({ cue: 'sketch-right', recipe: rightFrom(bellOf(place)) })
  })

  if (!board && !drawer && (next.close ?? 0) > (prev.close ?? 0)) out.push({ cue: 'sketch-close' })
  if (!board) return out

  if (prev.step === 'drawing' && next.step === 'drawing') {
    if (prev.blanks && hidden(next.blanks) < hidden(prev.blanks)) out.push({ cue: 'sketch-hint' })
    const before = secondsLeft(prev.endsAt, prev.serverTime)
    const after = secondsLeft(next.endsAt, next.serverTime)
    if (after < before && after >= 1 && after <= TICK_FROM) out.push({ cue: after <= LAST_FROM ? 'tick-last' : 'sketch-tick' })
  }
  if (prev.step === 'drawing' && next.step === 'reveal' && next.end)
    out.push(next.end === 'all' ? { cue: END_CUE.all, offsetMs: COMPLETES_MS, recipe: allAbove(bellOf(next.correct.length - 1)) } : { cue: END_CUE[next.end] })
  if (prev.step !== 'over' && next.step === 'over') out.push({ cue: 'sketch-over' })
  return out
}

export function stepLine(v: Pick<SketchShared, 'step' | 'drawer' | 'end'>, nameOf: (id: string) => string): string {
  switch (v.step) {
    case 'choosing': return `${nameOf(v.drawer)} is choosing a word`
    case 'drawing': return `${nameOf(v.drawer)} is drawing`
    case 'reveal': return v.end === 'pass' ? `${nameOf(v.drawer)} passed` : v.end === 'all' ? 'Everyone got it' : "Time's up"
    case 'over': return 'Match over'
  }
}

export type RevealTone = 'won' | 'none' | 'pass'
export const GOT_LIGHT_MS = 1_000

export function sketchLight(state: State, frame: MinigameFrame | null, now: number): MatchLight {
  const session = state.minigame
  if (session?.phase === 'ready') return { light: 'house' }
  if (session?.phase === 'results') return { light: 'show' }
  if (frame?.id !== 'sketch' || frame.role !== 'board') return { light: 'standby' }
  const spot = { light: 'spot' as const, color: colorForPlayer(state, frame.drawer) }
  if (frame.step === 'choosing') return spot
  if (frame.step !== 'drawing') return { light: frame.correct.length ? 'gold' : frame.end === 'pass' ? 'standby' : 'red' }
  const start = frame.endsAt - (session?.options.drawSec ?? 80) * 1000
  const got = Math.max(0, ...frame.correct.map((c) => start + c.ms + GOT_LIGHT_MS))
  if (now < got) return { light: 'gold', until: got }
  const last = frame.endsAt - LAST_SECONDS * 1000
  return now >= last ? { light: 'clock' } : { ...spot, until: last }
}

export const revealTone = (v: Pick<SketchShared, 'end' | 'correct'>): RevealTone => v.correct.length ? 'won' : v.end === 'pass' ? 'pass' : 'none'

export function revealStamp(v: Pick<SketchShared, 'end' | 'correct'>): string {
  if (v.correct.length) return `${v.correct.length} got it`
  return v.end === 'pass' ? 'Passed' : 'Nobody'
}

export type ChatLine = { seq: number; player: string; text: string }

export function pushChat(lines: ChatLine[], incoming: ChatLine[], max: number): { lines: ChatLine[]; evicted: ChatLine[] } {
  const all = [...lines, ...[...incoming].sort((a, b) => a.seq - b.seq)]
  const cut = Math.max(0, all.length - max)
  return { lines: all.slice(cut), evicted: all.slice(0, cut) }
}

export type PlateStep = 'large' | 'mid' | 'dense'
const LARGE_UP_TO = 6
const MID_UP_TO = 9
export const plateStep = (rows: number): PlateStep => rows <= LARGE_UP_TO ? 'large' : rows <= MID_UP_TO ? 'mid' : 'dense'
export const FEW_UP_TO = 2

export function wordSpans(text: string): { from: number; chars: string[] }[] {
  let from = 0
  return text.split(' ').map((word) => {
    const span = { from, chars: [...word] }
    from += span.chars.length + 1
    return span
  }).filter((span) => span.chars.length)
}

export const COUNT_AFTER_MS = 900
export type TurnScores = { turn: string; start: Record<string, number>; before: Record<string, number> | null }
export const holdScores = (held: TurnScores, turn: string, scores: Record<string, number>): TurnScores =>
  held.turn === turn ? held : { turn, start: scores, before: held.turn ? held.start : null }

export const rankOf = (scores: number[], score: number): number => score > 0 ? 1 + scores.filter((s) => s > score).length : 0
const NAMED_UP_TO = 4
const NAMED_CHARS = 24

export function whoLine(names: string[], verb: string): string | null {
  if (!names.length) return null
  const named = names.join(' · ')
  return `${names.length > NAMED_UP_TO || named.length > NAMED_CHARS ? names.length : named} ${verb}`
}

export const CHAT_SLIDE_MS = 260
const CHAT_SLIDE_MIN_MS = 90
export function chatSlideMs(now: number, endsAt: number): number {
  const left = Math.max(0, endsAt - now)
  return Math.round(Math.min(CHAT_SLIDE_MS, Math.max(CHAT_SLIDE_MIN_MS, left + CHAT_SLIDE_MS / 4)))
}

export type ChatRow = { key: string; before?: number; now: number; carried: number; height: number }

export function chatStarts(rows: ChatRow[], gap: number): Map<string, number> {
  const last = rows.findLast((row) => row.before !== undefined)
  const entry = last
    ? last.before! + last.carried - last.now
    : rows.reduce((sum, row) => sum + row.height + gap, 0)
  return new Map(rows.map((row) => [row.key, row.before === undefined ? entry : row.before + row.carried - row.now]))
}

export function wipeCut(top: number, bottom: number, nextTop: number | null, gap: number): number {
  if (nextTop === null) return 0
  return Math.min(bottom - top, Math.max(0, bottom - nextTop + gap))
}

export const fmtSeconds = (ms: number) => `+${(ms / 1000).toFixed(2)}s`
export const fmtTime = (ms: number) => `${(ms / 1000).toFixed(1)}s`

