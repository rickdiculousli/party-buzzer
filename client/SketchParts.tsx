import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { MAX_STROKE_POINTS, quantizePoint, type InkPoint, type InkStrokeView } from '../shared/protocol.ts'
import { DRAFT_MS, FORCE_MS, draftClear, draftStroke, draftUndo, liveDraft, strokePath, type InkDraft } from './ink.ts'
import { HoldButton, PenIcon } from './InkParts.tsx'
import { CHAT_SLIDE_MS, FEW_UP_TO, LAST_SECONDS, MISS_GAP_MS, chatSlideMs, chatStarts, fmtTime, ordinal, plateStep, pushChat, secondsLeft, whoLine, wipeCut, wordSpans, sketchCues, type ChatLine, type SketchView } from './sketch.ts'
import { parseTune } from './css-tune.ts'
import { useAudio } from './audio/context.tsx'
import { haptic } from './haptics.ts'
import { CountUp, ScoreChange, reduced, useFlip } from './fx.tsx'
import type { SketchCorrect, SketchEnd, SketchMiss } from '../shared/protocol.ts'
import { JoinCode } from './JoinCode.tsx'
import { placeLabel, rankClass } from './ui.ts'
import { placed } from '../shared/scoring.ts'

const W = 400
const H = 300

export function useSketchStrokes(frame: { matchId: string; strokes?: InkStrokeView[] } | null) {
  const strokes = useRef<InkStrokeView[] | null>(null)
  const match = useRef('')
  if (frame && match.current !== frame.matchId) {
    match.current = frame.matchId
    strokes.current = null
  }
  if (frame?.strokes) strokes.current = frame.strokes
  return strokes.current
}

export function useSketchCues(frame: SketchView | null, who: string | null) {
  const audio = useAudio()
  const prev = useRef<SketchView | null>(null)
  const lastMiss = useRef(0)
  useEffect(() => {
    if (!frame || !who) return
    for (const { cue, ...opts } of sketchCues(prev.current, frame, who)) {
      if (cue === 'sketch-miss') {
        const now = performance.now()
        if (now - lastMiss.current < MISS_GAP_MS) continue
        lastMiss.current = now
      }
      if (cue === 'sketch-right') haptic('award')
      audio.play(cue, opts)
    }
    prev.current = frame
  }, [frame, who, audio])
}

export function Blanks({ text, class: cls = '' }: { text: string; class?: string }) {
  return <p class={`sketch-blanks ${cls}`} style={{ '--chars': text.length }} aria-label={`${text.split('_').length - 1} letters hidden`}>
    {wordSpans(text).map(({ from, chars }) => <span key={from} class="sketch-blanks__word">
      {chars.map((ch, j) => <span key={j} class="sketch-blanks__slot">{ch === '_' ? '' : ch}</span>)}
    </span>)}
  </p>
}

export type SketchRow = { key: string; label: string; color: string; score: number }

export function SketchStandings({ rows, join }: { rows: SketchRow[]; join: boolean }) {
  return <aside class="board__side">
    <div class="board__standings" data-review-id="board:standings">
      <p class="eyebrow">Standings</p>
      <StandingRows rows={rows} />
    </div>
    {join && <JoinCode small />}
  </aside>
}

