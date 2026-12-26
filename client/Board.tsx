import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Fragment, type RefObject } from 'preact'
import { useFinale, useOpen, useRoomClock, useScores, useSocket, type SocketFixture } from './useSocket.ts'
import { colorForPlayer, ordinal, placeLabel, rankClass, setlistPosition, standings, type Standing } from './ui.ts'
import { willSeat } from '../shared/go.ts'
import { bedIntensity, markGap, onGesture, play, playSpaced, prefetchAudio, prime, setMix, startBed, stopBed, timeStopCue } from './sound.ts'
import { JOIN_GAP_MS, arrivals, choiceRevealCues, closestRevealCues, duelCues, finaleCue, joinRate, orderRevealCues, pinRevealCues, POUR_CUES, pourCues, runGain, SCORES_CUES, shuffleCues, type FinaleSeen } from './board-cues.ts'
import { rigOf, Stage, useShake } from './Stage.tsx'
import { Bill, Call } from './Act.tsx'
import { Votes } from './Votes.tsx'
import { Spoken } from './Spoken.tsx'
import { groovesAt, lastUp, nominees, scoresBeforeReveal, scoresLeft, wallOf, type Call as CallData, type Cast, type ChoiceWall, type FinaleStep, type Revealing, type RevealWall, type Tier, type Wall } from '../shared/wall.ts'
import { CHOICE_REVEAL, choiceTimes, LETTERS, type ChoiceTimes } from '../shared/choice.ts'
import { recapCards, type RecapCard } from '../shared/recap.ts'
import { isPenalty } from '../shared/protocol.ts'
import { nextRevealBehind, type RevealBehind } from '../shared/reveal-hold.ts'
import { usePauseVeil, useReboundHold, useReveal, useRevealHold } from './useReveal.ts'
import { COLLECT_MS, QUIZ_REACT_LABEL, type BuzzEntry, type MinigameState, type State } from '../shared/protocol.ts'
import { MINIGAMES, type MinigameBoardProps } from './minigames.tsx'
import { joinShown } from './minigame-info.ts'
import { Handover } from './Handover.tsx'
import { JoinCode } from './JoinCode.tsx'
import { ArrivalBoard } from './ArrivalBoard.tsx'
import { TitleCard } from './TitleCard.tsx'
import { ScoresBeat } from './ScoresBeat.tsx'
import { practiceLobbyId } from './arrival-feedback.ts'
import { useLitTime, usePracticeTime } from './usePractice.ts'
import { LIFTS, PILL_CAP, PILL_FADE_MS, PILL_MS, freshReactions, shownPills, type Pill } from './reactions.ts'
import { Burst, Letters, ScoreChange, useDelta, useFlip, warmFonts } from './fx.tsx'
import { Countdown } from './Countdown.tsx'
import { ClosestLine, closestStamp, closestStampDelay } from './ClosestLine.tsx'
import { allAnswered } from '../shared/answers.ts'
import { RevealPicture, RevealStakes, warmImage } from './RevealPicture.tsx'
import { LandslideBoard } from './LandslideBoard.tsx'
import { OrderBoard, OrderWaiting } from './OrderBoard.tsx'
import { NameBoard } from './NameBoard.tsx'
import { LinkBoard } from './LinkBoard.tsx'
import { PinBoard, PinWaiting } from './PinBoard.tsx'
import { prefetchAtlas } from './pin-atlas.ts'
import { NextBill } from './NextBill.tsx'

type Mark = BuzzEntry & { lane: number; shift: number }

export function Hero({ name, tone, color, team }: NonNullable<Wall['hero']> & { color?: string }) {
  return (
    <p
      data-review-id="board:hero"
      data-rig-subject=""
      key={name}
      class={`board__hero board__hero--toned fx-anchor${tone === 'answering' ? '' : ` is-${tone}`}`}
      style={{ '--id': color }}
    >
      {team && (
        <span class="board__hero-team" data-review-id="board:hero-team">
          <span class="board__hero-pip" style={{ background: color }} aria-hidden="true" />
          {team.name}
        </span>
      )}
      <span key={tone} class="board__hero-tone" data-text={tone === 'penalised' ? undefined : name}>
        {tone === 'penalised' ? <span class="board__hero-hit fx-shake" data-text={name}>{name}</span> : name}
      </span>
      <span class="board__plate" aria-hidden="true" />
      {tone === 'answering' && <Burst kind="sparks" from={['left', 'top', 'right', 'bottom']} />}
    </p>
  )
}

export function Finale({ tiers, step, elapsedMs, cards = [], onPodium }: { tiers: Tier[]; step: FinaleStep; elapsedMs: number; cards?: RecapCard[]; onPodium?: (open: boolean) => void }) {
  const [settled] = useState(step === 1)
  const [delay] = useState(-elapsedMs)
  if (step === 'build') return <span class="board__finale-flash" aria-hidden="true" style={{ animationDelay: `${delay}ms` }} />
  const tier = tiers.find((t) => t.place === step)
  if (step !== 1) return tier ? <Podium key={step} tier={tier} /> : null
  return <FinaleShow tiers={tiers} cards={cards} settled={settled} onPodium={onPodium} />
}

function Podium({ tier }: { tier: Tier }) {
  return (
    <p class={`board__finale-step rank--${tier.place} fx-anchor`} data-review-id="board:podium" data-rig-target>
      <span class={`rank rank--${tier.place} board__finale-place fx-pop`}>{ordinal(tier.place)}</span>
      <span class="board__hero board__hero--toned board__finale-name">
        <span class="board__hero-tone">{tier.names.join(' & ')}</span>
      </span>
      <span class="board__finale-score readout fx-rise">{tier.score}</span>
    </p>
  )
}

const BLARE_MS = 870
const PODIUM_RISE_MS = 4300
const RECAP_START_MS = 5500
const RECAP_CARD_MS = 4000
const ENCORE_MS = 4500

function RecapBand({ cards, settled }: { cards: RecapCard[]; settled: boolean }) {
  const [started, setStarted] = useState(settled)
  const [i, setI] = useState(0)
  useEffect(() => {
    if (settled) return
    const t = setTimeout(() => setStarted(true), RECAP_START_MS)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    if (!started || cards.length < 2) return
    const t = setInterval(() => setI((n) => n + 1), RECAP_CARD_MS)
    return () => clearInterval(t)
  }, [started, cards.length])
  const card = started ? cards[i % cards.length] : undefined
  return (
    <div class="board__recap" data-review-id="board:recap">
      {cards.map((c) => (
        <div key={`wait:${c.id}`} class="board__recap-card is-waiting" aria-hidden="true">
          <p class="board__recap-title">{c.title}</p>
          <p class="board__recap-name">{c.name}</p>
          {c.detail && <p class="board__recap-detail">{c.detail}</p>}
        </div>
      ))}
      {card && (
        <div key={card.id} class="board__recap-card fx-rise">
          <p class="board__recap-title">{card.title}</p>
          <p class="board__recap-name">{card.name}</p>
          {card.detail && <p class="board__recap-detail">{card.detail}</p>}
        </div>
      )}
    </div>
  )
}

function PodiumSlot({ tier }: { tier: Tier }) {
  const label = tier.names.join(' & ')
  return (
    <div class={`board__podium-slot board__podium-slot--${tier.place} rank--${tier.place}`}>
      <span class="board__podium-who" style={{ '--tie': tier.names.length, '--chars': label.length }}>{label}</span>
      <span class="board__podium-score readout">{tier.score}</span>
      <div class="board__podium-block">
        <span class="board__podium-num">{ordinal(tier.place)}</span>
      </div>
    </div>
  )
}

