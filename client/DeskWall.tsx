import { deskBoardOf, type DeskClock } from '../shared/desk.ts'
import type { State } from '../shared/protocol.ts'
import { useSecondsLeft } from './useSocket.ts'
import { MINIGAME_INFO } from './minigame-info.ts'

const LETTERS = 'ABCDEF'

function Clock({ clock, now }: { clock: DeskClock; now: () => number }) {
  const left = useSecondsLeft(clock.until, now)
  return <p class="desk-wall__clock"><span class="readout readout--ms">{left} s</span> {clock.label}</p>
}

export function DeskWall({ state, now, open }: { state: State; now: () => number; open: boolean }) {
  const b = deskBoardOf(state, open)
  const q = b.question
  const sub = b.match ? [MINIGAME_INFO[b.match.id].name, b.sub].filter(Boolean).join(' · ') : b.sub
  return (
    <section class="desk-wall" data-light={b.light} data-review-id="host:desk-wall">
      <div class="desk-wall__board">
        <p class="eyebrow">
          On the board
          <span class="desk-wall__room"><span class={b.players.connected ? 'lamp-dot is-on' : 'lamp-dot is-off'} /> {b.players.connected} of {b.players.total} here</span>
        </p>
        <p class="desk-wall__label">{b.label}</p>
        <p class="desk-wall__sub">{sub}</p>
        {b.countdown && <Clock key={b.countdown.until} clock={b.countdown} now={now} />}
        {b.heard && (
          <p class="desk-wall__heard">
            <span class={b.heard.hit ? 'chip chip--won' : 'chip chip--barred'}>{b.heard.hit ? 'match' : 'no match'}</span>
            “{b.heard.transcript || 'no answer'}” · {b.heard.name}
          </p>
        )}
      </div>
      <div class="desk-wall__question">
        {q ? <>
          <p class="eyebrow">{[q.position, b.headline].filter(Boolean).join(' · ')}</p>
          <p class="desk-wall__text"><span class="desk-wall__read">{q.read}</span>{q.unread}</p>
          {q.choices && <p class="desk-wall__choices">
            {q.choices.map((c, i) => <span key={i} class={i === q.correct ? 'is-right' : undefined}>{LETTERS[i]} {c}</span>)}
          </p>}
          <p class="desk-wall__answer">
            {q.answer}
            {!q.onBoard && <span class="chip chip--armed">only on this desk</span>}
          </p>
        </> : b.match ? <>
          <p class="eyebrow">The room is watching</p>
          <p class="desk-wall__headline">{b.headline ?? 'The match on the board'}</p>
          {b.clock && b.clock.until !== b.countdown?.until && <Clock key={`c${b.clock.until}`} clock={b.clock} now={now} />}
        </> : <p class="desk-wall__text">No pack question. Read a pack, or type a question for the wall.</p>}
      </div>
    </section>
  )
}