export function SketchPoints({ rows, lit }: { rows: SketchRow[]; lit: string[] }) {
  const list = useRef<HTMLOListElement>(null)
  useFlip(list)
  const ranked = placed(rows)
  const labels = new Map(ranked.map((r) => [r.key, r.place && r.place <= 3 && r.score > 0 ? ordinal(r.place) : '']))
  const sig = [...labels].join()
  const [shown, setShown] = useState(labels)
  useEffect(() => {
    if (reduced() || !list.current) return setShown(labels)
    const t = setTimeout(() => setShown(labels), parseTune(getComputedStyle(list.current).getPropertyValue('--rank-slide-dur'), 480))
    return () => clearTimeout(t)
  }, [sig])
  const show = reduced() ? labels : shown
  const label = (key: string) => show.get(key) === labels.get(key) || !show.has(key) ? labels.get(key) : ''
  const unplaced = ranked.every((r) => !labels.get(r.key))
  return <div class={`sketch-got sketch-tally is-${plateStep(rows.length)}${unplaced ? ' is-unplaced' : ''}`} data-review-id="sketch:points">
    <p class="eyebrow">Sketch points</p>
    <ol class="sketch-got__list" ref={list}>
      {ranked.map((r) => <li key={r.key} data-key={r.key} class={lit.includes(r.key) ? 'sketch-plate is-lit fx-flash' : 'sketch-plate'}>
        <span class="sketch-plate__place">{label(r.key)}</span>
        <span class="sketch-plate__name sketch-name" style={{ '--id': r.color }}>{r.label}</span>
        <ScoreChange class="sketch-plate__pts readout" score={r.score} />
      </li>)}
    </ol>
  </div>
}

function StandingRows({ rows }: { rows: SketchRow[] }) {
  const list = useRef<HTMLOListElement>(null)
  useFlip(list)
  return <ol class="stack" ref={list} style={{ '--n': rows.length }}>
    {placed(rows).map((r) => (
      <li key={r.key} data-key={r.key} class="row fx-pop" style={{ borderLeftColor: r.color }}>
        <span class={rankClass(r)}>{placeLabel(r)}</span>
        <span class="row__label">{r.label}</span>
        <ScoreChange class="row__score readout" score={r.score} />
      </li>
    ))}
  </ol>
}

const CHAT_MAX = 10
const HOLD_MS = FORCE_MS / 4
const CHAT_GAP = 4

