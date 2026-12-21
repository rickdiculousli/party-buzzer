import { MINIGAME_OPTIONS, type MinigameId } from '../../shared/protocol.ts'
import type { MinigameDefinition } from './definition.ts'
import type { Refusal } from '../../shared/legality.ts'
import { bow } from './bow/definition.ts'
import { bow3d } from './bow3d/definition.ts'
import { tank } from './tank/definition.ts'
import { ink } from './ink/definition.ts'
import { sketch } from './sketch/definition.ts'
import { poker } from './poker/definition.ts'
import { tug } from './tug/definition.ts'

export const MINIGAMES: Record<MinigameId, MinigameDefinition<any>> = { bow, bow3d, tank, ink, sketch, poker, tug }

export function stakesOf(id: MinigameId, options: Record<string, unknown>): string | null {
  const numbers = Object.fromEntries(MINIGAME_OPTIONS[id].map((spec) => {
    const value = options[spec.key]
    return [spec.key, typeof value === 'number' && Number.isFinite(value) ? Math.min(spec.max, Math.max(spec.min, Math.round(value))) : spec.default]
  }))
  return MINIGAMES[id].stakes?.(numbers) ?? null
}

export function unplayable(definitions: Partial<Record<MinigameId, MinigameDefinition<any>>> = MINIGAMES): Partial<Record<MinigameId, Refusal>> {
  return Object.fromEntries(Object.entries(definitions).flatMap(([id, definition]) => {
    const refusal = definition?.prepare?.()
    return refusal ? [[id, refusal]] : []
  }))
}
