import type { DeskClock, DeskNow } from '../shared/desk.ts'
import type { Go, GoSend, Moves } from '../shared/go.ts'
import type { HostMeter, State } from '../shared/protocol.ts'
import { REFUSAL_TEXT, colorForPlayer } from './ui.ts'
import { useSecondsLeft } from './useSocket.ts'
import { capFor } from './hostKeys.ts'

export type Extra = { label: string; run: (value?: string) => void; refusal?: string; choices?: { value: string; label: string }[] }

const Key = ({ k }: { k: string | null }) => (k ? <span class="key">{k}</span> : null)

function Line({ text, until, now }: { text: string; until: number; now: () => number }) {
  const left = useSecondsLeft(until, now)
  return <p>{text} · <span class="readout">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span></p>
}

function Left({ until, now }: { until: number; now: () => number }) {
  return <em class="readout">{useSecondsLeft(until, now)} s</em>
}

function Meter({ meter }: { meter: HostMeter }) {
  const [l, r] = meter.sides
  const lean = Math.max(-1, Math.min(1, meter.lean))
  return (
    <div class="desk-meter" data-desk="meter">
      <span class={lean < -0.05 ? 'desk-meter__side is-ahead' : 'desk-meter__side'}><i style={{ background: l.color }} />{l.label}</span>
      <span class="desk-meter__bar"><b style={{ left: `${50 + Math.min(0, lean) * 50}%`, width: `${Math.abs(lean) * 50}%`, background: lean > 0 ? r.color : l.color }} /><u /></span>
      <span class={lean > 0.05 ? 'desk-meter__side is-ahead' : 'desk-meter__side'}><i style={{ background: r.color }} />{r.label}</span>
    </div>
  )
}

function Card({ state, card, meter, offline, lostFor, now }: { state: State; card: DeskNow; meter?: HostMeter; offline: boolean; lostFor: number; now: () => number }) {
  if (offline) {
    return (
      <div class="desk-now is-alarm" data-desk="now">
        <span class="eyebrow">Now · reconnecting</span>
        <h1>Desk offline</h1>
        <p class="is-lead">Lost the box {lostFor} s ago. Trying again every second.</p>
        <p>The game carries on in the box; the room may still be buzzing.</p>
      </div>
    )
  }
  const color = card.playerId ? colorForPlayer(state, card.playerId) : undefined
  return (
    <div class={card.waits ? 'desk-now is-wait' : 'desk-now'} style={color ? { '--c': color } : undefined} data-desk="now">
      <span class="eyebrow">{card.eyebrow}</span>
      <h1 class={card.headline.length > 17 ? 'is-long' : undefined}>{card.headline}</h1>
      {meter && <Meter meter={meter} />}
      {card.sub && <p>{card.sub}</p>}
      {card.lines.map((line) => line.until === undefined
        ? <p key={line.text}>{line.text}</p>
        : <Line key={line.text} text={line.text} until={line.until} now={now} />)}
      {card.facts.length > 0 && <div class="desk-facts">
        {card.facts.map((f) => [<span key={`k${f.k}`} class="desk-tiny">{f.k}</span>, <span key={`v${f.k}`} class={f.answer ? 'is-answer' : undefined}>{f.v}</span>])}
      </div>}
      {card.heard && <p class={card.heard.hit ? 'desk-heard is-hit' : 'desk-heard is-miss'}>{card.heard.hit ? '●' : '○'} {card.heard.text}</p>}
    </div>
  )
}

function Step({ step, moves, send, refuse, off }: { step: Go; moves: Moves; send: (m: GoSend) => void; refuse: (why: string) => void; off: boolean }) {
  const cls = step.id === 'cancelMatch' ? 'btn btn--ghost is-quiet is-faint' : step.id === 'cancelDuel' || step.id === 'closeMatch' ? 'btn btn--ghost is-quiet' : 'btn'
  return (
    <button class={cls} disabled={off} aria-disabled={!!step.refusal} title={step.refusal && REFUSAL_TEXT[step.refusal]}
      onClick={() => (step.refusal ? refuse(REFUSAL_TEXT[step.refusal]) : send(step.action))}>
      {step.label}<Key k={capFor(step, moves)} />
    </button>
  )
}