export function SketchChat({ turn, misses, nameOf, colorOf }: {
  turn: string
  misses: SketchMiss[]
  nameOf: (id: string) => string
  colorOf: (id: string) => string
}) {
  const chat = useRef({ turn: '', seen: 0, lines: [] as ChatLine[], leaving: new Map<number, ChatLine>() })
  const [, redraw] = useState(0)
  const list = useRef<HTMLOListElement>(null)
  const places = useRef(new Map<string, number>())
  const changed = useRef(false)
  const settles = useRef(0)
  const wiping = useRef(new Map<HTMLElement, { until: number; done: () => void }>())
  const wipeLoop = useRef(0)
  const wipe = () => {
    if (wipeLoop.current) return
    const frame = () => {
      const t = performance.now()
      for (const [row, { until, done }] of wiping.current) {
        if (t >= until) { done(); continue }
        let next = row.nextElementSibling as HTMLElement | null
        while (next?.classList.contains('is-gone')) next = next.nextElementSibling as HTMLElement | null
        const box = row.getBoundingClientRect()
        const cut = wipeCut(box.top, box.bottom, next ? next.getBoundingClientRect().top : null, CHAT_GAP)
        row.style.clipPath = `inset(0 0 ${cut}px 0)`
      }
      wipeLoop.current = wiping.current.size ? requestAnimationFrame(frame) : 0
    }
    wipeLoop.current = requestAnimationFrame(frame)
  }
  useEffect(() => () => cancelAnimationFrame(wipeLoop.current), [])

  if (chat.current.turn !== turn) {
    chat.current = { turn, seen: 0, lines: [], leaving: new Map() }
    places.current = new Map()
  }
  const incoming: ChatLine[] = misses.filter((m) => m.seq > chat.current.seen)
  if (incoming.length) {
    const { lines, evicted } = pushChat(chat.current.lines, incoming, CHAT_MAX)
    chat.current.lines = lines
    chat.current.seen = Math.max(chat.current.seen, ...incoming.map((l) => l.seq))
    for (const line of evicted) chat.current.leaving.set(line.seq, line)
    changed.current = true
  }
  const shown = [...chat.current.lines, ...chat.current.leaving.values()].sort((a, b) => a.seq - b.seq)

  useLayoutEffect(() => {
    const ol = list.current
    if (!ol || !changed.current) return
    changed.current = false
    const all = [...ol.children] as HTMLElement[]
    const rows = all.filter((row) => !row.classList.contains('is-gone'))
    const now = new Map(rows.map((row) => [row.dataset.key!, ol.offsetTop + row.offsetTop]))
    const before = places.current
    places.current = now
    const moving = !reduced()
    const carriedOf = (row: HTMLElement) => parseFloat(getComputedStyle(row).translate.split(' ')[1] ?? '') || 0
    const at = performance.now()
    const ms = settles.current > at ? chatSlideMs(at, settles.current) : CHAT_SLIDE_MS
    settles.current = at + ms

    const going = all.filter((row) => row.classList.contains('is-gone') && !row.dataset.going)
    for (const row of going) {
      const seq = Number(row.dataset.key)
      const was = before.get(row.dataset.key!)
      const done = () => { wiping.current.delete(row); chat.current.leaving.delete(seq); redraw((n) => n + 1) }
      if (was === undefined || !moving) { done(); continue }
      row.dataset.going = '1'
      const carried = carriedOf(row)
      row.style.top = `${was - ol.offsetTop}px`
      row.style.transition = 'none'
      row.style.translate = `0 ${carried}px`
      void row.offsetWidth
      row.style.transition = `translate ${ms}ms var(--ease)`
      row.style.translate = ''
      wiping.current.set(row, { until: at + ms, done })
    }
    if (going.length && wiping.current.size) wipe()

    if (!moving) return
    const starts = chatStarts(rows.map((row) => ({
      key: row.dataset.key!, before: before.get(row.dataset.key!), now: now.get(row.dataset.key!)!,
      carried: carriedOf(row), height: row.offsetHeight,
    })), CHAT_GAP)
    for (const row of rows) {
      const dy = starts.get(row.dataset.key!)!
      if (!dy) continue
      row.style.transition = 'none'
      row.style.translate = `0 ${dy}px`
      void row.offsetWidth
      row.style.transition = `translate ${ms}ms var(--ease)`
      row.style.translate = ''
    }
  })


  const box = useRef<HTMLDivElement>(null)
  const fit = () => {
    const ol = list.current
    if (!ol) return
    for (const row of ol.children as HTMLCollectionOf<HTMLElement>) {
      if (!row.classList.contains('is-gone')) row.classList.toggle('is-cut', ol.offsetTop + row.offsetTop < 0)
    }
  }
  useLayoutEffect(fit)
  useEffect(() => {
    const observer = new ResizeObserver(fit)
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  return <div class="sketch-chat" ref={box} aria-live="polite">
    <ol class="sketch-chat__list" ref={list}>
      {shown.map((l) => {
        const gone = chat.current.leaving.has(l.seq)
        return <li key={l.seq} data-key={l.seq} class={`sketch-chat__line${gone ? ' is-gone' : ''}`}><span class="sketch-name" style={{ '--id': colorOf(l.player) }}>{nameOf(l.player)}</span> {l.text}</li>
      })}
    </ol>
  </div>
}

export function SketchGot({ correct, guessers, nameOf, colorOf, payout }: {
  correct: SketchCorrect[]
  guessers: string[]
  nameOf: (id: string) => string
  colorOf: (id: string) => string
  payout?: { drawer: string; points: number; end: SketchEnd | null }
}) {
  const got = new Set(correct.map((c) => c.player))
  const open = guessers.filter((id) => !got.has(id))
  const few = !payout && open.length > 0 && open.length <= FEW_UP_TO
  const rest = few ? null : !payout ? whoLine(open.map(nameOf), 'still guessing') : payout.end === 'timeup' ? whoLine(open.map(nameOf), 'missed') : null
  const paid = !!payout && payout.points > 0
  const step = plateStep(correct.length + (paid ? 1 : 0) + (few || rest ? 1 : 0))
  return <div class={`sketch-got is-${step}`} data-review-id="sketch:got">
    <p class="eyebrow">{!payout ? `Got it · ${correct.length} of ${guessers.length}` : paid || correct.length ? 'Points this turn' : 'No points this turn'}</p>
    <ol class="sketch-got__list">
      {correct.map((c, i) => <li key={c.player} class="sketch-plate fx-rubber-stamp">
        <span class="sketch-plate__place">{ordinal(i + 1)}</span>
        <span class="sketch-plate__name sketch-name" style={{ '--id': colorOf(c.player) }}>{nameOf(c.player)}</span>
        <span class="sketch-plate__ms readout readout--ms">{fmtTime(c.ms)}</span>
        <span class="sketch-plate__pts readout">+{c.points}</span>
      </li>)}
      {paid && <li key="drawer" class="sketch-plate is-drawer fx-rubber-stamp">
        <span class="sketch-plate__place"><PenIcon /></span>
        <span class="sketch-plate__name sketch-name" style={{ '--id': colorOf(payout.drawer) }}>{nameOf(payout.drawer)}</span>
        <span class="sketch-plate__ms">drew</span>
        <span class="sketch-plate__pts readout">+{payout!.points}</span>
      </li>}
      {few && <li key="rest" class="sketch-plate is-rest is-few" style={{ '--chars': open.map(nameOf).join(' · ').length + 13 }}>
        {open.map((id, i) => [i ? ' · ' : null, <span key={id} class="sketch-name" style={{ '--id': colorOf(id) }}>{nameOf(id)}</span>])}
        <span class="sketch-plate__verb"> still guessing</span>
      </li>}
      {rest && <li key="rest" class={payout ? 'sketch-plate is-rest is-missed' : 'sketch-plate is-rest'} style={{ '--chars': rest.length }}>{rest}</li>}
    </ol>
  </div>
}

export function SketchClock({ endsAt, serverTime, live }: { endsAt: number; serverTime: number; live: boolean }) {
  const left = secondsLeft(endsAt, serverTime)
  const last = live && left >= 1 && left <= LAST_SECONDS ? left : undefined
  return <p class="sketch-clock readout" data-left={last} aria-label={live ? `${left} seconds` : undefined} data-review-id="sketch:clock">
    {live && <span key={last ?? 'calm'} class="sketch-clock__n">{left}</span>}
  </p>
}

export function useKeyboardLift(ref: { current: HTMLElement | null }) {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const place = () => {
      const el = ref.current
      if (window.scrollY) window.scrollTo(0, 0)
      if (!el) return
      const drawn = parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '') || 0
      const bottom = el.getBoundingClientRect().bottom - drawn
      const lift = Math.max(0, bottom - (vv.offsetTop + vv.height) + 8)
      el.style.translate = lift ? `0 ${-lift}px` : ''
    }
    vv.addEventListener('resize', place)
    vv.addEventListener('scroll', place)
    return () => {
      vv.removeEventListener('resize', place)
      vv.removeEventListener('scroll', place)
    }
  }, [ref])
}

