import type { ComponentChildren } from 'preact'
import { useMemo } from 'preact/hooks'
import { COLLECT_MS } from '../../shared/protocol.ts'
import { Buzzer, type Look } from '../Buzzer.tsx'
import { LinkContext, Lamp } from '../PlayerBar.tsx'
import { GotPips, GuessForm, MissFeed, MissLine, RightGuess } from '../SketchParts.tsx'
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

function GuesserFoot({ children }: { children: ComponentChildren }) {
  return <div class="sketch-phone__foot" style={{ width: '22rem', margin: '4rem auto 0' }}>{children}</div>
}

const TRIED = [{ seq: 2, player: 'bo', text: 'barn' }, { seq: 6, player: 'bo', text: 'church' }]

function GuesserWait({ lead }: { lead: boolean }) {
  const misses = [
    { seq: 3, player: 'ada', text: 'tent' },
    { seq: 4, player: 'di', text: 'PANCAKE' },
    { seq: 7, player: 'fay', text: 'shed' },
    ...(lead ? [] : [{ seq: 9, player: 'ada', text: 'is that a very sad horse' }]),
  ]
  return (
    <GuesserFoot>
      <GotPips guessers={GUESSERS} correct={lead ? [{ player: 'cy' }] : [{ player: 'cy' }, { player: 'di' }]} nameOf={nameOf} colorOf={colorOf} />
      <MissFeed misses={misses.slice(-3)} nameOf={nameOf} colorOf={colorOf} />
    </GuesserFoot>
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
    id: 'sketch-guess-miss',
    family: 'Phone',
    label: 'Sketch: your guess is wrong',
    note: 'Your wrong guess comes back: the field shakes once and the word joins the tried words under it. The field and Send stay put.',
    subject: '.sketch-guess',
    dials: [ms('--fx-shake-dur', 'Field shake', 1200)],
    render: (lead) => (
      <GuesserFoot>
        <GuessForm onGuess={() => {}} tried={lead ? TRIED.slice(0, 1) : TRIED} close={null} missed={lead ? 2 : 6} />
      </GuesserFoot>
    ),
  },
  {
    id: 'sketch-guess-close',
    family: 'Phone',
    label: 'Sketch: so close',
    note: 'A near miss: “So close: computor” takes the tried words’ line in tungsten for two seconds, then the tried words come back. The field and Send stay put.',
    subject: '.sketch-guess',
    dials: [ms('--fx-pop-dur', 'Line pop', 800)],
    render: (lead) => (
      <GuesserFoot>
        <GuessForm onGuess={() => {}} tried={TRIED} close={lead ? null : 'computor'} missed={6} />
      </GuesserFoot>
    ),
  },
  {
    id: 'sketch-guess-right',
    family: 'Phone',
    label: 'Sketch: you got it',
    note: 'The form gives way to the points at hero size in brass, counting up, with the place and the time under them.',
    subject: '.sketch-phone__foot',
    sound: 'sketch-right',
    dials: [ms('--fx-pop-dur', 'Points pop', 800)],
    render: (lead) => (
      <GuesserFoot>
        {lead
          ? <GuessForm onGuess={() => {}} tried={TRIED} close={null} missed={6} />
          : <RightGuess points={81} place={2} ms={11190} />}
      </GuesserFoot>
    ),
  },
  {
    id: 'sketch-guess-wait',
    family: 'Phone',
    label: 'Sketch: watching after you got it',
    note: 'You have the word: Di gets it too, so her pip lights, and a new wrong guess from the room joins the bottom of the feed as the oldest leaves the top.',
    subject: '.sketch-phone__foot',
    dials: [ms('--fx-pop-dur', 'Pip pop', 800), ms('--fx-fade-dur', 'Line fade', 800), ms('--rank-slide-dur', 'Feed slide', 1200)],
    render: (lead) => <GuesserWait lead={lead} />,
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
    id: 'phone-plate-line',
    family: 'Phone',
    label: 'The plate’s line changes',
    note: 'The dome stays Wait while the reason changes from “The host has not armed yet” to “Any moment”: the new line rises into the plate instead of swapping, and the plate and the dome stay put.',
    subject: '.plunger__plate',
    dials: [ms('--fx-rise-dur', 'Line rise', 1000)],
    render: (lead) => (
      <Phone mood="waiting">
        <Buzzer id="phone:buzzer" look="waiting" label="Wait" sub={lead ? 'The host has not armed yet' : 'Any moment'} live={false} />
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
    id: 'phone-duel-rebound',
    family: 'Phone',
    label: 'A duel’s rebound reaches the survivor',
    note: 'The other duellist missed: the dome shows who missed and what it cost for a beat, live to a press all the while, then opens as on any arm.',
    subject: '.plunger',
    sound: 'phone-open',
    dials: [ms('--punch-dur', 'Punch', 500)],
    render: (lead) => (
      <Phone mood={lead ? 'verdict' : 'open'}>
        <Buzzer id="phone:buzzer" look={lead ? 'verdict' : 'open'} tone={lead ? 'penalised' : undefined} label={lead ? 'Bo' : 'Buzz'} sub={lead ? 'Missed · −200' : ''} live />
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
