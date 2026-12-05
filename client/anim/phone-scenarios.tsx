import type { ComponentChildren } from 'preact'
import { useMemo } from 'preact/hooks'
import { COLLECT_MS } from '../../shared/protocol.ts'
import { Buzzer, type Look } from '../Buzzer.tsx'
import { LinkContext, Lamp } from '../PlayerBar.tsx'
import { GotPips, MissLine } from '../SketchParts.tsx'
import type { Dial, Scenario } from './scenarios.tsx'

const ms = (name: string, label: string, max: number): Dial => ({ var: name, label, min: 0, max, step: 10, unit: 'ms' })
const PRESS: Dial[] = [
  ms('--plunger-rise', 'Spring back up', 600),
  ms('--plunger-ripple-dur', 'Ripple', 1500),
  { var: '--plunger-ripple-amp', label: 'Ripple reach', min: 1, max: 12, step: 0.5, unit: '' },
  ms('--land-dur', 'Flash', 900),
]
const REFUSE: Dial[] = [
  ms('--plunger-refuse-dur', 'Refuse nudge', 800),
  { var: '--plunger-refuse-amp', label: 'Refuse reach', min: 0, max: 1, step: 0.05, unit: 'rem' },
]

function Phone({ mood, children }: { mood: Look; children: ComponentChildren }) {
  return (
    <LinkContext.Provider value="online">
      <main class="player" data-mood={mood} data-link="online" style={{ height: '35rem', width: '22.5rem', margin: '3rem auto 0' }}>
        <div class="player__bar">
          <span class="player__name" style={{ '--id': 'var(--id-1)' }}>Ada</span>
          <Lamp />
          <span class="player__score readout">400</span>
        </div>
        {children}
      </main>
    </LinkContext.Provider>
  )
}

const GUESSERS = ['ada', 'bo', 'cy', 'di', 'fay']
const SEATS: Record<string, { name: string; color: string }> = {
  ada: { name: 'Ada', color: 'var(--id-1)' },
  bo: { name: 'Bo', color: 'var(--id-2)' },
  cy: { name: 'Cy', color: 'var(--id-3)' },
  di: { name: 'Di', color: 'var(--id-4)' },
  fay: { name: 'Fay', color: 'var(--id-5)' },
}
const nameOf = (id: string) => SEATS[id].name
const colorOf = (id: string) => SEATS[id].color

function DrawerSide({ lead }: { lead: boolean }) {
  const correct = lead ? [{ player: 'cy' }] : [{ player: 'cy' }, { player: 'fay' }]
  const miss = lead ? { seq: 4, player: 'bo', text: 'church' } : { seq: 5, player: 'di', text: 'is that a very sad horse' }
  return (
    <div class="sketch-side" style={{ width: '12rem', margin: '4rem auto 0' }}>
      <GotPips guessers={GUESSERS} correct={correct} nameOf={nameOf} colorOf={colorOf} />
      <MissLine miss={miss} nameOf={nameOf} colorOf={colorOf} />
    </div>
  )
}

function Count({ lead }: { lead: boolean }) {
  const since = useMemo(() => performance.now(), [lead])
  return (
    <Phone mood={lead ? 'open' : 'placed'}>
      <Buzzer
        id="phone:buzzer"
        look={lead ? 'open' : 'placed'}
        label={lead ? 'Buzz' : 'In'}
        sub={lead ? '' : 'Counting the rest of the field'}
        live={lead}
        latched={!lead}
        since={lead ? undefined : since}
      />
    </Phone>
  )
}

