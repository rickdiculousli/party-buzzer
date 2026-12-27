import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Card, PokerShared } from '../shared/protocol.ts'
import { pokerClockCue, pokerCues, pokerMoment, type PokerMoment, type PokerView } from './poker.ts'
import { useSecondsLeft } from './useSocket.ts'
import type { Cue } from '../shared/choreography.ts'
import { useAudio } from './audio/context.tsx'
import { createCoreCatalog } from './audio/catalog.ts'
import { chipStack, soundPlan, simplifyFrames, type PieceSound, topShades, type Frame, type Pose } from './toss.ts'

const PIP: Record<string, string> = {
  h: 'M50 90C22 68 5 51 5 32C5 17 16 7 30 7c9 0 16 5 20 13c4-8 11-13 20-13c14 0 25 10 25 25c0 19-17 36-45 58z',
  d: 'M50 4Q68 29 90 50Q68 71 50 96Q32 71 10 50Q32 29 50 4z',
  s: 'M50 5C61 24 95 40 95 62c0 14-11 22-23 22c-9 0-15-4-18-10c1 10 5 18 13 22H33c8-4 12-12 13-22c-3 6-9 10-18 10C16 84 5 76 5 62C5 40 39 24 50 5z',
  c: 'M50 8a19 19 0 0 1 16 29a19 19 0 1 1-10 34c1 10 5 18 12 23H32c7-5 11-13 12-23a19 19 0 1 1-10-34A19 19 0 0 1 50 8z',
}
const RANK: Record<string, string> = { T: '10' }
const COURT = new Set(['J', 'Q', 'K'])
const SUIT_NAME: Record<string, string> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }

export function cardName(card: string) { return `${RANK[card[0]] ?? card[0]} of ${SUIT_NAME[card[1]]}` }

export function SuitPip({ suit, class: cls = '' }: { suit: string; class?: string }) {
  return <svg class={`poker-pip ${cls}`} viewBox="0 0 100 100" aria-hidden="true"><path d={PIP[suit]} /></svg>
}

function CourtPortrait({ rank }: { rank: string }) {
  const jack = rank === 'J'
  const queen = rank === 'Q'
  return <svg class="poker-card__court" viewBox="0 0 60 104" aria-hidden="true">
    {[false, true].map((turned) => <g key={String(turned)} transform={turned ? 'rotate(180 30 52)' : undefined}>
      <path fill="currentColor" d="M9 51V46Q10 41 23 37V30H36V37Q49 41 51 46V51Z" />
      <path fill="currentColor" d={queen
        ? 'M19 20Q19 11 29 11Q40 11 40 21L38 31L26 30V35Q26 43 17 43Q8 43 8 34Q11 39 16 37Q19 36 18 31Z'
        : 'M20 19Q20 12 30 12Q40 12 40 21V30Q35 36 25 32L20 29Z'} />
      <path class="poker-card__paper" d="M27 19H38V23L43 27L38 29V33Q33 37 28 32L25 28V23Z" />
      <path fill="currentColor" d={jack
        ? 'M18 17Q17 7 31 8L39 15L43 18H18Z'
        : queen
          ? 'M20 17L20 12Q24 15 27 12L30 8L33 12Q36 15 40 12L39 17Z'
          : 'M20 16L18 5L25 10L30 3L35 10L42 5L39 16Z'} />
      {jack && <path fill="currentColor" d="M20 12Q10 11 12 2Q21 3 23 10Z" />}
      {!jack && <path class="poker-card__paper-line" d={queen ? 'M23 15H36' : 'M23 13H36'} />}
      {queen
        ? <>
            <path class="poker-card__paper-line" d="M22 22V34Q22 40 16 40Q12 40 11 37" />
            <circle class="poker-card__paper" cx="26" cy="30" r="1.6" />
          </>
        : <path fill="currentColor" d={jack ? 'M25 19L28 19L26 26L23 25Z' : 'M26 29Q32 34 38 31L36 39L29 36Z'} />}
      <path class="poker-card__ink-line" d="M35 23H37M37 30H39" />
      <path class="poker-card__paper-line" d="M23 38L38 51M36 38L30 43M17 44V51M44 44V51" />
    </g>)}
    <path class="poker-card__ink-line" d="M9 52H51" />
  </svg>
}

