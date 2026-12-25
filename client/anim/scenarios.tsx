import { useEffect, useRef, useState } from 'preact/hooks'
import { PokerStress } from './PokerStress.tsx'
import { POKER_SCENES } from './poker-scenes.tsx'
import { TugReplay } from './TugReplay.tsx'
import { COLLECT_MS, QUIZ_REACT_LABEL } from '../../shared/protocol.ts'
import { bedIntensity, startBed, stopBed, type Bed, type Cue } from '../sound.ts'
import { FM, NUMERIC, PRODUCED, type Field } from '../cues.ts'
import { Votes } from '../Votes.tsx'
import { Spoken } from '../Spoken.tsx'
import { Burst, CountUp, Glitch, Letters } from '../fx.tsx'
import { FaceOff, Finale } from '../Board.tsx'
import { Host } from '../Host.tsx'
import { ClosestLine, closestStamp, closestStampDelay } from '../ClosestLine.tsx'
import { formatNumber, lineScale, placeOn } from '../../shared/closest.ts'
import { closestAwards } from '../../shared/scoring.ts'
import type { ClosestWall, Tier } from '../../shared/wall.ts'
import { useFinale, useScores } from '../useSocket.ts'
import { ScoresBeat } from '../ScoresBeat.tsx'
import { scoresLeft, scoresOf } from '../../shared/wall.ts'
import type { State } from '../../shared/protocol.ts'
import { ChipStack, Corral, Piece, PlayingCard } from '../PokerParts.tsx'
import { chain, flop, gather, pitch, receive, scatter, street, sweep, toss, turnUp, CHIP_FACE, FOLD, RECEIVE, REVEAL, SHOW, TOSS } from '../toss.ts'
import { mulberry32 } from '../../shared/random.ts'
import type { BurstFrom } from '../fx.ts'
import { RANGE, type Recipe } from '../synth.ts'
import { RevealPicture, RevealStakes } from '../RevealPicture.tsx'
import type { RevealWall } from '../../shared/wall.ts'
import { LIFTS, PILL_CAP } from '../reactions.ts'
import { PHONE_SCENARIOS } from './phone-scenarios.tsx'
import { INK_SCENARIOS } from './ink-scenarios.tsx'
import { STAGE_SCENARIOS } from './stage-scenarios.tsx'
import { BOW_SCENARIOS } from './bow-scenarios.tsx'
import { TANK_SCENARIOS } from './tank-scenarios.tsx'
import { TUG_SCENARIOS } from './tug-scenarios.tsx'
import { GRAMMAR_SCENARIOS } from './grammar-scenarios.tsx'
import { SKETCH_SCENARIOS } from './sketch-scenarios.tsx'
import { LINK_SCENARIOS } from './link-scenarios.tsx'

export type Dial =
  | { var: string; label: string; min: number; max: number; step: number; unit: string }
  | { var: string; label: string; text: true }
  | { recipe: string; label: string; min: number; max: number; step: number; unit: string }
  | { motion: string; label: string; min: number; max: number; step: number; unit: string }

export const dialKey = (d: Dial) => ('var' in d ? d.var : 'recipe' in d ? d.recipe : d.motion)

type Constants = Record<string, Record<string, unknown>>
const MOTION = { TOSS, RECEIVE, REVEAL, FOLD } as unknown as Constants
const COMMITTED = structuredClone(MOTION)

const cell = (table: Constants, key: string) => {
  const [name, field, i] = key.split('.')
  const holder = (i === undefined ? table[name] : table[name][field]) as Record<string, number>
  return { holder, at: i ?? field }
}
export const committedMotion = (key: string) => {
  const { holder, at } = cell(COMMITTED, key)
  return holder[at]
}
export function applyMotion(dialled: Record<string, string>) {
  for (const [name, fields] of Object.entries(COMMITTED)) Object.assign(MOTION[name], structuredClone(fields))
  for (const [key, value] of Object.entries(dialled)) {
    const { holder, at } = cell(MOTION, key)
    holder[at] = parseFloat(value)
  }
}
export function commitMotion(saved: Record<string, string>) {
  for (const [key, value] of Object.entries(saved)) {
    const { holder, at } = cell(COMMITTED, key)
    holder[at] = parseFloat(value)
  }
}

export type Scenario = {
  id: string
  label: string
  family?: string
  note: string
  subject: string
  dials: Dial[]
  sound?: Cue | Cue[]
  tune?: Cue | Cue[]
  render: (lead: boolean) => preact.JSX.Element
}

const FIELD: Record<Field, { min?: number; max: number; step: number; unit: string }> = {
  freq: { max: 4000, step: 10, unit: 'Hz' },
  freqTo: { max: 4000, step: 10, unit: 'Hz' },
  attack: { max: 400, step: 1, unit: 'ms' },
  decay: { max: 2000, step: 5, unit: 'ms' },
  level: { max: 1, step: 0.05, unit: '' },
  sustain: { max: 4000, step: 20, unit: 'ms' },
  release: { max: 2000, step: 5, unit: 'ms' },
  gain: { max: 1.5, step: 0.05, unit: '' },
  delay: { max: 600, step: 5, unit: 'ms' },
  head: { max: 1000, step: 5, unit: 'ms' },
  drive: { max: RANGE.drive[1], step: 0.25, unit: '' },
  pan: { min: RANGE.pan[0], max: RANGE.pan[1], step: 0.05, unit: '' },
  room: { max: RANGE.room[1], step: 0.01, unit: '' },
  hall: { max: RANGE.hall[1], step: 0.01, unit: '' },
  'fm.ratio': { min: RANGE.ratio[0], max: RANGE.ratio[1], step: 0.25, unit: '×' },
  'fm.index': { max: RANGE.index[1], step: 0.1, unit: '' },
  'fm.decay': { max: 2000, step: 5, unit: 'ms' },
}

export function recipeDials(cue: string, recipe: Recipe): Dial[] {
  return recipe.flatMap((layer, i) => {
    const synth = typeof layer.source === 'string'
    const fields: Field[] = [
      ...NUMERIC.filter((f) => typeof layer[f] === 'number' || (synth && PRODUCED.some((p) => p === f))),
      ...(layer.source === 'sine' ? FM.map((f) => `fm.${f}` as const) : []),
    ]
    return fields.map((f) => ({
      recipe: `${cue}.${i}.${f}`,
      label: `${cue} L${i + 1} ${f.replace('.', ' ')}`,
      min: 0,
      ...FIELD[f],
    }))
  })
}

const STAMP: Dial[] = [
  { var: '--stamp-dur', label: 'Stamp', min: 40, max: 600, step: 10, unit: 'ms' },
  { var: '--stamp-scale', label: 'From scale', min: 1, max: 2.5, step: 0.05, unit: '' },
]

const BLOOM: Dial[] = [
  { var: '--bloom-dur', label: 'Bloom', min: 100, max: 2000, step: 20, unit: 'ms' },
  { var: '--bloom-rise', label: 'Rise ease', text: true },
  { var: '--bloom-core', label: 'Core blur', min: 0, max: 60, step: 1, unit: 'px' },
  { var: '--bloom-core-spread', label: 'Core spread', min: 0, max: 30, step: 1, unit: 'px' },
  { var: '--bloom-halo', label: 'Halo blur', min: 0, max: 160, step: 2, unit: 'px' },
  { var: '--bloom-halo-spread', label: 'Halo spread', min: 0, max: 60, step: 1, unit: 'px' },
  { var: '--bloom-name-core', label: 'Name core', min: 0, max: 60, step: 1, unit: 'px' },
  { var: '--bloom-name-halo', label: 'Name halo', min: 0, max: 160, step: 2, unit: 'px' },
]

const MARKS = [
  { name: 'Ada', ms: 0, id: 'var(--id-1)' },
  { name: 'Bo', ms: 180, id: 'var(--id-3)' },
  { name: 'Cy', ms: 430, id: 'var(--id-6)' },
  { name: 'Dee', ms: 720, id: 'var(--id-4)' },
]

const REACTIONS = [
  { word: QUIZ_REACT_LABEL.tooslow, id: 'var(--id-2)' },
  { word: QUIZ_REACT_LABEL.ooh, id: 'var(--id-3)' },
  { word: QUIZ_REACT_LABEL.tooslow, id: 'var(--id-5)' },
  { word: QUIZ_REACT_LABEL.legend, id: 'var(--id-6)' },
  { word: QUIZ_REACT_LABEL.noway, id: 'var(--id-1)' },
  { word: QUIZ_REACT_LABEL.tooslow, id: 'var(--id-4)' },
]