function FinaleShow({ tiers, cards, settled, onPodium }: { tiers: Tier[]; cards: RecapCard[]; settled: boolean; onPodium?: (open: boolean) => void }) {
  const [podium, setPodium] = useState(settled)
  const [encore, setEncore] = useState(0)
  const hero = useRef<HTMLDivElement>(null)
  const [wall, setWall] = useState<Element | null>(null)
  const [soloY, setSoloY] = useState(0)
  const first = tiers.find((t) => t.place === 1)
  const second = tiers.find((t) => t.place === 2)
  const third = tiers.find((t) => t.place === 3)
  const names = first?.names ?? []
  const label = names.join(' & ')
  const hasFlanks = !!(second || third)
  useLayoutEffect(() => {
    onPodium?.(settled)
    const el = hero.current
    const host = el?.closest('.board__wall') ?? null
    setWall(host)
    if (!el || !host || settled) return
    const hb = el.getBoundingClientRect()
    const wb = host.getBoundingClientRect()
    setSoloY(Math.round(wb.top + wb.height / 2 - (hb.top + hb.height / 2)))
  }, [settled])
  useEffect(() => {
    if (settled) return
    const quiet = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    let loop: ReturnType<typeof setInterval> | 0 = 0
    const rise = setTimeout(() => {
      setPodium(true)
      onPodium?.(true)
      if (!quiet) loop = setInterval(() => setEncore((n) => Math.max(2, n) + 1), ENCORE_MS)
    }, PODIUM_RISE_MS)
    const firstVolley = quiet ? 0 : setTimeout(() => setEncore(1), BLARE_MS)
    const secondVolley = quiet ? 0 : setTimeout(() => setEncore(2), BLARE_MS + 1100)
    return () => {
      clearTimeout(rise)
      if (firstVolley) clearTimeout(firstVolley)
      if (secondVolley) clearTimeout(secondVolley)
      if (loop) clearInterval(loop)
    }
  }, [])
  return (
    <div class={`board__finale-stack${podium ? ' has-podium' : ''}`}>
      <div class={`board__podium${hasFlanks ? '' : ' is-solo'}`} data-review-id="board:podium-stage" data-rig-subject="">
        {hasFlanks && (second ? <PodiumSlot tier={second} /> : <span class="board__podium-spacer" aria-hidden="true" />)}
        <div class="board__podium-slot board__podium-slot--1 rank--1">
          <div ref={hero} class="board__finale-hero" style={!podium && soloY ? { '--solo-y': `${soloY}px` } : undefined}>
            <p class="board__finale-label">{names.length > 1 ? 'Winners of the night' : 'Winner of the night'}</p>
            <div class="board__finale-wrap">
              <p class={`board__hero board__finale${settled ? ' is-settled' : ''}`} data-review-id="board:finale" style={{ '--tie': names.length, '--chars': label.length }}>
                <span class="board__podium-cheer">
                  <Letters text={label} class="fx-rainbow" />
                </span>
              </p>
              <span class="board__finale-bursts" aria-hidden="true">
                {encore >= 1 && <Sides />}
                {encore >= 2 && <Sides />}
                {encore > 2 && <Sides key={encore} sparkle />}
              </span>
              {wall && !settled && createPortal(<Cannons active={encore > 0} />, wall)}
            </div>
          </div>
          {hasFlanks && first && <span class="board__podium-score readout">{first.score}</span>}
          {hasFlanks && (
            <div class="board__podium-block">
              <span class="board__podium-num">1st</span>
            </div>
          )}
        </div>
        {hasFlanks && (third ? <PodiumSlot tier={third} /> : <span class="board__podium-spacer" aria-hidden="true" />)}
      </div>
      {cards.length > 0 && <RecapBand cards={cards} settled={settled} />}
    </div>
  )
}

const Sides = ({ sparkle = false }: { sparkle?: boolean }) => (
  <>
    <Burst kind={sparkle ? 'sparkle' : 'confetti'} from="left" angle={-160} spread={25} />
    <Burst kind={sparkle ? 'sparkle' : 'confetti'} from="right" angle={-20} spread={25} />
  </>
)

function Cannons({ active }: { active: boolean }) {
  const [again, setAgain] = useState(false)
  useEffect(() => {
    if (!active) return
    const t = setTimeout(() => setAgain(true), 1200)
    return () => clearTimeout(t)
  }, [active])
  const volley = (
    <>
      <Burst kind="confetti" count={30} from="left" angle={-50} spread={30} />
      <Burst kind="confetti" count={30} from="right" angle={-130} spread={30} />
    </>
  )
  return (
    <span class="board__cannons" aria-hidden="true">
      {active && volley}
      {active && again && volley}
    </span>
  )
}

export function FaceOff({ pair, line, dead, colorOf }: { pair: [Cast, Cast]; line?: string | null; dead?: boolean; colorOf: (id: string) => string | undefined }) {
  const [back] = useState(dead || pair.some((p) => p.out))
  const firstLine = useRef(line)
  return (
    <p class={`board__faceoff${back ? ' is-back' : ''}${dead ? ' is-dead' : ''}`} data-review-id="board:faceoff" style={{ '--len': pair[0].name.length + pair[1].name.length }}>
      <Charger key={pair[0].id} who={pair[0]} color={colorOf(pair[0].id)} from={-1} back={back} dark={dead} />
      <span class="board__vs fx-pop">vs</span>
      <Charger key={pair[1].id} who={pair[1]} color={colorOf(pair[1].id)} from={1} back={back} dark={dead} />
      {line && <span key={line} class={line === firstLine.current ? 'board__pair-line fx-fade' : 'board__pair-line fx-flip'} data-review-id="board:pair-line">{line}</span>}
    </p>
  )
}

function Charger({ who, color, from, back, dark }: { who: Cast; color?: string; from: number; back: boolean; dark?: boolean }) {
  const [landed, setLanded] = useState(false)
  const [entered] = useState(!back)
  return (
    <span class="board__seat" data-rig-target={who.out || dark ? undefined : from < 0 ? 'left' : 'right'}>
      <span
        class={`board__hero board__charger fx-anchor${entered ? ' fx-slide fx-slide--charge' : ' fx-fade'}${who.out ? ' is-out' : ''}`}
        style={{ '--fx-from': from, '--id': color }}
        onAnimationEnd={(e) => e.target === e.currentTarget && setLanded(true)}
      >
        <span class="board__charger-name" data-text={who.name}>{who.name}</span>
        <span class="board__plate" aria-hidden="true" />
        {landed && entered && <Burst kind="dust" count={16} from="bottom" />}
      </span>
    </span>
  )
}

function useGone<T>(now: T | null, drop: boolean) {
  const last = useRef<T | null>(null)
  const [, rerender] = useState(0)
  if (drop) last.current = null
  else if (now !== null) last.current = now
  return {
    shown: now ?? last.current,
    leaving: now === null && last.current !== null,
    gone: () => {
      last.current = null
      rerender((n) => n + 1)
    },
  }
}

function Said({ text }: { text: string }) {
  const cuts = useRef<number[]>([])
  if (text.length < (cuts.current[cuts.current.length - 1] ?? 0)) cuts.current = []
  if (text.length > (cuts.current[cuts.current.length - 1] ?? 0)) cuts.current = [...cuts.current, text.length]
  let at = 0
  return (
    <>
      {cuts.current.map((end) => {
        const piece = <span key={at} class="fx-fade">{text.slice(at, end)}</span>
        at = end
        return piece
      })}
    </>
  )
}

function Held({ class: cls }: { class: string }) {
  return <p class={cls} style={{ visibility: 'hidden' }} aria-hidden="true">{'\u00a0'}</p>
}

const PROMPT_TEXT: Record<Exclude<NonNullable<Wall['prompt']>, 'welcome'>, string> = {
  buzz: 'Buzz',
  ready: 'Ready',
}

const LINK_WORD = { connecting: 'Connecting', online: 'Connected', reconnecting: 'Reconnecting' } as const
const JOIN_FRESH_MS = 1500
const GROOVE_FULL = 6

export type Joins = { fresh: (id: string) => boolean; landed: Set<string> }

const MAX_TIMELINE_LANES = 6

function labelWidth(name: string, deltaMs: number): number {
  const nameW = Math.max(3, name.length) * 2.3
  const msW = deltaMs > 0 ? (`+${deltaMs}`.length * 1.45 + 1.4) : 0
  return Math.min(48, nameW + msW + 2.4)
}

function lay(entries: BuzzEntry[], width: number): Mark[] {
  const rowEnd: number[] = []
  return entries
    .slice()
    .sort((a, b) => a.deltaMs - b.deltaMs)
    .map((e) => {
      const at = Math.min(100, (e.deltaMs / width) * 100)
      const w = labelWidth(e.name, e.deltaMs)
      const left = Math.max(0, Math.min(100 - w, at - w / 2))
      const shift = w > 0 ? -((at - left) / w) * 100 : -50
      let lane = rowEnd.findIndex((end) => left >= end)
      if (lane === -1) lane = rowEnd.length
      rowEnd[lane] = left + w + 1.2
      return { ...e, lane, shift }
    })
}