export function PlayingCard({ card, up, hinge, peek, glow, class: cls = '' }: { card: Card | null; up: boolean; hinge?: number; peek?: boolean; glow?: string; class?: string }) {
  const suit = card?.[1] ?? 's'
  const rank = card ? RANK[card[0]] ?? card[0] : ''
  const red = suit === 'h' || suit === 'd'
  const showing = up && !!card
  const style = hinge === undefined && !glow
    ? undefined
    : { ...(hinge === undefined ? {} : { '--hinge': hinge }), ...(glow ? { '--card-glow': glow } : {}) }
  return <span
    class={`poker-card ${showing ? 'poker-card--up' : ''} ${hinge === undefined ? '' : 'poker-card--hinged'} ${cls}`}
    style={style}
    role="img"
    aria-label={showing ? cardName(card!) : 'face-down card'}
    data-overlap
  >
    <span class="poker-card__shadow poker-card__shadow--contact" aria-hidden="true" />
    <span class="poker-card__shadow poker-card__shadow--ambient" aria-hidden="true" />
    <span class="poker-card__shadow poker-card__shadow--air" aria-hidden="true" />
    <span class="poker-card__turn">
      <span class={`poker-card__face ${red ? 'poker-card__face--red' : ''}`}>
        <span class="poker-card__glow" aria-hidden="true" />
        {card && <>
          <span class="poker-card__index"><span class="poker-card__rank">{rank}</span><SuitPip suit={suit} /></span>
          <span class="poker-card__index poker-card__index--foot"><span class="poker-card__rank">{rank}</span><SuitPip suit={suit} /></span>
          {peek && <>
            <span class="poker-card__index poker-card__index--right"><span class="poker-card__rank">{rank}</span><SuitPip suit={suit} /></span>
            <span class="poker-card__index poker-card__index--foot-left"><span class="poker-card__rank">{rank}</span><SuitPip suit={suit} /></span>
          </>}
          {COURT.has(card[0])
            ? <CourtPortrait rank={rank} />
            : <SuitPip suit={suit} class={card[0] === 'A' ? 'poker-card__ace' : 'poker-card__centre'} />}
        </>}
        <span class="poker-card__shade" />
      </span>
      <span class="poker-card__back"><span class="poker-card__lattice" /><span class="poker-card__shade" /></span>
    </span>
  </span>
}

export function ChipStack({ amount = 0, chips = chipStack(amount), held = 0, pending = 0, part, shades = [], class: cls = '' }: {
  amount?: number; chips?: number[]; held?: number; pending?: number; part?: 'shade' | 'chips'; shades?: { x: number; y: number; dx: number; dy: number }[]; class?: string
}) {
  const standing = chips.length - pending
  if (!chips.length) return null
  const shaded = !held && standing > 0 && part !== 'chips'
  return <span class={`poker-stack ${shaded ? '' : 'poker-stack--unshaded'} ${cls}`} style={{ '--n': chips.length, '--standing': Math.max(1, standing) }} aria-hidden="true">
    {part !== 'shade' && chips.map((value, i) => i < held || i >= standing ? null : <span key={i} class={`poker-chip poker-chip--${value}`} style={{ '--i': i }}>
      {i === standing - 1 && shades.length > 0 && <span class="poker-chip__shades">
        {shades.map(({ x, y, dx, dy }, k) => <span key={k} class="poker-chip__shade" style={{
          '--len': `${Math.hypot(dx, dy)}px`,
          transform: `translate(${x}px, ${y}px) rotate(${Math.atan2(dy, dx)}rad)`,
        }} />)}
      </span>}
    </span>)}
  </span>
}

export function Corral({ stacks, at, lamp, chipW }: {
  stacks: { x: number; y: number; chips: number[]; pending?: number }[]; at: { x: number; y: number }; lamp: { x: number; y: number }; chipW: number
}) {
  const signature = stacks.map((s) => `${s.x}:${s.y}:${s.chips.length}:${s.pending ?? 0}`).join('|')
  const { shades, order } = useMemo(() => ({
    shades: topShades(stacks.map((stack) => ({ x: at.x + stack.x, y: at.y + stack.y, n: stack.chips.length - (stack.pending ?? 0) })), lamp, chipW),
    order: [...stacks.keys()].sort((a, b) => stacks[a].y - stacks[b].y),
  }), [signature, at.x, at.y, lamp.x, lamp.y, chipW])
  return <span class="poker-corral">
    {(['shade', 'chips'] as const).map((part) => order.map((k) =>
      <span key={`${k}-${part}`} class="poker-corral__stack" style={{ transform: `translate(${stacks[k].x}px, ${stacks[k].y}px) translate(-50%, -50%)` }}>
        <ChipStack chips={stacks[k].chips} pending={stacks[k].pending} part={part} shades={shades[k]} />
      </span>))}
  </span>
}

