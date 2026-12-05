import type { ComponentChildren } from 'preact'
import { Bill, Call } from '../Act.tsx'
import { FaceOff, Hero } from '../Board.tsx'
import { rigOf, Stage } from '../Stage.tsx'
import type { Bill as BillData, Call as CallData, Light } from '../../shared/wall.ts'
import type { Dial, Scenario } from './scenarios.tsx'

const COLORS: Record<string, string> = {
  rick: 'var(--id-5)', ada: 'var(--id-3)', sam: 'var(--id-1)', bo: 'var(--id-6)',
  cy: 'var(--id-7)', dee: 'var(--id-9)', evelyn: 'var(--id-4)',
}
const colorOf = (id: string) => COLORS[id]
const who = (id: string) => ({ id, name: id[0].toUpperCase() + id.slice(1) })

const ms = (name: string, label: string, max: number): Dial => ({ var: name, label, min: 0, max, step: 10, unit: 'ms' })
const CALL_DIALS: Dial[] = [ms('--call-names-at', 'Names at', 3000), ms('--call-step', 'Name step', 1000)]

function Wall({ light, bill, above, mid, stakes, milestone, dead }: {
  light: Light
  bill?: BillData
  above?: ComponentChildren
  mid?: ComponentChildren
  stakes?: boolean
  milestone?: string
  dead?: boolean
}) {
  const rig = rigOf({ light, color: 'var(--id-5)' })
  return (
    <main class="board" {...rig} style={{ ...rig.style, height: 'auto', flex: 1, minHeight: 0 }}>
      <Stage />
      <section class={dead ? 'board__wall is-dead' : 'board__wall'}>
        <div class="board__status">
          <span class="chip chip--armed">Standing by</span>
          <span class="chip">7 players</span>
          <span class="chip chip--setlist">Question 3 of 10</span>
        </div>
        {bill && !bill.marquee && <Bill bill={bill} colorOf={colorOf} />}
        <div class="board__above">{above}</div>
        <div class="board__mid">{bill?.marquee ? <Bill bill={bill} colorOf={colorOf} /> : mid}</div>
        <div class="board__below" />
        {stakes && !bill?.stake && <span class="chip board__stakes">400 pts</span>}
        {milestone && <span class="board__milestone">{milestone}</span>}
      </section>
      <aside class="board__side" />
    </main>
  )
}

const DUEL: BillData = { title: 'Duel', stake: '400 pts', cast: [who('rick'), who('ada')], line: 'Rick and Ada only' }
const POKER: BillData = { title: 'Poker', stake: 'Winner takes the pot', cast: [who('rick'), who('ada'), { ...who('sam'), out: true }, who('bo')] }
const REST = ['A Mercury: Sam, Bo', 'D Neptune: Cy', 'No pick: Dee, Evelyn']
const JUPITER = { text: 'Jupiter', tag: 'B' }
const WESTPHALIA_Q = 'Which peace ended the Thirty Years War?'
const DEAD: CallData = { tone: 'none', headline: { text: 'The Treaty of Westphalia, 1648' }, names: [], stamp: 'Nobody' }
const NOBODY = <p class="board__award fx-anchor is-none">Nobody</p>
const ANSWER = <Call call={{ ...DEAD, stamp: undefined }} colorOf={colorOf} />

function called(call: CallData, light: Light = call.tone === 'won' ? 'gold' : 'standby') {
  return (lead: boolean) => (
    <Wall
      light={lead ? 'standby' : light}
      above={<p class="board__question">Which planet has the shortest day?</p>}
      mid={!lead && <Call call={call} colorOf={colorOf} />}
    />
  )
}

