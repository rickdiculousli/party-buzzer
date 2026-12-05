import type { Scenario } from './scenarios.tsx'
import { BowPhoneReplay, BowReplay, type Gesture } from './BowReplay.tsx'
import { BOW_ARCS, BOW_BULLSEYE, BOW_CLANK, BOW_HIT, BOW_LEAD, BOW_VOLLEY, PHONE_HIT, PHONE_MISS, type BowScript } from './bow-script.ts'

const board = (id: string, label: string, script: BowScript, note: string): Scenario => ({
  id, label, note, family: 'Bow', subject: '.harness-bow', dials: [], tune: ['award', 'climb', 'tick'],
  render: (lead) => <BowReplay lead={lead} script={script} />,
})

const FULL: Gesture = { dx: 0, dy: 1.1, drawMs: 700, holdMs: 350 }

const phone = (id: string, label: string, gesture: Gesture, targets: typeof PHONE_HIT, note: string): Scenario => ({
  id, label, note, family: 'Bow', subject: '.harness-bow-phone', dials: [],
  render: (lead) => <BowPhoneReplay lead={lead} gesture={gesture} targets={targets} loopMs={3600} />,
})

export const BOW_SCENARIOS: Scenario[] = [
  board('bow-hit', 'Bow: a hit', BOW_HIT,
    'One archer, one arrow, a 20, stepped by the real world: the flight, the arrow staying in its ring, the target kicking along its line, the "+20" stamp, the plate taking the score, the streak to the plate, the beams landing there and the plate squashing as the brass edge arrives. Loops.'),
  board('bow-bullseye', 'Bow: a bullseye', BOW_BULLSEYE,
    'The same shot into the bull: a "+30" stamp with brass sparks, and the award. Loops.'),
  board('bow-lead', 'Bow: the lead changes', BOW_LEAD,
    'Ada hits a 20 and leads: the beams swing to her plate in her colour and the brass edge comes to it. Then Bo hits the bull and overtakes: the edge leaves Ada, his streak runs to his plate, the beams land there in his colour and the edge comes on. Loops.'),
  board('bow-clank', 'Bow: arrows clank', BOW_CLANK,
    'Ada and Cy loose at each other and the arrows knock out of the air in chalk sparks. Bo lodges an arrow, then strikes its tail with the next: the lodged arrow wags about its tip. Loops.'),
  board('bow-arcs', 'Bow: bows drawing', BOW_ARCS,
    'Three bows draw and sway toward their aim, Ada and Cy at the middle target: each dotted arc in its archer’s colour grows stronger as the draw grows, and vanishes when the arrow goes. Loops.'),
  board('bow-volley', 'Bow: a busy finish', BOW_VOLLEY,
    'Eight archers shooting for the last ten seconds: stamps stepping clear above a target, spent arrows dimming, the spot on a hit that lands alone and on each new leader\'s plate, then the clock light and each of the last five seconds popping, and zero dimmed while the last arrows land. Loops.'),
  phone('bow-phone-loose', 'Bow phone: draw and loose', { dx: 0.25, dy: 1.05, drawMs: 800, holdMs: 400 }, PHONE_MISS,
    'A scripted thumb on the real phone draws to full and lets go: the limbs bend, the arrow turns chalk and its head glows at full draw, the string snaps back and the arrow flies off. Loops.'),
  phone('bow-phone-short', 'Bow phone: a short draw', { dx: 0.02, dy: 0.13, drawMs: 500, holdMs: 300 }, PHONE_MISS,
    'A draw under the minimum let go: the arrow stays dim, the bow is let down and nothing is shot. Loops.'),
  phone('bow-phone-hit', 'Bow phone: a hit', FULL, PHONE_HIT,
    'A full draw straight up into a target: the arrow leaves, then the hit washes the phone in your colour and "+20" pops in the top line. Loops.'),
  phone('bow-phone-miss', 'Bow phone: a miss', FULL, PHONE_MISS,
    'A full draw straight up with nothing in the way: the arrow leaves the top of the field and "Miss" shows in the top line. Loops.'),
]
