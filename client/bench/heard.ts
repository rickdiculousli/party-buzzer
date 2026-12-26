import { HEARD_ON } from '../cues.ts'
import type { Recipe } from '../synth.ts'

export type Group = 'beds' | 'board' | 'phone' | 'sketch' | 'poker'
export const GROUPS: Group[] = ['beds', 'board', 'phone', 'sketch', 'poker']
export const BEDS = ['groove', 'tension'] as const

export const WHEN: Record<string, string> = {
  groove: 'the lobby, fuller as players join',
  tension: 'under a countdown',
  stamp: 'a mark lands on the timeline',
  type: 'the spoken line types a chunk',
  award: 'a right answer is scored',
  penalty: 'a wrong answer is scored',
  leader: 'a player buzzes in first',
  join: 'a player joins the room',
  open: 'the buzzers open',
  tick: 'countdown seconds 10 to 4',
  'tick-last': 'countdown seconds 3, 2 and 1',
  'time-up': 'a countdown reaches zero',
  podium: 'a finale step, 3rd then 2nd',
  fanfare: 'the winner is named',
  climb: 'a standings row overtakes another',
  flap: 'one mechanical split-flap clack as the standings board shuffles',
  'score-tick': 'points count up or a duel vote lands',
  'ink-miss': 'a Phantom Ink guess hits a wrong letter',
  'phone-open': 'your phone, when the buzzers open',
  'phone-press': 'your phone, when your press registers',
  'phone-up': 'your phone, when you win the buzz',
  'phone-award': 'your phone, when your answer is right',
  'phone-out': 'your phone, when your answer is wrong or you are locked out',
  'phone-refuse': 'your phone, when you press a closed buzzer',
  'sketch-turn': 'a turn starts on the board',
  'sketch-yours': "the drawer's phone, when their turn starts",
  'sketch-go': 'drawing starts',
  'sketch-miss': 'a wrong guess in the chat',
  'sketch-close': 'a near guess',
  'sketch-got': 'a guess lands, a step higher for each later guesser',
  'sketch-right': "the guesser's phone, when their guess lands",
  'sketch-hint': 'a hint shows',
  'sketch-tick': 'the last seconds 5 and 4',
  'sketch-all': 'the last guess ends the turn',
  'sketch-timeup': 'time runs out',
  'sketch-pass': 'the drawer passes',
  'sketch-over': 'the match ends',
  'poker-deal': 'a card flies to a seat',
  'poker-tap': 'a dealt card lands',
  'poker-flip': 'a card turns over',
  'poker-chips': 'chips land in the pot',
  'poker-sweep': 'chips start to slide',
  'poker-push': 'the pot lands with its winner',
  'poker-fold': 'a hand is folded',
  'poker-poof': 'folded cards vanish',
  'poker-check': 'a player checks',
  'poker-allin': 'a player goes all in',
  'poker-drumroll': 'the cards run out after an all in',
  'poker-win': 'a hand is won',
  'poker-bust': 'a player is knocked out',
  'poker-level': 'the blinds rise',
  rumble: 'the mountain rolls in waves under the 3-2-1 count',
  rockfall: 'the rocks come down one side',
  'landslide-yelp-1': 'a climber is knocked down by rocks (take 1)',
  'landslide-yelp-2': 'a climber is knocked down by rocks (take 2)',
  'landslide-chorus': 'four or more climbers fall at once, or the final sweep hits',
  'landslide-split': 'the mountain cracks at a summit or splits for the final collapse',
  'landslide-slide': 'the whole mountain comes down in the final collapse',
  'landslide-stamp': 'true or false stamps onto a Landslide statement',
  'landslide-scramble': 'climbers scramble up one ledge',
  'landslide-whoop': 'summit climbers cheer on arrival and at the finish',
  'poker-tick': 'the shot clock ticks',
  'poker-auto': 'the clock acts for you',
  'poker-puft': 'a peeked card drops back',
  'poker-nope': 'an action is refused',
  'poker-detent': 'the raise slider clicks to a stop',
  'poker-react': 'a reaction pops',
  'poker-puck': 'the dealer button moves',
}

export const groupOf = (cue: string): Group =>
  cue.startsWith('sketch-') ? 'sketch' : cue.startsWith('poker-') ? 'poker' : HEARD_ON[cue] === 'phone' ? 'phone' : 'board'

export type Line = { names: string[]; group: Group; when: string; recipe: Recipe | null }

export function indexOf(recipes: Record<string, Recipe>): Line[] {
  const same = new Map<string, string[]>()
  for (const [cue, r] of Object.entries(recipes)) { const k = JSON.stringify(r); same.set(k, [...(same.get(k) ?? []), cue]) }
  const cues = [...same.values()].map((names) => ({ names, group: groupOf(names[0]), when: names.map((n) => WHEN[n]).filter((w, i, all) => w && all.indexOf(w) === i).join('; '), recipe: recipes[names[0]] }))
  return [...BEDS.map((b) => ({ names: [b], group: 'beds' as const, when: WHEN[b], recipe: null })), ...cues]
}
