import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { PokerFlick, PokerInput, PokerShared, ReactKind, State } from '../shared/protocol.ts'
import { REACT_LABEL } from '../shared/protocol.ts'
import { mulberry32 } from '../shared/random.ts'
import type { MinigamePlayerProps } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { nextBowSequence } from './bow-control.ts'
import { Chips, FeltArc, FeltMark, PlayingCard, ShotRing, cardName, fitFlight, reducedMotion, useMoment, usePokerCues } from './PokerParts.tsx'
import { classifyGesture, dealTimes, feedLine, lastAction, lie, lostLine, madeCards, oddsShown, peekTip, phonePlate, potInPlay, raiseStops, runoutLeaders, chanceWords, showsRight, stackShown, toAct, GESTURE, HEADS_UP_GLIDE_MS, ODDS_HOLD, PEEK, type OddsSeen, type PhonePlate, type PokerMoment, type Point, type TracePoint } from './poker.ts'
import { contacts, pitch, simplifyFrames } from './toss.ts'
import { useAudio } from './audio/context.tsx'
import { PokerPeekRenderer } from './poker-peek-renderer.ts'
import { bendProfile } from './poker-bend.ts'
import { Lamp } from './PlayerBar.tsx'
import { colorForPlayer, ordinal, playerName } from './ui.ts'
import { useSecondsLeft } from './useSocket.ts'
import { haptic, tick } from './haptics.ts'

const AUTO_NOTE_MS = 2_000
const REACTS = Object.keys(REACT_LABEL) as ReactKind[]
const REST = [0, -24]
const SQUARE = [-3, 3]
const SQUARE_MS = 280
const PICKUP_LIFT = 0.035
const WIN_COUNT_MS = 900
const CLOCK_FOLD_MS = 900
const TURN_LIFT = 4
const TURN_LIFT_MS = 520
function Meters({ ofPot, cost, stack }: { ofPot: number | null; cost: number; stack: number }) {
  const scale = Math.max(1, ofPot ?? 0)
  const share = stack ? Math.min(100, Math.round((cost / stack) * 100)) : 0
  const potText = ofPot === null ? '–' : `${Math.round(ofPot * 100) / 100}×`
  const print = (name: string, value: string) => [false, true].map((inv) =>
    <span key={String(inv)} class={`poker-meter__print ${inv ? 'is-inv' : ''}`} aria-hidden={inv || undefined}>
      <span>{name}</span><b key={value} class="poker-bump">{value}</b>
    </span>)
  return <>
    <div class={`poker-meter ${ofPot === null ? 'is-off' : ''}`}
      style={{ '--fill': ofPot === null ? 0 : Math.min(ofPot, 1) / scale, '--one': 1 / scale, '--cover': ofPot === null ? 0 : Math.min(ofPot, 1) }}>
      <span class={`poker-meter__bar ${(ofPot ?? 0) > 1 ? 'is-over' : ''}`}><i /><i />{print('Pot', potText)}</span>
    </div>
    <div class="poker-meter poker-meter--stack" style={{ '--fill': share / 100, '--cover': share / 100 }}>
      <span class="poker-meter__bar"><i />{print('Stack', `${share}%`)}</span>
    </div>
  </>
}
const STREET_TURN_MS = 1_100
function StreetCard({ card, hand, index, fresh, mark }: { card: string; hand: number; index: number; fresh: boolean; mark: string }) {
  const [up, setUp] = useState(!fresh)
  useEffect(() => {
    if (up) return
    const timer = setTimeout(() => setUp(true), reducedMotion() ? 0 : STREET_TURN_MS)
    return () => clearTimeout(timer)
  }, [])
  return <span class={`poker-phone__slot ${fresh ? 'fx-fade' : ''}`} style={{ gridColumn: index + 1, rotate: `${lie(2, hand, 'b', index)}deg` }}>
    <PlayingCard card={card} up={up} class={mark} />
  </span>
}
type Said = { odds: number; words: string }
const said = (odds: number | undefined | null, cards: number): Said | null => {
  const words = odds === undefined || odds === null ? null : chanceWords(odds, cards)
  return words === null ? null : { odds: odds!, words }
}
const saidLabel = ({ words }: Said) => words === 'Split' ? 'Split pot' : `${words} to win`

function Plate({ plate, odds, stack }: { plate: PhonePlate; odds: Said | null; stack: number }) {
  if (plate.kind === 'out') return <p class="poker-plate poker-plate--out fx-rubber-stamp" role="status">{plate.place ? `Out in ${ordinal(plate.place)}` : 'Out'}</p>
  if (plate.kind === 'win') return <div class="poker-plate poker-plate--win fx-pop" role="status">
    <p class="poker-plate__head"><b class="poker-plate__amount">+{plate.amount.toLocaleString()}</b>{plate.hand && <span> · {plate.hand}</span>}</p>
    <p class="poker-plate__stack">Stack <b class="poker-plate__amount"><Chips from={stack - plate.amount} amount={stack} ms={WIN_COUNT_MS} /></b></p>
  </div>
  return <div class="poker-plate poker-plate--all-in fx-pop" role="status">
    <p class="poker-plate__line"><span>All in</span>{plate.amount > 0 && <b class="poker-plate__amount">{plate.amount.toLocaleString()}</b>}</p>
    {odds !== null && <Chance said={odds} />}
  </div>
}
const Chance = ({ said: s }: { said: Said }) => <p class="poker-plate__odds" aria-label={saidLabel(s)}>
  <span class="poker-plate__win">Win</span><span class="poker-plate__bar" style={{ '--p': s.odds }} /><span class="readout">{s.words}</span>
