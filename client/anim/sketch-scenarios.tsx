import { useEffect, useState } from 'preact/hooks'
import type { InkStrokeView, SketchCorrect } from '../../shared/protocol.ts'
import { Blanks, SketchChat, SketchClock, SketchGot, SketchInk, SketchRail, SketchStandings } from '../SketchParts.tsx'
import { COUNT_AFTER_MS, type RevealTone } from '../sketch.ts'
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
        <div class={reveal ? `sketch-frame is-${reveal}` : 'sketch-frame'} data-left={reveal ? undefined : Math.min(left, 6)}>
          <div class="sketch-head">
            <p class="sketch-who">{drawer} {reveal ? 'drew' : 'draws'}</p>
            <Blanks text={BLANKS} word={reveal && WORD} />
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
          <SketchRail turn={`anim:${clock.endsAt}`} endsAt={clock.endsAt} serverTime={clock.at} now={() => performance.now()} drawMs={DRAW_MS} live={!reveal} />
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

const row = (key: string, score: number) => ({ key, label: nameOf(key), color: colorOf(key), score })
const NIGHT = [row('cy', 400), row('ada', 0), row('bo', 0), row('di', 0), row('eve', 0), row('fay', 0)]
const MATCH = [row('ada', 0), row('bo', 0), row('cy', 0), row('di', 0), row('eve', 0), row('fay', 0)]

function Swap({ lead }: { lead: boolean }) {
  return <main class="board" style={{ height: '36rem' }}>
    <section class="board__wall" />
    <SketchStandings title={lead ? 'Standings' : 'Sketch points'} rows={lead ? NIGHT : MATCH} join={false} />
  </main>
}

const BEFORE = [row('ada', 98), row('cy', 92), row('bo', 0), row('di', 0), row('eve', 0), row('fay', 0)]
const AFTER = [row('cy', 190), row('fay', 177), row('ada', 98), row('eve', 60), row('bo', 0), row('di', 0)]

function Release({ lead }: { lead: boolean }) {
  const [counted, setCounted] = useState(false)
  useEffect(() => {
    setCounted(false)
    if (lead) return
    const timer = setTimeout(() => setCounted(true), COUNT_AFTER_MS)
    return () => clearTimeout(timer)
  }, [lead])
  return <main class="board" style={{ height: '36rem' }}>
    <section class="board__wall" />
    {!lead && <SketchStandings title="Sketch points" rows={counted ? AFTER : BEFORE} join={false} />}
  </main>
}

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
    note: 'The clock numeral sits at the right of the head row in cyan and the rail drains under the picture on one linear animation started from the time left. On 5, 4, 3, 2 and 1 the numeral beats (board-beat, as the quiz countdown does), and from 3 the numeral and the rail turn tally. Under reduced motion the rail is set from each frame instead.',
    subject: '.sketch-clock, .sketch-rail',
    dials: [
      { var: '--count-beat-dur', label: 'Beat', min: 100, max: 1000, step: 10, unit: 'ms' },
      { var: '--count-beat-amp', label: 'Beat scale', min: 1, max: 1.4, step: 0.01, unit: '' },
    ],
    sound: 'tick-last',
    render: (lead) => <LastSeconds lead={lead} />,
  },
  ...([
    ['won', 'somebody got it', 'The word slams in brass under its stamp ("3 got it") on a solid band across the foot of the picture, edged in brass like the easel; about 400 ms later the drawer\'s plate stamps into the rail under the guessers\' plates, those who missed are one dim line, and once the slam has settled (--sketch-fill-at) the head row\'s blanks fill with the letters in chalk.'],
    ['none', 'nobody got it', 'No gold anywhere: the word in plain chalk on its band, a red "Nobody got it" stamp, a red easel border and band edge, and everyone named as missed.'],
    ['pass', 'the drawer passed', 'No gold and no red: the word in plain chalk under a dim "Eve passed" line.'],
  ] as const).map(([tone, label, note]): Scenario => ({
    id: `sketch-reveal-${tone}`,
    family: 'Sketch',
    label: `Reveal: ${label}`,
    note: `${note} The picture keeps its place and size.`,
    subject: '.sketch-call, .sketch-blanks, .sketch-plate.is-drawer',
    dials: [
      { var: '--slam-dur', label: 'Slam', min: 60, max: 800, step: 10, unit: 'ms' },
      { var: '--strike-dur', label: 'Strike', min: 80, max: 900, step: 10, unit: 'ms' },
      { var: '--sketch-fill-at', label: 'Blanks fill at', min: 0, max: 1500, step: 10, unit: 'ms' },
    ],
    sound: tone === 'won' ? 'sketch-timeup' : tone === 'none' ? 'sketch-timeup' : 'sketch-pass',
    render: (lead) => <Reveal lead={lead} tone={tone} />,
  })),
  {
    id: 'sketch-standings-swap',
    family: 'Sketch',
    label: 'The sidebar swaps to the match',
    note: 'The night\'s standings give way to the match\'s points: the list is keyed on its title, so its rows are replaced in one fx-pop entrance and no score counts down from 400 to 0, no row slides. A rank shows only above 0 points, and tied scores share it.',
    subject: '.row',
    dials: [{ var: '--fx-pop-dur', label: 'Pop', min: 80, max: 1000, step: 10, unit: 'ms' }],
    render: (lead) => <Swap lead={lead} />,
  },
  {
    id: 'sketch-points-release',
    family: 'Sketch',
    label: 'The next drawer chooses: the points catch up',
    note: 'During a turn the points are off the wall. When the next drawer chooses, the list enters showing the points from before the turn just revealed (fx-pop), holds a beat, then counts up (ScoreChange) and re-sorts (useFlip). The reveal was the hit; this is the release. Under reduced motion the new points and order land at once.',
    subject: '.row',
    dials: [{ var: '--rank-slide-dur', label: 'Slide', min: 100, max: 1200, step: 10, unit: 'ms' }],
    render: (lead) => <Release lead={lead} />,
  },
]