export function DeskGo({ state, moves, card, meter, send, extras, asleep, offline, lostFor, noBoard, message, said, refuse, clock, now }: {
  state: State
  moves: Moves
  card: DeskNow
  meter?: HostMeter
  send: (m: GoSend) => void
  extras: Extra[]
  asleep: boolean
  offline: boolean
  lostFor: number
  noBoard: boolean
  message: string | null
  said: string | null
  refuse: (why: string) => void
  clock: DeskClock | null
  now: () => number
}) {
  const go = offline ? undefined : moves.primary
  const judging = go?.id === 'correct'
  const wrong = judging ? moves.also.find((s) => s.id === 'wrong') : undefined
  const also = moves.also.filter((s) => s !== wrong)
  const first = !offline && !go && !moves.wait
  const refusal = go?.refusal
  const echo = !!refusal && said === REFUSAL_TEXT[refusal]
  const line = offline ? ''
    : (echo ? null : said) ?? message ?? (refusal ? '' : asleep && go ? 'Asleep for 0.6 s, so a double tap cannot skip this.' : noBoard ? 'No board open yet: phones join from the QR it shows.' : card.then)
  const warn = !offline && ((!!said && !echo) || !!message)
  const row = (cls: string) => (
    <div class={cls} data-desk="also">
      {also.map((s) => <Step key={s.id} step={s} moves={moves} send={send} refuse={refuse} off={offline} />)}
      {!offline && extras.map((x) => x.choices
        ? <select key={x.label} class="input desk-also__menu" aria-label={x.label} disabled={!!x.refusal} title={x.refusal} value=""
            onChange={(e) => x.run((e.target as HTMLSelectElement).value)}>
            <option value="" disabled>{x.label}</option>
            {x.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        : <button key={x.label} class="btn" aria-disabled={!!x.refusal} title={x.refusal} onClick={() => (x.refusal ? refuse(x.refusal) : x.run())}>{x.label}</button>)}
    </div>
  )
  return (
    <section class="desk-go" data-desk="go">
      <Card state={state} card={card} meter={meter} offline={offline} lostFor={lostFor} now={now} />
      {go && refusal ? (
        <div class={echo ? 'desk-plate is-warn' : 'desk-plate'} role={echo ? 'status' : undefined} data-desk="plate">
          <b>{go.label} is off</b>
          <span>{REFUSAL_TEXT[refusal]}</span>
        </div>
      ) : go ? (
        <div class="desk-slab">
          <button class={asleep ? 'btn btn--major btn--primary is-asleep' : 'btn btn--major btn--primary'} onClick={() => asleep || send(go.action)} data-desk="slab">
            {go.label}<span class="key">Space</span>{capFor(go, moves) === 'N' && <span class="key">N</span>}
          </button>
          {wrong && (
            <button class="btn btn--major desk-slab__wrong" disabled={!!wrong.refusal} onClick={() => send(wrong.action)}>
              {wrong.label}{wrong.action.t === 'host' && wrong.action.action.a === 'wrong' && wrong.action.action.neg > 0 && <small>−{wrong.action.action.neg}</small>}<span class="key">W</span>
            </button>
          )}
        </div>
      ) : first ? row('desk-also is-first') : (
        <div class="desk-plate" data-desk="plate">
          <b>{offline ? 'Every key is off' : 'Nothing on Space'}</b>
          <span>{offline ? 'The desk picks up where the box is when it is back.' : card.plate}{!offline && clock && <> <Left key={clock.until} until={clock.until} now={now} /></>}</span>
        </div>
      )}
      <p class={warn ? 'desk-then is-warn' : 'desk-then'} role={warn ? 'status' : undefined} data-desk="then">{line}</p>
      <p class="desk-note">{offline ? '' : card.note}</p>
      {!first && !offline && row('desk-also')}
    </section>
  )
}
