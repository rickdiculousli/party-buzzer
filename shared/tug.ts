export const FATIGUE_MS = 150

export function tapWorth(fatigue: number, sinceMs: number): { worth: number; fatigue: number } {
  const rested = fatigue * Math.exp(-sinceMs / FATIGUE_MS)
  return { worth: 1 / (1 + rested), fatigue: rested + 1 }
}
