import { LOOPS, type Loop } from './groove.ts'

export type Phrase = { channels: 1 | 2; cycles: number; tail: number }
export type Loops = Phrase & { loops: readonly Loop[] }
export type Impulse = Phrase & { impulse: string }
export type Slot = number | string
export type Voice = { channels: 1 | 2; slotMs: number; slots: readonly Slot[] }
export type Chart = Phrase | Voice | Loops | Impulse

export const CHARTS = {
  fanfare: { channels: 2, cycles: 1, tail: 0.05 },
  podium: { channels: 2, cycles: 1, tail: 0.05 },
  'sketch-over': { channels: 2, cycles: 1, tail: 0.05 },
  leader: { channels: 2, cycles: 1, tail: 0.05 },
  wrong: { channels: 2, cycles: 1, tail: 0.05 },
  'phone-out': { channels: 1, cycles: 1, tail: 0.05 },
  'poker-allin': { channels: 1, cycles: 1, tail: 0.05 },
  'poker-drumroll': { channels: 1, cycles: 1, tail: 0.05 },
  award: { channels: 2, cycles: 1, tail: 0.05 },
  'phone-award': { channels: 1, cycles: 1, tail: 0.05 },
  'poker-win': { channels: 2, cycles: 1, tail: 0.05 },
  'time-up-chime': { channels: 2, cycles: 1, tail: 0.05 },
  'poker-level': { channels: 2, cycles: 1, tail: 0.05 },
  'phone-up': { channels: 1, cycles: 1, tail: 0.05 },
  penalty: { channels: 2, cycles: 1, tail: 0.3 },
  groove: { channels: 2, cycles: 16, tail: 6, loops: LOOPS },
  room: { channels: 2, cycles: 1, tail: 0, impulse: 'tuneRoom' },
} as const satisfies Record<string, Chart>

export type ChartName = keyof typeof CHARTS
export type VoiceName = { [K in ChartName]: (typeof CHARTS)[K] extends Voice ? K : never }[ChartName]

export const isVoice = (chart: Chart): chart is Voice => 'slots' in chart
export const isLoops = (chart: Chart): chart is Loops => 'loops' in chart
export const isImpulse = (chart: Chart): chart is Impulse => 'impulse' in chart

export const bandFile = (name: string) => `/sounds/band/${name}.wav`
export const loopFile = (name: string, layer: string) => `/sounds/band/${name}.${layer}.flac`

export const VOICE_FILES = Object.entries(CHARTS as Record<string, Chart>).flatMap(([name, chart]) => (isVoice(chart) ? [bandFile(name)] : []))

export function slotOf(name: VoiceName, slot: Slot): { source: { file: string }; head: number } {
  const { slots, slotMs }: Voice = CHARTS[name]
  const at = slots.indexOf(slot)
  if (at < 0) throw new Error(`the band voice ${name} has no slot ${slot}`)
  return { source: { file: bandFile(name) }, head: at * slotMs }
}