</p>
function LastSeconds({ until, now }: { until: number; now: () => number }) {
  const seconds = useSecondsLeft(until, now)
  const live = seconds >= 1 && seconds <= 5
  useEffect(() => { if (live) haptic('press') }, [seconds])
  return live ? <p class="poker-phone__seconds readout" aria-hidden="true">{seconds}</p> : null
}
const HOLD_MS = 600
const HOLD_HINT_MS = 1_600
const HOLD_RAMP = [[0, 'refuse'], [HOLD_MS / 3, 'pick'], [(HOLD_MS * 2) / 3, 'press']] as const
function HoldPlaque({ disabled, onHold, onTap }: { disabled: boolean; onHold: () => void; onTap: () => void }) {
  const fill = useRef<HTMLSpanElement>(null)
  const run = useRef<Animation | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const from = useRef<number | null>(null)
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = [] }
  const reset = () => { run.current?.cancel(); run.current = null; fill.current?.style.removeProperty('transform') }
  useEffect(() => { if (disabled) { clear(); from.current = null; reset() } }, [disabled])
  useEffect(() => () => { clear(); reset() }, [])
  const press = () => {
    if (disabled || from.current !== null) return
    from.current = performance.now()
    reset()
    if (reducedMotion()) fill.current!.style.transform = 'scaleX(1)'
    else run.current = fill.current!.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: HOLD_MS, easing: 'linear', fill: 'forwards' })
    timers.current = [...HOLD_RAMP.map(([at, name]) => setTimeout(() => haptic(name), at)), setTimeout(() => { from.current = null; onHold() }, HOLD_MS)]
  }
  const release = () => {
    if (from.current === null) return
    const short = performance.now() - from.current < HOLD_MS / 2
    from.current = null
    clear()
    if (run.current) { run.current.playbackRate = -3; run.current.onfinish = reset } else reset()
    if (short) onTap()
  }
  const key = (e: KeyboardEvent) => e.key === ' ' || e.key === 'Enter'
  return <button class="poker-plaque poker-plaque--hold" disabled={disabled} aria-label="All in, press and hold"
    onPointerDown={(e) => { (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId); press() }}
    onPointerUp={release} onPointerLeave={release} onPointerCancel={release} onBlur={release}
    onKeyDown={(e) => { if (!key(e)) return; e.preventDefault(); if (!e.repeat) press() }}
    onKeyUp={(e) => { if (key(e)) release() }}
    onContextMenu={(e) => e.preventDefault()}>
    <span ref={fill} class="poker-plaque__fill" aria-hidden="true" /><span class="poker-plaque__label">All in</span>
  </button>
}
const LAMP_LOW = 0.7
const SAID_MS = 1_200
function RailView({ state, poker, moment, odds, cards, hand, seenStreet, place }: {
  state: State; poker: PokerShared; moment: PokerMoment; odds: Record<string, number> | null; cards: number; hand: number; seenStreet: number; place: number | null
}) {
  const five = moment.at === 'showdown' ? [] : poker.showdown?.[0]?.five ?? []
  const made = new Set(madeCards(five).made)
  const pot = potInPlay(poker)
  const last = lastAction(poker, moment)
  const chances = moment.at === 'runout' && odds ? Object.fromEntries(Object.entries(odds).filter(([, chance]) => chanceWords(chance, cards) !== null)) : null
  const lead = runoutLeaders(chances, cards)
  const decision = toAct(poker)
  const lastId = last?.id ?? 0
  const [settled, setSettled] = useState<number | null>(null)
  const seen = useRef(false)
  useEffect(() => {
    if (!seen.current) { seen.current = true; setSettled(lastId); return }
    const timer = setTimeout(() => setSettled(lastId), SAID_MS)
    return () => clearTimeout(timer)
  }, [lastId])
  return <div class="poker-watch fx-fade">
    <ul class="poker-watch__seats" style={{ '--cols': Math.min(3, poker.seats.length) }}>
      {poker.seats.map((seat) => {
        const chance = said(chances?.[seat.player], cards)
        return <li key={seat.player} style={{ '--id': colorForPlayer(state, seat.player) }}
          class={`poker-watch__seat ${seat.folded && !seat.busted ? 'is-folded' : ''} ${seat.busted ? 'is-out' : ''} ${poker.actor === seat.player ? 'is-acting' : ''} ${lead.includes(seat.player) ? 'is-lead' : ''}`}>
          <span class="poker-watch__name">{playerName(state, seat.player)}</span>
          {seat.busted ? <span class="poker-watch__place">{seat.place ? ordinal(seat.place) : 'Out'}</span>
            : <span class="poker-watch__stack readout">{stackShown(poker, moment, seat.player).toLocaleString()}</span>}
          {chance && <span class="poker-watch__odds" aria-label={saidLabel(chance)}>
            <span class="poker-plate__bar" style={{ '--p': chance.odds }} /><span class="readout">{chance.words}</span>
          </span>}
        </li>
      })}
    </ul>
    <div class="poker-phone__board">{poker.board.map((card, i) => <StreetCard key={`${hand}-${i}`} card={card} hand={hand} index={i} fresh={i >= seenStreet}
      mark={five.length ? (made.has(card) ? 'poker-card--win' : 'poker-card--dim') : ''} />)}</div>
    <span key={pot} class="poker-bump"><FeltMark text={`Pot ${pot.toLocaleString()}`} class="poker-phone__small" /></span>
    {decision && settled === lastId
      ? <p key={`to-${lastId}`} class="poker-watch__said fx-fade"><span style={{ color: colorForPlayer(state, decision.player) }}>{playerName(state, decision.player)}</span> {decision.words}</p>
      : <p class="poker-watch__said">{last && moment.at !== 'runout' && moment.at !== 'showdown' ? feedLine(last, (id) => playerName(state, id)) : ' '}</p>}
    {place !== null && <p class="poker-plate poker-plate--out poker-plate--set">Out in {ordinal(place)}</p>}
  </div>
}
const FLY_MAX_MS = 600
const FLIP_MS = 420

