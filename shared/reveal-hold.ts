import type { Revealing } from './wall.ts'

export function holdStep(times: { lightAt: number; doneAt: number }, elapsed: number): { step: Revealing | undefined; until: number } {
  if (elapsed < times.lightAt) return { step: 'dark', until: times.lightAt }
  if (elapsed < times.doneAt) return { step: 'lit', until: times.doneAt }
  return { step: undefined, until: Infinity }
}
