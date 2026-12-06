import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { Bill, Call } from '../Act.tsx'
import { Choices, FaceOff, Hero } from '../Board.tsx'
import { rigOf, Stage, type Rig } from '../Stage.tsx'
import { REBOUND_HOLD_MS } from '../useReveal.ts'
import type { Bill as BillData, Call as CallData, ChoiceWall, Light } from '../../shared/wall.ts'
import { CHOICE_REVEAL, choiceTimes, LETTERS } from '../../shared/choice.ts'
import type { Dial, Scenario } from './scenarios.tsx'

const COLORS: Record<string, string> = {
  rick: 'var(--id-6)', ada: 'var(--id-3)', sam: 'var(--id-1)', bo: 'var(--id-10)',
  cy: 'var(--id-7)', dee: 'var(--id-9)', evelyn: 'var(--id-4)',
}
const colorOf = (id: string) => COLORS[id]
const who = (id: string) => ({ id, name: id[0].toUpperCase() + id.slice(1) })

const ms = (name: string, label: string, max: number): Dial => ({ var: name, label, min: 0, max, step: 10, unit: 'ms' })
const CALL_DIALS: Dial[] = [ms('--call-names-at', 'Names at', 3000), ms('--call-step', 'Name step', 1000)]

function Wall({ light, chip, beams, bill, above, mid, stakes, milestone, dead, late, timing, seated }: {
  light: Light
  chip?: 'open' | 'standby'
  beams?: Rig['beams']
  bill?: BillData
  above?: ComponentChildren
  mid?: ComponentChildren
  stakes?: boolean
  milestone?: string
  dead?: boolean
  late?: boolean
  timing?: Record<string, string>
  seated?: boolean
}) {
  const rig = rigOf({ light, color: 'var(--id-5)', beams })
  return (
    <main class="board" {...rig} style={{ ...rig.style, height: 'auto', flex: 1, minHeight: 0 }}>
      <Stage />
      <section class={dead ? `board__wall is-dead${late ? ' has-late-answer' : ''}` : seated ? 'board__wall is-seated-before' : 'board__wall'} style={timing}>
        <div class="board__status">
          {chip === 'open' && <span class="chip chip--open">Open</span>}
          {chip === 'standby' && <span class="chip chip--armed">Standing by</span>}
          <span class="chip">7 players</span>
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
const REST = ['Mercury: Sam, Bo', 'Neptune: Cy', 'No pick: Dee, Evelyn']
const JUPITER = { text: 'Jupiter', tag: 'B' }
const WESTPHALIA_Q = 'Which peace ended the Thirty Years War?'
const DEAD: CallData = { tone: 'none', headline: { text: 'The Treaty of Westphalia, 1648' }, names: [], stamp: 'Nobody got it' }
const NOBODY = <p class="board__award fx-anchor is-none">Nobody got it</p>
const ANSWER = <Call call={{ ...DEAD, stamp: undefined }} colorOf={colorOf} />

const RICK = who('rick')
const ADA = who('ada')
const DUEL_OPEN: BillData = { title: 'Duel', stake: '400 pts', line: 'Vote on your phone: who plays?', marquee: true }
const SEATED: BillData = { title: 'Duel', stake: '400 pts' }
const split = (left?: boolean, right?: boolean) => ({ left: { color: colorOf('rick'), cut: left }, right: { color: colorOf('ada'), cut: right } })
const pair = (out?: 'ada', line: string | null = 'Only they may buzz') => <FaceOff pair={[RICK, out ? { ...ADA, out: true } : ADA]} line={line} colorOf={colorOf} />
const BOTH_OUT = <FaceOff pair={[{ ...RICK, out: true }, { ...ADA, out: true }]} dead colorOf={colorOf} />
const BOTH_ASIDE = <p class="board__question is-aside board__pair-aside fx-fade"><span class="is-out">Rick</span><span class="bill__vs">vs</span><span class="is-out">Ada</span></p>
const stamp = (text: string, cls = '') => <p key={text} class={`board__award fx-anchor${cls}`}>{text}</p>

function Rebound({ lead }: { lead: boolean }) {
  const [up, setUp] = useState(false)
  useEffect(() => {
    setUp(false)
    if (lead) return
    const t = setTimeout(() => setUp(true), REBOUND_HOLD_MS)
    return () => clearTimeout(t)
  }, [lead])
  return (
    <Wall
      light={lead ? 'red' : up ? 'open' : 'standby'}
      chip="open"
      beams={lead ? undefined : split(false, true)}
      bill={SEATED}
      above={lead && stamp('−200', ' is-neg')}
      mid={lead ? <Hero name="Ada" tone="penalised" color={colorOf('ada')} /> : pair('ada', up ? 'Rebound: Rick may buzz' : null)}
    />
  )
}

function called(call: CallData, light: Light = call.tone === 'won' ? 'gold' : 'standby') {
  const t = choiceTimes(PLANETS.length - 1, call.names.length)
  return (lead: boolean) => (
    <Wall
      light={lead ? 'standby' : light}
      timing={{ '--call-names-at': `${t.namesAt - t.headlineAt}ms`, '--call-step': `${t.stepMs}ms`, '--call-rest-gap': `${t.restAt - t.stampAt}ms` }}
      above={<p class="board__question">Which planet has the shortest day?</p>}
      mid={!lead && <Call call={call} colorOf={colorOf} />}
    />
  )
}

const ROOM = ['rick', 'ada', 'sam', 'bo', 'cy', 'dee', 'evelyn']

function choiceCall(options: string[], correct: number, picks: Record<string, number>): CallData {
  const names = Object.keys(picks).filter((id) => picks[id] === correct).map(who)
  const fell = options.flatMap((o, i) => {
    const by = Object.keys(picks).filter((id) => i !== correct && picks[id] === i).map((id) => who(id).name)
    return by.length ? [`${o}: ${by.join(', ')}`] : []
  })
  const silent = ROOM.filter((id) => picks[id] === undefined).map((id) => who(id).name)
  const rest = [...fell, ...(silent.length ? [`No pick: ${silent.join(', ')}`] : [])]
  return {
    tone: names.length ? 'won' : 'none',
    headline: { text: options[correct], tag: LETTERS[correct] },
    names,
    stamp: names.length ? `+400${names.length > 1 ? ' each' : ''}` : 'Nobody got it',
    ...(rest.length && { rest }),
  }
}

function ChoiceReveal({ lead, options, correct, picks }: { lead: boolean; options: string[]; correct: number; picks: Record<string, number> }) {
  const call = choiceCall(options, correct, picks)
  const times = choiceTimes(options.length - 1, call.names.length)
  const [lit, setLit] = useState(false)
  useEffect(() => {
    setLit(false)
    if (lead) return
    const t = setTimeout(() => setLit(true), times.lightAt)
    return () => clearTimeout(t)
  }, [lead])
  const c: ChoiceWall = {
    options,
    points: 400,
    pickers: ROOM.map((id) => ({ id, picked: picks[id] !== undefined })),
    ...(!lead && { correct }),
  }
  const light: Light = lead ? 'clock' : lit && call.tone === 'won' ? 'gold' : 'standby'
  const rig = rigOf({ light })
  return (
    <main class="board" {...rig} style={{ ...rig.style, height: 'auto', flex: 1, minHeight: 0 }}>
      <Stage />
      <section
        class={lead ? 'board__wall is-choice' : 'board__wall is-choice is-called'}
        style={{ '--headline-at': `${times.headlineAt}ms`, '--travel-dur': `${CHOICE_REVEAL.travelMs}ms` }}
      >
        <div class="board__status">
          <span class="chip">7 players</span>
        </div>
        <div class="board__above" />
        <div class="board__mid"><p class="board__question">Which planet has the shortest day?</p></div>
        <div class="board__below">
          <Choices c={c} call={lead ? null : call} times={lead ? null : times} now={() => 0} colorOf={colorOf} />
        </div>
        <span class="chip board__stakes">400 pts</span>
      </section>
      <aside class="board__side" />
    </main>
  )
}

const PLANETS = ['Mercury', 'Jupiter', 'Saturn', 'Neptune']
const LONG_PLANETS = ['Mercury', 'Jupiter, at under ten hours a turn', 'Saturn', 'Neptune']
const choiceScene = (id: string, label: string, note: string, options: string[], picks: Record<string, number>): Scenario => ({
  id,
  family: 'Choice reveal',
  label,
  note,
  subject: '.board__wall',
  dials: [],
  render: (lead) => <ChoiceReveal lead={lead} options={options} correct={1} picks={picks} />,
})

export const GRAMMAR_SCENARIOS: Scenario[] = [
  choiceScene(
    'choice-reveal-one',
    'One right',
    'The wrong options poof away top to bottom and the right one lights brass. Then it travels from its cell to the middle, growing into the headline, and the gold light lands with it. Rick drops in under it on his plate, then the +400 stamp, then a quiet line of who fell for what.',
    PLANETS,
    { sam: 0, bo: 0, rick: 1, cy: 3, ada: 3 },
  ),
  choiceScene(
    'choice-reveal-seven',
    'Seven right',
    'Everyone had it: seven names step down in size to fit two rows under the headline, one by one, and the stamp reads +400 each.',
    PLANETS,
    Object.fromEntries(ROOM.map((id) => [id, 1])),
  ),
  choiceScene(
    'choice-reveal-none',
    'Nobody right, a long answer',
    'Nobody had it: the long right option travels up and lands on two lines in tungsten under standby light, the Nobody got it stamp under it and who fell for what.',
    LONG_PLANETS,
    { sam: 0, bo: 0, rick: 0, cy: 3, ada: 3 },
  ),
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
        mid={lead ? <FaceOff pair={[who('rick'), who('ada')]} colorOf={colorOf} /> : <Hero name="Rick" tone="awarded" color={colorOf('rick')} />}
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
        chip="open"
        bill={lead ? DUEL : { ...DUEL, cast: [who('rick'), { ...who('ada'), out: true }], line: 'Rick may buzz' }}
        mid={<FaceOff pair={[who('rick'), who('ada')]} colorOf={colorOf} />}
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
    note: 'The right option lands in tungsten under standby light, the stamp reads Nobody got it, and the rest still lists who fell for what.',
    subject: '.call',
    dials: CALL_DIALS,
    render: called({ tone: 'none', headline: JUPITER, names: [], stamp: 'Nobody got it', rest: ['Mercury: Sam, Bo', 'Neptune: Cy, Rick, Ada'] }),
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
    note: 'A question armed without reading runs out with no buzz: the Nobody got it stamp alone in the band above the middle, where a verdict’s stamp sits, in tungsten under standby light, and never Ready.',
    subject: '.board__award',
    dials: [],
    render: (lead) => <Wall dead light="standby" stakes above={!lead && NOBODY} />,
  },
  {
    id: 'dead-armed-answer',
    family: 'Dead question',
    label: 'The answer is the call',
    note: 'The answer arrives directly under the Nobody got it stamp as the call’s headline in tungsten at hero scale, two lines at most; the stamp does not move.',
    subject: '.call',
    dials: CALL_DIALS,
    render: (lead) => <Wall dead light="standby" stakes above={NOBODY} mid={!lead && ANSWER} />,
  },
  {
    id: 'dead-auto-answer',
    family: 'Dead question',
    label: 'Time up and the answer together',
    note: 'Under autoplay the time-up and the answer arrive in one tick: the Nobody got it stamp lands first and the answer lands under it about 800 ms later, never both at once.',
    subject: '.board__wall',
    dials: [ms('--dead-answer-at', 'Answer at', 2000)],
    render: (lead) => <Wall dead late light="standby" stakes above={!lead && NOBODY} mid={!lead && ANSWER} />,
  },
  {
    id: 'dead-read',
    family: 'Dead question',
    label: 'A read question dies',
    note: 'The reader’s question stays in the middle and Nobody got it is stamped over it until the answer is shown.',
    subject: '.board__award',
    dials: [],
    render: (lead) => <Wall dead light="standby" stakes above={!lead && NOBODY} mid={<p class="board__question">{WESTPHALIA_Q}</p>} />,
  },
  {
    id: 'dead-read-answer',
    family: 'Dead question',
    label: 'A read question gives way to its answer',
    note: 'The answer lands under the stamp as the call; 300 ms later the question fades up above the stamp, smaller and dim: question, stamp, answer, top to bottom.',
    subject: '.board__wall',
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
  {
    id: 'duel-bill-arrival',
    family: 'Duel',
    label: 'A duel opens',
    note: 'The host opens a duel with nobody chosen: the bill rises in as the marquee under the house light, Duel at hero size, the stake stamped and the line telling the room how it picks.',
    subject: '.bill',
    dials: [ms('--fx-rise-dur', 'Rise', 1500)],
    render: (lead) => <Wall light={lead ? 'standby' : 'house'} stakes={lead} bill={lead ? undefined : DUEL_OPEN} />,
  },
  {
    id: 'duel-pair-split',
    family: 'Duel',
    label: 'The pair under split beams',
    note: 'The pair is seated: the bill steps up to a strip, each name charges in on its colour’s plate, the line under the pair says only they may buzz, and the two beams split, one per player in that player’s colour, standing by.',
    subject: '.board__faceoff',
    dials: [ms('--faceoff-slide-dur', 'Charge', 1500)],
    render: (lead) => <Wall light={lead ? 'house' : 'standby'} beams={lead ? undefined : split()} bill={lead ? DUEL_OPEN : SEATED} mid={!lead && pair()} />,
  },
  {
    id: 'duel-arm',
    family: 'Duel',
    label: 'The buzzers open on the seated pair',
    note: 'The pair stands seated under split beams at the standby level; the host arms, the beams, pools and names rise to full and each name flares once, and the Open chip lands.',
    subject: '.board',
    dials: [],
    render: (lead) => <Wall seated light={lead ? 'standby' : 'open'} chip={lead ? undefined : 'open'} beams={split()} bill={SEATED} mid={pair()} timing={{ '--faceoff-slide-dur': '1ms' }} />,
  },
  {
    id: 'duel-miss',
    family: 'Duel',
    label: 'A duellist misses',
    note: 'Ada answers under the spot and misses: the existing red miss, with the stamp of what it cost; the strip keeps its title and stake.',
    subject: '.board__hero',
    dials: [],
    render: (lead) => (
      <Wall
        light={lead ? 'spot' : 'red'}
        chip={lead ? undefined : 'open'}
        bill={SEATED}
        above={!lead && stamp('−200', ' is-neg')}
        mid={<Hero name="Ada" tone={lead ? 'answering' : 'penalised'} color={colorOf('ada')} />}
      />
    ),
  },
  {
    id: 'duel-rebound',
    family: 'Duel',
    label: 'The rebound returns the pair',
    note: 'The miss has had its dwell: the pair comes back with Ada dim and struck and Rick at the seated level while the red clears; a beat later Rick’s beam and name rise to full and the line under the pair turns over to say who may buzz.',
    subject: '.board__faceoff',
    dials: [],
    render: (lead) => <Rebound lead={lead} />,
  },
  {
    id: 'duel-cut',
    family: 'Duel',
    label: 'A duellist’s beam is cut',
    note: 'Inside a live split, one beam snaps out with its fixture while the other holds: the same cut the rebound shows, played from the split.',
    subject: '.board',
    dials: [],
    render: (lead) => <Wall light="open" chip="open" beams={split(false, !lead)} bill={SEATED} mid={pair(lead ? undefined : 'ada')} />,
  },
  {
    id: 'duel-win',
    family: 'Duel',
    label: 'The duel is won',
    note: 'Rick answers right: the hero turns gold and the stamp says he wins the duel.',
    subject: '.board__award',
    dials: [],
    render: (lead) => (
      <Wall
        light={lead ? 'spot' : 'gold'}
        bill={SEATED}
        above={!lead && stamp('+400 · wins the duel')}
        mid={<Hero name="Rick" tone={lead ? 'answering' : 'awarded'} color={colorOf('rick')} />}
      />
    ),
  },
  {
    id: 'duel-both-missed',
    family: 'Duel',
    label: 'Both duellists miss',
    note: 'Rick misses the rebound too: Both missed is stamped in tungsten over the pair, both names dim and struck in their slots, both beams are cut and the light stands by, with no Open chip and no word about waiting.',
    subject: '.board__award',
    dials: [],
    render: (lead) => (
      <Wall
        dead={!lead}
        light={lead ? 'red' : 'standby'}
        beams={lead ? undefined : split(true, true)}
        bill={SEATED}
        above={lead ? stamp('−200', ' is-neg') : stamp('Both missed', ' is-none')}
        mid={lead ? <Hero name="Rick" tone="penalised" color={colorOf('rick')} /> : BOTH_OUT}
      />
    ),
  },
  {
    id: 'duel-both-missed-answer',
    family: 'Duel',
    label: 'Both missed, then the answer',
    note: 'The answer is shown: it lands under the Both missed stamp as the headline and the pair steps up above the stamp as one small struck row, as a dead question’s answer lands under Nobody got it; the stamp does not move or change size.',
    subject: '.call',
    dials: CALL_DIALS,
    render: (lead) => (
      <Wall
        dead
        light="standby"
        beams={split(true, true)}
        bill={SEATED}
        above={<>{!lead && BOTH_ASIDE}{stamp('Both missed', ' is-none')}</>}
        mid={lead ? BOTH_OUT : <Call call={{ tone: 'none', headline: { text: 'Jupiter' }, names: [] }} colorOf={colorOf} />}
      />
    ),
  },
]
