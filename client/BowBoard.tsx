import './bow-board.css'
import type { MinigameFrame } from '../shared/protocol.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { MatchClock, MatchCount, lastSecond } from './MatchClock.tsx'
import { scoreless } from './match-words.ts'
import { matchFrame } from './minigame-info.ts'
import { colorForPlayer, playerName } from './ui.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Burst, reduced, useDelta } from './fx.tsx'
import { play } from './sound.ts'
import { bowShape } from './bow-shape.ts'
import { bowCall, bowEvents, bowLeaders, bowLit, callSize, settleSlots, stampSpots, type BowEvent } from './bow-board.ts'

type BoardFrame = Extract<MinigameFrame, { role: 'board'; id: 'bow' }>

const SHAFT = 48
const MOMENT_MS = 900
const MOMENTS_MAX = 12
const STAMP_DROP_MS = 200
const AWARD_GAP_MS = 600
const CLIMB_GAP_MS = 1500
const STREAK_FALLBACK_MS = 2000
const CALL_FALLBACK_MS = 1000
const PLATE_Y = 955
const CALL_FROM = { x: 800, y: 800 }

type Point = { x: number; y: number }
type Hit = Extract<BowEvent, { kind: 'hit' }>
type Moment = { id: number; event: Exclude<BowEvent, { kind: 'lead' }>; angle: number; slot: number; still: boolean }
type HitMoment = Moment & { event: Hit }
const isHit = (m: Moment): m is HitMoment => m.event.kind === 'hit'
type Streak = { id: number; playerId: string; from: Point; to: Point; skip: number; held: number }
type Shown = { moments: Moment[]; leads: Record<string, number>; edge: string[]; streaks: Streak[]; scores: Record<string, number> }

function useMoments(board: BoardFrame | null) {
  const [shown, setShown] = useState<Shown>({ moments: [], leads: {}, edge: [], streaks: [], scores: {} })
  const prev = useRef<BoardFrame | null>(null)
  const count = useRef(0)
  const flying = useRef<Streak[]>([])
  const latest = useRef<BoardFrame['players']>([])
  const heard = useRef({ award: -Infinity, climb: -Infinity })
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const later = (ms: number, run: () => void) => {
    const timer = setTimeout(() => { timers.current.delete(timer); run() }, ms)
    timers.current.add(timer)
  }
  const cue = (name: 'award' | 'climb', gap: number) => {
    const t = performance.now()
    if (t - heard.current[name] < gap) return
    heard.current[name] = t
    play(name)
  }
  const lit = () => bowLit(latest.current, flying.current)
  const scores = () => Object.fromEntries(latest.current.map((p) => [p.id, flying.current.find((f) => f.playerId === p.id)?.held ?? p.score]))
  const launch = (streaks: Streak[]) => {
    flying.current = streaks
    for (const streak of streaks) later(STREAK_FALLBACK_MS, () => { arrive(streak.id, streak.playerId); fade(streak.id) })
  }
  const arrive = (id: number, playerId: string) => {
    if (!flying.current.some((f) => f.id === id)) return
    flying.current = flying.current.filter((f) => f.id !== id)
    const arrived = bowLeaders(latest.current).includes(playerId)
    if (arrived) cue('climb', CLIMB_GAP_MS)
    const edge = lit()
    setShown((s) => ({
      ...s, edge, scores: scores(),
      leads: arrived ? { ...s.leads, [playerId]: ++count.current } : s.leads,
    }))
  }
  const fade = (id: number) => setShown((s) => s.streaks.some((x) => x.id === id) ? { ...s, streaks: s.streaks.filter((x) => x.id !== id) } : s)
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useLayoutEffect(() => {
    if (!board) return
    const before = prev.current
    const events = bowEvents(before, board)
    prev.current = board
    const leaders = bowLeaders(board.players)
    latest.current = board.players
    const still = reduced()
    const hits: Omit<Moment, 'slot'>[] = []
    const streaks: Streak[] = []
    for (const event of events) {
      if (event.kind === 'lead') {
        if (still) { cue('climb', CLIMB_GAP_MS); continue }
        const origin = board.players.find((p) => p.id === event.playerId)!.origin
        streaks.push({ id: ++count.current, playerId: event.playerId, from: event.at, to: { x: origin.x, y: PLATE_Y }, skip: clearOf(board.targets, event.at, { x: origin.x, y: PLATE_Y }), held: before?.players.find((p) => p.id === event.playerId)?.score ?? 0 })
        continue
      }
      if (event.kind === 'clank') {
        hits.push({ id: ++count.current, event, angle: 0, still })
        continue
      }
      if (event.points === 30) cue('award', AWARD_GAP_MS)
      const angle = board.arrows.find((arrow) => arrow.id === event.arrowId)?.angle ?? -Math.PI / 2
      hits.push({ id: ++count.current, event, angle, still })
    }
    const kept = streaks.length ? flying.current : flying.current.filter((f) => leaders.includes(f.playerId))
    const lost = kept.length < flying.current.length
    if (lost) flying.current = kept
    if (streaks.length) launch(streaks)
    const edge = lit()
    const shownScores = scores()
    setShown((s) => {
      if (!hits.length && !streaks.length && !lost && edge.join() === s.edge.join() && JSON.stringify(shownScores) === JSON.stringify(s.scores)) return s
      const moments = [...s.moments]
      for (const hit of hits) {
        const target = hit.event.kind === 'hit' ? hit.event.target : null
        const disc = board.targets.find((t) => t.id === target)
        const same = moments.filter((m) => isHit(m) && m.event.target === target)
        if (same.length >= (disc ? stampSpots(disc, board.targets).length : 1)) moments.splice(moments.indexOf(same[0]), 1)
        const taken = new Set(moments.filter((m) => isHit(m) && m.event.target === target).map((m) => m.slot))
        let slot = 0
        while (taken.has(slot)) slot++
        moments.push({ ...hit, slot })
      }
      return { ...s, moments: moments.slice(-MOMENTS_MAX), streaks: streaks.length ? streaks : s.streaks.filter((x) => kept.some((k) => k.id === x.id)), edge, scores: shownScores }
    })
    for (const hit of hits) later(MOMENT_MS, () => setShown((s) => {
      const moments = s.moments.filter((m) => m.id !== hit.id)
      return { ...s, moments: hit.still ? moments : settleSlots(moments, (m) => isHit(m) ? m.event.target : null) }
    }))
  }, [board])
  return { ...shown, arrive, fade }
}

