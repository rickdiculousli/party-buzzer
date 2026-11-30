export type Phrase = { channels: 1 | 2; cycles: number; tail: number }
export type Voice = { channels: 1 | 2; slotMs: number; slots: readonly number[] }
export type Chart = Phrase | Voice

export const CHARTS = {
  fanfare: { channels: 2, cycles: 1, tail: 0.05 },
  podium: { channels: 2, cycles: 1, tail: 0.05 },
  'sketch-over': { channels: 2, cycles: 1, tail: 0.05 },
  leader: { channels: 2, cycles: 1, tail: 0.05 },
  wrong: { channels: 2, cycles: 1, tail: 0.05 },
  'phone-out': { channels: 1, cycles: 1, tail: 0.05 },
  'poker-allin': { channels: 1, cycles: 1, tail: 0.05 },
  'time-up': { channels: 1, cycles: 1, tail: 0.05 },
  'poker-drumroll': { channels: 1, cycles: 1, tail: 0.05 },
  'groove-bass': { channels: 1, slotMs: 1200, slots: [40, 41, 43, 45, 47, 48, 50, 52, 55, 57] },
} as const satisfies Record<string, Chart>

export type ChartName = keyof typeof CHARTS
export type VoiceName = { [K in ChartName]: (typeof CHARTS)[K] extends Voice ? K : never }[ChartName]

export const isVoice = (chart: Chart): chart is Voice => 'slots' in chart

export const bandFile = (name: string) => `/sounds/band/${name}.wav`

export const VOICE_FILES = Object.entries(CHARTS as Record<string, Chart>).flatMap(([name, chart]) => (isVoice(chart) ? [bandFile(name)] : []))

export function slotOf(name: VoiceName, midi: number): { source: { file: string }; head: number } {
  const { slots, slotMs }: Voice = CHARTS[name]
  const at = slots.indexOf(midi)
  if (at < 0) throw new Error(`the band voice ${name} has no slot for pitch ${midi}`)
  return { source: { file: bandFile(name) }, head: at * slotMs }
}
