import './order.css'
import { useEffect, useState } from 'preact/hooks'
import { ORDER_COUNT, ORDER_MS, orderRevealTimes } from '../shared/order.ts'
import type { OrderWall } from '../shared/wall.ts'
import { Burst, reduced } from './fx.tsx'

export function OrderWaiting() {
  return (
    <div class="order is-waiting" data-review-id="board:order-waiting">
      <div class="board__status-row" aria-hidden="true" />
      <ol class="order__deal">
        {Array.from({ length: ORDER_COUNT }, (_, i) => (
          <li key={i} class="order__card is-back">
            <span class="order__pip-mark" aria-hidden="true" />
          </li>
        ))}
      </ol>
    </div>
  )
}

function stepCheckpoints(steps: readonly (readonly number[])[]): number[] {
  const t = orderRevealTimes(steps)
  const points = new Set<number>([t.lightAt, t.doneAt])
  t.cardAt.forEach((ms) => {
    points.add(ms)
    points.add(ms + ORDER_MS.mid)
  })
  return [...points].sort((a, b) => a - b)
}

export function OrderBoard({ o, closed, now, paused, still, late = 0, colorOf }: {
  o: OrderWall
  closed: boolean
  now: () => number
  paused?: boolean
  still?: boolean
  late?: number
  colorOf: (id: string) => string
}) {
  const rev = o.reveal
  const times = rev ? orderRevealTimes(rev.steps) : null
  const instant = !!still || reduced()
  const [ticks, tick] = useState(0)

  const elapsed = !rev
    ? 0
    : instant
      ? (still && rev.at > 0 ? Math.max(0, now() - rev.at) : times!.doneAt)
      : Math.max(0, now() - rev.at)

  useEffect(() => {
    if (!rev || instant || paused) return
    const marks = stepCheckpoints(rev.steps)
    const cur = now() - rev.at
    const next = marks.find((m) => m > cur)
    if (next === undefined) return
    const id = setTimeout(() => tick((n) => n + 1), Math.max(0, next - cur) + 12)
    return () => clearTimeout(id)
  }, [rev?.at, rev?.steps.length, paused, instant, ticks])

  if (!rev || !times) {
    return (
      <div class="order" data-review-id="board:order">
        <div class="board__status-row">
          <ol class={closed ? 'board__slots is-closed fx-ripple' : 'board__slots fx-fade'} data-review-id="board:order-lockers">
            {o.lockers.map((p, i) => (
              <li key={i} class="board__slot">
                {p.locked && <span key={p.id} class="board__dot fx-pop" style={{ '--id': colorOf(p.id) }} />}
              </li>
            ))}
          </ol>
        </div>
        <ol class="order__deal">
          {o.items.map((item, i) => (
            <li key={i} class="order__card fx-rise" style={{ animationDelay: `${i * 55}ms` }}>
              <span class="order__label">{item}</span>
            </li>
          ))}
        </ol>
      </div>
    )
  }

  const done = elapsed >= times.lightAt
  const activeIdx = done ? -1 : rev.steps.findLastIndex((_, idx) => elapsed >= times.turnAt[idx]!)
  const freshPlaces = activeIdx >= 0 ? rev.steps[activeIdx]! : []
  const checkedPlaces = [0, 1, 2, 3].filter((p) => elapsed >= times.cardAt[p]! + ORDER_MS.mid)
  const ranked = [...rev.entries].sort((a, b) => b.paid - a.paid || b.right - a.right || a.name.localeCompare(b.name))
  const perfect = ranked.filter((e) => e.perfect)
  const partial = ranked.filter((e) => !e.perfect && e.paid > 0)
  const perfectPay = perfect[0]?.paid ?? 0

  return (
    <div
      class={`order is-reveal${done ? ' is-done' : ''}${done && perfect.length ? ' is-won' : ''}`}
      data-review-id="board:order-reveal"
      style={{ '--order-turn': `${ORDER_MS.turn}ms` }}
    >
      <ol class="order__rail">
        {rev.places.map((p) => {
          const flipped = elapsed >= times.cardAt[p.place]!
          const fresh = !done && freshPlaces.includes(p.place)
          return (
            <li
              key={p.place}
              class={`order__tile${flipped ? ' is-flipped' : ''}${fresh ? ' is-fresh' : ''}`}
              data-review-id={`board:order-place:${p.place + 1}`}
            >
              <div class="order__face order__face--back" aria-hidden={flipped}>
                <span class="order__back-num">{p.place + 1}</span>
              </div>
              <div class="order__face order__face--front" aria-hidden={!flipped}>
                <div class="order__tile-top">
                  <span class="order__rank">{p.place + 1}</span>
                </div>
                <span class="order__tile-text">{p.text}</span>
                <span class="order__fact readout">{p.fact}</span>
              </div>
            </li>
          )
        })}
      </ol>

      <div class="order__foot" data-review-id="board:order-payout">
        {!done ? (
          <ul class="order__survivors">
            {rev.entries.map((entry) => {
              const alive = checkedPlaces.every((place) => entry.got[place])
              return (
                <li
                  key={entry.id}
                  class={`order__plate${alive ? '' : ' is-out'}`}
                  style={{ '--id': colorOf(entry.id) }}
                >
                  <span class="order__plate-dot" aria-hidden="true" />
                  <span class="order__plate-name">{entry.name}</span>
                </li>
              )
            })}
          </ul>
        ) : perfect.length > 0 ? (
          <div class="order__call" data-rig-target>
            <div class="order__winners">
              {perfect.map((w) => (
                <span key={w.id} class="order__winner fx-pop" style={{ '--id': colorOf(w.id) }}>
                  {w.name}
                </span>
              ))}
              <strong class="order__stamp fx-rubber-stamp fx-anchor">
                +{perfectPay}{perfect.length > 1 ? ' each' : ''}
                <Burst kind="stars" from={['left', 'bottom', 'right']} />
              </strong>
            </div>
            {partial.length > 0 && (
              <p class="order__partials fx-rise">
                {partial.map((e, i) => (
                  <span key={e.id} class="order__partial">
                    {i > 0 && <span class="order__sep" aria-hidden="true">·</span>}
                    <span class="order__partial-name" style={{ '--id': colorOf(e.id) }}>{e.name}</span>
                    <span class="order__partial-pts readout">+{e.paid}</span>
                  </span>
                ))}
              </p>
            )}
          </div>
        ) : partial.length > 0 ? (
          <div class="order__call is-partial" data-rig-target>
            <strong class="order__partial-head fx-pop">Partial credit</strong>
            <ul class="order__partial-list">
              {partial.map((e) => (
                <li key={e.id} class="order__partial-chip fx-pop" style={{ '--id': colorOf(e.id) }}>
                  <span class="order__plate-dot" aria-hidden="true" />
                  <span class="order__partial-name">{e.name}</span>
                  <span class="order__partial-pts readout">+{e.paid}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <strong class="order__none fx-rubber-stamp" style={{ animationDelay: instant ? '0ms' : `${ORDER_MS.nobodyAfter - Math.max(0, late - times.lightAt)}ms`, animationFillMode: 'backwards' }}>No points</strong>
        )}
      </div>
    </div>
  )
}
