import { useEffect, useState } from 'preact/hooks'
import type { InkStrokeView, MinigameFrame, SketchCorrect, SketchShared, State } from '../../shared/protocol.ts'
import { Blanks, SketchChat, SketchClock, SketchGot, SketchInk } from '../SketchParts.tsx'
import { SketchBoard } from '../SketchBoard.tsx'
import { REVEAL_MS, type RevealTone } from '../sketch.ts'
import type { Scenario } from './scenarios.tsx'

const HOUSE: InkStrokeView[] = [
  [[0.25, 0.85], [0.25, 0.5], [0.5, 0.25], [0.75, 0.5], [0.75, 0.85], [0.25, 0.85]],
  [[0.45, 0.85], [0.45, 0.65], [0.55, 0.65], [0.55, 0.85]],
  [[0.2, 0.52], [0.5, 0.2], [0.8, 0.52]],
].map((points) => ({ points: points as InkStrokeView['points'], author: 'eve' }))

const NAMES: Record<string, string> = { ada: 'Ada', bo: 'Bo', cy: 'Cy', di: 'Di', fay: 'Fay', eve: 'Eve', gus: 'Gus', hana: 'Hana', ivo: 'Ivo', jun: 'Jun', kit: 'Kit', lu: 'Lu' }
const COLORS: Record<string, string> = { ada: 'var(--id-1)', bo: 'var(--id-2)', cy: 'var(--id-3)', di: 'var(--id-4)', fay: 'var(--id-5)', eve: 'var(--id-6)', gus: 'var(--id-7)', hana: 'var(--id-8)', ivo: 'var(--id-9)', jun: 'var(--id-10)', kit: 'var(--id-1)', lu: 'var(--id-2)' }
const GUESSERS = ['ada', 'bo', 'cy', 'di', 'fay']
const CROWD = ['ada', 'bo', 'cy', 'di', 'fay', 'gus', 'hana', 'ivo', 'jun', 'kit', 'lu']
const MISSES = [
  { seq: 1, player: 'bo', text: 'barn' },
  { seq: 2, player: 'di', text: 'is that a very sad horse' },
  { seq: 3, player: 'ada', text: 'church' },
]
const nameOf = (id: string) => NAMES[id] ?? id
const colorOf = (id: string) => COLORS[id] ?? 'var(--chalk)'

export const GOT_RUN_MS = [0, 450, 900, 1400, 2000]

function useArrivals(lead: boolean, times: number[]): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    setN(0)
    if (lead) return
    const timers = times.map((at, i) => setTimeout(() => setN(i + 1), at))
    return () => timers.forEach(clearTimeout)
  }, [lead])
  return n
}

const DRAW_MS = 30_000
const CLOCK_FROM_MS = 7_500

function useClock(lead: boolean): { endsAt: number; at: number } {
  const [clock, setClock] = useState(() => ({ endsAt: performance.now() + CLOCK_FROM_MS, at: performance.now() }))
  useEffect(() => {
    const endsAt = performance.now() + (lead ? DRAW_MS : CLOCK_FROM_MS)
    setClock({ endsAt, at: performance.now() })
    if (lead) return
    const id = setInterval(() => setClock({ endsAt, at: Math.min(endsAt - 1, performance.now()) }), 50)
    return () => clearInterval(id)
  }, [lead])
  return clock
}

const WORD = 'lighthouse'
const BLANKS = '__g_______'
const drawer = <span class="sketch-name" style={{ '--id': colorOf('eve') }}>Eve</span>

