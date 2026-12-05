import '../arrival-board.css'
import type { ComponentChildren } from 'preact'
import { useMemo, useRef } from 'preact/hooks'
import { FaceOff, Hero } from '../Board.tsx'
import { Countdown } from '../Countdown.tsx'
import { Burst } from '../fx.tsx'
import { rigOf, Stage, useShake, type Rig } from '../Stage.tsx'
import type { MatchLight } from '../minigames.tsx'
import type { Cast, Light } from '../../shared/wall.ts'
import type { Dial, Scenario } from './scenarios.tsx'

const ms = (name: string, label: string, max: number): Dial => ({ var: name, label, min: 0, max, step: 10, unit: 'ms' })
const AIM: Dial[] = [ms('--rig-aim-dur', 'Aim', 2000), ms('--rig-wash-dur', 'Colour', 2000)]
const HIT: Dial[] = [
  ms('--rig-flash-dur', 'Flash', 800),
  { var: '--rig-flash-peak', label: 'Flash peak', min: 0, max: 1, step: 0.05, unit: '' },
  ms('--rig-shake-dur', 'Shake', 1000),
  { var: '--rig-shake-amp', label: 'Shake reach', min: 0, max: 4, step: 0.1, unit: 'vh' },
  ms('--rig-plate-dur', 'Plate', 1200),
]
const SWEEP: Dial[] = [
  ms('--rig-sweep-dur', 'Sweep', 20000),
  { var: '--rig-sweep-amp', label: 'Sweep reach', min: 0, max: 30, step: 1, unit: 'deg' },
  ms('--rig-settle-dur', 'Settle', 3000),
]

function Lit({ light, id, beams, flash = '', miss = '', above, mid, below, over }: {
  light: Light
  id?: string
  beams?: Rig['beams']
  flash?: string
  miss?: string
  above?: ComponentChildren
  mid?: ComponentChildren
  below?: ComponentChildren
  over?: ComponentChildren
}) {
  const wall = useRef<HTMLElement>(null)
  useShake(wall, flash)
  const rig = rigOf({ light, color: id, beams })
  return (
    <main class="board" {...rig} style={{ ...rig.style, height: 'auto', flex: 1, minHeight: 0, gridTemplateColumns: '1fr', '--wall-w': '60vw' }}>
      <Stage flash={flash} miss={miss} />
      <section ref={wall} class="board__wall">
        {over}
        <div class="board__above">{above}</div>
        <div class="board__mid">{mid}</div>
        <div class="board__below">{below}</div>
      </section>
    </main>
  )
}

function Clock({ lead }: { lead: boolean }) {
  const until = useMemo(() => performance.now() + 5400, [lead])
  return (
    <Lit
      light="clock"
      over={!lead && <Countdown until={until} now={() => performance.now()} tense onZero={() => {}} />}
      mid={<p class="board__question">Which planet has the shortest day?</p>}
    />
  )
}

const PAIR = { left: { color: 'var(--id-1)' }, right: { color: 'var(--id-5)' } }
const RICK_ADA: [Cast, Cast] = [{ id: 'rick', name: 'Rick' }, { id: 'ada', name: 'Ada' }]
const pairColor = (id: string) => (id === 'rick' ? PAIR.left.color : PAIR.right.color)
const cutting = (left: boolean, right: boolean) => ({ left: { ...PAIR.left, cut: left }, right: { ...PAIR.right, cut: right } })
const ALL_IN: MatchLight = { light: 'open', beams: { left: { color: 'var(--id-1)' }, right: { color: 'var(--id-5)', cut: true } } }

function Cut({ lead, left, right, light = 'open' }: { lead: boolean; left: boolean; right: boolean; light?: Light }) {
  return <Lit light={light} beams={lead ? PAIR : cutting(left, right)} mid={<FaceOff pair={RICK_ADA} colorOf={pairColor} />} />
}

function MatchRig({ lit }: { lit: MatchLight }) {
  return (
    <div class="board board--match" {...rigOf(lit)} style={{ ...rigOf(lit).style, height: 'auto', flex: 1, minHeight: 0 }}>
      <Stage />
      <div style={{ display: 'grid', placeItems: 'center' }}>
        <p class="board__faceoff">
          <span class="board__hero">Rick</span>
          <span class="board__idle">vs</span>
          <span class="board__hero">Ada</span>
        </p>
      </div>
    </div>
  )
}

