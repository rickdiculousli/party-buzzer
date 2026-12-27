export const TUNE = {
  '--mark-stagger': 100,
  '--type-chunk': 120,
  '--verdict-hold': 500,
  '--penalty-dwell': 2200,
  '--dead-answer-at': 800,
} as const

export type Tunable = keyof typeof TUNE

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

export function spokenSettleMs(transcript: string, tunables?: Partial<Record<Tunable, number>>): number {
  const chunkMs = tunables?.['--type-chunk'] ?? TUNE['--type-chunk']
  const holdMs = tunables?.['--verdict-hold'] ?? TUNE['--verdict-hold']
  return chunks(transcript || 'no answer').length * chunkMs + holdMs
}
