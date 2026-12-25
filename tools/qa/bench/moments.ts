import { choiceRevealCues, closestRevealCues, JOIN_GAP_MS, joinRate, landslideCues, type ScheduledCue, shuffleCues } from '../../../client/board-cues.ts'
import { LANDSLIDE_MS } from '../../../shared/landslide.ts'
import type { LandslideWall } from '../../../shared/wall.ts'
import type { Action } from './engine.ts'

export type MomentAction = Action & { file?: string; gainDb?: number }
export type MomentScript = { about: string; actions: MomentAction[] }

const LEAD_S = 0.5
const placed = (cues: ScheduledCue[], fromMs = 0, cutMs?: number): MomentAction[] =>
  cues.map(({ cue, rateScale, offsetMs = 0 }) => ({ at: LEAD_S + (fromMs + offsetMs) / 1000, cue, rateScale, ...(cutMs !== undefined && { cutAt: LEAD_S + cutMs / 1000 }) }))

const CROWD = 8
const climbers = (rose: number, wave?: number): LandslideWall['climbers'] =>
  Array.from({ length: CROWD }, (_, i) => ({ id: `p${i}`, name: `P${i}`, side: i % 2, ledge: i < rose ? 3 : 1, from: 2, ...(wave && i < rose ? { wave } : {}) }))

export const MOMENTS: Record<string, MomentScript> = {
  'landslide-fall': {
    about: 'The last three seconds of a statement, the rocks, half the room knocked down and half climbing.',
    actions: [
      ...placed(landslideCues({ at: 0, climbers: climbers(4), closesAt: LANDSLIDE_MS.warn }), 0, LANDSLIDE_MS.warn),
      ...placed(landslideCues({ at: 0, climbers: climbers(4), rocks: LANDSLIDE_MS.warn, truth: 0 }), LANDSLIDE_MS.warn),
    ],
  },
  'landslide-sweep': { about: 'The mountain comes down and the climbers who reached the top are paid.', actions: placed(landslideCues({ at: 0, climbers: climbers(3, 1), result: 'over', swept: true })) },
  'choice-reveal': { about: 'Three wrong options fall, the right one lights, eight winners are paid.', actions: placed(choiceRevealCues(3, CROWD)) },
  'closest-reveal': { about: 'Eight guesses drop on the line, the truth lands, the winner is paid.', actions: placed(closestRevealCues(CROWD, true)) },
  'standings-shuffle': { about: 'Eight rows change places at once.', actions: placed(shuffleCues(CROWD)) },
  'lobby-rush': { about: 'Eight players join together.', actions: placed(Array.from({ length: CROWD }, (_, i) => ({ cue: 'join', offsetMs: i * JOIN_GAP_MS, rateScale: joinRate(i) }))) },
}