function Wall({ correct, pulse, clock, reveal, guessers = GUESSERS }: { correct: SketchCorrect[]; pulse: number; clock: { endsAt: number; at: number }; reveal?: RevealTone; guessers?: string[] }) {
  const left = Math.max(0, Math.ceil((clock.endsAt - clock.at) / 1000))
  return (
    <div class="board__wall sketch-wall" style={{ height: '36rem', width: '100%', padding: 'var(--s4)' }}>
      <div class="sketch-stage">
        <div class={reveal ? `sketch-frame is-${reveal}` : clock.endsAt - clock.at > DRAW_MS / 3 ? 'sketch-frame is-rest' : 'sketch-frame'} data-left={reveal ? undefined : Math.min(left, 6)}>
          <div class="sketch-head">
            <p class="sketch-who">{drawer} {reveal ? 'drew' : 'draws'}</p>
            {!reveal && <Blanks text={BLANKS} />}
            <SketchClock endsAt={clock.endsAt} serverTime={clock.at} live={!reveal} />
          </div>
          <div class="sketch-easel">
            <SketchInk strokes={HOUSE} live={null} />
            {pulse > 0 && !reveal && <span key={pulse} class="sketch-easel__pulse fx-fade fx-fade--out" aria-hidden="true" />}
            {reveal && <div class="sketch-call">
              {reveal === 'won' && <p class="board__award">{correct.length} got it</p>}
              {reveal === 'none' && <p class="board__award is-neg">Nobody got it</p>}
              {reveal === 'pass' && <p class="sketch-call__line">{drawer} passed</p>}
              <p class={reveal === 'won' ? 'board__hero is-awarded sketch-call__word' : 'board__hero board__hero--toned sketch-call__word'} style={{ '--chars': WORD.length }}>{WORD}</p>
            </div>}
          </div>
          <div class="sketch-column">
            <SketchGot
              correct={correct}
              guessers={guessers}
              nameOf={nameOf}
              colorOf={colorOf}
              payout={reveal && { drawer: 'eve', points: Math.round(100 * correct.length / GUESSERS.length), end: reveal === 'won' ? 'timeup' : reveal === 'none' ? 'timeup' : 'pass' }}
            />
            <SketchChat turn="anim" misses={MISSES} nameOf={nameOf} colorOf={colorOf} />
          </div>
        </div>
      </div>
    </div>
  )
}

function GotRun({ lead }: { lead: boolean }) {
  const n = useArrivals(lead, GOT_RUN_MS)
  const correct = GUESSERS.slice(0, n).map((player, i) => ({ seq: 10 + i, player, ms: 3_000 + GOT_RUN_MS[i], points: 98 - i * 2 }))
  return <Wall correct={correct} pulse={n} clock={useClock(true)} />
}

export const GOT_STEPS_MS = CROWD.slice(0, 10).map((_, i) => i * 700)

function GotSteps({ lead }: { lead: boolean }) {
  const n = useArrivals(lead, GOT_STEPS_MS)
  const correct = CROWD.slice(0, n).map((player, i) => ({ seq: 10 + i, player, ms: 3_000 + GOT_STEPS_MS[i], points: 98 - i }))
  return <Wall correct={correct} pulse={n} clock={useClock(true)} guessers={CROWD} />
}

function Reveal({ lead, tone }: { lead: boolean; tone: RevealTone }) {
  const correct = tone === 'won' ? GUESSERS.slice(0, 3).map((player, i) => ({ seq: 10 + i, player, ms: 4_000 + i * 3_100, points: 92 - i * 9 })) : []
  return <Wall correct={correct} pulse={0} clock={useClock(true)} reveal={lead ? undefined : tone} />
}

const HUES: Record<string, number> = { ada: 7, bo: 9, cy: 8, di: 3, eve: 6, fay: 5 }
const CAST = ['ada', 'bo', 'cy', 'di', 'eve', 'fay']
const room = (phase: 'playing' | 'results', results?: Record<string, number>): State => ({
  grouping: 'solo', teams: [], scores: {},
  players: CAST.map((id) => ({ id, name: nameOf(id), hue: HUES[id], connected: true })),
  minigame: {
    id: 'sketch', matchId: 'anim-sketch', phase, options: { durationSec: 0, seed: 1, drawSec: 80, drawers: 0 },
    participants: CAST, lobby: { teams: {}, volunteers: [], ready: [] },
    ...(results && { results: Object.entries(results).map(([playerId, points]) => ({ playerId, points, shots: 0 })).sort((a, b) => b.points - a.points) }),
  },
} as unknown as State)

const BEFORE = { ada: 98, cy: 92, fay: 85, eve: 60, bo: 0, di: 0 }
const TURN: SketchCorrect[] = [
  { seq: 11, player: 'cy', ms: 4_100, points: 98 },
  { seq: 12, player: 'fay', ms: 9_400, points: 90 },
  { seq: 13, player: 'bo', ms: 21_700, points: 80 },
]
const AFTER = { ada: 98, cy: 190, fay: 175, eve: 120, bo: 80, di: 0 }

const board = (now: number, endsIn: number, view: Partial<SketchShared>): MinigameFrame => ({
  id: 'sketch', role: 'board', matchId: 'anim-sketch', tick: 1, serverTime: now, endsAt: now + endsIn,
  step: 'drawing', drawer: 'eve', turn: 1, turns: 6, blanks: '', strokes: [], live: null,
  misses: [], correct: [], end: null, drawerPoints: 0, scores: BEFORE, word: null,
  inked: view.step !== 'choosing' && !!(view.strokes ?? []).length, ...view,
} as MinigameFrame)
const reveal = (now: number, into: number) =>
  board(now, REVEAL_MS - into, { step: 'reveal', strokes: HOUSE, correct: TURN, end: 'timeup', drawerPoints: 60, scores: AFTER, word: WORD, misses: MISSES })