export const PHONE_SCENARIOS: Scenario[] = [
  {
    id: 'sketch-drawer-room',
    family: 'Phone',
    label: 'Sketch: the drawer sees the room',
    note: 'Beside the drawer’s canvas: Fay gets the word, so her pip fills with her colour and pops once, and the latest wrong guess swaps in place with a fade. Nothing in the column moves.',
    subject: '.sketch-side',
    dials: [ms('--fx-pop-dur', 'Pip pop', 800), ms('--fx-fade-dur', 'Guess fade', 800)],
    render: (lead) => <DrawerSide lead={lead} />,
  },
  {
    id: 'phone-open',
    family: 'Phone',
    label: 'Your buzzer opens',
    note: 'Unlit glass, then lit: the dome punches, the halo starts to breathe and the screen takes the red wash. Press it here; it sinks in the frame you touch it.',
    subject: '.plunger',
    sound: 'phone-open',
    dials: [
      ms('--punch-dur', 'Punch', 500),
      ms('--plunger-halo-dur', 'Halo breath', 4000),
      { var: '--plunger-halo-amp', label: 'Halo swell', min: 1, max: 1.2, step: 0.01, unit: '' },
      ...PRESS,
    ],
    render: (lead) => (
      <Phone mood={lead ? 'waiting' : 'open'}>
        <Buzzer id="phone:buzzer" look={lead ? 'waiting' : 'open'} label={lead ? 'Wait' : 'Buzz'} sub={lead ? 'Any moment' : ''} live={!lead} />
      </Phone>
    ),
  },
  {
    id: 'phone-press',
    family: 'Phone',
    label: 'Your press registers',
    note: 'Open, then your press is latched down while the field is counted: the flash, and the tungsten ring filling over the collection second.',
    subject: '.plunger',
    sound: 'phone-press',
    dials: PRESS,
    render: (lead) => <Count lead={lead} />,
  },
  {
    id: 'phone-up',
    family: 'Phone',
    label: 'You’re up',
    note: 'The count ends and you were first: the dome springs back up in brass, the rays start to turn.',
    subject: '.plunger',
    sound: 'phone-up',
    dials: [ms('--plunger-rise', 'Spring back up', 600), ms('--land-dur', 'Flash', 900), { var: '--plunger-rays-dur', label: 'Rays, one turn', min: 4, max: 120, step: 1, unit: 's' }],
    render: (lead) => (
      <Phone mood={lead ? 'placed' : 'first'}>
        <Buzzer
          id="phone:buzzer"
          look={lead ? 'placed' : 'first'}
          label={lead ? 'In' : 'You’re up'}
          sub={lead ? 'Counting the rest of the field' : 'Answer it'}
          live={false}
          latched={lead}
          since={lead ? -COLLECT_MS : undefined}
        />
      </Phone>
    ),
  },
  {
    id: 'phone-talk',
    family: 'Phone',
    label: 'Hold to answer',
    note: 'You are up and the host judges by voice: the same dome, held down while you talk. Drag down to cancel on a phone.',
    subject: '.plunger',
    dials: [ms('--plunger-rise', 'Spring back up', 600)],
    render: (lead) => (
      <Phone mood="first">
        <Buzzer
          id="phone:answer"
          look="first"
          label={lead ? 'Hold to answer' : 'Let go to send'}
          sub={lead ? 'Answer when ready' : 'Drag down to cancel'}
          live
          latched={!lead}
        />
      </Phone>
    ),
  },
  {
    id: 'phone-out',
    family: 'Phone',
    label: 'Out',
    note: 'A wrong answer locks you out: the light dies, the housing is hatched and the label shakes once. Press it for the refuse nudge.',
    subject: '.plunger',
    sound: 'phone-out',
    dials: [ms('--fx-shake-dur', 'Arrival shake', 1200), ...REFUSE],
    render: (lead) => (
      <Phone mood={lead ? 'first' : 'barred'}>
        <Buzzer
          id="phone:buzzer"
          look={lead ? 'first' : 'barred'}
          label={lead ? 'You’re up' : 'Out'}
          sub={lead ? 'Answer it' : 'Wrong answer — you sit out the rest of this question'}
          live={false}
        />
      </Phone>
    ),
  },
]
