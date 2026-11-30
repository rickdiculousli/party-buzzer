export type Phrase = { channels: 1 | 2; cycles: number; tail: number }
export type Slot = number | string
export type Voice = { channels: 1 | 2; slotMs: number; slots: readonly Slot[] }
export type Chart = Phrase | Voice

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
  join: { channels: 1, cycles: 1, tail: 0.05 },
  open: { channels: 2, cycles: 1, tail: 0.05 },
  'sketch-turn': { channels: 1, cycles: 1, tail: 0.05 },
  'sketch-hint': { channels: 1, cycles: 1, tail: 0.05 },
  'sketch-pass': { channels: 2, cycles: 1, tail: 0.05 },
  'poker-level': { channels: 2, cycles: 1, tail: 0.05 },
  'poker-react': { channels: 1, cycles: 1, tail: 0.05 },
  'phone-up': { channels: 1, cycles: 1, tail: 0.05 },
  'sketch-close': { channels: 1, cycles: 1, tail: 0.05 },
  'poker-auto': { channels: 1, cycles: 1, tail: 0.05 },
  penalty: { channels: 2, cycles: 1, tail: 0.3 },
  'groove-bass': { channels: 1, slotMs: 900, slots: [40, 41, 43, 45, 47, 48, 50, 52, 55, 57] },
  'groove-hook': { channels: 1, slotMs: 500, slots: [67, 69, 72, 74, 76, 79, 81, 84] },
  'groove-keys': { channels: 1, slotMs: 2850, slots: [57, 60, 64, 65, 67, 69, 71, 72, 74, 76] },
  kit: { channels: 1, slotMs: 300, slots: ['kick', 'hat-ghost', 'hat-ghost-2', 'hat', 'hat-2', 'hat-accent', 'hat-accent-2', 'rim', 'rim-2'] },
  'tension-brass': { channels: 1, slotMs: 350, slots: [53, 55, 57, 65, 67, 69, 72, 74, 76, 79, 81] },
  'tension-roll': { channels: 1, slotMs: 320, slots: ['roll-0', 'roll-1', 'roll-2', 'roll-3', 'roll-4', 'roll-5', 'roll-6', 'roll-7'] },
  'tension-section': { channels: 1, slotMs: 350, slots: [53, 55, 57] },
  'tension-timpani': { channels: 1, slotMs: 1000, slots: [41, 45] },
} as const satisfies Record<string, Chart>

export type ChartName = keyof typeof CHARTS
export type VoiceName = { [K in ChartName]: (typeof CHARTS)[K] extends Voice ? K : never }[ChartName]

export const isVoice = (chart: Chart): chart is Voice => 'slots' in chart

export const bandFile = (name: string) => `/sounds/band/${name}.wav`

export const VOICE_FILES = Object.entries(CHARTS as Record<string, Chart>).flatMap(([name, chart]) => (isVoice(chart) ? [bandFile(name)] : []))

export function slotOf(name: VoiceName, slot: Slot): { source: { file: string }; head: number } {
  const { slots, slotMs }: Voice = CHARTS[name]
  const at = slots.indexOf(slot)
  if (at < 0) throw new Error(`the band voice ${name} has no slot ${slot}`)
  return { source: { file: bandFile(name) }, head: at * slotMs }
}