const ROOM = room('playing')
const FINAL = { cy: 612, ada: 540, fay: 488, bo: 301, di: 220, eve: 95 }
const WON = room('results', FINAL)

function Replay({ lead, at, won }: { lead: boolean; at: (ms: number, now: number) => MinigameFrame; won?: boolean }) {
  const [ms, setMs] = useState(-1)
  useEffect(() => {
    setMs(-1)
    if (lead) return
    const t0 = performance.now()
    const id = setInterval(() => setMs(performance.now() - t0), 50)
    return () => clearInterval(id)
  }, [lead])
  return <div class="harness-sketch">
    <SketchBoard state={won && ms >= 0 ? WON : ROOM} frame={at(ms, performance.now())} now={() => performance.now()} touches={[]} join={false} />
  </div>
}

const COUNT_LEAD_MS = 2_000
const countAt = (ms: number, now: number) => reveal(now, Math.min(REVEAL_MS - 50, COUNT_LEAD_MS + Math.max(0, ms)))

const lastAt = (_ms: number, now: number) =>
  board(now, 50, { step: 'reveal', turn: 5, strokes: HOUSE, correct: TURN, end: 'timeup', drawerPoints: 60, scores: FINAL, word: WORD })

const CHOOSE_FOR_MS = 1_500
const STROKE_AT_MS = 2_700
const nextAt = (ms: number, now: number) =>
  ms < 0 ? reveal(now, REVEAL_MS - 50)
    : ms < CHOOSE_FOR_MS ? board(now, 6_000 + CHOOSE_FOR_MS - ms, { step: 'choosing', drawer: 'fay', turn: 2, scores: AFTER })
      : board(now, 80_000 - (ms - CHOOSE_FOR_MS), { step: 'drawing', drawer: 'fay', turn: 2, scores: AFTER, blanks: '_______', strokes: ms < STROKE_AT_MS ? [] : HOUSE.slice(0, 1) })

function LastSeconds({ lead }: { lead: boolean }) {
  return <Wall correct={[]} pulse={0} clock={useClock(lead)} />
}

