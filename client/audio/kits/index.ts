import type { Cue } from '../../../shared/choreography.ts'
import type { CoreCueSpec } from '../spec.ts'
import { FORMATS_SPECS } from './formats.ts'
import { MINIGAMES_SPECS } from './minigames.ts'
import { SHOW_SPECS } from './show.ts'

export const CORE_SPECS: readonly CoreCueSpec[] = [...SHOW_SPECS, ...FORMATS_SPECS, ...MINIGAMES_SPECS]

export const CORE_SPEC_MAP: Record<Cue, CoreCueSpec> = Object.fromEntries(
  CORE_SPECS.map((spec) => [spec.id, spec]),
) as Record<Cue, CoreCueSpec>
