import { loadExtensions } from '../server/extensions.ts'
import type { OptionSpec } from './protocol.ts'

export type ExtensionGame = {
  name: string
  goal: string
  phone: string
  timed: boolean
  options: Extract<OptionSpec, { kind: 'int' | 'bool' }>[]
  picksTeams?: true
  stations?: readonly string[]
}

export const EXTENSION_GAMES: Record<string, ExtensionGame> = await loadExtensions<ExtensionGame>('game.ts')