function useCall(on: boolean, winners: string[]) {
  const [call, setCall] = useState<{ lines: string[]; gold: string[] }>({ lines: [], gold: [] })
  useLayoutEffect(() => {
    if (!on) { setCall({ lines: [], gold: [] }); return }
    if (reduced()) { setCall({ lines: [], gold: winners }); return }
    setCall({ lines: winners, gold: [] })
    const timer = setTimeout(() => setCall({ lines: [], gold: winners }), CALL_FALLBACK_MS)
    return () => clearTimeout(timer)
  }, [on, winners.join()])
  const land = (id: string) => setCall((c) => c.gold.includes(id) ? c : { ...c, gold: [...c.gold, id] })
  const end = (id: string) => setCall((c) => ({ ...c, lines: c.lines.filter((x) => x !== id) }))
  return { ...call, land, end }
}

function Call({ stamp, name }: { stamp: string; name: string }) {
  return (
    <g data-handover-headline>
      <text x={800} y={690} class="match-count bow-call__name fx-pop" style={{ fontSize: `${callSize(name)}px` }}>{name}</text>
      <text x={800} y={762} class="bow-call__stamp fx-rubber-stamp">{stamp}</text>
    </g>
  )
}

function clearOf(targets: BoardFrame['targets'], from: Point, to: Point) {
  const reach = Math.hypot(to.x - from.x, to.y - from.y) || 1
  const ux = (to.x - from.x) / reach
  const uy = (to.y - from.y) / reach
  let skip = 0
  for (const { center, radius } of targets) {
    const ox = from.x - center.x
    const oy = from.y - center.y
    const along = ox * ux + oy * uy
    const inside = along * along - ox * ox - oy * oy + (radius + 14) ** 2
    if (ox * ox + oy * oy < (radius + 14) ** 2) skip = Math.max(skip, Math.sqrt(inside) - along)
  }
  return Math.min(skip, reach / 2)
}

