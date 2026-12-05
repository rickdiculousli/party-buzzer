import './scores-beat.css'
import { SCORES_COUNT, mine, type ScoresStep, type ScoresWall } from '../shared/wall.ts'
import { ordinal, rankClass } from './ui.ts'
import { few } from '../shared/recap.ts'
import { CountUp } from './fx.tsx'
import { countOrder, countSlot, moveMark, reached } from './scores-beat.ts'
import { useAfter } from './ScoresBeat.tsx'

export function useCountedIn(scores: ScoresWall | null, scoreKey: string | null | undefined, step: ScoresStep | 'over'): boolean {
  const gainers = scores ? countOrder(scores.rows) : []
  const nth = gainers.findIndex((r) => r.key === scoreKey)
  const slot = nth < 0 ? { delay: 0, ms: 0 } : countSlot(gainers.length, nth)
  const done = useAfter(slot.delay + slot.ms, step === 'count')
  return step !== 'rows' && (step !== 'count' || done)
}

export function ScoresPhone({ scores, scoreKey, step, team }: { scores: ScoresWall; scoreKey?: string | null; step: ScoresStep; team: boolean }) {
  const row = scores.rows.find((r) => r.key === scoreKey)
  const me = row && mine(scores, row.key)
  const gainers = countOrder(scores.rows)
  const slot = row && row.gain !== 0 ? countSlot(gainers.length, gainers.indexOf(row)) : { delay: 0, ms: SCORES_COUNT.max }
  const due = useAfter(slot.delay, step === 'count')
  if (!row || !me) {
    return (
      <section class="beat-phone" data-review-id="phone:beat">
        <p class="eyebrow beat-phone__title">{scores.title}</p>
        <p class="beat-phone__gap">Watch the board</p>
      </section>
    )
  }
  const paid = scores.rows.some((r) => r.gain !== 0)
  const counted = !paid || reached(step, 'climb') || due
  const climbed = !paid || reached(step, 'climb')
  const { call } = scores
  const winner = call.kind === 'result' && call.winners.length > 0
  const own = winner && call.winners.includes(row.name)
  const won = winner ? `${own ? (team ? row.name : 'You') : few(call.winners)} won the match` : null
  return (
    <section class="beat-phone" data-review-id="phone:beat">
      <p class="eyebrow beat-phone__title">{team ? `${scores.title} · ${row.name}` : scores.title}</p>
      <p class={`beat-phone__gain${me.gain === 0 ? ` is-none${own ? ' is-won' : won ? ' is-other' : ''}` : me.gain < 0 ? ' is-loss' : ''}`} data-review-id="phone:beat-gain">
        {counted && (me.gain === 0
          ? <span class="fx-rise">{won ?? 'No points this block'}</span>
          : <span class="fx-pop">{me.gain < 0 ? '−' : '+'}{step === 'count' ? <CountUp to={Math.abs(me.gain)} ms={slot.ms} /> : Math.abs(me.gain)}</span>)}
      </p>
      <p class="beat-phone__place" data-review-id="phone:beat-place">
        {climbed && <span class={`${rankClass({ place: me.place ?? undefined, score: row.after })} fx-pop`}>{me.place ? ordinal(me.place) : 'No place yet'}</span>}
        {climbed && me.moved !== 0 && <span class={`beat-phone__move fx-pop${me.moved < 0 ? ' is-down' : ''}`}>{moveMark(me.moved)}</span>}
      </p>
      <p class="beat-phone__gap" data-review-id="phone:beat-gap">
        {step === 'call' && me.gap && <span class="fx-rise">{me.gap}</span>}
      </p>
    </section>
  )
}
