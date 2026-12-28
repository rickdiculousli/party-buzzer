import { MINIGAME_OPTIONS, type ExtensionId, type MinigameId } from '../../shared/protocol.ts'
import { boolOption, numberOption, type MinigameDefinition } from './definition.ts'
import type { Refusal } from '../../shared/legality.ts'
import { bow } from './bow/definition.ts'
import { bow3d } from './bow3d/definition.ts'
import { tank } from './tank/definition.ts'
import { ink } from './ink/definition.ts'
import { sketch } from './sketch/definition.ts'
import { poker } from './poker/definition.ts'
import { tug } from './tug/definition.ts'
import { loadExtensions } from '../extensions.ts'
import { EXTENSION_GAMES } from '../../shared/extensions.ts'

const extensions = await loadExtensions<MinigameDefinition<any>>('server.ts') as Record<ExtensionId, MinigameDefinition<any>>

const core = { bow, bow3d, tank, ink, sketch, poker, tug }
for (const id of new Set([...Object.keys(EXTENSION_GAMES), ...Object.keys(extensions)])) {
  if (id in core) throw new Error(`extensions: ${id} is already a game here`)
  if (!(id in EXTENSION_GAMES && id in extensions)) throw new Error(`extensions: ${id} needs both game.ts and server.ts`)
}

export const MINIGAMES: Record<MinigameId, MinigameDefinition<any>> = { ...core, ...extensions }

export function stakesOf(id: MinigameId, options: Record<string, unknown>): string | null {
  const numbers = Object.fromEntries(MINIGAME_OPTIONS[id].map((spec) => {
    const value = options[spec.key]
    return [spec.key, spec.kind === 'bool' ? boolOption(value, spec.default) : numberOption(value, spec.default, spec.min, spec.max)]
  }))
  return MINIGAMES[id].stakes?.(numbers) ?? null
}

export function unplayable(definitions: Partial<Record<MinigameId, MinigameDefinition<any>>> = MINIGAMES): Partial<Record<MinigameId, Refusal>> {
  return Object.fromEntries(Object.entries(definitions).flatMap(([id, definition]) => {
    const refusal = definition?.prepare?.()
    return refusal ? [[id, refusal]] : []
  }))
}