function StreakLine({ streak, color, onLand, onEnd }: { streak: Streak; color: string; onLand: () => void; onEnd: () => void }) {
  const { from, to, skip } = streak
  const dx = to.x - from.x
  const dy = to.y - from.y
  const reach = Math.hypot(dx, dy)
  return (
    <g transform={`translate(${from.x} ${from.y}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI})`} style={{ color }}>
      <g class="bow-streak" style={{ transformOrigin: `${reach}px 0` }} onAnimationEnd={(e) => e.target === e.currentTarget && onEnd()}>
        <g class="bow-streak__run" style={{ transformOrigin: `${skip}px 0` }} onAnimationEnd={onLand}>
          <line x1={skip} y1={0} x2={reach} y2={0} class="bow-streak__line" />
        </g>
      </g>
    </g>
  )
}

function Arrow({ arrow, color, fresh }: { arrow: BoardFrame['arrows'][number]; color: string; fresh: boolean }) {
  const { x, y } = arrow.position
  const ux = Math.cos(arrow.angle)
  const uy = Math.sin(arrow.angle)
  const head = `${x + ux * 9},${y + uy * 9} ${x - ux * 5 - uy * 7},${y - uy * 5 + ux * 7} ${x - ux * 5 + uy * 7},${y - uy * 5 - ux * 7}`
  return (
    <g style={{ color }} class={arrow.state === 'flying' || fresh ? undefined : 'is-spent'} transform={arrow.tailKick ? `rotate(${arrow.tailKick * 14} ${x} ${y})` : undefined}>
      <line x1={x - ux * SHAFT} y1={y - uy * SHAFT} x2={x} y2={y} class="bow-gallery__arrow" />
      <polygon points={head} class="bow-gallery__head" />
    </g>
  )
}

function Arc({ player, color }: { player: BoardFrame['players'][number]; color: string }) {
  const n = player.arc?.length ?? 0
  const strength = 0.3 + 0.7 * player.aim.tension
  return (
    <g style={{ color }}>
      {player.arc?.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={9 - 5 * i / n} fill-opacity={strength * (1 - 0.8 * i / n)} class="bow-gallery__arc" />
      ))}
    </g>
  )
}

function Target({ target, kick, color }: { target: BoardFrame['targets'][number]; kick?: HitMoment; color?: string }) {
  const { center: { x, y }, radius: r } = target
  const kicked = kick && !kick.still
  return (
    <g>
      <line x1={x} y1={2} x2={x} y2={y - r - 5} class="bow-gallery__wire" />
      {kick && <circle key={kick.id} cx={x} cy={y} r={r * (kick.event.points === 30 ? 2.1 : 1.7)} class="bow-gallery__halo" style={{ color }} />}
      <g transform={kicked ? `rotate(${kick.angle * 180 / Math.PI - 90} ${x} ${y})` : undefined}>
        <g key={kicked ? kick.id : 'still'} class={kicked ? 'bow-gallery__face fx-nudge' : 'bow-gallery__face'}>
          <circle cx={x} cy={y} r={r + 5} class="bow-gallery__backing" />
          <circle cx={x} cy={y} r={r} class="bow-gallery__ring" />
          <circle cx={x} cy={y} r={r * 0.62} class="bow-gallery__inner" />
          <circle cx={x} cy={y} r={r * 0.28} class="bow-gallery__bull" />
        </g>
      </g>
    </g>
  )
}

function Clank({ at, color }: { at: Point; color: string }) {
  return (
    <div class="bow-hit" style={{ left: `${at.x / 16}%`, top: `${at.y / 10.1}%` }}>
      <span class="bow-hit__clank fx-anchor"><Burst kind="sparks" tint={color} /></span>
    </div>
  )
}