export function DealerPuck({ rest }: { rest?: boolean }) {
  return <span class={`poker-puck ${rest ? 'poker-puck--rest' : ''}`} role="img" aria-label="dealer button"><span class="poker-puck__word">Dealer</span></span>
}

export function FeltMark({ text, class: cls = '' }: { text: string; class?: string }) {
  return <span class={`felt-mark ${cls}`}>
    <span class="felt-mark__press" aria-hidden="true">{text}</span>
    <span class="felt-mark__ink">{text}</span>
  </span>
}

export function FeltArc({ text, bow, bend = 80, class: cls = '' }: { text: string; bow: 'up' | 'down'; bend?: number; class?: string }) {
  const id = useRef(`arc-${Math.random().toString(36).slice(2)}`).current
  const d = bow === 'up' ? `M24 ${bend - 2} Q200 -2 376 ${bend - 2}` : `M24 10 Q200 ${10 + bend} 376 10`
  return <svg class={`felt-arc ${cls}`} viewBox={`0 0 400 ${bend + 8}`} {...(text ? { role: 'img', 'aria-label': text } : { 'aria-hidden': 'true' })}>
    <PaintPile id={`${id}-pile`} />
    <path id={id} d={d} fill="none" />
    <text class="felt-arc__press"><textPath href={`#${id}`} startOffset="50%" text-anchor="middle">{text}</textPath></text>
    <text class="felt-arc__ink" filter={`url(#${id}-pile)`}><textPath href={`#${id}`} startOffset="50%" text-anchor="middle">{text}</textPath></text>
  </svg>
}

export function PaintPile({ id }: { id: string }) {
  return <defs>
    <filter id={id} x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.9 1.6" numOctaves="3" seed="7" result="noise" />
      <feColorMatrix in="noise" values=".95 .95 .95 0 -.9  .95 .95 .95 0 -.9  .95 .95 .95 0 -.9  0 0 0 0 1" result="fibres" />
      <feBlend in="SourceGraphic" in2="fibres" mode="overlay" result="paint" />
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="11" result="grain" />
      <feColorMatrix in="grain" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .6 0" result="specks" />
      <feComposite in="specks" in2="paint" operator="over" result="cloth" />
      <feComposite in="cloth" in2="SourceGraphic" operator="in" />
    </filter>
  </defs>
}

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
export type { PieceSound }

const catalog = createCoreCatalog()
export const fitFlight = (cue: Cue, airMs: number, durationMs?: number) => {
  const dur = durationMs ?? catalog.get(cue)?.durationMs ?? 0
  return dur > 0 && airMs > 0 ? Math.min(1.2, Math.max(0.85, dur / airMs)) : 1
}
const transformOf = (p: Pose, lift = 0) => `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${p.rot}deg) scale(${1 + lift})`

