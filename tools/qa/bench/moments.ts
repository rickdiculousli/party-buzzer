import { choiceRevealCues, closestRevealCues, countNote, JOIN_GAP_MS, joinRate, landslideCues, linkRevealCues, nameRevealCues, orderRevealCues, pinRevealCues, pourCues, runGain, type ScheduledCue, shuffleCues } from '../../../client/board-cues.ts'
import { LANDSLIDE_MS } from '../../../shared/landslide.ts'
import { countSlotMs, type LandslideWall } from '../../../shared/wall.ts'
import type { Action } from './engine.ts'

export type MomentAction = Action & { file?: string; gainDb?: number }
export type MomentScript = { about: string; actions: MomentAction[] }

const LEAD_S = 0.5
const placed = (cues: ScheduledCue[], fromMs = 0, cutMs?: number): MomentAction[] =>
  cues.map(({ cue, rateScale, gain, offsetMs = 0 }) => ({ at: LEAD_S + (fromMs + offsetMs) / 1000, cue, rateScale, ...(gain !== undefined && { gain }), ...(cutMs !== undefined && { cutAt: LEAD_S + cutMs / 1000 }) }))

const CROWD = 8
const climbers = (rose: number, wave?: number): LandslideWall['climbers'] =>
  Array.from({ length: CROWD }, (_, i) => ({ id: `p${i}`, name: `P${i}`, side: i % 2, ledge: i < rose ? 3 : 1, from: 2, ...(wave && i < rose ? { wave } : {}) }))

export const MOMENTS: Record<string, MomentScript> = {
  'landslide-fall': {
    about: 'The last three seconds of a statement, the rocks, half the room knocked down and half climbing.',
    actions: [
      ...placed(landslideCues({ at: 0, climbers: climbers(4), closesAt: LANDSLIDE_MS.warn }), 0, LANDSLIDE_MS.warn),
      ...placed(landslideCues({ at: 0, climbers: climbers(4), rocks: 0 }), LANDSLIDE_MS.warn),
    ],
  },
  'landslide-summit': {
    about: 'The last three seconds of a statement, rocks drop, a climber reaches the summit and cracks the mountain.',
    actions: [
      ...placed(landslideCues({ at: 0, climbers: climbers(2).map((c, i) => (i === 0 ? { ...c, from: 5, ledge: 6 } : c)), closesAt: LANDSLIDE_MS.warn }), 0, LANDSLIDE_MS.warn),
      ...placed(landslideCues({ at: 0, climbers: climbers(2).map((c, i) => (i === 0 ? { ...c, from: 5, ledge: 6 } : c)), rocks: 0, left: 2 }), LANDSLIDE_MS.warn),
    ],
  },
  'landslide-sweep': { about: 'The mountain comes down and everyone below the summit falls.', actions: placed(landslideCues({ at: 0, climbers: climbers(3, 1).map((c, i) => (i < 3 ? { ...c, ledge: 6 } : c)), result: 'over', swept: true })) },
  'choice-reveal': { about: 'Three wrong options fall, the right one lights, eight winners are paid.', actions: placed(choiceRevealCues(3, CROWD)) },
  'closest-reveal': { about: 'Eight guesses drop on the line, the truth lands, the winner is paid.', actions: placed(closestRevealCues(CROWD, true)) },
  'order-reveal': { about: 'Cards turn one by one, the last two turn together, and the perfect lists are paid.', actions: placed(orderRevealCues([[3], [2], [0, 1]], [5, 2, 2], true, true)) },
  'name-reveal': { about: 'Ten missed answers flip over on the wall at the end of a round, then the round closes.', actions: placed(nameRevealCues(10, true, false)) },
  'link-reveal': { about: 'The link lands above the five cards and right names light up in gold.', actions: placed(linkRevealCues(4, 4)) },
  'pin-reveal': { about: 'Pins drop on the atlas, the wall zooms in, and the ring catches the nearest pins.', actions: placed(pinRevealCues([240, 570, 880, 1950])) },
  'points-count': { about: 'Eight rows count their points up one after another in the scores beat.', actions: placed(Array.from({ length: CROWD }, (_, i) => countNote(i, i * countSlotMs(CROWD)))) },
  'standings-paid': { about: 'Eight players score at once.', actions: placed(pourCues(CROWD)) },
  'votes-shuffle': { about: 'Eight nominees change places at once.', actions: placed(shuffleCues(CROWD)) },
  'lobby-rush': { about: 'Eight players join together.', actions: placed(Array.from({ length: CROWD }, (_, i) => ({ cue: 'join', offsetMs: i * JOIN_GAP_MS, rateScale: joinRate(i), gain: runGain('join', CROWD) }))) },
}