type Move = { kind: PokerInput['kind'] } & Record<string, unknown>

const held = (x: number, y: number) => `translate(${x}px, ${Math.min(y, 40)}px) rotate(${x / 30}deg)`

function throwPair(node: HTMLElement, x: number, y: number, flick: PokerFlick) {
  const distance = Math.hypot(innerWidth, innerHeight) * 1.2
  const pxPerMs = Math.max(GESTURE.flickSpeed, flick.speed * GESTURE.flickMaxSpeed)
  const ms = Math.min(FLY_MAX_MS, distance / pxPerMs)
  const spin = x / 30 + flick.dx * 120 + (flick.dx < 0 ? -1 : 1) * 25 * flick.speed
  const to = `translate(${x + flick.dx * distance}px, ${Math.min(y, 40) + flick.dy * distance}px) rotate(${spin}deg)`
  return node.animate([{ transform: held(x, y) }, { transform: to }], { duration: ms, easing: 'cubic-bezier(0.3, 0.6, 0.6, 1)', fill: 'forwards' })
}

type CardGeometry = { w: number; h: number; left: number; top: number; cx: number; cy: number; cos: number; sin: number }
function geometryOf(card: HTMLElement, index: number): CardGeometry {
  const box = card.getBoundingClientRect()
  const parent = card.parentElement!.getBoundingClientRect()
  const style = getComputedStyle(card)
  const w = parseFloat(style.width), h = parseFloat(style.height)
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2
  const a = REST[index] * Math.PI / 180
  return { w, h, left: cx - parent.left - w / 2, top: cy - parent.top - h / 2,
    cx, cy, cos: Math.cos(a), sin: Math.sin(a) }
}
const cardPoint = (g: CardGeometry, x: number, y: number): Point => {
  const dx = x - g.cx, dy = y - g.cy
  return { x: dx * g.cos + dy * g.sin + g.w / 2, y: -dx * g.sin + dy * g.cos + g.h / 2 }
}
const screenPoint = (g: CardGeometry, p: Point): Point => {
  const dx = p.x - g.w / 2, dy = p.y - g.h / 2
  return { x: dx * g.cos - dy * g.sin + g.cx, y: dx * g.sin + dy * g.cos + g.cy }
}

function DealtCard({ card, up, turned, squared, index, delay, seed }: {
  card: string; up: boolean; turned: boolean; squared: boolean; index: 0 | 1; delay: number | null; seed: number
}) {
  const audio = useAudio()
  const el = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const node = el.current
    if (!node || delay === null || reducedMotion()) return
    const box = node.getBoundingClientRect()
    const wide = (mulberry32(seed * 7 + 1)() - 0.5) * box.width * 0.8
    const from = { x: innerWidth / 2 - (box.left + box.width / 2) + wide, y: -(box.top + box.height * 1.2) }
    const flight = pitch(from, { x: 0, y: 0, rot: REST[index] }, mulberry32(seed))
    const frames = simplifyFrames(flight)
    const total = frames[frames.length - 1].t
    audio.play('poker-deal', { offsetMs: delay, rateScale: fitFlight('poker-deal', contacts(flight).air, audio.durationMs('poker-deal')) })
    const run = node.animate(
      frames.map((f) => ({ transform: `translate(${f.x}px, ${f.y}px) rotate(${f.rot}deg) scale(${1 + f.lift})`, offset: f.t / total })),
      { duration: total, delay, fill: 'backwards', easing: 'linear' },
    )
    return () => run.cancel()
  }, [])
  return <span ref={el} class="poker-hole__card" style={{ transform: `rotate(${(turned ? -1 : 1) * (squared ? SQUARE : REST)[index]}deg)` }}>
    <PlayingCard card={card} up={up} />
  </span>
}