export const SKETCH_SCENARIOS: Scenario[] = [
  {
    id: 'sketch-got-run',
    family: 'Sketch',
    label: 'Five right guesses in two seconds',
    note: 'Each right guess stamps its plate into the got-it rail (fx-rubber-stamp) and pulses the easel gold once (fx-fade--out on a brass border and glow). A plate lands under the plates before it, so none above it moves; the row under them names who is still guessing, and with two or fewer left names them in their colours. The guesses below give up the room, a whole line at a time.',
    subject: '.sketch-plate, .sketch-easel',
    dials: [
      { var: '--strike-dur', label: 'Strike', min: 80, max: 900, step: 10, unit: 'ms' },
      { var: '--strike-scale', label: 'From scale', min: 1, max: 3, step: 0.05, unit: '' },
    ],
    sound: 'sketch-got',
    render: (lead) => <GotRun lead={lead} />,
  },
  {
    id: 'sketch-got-steps',
    family: 'Sketch',
    label: 'Ten of eleven get it: the plates step down',
    note: 'Plates are large while few have landed. When the seventh row arrives (six plates and the holdout row) every plate resizes together to the middle step, and at the tenth to the densest, which drops the place and the time; each landing plate keeps its own stamp. Under reduced motion the sizes change at once.',
    subject: '.sketch-plate',
    dials: [{ var: '--strike-dur', label: 'Strike', min: 80, max: 900, step: 10, unit: 'ms' }],
    sound: 'sketch-got',
    render: (lead) => <GotSteps lead={lead} />,
  },
  {
    id: 'sketch-last-seconds',
    family: 'Sketch',
    label: 'The last seconds of a drawing',
    note: 'The clock numeral at the right of the head row is the one statement of the time: half-strength cyan while more than a third of the turn is left, full cyan after, and on 5, 4, 3, 2 and 1 it beats (board-beat, as the quiz countdown does) and turns tally from 3.',
    subject: '.sketch-clock',
    dials: [
      { var: '--count-beat-dur', label: 'Beat', min: 100, max: 1000, step: 10, unit: 'ms' },
      { var: '--count-beat-amp', label: 'Beat scale', min: 1, max: 1.4, step: 0.01, unit: '' },
    ],
    sound: 'tick-last',
    render: (lead) => <LastSeconds lead={lead} />,
  },
  ...([
    ['won', 'somebody got it', 'The word slams in brass under its stamp ("3 got it") on a solid band across the foot of the picture, edged in brass like the easel; about 400 ms later the drawer\'s plate stamps into the rail under the guessers\' plates, those who missed are one dim line, and the head row\'s blanks clear so the band states the word once.'],
    ['none', 'nobody got it', 'No gold anywhere: the word in plain chalk on its band, a red "Nobody got it" stamp, a red easel border and band edge, and everyone named as missed.'],
    ['pass', 'the drawer passed', 'No gold and no red: the word in plain chalk under a dim "Eve passed" line.'],
  ] as const).map(([tone, label, note]): Scenario => ({
    id: `sketch-reveal-${tone}`,
    family: 'Sketch',
    label: `Reveal: ${label}`,
    note: `${note} The picture keeps its place and size.`,
    subject: '.sketch-call, .sketch-plate.is-drawer',
    dials: [
      { var: '--slam-dur', label: 'Slam', min: 60, max: 800, step: 10, unit: 'ms' },
      { var: '--strike-dur', label: 'Strike', min: 80, max: 900, step: 10, unit: 'ms' },
    ],
    sound: tone === 'won' ? 'sketch-timeup' : tone === 'none' ? 'sketch-timeup' : 'sketch-pass',
    render: (lead) => <Reveal lead={lead} tone={tone} />,
  })),
  {
    id: 'sketch-count',
    family: 'Sketch',
    label: 'The count inside the reveal, with a new leader',
    note: 'The reveal holds its plates until they have been read (2.4 s into the step; this scene starts 2 s in). Then the column changes once, from the turn\'s plates and the guesses to the Sketch points as they stood before the turn, in the same slots. At 3 s the totals count up to what the turn paid (ScoreChange, no plus sign) and the rows slide to their new order (useFlip); a plate whose place changes shows none while it travels and takes its new place when its row arrives. Cy passes Ada for first place: once the row has arrived it lights (a brass edge and wash, the name at full strength, the total in brass) with one flash (fx-flash), and stays lit until the step ends. The word stays on its band the whole time, darkening with its stamp and edge (word 35%, stamp 45%), the drawing to 50% and the head row\'s name to 60% as the column changes, and nothing else on the wall moves. Under reduced motion the new totals, the order and the lit row land at once.',
    subject: '.sketch-tally',
    dials: [{ var: '--rank-slide-dur', label: 'Slide', min: 100, max: 1200, step: 10, unit: 'ms' }],
    render: (lead) => <Replay lead={lead} at={countAt} />,
  },
  {
    id: 'sketch-next-drawer',
    family: 'Sketch',
    label: 'The cut to the next drawer',
    note: 'The column is already on the new totals, so the canvas changes first: the drawing and its band are wiped and the next drawer\'s name comes up on an unlit canvas (fx-rise); "Choosing a word" with its count in the clock\'s place and the lit leader\'s row coming to rest follow two beats later. When the word is picked the work light comes up in the drawer\'s colour and the clock starts; the Sketch points hold the column for that beat, then the got-it rail fades in in their place, so the column is never empty. At the first stroke the canvas name fades and "FAY draws" comes up in the head row\'s left slot in the same instant; under reduced motion it is a cut.',
    subject: '.sketch-easel, .sketch-head',
    dials: [{ var: '--fx-rise-dur', label: 'Rise', min: 80, max: 1000, step: 10, unit: 'ms' }],
    sound: 'sketch-turn',
    render: (lead) => <Replay lead={lead} at={nextAt} />,
  },
  {
    id: 'sketch-win',
    family: 'Sketch',
    label: 'The win lands on the same wall',
    note: 'After the last reveal\'s count the wall stays: the drawing and its band are wiped, and the canvas\'s panel and the points column fade out together to the dark wall, with no row lighting or flashing on the way. The winner\'s name slams in alone on the wall\'s centre line (the middle of the screen, where the night\'s scores beat will rise) at up to twice hero size, fitted to the wall\'s width, and its line lands under it a beat later ("Wins Sketch by 72", the margin over second place).',
    subject: '.sketch-win, .sketch-tally, .sketch-easel > .sketch-ink',
    dials: [
      { var: '--slam-dur', label: 'Slam', min: 60, max: 800, step: 10, unit: 'ms' },
      { var: '--strike-dur', label: 'Strike', min: 80, max: 900, step: 10, unit: 'ms' },
    ],
    sound: 'sketch-over',
    render: (lead) => <Replay lead={lead} at={lastAt} won />,
  },
]