export function Piece({ pose, frames, delay = 0, done, sound, hiddenFirst, class: cls = '', children }: {
  pose: Pose; frames?: Frame[] | null; delay?: number; done?: () => void; sound?: PieceSound; hiddenFirst?: boolean; class?: string; children: ComponentChildren
}) {
  const audio = useAudio()
  const el = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = el.current
    if (!node || !frames?.length || reducedMotion()) { done?.(); return }
    const samples = simplifyFrames(frames)
    const total = frames[frames.length - 1].t || 1
    const timing = { duration: total, delay, fill: 'backwards' as const, easing: 'linear' }
    const runs: Animation[] = []
    let zRaf = 0
    const launch = (target: Element, keyframes: Keyframe[]) => {
      const run = target.animate(keyframes, timing)
      runs.push(run)
      return run
    }
    const light = getComputedStyle(node)
    const number = (style: CSSStyleDeclaration, name: string, fallback: number) => {
      const value = parseFloat(style.getPropertyValue(name))
      return Number.isFinite(value) ? value : fallback
    }
    const lampX = parseFloat(light.getPropertyValue('--lamp-x'))
    const lampY = parseFloat(light.getPropertyValue('--lamp-y'))
    const reach = number(light, '--lamp-reach', 1000)
    const cards = [...node.querySelectorAll<HTMLElement>('.poker-card')].map((card) => {
      const style = getComputedStyle(card)
      return {
        card,
        width: card.offsetWidth,
        rest: number(style, '--card-shadow-rest', 0.055),
        drop: number(style, '--card-shadow-drop', 0.12),
        contact: number(style, '--card-shadow-contact', 0.45),
        ambient: number(style, '--card-shadow-ambient', 0.12),
        dark: number(style, '--card-shadow-dark', 0.18),
        spread: number(style, '--card-shadow-spread', 0.08),
        shade: number(style, '--card-turn-shade', 0.5),
        hinge: number(style, '--hinge', 0.5),
      }
    })
    node.dataset.moving = ''
    const run = launch(node, samples.map((f) => ({ transform: transformOf(f, f.lift), offset: f.t / total })))
    if (hiddenFirst && delay > 0) runs.push(node.animate({ opacity: [0, 0] }, { duration: delay }))
    const levels = frames.filter((f, i) => f.z !== undefined && (i === 0 || f.z !== frames[i - 1].z))
    if (levels.length) {
      let curZ = levels[0].z!
      node.style.zIndex = String(curZ)
      if (levels.length > 1) {
        const syncZ = () => {
          const at = Number(run.currentTime ?? 0) - delay
          let want = levels[0].z!
          for (const f of levels) if (at >= f.t) want = f.z!
          if (want !== curZ) {
            curZ = want
            node.style.zIndex = String(want)
          }
          if (run.playState !== 'finished' && run.playState !== 'idle') zRaf = requestAnimationFrame(syncZ)
        }
        zRaf = requestAnimationFrame(syncZ)
      }
    }
    for (const { card, width, rest, drop, contact, ambient, dark, spread, shade, hinge } of cards) {
      const geometry = samples.map((f) => {
        const dx = Number.isFinite(lampX) ? f.x - lampX : 0
        const dy = Number.isFinite(lampY) ? f.y - lampY : 1000
        const dist = Math.max(1, Math.hypot(dx, dy))
        const a = f.rot * Math.PI / 180
        const height = Math.max(0, f.lift) * 20
        const fall = width * Math.min(1.2, dist / reach) * (rest + drop * height)
        const projected = Math.cos((f.turn ?? 0) * Math.PI / 180)
        return { offset: f.t / total, height, projected: Math.max(0.08, Math.abs(projected)), hingeShift: (hinge - 0.5) * width * (1 - projected),
          x: (dx * Math.cos(a) + dy * Math.sin(a)) / dist * fall,
          y: (dy * Math.cos(a) - dx * Math.sin(a)) / dist * fall }
      })
      for (const [kind, distance, opacity] of [['contact', 1, contact], ['ambient', 2, ambient], ['air', 2, ambient + dark]] as const) {
        const shadow = card.querySelector(`.poker-card__shadow--${kind}`)!
        launch(shadow, geometry.map((g) => ({ offset: g.offset,
          transform: `translate(${g.x * distance + g.hingeShift}px, ${g.y * distance}px) scale(${g.projected * (1 + spread * g.height)}, ${1 + spread * g.height})`,
          opacity: kind === 'air' ? opacity * Math.min(1, g.height) : opacity * (1 - Math.min(1, g.height) * (kind === 'contact' ? 0.6 : 1)),
        })))
      }
      if (frames.some((f) => f.turn !== undefined)) {
        launch(card.querySelector('.poker-card__turn')!, samples.map((f) => ({ transform: `rotateY(${f.turn ?? 0}deg)`, offset: f.t / total })))
        for (const overlay of card.querySelectorAll('.poker-card__shade')) launch(overlay,
          samples.map((f) => ({ opacity: Math.abs(Math.sin((f.turn ?? 0) * Math.PI / 180)) * shade, offset: f.t / total })))
      }
    }
    const stops: (() => void)[] = []
    if (sound) for (const hit of soundPlan(sound, frames))
      stops.push(audio.play(hit.cue, { offsetMs: delay + hit.at, rateScale: hit.airMs ? fitFlight(hit.cue, hit.airMs, audio.durationMs(hit.cue)) : 1 }))
    run.onfinish = () => {
      cancelAnimationFrame(zRaf)
      delete node.dataset.moving
      if (levels.length) node.style.zIndex = String(levels.at(-1)!.z!)
      done?.()
    }
    return () => {
      cancelAnimationFrame(zRaf)
      delete node.dataset.moving
      for (const stop of stops) stop()
      for (const animation of runs) animation.cancel()
    }
  }, [])
  const z = frames?.[frames.length - 1]?.z
  return <div ref={el} class={`poker-piece ${cls}`} style={{ transform: transformOf(pose), '--piece-x': pose.x, '--piece-y': pose.y, '--piece-rot': pose.rot, zIndex: z }}>{children}</div>
}

export function useSize<T extends HTMLElement>(): [(node: T | null) => void, { w: number; h: number }] {
  const [node, setNode] = useState<T | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    if (!node) return
    const measure = () => {
      const w = node.clientWidth, h = node.clientHeight
      setSize((before) => before.w === w && before.h === h ? before : { w, h })
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(node)
    return () => watch.disconnect()
  }, [node])
  return [setNode, size]
}