const ROSTER = [
  { name: 'Ada', id: 'var(--id-4)' },
  { name: 'Bo', id: 'var(--id-1)' },
  { name: 'Cy', id: 'var(--id-2)' },
]

export const STAGE_SCENARIOS: Scenario[] = [
  {
    id: 'stage-split',
    family: 'Stage',
    label: 'Two beams, one per player',
    note: 'Standing by with the beams turned away. Two players are seated: each beam swings onto its own half of the wall at spot strength, the left in the first player’s colour and the right in the second’s, while the key and floor stay on the standby light.',
    subject: '.board',
    dials: AIM,
    render: (lead) => (
      <Lit light="standby" beams={lead ? undefined : PAIR} mid={<FaceOff pair={RICK_ADA} colorOf={pairColor} />} />
    ),
  },
  {
    id: 'stage-cut-left',
    family: 'Stage',
    label: 'The left beam is cut',
    note: 'The buzzers are open under split beams. The left player is out: their beam snaps to almost nothing and splays away, their fixture goes dark, and the right beam does not move.',
    subject: '.board',
    dials: AIM,
    render: (lead) => <Cut lead={lead} left right={false} />,
  },
  {
    id: 'stage-cut-right',
    family: 'Stage',
    label: 'The right beam is cut',
    note: 'The mirror of the left cut: the right beam snaps out and splays away, the left holds.',
    subject: '.board',
    dials: AIM,
    render: (lead) => <Cut lead={lead} left={false} right />,
  },
  {
    id: 'stage-cut-both',
    family: 'Stage',
    label: 'Both beams are cut',
    note: 'Standing by under split beams, then both players are out: both beams snap out and splay away, and the key and floor keep the standby light.',
    subject: '.board',
    dials: AIM,
    render: (lead) => <Cut lead={lead} left right light="standby" />,
  },
  {
    id: 'stage-match-split',
    family: 'Stage',
    label: 'Split beams in a minigame',
    note: 'A minigame names its light as a MatchLight with a colour and a cut per beam, the way an all-in between two poker players would: open, the left beam in its player’s colour, the right player’s beam cut. The same rig rules hold inside the minigame wrapper.',
    subject: '.board',
    dials: AIM,
    render: (lead) => <MatchRig lit={lead ? { ...ALL_IN, beams: PAIR } : ALL_IN} />,
  },
  {
    id: 'stage-takeover',
    family: 'Stage',
    label: 'The buzz-in takeover',
    note: 'The buzzers are open under the tally wash. A leader lands: a white-hot flash, the beams snap onto the name in the leader’s colour, the wall shakes, sparks fly and the plate wipes out under the name.',
    subject: '.board',
    dials: [...HIT, ...AIM],
    sound: 'leader',
    render: (lead) => (
      <Lit
        light={lead ? 'open' : 'spot'}
        id="var(--id-3)"
        flash={lead ? '' : 'attempt'}
        mid={lead ? <p class="board__prompt">Buzz</p> : <Hero name="Evelyn" tone="answering" color="var(--id-3)" />}
      />
    ),
  },
  {
    id: 'stage-award',
    family: 'Stage',
    label: 'The award light',
    note: 'The leader has the spot. The host scores it: the light goes gold, stars come off the stamp and confetti goes up from the wall’s lower corners.',
    subject: '.board',
    dials: [...AIM, ms('--fx-burst-dur', 'Burst', 3000)],
    sound: 'award',
    render: (lead) => (
      <Lit
        light={lead ? 'spot' : 'gold'}
        id="var(--id-3)"
        above={!lead && <p class="board__award fx-anchor">+400<Burst kind="stars" from={['left', 'bottom', 'right']} /></p>}
        mid={<Hero name="Evelyn" tone={lead ? 'answering' : 'awarded'} color="var(--id-3)" />}
        over={!lead && (
          <span class="board__cannons board__cannons--award" aria-hidden="true">
            <Burst kind="confetti" count={22} from="left" angle={-62} spread={30} />
            <Burst kind="confetti" count={22} from="right" angle={-118} spread={30} />
          </span>
        )}
      />
    ),
  },
  {
    id: 'stage-penalty',
    family: 'Stage',
    label: 'The penalty light',
    note: 'A miss: a tally hit across the wall, the name shakes hard, the plate goes out and the beams cut away wide.',
    subject: '.board',
    dials: [
      ms('--rig-miss-dur', 'Hit', 1000),
      { var: '--rig-miss-peak', label: 'Hit peak', min: 0, max: 1, step: 0.05, unit: '' },
      { var: '--hero-shake-amp', label: 'Name shake', min: 0, max: 0.3, step: 0.01, unit: 'em' },
      ...AIM,
    ],
    sound: 'penalty',
    render: (lead) => (
      <Lit
        light={lead ? 'spot' : 'red'}
        id="var(--id-3)"
        miss={lead ? '' : 'miss'}
        above={!lead && <p class="board__award fx-anchor is-neg">−200<Burst kind="dust" from={['left', 'bottom', 'right']} /></p>}
        mid={<Hero name="Evelyn" tone={lead ? 'answering' : 'penalised'} color="var(--id-3)" />}
      />
    ),
  },
  {
    id: 'stage-house',
    family: 'Stage',
    label: 'The house light and the sign',
    note: 'Nobody has armed yet. The sign flickers on, the beams sweep slowly, each on its own period.',
    subject: '.board',
    dials: SWEEP,
    render: (lead) => (
      <Lit
        light={lead ? 'standby' : 'house'}
        mid={!lead && <p class="board__sign fx-neon">Party Buzzer</p>}
        below={!lead && <p class="board__lead fx-rise">Scan to join · your phone is the buzzer</p>}
      />
    ),
  },
  {
    id: 'stage-settle',
    family: 'Stage',
    label: 'A sweep settles onto a name',
    note: 'The house beams are mid-sweep when a leader lands. The sweep eases out while the aim snaps in, so the beams finish exactly on the name wherever the sweep was.',
    subject: '.board',
    dials: [...SWEEP, ...AIM],
    render: (lead) => (
      <Lit
        light={lead ? 'house' : 'spot'}
        id="var(--id-6)"
        mid={lead ? <p class="board__sign">Party Buzzer</p> : <Hero name="Dee" tone="answering" color="var(--id-6)" />}
      />
    ),
  },
  {
    id: 'stage-open',
    family: 'Stage',
    label: 'The open light breathes',
    note: 'Standing by, then open: the wash goes tally, the call glows and the key and floor breathe slowly until somebody buzzes.',
    subject: '.board',
    dials: [
      ms('--rig-breathe-dur', 'Breath', 8000),
      { var: '--rig-breathe-low', label: 'Breath low', min: 0, max: 1, step: 0.05, unit: '' },
      ...AIM,
    ],
    sound: 'open',
    render: (lead) => (
      <Lit light={lead ? 'standby' : 'open'} mid={lead ? <div class="harness__ghost" /> : <p class="board__prompt">Buzz</p>} />
    ),
  },
  {
    id: 'stage-countdown',
    family: 'Stage',
    label: 'The last five seconds',
    note: 'A choice countdown with 5.4 seconds left. The numeral comes forward each second with one heartbeat, turns tally for 3, 2, 1, and the cyan rail drains across the top edge. The clock is live, so watch it here; the filmstrip can only seek the rail.',
    subject: '.board',
    dials: [
      ms('--count-beat-dur', 'Beat', 1000),
      { var: '--count-beat-amp', label: 'Beat size', min: 1, max: 1.3, step: 0.01, unit: '' },
    ],
    render: (lead) => <Clock lead={lead} />,
  },
  {
    id: 'stage-join',
    family: 'Stage',
    label: 'A player joins',
    note: 'Two players are in the lobby. A third arrives: the card drops in and sparkles in the player’s colour.',
    subject: '.arrival-board__player',
    dials: [ms('--fx-drop-dur', 'Drop', 1200), { var: '--fx-drop-amp', label: 'Drop height', min: 0, max: 4, step: 0.1, unit: 'em' }, ms('--fx-burst-dur', 'Sparkle', 3000)],
    sound: 'join',
    render: (lead) => (
      <Lit
        light="house"
        mid={
          <div class="arrival-board" style={{ width: 'min(90%, 64rem)' }}>
            <h2 class="arrival-board__title">Test buzzer</h2>
            <ul class="arrival-board__roster">
              {ROSTER.slice(0, lead ? 2 : 3).map((p, i) => (
                <li key={p.name} class={`arrival-board__player fx-anchor${i === 2 ? ' fx-drop' : ''}`} style={{ '--id': p.id }}>
                  {i === 2 && <Burst kind="sparkle" tint={p.id} />}
                  <span class="arrival-board__name">{p.name}</span>
                  <span class="chip">Not yet</span>
                </li>
              ))}
            </ul>
          </div>
        }
      />
    ),
  },
]
