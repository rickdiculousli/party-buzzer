import './pin.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { formatKm, pinRevealTimes } from '../shared/pin.ts'
import type { PinWall } from '../shared/wall.ts'
import { Burst, reduced } from './fx.tsx'
import { cachedAtlas, drawBoardAtlas, loadAtlas, prefetchAtlas, type AtlasData } from './pin-atlas.ts'

export function PinWaiting() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [atlas, setAtlas] = useState<AtlasData | null>(() => cachedAtlas('110m') ?? null)

  useEffect(() => {
    prefetchAtlas('50m')
    if (atlas) return
    let alive = true
    void loadAtlas('110m').then((data) => {
      if (alive) setAtlas(data)
    }).catch(() => {})
    return () => { alive = false }
  }, [atlas])

  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    const ctx = el.getContext('2d')
    if (!ctx) return
    const draw = () => {
      const ratio = Math.min(2, devicePixelRatio || 1)
      el.width = Math.max(1, Math.round(el.clientWidth * ratio))
      el.height = Math.max(1, Math.round(el.clientHeight * ratio))
      drawBoardAtlas(ctx, el.width, el.height, {
        atlas110: atlas,
        atlas50: null,
        pin: null,
        elapsedMs: 0,
        dim: true,
        paintOf: () => '#f5f0e6',
      })
    }
    const ro = new ResizeObserver(draw)
    ro.observe(el)
    draw()
    return () => ro.disconnect()
  }, [atlas])

  return (
    <div class="pin is-waiting" data-review-id="board:pin-waiting" data-map-ready={atlas ? 'true' : undefined}>
      <div class="board__status-row" aria-hidden="true" />
      <div class="pin__stage">
        <canvas ref={canvas} class="pin__canvas" aria-hidden="true" />
      </div>
    </div>
  )
}

