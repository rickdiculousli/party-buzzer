import type { DeskClock, DeskNow } from '../shared/desk.ts'
import type { Go, GoSend, Moves } from '../shared/go.ts'
import type { HostMeter } from '../shared/protocol.ts'
import { REFUSAL_TEXT } from './ui.ts'
import { useSecondsLeft } from './useSocket.ts'
import { capFor } from './hostKeys.ts'

const Key = ({ k }: { k: string | null }) => (k ? <span class="key">{k}</span> : null)

function Line({ text, until, now }: { text: string; until: number; now: () => number }) {
  return <p class="desk-timed"><Countdown clock={{ until, label: text }} now={now} /></p>
}

function Countdown({ clock, now }: { clock: DeskClock; now: () => number }) {
  const left = useSecondsLeft(clock.until, now)
  return <span class="desk-count">{clock.label} in <b class="readout">{left < 60 ? left : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</b>{left < 60 && <small> s</small>}</span>
}

function Meter({ meter }: { meter: HostMeter }) {
  const [l, r] = meter.sides
  const lean = Math.max(-1, Math.min(1, meter.lean))
  const level = Math.abs(lean) < 0.02
  return (
    <div class="desk-meter" data-desk="meter">
      <span class={!level && lean < 0 ? 'desk-meter__side is-ahead' : 'desk-meter__side'}><i style={{ background: l.color }} />{l.label}</span>
      <span class="desk-meter__bar">
        <u />
        {level ? <em>Level</em> : <b style={{ left: `${50 + Math.min(0, lean) * 50}%`, width: `${Math.abs(lean) * 50}%`, background: lean > 0 ? r.color : l.color }} />}
        <span class="desk-meter__flag" style={{ left: `${50 + (level ? 0 : lean) * 50}%` }} />
      </span>
      <span class={!level && lean > 0 ? 'desk-meter__side is-ahead' : 'desk-meter__side'}><i style={{ background: r.color }} />{r.label}</span>
    </div>
  )
}

function Card({ card, clock, meter, offline, lostFor, now }: { card: DeskNow; clock: DeskClock | null; meter?: HostMeter; offline: boolean; lostFor: number; now: () => number }) {
  if (offline) {
    return (
      <div class="desk-now" data-desk="now">
        <span class="eyebrow">Now · reconnecting</span>
        <h1>Desk offline</h1>
        <p>Lost the box {lostFor} s ago. Trying again every second.</p>
        <p>The game carries on in the box; the room may still be buzzing.</p>
      </div>
    )
  }
  return (
    <div class="desk-now" data-desk="now">
      <span class="eyebrow">{card.eyebrow}</span>
      <h1 class={card.headline.length > 17 ? 'is-long' : undefined}>{card.headline}</h1>
      {meter && <Meter meter={meter} />}
      {card.sub && <p>{card.sub}</p>}
      {clock && <p><Countdown clock={clock} now={now} /></p>}
      {card.lines.map((line) => line.until === undefined
        ? <p key={line.text}>{line.text}</p>
        : <Line key={line.text} text={line.text} until={line.until} now={now} />)}
      {card.facts.length > 0 && <div class="desk-facts">
        {card.facts.map((f) => [<span key={`k${f.k}`} class="desk-tiny">{f.k}</span>, <span key={`v${f.k}`} class={f.answer ? 'is-answer' : undefined}>{f.v}</span>])}
      </div>}
      {card.heard && <p class="desk-heard">{card.heard.hit ? '●' : '○'} {card.heard.text}</p>}
    </div>
  )
}

function Menu({ label, steps, send, refuse }: { label: string; steps: Go[]; send: (m: GoSend) => void; refuse: (why: string) => void }) {
  return (
    <select class="input desk-also__menu" aria-label={label} value=""
      onChange={(e) => {
        const menu = e.target as HTMLSelectElement
        const step = steps[Number(menu.value)]
        menu.blur()
        if (step) step.refusal ? refuse(REFUSAL_TEXT[step.refusal]) : send(step.action)
      }}>
      <option value="" disabled>{label}</option>
      {steps.map((step, i) => <option key={step.label} value={i}>{step.label}</option>)}
    </select>
  )
}

const QUIET = ['cancelDuel', 'closeMatch', 'cancelMatch']
const aside = (step: Go) => !!step.menu || step.id === 'skipBlock' || QUIET.includes(step.id)

function Step({ step, moves, send, refuse, weighty }: { step: Go; moves: Moves; send: (m: GoSend) => void; refuse: (why: string) => void; weighty: boolean }) {
  const cls = !weighty && QUIET.includes(step.id) ? 'btn btn--ghost is-quiet' : 'btn'
  return (
    <button class={cls} aria-disabled={!!step.refusal} title={step.refusal && REFUSAL_TEXT[step.refusal]}
      onClick={() => (step.refusal ? refuse(REFUSAL_TEXT[step.refusal]) : send(step.action))}>
      {step.label}<Key k={capFor(step, moves)} />
    </button>
  )
}

export function DeskGo({ moves, card, clock, meter, send, asleep, offline, lostFor, noBoard, said, refuse, now }: {
  moves: Moves
  card: DeskNow
  clock: DeskClock | null
  meter?: HostMeter
  send: (m: GoSend) => void
  asleep: boolean
  offline: boolean
  lostFor: number
  noBoard: boolean
  said: { text: string | null; n: number } | null
  refuse: (why: string) => void
  now: () => number
}) {
  const go = offline ? undefined : moves.primary
  const judging = go?.id === 'correct'
  const wrong = judging ? moves.also.find((s) => s.id === 'wrong') : undefined
  const also = moves.also.filter((s) => s !== wrong)
  const refusal = go?.refusal
  const weighty = !offline && (!go || !!refusal)
  const counting = weighty && !go && !!clock
  const lead = weighty ? also.filter((s) => !aside(s)) : []
  const rest = also.filter((s) => !lead.includes(s))
  const shout = weighty && !counting ? null : said?.text ? said : null
  const line = offline ? ''
    : shout ? shout.text : refusal ? '' : asleep && go ? 'Asleep for 0.6 s, so a double tap cannot skip this.' : noBoard ? 'No board open yet: phones join from the QR it shows.' : card.then
  return (
    <section class="desk-go" data-desk="go">
      <Card card={card} clock={offline || !go ? null : clock} meter={meter} offline={offline} lostFor={lostFor} now={now} />
      {go && !refusal ? (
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
      ) : (
        <div class="desk-plate" data-desk="plate">
          <b>{offline ? 'Every key is off' : 'Space does nothing now'}</b>
          {offline ? <span>The desk catches up when the box is back.</span>
            : counting ? <Countdown clock={clock} now={now} />
            : <span key={said?.n ?? 0} class={said ? (said.text ? 'desk-said fx-flash' : 'fx-flash') : undefined} role={said ? 'status' : undefined}>
              {said?.text ?? (card.plate || (refusal ? REFUSAL_TEXT[refusal] : ''))}
            </span>}
        </div>
      )}
      {!offline && (
        <>
          {lead.length > 0 && (
            <div class="desk-also is-weighty" data-desk="lead">
              {lead.map((s) => <Step key={s.id} step={s} moves={moves} send={send} refuse={refuse} weighty />)}
            </div>
          )}
          <div class="desk-also" data-desk="also">
            {rest.map((s, i) => !s.menu
              ? <Step key={s.id} step={s} moves={moves} send={send} refuse={refuse} weighty={false} />
              : rest.findIndex((x) => x.menu === s.menu) === i && <Menu key={s.menu} label={s.menu} steps={rest.filter((x) => x.menu === s.menu)} send={send} refuse={refuse} />)}
          </div>
        </>
      )}
      <p key={shout?.n} class={shout ? 'desk-then desk-said fx-flash' : 'desk-then'} role={shout ? 'status' : undefined} data-desk="then">{line}</p>
    </section>
  )
}
