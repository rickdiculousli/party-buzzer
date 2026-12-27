import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useAudio } from './audio/context.tsx'
import type { PlayerId, PokerSeatView } from '../shared/protocol.ts'
import { REACT_LABEL } from '../shared/protocol.ts'
import { mulberry32 } from '../shared/random.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { matchFrame } from './minigame-info.ts'
import { Burst } from './fx.tsx'
import { Chips, ChipStack, Corral, DealerPuck, LevelClock, FeltMark, PaintPile, Piece, PlayingCard, SeatClock, reducedMotion, useMoment, usePokerCues, useSize, type PieceSound } from './PokerParts.tsx'
import { ELLIPSE, POKER_BEATS, allInThisHand, callLeaders, dealTimes, feedLine, handCall, handFeed, holeRest, newestShove, lie, oddsShown, potInPlay, seatPlaces, seedOf, headsUpCalled, HEADS_UP_GLIDE_MS, RAIL, toAct, FINAL_AFTER_BUST_MS, POKER_RULES, runoutOrder, turnGap, runoutLeaders, madeCards, chanceWords, type OddsSeen } from './poker.ts'
import { bowAround, chain, chipStack, gather, potOf, CHIP_FACE, flop, turnUp, pitch, SHOW, receive, scatter, slide, street, sweep, toss, wildCard, RECEIVE, type Box, type Frame, type Pose, type PotStack } from './toss.ts'
import { colorForPlayer, ordinal, playerName, setlistPosition } from './ui.ts'

type Point = { x: number; y: number }
const DEALT: PieceSound = { air: 'poker-deal', tap: 'poker-tap' }
const DEALT_SECOND: PieceSound = { air: 'poker-deal' }
const LAID: PieceSound = { air: 'poker-deal', flip: 'poker-flip' }
const SHOWN: PieceSound = { flip: 'poker-flip' }
const FOLDED: PieceSound = { air: 'poker-fold' }
const BET: PieceSound = { stop: 'poker-chips' }
const SWEPT: PieceSound = { start: 'poker-sweep', stop: 'poker-chips' }
const PUSHED: PieceSound = { start: 'poker-sweep', stop: 'poker-push' }
const LINGER_MS = 400
const BANNER_MS = 2_600
const HERO_MS = 2_000
const REACTION_MS = 1_800
const SHOVE_HOLD_MS = 900
const SETTLE_MS = 1_200
const BAND = { call: 1.47, line: 1.36 }
const SPOKEN = new Set(['fold', 'check', 'call', 'bet', 'raise', 'allIn', 'show'])
const HOLE_IN = { across: 1.9, along: 1.75 }
const BET_BESIDE = 1.35
const BET_IN = 0.6
const BET_CLEAR = 0.55
const BET_LANE = { from: 0.6, to: 0.85, top: 0.5 }
const PILE = { x: 1, y: 0.3, slot: 2.2 }
const AMOUNT = { vw: 0.025, min: 24, max: 48, advance: 0.6, stack: 0.3, step: 0.032, pad: 0.25, beside: 0.45 }
const PUCK = { beside: 1.2, ahead: 0.3 }
const FACING_BET = { inward: 0.2, below: 1.45 }
const DEAL_IN = 0.8
const KEEP_CLEAR = { across: 4, along: 2.4 }
const CALL = { gap: 1 / 3, afterMs: 240, travelMs: 560, step: 1.18 }
const SHOWN_ROOM = { pad: 0.12, steps: [0, 0.25, 0.5, 0.75, 1, 1.3, 1.6, 2, 2.4, 2.8], grows: [SHOW.grow, 1.15, 1.06] }

const within = (frames: Frame[], ms: number) => frames.map((f) => ({ ...f, t: f.t * Math.min(1, ms / (frames.at(-1)!.t || 1)) }))
const toward = (p: Point, c: Point, by: number): Point => ({ x: p.x + (c.x - p.x) * by, y: p.y + (c.y - p.y) * by })

function useFresh<T extends { id: number }>(list: T[] | undefined, matchId: string): T[] {
  const seen = useRef<{ match: string; id: number } | null>(null)
  if (!list) return []
  const top = Math.max(0, ...list.map((entry) => entry.id))
  if (!seen.current || seen.current.match !== matchId) {
    seen.current = { match: matchId, id: top }
    return []
  }
  const fresh = list.filter((entry) => entry.id > seen.current!.id)
  seen.current.id = Math.max(seen.current.id, top)
  return fresh
}

type Ghost = { key: string; pose: Pose; frames: Frame[]; sound?: PieceSound; kind: 'fold' | 'chips' | 'bet'; amount?: number; chips?: number[]; corral?: { x: number; y: number; chips: number[] }[]; held?: number; pending?: number; seat?: number; delay?: number; popping?: boolean; stay?: boolean }