function Timeline({ held = 0 }: { held?: number }) {
  const shown = MARKS.slice(0, MARKS.length - held)
  return (
    <div class="timeline" style={{ '--lanes': 1 }}>
      <div class="timeline__scale">
        <span>0 ms</span>
        <span>{COLLECT_MS} ms</span>
      </div>
      <div class="timeline__rail" />
      <div class="timeline__field">
        <div class="timeline__pins" aria-hidden="true">
          {shown.map((m) => (
            <span
              key={m.name}
              class="timeline__pin"
              style={{ '--at': `${(m.ms / COLLECT_MS) * 100}%`, '--lane': 0, '--id': m.id }}
            />
          ))}
        </div>
        <ol class="timeline__marks">
          {shown.map((m) => (
            <li
              key={m.name}
              class="timeline__mark"
              style={{ '--at': `${(m.ms / COLLECT_MS) * 100}%`, '--lane': 0, '--id': m.id }}
            >
              <span class="timeline__tag">
                <span class="timeline__name" data-text={m.name}>{m.name}</span>
                {m.ms > 0 && <span class="timeline__ms readout">+{m.ms}</span>}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

const VOTERS = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6']

const GUESSES: [string, string, number, string][] = [
  ['ada', 'Ada', 1700, 'var(--id-1)'], ['cy', 'Cy', 1500, 'var(--id-6)'], ['bo', 'Bo', 1200, 'var(--id-3)'],
  ['di', 'Di', 1720, 'var(--id-4)'], ['ed', 'Ed', 1650, 'var(--id-5)'], ['fen', 'Fen', 900, 'var(--id-2)'],
  ['gus', 'Gus', 25000, 'var(--id-1)'],
]

function closestWall(revealed: boolean): ClosestWall {
  const truth = 1665
  const base: ClosestWall = { unit: 'steps', points: 200, guessers: GUESSES.map(([id]) => ({ id, guessed: true })) }
  if (!revealed) return base
  const paid = closestAwards(Object.fromEntries(GUESSES.map(([id, , g]) => [id, g])), truth, 200)
  const scale = lineScale(GUESSES.map(([, , g]) => g), truth)
  const nearest = Math.min(...GUESSES.map(([, , g]) => Math.abs(g - truth)))
  const marks = GUESSES.map(([id, name, guess]) => ({
    id, name, guess, text: formatNumber(guess), ...placeOn(scale, guess), off: Math.abs(guess - truth), paid: paid[id] ?? 0,
    ...(paid[id] && { place: Math.abs(guess - truth) === nearest ? (1 as const) : (2 as const) }),
  })).sort((a, b) => a.guess - b.guess)
  return {
    ...base,
    truth: { value: truth, text: formatNumber(truth), at: placeOn(scale, truth).at },
    marks,
    winners: marks.filter((m) => m.place === 1).map((m) => ({ name: m.name, paid: m.paid, off: m.off })),
  }
}

function ClosestScene({ revealed }: { revealed: boolean }) {
  const c = closestWall(revealed)
  const colorOf = (id: string) => GUESSES.find(([g]) => g === id)?.[3] ?? 'var(--chalk)'
  return (
    <section class="board__wall is-choice">
      <div class="board__above">
        {revealed && <p class="board__award is-closest" style={{ animationDelay: closestStampDelay(c) }}>{closestStamp(c)}</p>}
      </div>
      <div class="board__mid"><p class="board__question">How many steps are in the Eiffel Tower to the top?</p></div>
      <div class="board__below"><ClosestLine c={c} closed={!revealed} colorOf={colorOf} /></div>
    </section>
  )
}

const CAMEL = new URL('../../packs/images/camel.svg', import.meta.url).href
const REVEAL_MS = 10_000

function RevealScene({ lead }: { lead: boolean }) {
  const clock = useRef<HTMLSpanElement>(null)
  const t = useRef(0)
  const [, frame] = useState(0)
  useEffect(() => {
    let id = 0
    const read = () => {
      const at = clock.current?.getAnimations()[0]?.currentTime
      if (typeof at === 'number' && at !== t.current) {
        t.current = at
        frame((n) => n + 1)
      }
      id = requestAnimationFrame(read)
    }
    id = requestAnimationFrame(read)
    return () => cancelAnimationFrame(id)
  }, [])
  const done = t.current >= REVEAL_MS
  const wall: RevealWall = { from: 0, until: REVEAL_MS, live: !done, sharp: done, opensAt: 0 }
  const now = () => t.current
  return (
    <section class="board__wall">
      <span ref={clock} class="reveal-clock" aria-hidden="true" style={{ position: 'absolute', opacity: 0, animation: `fx-flip ${REVEAL_MS + 500}ms linear both` }} />
      <div class="board__above" />
      <div class="board__mid">
        {!lead && <RevealPicture src={CAMEL} reveal={wall} now={now} />}
        <p class="board__question">What is this?</p>
      </div>
      <div class="board__below" />
      {!lead && <RevealStakes value={200} reveal={wall} now={now} />}
    </section>
  )
}

const PODIUM: Tier[] = [{ place: 1, names: ['Ada'], score: 900 }, { place: 2, names: ['Bo'], score: 700 }, { place: 3, names: ['Cy'], score: 400 }]

function FinaleScene() {
  const [spentAt] = useState(() => performance.now())
  const room = {
    grouping: 'solo' as const,
    players: [{ id: 'a', name: 'Ada', hue: 7, connected: true }, { id: 'b', name: 'Bo', hue: 9, connected: true }, { id: 'c', name: 'Cy', hue: 8, connected: true }],
    teams: [],
    scores: { a: 900, b: 700, c: 400 },
    setlist: { blocks: [{ game: 'trivia', options: {}, count: 1 }], at: 1, done: 0, spentAt },
  }
  const { step, elapsed } = useFinale(room, () => performance.now(), true)
  return (
    <Finale
      tiers={PODIUM}
      step={step}
      elapsedMs={elapsed}
      cards={[
        { id: 'fastest', title: 'Fastest buzz', name: 'Bo', detail: '41 ms · 12 ms ahead' },
        { id: 'comeback-h', title: 'Comeback', name: 'Hal', detail: '8th to 2nd' },
        { id: 'minigame-1', title: 'Sketch', name: 'Ada', detail: '300 points' },
      ]}
    />
  )
}

function HostDeskScene({ lead }: { lead: boolean }) {
  const [at] = useState(() => Date.now())
  const names = ['Ada', 'Bo', 'Cy', 'Dee', 'Eve', 'Fay']
  const state: State = {
    grouping: 'solo',
    teams: [],
    players: names.map((name, i) => ({ id: name.toLowerCase(), name, hue: [1, 3, 5, 7, 8, 9][i]!, connected: true })),
    scores: { ada: 800, bo: 600, cy: 400, dee: 400, eve: 200, fay: 0 },
    game: { id: 'trivia', options: {}, moduleState: {} },
    games: [{ id: 'trivia', name: 'Trivia', options: [] }],
    duelRules: [],
    items: {},
    effects: [],
    packs: ['party-30.txt'],
    packSizes: { 'party-30.txt': 30 },
    packCost: {},
    setlists: [],
    readingActive: false,
    autoplay: { on: true, nextSec: 4, buzzSec: 12, reboundSec: 4, introSec: 10 },
    answerWindowSec: 8,
    revealSec: 12,
    choiceSec: 15,
    mirrorFragments: false,
    sound: { volume: 1, music: true, muted: false },
    round: {
      questionId: 'q-host',
      attemptId: 'a-host',
      phase: lead ? 'ARMED' : 'LOCKED',
      armedAt: at - 2000,
      value: 400,
      order: lead ? [] : [
        { playerId: 'ada', name: 'Ada', at: at - 500, deltaMs: 0 },
        { playerId: 'bo', name: 'Bo', at: at - 360, deltaMs: 140 },
      ],
      total: lead ? 0 : 2,
      lockedOut: [],
      played: true,
      fragments: ['Which country produces the most coffee in the world?'],
      spoken: lead ? undefined : { name: 'Ada', transcript: 'Brazil', hit: true },
    },
    desk: {
      boards: 1,
      undoId: lead ? 1 : 2,
      undo: lead ? ['Arm'] : ['Buzz · Ada', 'Arm'],
      question: {
        pack: 'party-30.txt',
        index: 4,
        total: 30,
        fragments: ['Which country produces the most coffee in the world?'],
        read: 1,
        now: true,
        answer: 'Brazil',
        value: 400,
      },
    },
  }
  return <Host preview={{ state, connected: true, link: 'online', now: at }} />
}

function BeatScene({ crowd = false, late }: { crowd?: boolean; late?: number }) {
  const [at] = useState(() => performance.now() + (late === undefined ? 400 : -late))
  const names = crowd ? ['Ada', 'Bo', 'Cy', 'Di', 'Eve', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jun', 'Kit', 'Maximiliana'] : ['Rick', 'Ada', 'Bo', 'Cy', 'Nia', 'Zed']
  const before = crowd ? [900, 800, 700, 650, 600, 500, 400, 300, 200, 100, 100, 0] : [600, 400, 300, 100, 0, 0]
  const gains = crowd ? [0, 0, 400, 0, 0, 500, 0, 0, 1000, 0, 0, 400] : [0, 700, 0, 700, 700, 0]
  const room = {
    grouping: 'solo',
    teams: [],
    players: names.map((name, i) => ({ id: name.toLowerCase(), name, hue: [7, 9, 8, 3, 6, 5][i % 6], connected: true })),
    scores: Object.fromEntries(names.map((name, i) => [name.toLowerCase(), before[i]! + gains[i]!])),
    scoresBeat: { id: 'harness', at, game: crowd ? 'trivia' : 'tug', winners: crowd ? [] : ['Ada', 'Cy', 'Nia'].map((name) => ({ key: name.toLowerCase(), name })), gains: Object.fromEntries(names.flatMap((name, i) => (gains[i] ? [[name.toLowerCase(), gains[i]!]] : []))), ...(late !== undefined && { match: true }) },
  } as unknown as State
  const now = () => performance.now()
  const step = useScores(room.scoresBeat, now, true)
  const scores = scoresOf(room)!
  return (
    <section class="board__wall">
      {step !== 'over' && (
        <ScoresBeat scores={scores} step={step} colorOf={(r) => `var(--id-${room.players.find((p) => p.id === r.key)!.hue})`} sound left={scoresLeft(room.scoresBeat, now())} since={now() - at} />
      )}
    </section>
  )
}

function Stage({
  above,
  mid,
  below,
  over,
}: {
  above?: preact.JSX.Element | false
  mid?: preact.JSX.Element | false
  below?: preact.JSX.Element | false
  over?: preact.JSX.Element | false
}) {
  return (
    <section class="board__wall">
      <div class="board__above">{above}</div>
      <div class="board__mid">{mid}</div>
      <div class="board__below">{below}</div>
      {over}
    </section>
  )
}

const ms = (v: string, max: number, label = 'Duration'): Dial => ({ var: v, label, min: 0, max, step: 5, unit: 'ms' })
const amount = (v: string, min: number, max: number, step: number, unit: string, label = 'Amount'): Dial => ({
  var: v,
  label,
  min,
  max,
  step,
  unit,
})
const STAGGER: Dial = { var: '--fx-stagger', label: 'Stagger', min: 0, max: 200, step: 5, unit: 'ms' }
const BURST_DIALS = [ms('--fx-burst-dur', 3000), amount('--fx-burst-amp', 0, 12, 0.1, 'em')]

type El = (cls: string) => preact.JSX.Element
const word = (text = 'Ada'): El => (cls) => <p class={`fx-demo ${cls}`}>{text}</p>
const glitchWord: El = (cls) => <p class="fx-demo">{cls ? <Glitch text="Ada" /> : 'Ada'}</p>
const letters = (text: string): El => (cls) => (
  <p class="fx-demo">
    <Letters text={text} class={cls} />
  </p>
)
const tile: El = (cls) => <div class={`fx-tile ${cls}`} />
const chip: El = (cls) => <span class={`chip chip--won ${cls}`}>Winner</span>

function fx(
  family: string,
  name: string,
  label: string,
  note: string,
  dials: Dial[],
  show: 'enter' | 'class',
  el: El,
): Scenario {
  return {
    id: `fx-${name}`,
    label,
    family,
    note,
    subject: `.fx-${name}`,
    dials,
    render: (lead) => (
      <div class="fx-stage">
        {!lead ? el(`fx-${name}`) : show === 'enter' ? <div style="visibility:hidden">{el('')}</div> : el('')}
      </div>
    ),
  }
}

function burst(
  kind: 'sparkle' | 'dust' | 'confetti' | 'embers' | 'stars' | 'emoji',
  label: string,
  note: string,
  aim: { from?: BurstFrom; angle?: number; spread?: number } = {},
): Scenario {
  return {
    id: `fx-burst-${kind}${aim.from ? `-${[aim.from].flat().join('-')}` : ''}`,
    label,
    family: 'Particles',
    note,
    subject: '.fx-burst',
    dials: BURST_DIALS,
    render: (lead) => (
      <div class="fx-stage">
        <p class="fx-demo fx-anchor">
          {aim.from ? 'Alexander' : 'Ada'}
          {!lead && <Burst kind={kind} glyph="🦆" {...aim} />}
        </p>
      </div>
    ),
  }
}

const FX: Scenario[] = [
  {
    id: 'fx-palette',
    label: 'Palette',
    family: 'Palette',
    note: 'The effect palette, --fx-1 to --fx-8. Matte, warm-tinted, no cyan. Three knobs move all eight.',
    subject: '.fx-swatches',
    dials: [
      amount('--fx-light', 0.4, 0.95, 0.01, '', 'Lightness'),
      amount('--fx-chroma', 0, 0.25, 0.005, '', 'Chroma'),
      amount('--fx-tint', 0, 60, 1, '%', 'Tungsten tint'),
    ],
    render: () => (
      <div class="fx-stage">
        <div class="fx-swatches">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div class="fx-swatch" style={`background:var(--fx-${n})`}>
              {n}
            </div>
          ))}
        </div>
      </div>
    ),
  },

  fx('Entrances', 'fade', 'Fade', 'fx-fade — the quietest arrival.', [ms('--fx-fade-dur', 1000)], 'enter', word()),
  fx('Entrances', 'pop', 'Pop', 'fx-pop — scales past full size and settles. Amount is the overshoot.', [ms('--fx-pop-dur', 1000), amount('--fx-pop-amp', 1, 1.6, 0.01, '')], 'enter', word()),
  fx('Entrances', 'drop', 'Drop', 'fx-drop — falls in and squashes on landing. Amount is the fall.', [ms('--fx-drop-dur', 1200), amount('--fx-drop-amp', 0, 4, 0.1, 'em')], 'enter', word()),
  fx('Entrances', 'rise', 'Rise', 'fx-rise — floats up into place. Amount is the distance.', [ms('--fx-rise-dur', 1200), amount('--fx-rise-amp', 0, 3, 0.1, 'em')], 'enter', word()),
  fx('Entrances', 'slide', 'Slide', 'fx-slide — slides in from --fx-from (-1 left, 1 right) at the glide rate, fast then slow. Amount is the distance.', [ms('--fx-slide-dur', 1200), amount('--fx-slide-amp', 0, 6, 0.1, 'em')], 'enter', word()),
  ...(['charge', 'even'] as const).map((rate): Scenario => ({
    id: `fx-slide-${rate}`,
    label: `Slide (${rate})`,
    family: 'Entrances',
    note: `fx-slide fx-slide--${rate} — ${rate === 'charge' ? 'slow then fast, for things that hit something at the end' : 'eases both ends, for moving between two places'}.`,
    subject: '.fx-slide',
    dials: [ms('--fx-slide-dur', 1200), amount('--fx-slide-amp', 0, 6, 0.1, 'em')],
    render: (lead) => (
      <div class="fx-stage">
        {lead ? <p class="fx-demo" style="visibility:hidden">Ada</p> : <p class={`fx-demo fx-slide fx-slide--${rate}`}>Ada</p>}
      </div>
    ),
  })),
  fx('Entrances', 'flip', 'Flip', 'fx-flip — turns over like a card.', [ms('--fx-flip-dur', 1200)], 'enter', chip),
  fx('Entrances', 'zoom', 'Zoom', 'fx-zoom — scales in from large with a blur clearing. Amount is the start scale.', [ms('--fx-zoom-dur', 1200), amount('--fx-zoom-amp', 1, 4, 0.05, '')], 'enter', word()),
  fx('Entrances', 'shrink', 'Shrink out', 'fx-shrink — shrinks and fades out.', [ms('--fx-shrink-dur', 1000)], 'class', word()),
  {
    id: 'fx-poof',
    label: 'Poof out',
    family: 'Entrances',
    note: 'fx-poof with <Burst kind="dust">: gone in a puff.',
    subject: '.fx-poof, .fx-burst',
    dials: [ms('--fx-poof-dur', 1000), ...BURST_DIALS],
    render: (lead) => (
      <div class="fx-stage">
        <p class="fx-demo fx-anchor">
          <span class={lead ? '' : 'fx-poof'} style="display:inline-block">
            Ada
          </span>
          {!lead && <Burst kind="dust" />}
        </p>
      </div>
    ),
  },

  fx('Loops', 'bob', 'Bob', 'fx-bob — up and down. Amount is the height.', [ms('--fx-bob-dur', 4000), amount('--fx-bob-amp', 0, 1, 0.01, 'em')], 'class', word()),
  fx('Loops', 'float', 'Float', 'fx-float — slow drift. Amount is the reach.', [ms('--fx-float-dur', 8000), amount('--fx-float-amp', 0, 1, 0.01, 'em')], 'class', tile),
  fx('Loops', 'breathe', 'Breathe', 'fx-breathe — gentle scale pulse. Amount is the peak scale.', [ms('--fx-breathe-dur', 6000), amount('--fx-breathe-amp', 1, 1.3, 0.01, '')], 'class', tile),
  fx('Loops', 'heartbeat', 'Heartbeat', 'fx-heartbeat — double pulse, then rest. Amount is the peak scale.', [ms('--fx-heartbeat-dur', 4000), amount('--fx-heartbeat-amp', 1, 1.4, 0.01, '')], 'class', tile),
  fx('Loops', 'sway', 'Sway', 'fx-sway — tilts back and forth. Amount is the angle.', [ms('--fx-sway-dur', 6000), amount('--fx-sway-amp', 0, 20, 0.5, 'deg')], 'class', chip),
  fx('Loops', 'wiggle', 'Wiggle', 'fx-wiggle — a quick shake, then rest. Amount is the angle.', [ms('--fx-wiggle-dur', 4000), amount('--fx-wiggle-amp', 0, 30, 0.5, 'deg')], 'class', chip),
  fx('Loops', 'glow-pulse', 'Glow pulse', 'fx-glow-pulse — a glow swells and fades. Amount is the radius.', [ms('--fx-glow-pulse-dur', 6000), amount('--fx-glow-pulse-amp', 0, 60, 1, 'px')], 'class', word()),
  fx('Loops', 'spin', 'Spin', 'fx-spin — slow rotation.', [ms('--fx-spin-dur', 20000)], 'class', tile),

  fx('Hits', 'shake', 'Shake', 'fx-shake — no. Amount is the distance.', [ms('--fx-shake-dur', 1200), amount('--fx-shake-amp', 0, 1, 0.01, 'em')], 'class', word()),
  fx('Hits', 'squash', 'Squash', 'fx-squash — squash and stretch. Amount is the squash.', [ms('--fx-squash-dur', 1200), amount('--fx-squash-amp', 0, 0.6, 0.01, '')], 'class', tile),
  fx('Hits', 'flash', 'Flash', 'fx-flash — a flash of brightness.', [ms('--fx-flash-dur', 1200)], 'class', word()),
  {
    id: 'fx-flash-tint',
    label: 'Flash (tint)',
    family: 'Hits',
    note: 'fx-flash fx-flash--tint — brightens and flashes the text to --fx-color (brass here).',
    subject: '.fx-flash',
    dials: [ms('--fx-flash-dur', 1200)],
    render: (lead) => (
      <div class="fx-stage">
        <p class={lead ? 'fx-demo' : 'fx-demo fx-flash fx-flash--tint'} style="--fx-color: var(--brass)">400</p>
      </div>
    ),
  },
  fx('Hits', 'ripple', 'Ripple', 'fx-ripple — a ring spreads out. Amount is the end scale.', [ms('--fx-ripple-dur', 2000), amount('--fx-ripple-amp', 1, 4, 0.05, '')], 'class', tile),
  fx('Hits', 'nudge', 'Nudge', 'fx-nudge — a small recoil. Amount is the distance.', [ms('--fx-nudge-dur', 1000), amount('--fx-nudge-amp', 0, 1, 0.01, 'em')], 'class', chip),
  fx('Hits', 'wobble', 'Wobble', 'fx-wobble — jelly. Amount is the skew.', [ms('--fx-wobble-dur', 2000), amount('--fx-wobble-amp', 0, 40, 0.5, 'deg')], 'class', tile),
  fx('Hits', 'tada', 'Tada', 'fx-tada — grow, tilt, settle. Amount is the scale.', [ms('--fx-tada-dur', 2000), amount('--fx-tada-amp', 1, 1.5, 0.01, '')], 'class', word()),

  fx('Text', 'wave', 'Wave', 'fx-wave on <Letters>. Amount is the height.', [ms('--fx-wave-dur', 4000), amount('--fx-wave-amp', 0, 1, 0.01, 'em'), STAGGER], 'class', letters('Ada wins')),
  fx('Text', 'rainbow', 'Rainbow', 'fx-rainbow on <Letters> — cycles the effect palette.', [ms('--fx-rainbow-dur', 8000)], 'class', letters('Ada wins')),
  fx('Text', 'cascade', 'Cascade', 'fx-cascade on <Letters> — letters pop in one by one.', [ms('--fx-cascade-dur', 1000), STAGGER], 'enter', letters('Ada wins')),
  fx('Text', 'jitter', 'Jitter', 'fx-jitter on <Letters> — nervous letters. Amount is the twitch.', [ms('--fx-jitter-dur', 4000), amount('--fx-jitter-amp', 0, 0.05, 0.001, 'em')], 'class', letters('Ada wins')),
  fx('Text', 'type', 'Type', 'fx-type on <Letters> — types itself out.', [ms('--fx-type-dur', 300, 'Per letter')], 'enter', letters('Ada wins the round')),
  fx('Text', 'shine', 'Shine', 'fx-shine — a highlight sweeps across.', [ms('--fx-shine-dur', 6000)], 'class', word('Winner')),
  fx('Text', 'glitch', 'Glitch', '<Glitch text> — CMY channels through quadrant windows, and a torn band. Bursts of stutter, then a breather; a new cut every burst. Amount is the shove.', [ms('--fx-glitch-dur', 1000, 'Burst'), ms('--fx-glitch-rest', 6000, 'Breather'), ms('--fx-glitch-flash', 300, 'Flash'), amount('--fx-glitch-amp', 0, 0.3, 0.01, 'em')], 'class', glitchWord),
  fx('Text', 'neon', 'Neon', 'fx-neon — flickers on and holds a glow.', [ms('--fx-neon-dur', 3000)], 'enter', word()),
  {
    id: 'fx-count',
    label: 'Count up',
    family: 'Text',
    note: '<CountUp to={400} /> — rolls up to its value. Not for measurements.',
    subject: '.fx-count',
    dials: [],
    render: (lead) => (
      <div class="fx-stage">
        <p class="fx-demo">{lead ? 0 : <CountUp to={400} />}</p>
      </div>
    ),
  },

  burst('sparkle', 'Sparkle', '<Burst kind="sparkle"> — warm glints around the element.'),
  burst('dust', 'Dust', '<Burst kind="dust"> — a puff to either side.'),
  burst('confetti', 'Confetti', '<Burst kind="confetti"> — the effect palette, thrown up and falling. Runs twice the duration.'),
  burst('embers', 'Embers', '<Burst kind="embers"> — sparks drifting up. Runs 1.5× the duration.'),
  burst('stars', 'Stars', '<Burst kind="stars"> — brass stars flung out.'),
  burst('emoji', 'Emoji', '<Burst kind="emoji" glyph="🦆"> — any glyph, flung up.'),
  burst('sparkle', 'Sparkle (edge)', '<Burst kind="sparkle" from="edge"> — along the whole outline, out from each side.', { from: 'edge' }),
  burst('dust', 'Dust (bottom)', '<Burst kind="dust" from="bottom"> — along the bottom edge, spreading sideways: something heavy landing.', { from: 'bottom' }),
  burst('dust', 'Dust (sides and bottom)', '<Burst kind="dust" from={[\'left\', \'bottom\', \'right\']}> — out of both sides and the bottom: the points stamp landing.', { from: ['left', 'bottom', 'right'] }),
  burst('confetti', 'Confetti (top)', '<Burst kind="confetti" from="top"> — off the whole top edge of a wide word.', { from: 'top' }),
]

const PATCH = { w: 576, h: 320 }
const pokerStage = (children: preact.ComponentChildren) => (
  <div class="fx-stage">
    <div class="felt felt--board poker-patch" style={{ width: `${PATCH.w}px`, height: `${PATCH.h}px`, '--card-w': '56px' }}>
      <div class="felt__lamp felt__lamp--centre" />
      <div class="poker-layer" style={{ '--show-grow': SHOW.grow, '--lamp-x': PATCH.w / 2, '--lamp-y': PATCH.h / 2, '--lamp-reach': Math.hypot(PATCH.w, PATCH.h) / 2 }}>{children}</div>
    </div>
  </div>
)

const range = (key: string, label: string, min: number, max: number, step: number, unit = ''): Dial[] => [
  { motion: `${key}.0`, label: `${label}, least`, min, max, step, unit },
  { motion: `${key}.1`, label: `${label}, most`, min, max, step, unit },
]
const SHADOW: Dial[] = [
  { var: '--card-shadow-rest', label: 'Shadow at rest', min: 0, max: 0.1, step: 0.005, unit: '' },
  { var: '--card-shadow-contact', label: 'Shadow darkness at the edge', min: 0, max: 1, step: 0.01, unit: '' },
  { var: '--card-shadow-drop', label: 'Shadow drop in the air', min: 0, max: 0.4, step: 0.01, unit: '' },
  { var: '--card-shadow-spread', label: 'Shadow spread in the air', min: 0, max: 0.3, step: 0.01, unit: '' },
  { var: '--card-shadow-dark', label: 'Shadow darkness in the air', min: 0, max: 0.5, step: 0.01, unit: '' },
]
const TURN: Dial[] = [
  { motion: 'REVEAL.hinge', label: 'Hinge, in from the lifted side', min: 0.5, max: 1, step: 0.01, unit: '' },
  { motion: 'REVEAL.turnMs', label: 'Turn over', min: 120, max: 900, step: 10, unit: 'ms' },
  { var: '--card-turn-shade', label: 'Face darkens on its edge', min: 0, max: 0.9, step: 0.01, unit: '' },
]
const FOLD_DIALS: Dial[] = [
  { motion: 'FOLD.reachThrown', label: 'Throw reach', min: 0, max: 0.8, step: 0.01, unit: '' },
  { motion: 'FOLD.reachFlick', label: 'Extra reach, full flick', min: 0, max: 0.8, step: 0.01, unit: '' },
  { motion: 'FOLD.reachSoft', label: 'Soft flick reach', min: 0, max: 0.8, step: 0.01, unit: '' },
  { motion: 'FOLD.reachTimeout', label: 'Timeout reach', min: 0, max: 0.6, step: 0.01, unit: '' },
  { motion: 'FOLD.reachVary', label: 'Reach varies ±', min: 0, max: 0.6, step: 0.01, unit: '' },
  { motion: 'FOLD.heading', label: 'Heading varies ±', min: 0, max: 30, step: 1, unit: '°' },
  { motion: 'FOLD.bend', label: 'Bend with the flick', min: 0, max: 45, step: 1, unit: '°' },
  { motion: 'FOLD.spinQuiet', label: 'Quiet spin', min: 0, max: 1.5, step: 0.05, unit: '°/ms' },
  ...range('FOLD.spinWild', 'Wild spin', 0, 4, 0.05, '°/ms'),
  { motion: 'TOSS.skidTau', label: 'Cloth drag', min: 50, max: 600, step: 10, unit: 'ms' },
  { motion: 'TOSS.spinTau', label: 'Spin drag', min: 20, max: 300, step: 5, unit: 'ms' },
  ...SHADOW,
]

function foldScenario(id: string, label: string, flick: { dx: number; dy: number; speed: number } | null, wild: -1 | 0 | 1 = -1): Scenario {
  const from = { x: PATCH.w / 2, y: PATCH.h * 0.86, rot: -4 }
  const aim = { x: PATCH.w / 2, y: PATCH.h * 0.45 }
  return {
    id,
    label,
    family: 'Poker',
    note: `${label}: thrown with friction and spin, left to lie for a beat, then popped away. Tune FOLD and TOSS in client/toss.ts.`,
    subject: '.poker-piece',
    dials: FOLD_DIALS,
    tune: ['poker-fold'],
    render: (lead) => pokerStage(([0, 1] as const).map((k) => {
      const held = { ...from, x: from.x + (k ? 16 : -16) }
      const thrown = toss(held, aim, flick, mulberry32(k + 3), 0, k === wild)
      return <Piece key={`${k}-${lead}`} pose={lead ? held : thrown.rest} frames={lead ? null : chain(thrown.frames, 800 + k * 60, [thrown.frames[thrown.frames.length - 1]])} sound={k ? undefined : { air: 'poker-fold' }}>
        <PlayingCard card={null} up={false} />
      </Piece>
    })),
  }
}

const dealScenario: Scenario = {
  id: 'poker-deal',
  label: 'Deal',
  family: 'Poker',
  note: 'Two cards pitched from the dealer land loose; the player gathers the pair and taps it square. Tune TOSS and RECEIVE in client/toss.ts.',
  subject: '.poker-piece',
  tune: ['poker-deal', 'poker-tap'],
  dials: [
    { motion: 'RECEIVE.scatter', label: 'Lands off its place', min: 0, max: 1, step: 0.01, unit: '' },
    { motion: 'RECEIVE.scatterRot', label: 'Lands off square', min: 0, max: 45, step: 1, unit: '°' },
    ...range('RECEIVE.reactMs', 'Reach for the pair', 0, 1000, 10, 'ms'),
    { motion: 'RECEIVE.squareRot', label: 'Askew once gathered', min: 0, max: 15, step: 0.5, unit: '°' },
    ...range('RECEIVE.tapDepth', 'Tap depth', 0, 0.08, 0.002),
    ...range('RECEIVE.tapMs', 'Each half of a tap', 20, 200, 5, 'ms'),
    ...range('RECEIVE.tapGap', 'Between taps', 20, 400, 10, 'ms'),
    { motion: 'TOSS.skidTau', label: 'Cloth drag', min: 50, max: 600, step: 10, unit: 'ms' },
    ...SHADOW,
  ],
  render: (lead) => {
    const neat = ([0, 1] as const).map((k) => ({ x: PATCH.w / 2 + (k ? 8 : -8), y: PATCH.h * 0.72, rot: k ? 3 : -2 }))
    const flights = neat.map((spot, k) => pitch({ x: PATCH.w / 2, y: -90 }, scatter(spot, 56, mulberry32(k + 21)), mulberry32(k + 11)))
    const collect = 150 + flights[1][flights[1].length - 1].t + 300
    return pokerStage(neat.map((spot, k) =>
      <Piece key={`${k}-${lead}`} pose={spot} frames={lead ? null : receive(flights[k], spot, collect - k * 150, mulberry32(31))} delay={k * 150} sound={k ? { air: 'poker-deal' } : { air: 'poker-deal', tap: 'poker-tap' }}>
        <PlayingCard card={null} up={false} />
      </Piece>))
  },
}

const BOARD_SLOTS = [0, 1, 2, 3].map((i) => ({ x: PATCH.w / 2 + (i - 1.5) * 64 + (i % 2 ? 2 : -2), y: PATCH.h * 0.5 + (i === 1 ? 2 : -1), rot: [-1, 1.5, 0.5, -1.5][i] }))

const flopScenario: Scenario = {
  id: 'poker-flop',
  label: 'Flop',
  family: 'Poker',
  note: 'The flop lands as one face-down stack, is turned over, and spread left to right with one push. Tune REVEAL in client/toss.ts.',
  subject: '.poker-piece',
  tune: ['poker-deal', 'poker-flip'],
  dials: [
    ...range('REVEAL.stackIn', 'Stack lands right of slot 1', 0, 0.8, 0.01),
    ...range('REVEAL.stackRot', 'Stack lands off square', 0, 20, 0.5, '°'),
    ...range('REVEAL.stackStep', 'Each card ahead', 0, 0.2, 0.005),
    ...range('REVEAL.stackFan', 'Each card rides on', 0, 0.3, 0.005),
    ...range('REVEAL.stackTwist', 'Each card twisted', 0, 8, 0.25, '°'),
    ...range('REVEAL.beatMs', 'Lies face down', 0, 800, 10, 'ms'),
    ...range('REVEAL.afterTurnMs', 'Pause after turning', 0, 400, 10, 'ms'),
    { motion: 'REVEAL.spreadLag', label: 'Spread lag, up to', min: 0, max: 120, step: 5, unit: 'ms' },
    ...TURN,
    ...SHADOW,
  ],
  render: (lead) => {
    const laid = flop({ x: PATCH.w / 2, y: -90 }, BOARD_SLOTS.slice(0, 3), 56, mulberry32(41))
    return pokerStage(['Ah', 'Kd', '7c'].map((card, k) =>
      <Piece key={`${k}-${lead}`} pose={BOARD_SLOTS[k]} frames={lead ? null : laid.frames[k]} sound={k ? undefined : { air: 'poker-deal', flip: 'poker-flip' }}>
        <PlayingCard card={card} up hinge={lead ? undefined : laid.hinge} />
      </Piece>))
  },
}

const streetScenario: Scenario = {
  id: 'poker-street',
  label: 'Turn card',
  family: 'Poker',
  note: 'A turn or river card lands face down off its slot, is turned over, and drawn into line. Tune REVEAL in client/toss.ts.',
  subject: '.poker-piece',
  tune: ['poker-deal', 'poker-flip'],
  dials: [
    ...range('REVEAL.offSlot', 'Lands off its slot', 0, 0.8, 0.01),
    ...range('REVEAL.offRot', 'Lands off square', 0, 25, 0.5, '°'),
    ...range('REVEAL.beatMs', 'Lies face down', 0, 800, 10, 'ms'),
    ...range('REVEAL.afterTurnMs', 'Pause after turning', 0, 400, 10, 'ms'),
    ...TURN,
    ...SHADOW,
  ],
  render: (lead) => {
    const laid = street({ x: PATCH.w / 2, y: -90 }, BOARD_SLOTS[3], 56, mulberry32(43))
    return pokerStage(['Ah', 'Kd', '7c', 'Qs'].map((card, i) => i < 3
      ? <Piece key={i} pose={BOARD_SLOTS[i]}><PlayingCard card={card} up /></Piece>
      : lead ? null : <Piece key={i} pose={BOARD_SLOTS[i]} frames={laid.frames} sound={{ air: 'poker-deal', flip: 'poker-flip' }}><PlayingCard card={card} up hinge={laid.hinge} /></Piece>))
  },
}

const showdownScenario: Scenario = {
  id: 'poker-showdown',
  label: 'Showdown',
  family: 'Poker',
  note: 'A player shows their pair: it turns over as one on the edge nearer the middle, comes down mirrored there, then spreads a quarter larger so both faces show. Tune REVEAL and SHOW in client/toss.ts.',
  subject: '.poker-piece',
  dials: [...TURN, ...SHADOW],
  tune: 'poker-flip',
  render: (lead) => {
    const middle = { x: PATCH.w / 2, y: PATCH.h / 2 }
    const pair = ([0, 1] as const).map((k) => ({ x: PATCH.w * 0.2 + (k ? 8 : -8), y: PATCH.h * 0.5 + (k ? 2 : 0), rot: 8 + (k ? 3 : -2) }))
    const shown = turnUp(pair, middle, 56)
    return pokerStage(pair.map((faceDown, k) => {
      return lead
        ? <Piece key={`${k}-down`} pose={faceDown}><PlayingCard card={null} up={false} /></Piece>
        : <Piece key={`${k}-up`} pose={shown[k].rest} frames={shown[k].frames} sound={k ? undefined : { flip: 'poker-flip' }}><PlayingCard card={k ? 'Kh' : 'Ks'} up hinge={shown[k].hinge} class="poker-card--shown" /></Piece>
    }))
  },
}

function BedDesk({ bed, lead }: { bed: Bed; lead: boolean }) {
  const [intensity, setIntensity] = useState(bed === 'groove' ? 1 : 0)
  useEffect(() => {
    if (lead) return
    bedIntensity(intensity, 0)
    startBed(bed)
    return stopBed
  }, [bed, lead])
  useEffect(() => bedIntensity(intensity), [intensity])
  return (
    <Stage
      mid={<p class="board__hero">{bed}</p>}
      below={
        <label class="field">
          Intensity {intensity.toFixed(2)}
          <input type="range" min="0" max="1" step="0.05" value={intensity} onInput={(e) => setIntensity(Number(e.currentTarget.value))} />
        </label>
      }
    />
  )
}

const cueScenario = (id: string, cue: Cue, label: string, note: string): Scenario => ({
  id, family: 'Sound', label, note, subject: '.board__hero', dials: [], sound: cue,
  render: (lead) => <Stage mid={<p class="board__hero">{lead ? '' : label}</p>} below={<Timeline />} />,
})

export const SCENARIOS: Scenario[] = [
  {
    id: 'mark',
    family: 'Signature',
    label: 'A mark lands',
    note: 'Three marks are already down. The fourth arrives — which is what the board does all through the collection window, one packet at a time.',
    subject: '.timeline__mark',
    dials: [...STAMP, ...BLOOM],
    sound: 'stamp',
    render: (lead) => (
      <Stage mid={<p class="board__hero">Ada</p>} below={<Timeline held={lead ? 1 : 0} />} />
    ),
  },
  {
    id: 'leader',
    family: 'Signature',
    label: "The leader's name",
    note: 'The round resolves onto a stage whose timeline is already filling in.',
    subject: '.board__hero',
    dials: [
      { var: '--slam-dur', label: 'Slam', min: 60, max: 800, step: 10, unit: 'ms' },
      { var: '--slam-scale', label: 'From scale', min: 1, max: 2, step: 0.05, unit: '' },
      { var: '--flare-dur', label: 'Flare', min: 200, max: 3000, step: 20, unit: 'ms' },
      { var: '--flare-fall', label: 'Cool ease', text: true },
      { var: '--flare-core', label: 'Core', min: 0, max: 100, step: 2, unit: 'px' },
      { var: '--flare-body', label: 'Body', min: 0, max: 200, step: 4, unit: 'px' },
      { var: '--flare-throw', label: 'Throw', min: 0, max: 400, step: 5, unit: 'px' },
    ],
    sound: 'leader',
    render: (lead) => (
      <Stage
        mid={lead ? <div class="harness__ghost" /> : <p class="board__hero">Alexander</p>}
        below={<Timeline />}
      />
    ),
  },
  {
    id: 'award',
    family: 'Signature',
    label: 'The award',
    note: 'The host scores it. The name and the timeline have been up for a while; only the points are new.',
    subject: '.board__award',
    dials: [
      { var: '--strike-dur', label: 'Strike', min: 80, max: 900, step: 10, unit: 'ms' },
      { var: '--strike-scale', label: 'From scale', min: 1, max: 3, step: 0.05, unit: '' },
      { var: '--strike-recoil', label: 'Recoil', min: 0.7, max: 1.1, step: 0.01, unit: '' },
    ],
    sound: 'award',
    render: (lead) => (
      <Stage
        above={!lead && <p class="board__award">+400</p>}
        mid={<p class={lead ? 'board__hero' : 'board__hero is-awarded'}>Ada</p>}
        below={<Timeline />}
      />
    ),
  },
  {
    id: 'penalty',
    family: 'Signature',
    label: 'The penalty',
    note: 'A wrong answer that costs. Same stamp as the award, tally-red, and the room is already buzzing again below it.',
    subject: '.board__award',
    dials: [
      { var: '--strike-dur', label: 'Strike', min: 80, max: 900, step: 10, unit: 'ms' },
      { var: '--strike-scale', label: 'From scale', min: 1, max: 3, step: 0.05, unit: '' },
      { var: '--strike-recoil', label: 'Recoil', min: 0.7, max: 1.1, step: 0.01, unit: '' },
    ],
    sound: 'penalty',
    render: (lead) => (
      <Stage
        above={!lead && <p class="board__award is-neg">−400</p>}
        mid={<p class={lead ? 'board__hero' : 'board__hero is-penalised'}>Ada</p>}
        below={<Timeline />}
      />
    ),
  },
  {
    id: 'reaction',
    family: 'Quiz',
    label: 'The room reacts',
    note: 'Ada has the floor and the timeline is down. Six phones say so at once: each pill rises from above the lockout chips in its sender\'s colour, holds under the timeline and fades.',
    subject: '.board__pills',
    dials: [
      { var: '--pill-rise-dur', label: 'Rise', min: 200, max: 2000, step: 50, unit: 'ms' },
      { var: '--pill-rise-amp', label: 'Rise height', min: 4, max: 30, step: 1, unit: 'vh' },
      { var: '--pill-fade-at', label: 'Fade at', min: 0, max: 2200, step: 50, unit: 'ms' },
      { var: '--pill-fade-dur', label: 'Fade', min: 100, max: 1200, step: 50, unit: 'ms' },
    ],
    render: (lead) => (
      <Stage
        mid={<p class="board__hero">Ada</p>}
        below={<Timeline />}
        over={!lead && (
          <div class="board__pills" style={{ '--cols': PILL_CAP }}>
            {REACTIONS.map((r, i) => (
              <span key={i} class="board__pill-slot fx-fade fx-fade--out" style={{ '--col': i, '--lift': LIFTS[i] }}>
                <span class="board__pill fx-rise" style={{ '--id': r.id }}>{r.word}</span>
              </span>
            ))}
            <span class="board__pills-more-slot fx-fade fx-fade--out" style={{ '--fx-delay': 'var(--pill-fade-at)' }}>
              <span class="chip board__pills-more fx-fade">+3</span>
            </span>
          </div>
        )}
      />
    ),
  },
  {
    id: 'open',
    family: 'Signature',
    label: 'The buzzers open',
    note: 'Waiting, then live. The same element changes class here exactly as it does on the board, so the punch fires off the class and not a remount.',
    subject: '.board__prompt',
    dials: [
      { var: '--punch-dur', label: 'Punch', min: 30, max: 500, step: 10, unit: 'ms' },
      { var: '--punch-scale', label: 'From scale', min: 1, max: 1.6, step: 0.02, unit: '' },
    ],
    render: (lead) => (
      <Stage
        mid={lead ? <p class="board__idle">Ready</p> : <p class="board__prompt">Buzz</p>}
      />
    ),
  },
  ...STAGE_SCENARIOS,
  ...GRAMMAR_SCENARIOS,
  ...PHONE_SCENARIOS,
  ...INK_SCENARIOS,
  ...SKETCH_SCENARIOS,
  {
    id: 'vote',
    family: 'Signature',
    label: 'A vote lands',
    note: 'The nomination window is open and the room is voting. Bo picks up one more, which is what this board does every second or two while the window is up.',
    subject: '.vote',
    dials: [
      { var: '--cast-dur', label: 'Cast', min: 60, max: 800, step: 10, unit: 'ms' },
      { var: '--cast-scale', label: 'From scale', min: 1, max: 4, step: 0.05, unit: '' },
      { var: '--cast-rise', label: 'Drop from', min: 0, max: 2, step: 0.05, unit: 'em' },
      { var: '--cast-flare-dur', label: 'Flare', min: 100, max: 2000, step: 20, unit: 'ms' },
      { var: '--cast-glow', label: 'Glow', min: 0, max: 60, step: 1, unit: 'px' },
    ],
    render: (lead) => (
      <Stage
        mid={
          <div class="board__noms">
            <p class="board__idle">Who plays?</p>
            <ol class="board__pool">
              {[
                { name: 'Bo', votes: lead ? 3 : 4 },
                { name: 'Ada', votes: 3 },
                { name: 'Cy', votes: 1 },
              ].map((n, i) => (
                <li key={n.name} class={i < 2 ? 'nom is-lead' : 'nom'}>
                  <span class="nom__name">{n.name}</span>
                  <Votes voters={VOTERS.slice(0, n.votes)} />
                </li>
              ))}
            </ol>
          </div>
        }
      />
    ),
  },
  {
    id: 'spoken',
    family: 'Signature',
    label: 'The spoken verdict',
    note: 'The judge has heard the leader and the transcript types itself out, a word or two a tap, in the colour it was said in. It holds, and only then turns brass or red — on the board the award stamp lands on that same instant. The name and timeline are already up; only the line is new.',
    subject: '.board__spoken',
    dials: [
      { var: '--type-chunk', label: 'Chunk pace', min: 60, max: 600, step: 10, unit: 'ms' },
      { var: '--verdict-hold', label: 'Verdict hold', min: 0, max: 1500, step: 50, unit: 'ms' },
    ],
    tune: 'type',
    render: (lead) => (
      <Stage
        above={
          !lead && <Spoken prefix="board" transcript="the hundred years war" hit />
        }
        mid={<p class="board__hero">Ada</p>}
        below={<Timeline />}
      />
    ),
  },
  ...FX,
  {
    id: 'closest',
    label: 'A closest reveal',
    family: 'Quiz',
    note: 'Seven guesses are in. They drop onto the line, it holds, the answer runs in from the right, and the nearest lights.',
    subject: '.closest__mark, .closest__truth, .board__award',
    dials: [],
    render: (lead) => <ClosestScene revealed={!lead} />,
  },
  {
    id: 'reveal',
    label: 'A picture reveal',
    family: 'Quiz',
    note: 'A picture question arms as a mosaic six cells across and sharpens on 250 ms steps over ten seconds; the stakes chip falls from double to the plain value a quarter at a time.',
    subject: '.board__reveal, .reveal-clock, .board__stakes',
    dials: [],
    render: (lead) => <RevealScene lead={lead} />,
  },
  {
    id: 'finale',
    label: 'The finale',
    family: 'Quiz',
    note: 'The last block of the setlist is done. A brass spotlight comes up, a white flash, then 3rd in bronze and 2nd in silver take the stage in turn, then the winner in the effect palette. After the confetti the recap cards cycle under the name.',
    subject: '.board__finale-flash, .board__finale-step, .board__finale',
    dials: [ms('--fx-rainbow-dur', 6000), ms('--fx-burst-dur', 2000, 'Confetti')],
    render: (lead) => <Stage mid={lead ? <div class="harness__ghost" /> : <FinaleScene />} />,
  },
  {
    id: 'finale-third',
    label: 'The podium: 3rd',
    family: 'Quiz',
    note: 'The build has played. 3rd takes the middle lane in bronze: the place pops, the name slams in with the hero\u2019s glow, the score rises under it. The sidebar stays off-screen.',
    subject: '.board__finale-step',
    dials: [ms('--slam-dur', 700, 'Slam'), ms('--flare-dur', 1400, 'Glow')],
    render: (lead) => (
      <Stage mid={lead ? <div class="harness__ghost" /> : <Finale tiers={PODIUM} step={3} elapsedMs={3000} />} />
    ),
  },
  {
    id: 'finale-second',
    label: 'The podium: 2nd',
    family: 'Quiz',
    note: '3rd has had its beat. 2nd replaces it in silver, the same way; the winner follows in the rainbow.',
    subject: '.board__finale-step',
    dials: [ms('--slam-dur', 700, 'Slam'), ms('--flare-dur', 1400, 'Glow')],
    render: (lead) => (
      <Stage mid={lead ? <Finale tiers={PODIUM} step={3} elapsedMs={4000} /> : <Finale tiers={PODIUM} step={2} elapsedMs={5500} />} />
    ),
  },
  {
    id: 'scores-beat',
    label: 'The scores beat',
    family: 'Quiz',
    note: 'Tug of war closed. The standings take the wall as they stood before it, top to bottom; the three winners\u2019 +700 chips land one row at a time as their scores count up; the rows climb to their new places, the top row landing last; Ada is called as the new leader over her row while the rest dim; then the rows leave bottom to top and the call stands alone.',
    subject: '.beat__row, .beat__call, .beat__chip, .beat__hero',
    dials: [],
    render: (lead) => (lead ? <section class="board__wall" data-step="lead" /> : <BeatScene />),
  },
  {
    id: 'scores-beat-crowd',
    label: 'The scores beat, twelve players',
    family: 'Quiz',
    note: 'A quiz block closed with twelve players in two columns. Gains count from the lowest final score up, so the last count is on the row that takes the top; that row alone lifts as it climbs with the light, lower rows slide flat; the call lands above it and the rows leave from last place to first.',
    subject: '.beat__row, .beat__call, .beat__chip, .beat__hero',
    dials: [],
    render: (lead) => (lead ? <section class="board__wall" data-step="lead" /> : <BeatScene crowd />),
  },
  {
    id: 'scores-beat-late-close',
    label: 'The scores beat, the close arriving 600 ms late',
    family: 'Quiz',
    note: 'A board that gets a match\u2019s close 600 ms late waits the stage\u2019s rise from its own change, so its rows come up after the wall\u2019s count has begun. Every row rises in; none appears at the count.',
    subject: '.beat__row',
    dials: [],
    render: (lead) => (lead ? <section class="board__wall" data-step="lead" /> : <BeatScene late={600} />),
  },
  {
    id: 'scores-beat-joined-count',
    label: 'The scores beat, joined in the middle of the count',
    family: 'Quiz',
    note: 'A board that loads 700 ms into the count shows the first gain counted, the second partway, and the third still to come, then follows the wall to the climb.',
    subject: '.beat__row, .beat__chip',
    dials: [],
    render: (lead) => (lead ? <section class="board__wall" data-step="lead" /> : <BeatScene late={2100} />),
  },
  {
    id: 'faceoff',
    label: 'The face-off',
    family: 'Quiz',
    note: 'The host seats the pair. Each name charges in from its side and the dust goes up where they stop.',
    subject: '.board__faceoff',
    dials: [ms('--faceoff-slide-dur', 1500, 'Charge'), amount('--faceoff-dust-amp', 0, 20, 0.5, 'em', 'Dust')],
    render: (lead) => <Stage mid={lead ? <div class="harness__ghost" /> : <FaceOff pair={[{ id: 'ada', name: 'Ada' }, { id: 'bo', name: 'Bo' }]} colorOf={(id) => (id === 'ada' ? 'var(--id-3)' : 'var(--id-6)')} />} />,
  },
  dealScenario,
  flopScenario,
  streetScenario,
  showdownScenario,
  {
    id: 'poker-chips',
    label: 'Chip stacks under the centre lamp',
    family: 'Poker',
    note: 'A short mixed stack (137) and a tall stack (5000) push across the felt together. Height reads through larger tops and longer, tight shadows pointing away from the centre lamp.',
    subject: '.poker-piece',
    dials: [],
    render: (lead) => pokerStage(<>
      {[{ y: 110, amount: 137 }, { y: 230, amount: 5000 }].map(({ y, amount }) =>
        <Piece key={`${amount}-${lead}`} pose={{ x: lead ? 120 : 440, y, rot: 0 }}
          frames={lead ? null : sweep({ x: 120, y, rot: 0 }, { x: 440, y, rot: 0 })}>
        <span class="poker-bet"><ChipStack amount={amount} /><span class="poker-bet__amount">{amount}</span></span>
      </Piece>)}
    </>),
  },
  {
    id: 'poker-pot',
    label: 'The pot: a corral of stacks',
    family: 'Poker',
    note: 'Stacks of mixed heights packed round the middle, right of the lamp, pushed as one to a winner below. Nearer, taller stacks cover the tops of the ones behind, and a taller stack nearer the lamp shades the tops of lower ones beyond it, longer for a bigger drop.',
    subject: '.poker-piece',
    dials: [],
    render: (lead) => {
      const chipW = 56 * 0.64
      const pot = { x: PATCH.w / 2 + 110, y: PATCH.h / 2 - 20, rot: 0 }
      const winner = { x: PATCH.w / 2 - 150, y: PATCH.h / 2 + 70, rot: 0 }
      const heights = [10, 3, 8, 1, 6, 10, 2, 5, 9, 4, 7, 2, 10]
      const stacks = gather([], heights.map((n, k) => Array<number>(n).fill(k % 2 ? 25 : 100)), () => 0.99).pot
        .map((stack) => ({ x: stack.x * chipW, y: stack.y * chipW * CHIP_FACE, chips: stack.chips }))
      const lamp = { x: PATCH.w / 2, y: PATCH.h / 2 }
      return pokerStage(<Piece key={`pot-${lead}`} pose={lead ? pot : winner} frames={lead ? null : sweep(pot, winner)}>
        <Corral stacks={stacks} at={lead ? pot : winner} lamp={lamp} chipW={chipW} />
      </Piece>)
    },
  },
  { id: 'poker-table-stress', label: 'Eight-seat table stress', family: 'Poker', subject: '.poker-stress__surface', dials: [],
    note: 'Real table: deal, bets, gather and payout. Compare state pushes with duplicate 16ms frames. Retrigger to start.',
    render: (lead) => <PokerStress lead={lead} surface="board" /> },
  { id: 'poker-phone-stress', label: 'Phone gesture stress', family: 'Poker', subject: '.poker-stress__surface', dials: [],
    note: 'Real phone: peek, flick and countdown. Synthetic frames only; the room is untouched.',
    render: (lead) => <PokerStress lead={lead} surface="phone" /> },
  ...POKER_SCENES,
  { id: 'tug-rope', label: 'Tug of war rope', family: 'Minigames', subject: '.tug-board', dials: [], tune: ['stamp', 'leader', 'award'],
    note: 'A scripted match on the real board and world: even, Blue surges, Red claws back, Blue drags it past the mark. The board fires its own cues. Retrigger to replay.',
    render: (lead) => <TugReplay lead={lead} /> },
  ...BOW_SCENARIOS,
  ...TANK_SCENARIOS,
  ...TUG_SCENARIOS,
  ...LINK_SCENARIOS,
  foldScenario('poker-fold-hard', 'Fold, hard flick, one card gets away', { dx: 0.2, dy: -0.98, speed: 1 }, 1),
  foldScenario('poker-fold-soft', 'Fold, soft flick', { dx: -0.3, dy: -0.95, speed: 0.2 }),
  foldScenario('poker-fold-timeout', 'Fold, timed out', null),
  cueScenario('cue-join', 'join', 'A player joins', 'One mallet note. The board climbs the C pentatonic with rate for each join after it.'),
  cueScenario('cue-open', 'open', 'Buzzers open', 'Two quick mallet notes, on every question and every rebound.'),
  cueScenario('cue-tick', 'tick', 'Countdown tick', 'Seconds 10 to 4.'),
  cueScenario('cue-tick-last', 'tick-last', 'Last three ticks', 'Seconds 3, 2 and 1: the tick a third higher, with weight.'),
  cueScenario('cue-time-up', 'time-up', 'Time is up', 'The countdown reaches zero.'),
  cueScenario('cue-podium', 'podium', 'A podium step', '3rd place. The board plays 2nd at rate 1.122, a tone higher.'),
  cueScenario('cue-fanfare', 'fanfare', 'The winner', 'The biggest sound of the night.'),
  cueScenario('cue-climb', 'climb', 'A row overtakes', 'A standings row passes another.'),
  cueScenario('cue-phone-open', 'phone-open', 'Phone: buzzers open', 'Phone cues play here at full level; a phone plays them 6dB down.'),
  cueScenario('cue-phone-press', 'phone-press', 'Phone: press registered', 'A plunger thock with a bright edge.'),
  cueScenario('cue-phone-up', 'phone-up', 'Phone: you are up', 'You won the buzz: the board\'s call, an octave up.'),
  cueScenario('cue-phone-award', 'phone-award', 'Phone: you are right', 'The award\'s bell, small. The phone plays it on the board\'s bells.'),
  cueScenario('cue-phone-out', 'phone-out', 'Phone: locked out', 'Low and long against the others.'),
  cueScenario('cue-phone-refuse', 'phone-refuse', 'Phone: buzzer not open', 'A tiny dull tick.'),
  { id: 'host-desk', label: 'Host desk: armed to judging', family: 'Quiz', subject: '.desk', dials: [],
    note: 'The host desk moves from an armed question to judging a buzz. Only the updated columns paint, with no filter flashes or 1 Hz idle ticks.',
    render: (lead) => <HostDeskScene lead={lead} /> },
  { id: 'bed-groove', family: 'Sound', label: 'Groove bed', subject: '.board__hero', dials: [],
    note: 'The lobby groove. Intensity is how full the room is; a change lands on the next bar line.',
    render: (lead) => <BedDesk bed="groove" lead={lead} /> },
  { id: 'bed-tension', family: 'Sound', label: 'Tension bed', subject: '.board__hero', dials: [],
    note: 'The countdown bed. Slide intensity from 0 to 1 as a countdown would: the filter opens, an octave joins, the tic doubles, a riser comes in above 0.9.',
    render: (lead) => <BedDesk bed="tension" lead={lead} /> },
]
