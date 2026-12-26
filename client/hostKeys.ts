import type { Go, GoId, GoSend, Moves } from '../shared/go.ts'
import type { Refusal } from '../shared/legality.ts'

export type Panel = 'games' | 'players'

type Command = 'go' | 'pause' | 'games' | 'players' | 'close' | 'undo' | 'mute'

export const KEYS: Record<string, Command | GoId[]> = {
  ' ': 'go',
  n: ['timeUp', 'closePicking', 'closeGuessing', 'closeOrdering', 'closePinning', 'dropRocks', 'closeNaming', 'closeLink', 'skip', 'next'],
  r: ['rebound', 'redo', 'revive', 'again', 'replayFinale'],
  a: ['arm'],
  c: ['correct'],
  w: ['wrong'],
  shift: ['wrong'],
  x: ['wrongFree'],
  p: 'pause',
  g: 'games',
  l: 'players',
  escape: 'close',
  z: 'undo',
  m: 'mute',
}

export const ASLEEP_MS = 600
export const SLEEPS = [' ', 'n', 'c', 'w', 'x', 'shift']
export const SHIFT_MS = 1000

export function shiftAlone(heldAt: number | null, ev: 'down' | 'other' | 'up', at: number): { heldAt: number | null; fire: boolean } {
  if (ev === 'down') return { heldAt: heldAt ?? at, fire: false }
  return { heldAt: null, fire: ev === 'up' && heldAt !== null && at - heldAt <= SHIFT_MS }
}

export type KeyContext = {
  online: boolean
  panel: Panel | null
  asleep: boolean
  repeat: boolean
  reading: 'on' | 'paused' | null
  muted: boolean
  undoOff: boolean
}

export type KeyHit = { send: GoSend } | { panel: Panel | null } | { refused: Refusal } | null

export function stepFor(key: string, moves: Moves): Go | undefined {
  const entry = KEYS[key]
  if (entry === 'go') return moves.primary
  if (!Array.isArray(entry)) return undefined
  const steps = moves.primary ? [moves.primary, ...moves.also] : moves.also
  for (const id of entry) {
    const step = steps.find((s) => s.id === id)
    if (step) return step
  }
  return undefined
}

export function capFor(step: Go, moves: Moves): string | null {
  const key = Object.keys(KEYS).find((k) => k !== ' ' && k !== 'shift' && stepFor(k, moves) === step)
  return key ? key.toUpperCase() : null
}

export function keyHit(key: string, moves: Moves, ctx: KeyContext): KeyHit {
  const entry = KEYS[key]
  if (!entry || ctx.repeat) return null
  if (entry === 'games' || entry === 'players') return { panel: ctx.panel === entry ? null : entry }
  if (entry === 'close') return ctx.panel ? { panel: null } : null
  if (!ctx.online) return null
  if (entry === 'undo') return ctx.undoOff ? null : { send: { t: 'host', action: { a: 'undo' } } }
  if (entry === 'mute') return { send: { t: 'act', act: 'sound', data: { muted: !ctx.muted } } }
  if (ctx.panel) return null
  if (entry === 'pause') return ctx.reading ? { send: { t: 'act', act: ctx.reading === 'paused' ? 'resumeRead' : 'pauseRead' } } : null
  if (ctx.asleep && SLEEPS.includes(key)) return null
  const step = stepFor(key, moves)
  if (!step) return null
  return step.refusal ? { refused: step.refusal } : { send: step.action }
}
