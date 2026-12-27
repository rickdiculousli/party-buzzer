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

export function spokenProgress(
  elapsedMs: number,
  partCount: number,
  chunkMs: number,
  holdMs: number,
): { shown: number; settled: boolean; nextAtMs: number } {
  const shown = Math.min(partCount, Math.max(0, Math.floor(elapsedMs / chunkMs)))
  const totalMs = partCount * chunkMs + holdMs
  const settled = elapsedMs >= totalMs
  const nextAtMs = settled ? Infinity : shown < partCount ? (shown + 1) * chunkMs : totalMs
  return { shown, settled, nextAtMs }
}
