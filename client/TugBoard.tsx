import { useEffect, useRef, useState } from 'preact/hooks'
import type { MinigameFrame, PlayerId, TugSide } from '../shared/protocol.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { MatchClock, MatchCount, lastSecond, useOnChange } from './MatchClock.tsx'
import { matchFrame } from './minigame-info.ts'
import { tugVerdict } from './match-words.ts'
import { useAudio } from './audio/context.tsx'
import { reduced } from './fx.tsx'
import {
  CENTRE, CORD, FIELD_H, FIELD_W, MARK_DISTANCE, NO_CROSSING, POST_FOOT, POST_TOP, PULSE_MS, RIBBON, ROPE_Y,
  easeToward, follow, glowNear, kick, lean, pulse, stations, tense as strained, watchCrossing, type Crossing, type Rope,
} from './tug.ts'
import { colorForPlayer, playerName } from './ui.ts'

type BoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'tug' }>

const METER_MS = 120
const AWARD_AFTER_WIN_MS = 800
const TIME_MS = 900
const COUNT_Y = ROPE_Y - 80
const CALL_Y = ROPE_Y - 118
const HOW_Y = ROPE_Y - 66
const WASH_FADE = 90

type Drawn = { rope: Rope; lean: Rope; effort: [number, number]; tense: boolean; arrived: boolean; t: number; decidedAt: number }
type Marks = { seen: Record<PlayerId, number>; kickAt: Record<PlayerId, number>; pulseAt: Record<PlayerId, number> }

const atMark = (frame: BoardFrame | null) => (frame?.winner === 0 || frame?.winner === 1) && Math.abs(frame.flag) >= 1