export function PinBoard({ p, closed, now, paused, still, colorOf }: {
  p: PinWall
  closed: boolean
  now: () => number
  paused?: boolean
  still?: boolean
  colorOf: (id: string) => string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [atlas110, setAtlas110] = useState<AtlasData | null>(() => cachedAtlas('110m') ?? null)
  const [atlas50, setAtlas50] = useState<AtlasData | null>(() => cachedAtlas('50m') ?? null)
  const rev = p.reveal
  const times = rev ? pinRevealTimes(rev.pins.map((m) => m.km)) : null
  const instant = !!still || reduced()
  const [phaseTick, setPhaseTick] = useState(0)

  useEffect(() => {
    let alive = true
    if (!atlas110) {
      void loadAtlas('110m').then((d) => { if (alive) setAtlas110(d) }).catch(() => {})
    }
    if (!atlas50) {
      void loadAtlas('50m').then((d) => { if (alive) setAtlas50(d) }).catch(() => {})
    }
    return () => { alive = false }
  }, [atlas110, atlas50])

  const elapsedOf = () => {
    if (!rev || !times) return 0
    if (instant) return still && rev.at > 0 ? Math.max(0, now() - rev.at) : times.doneAt
    return Math.max(0, now() - rev.at)
  }

  useEffect(() => {
    if (!rev || !times || instant || paused) return
    const cur = now() - rev.at
    if (cur >= times.lightAt) return
    const id = setTimeout(() => setPhaseTick((n) => n + 1), Math.max(0, times.lightAt - cur) + 16)
    return () => clearTimeout(id)
  }, [rev?.at, times?.lightAt, instant, paused, phaseTick])

  const latest = useRef({ p, atlas110, atlas50, colorOf, now, paused, instant, still })
  latest.current = { p, atlas110, atlas50, colorOf, now, paused, instant, still }

  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    const ctx = el.getContext('2d')
    if (!ctx) return
    let raf = 0
    const paints = new Map<string, string>()
    const paintOf = (id: string) => {
      const color = latest.current.colorOf(id)
      if (!paints.has(color)) {
        el.style.color = color
        paints.set(color, getComputedStyle(el).color)
      }
      return paints.get(color)!
    }

    const draw = () => {
      const cur = latest.current
      const r = cur.p.reveal
      const t = r ? pinRevealTimes(r.pins.map((m) => m.km)) : null
      const elMs = !r || !t
        ? 0
        : cur.instant
          ? (cur.still && r.at > 0 ? Math.max(0, cur.now() - r.at) : t.doneAt)
          : Math.max(0, cur.now() - r.at)
      drawBoardAtlas(ctx, el.width, el.height, {
        atlas110: cur.atlas110,
        atlas50: cur.atlas50,
        pin: cur.p,
        elapsedMs: elMs,
        paintOf,
      })
      el.classList.toggle('is-planted', !!t && elMs >= t.truthAt)
      return !r || !t || elMs < t.doneAt + 120
    }

    const fit = () => {
      const ratio = Math.min(2, devicePixelRatio || 1)
      el.width = Math.max(1, Math.round(el.clientWidth * ratio))
      el.height = Math.max(1, Math.round(el.clientHeight * ratio))
      draw()
    }

    const ro = new ResizeObserver(fit)
    ro.observe(el)
    fit()
    void document.fonts.ready.then(draw)

    const loop = () => {
      const keepGoing = draw()
      if (keepGoing && !latest.current.paused && !latest.current.instant) {
        raf = requestAnimationFrame(loop)
      }
    }
    if (rev && !paused && !instant) {
      raf = requestAnimationFrame(loop)
    }
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [atlas110, atlas50, rev?.at, paused, instant, p])

  const elapsed = elapsedOf()
  const done = !!rev && !!times && elapsed >= times.lightAt
  const leaders = rev ? rev.winners.filter((w) => w.nearest) : []
  const others = rev ? rev.winners.filter((w) => !w.nearest) : []
  const leaderPay = leaders[0]?.paid ?? 0

  return (
    <div
      class={`pin${rev ? ' is-reveal' : ''}${done ? ' is-done' : ''}${done && leaders.length ? ' is-won' : ''}`}
      data-review-id={rev ? 'board:pin-reveal' : 'board:pin'}
      data-map-ready={atlas110 ? 'true' : undefined}
    >
      {!rev && (
        <div class="board__status-row">
          <ol class={closed ? 'board__slots is-closed fx-ripple' : 'board__slots fx-fade'} data-review-id="board:pin-lockers">
            {p.lockers.map((slot, i) => (
              <li key={i} class="board__slot">
                {slot.locked && <span key={slot.id} class="board__dot fx-pop" style={{ '--id': colorOf(slot.id) }} />}
              </li>
            ))}
          </ol>
        </div>
      )}

      <div class="pin__stage">
        <canvas ref={canvas} class="pin__canvas" data-review-id="board:pin-atlas" aria-hidden="true" />
      </div>

      {rev && (
        <div class="pin__foot" data-review-id="board:pin-payout">
          {done && leaders.length > 0 ? (
            <div class="pin__call" data-rig-target>
              <div class="pin__winners">
                {leaders.map((w) => (
                  <span key={w.id} class="pin__winner fx-pop" style={{ '--id': colorOf(w.id) }}>
                    {w.name}
                  </span>
                ))}
                <span class="pin__dist readout fx-pop">{formatKm(leaders[0]!.km)}</span>
                <strong class="pin__stamp fx-rubber-stamp fx-anchor">
                  +{leaderPay}{leaders.length > 1 ? ' each' : ''}
                  <Burst kind="stars" from={['left', 'bottom', 'right']} />
                </strong>
              </div>
              {others.length > 0 && (
                <p class="pin__others fx-rise">
                  {others.map((o, i) => (
                    <span key={o.id} class="pin__other">
                      {i > 0 && <span class="pin__sep" aria-hidden="true">·</span>}
                      <span class="pin__other-name" style={{ '--id': colorOf(o.id) }}>{o.name}</span>
                      <span class="pin__other-km readout">{formatKm(o.km)}</span>
                      <span class="pin__other-pts readout">+{o.paid}</span>
                    </span>
                  ))}
                </p>
              )}
            </div>
          ) : done ? (
            <strong class="pin__none fx-rubber-stamp">No pins</strong>
          ) : null}
        </div>
      )}
    </div>
  )
}
