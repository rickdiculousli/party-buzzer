export function spriteChart(values: number[], hold: number, slotMs: number, voice: string, control: 'note' | 'n' = 'note'): string {
  const cell = (n: number) => (hold < slotMs ? `[${n}@${hold} ~@${slotMs - hold}]` : String(n))
  return `setcpm(60/${slotMs / 1000})\n\n$: ${control}("<${values.map(cell).join(' ')}>")${voice}\n`
}