export function PokerPlayer({ state, playerId, connected, frame, now, send, ack, audio: audioProp }: MinigamePlayerProps) {
  const ctxAudio = useAudio()
  const audio = audioProp ?? ctxAudio
  const session = state.minigame!
  const poker = matchFrame(frame, 'poker', 'player', session.matchId)
  const me = playerId ?? ''
  usePokerCues(poker, playerId)

  const trace = useRef<TracePoint[]>([])
  const onCards = useRef(false)
  const onCorners = useRef(false)
  const lastTap = useRef<number | null>(null)
  const peekTimer = useRef<ReturnType<typeof setTimeout>>()
  const reactSeq = useRef(-1)
  const seenFeed = useRef(0)
  const peel = useRef<{ finger: Point; pull: Point; at: number; dropping: boolean; raf: number; wake: () => void } | null>(null)
  const [thrown, setThrown] = useState<number | null>(null)
  const [retired, setRetired] = useState<number | null>(null)
  const flight = useRef<Animation | null>(null)
  const foldSeq = useRef(-1)
  const hole = useRef<HTMLDivElement>(null)
  const [peekCanvas, setPeekCanvas] = useState<HTMLCanvasElement | null>(null)
  const peekRenderer = useRef<PokerPeekRenderer | null>(null)
  const peekLine = useRef<SVGSVGElement | null>(null)
  const ghost = useRef<HTMLSpanElement | null>(null)
  const placeLine = useCallback(() => {
    const node = hole.current
    const line = peekLine.current
    if (!node || !line) return
    let low = 0
    let w = 0
    node.querySelectorAll<HTMLElement>(':scope > .poker-hole__card').forEach((card, k) => {
      w = card.offsetWidth
      const h = card.offsetHeight
      const a = (REST[k] * Math.PI) / 180
      low = Math.max(low, card.offsetTop + h / 2 + Math.abs((w / 2) * Math.sin(a)) + Math.abs((h / 2) * Math.cos(a)))
    })
    line.style.top = `${node.offsetTop + low - PEEK.line * w}px`
    ghost.current?.style.setProperty('top', line.style.top)
  }, [])
  const lineRef = useCallback((el: SVGSVGElement | null) => { peekLine.current = el; placeLine() }, [placeLine])
  const ghostRef = useCallback((el: HTMLSpanElement | null) => { ghost.current = el; placeLine() }, [placeLine])
  const [peeked, setPeeked] = useState<string | null>(null)
  const [pending, setPending] = useState<number | null>(null)
  useEffect(() => {
    addEventListener('resize', placeLine)
    return () => removeEventListener('resize', placeLine)
  }, [placeLine])
  const [reactRefused, setReactRefused] = useState(0)
  const [sheet, setSheet] = useState(false)
  const [raiseTo, setRaiseTo] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const [lastFold, setLastFold] = useState<{ hand: number; auto: boolean } | null>(null)
  const [clockFold, setClockFold] = useState<number | null>(null)
  useEffect(() => {
    if (clockFold === null) return
    const timer = setTimeout(() => setClockFold(null), CLOCK_FOLD_MS)
    return () => clearTimeout(timer)
  }, [clockFold])
  const streetSeen = useRef<{ hand: number; count: number } | null>(null)
  const noteTimer = useRef<ReturnType<typeof setTimeout>>()
  const [hint, setHint] = useState(0)
  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(0), HOLD_HINT_MS)
    return () => clearTimeout(timer)
  }, [hint])

  const deal = useRef<{ hand: number; dealing: boolean } | null>(null)
  if (poker && deal.current?.hand !== poker.handNo) deal.current = { hand: poker.handNo, dealing: !!deal.current || poker.phase === 'deal' }

  const myTurn = !!poker?.legal
  const hand = poker?.handNo ?? 0
  const moment = useMoment(poker, now)
  const plate = poker && moment ? phonePlate(poker, moment, me) : null
  const plateKey = plate ? (plate.kind === 'out' ? 'out' : `${plate.kind}:${hand}`) : ''
  useEffect(() => { if (plate) haptic(plate.kind === 'win' ? 'award' : plate.kind === 'allIn' ? 'verdict' : 'out') }, [plateKey])
  const streetBase = useRef<{ hand: number; count: number } | null>(null)
  if (poker && streetBase.current?.hand !== hand) streetBase.current = { hand, count: poker.board.length }
  const [landed, setLanded] = useState({ hand: 0, count: 0 })
  const boardCount = poker?.board.length ?? 0
  useEffect(() => {
    const timer = setTimeout(() => setLanded({ hand, count: boardCount }), reducedMotion() ? 0 : boardCount === 3 ? ODDS_HOLD.flopMs : ODDS_HOLD.streetMs)
    return () => clearTimeout(timer)
  }, [hand, boardCount])
  const turned = Math.max(streetBase.current?.count ?? 0, landed.hand === hand ? landed.count : 0)
  const clockUntil = poker?.legal ? poker.actBy : null
  const lamp = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = lamp.current
    if (!node || clockUntil === null || reducedMotion()) return
    const remaining = Math.max(0, clockUntil - now())
    const share = Math.min(1, remaining / (session.options.shotSec * 1000))
    const run = node.animate([{ filter: `opacity(${share})`, transform: `scale(${LAMP_LOW + (1 - LAMP_LOW) * share})` }, { filter: 'opacity(0)', transform: `scale(${LAMP_LOW})` }],
      { duration: remaining, easing: 'linear', fill: 'forwards' })
    return () => run.cancel()
  }, [clockUntil])
  const oddsSeen = useRef<OddsSeen | null>(null)
  const odds = poker ? oddsShown(oddsSeen.current, poker, turned) : null
  if (odds) oddsSeen.current = odds.seen
  const chance = moment?.at === 'runout' ? said(odds?.odds?.[me], turned) : null
  const flying = thrown === hand && retired !== hand
  useEffect(() => { setSheet(false); setNote(null) }, [hand])
  const stopPeel = useCallback(() => {
    clearTimeout(peekTimer.current)
    cancelAnimationFrame(peel.current?.raf ?? 0)
    peel.current = null
    trace.current = []
    hole.current?.classList.remove('poker-hole--gpu-peek', 'poker-hole--peek-fallback')
    hole.current?.setAttribute('aria-label', 'Your cards')
  }, [])
  useEffect(() => {
    addEventListener('resize', stopPeel)
    return () => { removeEventListener('resize', stopPeel); stopPeel(); flight.current?.cancel(); flight.current = null }
  }, [session.matchId, hand, stopPeel])
  useEffect(() => {
    if (ack?.seq === foldSeq.current && ack.status === 'refused') {
      flight.current?.cancel(); flight.current = null; setThrown(null); setRetired(null)
    }
  }, [ack])
  const shown = !!poker?.seats.find((seat) => seat.player === me)?.cards
  const privatePair = poker?.hole?.join(',') ?? ''
  useEffect(() => {
    const canvas = peekCanvas
    if (!canvas || !privatePair || shown) return
    const renderer = PokerPeekRenderer.create(canvas, privatePair.split(','), () => {
      const node = hole.current
      if (node?.classList.contains('poker-hole--gpu-peek')) {
        node.classList.remove('poker-hole--gpu-peek')
        node.classList.add('poker-hole--peek-fallback')
      }
    })
    peekRenderer.current = renderer
    return () => { stopPeel(); renderer?.dispose(); peekRenderer.current = null }
  }, [peekCanvas, session.matchId, privatePair, shown, stopPeel])
  const [faceUp, setFaceUp] = useState(shown)
  const wasShown = useRef(shown)
  useEffect(() => {
    const turning = shown && !wasShown.current
    wasShown.current = shown
    const node = hole.current
    if (!turning || !node || reducedMotion()) return setFaceUp(shown)
    const seat = poker!.seats.findIndex((s) => s.player === me)
    const way = showsRight(poker!.seats, seat, hand) ? -1 : 1
    const half = { duration: FLIP_MS / 2, fill: 'forwards' as const }
    const out = node.animate([{ transform: 'perspective(900px) rotateY(0deg)' }, { transform: `perspective(900px) rotateY(${90 * way}deg) scale(1.04)` }], { ...half, delay: SQUARE_MS, easing: 'ease-in' })
    let back: Animation | null = null
    out.onfinish = () => {
      setFaceUp(true)
      back = node.animate([{ transform: `perspective(900px) rotateY(${-90 * way}deg) scale(1.04)` }, { transform: 'perspective(900px) rotateY(0deg)' }], { duration: FLIP_MS / 2, easing: 'ease-out' })
      out.cancel()
    }
    return () => { out.cancel(); back?.cancel() }
  }, [shown, hand])
  useEffect(() => {
    const cards = [...hole.current?.querySelectorAll<HTMLElement>(':scope > .poker-hole__card') ?? []]
    const flights = cards.flatMap((card) => card.getAnimations())
    if (!flights.length) return
    let live = true
    void Promise.all(flights.map((run) => run.finished)).then(() => {
      if (live) for (const card of cards) card.classList.add('fx-ripple')
    }, () => {})
    return () => { live = false }
  }, [hand])
  useEffect(() => {
    if (!myTurn) return
    haptic('press')
    if (reducedMotion()) return
    const run = hole.current?.animate([{ transform: 'none', '--piece-lift': 0 }, { transform: `translateY(${-TURN_LIFT}%) scale(${1 + TURN_LIFT / 100})`, '--piece-lift': TURN_LIFT / 100, offset: 0.35 }, { transform: 'none', '--piece-lift': 0 }],
      { duration: TURN_LIFT_MS, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' })
    return () => run?.cancel()
  }, [myTurn, hand, poker?.street])
  useEffect(() => { if (!myTurn) setSheet(false); lastTap.current = null }, [myTurn])
  useEffect(() => { if (!poker?.legal) setPending(null) }, [poker?.legal])
  useEffect(() => { if (ack?.seq === pending && ack.status === 'refused') setPending(null) }, [ack])
  useEffect(() => {
    if (ack && ack.seq === reactSeq.current && ack.status === 'refused') { audio.play('poker-nope'); setReactRefused((n) => n + 1) }
  }, [ack, audio])
  useEffect(() => {
    if (!poker) return
    const primed = seenFeed.current > 0
    const fresh = poker.feed.filter((entry) => entry.id > seenFeed.current)
    seenFeed.current = Math.max(seenFeed.current, ...poker.feed.map((entry) => entry.id))
    const fold = poker.feed.findLast((entry) => entry.player === me && entry.kind === 'fold')
    if (fold && fresh.includes(fold)) setLastFold({ hand: poker.handNo, auto: !!fold.auto })
    if (fold?.auto && primed && fresh.includes(fold)) { setClockFold(poker.handNo); haptic('out') }
    if (!fresh.some((entry) => entry.player === me && entry.auto && entry.kind === 'check')) return
    setNote('Auto-checked')
    clearTimeout(noteTimer.current)
    noteTimer.current = setTimeout(() => setNote(null), AUTO_NOTE_MS)
  }, [poker?.feed])
  useEffect(() => () => clearTimeout(noteTimer.current), [])

  const name = <><p class="poker-phone__name" style={{ color: playerId ? colorForPlayer(state, playerId) : undefined }}>{playerName(state, me)}</p><Lamp connected={connected} /></>

  if (session.phase === 'results') {
    const place = session.results?.find((row) => row.playerId === me)?.place
    return <main class="player poker-phone felt felt--phone"><div class="felt__lamp felt__lamp--phone" aria-hidden="true" />
      <header class="poker-phone__top">{name}</header>
      <section class="poker-phone__still">
        <FeltMark text={place ? `${ordinal(place)} place` : 'Game over'} class="poker-phone__big" />
        {place === 1 && <FeltMark text="Takes the table" class="poker-phone__small" />}
      </section>
    </main>
  }
  if (!poker) return <main class="player poker-phone felt felt--phone"><div class="felt__lamp felt__lamp--phone" aria-hidden="true" />
    <header class="poker-phone__top">{name}</header>
    <section class="poker-phone__still">
      <FeltMark text="Shuffling up" class="poker-phone__small" />
    </section>
  </main>

  const input = (value: Move) => {
    const seq = nextBowSequence(localStorage)
    send({ t: 'minigameInput', matchId: session.matchId, seq, input: { ...value, at: now() } as PokerInput })
    return seq
  }
  const mine = poker.seats.find((seat) => seat.player === me)
  const legal = poker.legal
  const actorName = poker.actor ? playerName(state, poker.actor) : null
  const pot = potInPlay(poker)
  const stack = stackShown(poker, moment!, me)
  const reactions = <div key={reactRefused} class={`poker-tokens ${reactRefused ? 'fx-shake' : ''}`}>
    {REACTS.map((kind) => <button key={kind} class="poker-token" onClick={() => { audio.play('poker-react'); reactSeq.current = input({ kind: 'react', react: kind }) }}>{REACT_LABEL[kind]}</button>)}
  </div>
  const top = <header class="poker-phone__top">
    {name}
    <p class="poker-phone__money">
      {mine && <span>Stack <b>{stack.toLocaleString()}</b></span>}
      <span>Pot <b>{pot.toLocaleString()}</b></span>
    </p>
    {legal && poker.actBy && <ShotRing until={poker.actBy} total={session.options.shotSec * 1000} now={now} />}
  </header>

  const inHand = !!poker.hole && !!mine && !mine.folded
  const clocked = lastFold?.hand === poker.handNo && lastFold.auto
  const timedOut = clockFold === poker.handNo
  const railing = (!mine || poker.place !== null || (!inHand && mine.folded)) && !timedOut
  const outLine = !mine ? 'Watching\nyou join the next match' : poker.place === null && !inHand && mine.folded ? `${clocked ? 'Folded by the clock' : 'Folded'}\nnext hand after this one` : null
  if (streetSeen.current?.hand !== poker.handNo) streetSeen.current = { hand: poker.handNo, count: poker.board.length }
  const seenStreet = streetSeen.current.count
  streetSeen.current.count = poker.board.length
  const point = (e: PointerEvent): TracePoint => ({ x: e.clientX, y: e.clientY, t: e.timeStamp })
  const down = (e: PointerEvent) => {
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch {}
    trace.current = [point(e)]
    const dealt = !holeCards().some((card) => card.getAnimations().length)
    onCards.current = dealt && !!(e.target as HTMLElement).closest('.poker-hole')
    clearTimeout(peekTimer.current)
    const line = peekLine.current?.getBoundingClientRect()
    onCorners.current = !shown && dealt && inHand && !!line && e.clientY >= line.top + line.height / 2
    if (onCards.current && !onCorners.current && legal && inHand) hole.current?.style.setProperty('--piece-lift', String(PICKUP_LIFT))
    if (onCorners.current) {
      peekTimer.current = setTimeout(() => {
        const at = trace.current[trace.current.length - 1]
        if (at) startPeel(at.x, at.y)
      }, GESTURE.pressMs)
    }
  }
  const holeCards = () => [...hole.current?.querySelectorAll<HTMLElement>(':scope > .poker-hole__card') ?? []]
  const startPeel = (x: number, y: number) => {
    const cards = holeCards()
    if (cards.length !== 2) return
    setPeeked(session.matchId)
    hole.current!.style.removeProperty('transition')
    hole.current!.style.removeProperty('transform')
    cancelAnimationFrame(peel.current?.raf ?? 0)
    const geometry = cards.map(geometryOf)
    const node = hole.current!
    const origin = node.getBoundingClientRect()
    const table = node.closest('.poker-phone__table')!.getBoundingClientRect()
    const renderer = peekRenderer.current
    const gpu = !!renderer?.ready
    const corners = geometry.flatMap(g => [{ x: 0, y: 0 }, { x: g.w, y: 0 }, { x: g.w, y: g.h }, { x: 0, y: g.h }].map(q => screenPoint(g, q)))
    if (gpu) {
      const pad = geometry[0].w * 0.4
      const left = Math.max(table.left, Math.min(...corners.map(p => p.x)) - pad)
      const right = Math.min(table.right, Math.max(...corners.map(p => p.x)) + pad)
      const top = Math.max(table.top, Math.min(...corners.map(p => p.y)) - pad)
      const bottom = Math.min(table.bottom, Math.max(...corners.map(p => p.y)) + pad * 0.4)
      renderer.configure(geometry, { x: left - origin.left, y: top - origin.top, w: right - left, h: bottom - top })
    }
    let mode = node.classList.contains('poker-hole--gpu-peek') ? 'poker-hole--gpu-peek' : node.classList.contains('poker-hole--peek-fallback') ? 'poker-hole--peek-fallback' : ''
    const display = (next: string) => {
      if (next === mode && (!next || node.classList.contains(next))) return
      node.classList.remove('poker-hole--gpu-peek', 'poker-hole--peek-fallback')
      if (next) node.classList.add(next)
      node.setAttribute('aria-label', next ? `Your cards: ${privatePair.split(',').map(cardName).join(', ')}` : 'Your cards')
      mode = next
    }
    const anchors = geometry.map((g) => ({ x: cardPoint(g, x, y).x, y: g.h }))
    const at = geometry.map((g, k) => screenPoint(g, anchors[k]))
    const lead = at[1].y >= at[0].y ? 1 : 0
    const from = trace.current[0] ?? { x, y }
    peel.current = { finger: { x, y }, pull: { x: 0, y: 0 }, at: performance.now(), dropping: false, raf: 0, wake: () => {} }
    const frame = (now: number) => {
      const p = peel.current
      if (!p) return
      p.raf = 0
      if (!cards[1].isConnected) { peel.current = null; return }
      const t = reducedMotion() ? 1 : Math.max(0, Math.min(1, (now - p.at) / (p.dropping ? PEEK.dropMs : PEEK.liftMs)))
      const e = p.dropping ? (1 - t) ** 2 : 1 - (1 - t) ** 3
      if (!p.dropping) {
        const tip = peekTip(at[lead], from, p.finger, geometry[lead].w)
        p.pull = tip ? { x: (tip.x - at[lead].x) * e, y: (tip.y - at[lead].y) * e } : { x: 0, y: 0 }
      }
      const pull = p.dropping ? { x: p.pull.x * e, y: p.pull.y * e } : p.pull
      const d = Math.hypot(pull.x, pull.y)
      const n = d ? { x: pull.x / d, y: pull.y / d } : { x: 0, y: -1 }
      const crease = { x: at[lead].x + pull.x / 2, y: at[lead].y + pull.y / 2 }
      const profile = bendProfile(corners, crease, n, geometry[lead].w)
      if (d < 1 || (p.dropping && t >= 1)) {
        display('')
      } else if (gpu && renderer?.draw({ x: crease.x - origin.left, y: crease.y - origin.top }, n, profile)) {
        display('poker-hole--gpu-peek')
      } else {
        display('poker-hole--peek-fallback')
      }
      if (p.dropping && t >= 1) { peel.current = null; return }
      if (t < 1) p.wake()
    }
    const p = peel.current
    p.wake = () => { if (!p.raf) p.raf = requestAnimationFrame(frame) }
    p.wake()
  }
  const move = (e: PointerEvent) => {
    if (!trace.current.length) return
    trace.current.push(point(e))
    const start = trace.current[0]
    if (peel.current && !peel.current.dropping) {
      peel.current.finger = { x: e.clientX, y: e.clientY }; peel.current.wake(); return
    }
    const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > GESTURE.tapSlopPx
    if (onCorners.current) {
      if (moved && (!peel.current || peel.current.dropping)) { clearTimeout(peekTimer.current); startPeel(e.clientX, e.clientY) }
      return
    }
    if (moved) clearTimeout(peekTimer.current)
    const node = hole.current
    if (onCards.current && legal && node) {
      node.style.transition = '--piece-lift 140ms ease'
      node.style.transform = held(e.clientX - start.x, e.clientY - start.y)
    }
  }
  const up = (e: PointerEvent) => {
    if (!trace.current.length) return
    trace.current.push(point(e))
    const start = trace.current[0]
    clearTimeout(peekTimer.current)
    if (peel.current && !peel.current.dropping) {
      Object.assign(peel.current, { dropping: true, at: performance.now() })
      audio.play('poker-puft', { offsetMs: reducedMotion() ? 0 : PEEK.dropMs })
      peel.current.wake()
      trace.current = []
      return
    }
    const node = hole.current
    node?.style.removeProperty('transition')
    node?.style.removeProperty('transform')
    node?.style.removeProperty('--piece-lift')
    const gesture = classifyGesture(trace.current, lastTap.current)
    const end = trace.current[trace.current.length - 1].t
    trace.current = []
    if (gesture.kind === 'flick' && onCards.current && !onCorners.current && inHand) {
      if (!legal || !connected) {
        const node = hole.current
        audio.play('poker-nope')
        node?.classList.remove('fx-shake')
        void node?.offsetWidth
        node?.classList.add('fx-shake')
        return
      }
      audio.play('poker-fold', { rateScale: 0.9 + 0.2 * gesture.flick!.speed })
      setThrown(hand)
      foldSeq.current = input({ kind: 'fold', flick: gesture.flick })
      if (node && !reducedMotion()) {
        const run = throwPair(node, e.clientX - start.x, e.clientY - start.y, gesture.flick!)
        flight.current = run
        run.onfinish = () => { setRetired(hand); run.cancel(); flight.current = null }
      } else setRetired(hand)
    } else if (gesture.kind === 'doubleTap') {
      lastTap.current = null
      if (legal) {
        audio.play(legal.canCheck ? 'poker-check' : 'poker-chips')
        input({ kind: legal.canCheck ? 'check' : 'call' })
      }
    } else if (gesture.kind === 'tap') {
      lastTap.current = end
    }
  }

  const rival = poker.seats.find((seat) => !seat.busted && seat.player !== me)?.player
  const waiting = actorName ? `${actorName} to act` : moment?.at === 'headsUp' && rival ? `Heads up against ${playerName(state, rival)}` : moment?.at === 'deal' ? 'Dealing' : ''
  const lost = inHand ? lostLine(poker, moment!, me, (id) => playerName(state, id)) : null
  const topLine = inHand && !plate && !lost && poker.phase !== 'showdown' && poker.phase !== 'muck' && !poker.runout ? 'Flick here to fold' : ''
  const tapLine = !inHand ? waiting : !legal ? waiting : legal.canCheck ? 'Double tap to check' : `Double tap to call ${legal.call.toLocaleString()}`
  const highBet = Math.max(0, ...poker.seats.map((seat) => seat.bet))
  const unopened = poker.street === 'preflop' && highBet <= poker.bb
  const stops = legal ? raiseStops({ ...legal, highBet, pot, sb: poker.sb, bb: poker.bb, unopened }) : []
  const ofPot = legal ? (raiseTo - highBet) / Math.max(1, pot + legal.call) : 0
  const facing = legal && !legal.canCheck && legal.call > 0 ? legal.call : 0
  const stop = Math.max(0, stops.findIndex((s) => s.to === raiseTo))
  const landmark = (label: string) => { const i = stops.findIndex((s) => s.label === label); return i < 0 ? -99 : i }
  const toStop = (i: number) => { if (stops[i] && stops[i].to !== raiseTo) { tick(8); audio.play('poker-detent'); setRaiseTo(stops[i].to) } }
  const openSheet = () => { if (legal) { setRaiseTo(legal.minTo); setSheet(true) } }
  const confirmRaise = () => {
    if (!legal) return
    audio.play('poker-chips')
    setPending(input(raiseTo >= legal.maxTo ? { kind: 'allIn' } : { kind: 'raise', to: raiseTo }))
    setSheet(false)
  }
  const dealing = deal.current?.dealing ?? false
  const [first, second] = dealTimes(poker.seats, hand, moment?.at === 'headsUp' ? HEADS_UP_GLIDE_MS : 0).get(poker.seats.indexOf(mine!)) ?? [0, 0]

  return <main class={`player poker-phone felt felt--phone ${legal ? 'poker-phone--turn' : ''}`} style={{ '--id': colorForPlayer(state, me) }}>
    <div ref={lamp} class="felt__lamp felt__lamp--phone" aria-hidden="true" />
    {top}
    <section class={`poker-phone__table ${railing && !flying ? 'poker-phone__table--rail' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {!(railing && !flying) && <FeltArc text={topLine} bow="up" class={legal && inHand && !legal.canCheck ? '' : 'felt-arc--dim'} />}
      <div class="poker-phone__spot">
        {((inHand && retired !== hand) || flying || timedOut) && poker.hole && <div
          key={hand}
          ref={hole}
          role="group" aria-label="Your cards"
          class={`poker-hole ${shown ? 'poker-hole--square' : ''} ${faceUp && shown ? 'poker-hole--turned' : ''} ${timedOut ? 'poker-hole--clocked fx-poof' : ''}`}
        >
          {([0, 1] as const).map((k) => <DealtCard key={`${hand}-${k}`} card={poker.hole![k]} up={faceUp && !!mine?.cards} turned={faceUp && shown} squared={shown} index={k}
            delay={dealing ? [first, second][k] : null} seed={hand * 2 + k} />)}
          <canvas ref={setPeekCanvas} class="poker-peek-canvas" aria-hidden="true" />

        </div>}
        {inHand && !shown && <svg ref={lineRef} class="poker-peek-line" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
          <line class="felt-line__shade" x1="0" y1="3.5" x2="100" y2="3.5" />
          <line class="felt-line__sheen" x1="0" y1="3" x2="100" y2="3" />
        </svg>}
        {inHand && !shown && hand === 1 && peeked !== session.matchId && <span ref={ghostRef} class="poker-peek-ghost fx-bob" aria-hidden="true">
          <svg viewBox="0 0 40 64"><path d="M12 14 20 6 28 14" /><circle cx="20" cy="42" r="15" /></svg>
        </span>}
        {railing && !flying && <RailView state={state} poker={poker} moment={moment!} odds={odds?.odds ?? null} cards={turned} hand={hand} seenStreet={seenStreet} place={poker.place} />}
        {plate && !(railing && plate.kind === 'out') && <Plate key={plate.kind} plate={plate} stack={stack} odds={plate.kind === 'allIn' ? chance : null} />}
        {!plate && inHand && chance !== null && <div class="poker-plate poker-plate--all-in poker-plate--chance fx-pop" role="status"><Chance said={chance} /></div>}
        {timedOut && <p class="poker-plate poker-plate--clock fx-pop" role="status">Folded by the clock</p>}
        {lost && <p class="poker-phone__lost fx-rise" role="status">{lost}</p>}
        {clockUntil !== null && <LastSeconds until={clockUntil} now={now} />}
        {note && <p class="poker-phone__note fx-shake">{note}</p>}
      </div>
      {railing ? <div class="poker-phone__foot">{outLine && <FeltMark text={outLine} class="poker-phone__out fx-fade" />}</div> : <div class="poker-phone__foot">
        <div class={`poker-call ${facing > 0 ? '' : 'is-off'}`} aria-hidden={facing > 0 ? undefined : true}>
          <FeltArc class="poker-call__arc" text={`Call ${facing.toLocaleString()} · win ${(pot + facing).toLocaleString()}`} bow="down" bend={36} />
          <div class="poker-call__meters" data-overlap><Meters ofPot={facing / Math.max(1, pot - facing)} cost={facing} stack={mine?.stack ?? 0} /></div>
        </div>
        <FeltArc text={tapLine} bow="down" class={legal ? 'felt-arc--call' : 'poker-phone__wait'} />
      </div>}
    </section>
    {mine && reactions}
    {sheet && legal && <div class="poker-rail poker-rail--sheet">
          <p class="poker-sheet__amount">
            <span key={stops[stop]?.label} class="poker-bump">{stops[stop]?.label}</span>
            <b key={raiseTo} class="poker-bump">{raiseTo.toLocaleString()}</b>
          </p>
          <Meters ofPot={unopened ? null : ofPot} cost={raiseTo - (mine?.bet ?? 0)} stack={mine?.stack ?? 0} />
          <ol class="poker-sheet__stops" style={{ '--stops': Math.max(1, stops.length - 1) }}>
            {stops.map((s, i) => <li key={s.label} class={i === stop ? 'is-on' : ''} style={{ '--i': i }} onClick={() => toStop(i)}>
              {s.label.replace(' pot', '').replace(' BB', 'bb')}
            </li>)}
          </ol>
          <input class="poker-sheet__slider" type="range" min={0} max={stops.length - 1} step={1} value={stop}
            style={{ '--stops': Math.max(1, stops.length - 1), '--pos': stop / Math.max(1, stops.length - 1), '--half': landmark('1/2 pot'), '--whole': landmark('Pot') }} aria-label="Raise to" aria-valuetext={`${stops[stop]?.label}, ${raiseTo}`}
            onInput={(e) => toStop(Number((e.target as HTMLInputElement).value))} />
          <div class="poker-rail__row">
            <button class="poker-plaque poker-plaque--quiet" onClick={() => setSheet(false)}>Back</button>
            <button class="poker-plaque poker-plaque--go" onClick={confirmRaise}>{raiseTo >= legal.maxTo ? 'All in' : highBet > 0 ? 'Raise' : 'Bet'}</button>
          </div>
        </div>}
    {!railing && <div class="poker-rail">
      {hint > 0 && <p key={hint} class="poker-rail__hint fx-fade" role="status">Hold to go all in</p>}
      <div class="poker-rail__row poker-rail__row--three" inert={pending !== null}>
        <button class="poker-plaque" disabled={!legal?.canRaise} onClick={openSheet}>{highBet > 0 ? 'Raise' : 'Bet'}</button>
        <HoldPlaque disabled={!legal?.canAllIn} onHold={() => { audio.play('poker-chips'); input({ kind: 'allIn' }) }} onTap={() => setHint((n) => n + 1)} />
        {poker.canShow ? <button class="poker-plaque poker-plaque--go fx-pop" onClick={() => { audio.play('poker-flip'); input({ kind: 'show' }) }}>Show</button> : <span aria-hidden="true" />}
      </div>
    </div>}
  </main>
}