function Stamp({ moment, color, target, targets }: { moment: HitMoment; color: string; target?: BoardFrame['targets'][number]; targets: BoardFrame['targets'] }) {
  const { at, points } = moment.event
  const spots = target ? stampSpots(target, targets) : [{ ...at, side: 0 }]
  const place = spots[moment.slot % spots.length]
  const spot = useRef<HTMLDivElement>(null)
  const was = useRef<Point | null>(null)
  useLayoutEffect(() => {
    const el = spot.current
    const stamp = el?.firstElementChild as HTMLElement | null
    if (!el || !stamp) return
    const box = el.getBoundingClientRect()
    const now = { x: box.left + place.side * stamp.offsetWidth / 2, y: box.top - (place.side ? 0 : stamp.offsetHeight / 2) }
    const before = was.current
    was.current = now
    if (before && !moment.still) el.animate([{ translate: `${before.x - now.x}px ${before.y - now.y}px` }, { translate: '0 0' }], { duration: STAMP_DROP_MS, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' })
  }, [moment.slot])
  return (
    <>
      {points === 30 && (
        <div class="bow-hit" style={{ left: `${at.x / 16}%`, top: `${at.y / 10.1}%` }}>
          <span class="bow-hit__sparks fx-anchor"><Burst kind="sparks" tint="var(--brass-lit)" /></span>
        </div>
      )}
      <div ref={spot} class={`bow-hit${place.side ? (place.side > 0 ? ' is-right' : ' is-left') : ''}`} style={{ left: `${place.x / 16}%`, top: `${place.y / 10.1}%`, '--id': color }}>
        <span class={`bow-hit__stamp${points === 30 ? ' is-bull' : ''}${moment.still ? ' is-still' : ''}`} data-n={`+${points}`}>+{points}</span>
      </div>
    </>
  )
}

function Plate({ name, score, color, x, edge, lead, gold = false }: { name: string; score: number; color: string; x: number; edge: boolean; lead: number; gold?: boolean }) {
  const d = useDelta(score)
  const plate = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = plate.current
    if (!el || !lead) return
    el.classList.remove('fx-squash')
    void el.offsetWidth
    el.classList.add('fx-squash')
  }, [lead])
  return (
    <div ref={plate} class={`bow-plate${edge ? ' is-leader' : ''}${gold ? ' is-gold' : ''}`} style={{ left: `${x / 16}%`, '--id': color }}>
      <span class="bow-plate__name">{name}</span>
      <span key={d.n} class={d.n ? 'bow-plate__score is-lit' : 'bow-plate__score'}>{score}</span>
    </div>
  )
}

function Bow({ player, color, reloading, won = false }: { player: BoardFrame['players'][number]; color: string; reloading: boolean; won?: boolean }) {
  const shape = bowShape(player.origin, player.aim, 44, 36)
  const dx = shape.head.x - shape.nock.x
  const dy = shape.head.y - shape.nock.y
  const k = SHAFT / Math.hypot(dx, dy)
  return (
    <g style={{ color }} class={won ? 'is-won' : undefined}>
      <path d={shape.string} class="bow-gallery__string" />
      <line x1={shape.nock.x} y1={shape.nock.y} x2={shape.nock.x + dx * k} y2={shape.nock.y + dy * k} class={`bow-gallery__nocked${reloading ? ' is-reloading' : ''}`} />
      <path d={shape.body} class="bow-gallery__limbs" />
    </g>
  )
}

