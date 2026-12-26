import { BY_EAR, TIERS } from '../loudness.ts'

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
  builds?: boolean
}

export const KIT_TIERS: Record<string, keyof typeof TIERS> = {
  'choice-out': 'signal', 'choice-lit': 'event',
  'closest-guess': 'signal', 'closest-truth': 'event',
  'order-turn': 'foley', 'order-place': 'signal', 'order-row': 'event',
  'link-card': 'signal', 'link-lands': 'event',
  'name-claim': 'signal', 'name-missed': 'foley',
  'ink-warm': 'signal', 'ink-key': 'foley', 'ink-stop': 'signal', 'ink-channel': 'signal', 'ink-brownout': 'event', 'ink-win': 'event',
  riffle: 'foley', pour: 'foley',
  'duel-lights': 'signal', 'duel-versus': 'event',
}

export const byEar = (name: string) => name in BY_EAR

export function kitTarget(name: string): number {
  if (byEar(name)) return BY_EAR[name]
  const key = Object.keys(KIT_TIERS).filter((k) => name.startsWith(k)).sort((a, b) => b.length - a.length)[0]
  if (!key) throw new Error(`${name} has no tier in KIT_TIERS`)
  return TIERS[KIT_TIERS[key]]
}

const seq = (name: string, count: number, from = 1) => Array.from({ length: count }, (_, i) => `${name}-${from + i}`)
const VOICED = [1, 2, 3]

export const SCORES: Record<string, Score> = {
  choice: { about: 'Three wrong lamps are switched off, the right one is thrown on.', cuts: [[-900, 5200]], swap: { 'poker-poof': seq('choice-out', 3), open: 'choice-lit', award: null } },
  closest: { about: 'Six guesses are plucked along the wire, the truth is wound up to its mark.', cuts: [[-900, 4600]], swap: { 'score-tick': 'closest-guess', open: 'closest-truth', award: null }, gains: { 'closest-guess': 0.62 }, rates: { 'closest-guess': [1, 1.122, 1.26, 1.498, 1.498, 2] } },
  order: { about: 'Wooden tiles turn, each place sounds its bar, and the finished row plays all four.', cuts: [[-700, 6600]], swap: { flap: [...Array<string>(4).fill('order-turn'), '='], 'score-tick': seq('order-place', 2), award: null }, add: [[4140, 'order-row']], gains: { 'order-turn': [1, 1, 0.8, 0.8] } },
  link: { about: 'Each clue adds a note to an open chord; the link closes it.', cuts: [[11300, 14100], [18300, 21000], [25600, 27800], [31000, 37500]], swap: { 'poker-flip': seq('link-card', 3, 3), open: 'link-lands', award: null }, mute: [['tick', 26311]], bed: [0, 33300] },
  name: { about: 'Every player has a note, and the unclaimed tiles riffle over.', cuts: [[1100, 12800], [43000, 48500]], swap: { 'score-tick': Array.from({ length: 30 }, (_, i) => `name-claim-${VOICED[(i + (i >= 8 ? 1 : 0)) % 3]}`), flap: ['name-missed', null], open: null }, bed: [0, 45300] },
  'riffle-paperback': { about: 'One quick riffle of a paperback for each player who scored.', film: 'pin', cuts: [[4800, 7700]], swap: { flap: ['riffle-paperback-1', 'riffle-paperback-2', 'riffle-paperback-3', null] }, gains: { 'riffle-paperback-1': 0.45, 'riffle-paperback-2': 0.36, 'riffle-paperback-3': 0.36 } },
  'riffle-crisp': { about: 'One quick riffle of a crisper book for each player who scored.', film: 'pin', cuts: [[4800, 7700]], swap: { flap: ['riffle-crisp-1', 'riffle-crisp-2', 'riffle-crisp-3', null] }, gains: { 'riffle-crisp-1': 0.45, 'riffle-crisp-2': 0.36, 'riffle-crisp-3': 0.36 } },
  'pour-chips': { about: 'Poker chips poured on a table, once for each player who scored.', film: 'pin', cuts: [[4800, 7700]], swap: { flap: ['pour-chips-1', 'pour-chips-2', 'pour-chips-3', null] }, gains: { 'pour-chips-1': 0.45, 'pour-chips-2': 0.36, 'pour-chips-3': 0.36 } },
  'pour-balls': { about: 'Little balls dumped in a bucket, once for each player who scored.', film: 'pin', cuts: [[4800, 7700]], swap: { flap: ['pour-balls-1', 'pour-balls-2', 'pour-balls-3', null] }, gains: { 'pour-balls-1': 0.45, 'pour-balls-2': 0.36, 'pour-balls-3': 0.36 } },
  'pour-dice': { about: 'Dice tumbled out, once for each player who scored.', film: 'pin', cuts: [[4800, 7700]], swap: { flap: ['pour-dice-1', 'pour-dice-2', 'pour-dice-3', null] }, gains: { 'pour-dice-1': 0.45, 'pour-dice-2': 0.36, 'pour-dice-3': 0.36 } },
  'pour-beans': { about: 'Beans into a sack, once for each player who scored.', film: 'pin', cuts: [[4800, 7700]], swap: { flap: ['pour-beans-1', 'pour-beans-2', 'pour-beans-3', null] }, gains: { 'pour-beans-1': 0.45, 'pour-beans-2': 0.36, 'pour-beans-3': 0.36 } },
  countdown: { about: 'A whole countdown: the music gains a layer every fifth and climbs evenly to time up.', cuts: [[0, 26400]], swap: {}, bed: [309, 25309], builds: true },
  pin: { about: 'As the game plays it: a dart for each guess in a splatter, the brass one, and the ring finding the nearest.', cuts: [[-700, 7600]], swap: {} },
  duel: { about: 'Two spotlights and the low hit between them.', cuts: [[9000, 16500]], swap: { climb: 'duel-lights', stamp: 'duel-versus' } },
  ink: { about: 'A set warms up, types, is stopped by a relay, browns out on a wrong letter, and wins on its own chord.', cuts: [[13000, 15200], [111000, 117600], [119200, 124200], [151600, 161000]], swap: { open: 'ink-channel', 'sketch-go': 'ink-warm', stamp: 'ink-stop', type: 'ink-key', 'ink-miss': 'ink-brownout', fanfare: 'ink-win' }, keepRate: true },
}
