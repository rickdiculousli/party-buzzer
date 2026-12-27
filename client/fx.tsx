import { Fragment, type RefObject } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { BURST_COUNT, climbStack, countAt, flashTimes, flipDeltas, glitchCut, particles, rankMoves, words, type Aim, type BurstKind, type Particle } from './fx.ts'
import { parseTune } from './css-tune.ts'

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const WARM_FONTS = [
  '800 96px "Big Shoulders"',
  '700 32px "Big Shoulders"',
  '400 16px "Plex Mono"',
  '600 16px "Plex Mono"',
]

export function warmFonts() {
  const fonts = document.fonts
  if (!fonts) return
  for (const spec of WARM_FONTS) void fonts.load(spec).catch(() => {})
}

export function Letters({ text, class: cls = '' }: { text: string; class?: string }) {
  let i = 0
  return (
    <span class={`fx-letters ${cls}`}>
      <span class="fx-sr">{text}</span>
      <span aria-hidden="true">
        {words(text).map((word, w) => (
          <Fragment key={w}>
            {w > 0 && ' '}
            <span class="fx-word">
              {word.map((g) => (
                <span style={`--i:${i++}`}>{g}</span>
              ))}
            </span>
          </Fragment>
        ))}
      </span>
    </span>
  )
}

export function CountUp({ to, from = 0, ms = 600, skip = 0 }: { to: number; from?: number; ms?: number; skip?: number }) {
  const [n, setN] = useState(() => (reduced() ? to : countAt(from, to, skip / ms)))
  useEffect(() => {
    if (reduced()) {
      setN(to)
      return
    }
    const t0 = performance.now() - skip
    let raf = 0
    const tick = (t: number) => {
      const k = (t - t0) / ms
      setN(countAt(from, to, k))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to, from, ms])
  return <span class="fx-count">{n}</span>
}

export function Burst({
  kind,
  glyph,
  count,
  tint,
  from,
  angle,
  spread,
}: { kind: BurstKind; glyph?: string; count?: number; tint?: string } & Omit<Aim, 'aspect'>) {
  const box = useRef<HTMLSpanElement>(null)
  const [bits, setBits] = useState<Particle[] | null>(null)
  const left = useRef(0)
  const [done, setDone] = useState(false)
  useLayoutEffect(() => {
    const el = box.current
    const aspect = el && el.offsetHeight ? el.offsetWidth / el.offsetHeight : 1
    const made = particles(kind, count ?? BURST_COUNT[kind], Math.random, glyph, { from, angle, spread, aspect })
    left.current = made.length
    setBits(made)
  }, [])
  if (done || reduced()) return null
  return (
    <span
      ref={box}
      class={`fx-burst fx-burst--${kind}`}
      aria-hidden="true"
      onAnimationEnd={() => {
        if (--left.current === 0) setDone(true)
      }}
    >
      {bits?.map((p, i) => (
        <i
          key={i}
          style={
            `--x:${p.x};--y:${p.y};--sx:${p.sx};--sy:${p.sy};--rot:${p.rot}deg;--delay:${p.delay}ms;--size:${p.size}` +
            (tint && i % 3 ? `;color:${tint}` : p.color ? `;color:${p.color}` : '')
          }
        >
          {p.glyph}
        </i>
      ))}
    </span>
  )
}

export function Glitch({ text, class: cls = '' }: { text: string; class?: string }) {
  const root = useRef<HTMLSpanElement>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const later = (fn: () => void, ms: number) => void timers.current.push(setTimeout(fn, ms))

  const recut = (el: HTMLElement, pass: boolean) => {
    for (const [k, v] of Object.entries(glitchCut())) if (!(pass && k === '--g-reps')) el.style.setProperty(k, v)
  }
  const hit = () => {
    const el = root.current
    if (!el || reduced()) return
    timers.current = []
    el.classList.remove('is-flash')
    recut(el, false)
    el.classList.add('is-live')
  }
  const flash = () => {
    const el = root.current
    if (!el) return
    recut(el, false)
    el.classList.remove('is-flash')
    void el.offsetWidth
    el.classList.add('is-flash')
  }
  useLayoutEffect(() => {
    hit()
    return () => timers.current.forEach(clearTimeout)
  }, [])

  return (
    <span
      ref={root}
      class={`fx-glitch ${cls}`}
      onAnimationIteration={(e) => {
        const el = root.current
        if (el && (e.target as Element).classList.contains('fx-glitch__base')) recut(el, true)
      }}
      onAnimationEnd={(e) => {
        const el = root.current
        if (!el || !(e.target as Element).classList.contains('fx-glitch__base')) return
        el.classList.remove('is-live')
        const ms = parseTune(getComputedStyle(el).getPropertyValue('--fx-glitch-rest'), 2500) * (0.8 + Math.random() * 0.4)
        for (const at of flashTimes(ms)) later(flash, at)
        later(hit, ms)
      }}
    >
      <span class="fx-glitch__base">{text}</span>
      <span class="fx-glitch__layer fx-glitch__c" aria-hidden="true">{text}</span>
      <span class="fx-glitch__layer fx-glitch__m" aria-hidden="true">{text}</span>
      <span class="fx-glitch__layer fx-glitch__y" aria-hidden="true">{text}</span>
      <span class="fx-glitch__layer fx-glitch__t" aria-hidden="true">{text}</span>
    </span>
  )
}

export function useFlip(list: RefObject<HTMLElement>, onClimb?: (moves: number, gains: number[]) => void) {
  const last = useRef(new Map<string, number>())
  const lastX = useRef(new Map<string, number>())
  const order = useRef<string[]>([])
  const scores = useRef(new Map<string, number>())
  const climbed = useRef(onClimb)
  climbed.current = onClimb
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const rows = [...el.children] as HTMLElement[]
    const keyed = rows.filter((r) => r.dataset.key)
    const now = new Map(keyed.map((r) => [r.dataset.key!, r.offsetTop]))
    const nowX = new Map(keyed.map((r) => [r.dataset.key!, r.offsetLeft]))
    const moves = flipDeltas(last.current, now)
    const slides = flipDeltas(lastX.current, nowX)
    last.current = now
    lastX.current = nowX
    const ranked = keyed.map((r) => r.dataset.key!)
    const scored = new Map(rows.filter((r) => r.dataset.key && r.dataset.score).map((r) => [r.dataset.key!, Number(r.dataset.score)]))
    const rose = (key: string) => !scored.has(key) || scored.get(key)! > (scores.current.get(key) ?? Infinity)
    const ranks = rankMoves(order.current, ranked)
    const moved = climbed.current ? ranks : new Map<string, number>()
    const gains = new Map([...moved].filter(([key, n]) => n > 0 && rose(key)))
    const displaced = [...moved.values()].reduce((sum, n) => sum + (n > 0 ? n : 0), 0)
    const paid = [...scored].map(([key, score]) => score - (scores.current.get(key) ?? Infinity)).filter((gain) => gain > 0)
    order.current = ranked
    scores.current = scored
    if (gains.size || paid.length) climbed.current?.(gains.size && Math.max(gains.size, displaced), paid)
    if (reduced()) return
    const stack = climbStack(ranks, ranked)
    const active: { r: HTMLElement; gain: number; sank: boolean }[] = []
    for (const r of rows) {
      const key = r.dataset.key ?? ''
      const dy = moves.get(key) ?? 0
      const dx = slides.get(key) ?? 0
      if (!dy && !dx) continue
      r.style.transition = 'none'
      r.style.translate = `${dx}px ${dy}px`
      r.style.zIndex = String(stack.get(key) ?? '')
      delete r.dataset.climb
      delete r.dataset.sink
      active.push({ r, gain: gains.get(key) ?? 0, sank: (ranks.get(key) ?? 0) < 0 })
    }
    if (!active.length) return
    void el.offsetWidth
    for (const { r, gain, sank } of active) {
      r.style.transition = 'translate var(--rank-slide-dur) var(--rate-even)'
      r.style.translate = ''
      if (gain > 0) r.dataset.climb = String(gain)
      if (sank) r.dataset.sink = ''
    }
  })
}

export function useDelta(value: number) {
  const r = useRef({ value, from: value, n: 0 })
  if (value !== r.current.value) r.current = { value, from: r.current.value, n: r.current.n + 1 }
  return { from: r.current.from, up: value >= r.current.from, n: r.current.n }
}

export function ScoreChange({ score, class: cls = '', delta = false }: { score: number; class?: string; delta?: boolean }) {
  const d = useDelta(score)
  return (
    <span
      key={d.n}
      class={d.n ? `${cls} fx-flash fx-flash--tint` : cls}
      style={d.n ? { '--fx-color': d.up ? 'var(--brass)' : 'var(--tally)' } : undefined}
    >
      <CountUp from={d.from} to={score} />
      {delta && d.n > 0 && (
        <span class={d.up ? 'fx-delta' : 'fx-delta is-down'} aria-hidden="true">
          {d.up ? '+' : '−'}{Math.abs(score - d.from)}
        </span>
      )}
    </span>
  )
}