export function BowBoard({ state, frame, now, join }: MinigameBoardProps) {
  const session = state.minigame!
  const live = matchFrame(frame, 'bow', 'board', session.matchId)
  const kept = useRef<BoardFrame | null>(null)
  if (live) kept.current = live
  const ended = session.phase === 'results'
  const board = live ?? (ended ? kept.current : null)
  const { moments, leads, edge, streaks, scores, arrive, fade } = useMoments(live)
  const results = session.results ?? []
  const call = ended && !scoreless(state) ? bowCall(results, (id) => playerName(state, id)) : null
  const ending = useCall(!!call, call?.winners ?? [])

  const total = (id: string) => results.find((r) => r.playerId === id)?.points ?? 0
  const players = board?.players ?? []
  const plates = board
    ? players.map((p) => ({ id: p.id, x: p.origin.x, score: ended ? total(p.id) : scores[p.id] ?? p.score }))
    : ended ? results.map((r, i) => ({ id: r.playerId, x: 1600 * (i + 1) / (results.length + 1), score: r.points })) : []
  const hits = moments.filter(isHit)
  const kicks = new Map(hits.map((m) => [m.event.target, m]))
  const fresh = new Set(hits.map((m) => m.event.arrowId))
  const clock = now()
  const out = ended || (session.phase === 'playing' && !!session.endsAt && clock >= session.endsAt)
  const pulse = lastSecond(session, now)
  return (
    <main class="bow-board">
      <header class="bow-board__header">
        <strong>Bow</strong>
        {ended ? <span class="match-clock is-last is-out" style={{ visibility: 'hidden' }} aria-hidden="true">0</span> : <MatchClock session={session} now={now} />}
      </header>
      <div class="bow-board__field">
        <div class={`bow-gallery${out ? ' is-out' : ''}${ended ? ' is-ended' : ''}`} style={{ '--bow-moment': `${MOMENT_MS}ms` }}>
          <svg viewBox="0 0 1600 1010" aria-label="Shared bow field">
            <defs>
              <linearGradient id="bow-gallery-glow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" class="bow-gallery__glow-top" />
                <stop offset="1" class="bow-gallery__glow-end" />
              </linearGradient>
              <linearGradient id="bow-gallery-pulse" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" class="bow-gallery__pulse-top" />
                <stop offset="1" class="bow-gallery__glow-end" />
              </linearGradient>
            </defs>
            <rect x="0" y="900" width="1600" height="110" fill="url(#bow-gallery-glow)" />
            {pulse > 0 && <rect key={pulse} x="0" y="900" width="1600" height="110" fill="url(#bow-gallery-pulse)" class="match-pulse" />}
            <line x1="0" y1="2" x2="1600" y2="2" class="bow-gallery__rail" />
            <line x1="0" y1="900" x2="1600" y2="900" class="bow-gallery__rail" />
            <line x1="2" y1="2" x2="2" y2="900" class="bow-gallery__rail" />
            <line x1="1598" y1="2" x2="1598" y2="900" class="bow-gallery__rail" />
            {board?.targets.map((target) => <Target key={target.id} target={target} kick={kicks.get(target.id)} color={kicks.has(target.id) ? colorForPlayer(state, kicks.get(target.id)!.event.playerId) : undefined} />)}
            {!out && players.map((player) => player.arc && <Arc key={player.id} player={player} color={colorForPlayer(state, player.id)} />)}
            {streaks.map((streak) => (
              <StreakLine
                key={streak.id}
                streak={streak}
                color={colorForPlayer(state, streak.playerId)}
                onLand={() => arrive(streak.id, streak.playerId)}
                onEnd={() => fade(streak.id)}
              />
            ))}
            {ending.lines.map((id) => {
              const plate = plates.find((p) => p.id === id)
              return plate && (
                <StreakLine
                  key={`call-${id}`}
                  streak={{ id: 0, playerId: id, from: CALL_FROM, to: { x: plate.x, y: PLATE_Y }, skip: 0, held: 0 }}
                  color="var(--brass)"
                  onLand={() => ending.land(id)}
                  onEnd={() => ending.end(id)}
                />
              )
            })}
            <g class={out ? 'bow-gallery__bows is-out' : 'bow-gallery__bows'}>
              {players.map((player) => (
                <Bow key={player.id} player={player} color={colorForPlayer(state, player.id)} reloading={!ended && player.reloadUntilMs > clock} won={ending.gold.includes(player.id)} />
              ))}
            </g>
            {board?.arrows.map((arrow) => (!ended || arrow.state === 'lodged-target') && <Arrow key={arrow.id} arrow={arrow} color={colorForPlayer(state, arrow.playerId)} fresh={fresh.has(arrow.id)} />)}
            <MatchCount session={session} now={now} x={800} y={750} />
            {out && !ended && <text x={800} y={712} class="match-count bow-gallery__call fx-pop">Time</text>}
            {call && <Call stamp={call.stamp} name={call.name} />}
            {ended && scoreless(state) && <text x={800} y={712} class="match-count bow-gallery__call fx-pop" data-handover-headline>No hits</text>}
          </svg>
          <div class="bow-gallery__over" data-overlap style={{ '--count': plates.length }}>
            {plates.map((plate) => (
              <Plate
                key={plate.id}
                name={playerName(state, plate.id)}
                score={plate.score}
                color={colorForPlayer(state, plate.id)}
                x={plate.x}
                edge={!ended && edge.includes(plate.id)}
                lead={leads[plate.id] ?? 0}
                gold={ending.gold.includes(plate.id)}
              />
            ))}
            {moments.map((moment) => isHit(moment)
              ? <Stamp key={moment.id} moment={moment} color={colorForPlayer(state, moment.event.playerId)} target={board?.targets.find((t) => t.id === moment.event.target)} targets={board?.targets ?? []} />
              : <Clank key={moment.id} at={moment.event.at} color={colorForPlayer(state, moment.event.playerId)} />)}
          </div>
        </div>
      </div>
      {join && <JoinCode small />}
    </main>
  )
}
