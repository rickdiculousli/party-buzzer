import { choiceRevealCues, closestRevealCues, duelCues, JOIN_GAP_MS, joinGain, joinRate, landslideCues, linkRevealCues, nameClaimCue, nameRevealCues, orderRevealCues, pinRevealCues, pourCues, type ScheduledCue, scoresCues } from '../../../client/board-cues.ts'
import { LANDSLIDE_MS } from '../../../shared/landslide.ts'
import { BEAT } from '../../../client/scores-beat.ts'
import type { LandslideWall, ScoresWall } from '../../../shared/wall.ts'
import { FINAL_AFTER_BUST_MS } from '../../../client/poker.ts'
import type { Action } from './engine.ts'

export type MomentAction = Action & { file?: string; gainDb?: number }
export type MomentScript = { about: string; actions: MomentAction[] }

const LEAD_S = 0.5
const placed = (cues: ScheduledCue[], fromMs = 0, cutMs?: number): MomentAction[] =>
  cues.map(({ cue, rateScale, gain, offsetMs = 0 }) => ({ at: LEAD_S + (fromMs + offsetMs) / 1000, cue, rateScale, ...(gain !== undefined && { gain }), ...(cutMs !== undefined && { cutAt: LEAD_S + cutMs / 1000 }) }))

const CROWD = 8
const climbers = (rose: number, wave?: number): LandslideWall['climbers'] =>
  Array.from({ length: CROWD }, (_, i) => ({ id: `p${i}`, name: `P${i}`, side: i % 2, ledge: i < rose ? 3 : 1, from: 2, ...(wave && i < rose ? { wave } : {}) }))

const beatOf = (scores: [before: number, after: number][], kind: 'leader' | 'tie' | 'state'): Pick<ScoresWall, 'lead' | 'rows' | 'call'> => ({
  lead: 0,
  rows: scores.map(([before, after], i) => ({ key: `p${i}`, name: `P${i}`, before, after, gain: after - before, placeBefore: 1, placeAfter: 1, moved: 0 })),
  call: kind === 'state' ? { kind, text: '' } : { kind, names: ['P1'], keys: ['p1'], fresh: true },
})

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
  'choice-reveal': { about: 'Three wrong lamps go out and the right one is thrown on.', actions: placed(choiceRevealCues(3, CROWD)) },
  'choice-nobody': { about: 'Five wrong lamps go out, the right one is thrown on and nobody had it.', actions: placed(choiceRevealCues(5, 0)) },
  'closest-reveal': { about: 'Eight guesses are plucked along the wire and the truth is wound up to its mark.', actions: placed(closestRevealCues(CROWD, true)) },
  'closest-nobody': { about: 'Nobody guessed: the truth is wound up and the wire is let go.', actions: placed(closestRevealCues(0, false)) },
  'order-reveal': { about: 'Tiles turn one by one, the last two together, and the finished row plays.', actions: placed(orderRevealCues([[3], [2], [0, 1]], [5, 2, 2], true, true)) },
  'order-near': { about: 'The last perfect row falls on the second tile, and some places still pay.', actions: placed(orderRevealCues([[3], [2], [0, 1]], [2, 0, 0], false, true)) },
  'order-nobody': { about: 'Every row falls on the first tile and nobody is paid.', actions: placed(orderRevealCues([[0], [1, 2, 3]], [0, 0], false, false)) },
  'name-race': { about: 'Three players take turns naming, one on a streak of three.', actions: placed(['a', 'b', 'c', 'a', 'a', 'a', 'b'].map((_, i, by) => ({ cue: nameClaimCue(by.slice(0, i + 1)), offsetMs: i * 900 }))) },
  'name-reveal': { about: 'The unsaid tiles riffle over, then whoever named the most lights up on home.', actions: placed(nameRevealCues(6, 10)) },
  'name-full': { about: 'Every answer was named.', actions: placed(nameRevealCues(8, 0)) },
  'link-reveal': { about: 'The link lands above the five cards.', actions: placed(linkRevealCues(4, 4)) },
  'link-nobody': { about: 'The link lands and nobody had it.', actions: placed(linkRevealCues(0, 6)) },
  'duel-seated': { about: 'The lights come up on two players and their names meet.', actions: placed(duelCues({ rule: 'vote', pool: [], missed: [] }, { rule: 'vote', pool: [], missed: [], seated: ['a', 'b'] })) },
  'ink-guess': { about: 'Four letters are typed and the last one is wrong.', actions: placed([...[1, 1.122, 1.26, 1.335].map((rateScale, i): ScheduledCue => ({ cue: 'ink-key', rateScale, offsetMs: i * 1100 })), { cue: 'ink-brownout', offsetMs: 4400 }]) },
  'poker-over': { about: 'The last player busts and the winner takes the table.', actions: placed([{ cue: 'poker-bust' }, { cue: 'poker-final', offsetMs: FINAL_AFTER_BUST_MS }]) },
  'pin-reveal': { about: 'Pins drop on the atlas, the wall zooms in, and the ring catches the nearest pins.', actions: placed(pinRevealCues([240, 570, 880, 1950])) },
  'scores-leader': { about: 'Three players are counted, the rows climb and a new leader is called.', actions: placed(scoresCues(beatOf([[600, 600], [400, 1100], [100, 800], [0, 700]], 'leader'), BEAT.swing)) },
  'scores-crowd': { about: 'Twelve players are counted and the top is tied.', actions: placed(scoresCues(beatOf(Array.from({ length: 12 }, (_, k) => [k * 50, 1200 - Math.max(1, k) * 80]), 'tie'), BEAT.swing)) },
  'scores-still': { about: 'One player is counted, nobody changes place and the lead stands.', actions: placed(scoresCues(beatOf([[600, 900], [100, 100]], 'state'), BEAT.swing)) },
  'standings-paid': { about: 'Eight players score at once.', actions: placed(pourCues(Array(CROWD).fill(100))) },
  'lobby-rush': { about: 'Eight players join together.', actions: placed(Array.from({ length: CROWD }, (_, i) => ({ cue: 'join', offsetMs: i * JOIN_GAP_MS, rateScale: joinRate(i), gain: joinGain(CROWD) }))) },
}