export function focusInPlace(event: TouchEvent) {
  const field = event.currentTarget as HTMLInputElement
  if (document.activeElement === field) return
  event.preventDefault()
  field.focus({ preventScroll: true })
}

export function SketchInk({ strokes, live, class: cls = '' }: { strokes: InkStrokeView[]; live: InkPoint[] | null; class?: string }) {
  return <svg class={`sketch-ink ${cls}`} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
    <g class="sketch-ink__art">
      {strokes.map((stroke, i) => <path key={i} d={strokePath(stroke.points, W, H)} class="ink-stroke" />)}
      {live && <path d={strokePath(live, W, H)} class="ink-stroke is-live" />}
    </g>
  </svg>
}

export function SketchCanvas({ strokes, author, processed, send, onPass, children }: {
  strokes: InkStrokeView[]
  author: string
  processed: number
  send: (input: { kind: 'ink'; points: InkPoint[] } | { kind: 'stroke'; points: InkPoint[] } | { kind: 'undo' } | { kind: 'clear' }) => void
  onPass: () => void
  children?: ComponentChildren
}) {
  const svg = useRef<SVGSVGElement>(null)
  const points = useRef<InkPoint[] | null>(null)
  const draft = useRef<InkDraft | null>(null)
  const lastSent = useRef(0)
  const [, redraw] = useState(0)
  draft.current = liveDraft(draft.current, processed, performance.now())
  const shown = draft.current?.strokes ?? strokes
  const server = { processed, strokes }

  const at = (event: PointerEvent): InkPoint => {
    const matrix = svg.current?.getScreenCTM()
    if (!matrix) return quantizePoint(0, 0)
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return quantizePoint(point.x / W, point.y / H)
  }
  const commit = (next: InkDraft, input: { kind: 'stroke'; points: InkPoint[] } | { kind: 'undo' } | { kind: 'clear' }) => {
    draft.current = next
    send(input)
    setTimeout(() => redraw((n) => n + 1), DRAFT_MS)
    redraw((n) => n + 1)
  }
  const finish = () => {
    const stroke = points.current?.slice(0, MAX_STROKE_POINTS)
    points.current = null
    if (stroke?.length) commit(draftStroke(draft.current, server, { points: stroke, author }, performance.now()), { kind: 'stroke', points: stroke })
    else redraw((n) => n + 1)
  }
  return <>
    <div
      class="sketch-stage sketch-canvas-area"
      onPointerDown={(event) => {
        ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
        haptic('pick')
        points.current = [at(event)]
        redraw((n) => n + 1)
      }}
      onPointerMove={(event) => {
        if (!points.current) return
        points.current.push(at(event))
        const moved = performance.now()
        if (moved - lastSent.current >= 50) {
          lastSent.current = moved
          send({ kind: 'ink', points: points.current.slice(0, MAX_STROKE_POINTS) })
        }
        redraw((n) => n + 1)
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <svg ref={svg} class="sketch-canvas" viewBox={`0 0 ${W} ${H}`}>
        {shown.map((stroke, i) => <path key={i} d={strokePath(stroke.points, W, H)} class="ink-stroke" />)}
        {points.current && <path d={strokePath(points.current, W, H)} class="ink-stroke is-live" />}
      </svg>
    </div>
    <aside class="sketch-side">
      {children}
      <div class="sketch-tools">
        <HoldButton label="Hold to clear" ms={HOLD_MS} disabled={!shown.length} onHeld={() => commit(draftClear(draft.current, server, performance.now()), { kind: 'clear' })} />
        <HoldButton label="Hold to pass" ms={HOLD_MS} onHeld={onPass} />
      </div>
      <button class="btn sketch-undo" disabled={!shown.length} onClick={() => commit(draftUndo(draft.current, server, performance.now()), { kind: 'undo' })}>Undo</button>
    </aside>
  </>
}

const NAMED_PIPS = 6
const URGENT_FROM = 5

export function PhoneClock({ endsAt, now }: { endsAt: number; now: number }) {
  const left = secondsLeft(endsAt, now)
  return <p class={left > 0 && left <= URGENT_FROM ? 'sketch-timer is-urgent' : 'sketch-timer'} aria-label={`${left} seconds left`}>
    <span class="sketch-timer__n">{left}</span>
    <span class="sketch-timer__unit" aria-hidden="true">sec</span>
  </p>
}

export function GotPips({ guessers, correct, nameOf, colorOf }: {
  guessers: string[]
  correct: { player: string }[]
  nameOf: (id: string) => string
  colorOf: (id: string) => string
}) {
  const got = new Set(correct.map((c) => c.player))
  const lit = useRef<Set<string> | null>(null)
  lit.current ??= new Set(got)
  const named = guessers.length <= NAMED_PIPS
  return <div class="sketch-pips">
    <p class="eyebrow sketch-pips__label">Got it · <span class="sketch-pips__count">{got.size}</span> of {guessers.length}</p>
    <ol class={named ? 'sketch-pips__row is-named' : 'sketch-pips__row'}>
      {guessers.map((id) => <li key={id} aria-label={nameOf(id)} style={{ '--id': colorOf(id) }}
        class={got.has(id) ? (lit.current!.has(id) ? 'sketch-pip is-got' : 'sketch-pip is-got fx-pop') : 'sketch-pip'}>
        {named && nameOf(id)}
      </li>)}
    </ol>
  </div>
}

function Said({ miss, nameOf, colorOf, class: cls = '' }: { miss: SketchMiss; nameOf: (id: string) => string; colorOf: (id: string) => string; class?: string }) {
  return <span class={`sketch-said ${cls}`}>
    <span class="sketch-name" style={{ '--id': colorOf(miss.player) }}>{nameOf(miss.player)}</span> {miss.text}
  </span>
}

export function MissLine({ miss, nameOf, colorOf }: { miss: SketchMiss | undefined; nameOf: (id: string) => string; colorOf: (id: string) => string }) {
  return <p class="sketch-miss" aria-live="polite">
    {miss
      ? <Said key={miss.seq} miss={miss} nameOf={nameOf} colorOf={colorOf} class="fx-fade" />
      : <span class="sketch-said is-none">No wrong guesses yet</span>}
  </p>
}

export function MissFeed({ misses, nameOf, colorOf }: { misses: SketchMiss[]; nameOf: (id: string) => string; colorOf: (id: string) => string }) {
  const list = useRef<HTMLOListElement>(null)
  useFlip(list)
  return <ol class="sketch-feed" ref={list} aria-live="polite">
    {misses.map((m) => <li key={m.seq} data-key={String(m.seq)} class="fx-fade"><Said miss={m} nameOf={nameOf} colorOf={colorOf} /></li>)}
  </ol>
}

export function RightGuess({ points, place, ms }: { points: number; place: number; ms: number }) {
  return <div class="sketch-right">
    <p class="sketch-right__points fx-pop">+<CountUp to={points} /></p>
    <p class="sketch-right__sub">{ordinal(place)} · <span class="readout readout--ms">{fmtTime(ms)}</span></p>
  </div>
}

export function GuessForm({ onGuess, tried, close, missed }: {
  onGuess: (text: string) => void
  tried: SketchMiss[]
  close: string | null
  missed: number
}) {
  const [text, setText] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const shook = useRef(missed)
  useKeyboardLift(form)
  useLayoutEffect(() => {
    const el = field.current
    if (missed === shook.current || !el) return
    shook.current = missed
    haptic('refuse')
    el.classList.remove('fx-shake')
    void el.offsetWidth
    el.classList.add('fx-shake')
  }, [missed])
  return <form class="sketch-guess" ref={form} onSubmit={(event) => {
    event.preventDefault()
    if (!text.trim()) return
    onGuess(text)
    setText('')
    field.current?.focus({ preventScroll: true })
  }}>
    <input ref={field} class="input sketch-guess__field" value={text} maxLength={40} placeholder="Your guess"
      aria-label="Your guess" autocomplete="off" autocapitalize="off" enterkeyhint="send" onTouchEnd={focusInPlace}
      onAnimationEnd={(event) => (event.currentTarget as HTMLElement).classList.remove('fx-shake')}
      onInput={(event) => setText((event.currentTarget as HTMLInputElement).value)} />
    <button class="btn btn--primary sketch-guess__send" type="submit" disabled={!text.trim()}
      onPointerDown={(event) => event.preventDefault()}>Send</button>
    <p class="sketch-guess__tried" aria-live="polite">
      {close !== null
        ? <span class="sketch-guess__close fx-pop">{close ? `So close: ${close}` : 'So close'}</span>
        : tried.map((m) => <span key={m.seq} class="chip fx-nudge">{m.text}</span>)}
    </p>
  </form>
}