const rowsOf = (order: BuzzEntry[]) => Math.min(MAX_TIMELINE_LANES, Math.max(0, ...lay(order, COLLECT_MS).map((m) => m.lane)) + 1)

function roomUnder(wall: HTMLElement): number | null {
  let low: number | null = null
  for (const m of wall.querySelectorAll<HTMLElement>('.timeline__mark')) {
    let y = m.offsetTop + m.offsetHeight
    for (let e = m.offsetParent as HTMLElement | null; e && e !== wall; e = e.offsetParent as HTMLElement | null) y += e.offsetTop
    low = Math.max(low ?? y, y)
  }
  return low === null ? null : wall.clientHeight - low
}

type Placed = { mode: 'high' | 'low'; under: number | null; cleared?: true }
const RANK = { none: 0, low: 1, high: 2 }

function Reactions({ state, reacted, rows, now, frozen }: {
  state: State
  reacted: { pills: Pill[]; more: number }
  rows: number
  now: number
  frozen: boolean
}) {
  const layer = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<{ under: number | null; mode: 'high' | 'low' | 'none' }>()
  const active = reacted.pills.length > 0 || reacted.more > 0
  useLayoutEffect(() => {
    if (!active) return
    const el = layer.current
    const wall = el?.parentElement
    if (!el || !wall) return
    const measure = () => {
      const under = roomUnder(wall)
      const need = (name: string) => parseFloat(getComputedStyle(el).getPropertyValue(name))
      const mode = under === null || under >= need('--pill-high') ? 'high' : under >= need('--pill-low') ? 'low' : 'none'
      setRoom((r) => (r?.under === under && r.mode === mode ? r : { under, mode }))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(wall)
    return () => watch.disconnect()
  }, [rows, active])
  const fate = useRef(new Map<number, Placed | 'count'>())
  const chipAt = useRef<number | undefined>(undefined)
  const empty = <div ref={layer} class="board__pills" />
  if (reacted.pills.length === 0 && reacted.more === 0) {
    fate.current.clear()
    chipAt.current = undefined
    return empty
  }
  if (!room) return empty
  for (const p of reacted.pills) {
    if (!fate.current.has(p.seq)) fate.current.set(p.seq, room.mode === 'none' ? 'count' : { mode: room.mode, under: room.under })
    const f = fate.current.get(p.seq)!
    if (f === 'count' || f.cleared) continue
    if (RANK[room.mode] < RANK[f.mode]) f.cleared = true
    else if (f.mode === 'high') f.under = room.under
  }
  const pills = reacted.pills.flatMap((p) => {
    const f = fate.current.get(p.seq)!
    return f === 'count' ? [] : [{ ...p, f }]
  })
  const more = reacted.more + reacted.pills.length - pills.length
  if (more > 0 && chipAt.current === undefined) chipAt.current = now
  if (more === 0) chipAt.current = undefined
  const newest = Math.max(...reacted.pills.map((p) => p.at))
  const fadeIn = Math.max(0, newest + PILL_MS - PILL_FADE_MS - (chipAt.current ?? now))
  const latest = reacted.pills[reacted.pills.length - 1]
  return (
    <div
      ref={layer}
      class={frozen ? 'board__pills is-frozen' : 'board__pills'}
      data-review-id="board:reactions"
      style={{ '--cols': PILL_CAP }}
    >
      {pills.map((p) => (
        <span
          key={p.seq}
          class={`board__pill-slot fx-fade fx-fade--out${p.f.mode === 'low' ? ' is-low' : ''}${p.f.cleared ? ' is-cleared' : ''}`}
          style={{ '--col': p.col, '--lift': LIFTS[p.col], '--under': p.f.under === null ? undefined : `${p.f.under}px` }}
        >
          <span class="board__pill fx-rise" style={{ '--id': colorForPlayer(state, p.playerId) }}>{QUIZ_REACT_LABEL[p.kind]}</span>
        </span>
      ))}
      {more > 0 && (
        <span class="board__pills-more-slot fx-fade fx-fade--out" style={{ '--fx-delay': `${fadeIn}ms` }}>
          <span class="chip board__pills-more fx-fade">{pills.length === 0 && latest ? `${QUIZ_REACT_LABEL[latest.kind]} ` : ''}+{more}</span>
        </span>
      )}
    </div>
  )
}

function Timeline({
  state,
  round,
  enter,
}: {
  state: State
  round: State['round']
  enter: Map<string, number>
}) {
  const all = lay(round.order, COLLECT_MS)
  const shown = all.filter((m) => m.lane < MAX_TIMELINE_LANES)
  const hidden = all.length - shown.length
  const lanes = Math.max(1, ...shown.map((m) => m.lane + 1))

  return (
    <div
      class="timeline"
      data-review-id="board:timeline"
      data-crowd={lanes >= 3 ? '' : undefined}
      style={{ '--lanes': lanes }}
    >
      <div class="timeline__scale">
        <span>0 ms</span>
        <span>{COLLECT_MS} ms</span>
      </div>
      <div class="timeline__rail" />
      <div class="timeline__field">
        <div class="timeline__pins" aria-hidden="true">
          {shown.map((b) => (
            <span
              key={b.playerId}
              class="timeline__pin"
              style={{
                '--at': `${Math.min(100, (b.deltaMs / COLLECT_MS) * 100)}%`,
                '--lane': b.lane,
                '--id': colorForPlayer(state, b.playerId),
                '--enter': `${enter.get(b.playerId) ?? 0}ms`,
              }}
            />
          ))}
        </div>
        <ol class="timeline__marks">
          {shown.map((b) => (
            <li
              key={b.playerId}
              class="timeline__mark"
              style={{
                '--at': `${Math.min(100, (b.deltaMs / COLLECT_MS) * 100)}%`,
                '--lane': b.lane,
                '--shift': `${b.shift.toFixed(1)}%`,
                '--id': colorForPlayer(state, b.playerId),
                '--enter': `${enter.get(b.playerId) ?? 0}ms`,
              }}
            >
              <span class="timeline__tag">
                <span class="timeline__name" data-text={b.name}>{b.name}</span>
                {b.deltaMs > 0 && (
                  <span class="timeline__ms readout">+{b.deltaMs}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
        {hidden > 0 && <span class="chip timeline__more">+{hidden} more</span>}
      </div>
    </div>
  )
}

function NomList({
  state,
  entries,
  seating,
  live,
}: {
  state: State
  entries: NonNullable<State['duel']>['pool']
  seating: string[] | null
  live: boolean
}) {
  const list = useRef<HTMLOListElement>(null)
  const loud = useRef(live)
  loud.current = live
  useFlip(list, (moves) => {
    if (!loud.current) return
    for (const hit of shuffleCues(moves)) play(hit.cue, hit)
  })
  const rank = [
    ...(seating ?? []).filter((id) => entries.some((e) => e.playerId === id)),
    ...entries
      .filter((e) => !seating?.includes(e.playerId))
      .sort((a, b) => b.votes.length - a.votes.length)
      .map((e) => e.playerId),
  ]
  const ordered = [...entries].sort((a, b) => rank.indexOf(a.playerId) - rank.indexOf(b.playerId))
  return (
    <ol class="board__pool" ref={list}>
      {ordered.map((e) => (
        <li
          key={e.playerId}
          data-key={e.playerId}
          class={seating?.includes(e.playerId) ? 'nom is-lead' : 'nom'}
          style={{ '--id': colorForPlayer(state, e.playerId) }}
        >
          <span class="nom__name">
            {state.players.find((p) => p.id === e.playerId)?.name ?? '?'}
          </span>
          {e.in && <span class="chip chip--armed">In</span>}
          <Votes voters={e.votes} />
        </li>
      ))}
    </ol>
  )
}

function sooner(t: ChoiceTimes, ms: number): ChoiceTimes {
  return {
    ...t,
    fallAt: t.fallAt.map((n) => n - ms),
    litAt: t.litAt - ms,
    headlineAt: t.headlineAt - ms,
    lightAt: t.lightAt - ms,
    namesAt: t.namesAt - ms,
    stampAt: t.stampAt - ms,
    restAt: t.restAt - ms,
    doneAt: t.doneAt - ms,
  }
}

export function Choices({ c, call, times, now, colorOf }: { c: ChoiceWall; call: CallData | null; times: ChoiceTimes | null; now: () => number; colorOf: (id: string) => string }) {
  const box = useRef<HTMLDivElement>(null)
  const revealed = !!times && !!call && c.correct !== undefined
  const closed = !revealed && (c.pickers.every((p) => p.picked) || (c.closesAt !== undefined && now() >= c.closesAt))
  useLayoutEffect(() => {
    const root = box.current
    const head = root?.querySelector<HTMLElement>('.call__headline')
    const tag = head?.querySelector<HTMLElement>('.call__tag')
    const option = root?.querySelector<HTMLElement>('.board__choice.is-right .choice__option')
    const tile = root?.querySelector<HTMLElement>('.board__choice.is-right .choice__letter')
    if (!root || !head || !tag || !option || !tile) return
    const at = (el: HTMLElement) => {
      let x = 0
      let y = 0
      for (let e: HTMLElement | null = el; e && e !== root; e = e.offsetParent as HTMLElement | null) {
        x += e.offsetLeft
        y += e.offsetTop
      }
      return { x: x + el.offsetWidth / 2, y: y + el.offsetHeight / 2 }
    }
    const css = (el: HTMLElement) => getComputedStyle(el)
    const measure = () => {
      const o = at(option)
      const line = parseFloat(css(option).lineHeight) || option.offsetHeight
      root.style.setProperty('--handoff-dur', option.offsetHeight > line * 1.5 ? `${CHOICE_REVEAL.handoffMs}ms` : '1ms')
      const from = { x: o.x - option.offsetWidth / 2, y: o.y - option.offsetHeight / 2 + line / 2 }
      const t = at(tag)
      const to = { x: t.x + tag.offsetWidth / 2 + parseFloat(css(tag).marginRight), y: t.y }
      const h = at(head)
      const s = parseFloat(css(option).fontSize) / parseFloat(css(head).fontSize)
      head.style.setProperty('--travel-x', `${from.x - to.x}px`)
      head.style.setProperty('--travel-y', `${from.y - to.y}px`)
      head.style.setProperty('--travel-s', `${s}`)
      head.style.transformOrigin = `calc(50% + ${to.x - h.x}px) calc(50% + ${to.y - h.y}px)`
      const k = parseFloat(css(tile).fontSize) / parseFloat(css(tag).fontSize) / s
      const l = at(tile)
      tag.style.setProperty('--tag-x', `${(l.x - from.x) / s - (t.x - to.x)}px`)
      tag.style.setProperty('--tag-y', `${(l.y - from.y) / s - (t.y - to.y)}px`)
      tag.style.setProperty('--tag-s', `${k}`)
      tag.style.setProperty('--tag-bx', `${tile.offsetWidth / (tag.offsetWidth * k * s)}`)
      tag.style.setProperty('--tag-by', `${tile.offsetHeight / (tag.offsetHeight * k * s)}`)
      const r = parseFloat(css(tile).borderTopLeftRadius)
      tag.style.setProperty('--tag-r', `${r * tag.offsetWidth / tile.offsetWidth}px / ${r * tag.offsetHeight / tile.offsetHeight}px`)
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(root)
    return () => watch.disconnect()
  }, [revealed, c.correct])
  const ms = (n: number) => `${n}ms`
  const wrong = c.options.map((_, i) => i).filter((i) => i !== c.correct)
  const fall = (i: number) => ({ '--fx-dur': ms(CHOICE_REVEAL.fallMs), animationDelay: ms(times!.fallAt[wrong.indexOf(i)]) })
  return (
    <div
      ref={box}
      class={revealed ? `board__choices is-revealed${call.tone === 'won' ? ' is-won' : ''}` : 'board__choices'}
      data-review-id="board:choices"
      style={revealed ? {
        '--lit-at': ms(times.litAt),
        '--call-headline-at': ms(times.headlineAt),
        '--call-names-at': ms(times.namesAt),
        '--call-step': ms(times.stepMs),
        '--call-rest-gap': ms(times.restAt - times.stampAt),
      } : undefined}
    >
      <div class={revealed ? 'board__status-row is-gone' : 'board__status-row'}>
        <ol class={closed ? 'board__slots is-closed fx-ripple' : 'board__slots fx-fade'} data-review-id="board:pickers">
          {c.pickers.map((p, i) => (
            <li key={i} class="board__slot">
              {p.picked && <span key={p.id} class="board__dot fx-pop" style={{ '--id': colorOf(p.id) }} />}
            </li>
          ))}
        </ol>
      </div>
      <ol class="board__grid">
        {c.options.map((o, i) => (
          <li
            key={i}
            class={!revealed ? 'board__choice' : i === c.correct ? 'board__choice is-right fx-flash' : 'board__choice is-wrong fx-poof'}
            style={!revealed ? undefined : i === c.correct ? { animationDelay: ms(times.litAt) } : fall(i)}
          >
            <div class="choice__cell">
              <span class="choice__letter">{LETTERS[i]}</span>
              <span class="choice__option" data-lit={o}><span class="fx-fade">{o}</span></span>
            </div>
          </li>
        ))}
      </ol>
      {revealed && <Call call={call} colorOf={colorOf} />}
    </div>
  )
}

function Question({ whole, shown, image, reveal, now }: { whole?: string; shown: string; image?: string; reveal: RevealWall | null; now: () => number }) {
  const hasText = !!(whole || shown)
  const text = !hasText ? null : !whole ? (
    <p class="board__question" data-review-id="board:question"><Said text={shown} /></p>
  ) : (
    <p class="board__question" data-review-id="board:question">
      <Said text={whole.slice(0, shown.length)} />
      <span class="board__unsaid">{whole.slice(shown.length)}</span>
    </p>
  )
  if (!image) return text
  return (
    <>
      {reveal ? <RevealPicture src={image} reveal={reveal} now={now} /> : <img class="board__image" data-review-id="board:image" src={image} alt="" />}
      {text}
    </>
  )
}

export type BoardPreview = {
  socket: SocketFixture
  practiceNow?: number
  open: boolean
  settled: boolean
  retired: boolean
  revealing?: Revealing
}

const boardKey = (session: MinigameState) => (MINIGAMES[session.id].lobbyOnBoard ? session.id : session.matchId)

function Match({ state, frame, onBinaryFrame, now, touches, audible }: Omit<MinigameBoardProps, 'join'>) {
  const session = state.minigame!
  const { board: Surface, light } = MINIGAMES[session.id]
  const lit = light?.(state, frame?.matchId === session.matchId ? frame : null, now())
  const until = lit?.until
  const [, again] = useState(0)
  useEffect(() => {
    if (until === undefined) return
    const timer = setTimeout(() => again((n) => n + 1), Math.max(0, until - now()) + 20)
    return () => clearTimeout(timer)
  }, [until])
  const surface = <Surface key={boardKey(session)} state={state} frame={frame} onBinaryFrame={onBinaryFrame} now={now} touches={touches} audible={audible} join={joinShown(session.id, session.phase)} />
  if (!lit) return surface
  return (
    <div class="board board--match" {...rigOf(lit)}>
      <Stage />
      {surface}
    </div>
  )
}

function StandingRow({ r, i, top, called, popped, joins }: { r: Standing; i: number; top: boolean; called: boolean; popped: Set<string>; joins?: Joins }) {
  const d = useDelta(r.score)
  const tag = useGone(called || null, false)
  const fresh = !!joins?.fresh(r.key)
  const enter = popped.has(r.key) ? '' : fresh ? ' fx-drop' : ' fx-pop'
  return (
    <li
      data-key={r.key}
      data-score={r.score}
      data-review-id={`board:standing:${r.key}`}
      class={`row fx-anchor${enter}${r.away ? ' is-away' : ''}${top ? ' is-top' : ''}`}
      style={{ '--id': r.color }}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget && (e.animationName === 'fx-pop' || e.animationName === 'fx-drop')) popped.add(r.key) }}
    >
      {d.n > 0 && <span key={d.n} class={d.up ? 'row__flash' : 'row__flash is-down'} aria-hidden="true" />}
      {tag.shown && (
        <span
          class={tag.leaving ? 'row__tag fx-fade fx-fade--out' : 'row__tag fx-rubber-stamp'}
          data-review-id="board:new-leader"
          onAnimationEnd={(e) => tag.leaving && e.target === e.currentTarget && tag.gone()}
        >
          New leader
        </span>
      )}
      <span class={rankClass(r)}>{placeLabel(r)}</span>
      <span class="row__label">{r.label}</span>
      {r.away && <span class="chip chip--away">away</span>}
      <ScoreChange class="row__score readout" score={r.score} delta />
      {fresh && <Burst kind="sparkle" count={8} tint={r.color} />}
    </li>
  )
}

export function Standings({ rows, list, joins, newTop }: { rows: Standing[]; list: RefObject<HTMLOListElement>; joins?: Joins; newTop?: string | null }) {
  const popped = useRef(new Set<string>())
  return (
    <ol class="stack" ref={list} style={{ '--n': rows.length }}>
      {rows.map((r, i) => {
        const top = r.score > 0 && r.score === rows[0].score
        return <StandingRow key={r.key} r={r} i={i} top={top} called={top && r.key === newTop} popped={popped.current} joins={joins} />
      })}
    </ol>
  )
}

export function Board({ preview }: { preview?: BoardPreview } = {}) {
  const { state, now, link, send, minigameFrame, onBinaryFrame, minigameTouches, practice, reactions } = useSocket('board', preview?.socket)
  const pulseNow = usePracticeTime(practice, practiceLobbyId(state), preview?.practiceNow)
  const pillNow = useLitTime(freshReactions(reactions, preview?.practiceNow ?? performance.now()).length > 0, preview?.practiceNow)
  const reacted = shownPills(reactions, state?.round.questionId, pillNow)

  const [audible, setAudible] = useState(!!preview)
  const [warming, setWarming] = useState(!preview)
  const live = audible && !preview
  const heard = useRef(live)
  heard.current = live
  useEffect(() => {
    if (preview) return
    warmFonts()
    prefetchAudio('board')
    let a = 0
    let b = 0
    a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => setWarming(false))
    })
    return () => {
      cancelAnimationFrame(a)
      cancelAnimationFrame(b)
    }
  }, [preview])
  useEffect(() => (preview ? undefined : onGesture(() => {
    prime(...SCORES_CUES, ...POUR_CUES, 'open', 'leader', 'stamp', 'award', 'penalty', 'join', 'climb', 'flap', 'score-tick', 'ink-miss', 'poker-poof', 'poker-flip', 'tick', 'tick-last', 'time-up', 'podium', 'fanfare')
    setAudible(true)
  })), [preview])

  const packImages = state?.reading?.images?.join('|') ?? ''
  useEffect(() => {
    if (preview || !packImages) return
    for (const url of packImages.split('|')) void warmImage(url)
  }, [packImages, preview])

  const sound = state?.sound
  useEffect(() => {
    if (!preview && sound) setMix(sound)
  }, [sound?.volume, sound?.music, sound?.muted, preview])
  const toggleMute = useRef(() => {})
  toggleMute.current = () => void send({ t: 'act', act: 'sound', data: { muted: !sound?.muted } })
  useEffect(() => {
    if (preview) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.key.toLowerCase() !== 'm') return
      if (!heard.current) return
      toggleMute.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [preview])

  const paused = state?.pausedAt !== undefined
  const clock = useRoomClock(state?.pausedAt, now)
  const opening = useOpen(state?.round, clock, undefined, !preview && !paused)
  const open = preview?.open ?? opening.open

  const enter = useRef(new Map<string, number>())
  const nextSlot = useRef(0)
  const round0 = useRef('')

  const order = state?.round.order ?? []
  const buzzes = order.length
  if (state && state.round.attemptId !== round0.current) {
    round0.current = state.round.attemptId
    enter.current = new Map()
  }
  const nowMs = performance.now()
  if (order.some((b) => !enter.current.has(b.playerId))) {
    const gap = markGap()
    for (const b of order) {
      if (enter.current.has(b.playerId)) continue
      const at = Math.max(nowMs, nextSlot.current)
      enter.current.set(b.playerId, Math.round(at - nowMs))
      nextSlot.current = at + gap
    }
  }

  const joined = useRef({ known: null as Set<string> | null, stale: state, at: new Map<string, number>(), landed: new Set<string>(), chime: [] as string[] })
  if (link !== 'online') {
    joined.current.known = null
    joined.current.stale = state
  } else if (state && !preview && state !== joined.current.stale) {
    const ids = state.players.map((p) => p.id)
    for (const id of arrivals(joined.current.known, ids)) {
      joined.current.at.set(id, nowMs)
      joined.current.chime.push(id)
    }
    joined.current.known = new Set(ids)
  }
  const joins: Joins = {
    fresh: (id) => nowMs - (joined.current.at.get(id) ?? -Infinity) < JOIN_FRESH_MS,
    landed: joined.current.landed,
  }
  useEffect(() => {
    const ids = joined.current.chime.splice(0)
    if (!live || !state) return
    ids.forEach((id, i) => {
      const already = Math.max(0, state.players.findIndex((p) => p.id === id))
      play('join', { rateScale: joinRate(already), offsetMs: i * JOIN_GAP_MS, gain: runGain('join', ids.length) })
    })
  })

  const pressed = useRef<Record<string, number>>({})
  useEffect(() => {
    const was = pressed.current
    pressed.current = Object.fromEntries(Object.entries(practice.pulses).map(([id, p]) => [id, p.seq]))
    if (!live) return
    for (const [id, seq] of Object.entries(pressed.current)) if (seq > (was[id] ?? 0)) playSpaced('stamp')
  }, [practice])

  const standingsList = useRef<HTMLOListElement>(null)
  const awarding = useRef(false)
  const scoresUp = useRef(false)
  useFlip(standingsList, (_, gains) => {
    if (!heard.current || scoresUp.current) return
    for (const hit of pourCues(gains, awarding.current ? 160 : 0)) play(hit.cue, hit)
  })

  const seen = useRef(0)
  useEffect(() => {
    const was = seen.current
    seen.current = buzzes
    if (!live || buzzes <= was) return
    for (let i = was; i < buzzes; i++)
      playSpaced(i === 0 ? 'leader' : 'stamp')
  }, [buzzes, live])

  const reveal = useReveal(state?.round, !preview)
  const settled = preview?.settled ?? reveal.settled
  const retired = preview?.retired ?? reveal.retired
  const onSettled = preview ? undefined : reveal.onSettled
  const hold = useRevealHold(state?.round, clock, !preview, paused)
  const holding = preview ? preview.revealing : hold
  const settledAt = state?.round.settledAt
  const behind = useRef<RevealBehind>({ ms: 0, paused: false })
  behind.current = nextRevealBehind(behind.current, state?.round.questionId, settledAt, clock(), paused, !!preview)
  const scoresNow = state ? (holding ? scoresBeforeReveal(state) : state.scores) : {}
  const judged = useRef<State['scores'] | null>(null)
  if (settled || !judged.current) judged.current = scoresNow
  const scoresShown = judged.current
  const finale = useFinale(state, clock, !preview && !paused)
  const scoresStep = useScores(state?.scoresBeat, clock, !preview && !paused)

  const [spent, setSpent] = useState(0)
  const closed = state?.round.closesAt !== undefined && spent === state?.round.closesAt
  const reboundHeld = useReboundHold(state, retired || !!state?.readingActive, !preview && !paused)
  const wall = state && (!state.minigame || state.minigame.phase === 'ready') ? wallOf(state, { open, settled, retired, revealing: holding, closed, reboundHeld, scoresStep }) : null
  awarding.current = !!wall?.award
  scoresUp.current = !!wall?.scores && scoresStep !== 'over'
  const [podiumOpen, setPodiumOpen] = useState(false)
  useEffect(() => {
    if (!wall?.finale || finale.step !== 1) setPodiumOpen(false)
  }, [!!wall?.finale, finale.step, state?.setlist?.spentAt])

  const goldKey = state && wall?.light === 'gold' ? `${state.round.questionId}:${wall.hero?.name ?? ''}` : ''
  const goldAtLoad = useRef<string | null>(null)
  if (state && wall && goldAtLoad.current === null) {
    const landed = settled ? wall : wallOf(state, { open, settled: true, retired, revealing: holding, closed, reboundHeld, scoresStep })
    goldAtLoad.current = preview || landed.light !== 'gold' ? '' : `${state.round.questionId}:${landed.hero?.name ?? ''}`
  }
  const here = state?.players.filter((p) => p.connected).length ?? 0
  const grooving = !paused && !!state && (state.minigame ? state.minigame.phase === 'ready' && !MINIGAMES[state.minigame.id].lobbyOnBoard : groovesAt(wall!.moment))
  const countdown = wall?.countdown ?? null
  const counting = !paused && !!countdown && !countdown.early && spent !== countdown.until
  const bed = counting ? `tension:${countdown.until}` : grooving ? 'groove' : ''
  const buildMs = useRef(0)
  useEffect(() => {
    if (!live) return
    if (!counting && !paused) buildMs.current = 0
    if (counting) {
      const left = Math.max(0, countdown.until - clock())
      buildMs.current = Math.max(buildMs.current, left)
      stopBed()
      bedIntensity(buildMs.current ? 1 - left / buildMs.current : 1, 0)
      startBed('tension', left % 1000, left)
      bedIntensity(1, left)
    } else if (grooving) {
      bedIntensity(Math.min(1, here / GROOVE_FULL))
      startBed('groove')
    } else stopBed(paused)
  }, [bed, live, paused])
  const prevPaused = useRef<boolean | null>(null)
  useEffect(() => {
    if (prevPaused.current === null) {
      prevPaused.current = paused
      return
    }
    if (prevPaused.current !== paused) {
      prevPaused.current = paused
      if (live) timeStopCue(paused)
    }
  }, [paused, live])
  useEffect(() => {
    if (live && bed === 'groove') bedIntensity(Math.min(1, here / GROOVE_FULL))
  }, [here])

  const called = useRef<FinaleSeen>(null)
  const spentAt = wall?.finale ? state?.setlist?.spentAt : undefined
  useEffect(() => {
    if (spentAt === undefined) return void (called.current = null)
    const cue = finaleCue(called.current, spentAt, finale.step)
    called.current = { key: spentAt, step: finale.step }
    if (cue && live) play(cue.cue, { rateScale: cue.rateScale })
  }, [spentAt, finale.step])

  const lit = wall?.light === 'open'
  useEffect(() => {
    if (lit && heard.current) play('open')
  }, [lit])

  const choiceRevealKey = wall?.choices && state?.round.kind === 'choice' && state.round.truth !== undefined ? state.round.questionId : ''
  const choiceSoundSeen = useRef<string | null>(null)
  useEffect(() => {
    if (!choiceRevealKey || !state?.round.choices || state.round.truth === undefined) {
      choiceSoundSeen.current = null
      return
    }
    if (!live || choiceSoundSeen.current === choiceRevealKey) return
    choiceSoundSeen.current = choiceRevealKey
    const lag = state.round.settledAt !== undefined ? Math.max(0, now() - state.round.settledAt) : behind.current.ms
    const winners = Object.values(state.round.answers ?? {}).filter((p) => p === state.round.truth).length
    const stops: (() => void)[] = []
    for (const { cue, offsetMs = 0, rateScale, gain } of choiceRevealCues(state.round.choices.length - 1, winners)) {
      if (offsetMs - lag < -80) continue
      stops.push(play(cue, { offsetMs: Math.max(0, offsetMs - lag), rateScale, gain }))
    }
    return () => { for (const stop of stops) stop() }
  }, [choiceRevealKey, live])

  const closestRevealKey = wall?.closest && state?.round.kind === 'closest' && state.round.truth !== undefined ? state.round.questionId : ''
  const closestSoundSeen = useRef<string | null>(null)
  useEffect(() => {
    if (!closestRevealKey || state?.round.truth === undefined) {
      closestSoundSeen.current = null
      return
    }
    if (!live || closestSoundSeen.current === closestRevealKey) return
    closestSoundSeen.current = closestRevealKey
    const lag = state.round.settledAt !== undefined ? Math.max(0, now() - state.round.settledAt) : behind.current.ms
    const guesses = Object.keys(state.round.answers ?? {}).length
    const hasWinners = Object.keys(state.round.paid ?? {}).length > 0
    const stops: (() => void)[] = []
    for (const { cue, offsetMs = 0, rateScale, gain } of closestRevealCues(guesses, hasWinners)) {
      if (offsetMs - lag < -80) continue
      stops.push(play(cue, { offsetMs: Math.max(0, offsetMs - lag), rateScale, gain }))
    }
    return () => { for (const stop of stops) stop() }
  }, [closestRevealKey, live])

  const orderRevealKey = wall?.ordering?.reveal && state?.round.kind === 'order' ? `${state.round.questionId}:${state.round.settledAt ?? 0}` : ''
  const orderSoundSeen = useRef<string | null>(null)
  useEffect(() => {
    if (!orderRevealKey || !wall?.ordering?.reveal) {
      orderSoundSeen.current = null
      return
    }
    if (!live || paused || orderSoundSeen.current === orderRevealKey) return
    orderSoundSeen.current = orderRevealKey
    const rev = wall.ordering.reveal
    const lag = rev.at > 0 ? Math.max(0, clock() - rev.at) : behind.current.ms
    const hasPerfect = rev.entries.some((e) => e.perfect)
    const hasPartial = rev.entries.some((e) => e.paid > 0)
    const checked: number[] = []
    const survivorsAfter = rev.steps.map((step) => {
      checked.push(...step)
      return rev.entries.filter((e) => checked.every((p) => e.got[p])).length
    })
    const stops: (() => void)[] = []
    for (const { cue, offsetMs = 0, rateScale, gain } of orderRevealCues(rev.steps, survivorsAfter, hasPerfect, hasPartial)) {
      if (offsetMs - lag < -80) continue
      stops.push(play(cue, { offsetMs: Math.max(0, offsetMs - lag), rateScale, gain }))
    }
    return () => { for (const stop of stops) stop() }
  }, [orderRevealKey, live, paused])

  const wantsPinMap = state?.round.kind === 'pin' || state?.round.nextKind === 'pin'
  useEffect(() => {
    if (!wantsPinMap) return
    prefetchAtlas('110m')
    prefetchAtlas('50m')
  }, [wantsPinMap])

  const pinRevealKey = wall?.pin?.reveal && state?.round.kind === 'pin' ? `${state.round.questionId}:${state.round.settledAt ?? 0}` : ''
  const pinSoundSeen = useRef<string | null>(null)
  useEffect(() => {
    if (!pinRevealKey || !wall?.pin?.reveal) {
      pinSoundSeen.current = null
      return
    }
    if (!live || paused || pinSoundSeen.current === pinRevealKey) return
    pinSoundSeen.current = pinRevealKey
    const rev = wall.pin.reveal
    const lag = rev.at > 0 ? Math.max(0, clock() - rev.at) : behind.current.ms
    const stops: (() => void)[] = []
    for (const { cue, offsetMs = 0, rateScale, gain } of pinRevealCues(rev.pins.map((m) => m.km))) {
      if (offsetMs - lag < -80) continue
      stops.push(play(cue, { offsetMs: Math.max(0, offsetMs - lag), rateScale, gain }))
    }
    return () => { for (const stop of stops) stop() }
  }, [pinRevealKey, live, paused])

  const prevDuel = useRef<State['duel']>(undefined)
  const duelPending = useRef<(() => void)[]>([])
  useEffect(() => () => { for (const stop of duelPending.current) stop(); duelPending.current = [] }, [])
  useEffect(() => {
    const cues = duelCues(prevDuel.current, state?.duel)
    prevDuel.current = state?.duel
    if (!state?.duel || !state.duel.seated) {
      for (const stop of duelPending.current) stop()
      duelPending.current = []
    }
    if (!state?.duel || !live || !cues.length) return
    for (const { cue, ...opts } of cues) {
      const stop = play(cue, opts)
      if (opts.offsetMs) duelPending.current.push(stop)
    }
  }, [state?.duel, live])

  const takeover = useRef('')
  const missed = useRef('')
  if (wall?.takeover) takeover.current = wall.takeover
  if (state && wall?.hero?.tone === 'penalised') missed.current = `${state.round.questionId}:${wall.hero.name}`
  const wallEl = useRef<HTMLElement>(null)
  useShake(wallEl, takeover.current, !!state)
  const dead = wall && !wall.hero && !wall.choices && wall.call?.tone === 'none' && !wall.call.names.length ? wall.call : null
  const stampedAlone = useRef<string | null>(null)
  if (state && dead && !dead.headline) stampedAlone.current = state.round.questionId
  const beatWasUp = useRef(false)
  const fromBeat = beatWasUp.current
  beatWasUp.current = !!wall?.scores && scoresStep !== 'over'
  const matchWasUp = useRef(false)
  const fromMatch = matchWasUp.current
  matchWasUp.current = !!state && !wall

  const strip = useGone(wall?.bill && !wall.bill.marquee ? wall.bill : null, !wall)
  const stake = useGone(wall && wall.value !== null && !wall.bill?.stake && !wall.reveal ? wall.value : null, !wall)
  const revealStake = useGone(wall && wall.value !== null && !wall.bill?.stake && wall.reveal ? { value: wall.value, reveal: wall.reveal } : null, !wall)
  const outs = useGone(wall && wall.out.length > 0 ? wall.out.join(', ') : null, !wall)
  const lastMilestone = useRef<string | null>(null)
  const milestone = wall?.milestone && (wall.milestone === lastMilestone.current || (!strip.leaving && !stake.leaving && !revealStake.leaving)) ? wall.milestone : null
  lastMilestone.current = milestone

  const pauseVeil = usePauseVeil(paused, !!preview)
  const pausedOverlay = pauseVeil.shown ? (
    <div
      class={pauseVeil.open ? (preview ? 'board__paused is-open is-instant' : 'board__paused is-open') : 'board__paused'}
      data-overlap
      data-review-id="board:paused"
      role="status"
      aria-hidden={!paused}
    >
      <div class="board__paused-card">
        <span class="eyebrow">Break</span>
        <p class="board__paused-title">Paused</p>
        <p class="board__paused-sub">Waiting for host to resume</p>
      </div>
    </div>
  ) : null

  if (!state) return <main class="board"><p class="board__idle">Connecting</p></main>
  if (!wall || (wall.title && state.minigame && MINIGAMES[state.minigame.id].lobbyOnBoard)) return <>
    <Handover side="match" id={boardKey(state.minigame!)} still={!!preview}><Match state={state} frame={minigameFrame} onBinaryFrame={preview ? undefined : onBinaryFrame} now={clock} touches={minigameTouches} audible={audible} /></Handover>
    {pausedOverlay}
  </>

  const { round } = state
  const w = wall!
  const staged = !!w.title || !!w.finale || (!!w.scores && scoresStep !== 'over')
  const heroId = w.hero && (round.order.find((b) => b.name === w.hero!.name)?.playerId ?? state.players.find((p) => p.name === w.hero!.name)?.id)
  const heroColor = state.teams.find((t) => t.id === w.hero?.team?.id)?.color ?? (heroId ? colorForPlayer(state, heroId) : undefined)
  const total = state.players.length
  const seating = willSeat(state)
  const setlistLabel = setlistPosition(state)
  const colorOf = (id: string) => colorForPlayer(state, id)
  const beams = w.beams && {
    left: { color: colorOf(w.beams.left.id), cut: w.beams.left.cut },
    right: { color: colorOf(w.beams.right.id), cut: w.beams.right.cut },
  }
  const late = !!dead?.headline && stampedAlone.current !== round.questionId
  const pairAside = !!dead?.headline && w.faceoff
  const revealAt = w.choices && w.call ? sooner(choiceTimes(w.choices.options.length - 1, w.call.names.length), behind.current.ms) : null
  const qrBig = state.players.length === 0 || state.arrival?.kind === 'lobby'

  const podiumStep = w.finale ? (finale.step === 1 && (podiumOpen || !!preview) ? 'podium' : String(finale.step)) : undefined

  const stage = (
    <main class="board" data-review-id="board:root" data-paused={paused ? 'true' : undefined} data-podium={podiumStep} {...rigOf({ light: w.light, color: heroColor, beams: beams ?? undefined })}>
      <Stage flash={takeover.current} miss={missed.current} podium={!preview && podiumStep ? podiumStep : ''} />
      <section
        ref={wallEl}
        class={w.moment.startsWith('choice:') || w.moment.startsWith('closest:') || w.moment.startsWith('order:') || w.moment.startsWith('pin:') ? `board__wall is-choice${revealAt || ((w.moment === 'order:reveal' || w.moment === 'pin:reveal') && holding !== 'dark') ? ' is-called' : ''}` : dead ? `board__wall is-dead${late ? ' has-late-answer' : ''}` : 'board__wall'}
        style={revealAt ? { '--headline-at': `${revealAt.headlineAt}ms`, '--travel-dur': `${CHOICE_REVEAL.travelMs}ms` } : undefined}
      >
        {w.landslide && <LandslideBoard key={round.questionId} wall={w.landslide} now={clock} still={!!preview} sound={live && !paused} colorOf={colorOf} />}
        {w.named && <NameBoard key={round.questionId} wall={w.named} now={clock} still={!!preview} sound={live && !paused} colorOf={colorOf} />}
        {w.link && <LinkBoard key={round.questionId} wall={w.link} now={clock} still={!!preview} sound={live && !paused} paused={paused} late={behind.current.ms} colorOf={colorOf} />}
        {w.countdown && (
          <Countdown
            until={w.countdown.until}
            now={clock}
            tense
            frozen={!!preview || paused}
            sound={live && !paused}
            early={w.countdown.early}
            onZero={() => setSpent(w.countdown!.until)}
          />
        )}
        {goldKey && goldKey !== goldAtLoad.current && !w.scores && !(w.named && !w.named.cleared) && (
          <span key={goldKey} class="board__cannons board__cannons--award" aria-hidden="true">
            <Burst kind="confetti" count={22} from="left" angle={-62} spread={30} />
            <Burst kind="confetti" count={22} from="right" angle={-118} spread={30} />
          </span>
        )}
        <div class="board__status" data-review-id="board:status">
          {w.chip === 'open' && <span class="chip chip--open">Open</span>}
          {w.chip === 'standby' && <span class="chip chip--armed">Standing by</span>}
          {!staged && (
            <span class="chip">
              {here === total ? here : `${here} of ${total}`} {(here === total ? here : total) === 1 ? 'player' : 'players'}
            </span>
          )}
          {setlistLabel && !staged && (
            <span key={state.setlist?.at} class="chip chip--setlist fx-flip" data-review-id="board:setlist">
              {setlistLabel.split(' · ').map((part) => <span key={part} class="chip__part">{part}</span>)}
            </span>
          )}
          {!audible && <span class="chip">Press any key for sound</span>}
        </div>

        {strip.shown && <Bill bill={strip.shown} colorOf={colorOf} leaving={strip.leaving} onGone={strip.gone} />}

        {w.title ? (
          <TitleCard state={state} card={w.title} live={live} still={!!preview} after={fromBeat ? 'beat' : fromMatch ? 'match' : undefined} />
        ) : w.arrival ? (
          <ArrivalBoard state={state} feedback={practice} pulseNow={pulseNow} joins={joins} />
        ) : w.scores && scoresStep !== 'over' ? (
          <ScoresBeat key={w.scores.id} scores={w.scores} step={scoresStep} colorOf={(r) => r.color ?? colorForPlayer(state, r.key)} sound={live && !paused} left={preview ? undefined : scoresLeft(state.scoresBeat, now())} since={preview ? 0 : clock() - state.scoresBeat!.at} still={!!preview} />
        ) : w.landslide || w.named || w.link ? null : (<>
        <div class="board__above">
          {(w.transcript || w.award) ? (
            <>
              {w.transcript ? (
                <Spoken
                  prefix="board"
                  transcript={w.transcript.text}
                  hit={w.transcript.hit}
                  onSettled={onSettled}
                  instant={!!preview}
                />
              ) : (
                <Held class="board__spoken" />
              )}
              {w.award ? (
                <p data-review-id="board:award" class={isPenalty(w.award) ? 'board__award fx-anchor is-neg' : 'board__award fx-anchor'}>
                  {w.hero && w.call
                    ? w.call.stamp
                    : w.award.scoreless
                      ? (isPenalty(w.award) ? 'Wrong' : 'Correct')
                      : `${w.award.points > 0 ? '+' : ''}${w.award.points}`}
                  <Burst kind={isPenalty(w.award) ? 'dust' : 'stars'} from={['left', 'bottom', 'right']} />
                </p>
              ) : (
                <Held class="board__award" />
              )}
              {w.award?.answer ? (
                <p class="board__answer fx-rise" data-review-id="board:answer">{w.award.answer}</p>
              ) : (
                <Held class="board__answer" />
              )}
            </>
          ) : dead ? (
            <>
              {pairAside && (
                <p class="board__question is-aside board__pair-aside fx-fade" data-review-id="board:faceoff">
                  {pairAside.map((who, i) => (
                    <Fragment key={who.id}>
                      {i === 1 && <span class="bill__vs">vs</span>}
                      <span class={who.out ? 'is-out' : undefined}>{who.name}</span>
                    </Fragment>
                  ))}
                </p>
              )}
              {dead.stamp && <p key="dead" data-review-id="board:award" class="board__award fx-anchor is-none">{dead.stamp}</p>}
            </>
          ) : w.closest?.truth ? (
            <p
              data-review-id="board:award"
              class={w.closest.winners?.length ? 'board__award is-closest fx-anchor' : 'board__award is-closest fx-anchor is-none'}
              style={{ animationDelay: closestStampDelay(w.closest, behind.current.ms), '--stamp-at': closestStampDelay(w.closest, behind.current.ms) }}
            >
              {closestStamp(w.closest)}
              {!!w.closest.winners?.length && <Burst kind="stars" from={['left', 'bottom', 'right']} />}
            </p>
          ) : null}
        </div>

        <div
          class="board__mid"
          data-rig-subject={w.moment === 'choice:listening' || w.moment === 'choice:picking' || w.moment === 'closest:listening' || w.moment === 'closest:guessing' || w.moment === 'order:listening' || w.moment === 'order:ordering' || w.moment === 'pin:listening' || w.moment === 'pin:pinning' ? '' : undefined}
        >
          {w.hero && <Hero {...w.hero} color={heroColor} />}
          {w.bill?.marquee && <Bill bill={w.bill} colorOf={colorOf} />}
          {w.call && !w.hero && !w.choices && (!dead || dead.headline) && <Call call={dead ? { ...dead, stamp: undefined } : w.call} colorOf={colorOf} />}
          {w.finale && (
            <Finale key={state.setlist?.spentAt} tiers={w.finale} step={finale.step} elapsedMs={finale.elapsed} cards={state.night ? recapCards(state.night, state) : []} onPodium={setPodiumOpen} />
          )}
          {w.next !== null && <NextBill next={w.next} last={lastUp(state)} />}
          {w.nominations && (
            <div class="board__noms" data-review-id="board:nominations" data-rig-target>
              <p class="board__noms-head">{w.nominations.line}</p>
              {w.nominations.grouping === 'teams' ? (
                <div class="board__sides">
                  {state.teams.map((team) => (
                    <div key={team.id} class="board__sidepool">
                      <p class="eyebrow" style={{ color: team.color }}>
                        {team.name}
                      </p>
                      <NomList
                        state={state}
                        seating={seating}
                        live={live && !state.duel?.seated}
                        entries={nominees(state).filter(
                          (e) =>
                            state.players.find((p) => p.id === e.playerId)?.teamId === team.id,
                        )}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <NomList state={state} seating={seating} live={live && !state.duel?.seated} entries={nominees(state)} />
              )}
            </div>
          )}
          {w.clue && !dead?.headline && <Question {...w.clue} reveal={w.reveal} now={clock} />}
          {w.faceoff && !pairAside && <FaceOff pair={w.faceoff} line={w.pairLine} dead={!!dead} colorOf={colorOf} />}
          {w.prompt === 'welcome' ? (
            <p data-review-id="board:prompt" class="board__sign fx-neon">Party Buzzer</p>
          ) : w.prompt && (
            <p data-review-id="board:prompt" class={w.prompt === 'buzz' ? 'board__prompt' : 'board__idle'}>{PROMPT_TEXT[w.prompt]}</p>
          )}
        </div>

        <div class="board__below">
          {w.prompt === 'welcome' && <p class="board__lead fx-rise" data-review-id="board:lead">Scan to join · your phone is the buzzer</p>}
          {w.waiting?.kind === 'choice' && (
            <div class="board__choices is-waiting" data-review-id="board:choices-waiting">
              <div class="board__status-row">
                <p class="board__listen-note">Listen · choices after the question</p>
              </div>
              <ol class="board__grid">
                {Array.from({ length: w.waiting.count }, (_, i) => (
                  <li key={i} class="board__choice is-placeholder">
                    <div class="choice__cell">
                      <span class="choice__letter">{LETTERS[i]}</span>
                      <span class="choice__option" aria-hidden="true">{'\u00a0'}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {w.waiting?.kind === 'closest' && (
            <div class="closest is-waiting" data-review-id="board:closest-waiting">
              <div class="board__status-row" aria-hidden="true" />
              <div class="closest__line">
                <p class="closest__ask">Listen · guess after the question</p>
              </div>
            </div>
          )}
          {w.waiting?.kind === 'order' && <OrderWaiting />}
          {w.waiting?.kind === 'pin' && <PinWaiting />}
          {w.choices && <Choices c={w.choices} call={w.call} times={revealAt} now={clock} colorOf={colorOf} />}
          {w.ordering && (
            <OrderBoard
              key={round.questionId}
              o={w.ordering}
              closed={!w.ordering.reveal && (allAnswered(state) || (w.ordering.closesAt !== undefined && clock() >= w.ordering.closesAt))}
              now={clock}
              paused={paused}
              still={!!preview}
              colorOf={colorOf}
            />
          )}
          {w.pin && (
            <PinBoard
              key={round.questionId}
              p={w.pin}
              closed={!w.pin.reveal && (allAnswered(state) || (w.pin.closesAt !== undefined && clock() >= w.pin.closesAt))}
              now={clock}
              paused={paused}
              still={!!preview}
              colorOf={colorOf}
            />
          )}
          {w.closest && (
            <ClosestLine
              key={round.questionId}
              c={w.closest}
              late={behind.current.ms}
              closed={w.closest.truth === undefined && (allAnswered(state) || (w.closest.closesAt !== undefined && clock() >= w.closest.closesAt))}
              colorOf={colorOf}
            />
          )}
          {w.timeline && <Timeline state={state} round={round} enter={enter.current} />}
        </div>
        </>)}

        {revealStake.shown && <RevealStakes value={revealStake.shown.value} reveal={revealStake.shown.reveal} now={clock} leaving={revealStake.leaving} onGone={revealStake.gone} />}
        {stake.shown !== null && (
          <span
            class={stake.leaving ? 'chip board__stakes fx-fade fx-fade--out' : 'chip board__stakes'}
            data-review-id="board:stakes"
            onAnimationEnd={(e) => stake.leaving && e.target === e.currentTarget && stake.gone()}
          >
            {stake.shown} pts
          </span>
        )}

        {milestone && (
          <span key={milestone} class="board__milestone fx-rise" data-review-id="board:milestone">{milestone}</span>
        )}

        {w.title && <JoinCode small={!qrBig} />}

        {outs.shown !== null && (
          <p
            key={outs.shown}
            class={outs.leaving ? 'board__outs fx-fade fx-fade--out' : 'board__outs fx-rise'}
            data-review-id="board:lockouts"
            onAnimationEnd={(e) => outs.leaving && e.target === e.currentTarget && outs.gone()}
          >
            {outs.shown} out
          </p>
        )}

        {!w.arrival && !w.title && (
          <Reactions state={state} reacted={reacted} rows={w.timeline ? rowsOf(round.order) : 0} now={pillNow} frozen={!!preview} />
        )}
        {warming && (
          <div class="board__warm" aria-hidden="true">
            <span class="rig-flash" />
            <span class="board__hero board__hero--toned"><span class="board__hero-tone" data-text="W">W</span></span>
            <span class="board__award">W</span>
            <span class="timeline__pin" />
            <span class="timeline__name" data-text="W">W</span>
            <NextBill next={{ value: 500, heat: { at: 0.94, band: 'peak' } }} />
          </div>
        )}
      </section>

      <aside class="board__side">
        <div class="board__standings" data-review-id="board:standings">
          <p class="eyebrow">Standings</p>
          <Standings list={standingsList} rows={standings({ ...state, scores: scoresShown })} joins={joins} newTop={w.newTop} />
        </div>

        {!w.title && <JoinCode small={!qrBig} finale={!!w.finale} />}

        <div class="board__foot">
          <span class="lamp" data-link={link} role="status">
            <span class={link === 'online' ? 'lamp-dot is-on' : 'lamp-dot is-off'} aria-hidden="true" />
            {LINK_WORD[link]}
          </span>
          <button class="board__mute" aria-pressed={state.sound.muted} data-review-id="board:mute" onClick={() => toggleMute.current()}>
            {state.sound.muted ? 'Muted' : 'Sound'}<span class="key">M</span>
          </button>
        </div>
      </aside>
    </main>
  )
  return <><Handover side="stage" still={!!preview}>{stage}</Handover>{pausedOverlay}</>
}
