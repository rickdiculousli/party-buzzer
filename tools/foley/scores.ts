import { targetOf } from '../loudness.ts'

export type Score = {
  about: string
  film?: string
  cuts: [fromMs: number, toMs: number][]
  swap: Record<string, string | (string | null)[] | null>
  add?: [atMs: number, sound: string, gain?: number][]
  shift?: Record<string, number>
  keepRate?: boolean
  gains?: Record<string, number | number[]>
  rates?: Record<string, number[]>
  mute?: [cue: string, atMs: number][]
  bed?: [fromMs: number, toMs: number]
  bedStops?: number
  builds?: boolean
}

export function kitTarget(name: string): number {
  const target = targetOf(name)
  if (target === null) throw new Error(`${name} has no level: list it in STANDARD in client/cues.ts`)
  return target
}

export const SCORES: Record<string, Score> = {
  choice: { about: 'The clock runs out, the wrong lamps go off, the right one is home and the winners get the encore.', cuts: [[14300, 28800]], swap: {}, bed: [304, 20304], builds: true },
  closest: { about: 'Six guesses are plucked along the wire, the truth is wound up to its mark.', cuts: [[12000, 21500]], swap: {}, bed: [300, 20300], bedStops: 15400, builds: true },
  order: { about: 'Wooden tiles turn, each place sounds its bar, and the finished row plays all four.', cuts: [[12500, 24500]], swap: {}, bed: [300, 25300], bedStops: 15810, builds: true },
  link: { about: 'Each clue adds a note to an open chord; the link closes it.', cuts: [[24000, 37500]], swap: {}, bed: [0, 33300], builds: true },
  name: { about: 'Every player has a note, and the unsaid tiles riffle over, then the winner lights up on home.', cuts: [[1100, 12800], [43000, 48500]], swap: {}, bed: [0, 45300] },
  'choice-none': { about: 'The last answer ends the countdown and nobody was right: home on the answer, then a falling phrase that settles on it.', cuts: [[8400, 18900]], swap: {}, bed: [300, 20300], bedStops: 12400, builds: true },
  'closest-none': { about: 'Nobody guessed: the truth is wound up to home, then the slack wire falls and settles on it.', cuts: [[16300, 25600]], swap: {}, bed: [300, 20300], builds: true },
  'order-none': { about: 'Nobody had a place right: the last perfect row falls on the first tile, the row is home, and the bars fall and settle on it.', cuts: [[10500, 23000]], swap: {}, bed: [300, 25300], bedStops: 12806, builds: true },
  'link-none': { about: 'Nobody had the link: home lands alone, then the harp falls and settles on it.', cuts: [[-3900, 6000]], swap: {}, bed: [-19000, 13300], bedStops: 0, builds: true },
  'name-full': { about: 'Every planet is named and the notes run up the wall.', cuts: [[-4300, 3600]], swap: {}, bed: [-15000, 30000], bedStops: 0, builds: true },
  'order-near': { about: 'No perfect row: home as it finishes, a small settle on the same chord, then the places that pay.', cuts: [[11000, 22000]], swap: {}, bed: [300, 25300], bedStops: 13900, builds: true },
  'name-few': { about: 'The clock runs out with two planets unsaid: they turn over quietly, then the winner lights up on home.', cuts: [[-4400, 4300]], swap: {}, bed: [-46000, -1000], builds: true },
  'buzz-late': { about: 'Nobody buzzes, the clock runs out and the answer comes home.', cuts: [[1500, 10000]], swap: {}, bed: [0, 6000], builds: true },
  'pin-none': { about: 'Nobody pinned: the atlas goes straight to the true spot, home as it lands, then a falling phrase.', cuts: [[-4400, 6000]], swap: {}, bed: [-26000, -1000], builds: true },
  countdown: { about: 'A whole countdown: the music gains a layer every fifth and climbs evenly to time up.', cuts: [[0, 26400]], swap: {}, bed: [309, 25309], builds: true },
  'pin-one': { about: 'One near guess: the ring catches it, runs out and the points follow.', cuts: [[-700, 7600]], swap: {} },
  pin: { about: 'As the game plays it: a dart for each guess in a splatter, the brass one, and the ring finding the nearest.', cuts: [[-700, 7600]], swap: {} },
  duel: { about: 'Two spotlights and the low hit between them.', cuts: [[9000, 13600]], swap: {} },
  poker: { about: 'The last player busts, the chips slide home and the winner takes the table.', cuts: [[-1500, 5300]], swap: { 'poker-deal': null, 'poker-tap': null } },
  ink: { about: 'A set warms up, types, is stopped by a relay, browns out on a wrong letter, and wins on its own chord.', cuts: [[13000, 15000], [45600, 51600], [131200, 136200], [160200, 169000]], swap: {}, keepRate: true },
}
