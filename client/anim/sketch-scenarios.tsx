import { useEffect, useState } from 'preact/hooks'
import type { InkStrokeView, SketchCorrect } from '../../shared/protocol.ts'
import { SketchChat, SketchClock, SketchGot, SketchInk, SketchRail } from '../SketchParts.tsx'
import type { Scenario } from './scenarios.tsx'

const HOUSE: InkStrokeView[] = [
  [[0.25, 0.85], [0.25, 0.5], [0.5, 0.25], [0.75, 0.5], [0.75, 0.85], [0.25, 0.85]],
  [[0.45, 0.85], [0.45, 0.65], [0.55, 0.65], [0.55, 0.85]],
  [[0.2, 0.52], [0.5, 0.2], [0.8, 0.52]],
].map((points) => ({ points: points as InkStrokeView['points'], author: 'eve' }))

const NAMES: Record<string, string> = { ada: 'Ada', bo: 'Bo', cy: 'Cy', di: 'Di', fay: 'Fay', eve: 'Eve' }
const COLORS: Record<string, string> = { ada: 'var(--id-1)', bo: 'var(--id-2)', cy: 'var(--id-3)', di: 'var(--id-4)', fay: 'var(--id-5)', eve: 'var(--id-6)' }
const GUESSERS = ['ada', 'bo', 'cy', 'di', 'fay']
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

function Wall({ correct, pulse, clock }: { correct: SketchCorrect[]; pulse: number; clock: { endsAt: number; at: number } }) {
  const left = Math.max(0, Math.ceil((clock.endsAt - clock.at) / 1000))
  return (
    <div class="board__wall sketch-wall" style={{ height: '36rem', width: '100%', padding: 'var(--s4)' }}>
      <div class="sketch-stage">
        <div class="sketch-frame" data-left={Math.min(left, 6)}>
          <div class="sketch-head">
            <p class="sketch-who"><span class="sketch-name" style={{ '--id': colorOf('eve') }}>Eve</span> draws</p>
            <SketchClock endsAt={clock.endsAt} serverTime={clock.at} live />
          </div>
          <div class="sketch-easel">
            <SketchInk strokes={HOUSE} live={null} />
            {pulse > 0 && <span key={pulse} class="sketch-easel__pulse fx-fade fx-fade--out" aria-hidden="true" />}
          </div>
          <SketchRail turn={`anim:${clock.endsAt}`} endsAt={clock.endsAt} serverTime={clock.at} now={() => performance.now()} drawMs={DRAW_MS} live />
          <div class="sketch-side">
            <SketchGot correct={correct} guessers={GUESSERS} nameOf={nameOf} colorOf={colorOf} />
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

function LastSeconds({ lead }: { lead: boolean }) {
  return <Wall correct={[]} pulse={0} clock={useClock(lead)} />
}

export const SKETCH_SCENARIOS: Scenario[] = [
  {
    id: 'sketch-got-run',
    family: 'Sketch',
    label: 'Five right guesses in two seconds',
    note: 'Each right guess stamps its plate into the got-it rail (fx-rubber-stamp) and pulses the easel gold once (fx-fade--out on a brass border and glow). Plates take reserved slots, so none waits, none is cut short and the rail never shifts; the dashed slot under them names who is still guessing.',
    subject: '.sketch-plate',
    dials: [
      { var: '--strike-dur', label: 'Strike', min: 80, max: 900, step: 10, unit: 'ms' },
      { var: '--strike-scale', label: 'From scale', min: 1, max: 3, step: 0.05, unit: '' },
    ],
    sound: 'sketch-got',
    render: (lead) => <GotRun lead={lead} />,
  },
  {
    id: 'sketch-last-seconds',
    family: 'Sketch',
    label: 'The last seconds of a drawing',
    note: 'The clock numeral sits at the right of the head row in cyan and the rail drains under the picture on one linear animation started from the time left. On 5, 4, 3, 2 and 1 the numeral beats (board-beat, as the quiz countdown does), and from 3 the numeral and the rail turn tally. Under reduced motion the rail is set from each frame instead.',
    subject: '.sketch-clock',
    dials: [
      { var: '--count-beat-dur', label: 'Beat', min: 100, max: 1000, step: 10, unit: 'ms' },
      { var: '--count-beat-amp', label: 'Beat scale', min: 1, max: 1.4, step: 0.01, unit: '' },
    ],
    sound: 'tick-last',
    render: (lead) => <LastSeconds lead={lead} />,
  },
]