export function PokerBoard({ state, frame, now, join, audio: audioProp }: MinigameBoardProps) {
  const ctxAudio = useAudio()
  const audio = audioProp ?? ctxAudio
  const session = state.minigame!
  const poker = matchFrame(frame, 'poker', 'board', session.matchId)
  usePokerCues(poker, 'board')
  const moment = useMoment(poker, now)
  const shownPhase = useRef(session.phase)
  useEffect(() => {
    if (session.phase === 'results' && shownPhase.current !== 'results') audio.play('poker-final', { offsetMs: FINAL_AFTER_BUST_MS })
    shownPhase.current = session.phase
  }, [session.phase, audio])
  const nameOf = (id: PlayerId) => playerName(state, id)
  const place = setlistPosition(state) ?? 'Poker'
  const [tableRef, { w, h }] = useSize<HTMLDivElement>()

  const [ghosts, setGhosts] = useState<Ghost[]>([])
  const [heroes, setHeroes] = useState<{ key: string; kind: 'allin' | 'level' | 'headsup'; text: string; ms: number; delay?: number }[]>([])
  const [finalists, setFinalists] = useState<{ hand: number; players: PlayerId[] } | null>(null)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const later = (fn: () => void, ms: number) => {
    const timer = setTimeout(() => { timers.current.delete(timer); fn() }, ms)
    timers.current.add(timer)
  }
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer) }, [])
  const [shove, setShove] = useState<{ id: number; player: PlayerId } | null>(null)
  const spoken = poker ? handFeed(poker.feed).findLast((entry) => entry.player && SPOKEN.has(entry.kind)) : undefined
  const decision = poker ? toAct(poker) : null
  const decideKey = poker ? `${poker.handNo}:${spoken?.id ?? 0}` : ''
  const [decided, setDecided] = useState<string | null>(null)
  const decideSeen = useRef(false)
  useEffect(() => {
    if (!decideKey) return
    if (!decideSeen.current) { decideSeen.current = true; setDecided(decideKey); return }
    const timer = setTimeout(() => setDecided(decideKey), spoken?.kind === 'allIn' ? SHOVE_HOLD_MS : SETTLE_MS)
    return () => clearTimeout(timer)
  }, [decideKey])
  const [upDone, setUpDone] = useState<{ hand: number; seats: number[] }>({ hand: -1, seats: [] })
  const [floats, setFloats] = useState<{ key: string; player: PlayerId; text: string }[]>([])
  const [turned, setTurned] = useState({ hand: -1, cards: 0 })
  const oddsSeen = useRef<OddsSeen | null>(null)
  const [paid, setPaid] = useState<{ hand: number; seats: number[] }>({ hand: -1, seats: [] })
  const called = moment?.at === 'win' || moment?.at === 'bust'
  const running = moment?.at === 'runout'
  const runOrder = useRef<{ hand: number; order: PlayerId[] }>({ hand: -1, order: [] })
  if (running && poker && runOrder.current.hand !== poker.handNo)
    runOrder.current = { hand: poker.handNo, order: runoutOrder(poker.seats.filter((seat) => !seat.folded && !seat.busted).map((seat) => seat.player), poker.equity) }
  const [tabled, setTabled] = useState(running ? Infinity : 0)
  useEffect(() => {
    if (!running || reducedMotion()) return setTabled(running ? Infinity : 0)
    const { order } = runOrder.current
    const gap = turnGap(order.length)
    const timers = order.map((_, k) => setTimeout(() => setTabled((was) => Math.max(was, k + 1)), POKER_BEATS.firstTurnMs + POKER_BEATS.turnGapMs + k * gap))
    return () => timers.forEach(clearTimeout)
  }, [running])
  const [payable, setPayable] = useState(-1)
  const paying = called && payable === poker?.handNo
  const payingNow = useRef(paying)
  payingNow.current = paying
  const laid = useRef<{ hand: number; cards: { frames: Frame[] | null; delay: number; hinge?: number }[]; busy: number } | null>(null)
  const seenDown = useRef<{ hand: number; cards: Set<string> }>({ hand: -1, cards: new Set() })
  if (poker && seenDown.current.hand !== poker.handNo) seenDown.current = { hand: poker.handNo, cards: new Set() }
  const deal = useRef<{ hand: number; at: number | null } | null>(null)
  if (poker && deal.current?.hand !== poker.handNo) deal.current = { hand: poker.handNo, at: deal.current || poker.phase === 'deal' ? performance.now() : null }
  const piles = useRef(new Map<number, { hand: number; street: string; total: number; chips: number[]; top: number }>())
  const pot = useRef<{ hand: number; total: number; stacks: PotStack[]; landing: { key: string; seat: number; stack: number; base: number; count: number; chips: number[]; straight?: boolean; sent?: boolean }[]; wins: { id: number; seat: number; amount: number }[] }>({ hand: -1, total: 0, stacks: [], landing: [], wins: [] })
  const paths = useRef<{ key: string; deals: Map<number, [Frame[], Frame[]]>; shown?: { grow: number; pairs: Map<number, ReturnType<typeof turnUp>>; clean: boolean }; calls: Map<string, Frame[]> }>({ key: '', deals: new Map(), calls: new Map() })
  const pathKey = `${session.matchId}:${poker?.handNo}:${w}:${h}:${poker?.seats.map((s) => `${s.button}-${s.busted}`).join(',')}`
  if (paths.current.key !== pathKey) paths.current = { key: pathKey, deals: new Map(), calls: new Map() }
  const glide = moment?.at === 'headsUp' ? HEADS_UP_GLIDE_MS : 0
  const opened = useRef<{ hand: number; at: number } | null>(null)
  if (poker && opened.current?.hand !== poker.handNo) opened.current = { hand: poker.handNo, at: now() }
  const gliding = glide > 0 && now() < opened.current!.at + glide - 30
  const [, recheck] = useState(0)
  useEffect(() => {
    if (!gliding) return
    const timer = setTimeout(() => recheck((n) => n + 1), glide)
    return () => clearTimeout(timer)
  }, [gliding, poker?.handNo])
  const times = useMemo(() => poker ? dealTimes(poker.seats, poker.handNo, glide) : new Map<number, [number, number]>(), [pathKey])
  const fresh = useFresh(poker?.feed, session.matchId)
  const freshReacts = useFresh(poker?.reactions, session.matchId)
  const prev = useRef<typeof poker>(null)

  const seats = poker?.seats ?? []
  const cardW = Math.round(Math.min(92, Math.max(44, w * 0.046)))
  const centre = { x: ELLIPSE.cx * w, y: ELLIPSE.cy * h }
  const lineRx = ELLIPSE.rx * w * 0.66
  const lineRy = ELLIPSE.ry * h * 0.6
  const layout = seats.map((seat) => `${seat.busted}${seat.place}`).join()
  const spots = useMemo(() => seatPlaces(seats).map((p) => ({ ...p, x: p.x * w, y: p.y * h })), [layout, w, h])
  const callWinners = called && poker ? handCall(poker) : null
  const travel = callWinners && poker!.phase !== 'muck' ? callLeaders(poker!, callWinners).map((winner) => winner.player).filter((id) => poker!.seats.find((seat) => seat.player === id)?.cards) : []
  const seatX = (id: PlayerId) => seatPlaces(poker!.seats)[poker!.seats.findIndex((seat) => seat.player === id)].x
  const travels = travel.length === 1 ? (seatX(travel[0]) > ELLIPSE.cx + 0.01 ? ['', travel[0]] : travel)
    : travel.length === 2 ? [...travel].sort((a, b) => seatX(a) - seatX(b)) : []
  const step = travels.filter(Boolean).length === 2 ? Math.min(CALL.step, (lineRx / cardW - CALL.gap - 1.5 - 0.3) / 3) : CALL.step
  const board = (i: number): Pose => {
    const hand = poker?.handNo ?? 0
    return { x: centre.x + (i - 2) * cardW * step + lie(cardW * 0.03, hand, 'bx', i), y: centre.y + lie(cardW * 0.05, hand, 'by', i), rot: lie(1.5, hand, 'b', i) }
  }
  const calledAt = (side: number, k: 0 | 1): Pose => {
    const edge = (2 * step + 0.5 + CALL.gap + 0.5) * cardW
    const out = side ? k : 1 - k
    return { x: centre.x + (side ? 1 : -1) * (edge + out * step * cardW), y: centre.y + lie(cardW * 0.04, poker?.handNo ?? 0, 'cy', side, k), rot: lie(2, poker?.handNo ?? 0, 'cr', side, k) }
  }
  const wonByFolds = called && !!poker?.board.length && poker.phase === 'muck'
  const lastOpen = useRef(-1)
  const callSeen = useRef<{ hand: number; at: number | null }>({ hand: -1, at: null })
  if (poker && !called) lastOpen.current = poker.handNo
  if (poker && called && callSeen.current.hand !== poker.handNo)
    callSeen.current = { hand: poker.handNo, at: lastOpen.current === poker.handNo && !reducedMotion() ? performance.now() : null }
  const chipW = cardW * 0.64
  const cardH = (cardW * 88) / 63
  const boardBox = (): Box => ({ left: board(0).x - cardW * 0.6, right: board(4).x + cardW * 0.6, top: centre.y - cardH * 0.55, bottom: centre.y + cardH * 0.55 })
  const [potRow, { w: potW }] = useSize<HTMLParagraphElement>()
  const [lineRow, { w: lineW, h: lineH }] = useSize<HTMLDivElement>()
  const potAt = { x: centre.x - (potW || cardW * 5) / 2 + chipW * PILE.x, y: centre.y - cardW * BAND.call + chipW * PILE.y }
  const potStackAt = (stack: PotStack): Pose => ({ x: potAt.x - stack.x * chipW, y: potAt.y + stack.y * chipW * CHIP_FACE, rot: 0 })
  const pushPot = (): Ghost[] => {
    const { wins, stacks } = pot.current
    if (!wins.length) return []
    const owed = wins.map((win) => win.amount)
    const worth = (stack: PotStack) => stack.chips.reduce((a, b) => a + b, 0)
    const shares = wins.map((): PotStack[] => [])
    for (const stack of [...stacks].sort((a, b) => worth(b) - worth(a))) {
      const w = owed.indexOf(Math.max(...owed))
      owed[w] -= worth(stack)
      shares[w].push(stack)
    }
    const ghosts = shares.flatMap((share, w) => {
      if (!share.length) return []
      const offset = (stack: PotStack) => ({ x: (share[0].x - stack.x) * chipW, y: (stack.y - share[0].y) * chipW * CHIP_FACE })
      const from = potStackAt(share[0])
      const reach = Math.max(...share.map((stack) => Math.hypot(offset(stack).x, offset(stack).y))) + chipW * 0.6
      const shown = !!seats[wins[w].seat]?.cards
      const side = shown ? travels.indexOf(seats[wins[w].seat].player) : -1
      const holes = side >= 0 ? [calledAt(side, 0), calledAt(side, 1)] : shown ? shownOf(wins[w].seat).map((card) => card.rest) : [holeOf(wins[w].seat, 0), holeOf(wins[w].seat, 1)]
      const half = (cardH * (shown && side < 0 ? placeShown().grow : 1)) / 2
      const hole: Box = { left: Math.min(...holes.map((p) => p.x)) - half, right: Math.max(...holes.map((p) => p.x)) + half, top: Math.min(...holes.map((p) => p.y)) - half, bottom: Math.max(...holes.map((p) => p.y)) + half }
      const bet = betOf(wins[w].seat)
      const down = Math.sign(bet.y - (hole.top + hole.bottom) / 2) || 1
      const pair = { left: hole.left + half - cardW / 2, right: hole.right - half + cardW / 2 }
      let to = { x: bet.x, y: bet.y, rot: 0 }
      const meets = (at: Pose) => side >= 0 && at.x + reach > pair.left && at.x - reach < pair.right && at.y + reach > hole.top && at.y - reach - chipW < hole.bottom
      for (let k = 0; k < 16 && meets(to); k++) to = { ...to, y: to.y + down * chipW * 0.25 }
      const bow = bowAround(from, to, [boardBox(), hole], reach)
      return [{ key: `w${wins[w].id}`, kind: 'chips' as const, stay: true, seat: wins[w].seat, sound: PUSHED, corral: share.map((stack) => ({ ...offset(stack), chips: stack.chips })), pose: to, frames: within(slide(from, to, mulberry32(seedOf(wins[w].id)), { hand: 0.35, lift: 0, skidTau: 200, bow }), POKER_BEATS.payMs) }]
    })
    pot.current.wins = []
    pot.current.stacks = []
    return ghosts
  }
  const inward = (i: number) => {
    const dx = centre.x - spots[i].x
    const dy = centre.y - spots[i].y
    const len = Math.hypot(dx, dy) || 1
    return { x: dx / len, y: dy / len, across: Math.abs(dx / len) }
  }
  const into = (i: number, cards: { across: number; along: number }) => {
    const u = inward(i)
    return cardW * (cards.along + (cards.across - cards.along) * u.across)
  }
  const holeOf = (i: number, k: 0 | 1): Pose => {
    const u = inward(i)
    const reach = into(i, HOLE_IN)
    const at = { x: spots[i].x + u.x * reach, y: spots[i].y + u.y * reach }
    const tilt = ((spots[i].x - centre.x) / w) * -18
    return { x: at.x + (k ? 0.14 : -0.14) * cardW, y: at.y + (k ? 2 : 0), rot: tilt + holeRest(poker?.handNo ?? 0, i, k) }
  }
  const shownOf = (i: number) => placeShown().pairs.get(i) ?? turnUp([holeOf(i, 0), holeOf(i, 1)], centre, cardW)
  const low = (i: number) => {
    const em = Math.min(56, Math.max(32, w * 0.029))
    const sf = Math.min(48, Math.max(24, w * 0.025))
    return spots[i].y + (0.95 * em + 1.3 * sf) / 2 + sf * 1.6 > h * 0.98
  }
  const placeShown = () => {
    if (paths.current.shown) return paths.current.shown
    const em = Math.min(56, Math.max(32, w * 0.029))
    const sf = Math.min(48, Math.max(24, w * 0.025))
    const pad = cardW * SHOWN_ROOM.pad
    const blocks: Box[] = seats.flatMap((seat, i) => {
      if (!spots[i]) return []
      const half = Math.max(nameOf(seat.player).length * 0.49 * em, 3.5 * sf) / 2
      const tall = (0.95 * em + 1.3 * sf) / 2
      const odds = seat.folded || seat.busted ? 0 : sf * 1.6
      return [{ left: spots[i].x - half, right: spots[i].x + half + (low(i) ? odds * 2.4 : 0), top: spots[i].y - tall, bottom: spots[i].y + tall + (low(i) ? 0 : odds) }]
    })
    const potHalf = (potW || cardW * 5) / 2
    const callY = centre.y - cardW * BAND.call
    const lineY = centre.y + cardW * BAND.line
    const lineHalf = { x: Math.max(lineW / 2, cardW * 2.85), y: Math.max(lineH / 2, cardW * 0.4) }
    const fixed: Box[] = [boardBox(), { left: centre.x - potHalf, right: centre.x + potHalf, top: callY - cardW * 0.55, bottom: callY + cardW * 0.55 },
      { left: centre.x - lineHalf.x, right: centre.x + lineHalf.x, top: lineY - lineHalf.y, bottom: lineY + lineHalf.y }, ...blocks,
      { left: w * 0.9, right: w, top: 0, bottom: h * 0.15 },
      ...(puck ? [{ left: puck.x - cardW * 0.4, right: puck.x + cardW * 0.4, top: puck.y - cardW * 0.4, bottom: puck.y + cardW * 0.4 }] : [])]
    for (const side of [0, 1]) {
      const xs = ([0, 1] as const).map((k) => calledAt(side, k).x)
      fixed.push({ left: Math.min(...xs) - cardW / 2, right: Math.max(...xs) + cardW / 2, top: centre.y - cardH * 0.64, bottom: centre.y + cardH / 2 })
    }
    const frame = { left: w * 0.02, right: w * 0.98, top: h * 0.07, bottom: h * 0.98 }
    const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.right, b.right + pad) - Math.max(a.left, b.left - pad)) * Math.max(0, Math.min(a.bottom, b.bottom + pad) - Math.max(a.top, b.top - pad))
    const outside = (a: Box) => (a.right - a.left) * (a.bottom - a.top) - Math.max(0, Math.min(a.right, frame.right) - Math.max(a.left, frame.left)) * Math.max(0, Math.min(a.bottom, frame.bottom) - Math.max(a.top, frame.top))
    const live = seats.flatMap((seat, i) => seat.cards && !seat.folded && !seat.busted && spots[i] ? [i] : [])
    const plan = (grow: number) => {
      const big = cardW * grow
      const boxOf = (p: Pose): Box => {
        const r = (p.rot * Math.PI) / 180
        const hw = (big * Math.abs(Math.cos(r)) + ((big * 88) / 63) * Math.abs(Math.sin(r))) / 2
        const hh = (big * Math.abs(Math.sin(r)) + ((big * 88) / 63) * Math.abs(Math.cos(r))) / 2
        return { left: p.x - hw, right: p.x + hw, top: p.y - hh, bottom: p.y + hh }
      }
      const placed: Box[] = []
      const pairs = new Map<number, ReturnType<typeof turnUp>>()
      let clean = true
      for (const i of live) {
        const down = [holeOf(i, 0), holeOf(i, 1)]
        const u = inward(i)
        const t = { x: -u.y, y: u.x }
        const ways = [u, t, { x: -t.x, y: -t.y }, { x: u.x + t.x, y: u.y + t.y }, { x: u.x - t.x, y: u.y - t.y }, { x: -u.x, y: -u.y }, { x: t.x - u.x, y: t.y - u.y }, { x: -t.x - u.x, y: -t.y - u.y }]
          .map((d) => ({ x: d.x / Math.hypot(d.x, d.y), y: d.y / Math.hypot(d.x, d.y) }))
        let best: { pair: ReturnType<typeof turnUp>; boxes: Box[]; cost: number; clash: number } | null = null
        for (const step of SHOWN_ROOM.steps) {
          for (const d of step ? ways : [u]) {
            const pair = turnUp(down, centre, cardW, { x: d.x * step * cardW, y: d.y * step * cardW }, { ...SHOW, grow })
            const boxes = pair.map((card) => boxOf(card.rest))
            const mid = { x: (pair[0].rest.x + pair[1].rest.x) / 2, y: (pair[0].rest.y + pair[1].rest.y) / 2 }
            const near = (k: number) => Math.hypot(mid.x - spots[k].x, mid.y - spots[k].y)
            const stray = spots.some((_, k) => k !== i && near(k) < near(i))
            const clash = boxes.reduce((sum, box) => sum + outside(box) + [...fixed, ...placed].reduce((a, o) => a + overlap(box, o), 0), 0) + (stray ? 1e6 : 0)
            const cost = clash * 1e3 + near(i) + step * cardW * 0.5
            if (!best || cost < best.cost) best = { pair, boxes, cost, clash }
          }
        }
        if (best!.clash) clean = false
        pairs.set(i, best!.pair)
        placed.push(...best!.boxes)
      }
      return { grow, pairs, clean }
    }
    let shown = plan(SHOWN_ROOM.grows[0])
    for (const grow of SHOWN_ROOM.grows.slice(1)) if (!shown.clean) shown = plan(grow)
    paths.current.shown = shown
    return shown
  }
  const travelOf = (i: number, k: 0 | 1, side: number): Frame[] => {
    const key = `${i}-${k}-${side}`
    const cached = paths.current.calls.get(key)
    if (cached) return cached
    const from = shownOf(i)[k].rest
    const to = calledAt(side, k)
    const grow = placeShown().grow - 1
    const frames = within(slide(from, to, mulberry32(seedOf(poker?.handNo ?? 0, i, k, 'call')), { hand: 0.4, lift: 0, bow: callBow(i, side) }), CALL.travelMs)
    const total = frames.at(-1)!.t || 1
    const lifted = frames.map((f) => ({ ...f, lift: grow * (1 - (f.t / total) ** 2), z: 12 }))
    paths.current.calls.set(key, lifted)
    return lifted
  }
  const callBow = (i: number, side: number) => {
    const pair = shownOf(i).map((card) => card.rest)
    const from = { x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 }
    const to = { x: (calledAt(side, 0).x + calledAt(side, 1).x) / 2, y: centre.y }
    const lineY = centre.y + cardW * BAND.line
    const names = travels.filter(Boolean).map((id) => nameOf(id)).join(' & ')
    const font = Math.min(h * 0.1, w * 0.06)
    const heroHalf = Math.max(cardW, (names.length * 0.5 * font) / 2)
    const callY = centre.y - cardW * BAND.call
    return bowAround(from, to, [{ left: centre.x - heroHalf, right: centre.x + heroHalf, top: callY - font * 0.6, bottom: callY + font * 0.6 },
      { left: centre.x - Math.max(lineW / 2, cardW * 2.85), right: centre.x + Math.max(lineW / 2, cardW * 2.85), top: lineY - Math.max(lineH / 2, cardW * 0.4), bottom: lineY + Math.max(lineH / 2, cardW * 0.4) }], cardW * 0.75)
  }
  const outOf = (i: number) => Math.abs(spots[i].x - centre.x) > 1 ? Math.sign(spots[i].x - centre.x) : 1
  const besideOf = (i: number) => ({ x: outOf(i), y: 0 })
  const lineAt = (i: number) => {
    const u = inward(i)
    return Math.hypot(centre.x - spots[i].x, centre.y - spots[i].y) - 1 / Math.hypot(u.x / lineRx, u.y / lineRy)
  }
  const laneOf = (i: number) => inward(i).y > BET_LANE.top ? 0 : Math.min(1, Math.max(0, (inward(i).across - BET_LANE.from) / (BET_LANE.to - BET_LANE.from)))
  const duo = seats.filter((seat) => !seat.busted).length === 2
  const betOf = (i: number) => {
    const u = inward(i)
    if (duo) {
      const { x, y } = holeOf(i, 0)
      return { x: x + 0.14 * cardW + u.x * cardW * FACING_BET.inward, y: y + cardW * FACING_BET.below }
    }
    const side = besideOf(i)
    const t = laneOf(i)
    const reach = Math.min(into(i, HOLE_IN), lineAt(i) - cardW * BET_CLEAR) * (1 - t) + (lineAt(i) + cardW * BET_IN) * t
    const beside = cardW * BET_BESIDE * (1 - t)
    return { x: spots[i].x + u.x * reach + side.x * beside, y: spots[i].y + u.y * reach + side.y * beside }
  }
  const amountSide = (i: number) => duo ? 'below' : laneOf(i) < 0.5 ? (outOf(i) < 0 ? 'left' : 'right') : inward(i).y < 0 ? 'above' : 'below'
  type Area = { left: number; right: number; top: number; bottom: number; gap?: number }
  const amountOptions = (i: number, amount: number, chips: number) => {
    const side = amountSide(i)
    const em = Math.min(AMOUNT.max, Math.max(AMOUNT.min, w * AMOUNT.vw))
    const wide = amount.toLocaleString().length * em * AMOUNT.advance
    const at = betOf(i)
    const half = cardW * AMOUNT.stack
    const pad = em * AMOUNT.pad
    const clash: Area[] = [
      { x: potW ? potW / 2 : cardW * 2.5, y: cardW * 0.55, cy: centre.y - cardW * BAND.call, gap: em },
      { x: cardW * 2.85, y: cardW * 0.8, cy: centre.y, gap: pad },
      { x: lineW / 2, y: lineH / 2, cy: centre.y + cardW * BAND.line, gap: em },
    ].map((box) => ({ left: centre.x - box.x, right: centre.x + box.x, top: box.cy - box.y, bottom: box.cy + box.y, gap: box.gap }))
    const apart = (box: Area, o: Area) => box.left > o.right + (o.gap ?? pad) || box.right < o.left - (o.gap ?? pad) || box.top > o.bottom + pad || box.bottom < o.top - pad
    if (side === 'left' || side === 'right') return { fallback: side, options: [], apart }
    const into = outOf(i) < 0 ? 'east' : 'west'
    const leans = ['mid', into, into === 'east' ? 'west' : 'east']
    const stacked = [side, side === 'above' ? 'below' : 'above'].flatMap((s) => leans.map((lean) => {
      const top = s === 'above' ? at.y - half - (chips - 1) * cardW * AMOUNT.step - em : at.y + half
      const left = lean === 'mid' ? at.x - wide / 2 : lean === 'east' ? at.x : at.x - wide
      return { name: `${s} poker-bet--${lean}`, box: { left, right: left + wide, top, bottom: top + em } }
    }))
    const reach = cardW * AMOUNT.beside
    const left = into === 'east' ? at.x + reach : at.x - reach - wide
    const beside = { name: into === 'east' ? 'right' : 'left', box: { left, right: left + wide, top: at.y - em / 2, bottom: at.y + em / 2 } }
    const onFelt = (box: Area) => [[box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom]]
      .every(([x, y]) => ((x - centre.x) / (lineRx - pad)) ** 2 + ((y - centre.y) / (lineRy - pad)) ** 2 < 1)
    const options = [...stacked, beside].map((option) => ({ ...option, ok: onFelt(option.box) && clash.every((o) => apart(option.box, o)) }))
    return { fallback: `${side} poker-bet--mid`, options, apart }
  }
  const amountPlaces = () => {
    const wanted = seats.flatMap((seat, i) => seat.bet > 0 ? [{ i, ...amountOptions(i, seat.bet, (piles.current.get(i)?.chips ?? chipStack(seat.bet)).length) }] : [])
    const placed: Area[] = []
    const names = new Map<number, string>()
    const free = (want: (typeof wanted)[number]) => want.options.filter((option) => option.ok).length
    for (const want of [...wanted].sort((a, b) => free(a) - free(b))) {
      const clear = (box: Area) => placed.every((o) => want.apart(box, o))
      const pick = want.options.find((option) => option.ok && clear(option.box)) ?? want.options.find((option) => clear(option.box))
      if (pick) placed.push(pick.box)
      names.set(want.i, pick?.name ?? want.fallback)
    }
    return names
  }
  const puckOf = (i: number) => {
    const u = inward(i)
    const down = Math.sign(spots[i].y - centre.y) || 1
    const f = (Math.sign(u.x) || 1) * down
    const away = duo ? { x: 0, y: -1 } : laneOf(i) < 0.5 ? { x: -outOf(i), y: 0 } : { x: -u.y * f, y: u.x * f }
    const { x, y } = holeOf(i, 0)
    return { x: x + away.x * cardW * PUCK.beside + u.x * cardW * PUCK.ahead, y: y + away.y * cardW * PUCK.beside + u.y * cardW * PUCK.ahead }
  }
  const buttonAt = seats.findIndex((seat) => seat.button)
  const puck = buttonAt >= 0 && spots[buttonAt] ? puckOf(buttonAt) : null
  const dealer = puck ?? { x: centre.x, y: centre.y - lineRy + cardW * DEAL_IN }
  const seatIndex = (id: PlayerId | null) => seats.findIndex((seat) => seat.player === id)
  const BETS = new Set(['call', 'bet', 'raise', 'allIn', 'blind'])
  const gathered = (entry: { kind: string; player?: PlayerId | null; amount?: number }) =>
    BETS.has(entry.kind) && (seats.find((seat) => seat.player === entry.player)?.bet ?? 0) < (entry.amount ?? 0)

  const ghostsNow = useRef(ghosts)
  ghostsNow.current = ghosts
  const sendLandings = (flying: Set<number>): Ghost[] => pot.current.landing.flatMap((land) => {
    if (land.sent || (!land.straight && flying.has(land.seat))) return []
    land.sent = true
    const stack = pot.current.stacks[land.stack]
    const from = { ...(land.straight ? toward(spots[land.seat], centre, 0.12) : betOf(land.seat)), rot: 0 }
    return [{ key: land.key, kind: 'chips' as const, sound: land.straight ? BET : SWEPT, chips: stack.chips, held: land.base, pending: stack.chips.length - land.base - land.count, pose: potStackAt(stack), frames: sweep(from, potStackAt(stack), bowAround(from, potStackAt(stack), [boardBox()], chipW * 0.6)) }]
  })

  useEffect(() => {
    if (!poker || !w) return
    const before = prev.current
    prev.current = poker
    const motion = !reducedMotion()
    const add: Ghost[] = []
    for (const entry of fresh) {
      const i = seatIndex(entry.player)
      if (entry.kind === 'fold' && i >= 0 && motion) {
        const wild = wildCard(mulberry32(seedOf(entry.id, 'wild')))
        for (const k of [0, 1] as const) {
          const thrown = toss(holeOf(i, k), centre, entry.flick ?? null, mulberry32(seedOf(entry.id, k)), into(i, KEEP_CLEAR), k === wild)
          add.push({ key: `f${entry.id}-${k}`, kind: 'fold', sound: k ? undefined : FOLDED, pose: thrown.rest, frames: chain(thrown.frames, LINGER_MS + k * 60, [thrown.frames[thrown.frames.length - 1]]) })
        }
      }
      if (BETS.has(entry.kind) && !gathered(entry) && i >= 0 && motion) {
        const moved = (entry.amount ?? 0) - (before?.seats.find((seat) => seat.player === entry.player)?.bet ?? 0)
        if (moved > 0) {
          const to = { ...betOf(i), rot: 0 }
          const pile = piles.current.get(i)
          const chips = pile?.chips ?? chipStack(moved)
          add.push({ key: `c${entry.id}`, kind: 'bet', sound: BET, seat: i, chips, held: chips.length - (pile?.top ?? chips.length), delay: glide || undefined, pose: to, frames: slide({ ...toward(spots[i], centre, 0.12), rot: 0 }, to, mulberry32(entry.id), { hand: 0.4, lift: 0, wobble: 0.02 }) })
        }
      }
      if (entry.kind === 'win' && i >= 0 && motion) pot.current.wins.push({ id: entry.id, seat: i, amount: entry.amount ?? 0 })
      if (entry.kind === 'level') setHeroes((all) => [...all, { key: `l${entry.id}`, kind: 'level', text: `Blinds ${Math.floor(entry.amount! / 2)} / ${entry.amount}`, ms: BANNER_MS }])
      if (entry.kind === 'allIn') {
        setHeroes((all) => [...all.filter((hero) => hero.kind !== 'allin'), { key: `a${entry.id}`, kind: 'allin', text: 'All in', ms: HERO_MS }])
        if (entry.player) {
          setShove({ id: entry.id, player: entry.player })
          later(() => setShove((held) => held?.id === entry.id ? null : held), SHOVE_HOLD_MS)
        }
      }
    }
    add.push(...sendLandings(new Set([...ghosts, ...add].filter((g) => g.kind === 'bet').map((g) => g.seat!))))
    if (!pot.current.landing.length && paying) add.push(...pushPot())
    const newHand = before && before.handNo !== poker.handNo
    if (add.length || newHand) setGhosts((all) => [...(newHand ? all.filter((g) => !g.stay) : all), ...add])
    if (freshReacts.length) {
      const items = freshReacts.map((r) => ({ key: `r${r.id}`, player: r.player, text: REACT_LABEL[r.kind] }))
      setFloats((all) => [...all, ...items])
      later(() => setFloats((all) => all.filter((f) => !items.some((item) => item.key === f.key))), REACTION_MS)
    }
  }, [poker, w, h, paying])
  useEffect(() => {
    if (!called || !poker) return
    const hand = poker.handNo
    const all = poker.seats.map((_, i) => i)
    if (reducedMotion()) { setPayable(hand); setPaid({ hand, seats: all }); return }
    const pay = setTimeout(() => setPayable(hand), POKER_BEATS.payAfterMs)
    const timer = setTimeout(() => setPaid({ hand, seats: all }), POKER_BEATS.payAfterMs + POKER_BEATS.payMs)
    return () => { clearTimeout(pay); clearTimeout(timer) }
  }, [called, poker?.handNo])

  const duel = moment?.at === 'headsUp' ? moment.players : null
  useEffect(() => {
    if (duel) setHeroes((all) => [{ key: `h${poker!.handNo}`, kind: 'headsup', text: 'Heads up', ms: BANNER_MS, delay: reducedMotion() ? 0 : Math.max(0, opened.current!.at + glide - now()) }, ...all.filter((other) => other.kind !== 'headsup' && other.kind !== 'level')])
  }, [duel?.join()])
  const final = !!poker && headsUpCalled(poker) && !spoken && !decision
  const dealDown = useRef<number | null>(null)
  useEffect(() => {
    if (!duel || dealDown.current === null) return
    const timer = setTimeout(() => recheck((n) => n + 1), Math.max(0, dealDown.current - performance.now()) + 20)
    return () => clearTimeout(timer)
  }, [duel?.join(), poker?.handNo])
  useEffect(() => {
    if (final) setFinalists({ hand: poker!.handNo, players: poker!.seats.filter((seat) => !seat.busted).map((seat) => seat.player) })
  }, [final, poker?.handNo])
  const hero = heroes[0]
  const callX = wonByFolds ? (board(0).x + board(poker!.board.length - 1).x) / 2 : centre.x
  useEffect(() => {
    if (!hero || hero.kind === 'headsup') return
    const timer = setTimeout(() => setHeroes((all) => all.filter((other) => other.key !== hero.key)), hero.ms)
    return () => clearTimeout(timer)
  }, [hero?.key])

  if (poker && w > 0) {
    const first = !laid.current
    if (laid.current?.hand !== poker.handNo) laid.current = { hand: poker.handNo, cards: [], busy: 0 }
    const table = laid.current
    const t = performance.now()
    while (table.cards.length < poker.board.length) {
      const at = table.cards.length
      if (first || reducedMotion()) { table.cards.push({ frames: null, delay: 0 }); continue }
      const start = Math.max(t, table.busy)
      const rand = mulberry32(seedOf(poker.handNo, 'b', at))
      const moves = at === 0 && poker.board.length >= 3
        ? flop(dealer, [0, 1, 2].map(board), cardW, rand)
        : (({ frames, hinge }) => ({ frames: [frames], hinge }))(street(dealer, board(at), cardW, rand))
      for (const frames of moves.frames) table.cards.push({ frames, delay: start - t, hinge: moves.hinge })
      table.busy = start + Math.max(...moves.frames.map((f) => f[f.length - 1].t))
    }
  }

  if (poker) {
    const swept: { seat: number; chips: number[]; amount: number; straight?: boolean }[] = []
    poker.seats.forEach((seat, i) => {
      let pile = piles.current.get(i)
      if (pile && (pile.hand !== poker.handNo || (pile.street !== poker.street && seat.bet))) {
        if (pile.hand === poker.handNo) swept.push({ seat: i, chips: pile.chips, amount: pile.total })
        piles.current.delete(i)
        pile = undefined
      }
      if (seat.bet === (pile?.total ?? 0)) return
      if (!seat.bet) {
        swept.push({ seat: i, chips: pile!.chips, amount: pile!.total })
        piles.current.delete(i)
        return
      }
      const onTop = pile && seat.bet > pile.total
      const add = chipStack(seat.bet - (onTop ? pile!.total : 0))
      piles.current.set(i, { hand: poker.handNo, street: poker.street, total: seat.bet, chips: onTop ? [...pile!.chips, ...add] : add, top: add.length })
    })
    const total = poker.pots.reduce((a, b) => a + b, 0)
    if (pot.current.hand !== poker.handNo) pot.current = { hand: poker.handNo, total: 0, stacks: [], landing: [], wins: [] }
    const table = pot.current
    if (table.total !== total) {
      const rand = mulberry32(seedOf(poker.handNo, poker.street, table.total, 'pot'))
      if (total < table.total || (!table.total && !swept.length)) {
        table.stacks = potOf(total, rand)
        table.landing = []
      } else {
        let missed = total - table.total - swept.reduce((a, b) => a + b.amount, 0)
        const back = swept.length && missed < 0 ? swept.reduce((a, b) => (b.amount > a.amount ? b : a)) : null
        if (back) { back.amount += missed; back.chips = chipStack(back.amount); missed = 0 }
        if (back && !back.amount) swept.splice(swept.indexOf(back), 1)
        const caller = missed > 0 ? seatIndex(fresh.findLast(gathered)?.player ?? null) : -1
        if (caller >= 0) { swept.push({ seat: caller, chips: chipStack(missed), amount: missed, straight: true }); missed = 0 }
        const bets = [...swept.map((bet) => bet.chips), ...(missed > 0 ? [chipStack(missed)] : [])]
        const { pot: stacks, onto } = gather(table.stacks, bets, rand)
        if (!reducedMotion()) {
          const height = table.stacks.map((stack) => stack.chips.length)
          swept.forEach((bet, k) => {
            const base = height[onto[k]] ?? 0
            height[onto[k]] = base + bet.chips.length
            table.landing.push({ key: `s${poker.handNo}-${table.total}-${bet.seat}${bet.straight ? 's' : ''}`, seat: bet.seat, stack: onto[k], base, count: bet.chips.length, chips: bet.chips, straight: bet.straight })
          })
        }
        table.stacks = stacks
      }
      table.total = total
    }
  }

  if (session.phase === 'results') {
    const rows = [...session.results ?? []].sort((a, b) => (a.place ?? 0) - (b.place ?? 0))
    const winner = rows[0]
    return <main class="board poker-room">
      <div class="felt felt--board felt--stage"><div class="felt__cloth" aria-hidden="true" /><div class="felt__lamp felt__lamp--centre" aria-hidden="true" />
        {winner && <div class="felt__lamp felt__lamp--seat felt__lamp--won felt__lamp--champion" aria-hidden="true" />}
        <section class="poker-final">
          {winner && <div class="poker-final__call" data-handover-headline>
            <p class="poker-final__name fx-hero-slam-glow" style={{ '--id': colorForPlayer(state, winner.playerId) }}>
              {nameOf(winner.playerId)}<Burst kind="confetti" />
            </p>
            <p class="poker-final__sub fx-fade">Takes the table</p>
          </div>}
          <ol class="poker-final__places">{rows.slice(1).map((row) => <li key={row.playerId} style={{ '--id': colorForPlayer(state, row.playerId) }}>
            <span>{nameOf(row.playerId)}</span> {row.place ? ordinal(row.place) : ''}
          </li>)}</ol>
        </section>
        {join && <JoinCode small />}
      </div>
    </main>
  }

  if (!poker) return <main class="board poker-room">
    <div class="felt felt--board felt--stage"><div class="felt__cloth" aria-hidden="true" /><div class="felt__lamp felt__lamp--centre" aria-hidden="true" />
      <section class="poker-final">
        <FeltMark text="Party Buzzer" class="poker-logo__name" />
        <FeltMark text="No-limit Hold'em" class="poker-logo__game" />
        <p class="poker-waiting">{session.phase === 'ready' ? (session.checkpoint ? `Resumes from ${session.checkpoint.label}` : 'Next up') : 'Shuffling up'}</p>
        <p class="poker-rules">{POKER_RULES}</p>
      </section>
      {join && <JoinCode small />}
    </div>
  </main>

  const busting = new Set(moment?.at === 'bust' ? moment.players : [])
  const call = handCall(poker)
  const winners = new Set(called ? call?.winners.map((winner) => winner.player) : [])
  const top = call ? callLeaders(poker, call) : []
  const five = new Set(called ? poker.showdown?.find((pot) => pot.winners.includes(top[0]?.player))?.five ?? [] : [])
  const plays = (card: string, hand = [...five]) => madeCards(hand).made.includes(card) ? 'poker-card--win' : 'poker-card--dim'
  const handOf = (player: PlayerId) => poker.showdown?.find((pot) => pot.winners.includes(player))?.five ?? []
  const rest = call?.winners.filter((winner) => !top.includes(winner)) ?? []
  const turnedUp = (player: PlayerId) => moment?.at === 'runout' ? !runOrder.current.order.includes(player) || runOrder.current.order.indexOf(player) < tabled : moment?.at !== 'showdown' || moment.players.indexOf(player) < moment.turned
  const owed = (i: number) => paid.hand === poker.handNo && paid.seats.includes(i) ? 0 : call?.winners.find((winner) => winner.player === seats[i].player)?.amount ?? 0
  const potTotal = poker.pots.reduce((a, b) => a + b, 0)
  const held = oddsShown(oddsSeen.current, poker, turned.hand === poker.handNo ? turned.cards : 0)
  oddsSeen.current = held.seen
  const shover = shove && poker.feed.some((entry) => entry.id === shove.id) ? seatIndex(shove.player) : -1
  const actor = shover >= 0 ? shover : seatIndex(poker.actor)
  const facing = finalists?.hand === poker.handNo ? [...finalists.players].sort((a, b) => (spots[seatIndex(a)]?.x ?? 0) - (spots[seatIndex(b)]?.x ?? 0)) : null
  const actorId = actor >= 0 ? seats[actor].player : null
  const tagged = (seat: PokerSeatView) => !busting.has(seat.player) && !winners.has(seat.player) && allInThisHand(poker, moment!, seat.player)
  const waits = (i: number) => called ? !winners.has(seats[i].player) && !busting.has(seats[i].player) : actor >= 0 && actor !== i
  const newest = newestShove(poker)

  const pitches = [...times.values()].flat().sort((a, b) => a - b)
  const dealtAt = deal.current?.at ?? null
  const dealDelay = (i: number, k: 0 | 1) => {
    const at = times.get(i)?.[k]
    return dealtAt === null || at === undefined ? null : Math.max(0, dealtAt + at - performance.now())
  }
  const dealtTo = (i: number): [Frame[], Frame[]] | null => {
    if (dealtAt === null || !times.has(i)) return null
    const cached = paths.current.deals.get(i)
    if (cached) return cached
    const delays = times.get(i)!
    const names: Box = { left: centre.x - cardW * 2.4, right: centre.x + cardW * 2.4, top: centre.y - cardW * (BAND.call + 0.7), bottom: centre.y + cardW * 0.45 }
    const flights = ([0, 1] as const).map((k) => {
      const spot = scatter(holeOf(i, k), cardW, mulberry32(seedOf(poker.handNo, i, k, 'land')))
      return pitch(dealer, spot, mulberry32(seedOf(poker.handNo, i, k)), undefined, duo ? bowAround(dealer, spot, [names], cardW * 0.75) : undefined)
    })
    const react = RECEIVE.reactMs[0] + (RECEIVE.reactMs[1] - RECEIVE.reactMs[0]) * mulberry32(seedOf(poker.handNo, i, 'react'))()
    const collect = delays[1]! + flights[1][flights[1].length - 1].t + react
    const pair = ([0, 1] as const).map((k) => {
      const lands = flights[k][flights[k].length - 1].t
      const pitched = pitches.indexOf(times.get(i)![k])
      return receive(flights[k], holeOf(i, k), collect - delays[k]!, mulberry32(seedOf(poker.handNo, i, 'tap')))
        .map((f) => ({ ...f, z: f.t < lands ? 10 + pitched : 2 }))
    }) as [Frame[], Frame[]]
    paths.current.deals.set(i, pair)
    return pair
  }
  const dealDownAt = duel && dealtAt !== null
    ? dealtAt + Math.max(...[...times].flatMap(([i, at]) => ([0, 1] as const).map((k) => at[k] + (dealtTo(i)?.[k].find((f) => f.z === 2)?.t ?? 0))))
    : null
  dealDown.current = dealDownAt
  const heroLeaves = (hero?.kind === 'allin' && shover < 0) || (hero?.kind === 'headsup' && (!duel || (dealDownAt !== null && performance.now() >= dealDownAt)))
  const incomingBet = new Set(ghosts.filter((g) => g.kind === 'bet').map((g) => g.seat))
  const pushing = poker.phase === 'showdown' || poker.phase === 'muck'
  const potShown = !pushing || !called || pot.current.wins.length > 0
  const inPlay = potInPlay(poker)

  const allIn = moment?.at === 'allIn' || moment?.at === 'runout'
  const settled = !!decision && shover < 0 && (decided === decideKey || !spoken)
  const passed = settled || moment?.at === 'runout' || moment?.at === 'showdown'
  const amounts = amountPlaces()
  const turning = (i: number) => !reducedMotion() && !!seats[i].cards && seenDown.current.cards.has(`${i}-0`) && !(upDone.hand === poker.handNo && upDone.seats.includes(i))
  const handsUp = moment?.at === 'runout' && tabled >= runOrder.current.order.length && !seats.some((_, i) => turning(i))
  const shownCards = turned.hand === poker.handNo ? turned.cards : 0
  const chances = handsUp && held.odds ? Object.fromEntries(Object.entries(held.odds).filter(([, chance]) => chanceWords(chance, shownCards) !== null)) : null
  const leads = runoutLeaders(chances, shownCards)
  const showGrow = seats.some((seat) => seat.cards && !seat.folded && !seat.busted) ? placeShown().grow : SHOW.grow
  return <main class={`board poker-room ${allIn ? 'poker-room--allin' : ''}`} style={{ '--glide': `${HEADS_UP_GLIDE_MS}ms` }}>
    <div class="felt felt--board felt--stage" ref={tableRef}>
      <div class="felt__cloth" aria-hidden="true" />
      <div class="felt__lamp felt__lamp--centre" aria-hidden="true" />
      {leads.map((player, k) => spots[seatIndex(player)] && <div key={`lead-${k}`} class="felt__lamp felt__lamp--seat" aria-hidden="true"
        style={{ transform: `translate(${spots[seatIndex(player)].x}px, ${spots[seatIndex(player)].y}px) translate(-50%, -50%)`, '--id': colorForPlayer(state, player) }} />)}
      {actor >= 0 && <div class="felt__lamp felt__lamp--seat" aria-hidden="true" style={{ transform: `translate(${spots[actor].x}px, ${spots[actor].y}px) translate(-50%, -50%)`, '--id': colorForPlayer(state, actorId!) }} />}
      {seats.map((seat, i) => (winners.has(seat.player) || busting.has(seat.player)) && spots[i] && <div key={`lit-${seat.player}`} class={`felt__lamp felt__lamp--seat ${busting.has(seat.player) ? 'felt__lamp--bust' : `felt__lamp--won ${top.some((winner) => winner.player === seat.player) ? '' : 'felt__lamp--side'}`}`} aria-hidden="true"
        style={{ transform: `translate(${spots[i].x}px, ${spots[i].y}px) translate(-50%, -50%)`, '--id': busting.has(seat.player) ? 'var(--tally)' : 'var(--lamp-gold)' }} />)}
      <svg class="felt-line" viewBox={`0 0 ${w || 1} ${h || 1}`} aria-hidden="true">
        <ellipse class="felt-line__shade" cx={centre.x} cy={centre.y - 1} rx={lineRx} ry={lineRy} />
        <PaintPile id="line-pile" />
        <ellipse class="felt-line__sheen" filter="url(#line-pile)" cx={centre.x} cy={centre.y} rx={lineRx} ry={lineRy} />
      </svg>

      {w > 0 && <div class="poker-layer" data-overlap style={{ '--card-w': `${cardW}px`, '--show-grow': showGrow, '--lamp-x': centre.x, '--lamp-y': centre.y, '--lamp-reach': Math.hypot(w, h) / 2 }}>
        {puck && <Piece key="puck" pose={{ ...puck, rot: 0 }} class="poker-piece--glide"><DealerPuck rest={called} /></Piece>}

        {poker.board.map((card, i) => {
          const move = laid.current?.cards[i]
          const hand = poker.handNo
          const landed = () => setTurned((seen) => seen.hand === hand && seen.cards > i ? seen : { hand, cards: i + 1 })
          return <Piece key={`${poker.handNo}-b${i}`} pose={board(i)} frames={move?.frames} delay={move?.delay} done={landed} sound={i === 1 || i === 2 ? undefined : LAID}>
            <PlayingCard card={card} up hinge={move?.hinge} class={five.size ? plays(card) : ''} />
          </Piece>
        })}

        {potTotal > 0 && potShown && <Piece key={`pot-${poker.handNo}`} pose={{ ...potAt, rot: 0 }}>
          <Corral at={potAt} lamp={centre} chipW={chipW} stacks={pot.current.stacks.map((stack, k) => {
            const landing = pot.current.landing.filter((land) => land.stack === k)
            const { x, y } = potStackAt(stack)
            return { x: x - potAt.x, y: y - potAt.y, chips: stack.chips, pending: landing.length ? stack.chips.length - Math.min(...landing.map((land) => land.base)) : 0 }
          })} />
        </Piece>}

        {seats.map((seat, i) => seat.busted || seat.folded || (gliding && dealtAt !== null) ? null : ([0, 1] as const).map((k) => {
          const delay = dealDelay(i, k)
          const frames = dealtTo(i)?.[k] ?? null
          const won = winners.has(seat.player)
          const card = turnedUp(seat.player) ? seat.cards?.[k] ?? null : null
          const side = travels.indexOf(seat.player)
          const mark = card && five.size ? (!won ? 'poker-card--lost' : side >= 0 ? plays(card, handOf(seat.player)) : '') : ''
          const glow = won && five.size && side >= 0 ? colorForPlayer(state, seat.player) : undefined
          if (!card) {
            seenDown.current.cards.add(`${i}-${k}`)
            return <Piece key={`${poker.handNo}-${i}-${k}`} pose={holeOf(i, k)} frames={frames} delay={delay ?? 0} hiddenFirst sound={k ? DEALT_SECOND : DEALT} class={frames ? 'poker-piece--dealt' : ''}>
              <PlayingCard card={null} up={false} />
            </Piece>
          }
          if (side >= 0) {
            const at = callSeen.current.at
            return <Piece key={`${poker.handNo}-${i}-${k}-call`} pose={calledAt(side, k)} frames={at === null ? null : travelOf(i, k, side)} delay={at === null ? 0 : Math.max(0, at + CALL.afterMs - performance.now())}>
              <PlayingCard card={card} up glow={glow} class={mark} />
            </Piece>
          }
          const shown = shownOf(i)[k]
          if (seenDown.current.cards.has(`${i}-${k}`) && !reducedMotion()) {
            const hand = poker.handNo
            const up = () => setUpDone((seen) => seen.hand === hand && seen.seats.includes(i) ? seen : { hand, seats: [...(seen.hand === hand ? seen.seats : []), i] })
            return <Piece key={`${poker.handNo}-${i}-${k}-up`} pose={shown.rest} frames={shown.frames} done={up} sound={k ? undefined : SHOWN}>
              <PlayingCard card={card} up hinge={shown.hinge} class={`poker-card--shown ${mark}`} />
            </Piece>
          }
          return <Piece key={`${poker.handNo}-${i}-${k}`} pose={shown.rest}>
            <PlayingCard card={card} up class={`poker-card--shown ${mark}`} />
          </Piece>
        }))}

        {seats.map((seat, i) => {
          const waiting = seat.bet ? undefined : pot.current.landing.find((land) => land.seat === i && !land.sent && !land.straight)
          const sliding = ghosts.find((g) => g.kind === 'bet' && g.seat === i)
          return waiting && <Piece key={`bet-${i}`} pose={{ ...betOf(i), rot: 0 }}>
            <span class="poker-bet"><ChipStack chips={waiting.chips} pending={sliding ? sliding.chips!.length - sliding.held! : 0} /></span>
          </Piece>
        })}
        {seats.map((seat, i) => seat.bet > 0 && <Piece key={`bet-${i}`} pose={{ ...betOf(i), rot: 0 }}>
          {(({ chips, top } = piles.current.get(i) ?? { chips: chipStack(seat.bet), top: 0 }) => <span class={`poker-bet poker-bet--${amounts.get(i)}`} style={{ '--n': chips.length }}>
            <ChipStack chips={chips} pending={incomingBet.has(i) ? top : 0} /><span class="poker-bet__amount" style={{ visibility: incomingBet.has(i) ? 'hidden' : undefined }}>{seat.bet.toLocaleString()}</span></span>)()}
        </Piece>)}

        {ghosts.map((g) => {
          const gone = () => setGhosts((all) => all.filter((other) => other.key !== g.key))
          const hand = poker.handNo
          const arrived = g.kind === 'fold' ? () => (g.sound && audio.play('poker-poof'), setGhosts((all) => all.map((other) => other.key === g.key ? { ...other, popping: true } : other))) : g.stay ? () => setPaid((seen) => ({ hand, seats: [...(seen.hand === hand ? seen.seats : []), g.seat!] })) : () => {
            pot.current.landing = pot.current.landing.filter((land) => land.key !== g.key)
            const sent = g.kind === 'bet' ? sendLandings(new Set(ghostsNow.current.filter((other) => other.kind === 'bet' && other.key !== g.key).map((other) => other.seat!))) : []
            const pushed = pot.current.landing.length || !payingNow.current ? [] : pushPot()
            setGhosts((all) => [...all.filter((other) => other.key !== g.key), ...sent, ...pushed])
          }
          return <Piece key={g.key} pose={g.pose} frames={g.frames} delay={g.delay} hiddenFirst sound={g.sound} done={arrived}>
            {g.kind === 'fold'
              ? <span class={`poker-fold ${g.popping ? 'fx-poof' : ''}`} onAnimationEnd={g.popping ? gone : undefined}><PlayingCard card={null} up={false} /></span>
              : g.kind === 'bet'
                ? <span class="poker-bet"><ChipStack chips={g.chips} held={g.held} /><span class="poker-bet__amount" style={{ visibility: 'hidden' }}>{seats[g.seat!]?.bet.toLocaleString()}</span></span>
                : g.corral
                  ? <Corral stacks={g.corral} at={g.pose} lamp={centre} chipW={chipW} />
                  : <ChipStack amount={g.amount} chips={g.chips} held={g.held} pending={g.pending} />}
          </Piece>
        })}
      </div>}

      {seats.map((seat, i) => {
        const spot = spots[i]
        if (!spot) return null
        if (spot.rail) return <div key={seat.player} class={`poker-seat poker-seat--rail ${glide ? 'poker-seat--glide' : ''}`} style={{ transform: `translate(${spot.x}px, ${spot.y}px) translate(-50%, -50%)`, '--id': colorForPlayer(state, seat.player), '--rail-w': `${RAIL.gap * w}px` }}>
          <p class="poker-seat__rail"><span>{nameOf(seat.player)}</span> {seat.place ? ordinal(seat.place) : ''}</p>
        </div>
        const won = winners.has(seat.player)
        const odds = chances?.[seat.player]
        const words = odds === undefined ? null : chanceWords(odds, shownCards)
        return <div key={seat.player}
          class={`poker-seat ${glide ? 'poker-seat--glide' : ''} ${actor === i ? 'poker-seat--turn' : ''} ${waits(i) ? 'poker-seat--waits' : ''} ${seat.folded ? 'poker-seat--folded' : ''} ${seat.busted || busting.has(seat.player) ? 'poker-seat--out' : ''} ${low(i) ? 'poker-seat--low' : ''}`}
          style={{ transform: `translate(${spot.x}px, ${spot.y}px) translate(-50%, -50%)`, '--id': colorForPlayer(state, seat.player) }}
        >
          <div key={won ? `w${poker.handNo}` : 'seat'} class={won ? 'fx-tada' : ''}>
            <p class="poker-seat__name">{nameOf(seat.player)}{actor === i && shover < 0 && poker.actBy &&
              <SeatClock until={poker.actBy} total={(seat.away ? 2 : session.options.shotSec) * 1000} now={now} quiet={seat.away} side={spot.x > centre.x + 1 ? 'right' : 'left'} />}</p>
            {tagged(seat)
              ? <p key="allin" class={`poker-allin fx-zoom ${handsUp ? 'poker-allin--quiet' : seat.player === newest ? 'poker-allin--lit' : ''}`}>All in</p>
              : <p class="poker-seat__stack">{seat.busted || busting.has(seat.player) ? '' : <Chips amount={seat.stack - owed(i)} ms={POKER_BEATS.countMs} />}</p>}
            {words
              ? <p class={`poker-odds ${leads.includes(seat.player) ? 'poker-odds--lead' : ''}`}><b class="readout">{words}</b><i style={{ '--p': odds }} /></p>
              : won && !owed(i) ? <p key={`won-${poker.handNo}`} class="poker-seat__won fx-rubber-stamp">+{call!.winners.find((winner) => winner.player === seat.player)!.amount.toLocaleString()}</p> : seat.away && <p class="poker-seat__away">Away</p>}
            {won && <Burst kind="stars" />}
          </div>
          {(seat.busted || busting.has(seat.player)) && <span key="out" class={`poker-seat__out fx-rubber-stamp ${busting.has(seat.player) ? 'poker-seat__out--fresh' : ''}`} data-overlap={busting.has(seat.player) || undefined}>{(seat.place ?? moment?.place) ? `Out in ${ordinal((seat.place ?? moment?.place)!)}` : 'Out'}</span>}
        </div>
      })}

      <div class="poker-centre" style={{ transform: `translate(${hero ? centre.x : callX}px, ${centre.y - cardW * BAND.call}px) translate(-50%, -50%)` }}>
        {hero ? <p key={hero.key} class={`poker-hero poker-hero--${hero.kind} ${heroLeaves ? 'fx-fade fx-fade--out' : 'fx-hero-slam-glow'}`} style={hero.delay && !heroLeaves ? { animationDelay: `${hero.delay}ms`, animationFillMode: 'backwards' } : undefined}
          onAnimationEnd={heroLeaves ? () => setHeroes((all) => all.filter((other) => other.key !== hero.key)) : undefined}>{hero.text}</p> : called && call ? <p key={`call-${poker.handNo}`} class={`poker-hero poker-hero--call fx-hero-slam-glow ${top.length > 1 ? 'poker-hero--shared' : ''}`}>
          {top.map((winner, k) => <span key={winner.player}>{k > 0 && <i>&amp;</i>}<b style={{ color: colorForPlayer(state, winner.player) }}>{nameOf(winner.player)}</b></span>)}
        </p> : inPlay > 0 && !called && <p ref={potRow} class="poker-pot" style={{ paddingLeft: `${chipW * PILE.slot}px` }}>
          <span class="poker-pot__word">Pot</span>
          <span class="poker-pot__amount"><Chips key={poker.handNo} amount={inPlay} /></span>
        </p>}
      </div>
      {facing && <p key={`duel-${poker.handNo}`} class={`poker-duel fx-fade ${final ? '' : 'fx-fade--out'}`} onAnimationEnd={final ? undefined : () => setFinalists(null)}
        style={{ transform: `translate(${centre.x}px, ${centre.y}px) translate(-50%, -50%)` }}>
        {facing.map((id, k) => <span key={id}>{k > 0 && <i>v</i>}<b style={{ color: colorForPlayer(state, id) }}>{nameOf(id)}</b></span>)}
      </p>}
      <div ref={lineRow} class="poker-line" style={{ transform: `translate(${callX}px, ${centre.y + cardW * BAND.line}px) translate(-50%, -50%)` }}>
        {called && call ? <div key={`won-${poker.handNo}`} class="poker-line__won fx-fade">
          <p><b>{top[0].hand ?? 'Takes the pot'}</b> {top.every((win) => win.amount === top[0].amount)
            ? `+${top[0].amount.toLocaleString()}${top.length > 1 ? ' each' : ''}`
            : `${top.reduce((sum, win) => sum + win.amount, 0).toLocaleString()} split`}</p>
          {rest.length > 0 && <p class="poker-line__rest">{rest.map((winner) => <span key={winner.player}>
            <b style={{ color: colorForPlayer(state, winner.player) }}>{nameOf(winner.player)}</b>{winner.hand ? ` · ${winner.hand}` : ''} +{winner.amount.toLocaleString()}
          </span>)}</p>}
        </div> : <>
          {spoken && !(passed && reducedMotion()) && <p key={passed ? `${spoken.id}-out` : spoken.id} class={`poker-line__said fx-fade ${passed ? 'fx-fade--out' : ''}`}>
            <span style={{ color: colorForPlayer(state, spoken.player!) }}>{nameOf(spoken.player!)}</span> {feedLine(spoken, () => '').trim()}
          </p>}
          {settled && <p key={`to-${decideKey}:${decision.player}`} class="poker-line__said fx-fade">
            <span style={{ color: colorForPlayer(state, decision.player) }}>{nameOf(decision.player)}</span> {decision.words}
          </p>}
        </>}
      </div>
      {floats.map((f) => {
        const i = seatIndex(f.player)
        if (i < 0 || !spots[i]) return null
        return <p key={f.key} class="poker-float fx-rise" style={{ left: `${spots[i].x}px`, top: `${spots[i].y - cardW}px`, '--id': colorForPlayer(state, f.player) }}>{f.text}</p>
      })}
      {join && <JoinCode small />}
    </div>

    <header class="poker-hud">
      <span class="chip">{place}</span>
      <p class="poker-hud__blinds">Blinds <span class="poker-hud__num">{poker.sb} / {poker.bb}</span></p>
      <p class="poker-hud__next">Up in <LevelClock until={poker.nextLevelAt} now={now} /></p>
    </header>
  </main>
}