function useDrawn(board: BoardFrame | null, onSwing: () => void): Drawn & { marks: Marks } {
  const [drawn, setDrawn] = useState<Drawn>(() => ({
    rope: { x: board?.flag ?? 0, v: 0 }, lean: { x: 0, v: 0 }, effort: [0, 0], tense: false, arrived: false, t: performance.now(), decidedAt: Infinity,
  }))
  const live = useRef(drawn)
  const marks = useRef<Marks>({ seen: {}, kickAt: {}, pulseAt: {} })
  const target = useRef<BoardFrame | null>(board)
  target.current = board
  const crossing = useRef<Crossing>(NO_CROSSING)
  const swung = useRef(onSwing)
  swung.current = onSwing
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = (t: number) => {
      const dt = t - last
      last = t
      const frame = target.current
      const m = marks.current
      const still = reduced()
      for (const [id, n] of Object.entries(frame?.pulls ?? {})) {
        const was = m.seen[id]
        m.seen[id] = n
        if (was === undefined || n <= was || still) continue
        m.kickAt[id] = t
        if (!(t - (m.pulseAt[id] ?? -Infinity) < PULSE_MS)) m.pulseAt[id] = t
      }
      const won = atMark(frame)
      const aim = won ? Math.sign(frame!.flag) : frame?.flag ?? 0
      const rope = follow(live.current.rope, aim, dt)
      const effort = [0, 1].map((s) => easeToward(live.current.effort[s], frame?.effort[s] ?? 0, dt, METER_MS)) as [number, number]
      if (frame && frame.winner === undefined) {
        const seen = watchCrossing(crossing.current, rope.x, t)
        crossing.current = seen.next
        if (seen.crossed) swung.current()
      }
      const decided = frame?.winner !== undefined
      const arrived = decided && (!won || Math.abs(rope.x) >= 0.98)
      let decidedAt = live.current.decidedAt
      if (arrived && decidedAt === Infinity) decidedAt = t
      const callAt = decidedAt + (won ? 0 : TIME_MS)
      const winner = frame?.winner
      if (live.current.t < callAt && t >= callAt && (winner === 0 || winner === 1) && !still) {
        for (const id of frame!.sides[winner].members) m.kickAt[id] = t
      }
      const hung = lean(live.current.lean, rope.v, dt)
      live.current = { rope, lean: won && arrived && hung.x * frame!.flag < 0 ? { x: 0, v: 0 } : hung, effort, tense: !decided && strained(live.current.tense, effort, rope.v), arrived, t, decidedAt }
      setDrawn(live.current)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return { ...drawn, marks: marks.current }
}

function Plates({ side, s, state, marks, t, lit, knotX, pulls }: {
  side: TugSide
  s: 0 | 1
  state: MinigameBoardProps['state']
  marks: Marks
  t: number
  lit: 'lit' | 'dim' | 'even' | null
  knotX: number
  pulls: Record<PlayerId, number> | null
}) {
  const { width, height, font, at } = stations(side.members.length, s)
  const fits = Math.max(2, Math.floor((width - 14) / (font * 0.5)))
  const away = s ? 1 : -1
  const count = Math.round(font * 1.15)
  const h = height + (pulls ? count : 0)
  return (
    <g class={lit ? `tug-plates is-${lit}` : 'tug-plates'} style={{ color: side.color }}>
      {side.members.map((id, i) => {
        const { x } = at[i]
        const run = pulse(t - (marks.pulseAt[id] ?? -Infinity), x, knotX)
        return run && (
          <g key={`p-${id}`}>
            <linearGradient id={`tug-pulse-${id}`} gradientUnits="userSpaceOnUse" x1={run.tail} y1={ROPE_Y} x2={run.head} y2={ROPE_Y}>
              <stop offset="0" class="tug-pulse__tail" />
              <stop offset="1" class="tug-pulse__head" />
            </linearGradient>
            <line x1={run.tail} y1={ROPE_Y} x2={run.head} y2={ROPE_Y} stroke={`url(#tug-pulse-${id})`} class="tug-pulse" style={{ opacity: run.alpha }} />
          </g>
        )
      })}
      {side.members.map((id, i) => {
        const { x, above } = at[i]
        const px = x + away * kick(t - (marks.kickAt[id] ?? -Infinity))
        const name = playerName(state, id)
        const y = above ? ROPE_Y - 8 - CORD - h : ROPE_Y + 8 + CORD
        const tie = above ? y + h : y
        return (
          <g key={id} class="tug-plate">
            <line x1={x} y1={ROPE_Y + (above ? -8 : 8)} x2={px} y2={tie} class="tug-plate__cord" />
            <rect x={px - width / 2} y={y} width={width} height={h} rx="6" class="tug-plate__face" />
            <text x={px} y={y + height / 2 + font * 0.36} class="tug-plate__name" style={{ fontSize: `${font}px` }}>
              {name.length > fits ? `${name.slice(0, fits - 1)}…` : name}
            </text>
            {pulls && <text x={px} y={y + height + count / 2 - 2} class="tug-plate__pulls fx-fade" style={{ fontSize: `${font}px` }}>{Math.round(pulls[id] ?? 0)}</text>}
            <circle cx={px} cy={tie} r="6" fill={colorForPlayer(state, id)} class="tug-plate__knot" />
          </g>
        )
      })}
    </g>
  )
}

export function TugBoard({ state, frame, now, join, audio: audioProp }: MinigameBoardProps) {
  const ctxAudio = useAudio()
  const audio = audioProp ?? ctxAudio
  const session = state.minigame!
  const live = matchFrame(frame, 'tug', 'board', session.matchId)
  const seen = useRef<BoardFrame | null>(null)
  if (live) seen.current = live
  const board = live ?? (seen.current?.matchId === session.matchId ? seen.current : null)
  const { rope, lean: hang, tense, arrived, t, decidedAt, marks } = useDrawn(board, () => audio.play('stamp', { rateScale: 1.335 }))
  const winner = arrived ? board?.winner : undefined

  useOnChange(session.phase, (phase) => {
    if (phase === 'results' && session.results?.some((r) => r.points > 0)) audio.play('award', { offsetMs: AWARD_AFTER_WIN_MS })
  })
  useOnChange(winner, (w) => { if (w === 0 || w === 1) audio.play('podium') }, board?.winner)

  if (session.phase === 'results' && !board) {
    const results = session.results ?? []
    const won = results.filter((r) => r.points > 0)
    const rest = results.filter((r) => r.points <= 0)
    const ending = tugVerdict(state, null)
    const row = (r: (typeof results)[number]) => (
      <li key={r.playerId}>
        <span>{playerName(state, r.playerId)}</span>
      </li>
    )
    return (
      <main class="tug-results">
        <p class="eyebrow">Tug of war</p>
        <h2 class="tug-results__verdict" style={{ color: ending?.color }}>
          {ending?.text ?? (won.length ? 'Winners' : 'Match over')}
        </h2>
        <div class="tug-results__lists">
          {won.length > 0 && <ol class="tug-results__list fx-rise">{won.map(row)}</ol>}
          {rest.length > 0 && <ol class="tug-results__list tug-results__rest">{rest.map(row)}</ol>}
        </div>
        {join && <JoinCode small />}
      </main>
    )
  }

  const sides = board?.sides
  const decided = winner !== undefined
  const reached = atMark(board)
  const called = decided && t >= decidedAt + (reached ? 0 : TIME_MS)
  const won = called && (winner === 0 || winner === 1) ? winner : undefined
  const counting = session.phase === 'countdown'
  const lastFive = decided ? 0 : lastSecond(session, now, board?.endsAt ?? session.endsAt)
  const knotX = CENTRE + rope.x * MARK_DISTANCE
  const ahead = rope.x < 0 ? 0 : 1
  const post = (s: number) => CENTRE + (s ? MARK_DISTANCE : -MARK_DISTANCE)
  const call = !decided || !sides ? null
    : !called ? { name: 'Time' }
    : won === undefined ? { name: 'Draw', how: 'level at time' }
    : { name: sides[won].name, how: reached ? 'wins at the mark' : 'wins on time', color: sides[won].color }
  const edge = won === undefined ? 0 : won ? FIELD_W + 60 : -60

  return (
    <main class="tug-board">
      <header class="tug-board__header">
        <strong>Tug of war</strong>
        <MatchClock session={session} now={now} endsAt={board?.endsAt ?? session.endsAt} hidden={decided} />
      </header>
      <svg class="tug-field" data-overlap viewBox={`0 0 ${FIELD_W} ${FIELD_H}`} aria-label="Tug of war rope">
        {won !== undefined && (
          <>
            <linearGradient id="tug-wash" gradientUnits="userSpaceOnUse" x1={edge} y1="0" x2={post(won) + (won ? 1 : -1) * WASH_FADE} y2="0" style={{ color: sides![won].color }}>
              <stop offset="0" class="tug-field__wash-edge" />
              <stop offset="1" class="tug-field__wash-end" />
            </linearGradient>
            <rect x={won ? CENTRE : -CENTRE} y={-FIELD_H} width={FIELD_W} height={3 * FIELD_H} fill="url(#tug-wash)" class="fx-fade" />
          </>
        )}
        <line x1={CENTRE} y1={counting || call ? ROPE_Y + 8 : POST_TOP} x2={CENTRE} y2={POST_FOOT} class="tug-field__centre" />
        {lastFive > 0 && <line key={lastFive} x1={CENTRE} y1={POST_TOP} x2={CENTRE} y2={POST_FOOT} class="tug-field__beat match-pulse" />}
        {[0, 1].map((s) => {
          const x = post(s)
          const near = won === s && reached ? 1 : (s === 0) === (rope.x < 0) ? glowNear(rope.x) : 0
          return (
            <g key={s} style={{ color: sides?.[s].color ?? 'var(--dim)' }}>
              {near > 0 && <line x1={x} y1={POST_TOP} x2={x} y2={POST_FOOT} class="tug-field__glow" style={{ opacity: near }} />}
              <line x1={x} y1={POST_TOP} x2={x} y2={POST_FOOT} class="tug-field__mark" />
              {sides && <text x={x} y={POST_TOP - 18} class="tug-field__side">{sides[s].name}</text>}
            </g>
          )
        })}
        <line x1="-800" y1={ROPE_Y} x2="2400" y2={ROPE_Y} class="tug-field__rope" />
        {sides && (won !== undefined && reached
          ? <line x1="-800" y1={ROPE_Y} x2="2400" y2={ROPE_Y} class="tug-field__lead" style={{ color: sides[won].color }} />
          : <line x1={CENTRE} y1={ROPE_Y} x2={knotX} y2={ROPE_Y} class="tug-field__lead" style={{ color: sides[ahead].color }} />)}
        <defs>
          <pattern id="tug-twist" patternUnits="userSpaceOnUse" width="18" height="16" patternTransform={`translate(${rope.x * MARK_DISTANCE} ${ROPE_Y - 8}) skewX(-35)`}>
            <rect width="5" height="16" class="tug-field__twist" />
          </pattern>
        </defs>
        <rect x="-800" y={ROPE_Y - 8} width="3200" height="16" fill="url(#tug-twist)" />
        {sides?.map((side, s) => (
          <Plates key={s} side={side} s={s as 0 | 1} state={state} marks={marks} t={t} knotX={knotX}
            lit={!called ? null : won === undefined ? 'even' : won === s ? 'lit' : 'dim'}
            pulls={called ? board?.pulls ?? null : null} />
        ))}
        <g transform={`translate(${knotX} ${ROPE_Y})`}>
          <g transform={`rotate(${hang.x})`}>
            <g class={tense ? 'tug-flag is-tense' : 'tug-flag'}>
              <path d={`M ${-RIBBON.top} 8 L ${RIBBON.top} 8 L ${RIBBON.foot} ${RIBBON.long} L 0 ${RIBBON.notch} L ${-RIBBON.foot} ${RIBBON.long} Z`} class="tug-flag__ribbon" />
            </g>
          </g>
          <circle r="15" class="tug-flag__knot" />
        </g>
        <MatchCount session={session} now={now} x={CENTRE} y={COUNT_Y} />
        {call && (
          <g key={call.name} data-handover-headline>
            <text x={CENTRE} y={CALL_Y} class={`match-count tug-call__name ${called ? 'fx-tada' : 'fx-pop'}`} style={{ fill: call.color, fontSize: `${Math.min(110, Math.floor(1100 / call.name.length))}px` }}>
              {call.name}
            </text>
            {call.how && <text x={CENTRE} y={HOW_Y} class="tug-call__how fx-fade">{call.how}</text>}
          </g>
        )}
      </svg>
      {join && <JoinCode small />}
    </main>
  )
}
