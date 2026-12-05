import { useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import type { DeskBoard, DeskClock } from '../shared/desk.ts'
import { asking, gameName } from '../shared/desk.ts'
import { clueBlockReason } from '../shared/legality.ts'
import { LETTERS } from '../shared/choice.ts'
import type { HostAction, State } from '../shared/protocol.ts'
import { colorForPlayer, credits } from './ui.ts'
import { useSecondsLeft } from './useSocket.ts'

type Fire = (a: string, data?: unknown) => void

function Clock({ clock, now }: { clock: DeskClock | null; now: () => number }) {
  const left = useSecondsLeft(clock?.until ?? 0, now)
  const span = useRef({ until: 0, total: 1 })
  if (clock && span.current.until !== clock.until) span.current = { until: clock.until, total: Math.max(1, clock.until - now()) }
  if (!clock) return <div class="desk-clock is-off"><span class="desk-clock__bar" /><span class="desk-clock__what">no clock running</span></div>
  const pct = Math.min(100, Math.max(0, ((clock.until - now()) / span.current.total) * 100))
  const text = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left} s`
  return (
    <div class="desk-clock" data-desk="clock">
      <span class="desk-clock__bar"><i style={{ width: `${pct}%` }} /></span>
      <span class="desk-clock__t readout">{text}</span>
      <span class="desk-clock__what">{clock.label}</span>
    </div>
  )
}

function bill(state: State, b: DeskBoard): string {
  const list = state.setlist
  const block = list?.blocks[list.at]
  const where = list ? (block ? `Block ${list.at + 1} of ${list.blocks.length} · ${gameName(state, block.game)}` : 'Finale') : `Direct play · ${gameName(state, state.minigame?.id ?? state.game.id)}`
  if (b.question && !state.minigame) return [b.question.position, b.question.kind === 'choice' || b.question.kind === 'closest' ? b.question.kind : ''].filter(Boolean).join(' · ')
  return where
}

function Typed({ state, fire }: { state: State; fire: Fire }) {
  const [draft, setDraft] = useState(state.typed ?? '')
  useEffect(() => {
    if (!state.typed) setDraft('')
  }, [state.typed])
  const blocked = !!clueBlockReason(state)
  return (
    <form class="desk-tools__row" onSubmit={(e) => { e.preventDefault(); fire('typeClue', draft) }}>
      <input class="input" placeholder={blocked ? 'No typed line in this state' : 'Type a line for the wall'} aria-label="Line for the wall"
        value={draft} disabled={blocked} onInput={(e) => setDraft((e.target as HTMLInputElement).value)} />
      <button class="btn" type="submit" disabled={blocked || !draft.trim()}>Show<span class="key">Enter</span></button>
      {state.typed && <button class="btn btn--ghost" type="button" onClick={() => fire('typeClue', '')}>Clear</button>}
    </form>
  )
}

function Reader({ state, fire }: { state: State; fire: Fire }) {
  const r = state.reading
  const list = state.setlist
  const pack = list ? list.blocks[list.at]?.pack : r?.pack
  const unpaid = state.packCost[pack ?? ''] ?? 0
  const status = state.minigame ? 'Reader · no questions in a match'
    : r ? [
        `Reader · question ${r.qIndex + 1} of ${r.qTotal}`,
        state.readingActive && r.fragTotal > 0 && `fragment ${r.fragIndex} of ${r.fragTotal}`,
        r.paused && 'paused',
        r.rendering && `rendering ${r.rendering.done} of ${r.rendering.total}`,
        r.pack,
        unpaid > 0 && `~${credits(unpaid)} credits to read`,
        state.autoplay.on && 'autoplay',
      ].filter(Boolean).join(' · ')
    : pack ? `Reader · ${pack}` : list ? 'Reader · this block names no pack' : 'Reader · no pack chosen'
  const off = !!state.minigame || !pack
  return <>
    <span class="desk-tiny desk-tools__status">{status}</span>
    <div class="desk-tools__row">
      <button class="btn" disabled={!state.readingActive} onClick={() => fire(r?.paused ? 'resumeRead' : 'pauseRead')}>
        {r?.paused ? 'Resume' : 'Pause'}<span class="key">P</span>
      </button>
      <button class="btn btn--ghost" disabled={!r || (!!r.rendering && !state.readingActive)} onClick={() => fire('stopRead')}>Stop</button>
      <button class="btn btn--ghost" disabled={off || !!clueBlockReason(state)} onClick={() => fire('read')}>Read</button>
    </div>
  </>
}

function Checks({ state, boards, openGames }: { state: State; boards: number; openGames: () => void }) {
  const here = state.players.filter((p) => p.connected).length
  const tonight = state.setlist ? `setlist · ${state.setlist.blocks.length} blocks, then the finale` : `direct play · ${gameName(state, state.game.id)} · ${state.reading?.pack ?? 'no pack'}`
  const items: [boolean, string, ComponentChildren?][] = [
    [boards > 0, boards > 0 ? 'The board is open on the TV' : `Open the board on the TV: ${location.host}/board`],
    [here > 0, `Phones join at ${location.host} or by the QR on the board · ${here} joined`],
    [true, `Tonight: ${tonight}`, <button class="btn" onClick={openGames}>Change</button>],
  ]
  return (
    <div class="desk-card desk-checks">
      {items.map(([on, text, btn]) => <div key={text}><span class={on ? 'lamp-dot is-on' : 'lamp-dot is-off'} /><span>{text}</span>{btn}</div>)}
    </div>
  )
}

export function DeskWall({ state, board: b, now, act, fire, boards, panel, openGames }: {
  state: State
  board: DeskBoard
  now: () => number
  act: (a: HostAction) => void
  fire: Fire
  boards: number
  panel: boolean
  openGames: () => void
}) {
  const q = b.question
  const r = state.round
  const lead = r.order[0]?.playerId
  const blank = boards === 0 && !state.players.length
  const label = blank ? 'No board yet' : b.match ? gameName(state, b.match.id) : b.label
  const sub = blank ? 'No TV has the board open' : b.match ? [b.label, b.headline].filter(Boolean).join(' · ') : b.sub
  const countdown = b.countdown?.label === 'Match starts' ? b.countdown : null
  const left = useSecondsLeft(countdown?.until ?? 0, now)
  const scoreless = !!state.games.find((g) => g.id === state.game.id)?.scoreless
  const picks = (i: number) => Object.values(r.picks ?? {}).filter((p) => p === i).length
  return (
    <section class="desk-wall" data-desk="wall">
      <div class={['desk-band', countdown && 'has-num', label.length > 14 && 'is-long'].filter(Boolean).join(' ')} data-light={panel ? 'house' : blank ? 'standby' : b.light}
        style={lead && b.light === 'spot' ? { '--c': colorForPlayer(state, lead) } : undefined} data-desk="band">
        <span class="chip desk-band__tag">On the board</span>
        {countdown && <span class="desk-band__num">{left}</span>}
        <span class="desk-band__label">{label}</span>
        {sub && <span class="desk-band__sub">{sub}</span>}
      </div>
      <Clock key={(b.countdown ?? b.clock)?.until ?? 0} clock={b.countdown ?? b.clock} now={now} />
      <div class="desk-bill">
        <span>{bill(state, b)}</span>
        {state.game.status && asking(state) && <span class={state.game.status.tone === 'inactive' ? 'chip chip--barred' : 'chip chip--data'}>{state.game.status.label}</span>}
        {asking(state) && !scoreless && (
          <span class="stepper">
            <button class="btn btn--ghost" aria-label="Lower the value" onClick={() => act({ a: 'setValue', value: Math.max(0, r.value - 100) })}>−</button>
            <input class="input input--num" type="number" step={100} aria-label="Points for this question" value={r.value}
              onInput={(e) => act({ a: 'setValue', value: Number((e.target as HTMLInputElement).value) })} />
            <button class="btn btn--ghost" aria-label="Raise the value" onClick={() => act({ a: 'setValue', value: r.value + 100 })}>+</button>
          </span>
        )}
      </div>
      {(state.arrival?.kind === 'lobby' || (!state.players.length && !r.played)) && <Checks state={state} boards={boards} openGames={openGames} />}
      {q && (
        <div class="desk-card" data-desk="question">
          <div class={q.onBoard ? 'desk-answer is-public' : 'desk-answer'}>
            <span class="desk-tiny">{q.onBoard ? 'answer · on the board' : 'answer · only on this desk'}</span>
            <b>{q.answer}</b>
          </div>
          <span class="desk-tiny">{q.now ? (q.unread ? 'Question · white is read · grey is still to come' : 'Question') : 'Up next · the room has not heard it'}</span>
          <p class={q.now ? undefined : 'is-unseen'}>{q.read}<span class="desk-unread">{q.unread}</span></p>
          {q.choices && <div class="desk-opts">
            {q.choices.map((c, i) => <div key={i} class={i === q.correct ? 'desk-opt is-right' : 'desk-opt'}>
              <b>{LETTERS[i]}</b><span>{c}{i === q.correct && <span class="desk-tiny"> right</span>}</span><em>{picks(i)} {picks(i) === 1 ? 'pick' : 'picks'}</em>
            </div>)}
          </div>}
        </div>
      )}
      {!q && asking(state) && !scoreless && state.players.length > 0 && <p class="desk-wall__empty">No pack question. Read a pack, or type a line for the wall.</p>}
      <div class="desk-tools">
        <Reader state={state} fire={fire} />
        <Typed state={state} fire={fire} />
      </div>
    </section>
  )
}