export function usePokerCues(frame: PokerView | null, who: string | null) {
  const audio = useAudio()
  const prev = useRef<PokerView | null>(null)
  const later = useRef<(() => void)[]>([])
  useEffect(() => () => { later.current.forEach((stop) => stop()); later.current = [] }, [frame?.matchId])
  useEffect(() => {
    if (!frame || !who) return
    for (const { cue, offsetMs } of pokerCues(prev.current, frame, who)) {
      const stop = audio.play(cue, { offsetMs })
      if (offsetMs) later.current.push(stop)
    }
    prev.current = frame
  }, [frame, who, audio])
}

export function Chips({ amount, from = amount, ms = 500 }: { amount: number; from?: number; ms?: number }) {
  const shown = useRef(from)
  const [n, setN] = useState(from)
  useEffect(() => {
    const from = shown.current
    if (amount <= from || reducedMotion()) { shown.current = amount; setN(amount); return }
    const t0 = performance.now()
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms)
      shown.current = Math.round(from + (amount - from) * (1 - (1 - k) ** 3))
      setN(shown.current)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [amount, ms])
  return <span class="fx-count">{n.toLocaleString()}</span>
}

export function useMoment(view: PokerShared | null, now: () => number): PokerMoment | null {
  const [, again] = useState(0)
  const moment = view ? pokerMoment(view, now()) : null
  useEffect(() => {
    if (!moment?.until) return
    const timer = setTimeout(() => again((n) => n + 1), Math.max(0, moment.until - now()) + 20)
    return () => clearTimeout(timer)
  }, [moment?.at, moment?.until])
  return moment
}

export function ShotRing({ until, total, now, class: cls = '' }: { until: number; total: number; now: () => number; class?: string }) {
  const seconds = useSecondsLeft(until, now)
  const clock = useRef(now)
  clock.current = now
  const arc = useRef<SVGCircleElement>(null)
  const running = useRef<{ run: Animation; until: number; total: number; remaining: number; started: number } | null>(null)
  const left = Math.max(0, until - now())
  const share = Math.min(1, left / total)
  const r = 45
  const around = 2 * Math.PI * r
  useLayoutEffect(() => {
    const remaining = Math.max(0, until - clock.current())
    const before = running.current
    if (before && before.until === until && before.total === total &&
      Math.abs(remaining - (before.remaining - (performance.now() - before.started))) < 60 && !reducedMotion()) return
    before?.run.cancel()
    running.current = null
    if (!remaining || reducedMotion()) return
    const run = arc.current?.animate([{ strokeDashoffset: around * (1 - Math.min(1, remaining / total)) }, { strokeDashoffset: around }],
      { duration: remaining, easing: 'linear', fill: 'forwards' })
    if (run) running.current = { run, until, total, remaining, started: performance.now() }
  })
  useLayoutEffect(() => () => { running.current?.run.cancel(); running.current = null }, [])
  return <svg class={`poker-ring ${seconds > 0 && seconds <= 5 ? 'fx-heartbeat' : ''} ${cls}`} viewBox="0 0 100 100" role="img" aria-label={`${seconds} seconds to act`}>
    <circle class="poker-ring__track" cx="50" cy="50" r={r} />
    <circle ref={arc} class="poker-ring__left" cx="50" cy="50" r={r} transform="rotate(-90 50 50)" style={{ strokeDasharray: around, strokeDashoffset: around * (1 - share) }} />
  </svg>
}

export function SeatClock({ until, total, now, quiet = false, side }: { until: number; total: number; now: () => number; quiet?: boolean; side: 'left' | 'right' }) {
  const audio = useAudio()
  const seconds = useSecondsLeft(until, now)
  const last = !quiet && seconds > 0 && seconds <= 5
  const previous = useRef<{ until: number; seconds: number } | null>(null)
  useEffect(() => {
    const cue = pokerClockCue(previous.current?.until === until ? previous.current.seconds : null, seconds)
    previous.current = { until, seconds }
    if (!quiet && cue) audio.play(cue)
  }, [until, seconds, quiet, audio])
  return <span class={`poker-clock poker-clock--${side} ${last ? 'poker-clock--last' : ''}`}>
    <ShotRing until={until} total={total} now={now} />
    {last && <b class="poker-clock__secs" data-overlap>{seconds}</b>}
  </span>
}

export function LevelClock({ until, now }: { until: number; now: () => number }) {
  const left = useSecondsLeft(until, now)
  return <span class="readout">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
}