export const GRAMMAR_SCENARIOS: Scenario[] = [
  {
    id: 'grammar-bill-strip',
    family: 'Grammar',
    label: 'The bill as a strip',
    note: 'A duel is won. The bill stays up as a strip at the top of the wall: Duel, then its stake, the pair in their colours and the line. The stakes chip gives way to the bill’s stake, and the strip clears the spoken line, the stamp and the answer below it.',
    subject: '.bill',
    dials: [ms('--fx-rise-dur', 'Rise', 1500)],
    render: (lead) => (
      <Wall
        light={lead ? 'standby' : 'gold'}
        bill={lead ? undefined : DUEL}
        stakes
        milestone="New leader"
        above={!lead && (
          <>
            <p class="board__spoken is-hit">It’s Jupiter</p>
            <p class="board__award fx-anchor">+400 · wins the duel</p>
            <p class="board__answer">Jupiter</p>
          </>
        )}
        mid={lead ? <FaceOff pair={['Rick', 'Ada']} /> : <Hero name="Rick" tone="awarded" color={colorOf('rick')} />}
      />
    ),
  },
  {
    id: 'grammar-bill-line',
    family: 'Grammar',
    label: 'A bill’s line changes',
    note: 'Ada missed: the strip stays put, Ada dims in the cast, and only the line turns over to say who may buzz now.',
    subject: '.bill__line',
    dials: [ms('--fx-flip-dur', 'Flip', 1500)],
    render: (lead) => (
      <Wall
        light="open"
        bill={lead ? DUEL : { ...DUEL, cast: [who('rick'), { ...who('ada'), out: true }], line: 'Rick may buzz' }}
        mid={<FaceOff pair={['Rick', 'Ada']} />}
      />
    ),
  },
  {
    id: 'grammar-bill-marquee',
    family: 'Grammar',
    label: 'The bill as the marquee',
    note: 'A duel opens with nobody chosen yet: the bill takes the middle of the wall, its title at hero size, the stake stamped under it and the line telling the room how to act.',
    subject: '.bill',
    dials: [ms('--fx-rise-dur', 'Rise', 1500)],
    render: (lead) => (
      <Wall light={lead ? 'standby' : 'house'} bill={lead ? undefined : { title: 'Duel', stake: '400 pts', line: 'Vote on your phone: who plays?', marquee: true }} />
    ),
  },
  {
    id: 'grammar-bill-poker',
    family: 'Grammar',
    label: 'A bill for a minigame',
    note: 'The same strip billed by hand for a minigame: Poker, for the pot, with four players named in their colours and the one already out dimmed.',
    subject: '.bill',
    dials: [ms('--fx-rise-dur', 'Rise', 1500)],
    render: (lead) => <Wall light="standby" bill={lead ? undefined : POKER} />,
  },
  {
    id: 'grammar-bill-poker-marquee',
    family: 'Grammar',
    label: 'A minigame bill as the marquee',
    note: 'The poker bill at marquee size, its four players in their colours under the stake.',
    subject: '.bill',
    dials: [ms('--fx-rise-dur', 'Rise', 1500)],
    render: (lead) => <Wall light="house" bill={lead ? undefined : { ...POKER, marquee: true }} />,
  },
  {
    id: 'grammar-call-one',
    family: 'Grammar',
    label: 'The call: one right',
    note: 'The right option lands as the headline under gold light, then the one name that had it with its colour’s plate, then the stamp, then who fell for what.',
    subject: '.call',
    dials: CALL_DIALS,
    render: called({ tone: 'won', headline: JUPITER, names: [who('rick')], stamp: '+400', rest: REST }),
  },
  {
    id: 'grammar-call-two',
    family: 'Grammar',
    label: 'The call: two right',
    note: 'Two names land one after the other beside the stamp.',
    subject: '.call',
    dials: CALL_DIALS,
    render: called({ tone: 'won', headline: JUPITER, names: [who('rick'), who('ada')], stamp: '+400 each', rest: REST }),
  },
  {
    id: 'grammar-call-seven',
    family: 'Grammar',
    label: 'The call: seven right',
    note: 'Seven names step down in size to fit two rows, and the stamp still fits.',
    subject: '.call',
    dials: CALL_DIALS,
    render: called({
      tone: 'won',
      headline: JUPITER,
      names: ['rick', 'ada', 'sam', 'bo', 'cy', 'dee', 'evelyn'].map(who),
      stamp: '+400 each',
    }),
  },
  {
    id: 'grammar-call-none',
    family: 'Grammar',
    label: 'The call: nobody right',
    note: 'The right option lands in tungsten under standby light, the stamp reads Nobody, and the rest still lists who fell for what.',
    subject: '.call',
    dials: CALL_DIALS,
    render: called({ tone: 'none', headline: JUPITER, names: [], stamp: 'Nobody', rest: ['A Mercury: Sam, Bo', 'D Neptune: Cy, Rick, Ada'] }),
  },
  {
    id: 'grammar-call-names',
    family: 'Grammar',
    label: 'The call: a winner and no headline',
    note: 'A minigame ends with a winner and no answer to show: the name is the headline, at hero size on its colour’s plate, with the stamp under it.',
    subject: '.call',
    dials: CALL_DIALS,
    render: (lead) => (
      <Wall light={lead ? 'standby' : 'gold'} mid={!lead && <Call call={{ tone: 'won', names: [who('ada')], stamp: '+500 · wins the pot' }} colorOf={colorOf} />} />
    ),
  },
  {
    id: 'dead-armed',
    family: 'Dead question',
    label: 'Time up, nobody buzzed',
    note: 'A question armed without reading runs out with no buzz: the Nobody stamp alone in the band above the middle, where a verdict’s stamp sits, in tungsten under standby light, and never Ready.',
    subject: '.board__award',
    dials: [],
    render: (lead) => <Wall dead light="standby" stakes above={!lead && NOBODY} />,
  },
  {
    id: 'dead-armed-answer',
    family: 'Dead question',
    label: 'The answer is the call',
    note: 'The answer arrives directly under the Nobody stamp as the call’s headline in tungsten at hero scale, two lines at most; the stamp does not move.',
    subject: '.call',
    dials: CALL_DIALS,
    render: (lead) => <Wall dead light="standby" stakes above={NOBODY} mid={!lead && ANSWER} />,
  },
  {
    id: 'dead-read',
    family: 'Dead question',
    label: 'A read question dies',
    note: 'The reader’s question stays in the middle and Nobody is stamped over it until the answer is shown.',
    subject: '.board__award',
    dials: [],
    render: (lead) => <Wall dead light="standby" stakes above={!lead && NOBODY} mid={<p class="board__question">{WESTPHALIA_Q}</p>} />,
  },
  {
    id: 'dead-read-answer',
    family: 'Dead question',
    label: 'A read question gives way to its answer',
    note: 'The answer lands under the stamp as the call; the question steps up above the stamp, smaller and dim: question, stamp, answer, top to bottom.',
    subject: '.call',
    dials: CALL_DIALS,
    render: (lead) => (
      <Wall
        dead
        light="standby"
        stakes
        above={<>{!lead && <p class="board__question is-aside fx-fade">{WESTPHALIA_Q}</p>}{NOBODY}</>}
        mid={lead ? <p class="board__question">{WESTPHALIA_Q}</p> : ANSWER}
      />
    ),
  },
]
