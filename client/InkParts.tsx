import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { quantizePoint, type ClientMsg, type InkPoint, type InkRowView, type InkTeamName, type MinigameFrame, type State } from '../shared/protocol.ts'
import {
  DRAFT_MS, FORCE_MS, LETTER_TYPE, NAME_UNITS, ROW_ASPECT, TEAM_LABEL, TOUCH_MS, ballotCells, ballotNames, ballotStep, draftCanUndo, draftStroke, draftUndo, liveDraft, lobbyColumns,
  letterAdvance, signalType, strokePath, type InkDraft, type LiveRow, type TimedTouch,
} from './ink.ts'
import { Letters } from './fx.tsx'
import { colorForPlayer, playerName } from './ui.ts'
import { mulberry32 } from '../shared/random.ts'
import { haptic } from './haptics.ts'

type InkFrame = Extract<MinigameFrame, { id: 'ink'; role: 'board' | 'player' }>
const W = 500
const H = W / ROW_ASPECT
const ASPECT = { '--ink-aspect': ROW_ASPECT } as Record<string, number>

export function useInkPad(frame: InkFrame | null) {
  const pad = useRef<InkFrame['pad'] | null>(null)
  const match = useRef('')
  if (frame && match.current !== frame.matchId) {
    match.current = frame.matchId
    pad.current = null
  }
  if (frame?.pad) pad.current = frame.pad
  return pad.current ?? null
}

export function InkDefs() {
  return <svg class="ink-defs" width="0" height="0" aria-hidden="true">
    <filter id="ink-px" filterUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
      <feFlood x="1" y="1" width="2" height="2" />
      <feComposite width="5" height="5" />
      <feTile result="grid" />
      <feComposite in="SourceGraphic" in2="grid" operator="in" />
      <feMorphology operator="dilate" radius="2.5" />
    </filter>
    <filter id="ink-pencil" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="4" result="grain" />
      <feDisplacementMap in="SourceGraphic" in2="grain" scale="1.4" result="wobble" />
      <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 2.4 -0.45" result="tooth" />
      <feComposite in="wobble" in2="tooth" operator="in" />
    </filter>
  </svg>
}

export const PenIcon = () => <svg class="ink-icon" viewBox="0 0 16 16" aria-hidden="true">
  <path d="M3 13l1-4 6.5-6.5a1.4 1.4 0 0 1 2 2L6 11z M9.5 3.5l3 3" />
</svg>

export const EyeIcon = () => <svg class="ink-icon" viewBox="0 0 16 16" aria-hidden="true">
  <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
  <circle cx="8" cy="8" r="2" />
</svg>

const seedOf = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261)

export function DiscardSlip({ text }: { text: string }) {
  const rand = mulberry32(seedOf(text))
  const between = (a: number, b: number) => a + rand() * (b - a)
  const top = Array.from({ length: 15 }, (_, i) => `${(i / 14) * 100}% ${between(0, 4)}%`)
  const bottom = Array.from({ length: 8 }, (_, i) => `${100 - (i / 7) * 100}% ${between(90, 100)}%`)
  const passes = 5 + Math.floor(rand() * 3)
  let d = `M${between(2, 10)} ${between(18, 30)}`
  for (let i = 1; i <= passes; i++) {
    const y = 18 + (i / passes) * 62 + between(-6, 6)
    d += ` Q${between(35, 65)} ${y + between(-16, 16)} ${i % 2 ? between(88, 99) : between(1, 12)} ${y}`
  }
  return <li class="ink-slip" style={{ '--tilt': `${between(-4, 4)}deg` }}>
    <div class="ink-slip__paper" style={{ clipPath: `polygon(${[...top, ...bottom].join(',')})` }}>
      <span class="ink-slip__type">{text}</span>
      <svg class="ink-slip__scribble" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d={d} filter="url(#ink-pencil)" />
      </svg>
    </div>
  </li>
}

const LOBBY_SEATS = 8

export function InkLobby({ state, playerId, send }: { state: State; playerId?: string | null; send?: (msg: ClientMsg) => void }) {
  const columns = lobbyColumns(state)
  const mine = playerId ? state.minigame?.lobby?.teams[playerId] : undefined
  const volunteering = !!playerId && !!state.minigame?.lobby?.volunteers.includes(playerId)
  return <section class="ink-lobby">
    {columns.map((column) => <div key={column.team} class={`ink-lobby__team ink-lobby__team--${column.team}`}>
      <header>
        <span class="ink-team-name">{TEAM_LABEL[column.team]}</span>
        <span class={column.over ? 'readout ink-lobby__count is-over' : 'readout ink-lobby__count'}>{column.count}/{column.cap}</span>
      </header>
      <ul>
        {column.members.map((member) => <li key={member.id} style={{ color: colorForPlayer(state, member.id) }}>
          {member.name}{member.volunteer && <span class="ink-lobby__star" role="img" aria-label="volunteer to write"><PenIcon /></span>}
        </li>)}
        {Array.from({ length: Math.max(0, LOBBY_SEATS - column.members.length) }, (_, i) =>
          <li key={`seat${i}`} class="ink-lobby__seat" aria-hidden="true">{'\u00a0'}</li>)}
      </ul>
      {send && <button
        class={mine === column.team ? 'btn btn--primary' : 'btn'}
        aria-label={mine === column.team ? `Leave ${TEAM_LABEL[column.team]}` : `Join ${TEAM_LABEL[column.team]}`}
        onClick={() => send({ t: 'minigameLobby', change: mine === column.team ? { do: 'leave' } : { do: 'join', team: column.team } })}
      >{mine === column.team ? 'Leave' : 'Join'}</button>}
    </div>)}
    {send && mine && <button
      class={volunteering ? 'btn btn--primary ink-lobby__volunteer' : 'btn ink-lobby__volunteer'}
      onClick={() => send({ t: 'minigameLobby', change: { do: 'volunteer', on: !volunteering } })}
    >{volunteering ? 'Volunteering to write' : 'Volunteer to write'}</button>}
  </section>
}

export function Touchable({ state, target, touches, onTouch, class: className, children }: {
  state: State
  target: string
  touches: TimedTouch[]
  onTouch?: (target: string, x: number, y: number) => void
  class?: string
  children: ComponentChildren
}) {
  const now = performance.now()
  return <div
    class={`ink-touchable ${className ?? ''}`}
    onContextMenu={(event) => event.preventDefault()}
    onPointerDown={(event) => {
      if (!onTouch || (event.target as Element).closest('button, .ink-canvas')) return
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
      onTouch(target, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
    }}
  >
    {children}
    {touches.filter((touch) => touch.target === target && now - touch.at <= TOUCH_MS).map((touch) => (
      <span
        key={`${touch.playerId}-${touch.at}`}
        class="ink-ring"
        style={{ '--x': String(touch.x), '--y': String(touch.y), '--touch-ms': `${TOUCH_MS}ms`, '--ring-color': colorForPlayer(state, touch.playerId) } as Record<string, string>}
      ><span class="ink-ring__name">{touch.name}</span></span>
    ))}
  </div>
}

export function VotePips({ state, votes, choice }: { state: State; votes: { player: string; choice: string }[]; choice: (vote: string) => boolean }) {
  return <span class="ink-pips">
    {votes.filter((vote) => choice(vote.choice)).map((vote) => (
      <span key={vote.player} class="ink-pip" style={{ background: colorForPlayer(state, vote.player) }} />
    ))}
  </span>
}

export function PendingBar({ label }: { label: string }) {
  return <div class="pending" role="status">
    <span class="pending__label">{label}</span>
    <span class="pending__track"><span class="pending__sweep" /></span>
  </div>
}

export function HoldButton({ label, onHeld, ms = FORCE_MS, disabled = false }: { label: string; onHeld: () => void; ms?: number; disabled?: boolean }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [holding, setHolding] = useState(false)
  const release = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setHolding(false)
  }
  useEffect(() => { if (disabled) release() }, [disabled])
  useEffect(() => release, [])
  return <button
    class={holding ? 'btn ink-force is-holding' : 'btn ink-force'}
    style={{ '--force-ms': `${ms}ms` } as Record<string, string>}
    disabled={disabled}
    onPointerDown={() => {
      setHolding(true)
      timer.current = setTimeout(() => { release(); haptic('press'); onHeld() }, ms)
    }}
    onPointerUp={release}
    onPointerLeave={release}
    onPointerCancel={release}
  >{label}</button>
}

export function NowCard({ mine, text, children }: { mine: boolean; text: string; children?: ComponentChildren }) {
  return <section class={mine ? 'ink-now is-mine' : 'ink-now'} role="status">
    <span class="ink-now__label">{mine ? 'Your move' : 'Waiting'}</span>
    <p class="ink-now__text">{text}</p>
    {children}
  </section>
}

const CheckIcon = () => <svg class="ink-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" /></svg>

export function VoteRow({ state, self, target, touches, onTouch, selected, pips, onPress, children }: {
  state: State
  self: string | null | undefined
  target: string
  touches: TimedTouch[]
  onTouch: (target: string, x: number, y: number) => void
  selected: boolean
  pips: ComponentChildren
  onPress: () => void
  children: ComponentChildren
}) {
  const now = performance.now()
  return <button
    type="button"
    class={selected ? 'ink-vote-row is-selected' : 'ink-vote-row'}
    aria-pressed={selected}
    onContextMenu={(event) => event.preventDefault()}
    onPointerDown={(event) => {
      const area = event.currentTarget.querySelector('.ink-row, .ink-vote-row__body') ?? event.currentTarget
      const box = area.getBoundingClientRect()
      onTouch(target, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
    }}
    onClick={() => { haptic('pick'); onPress() }}
  >
    <span class="ink-vote-row__check">{selected && <CheckIcon />}</span>
    <span class="ink-vote-row__body">{children}</span>
    <span class="ink-vote-row__gutter">
      {pips}
      <span class="ink-vote-row__touches">
        {touches.filter((touch, i) => touch.target === target && touch.playerId !== self && now - touch.at <= TOUCH_MS
          && !touches.some((later, j) => j > i && later.target === target && later.playerId === touch.playerId)).map((touch) => (
          <span key={`${touch.playerId}-${touch.at}`} class="ink-vote-row__touch"
            style={{ color: colorForPlayer(state, touch.playerId), '--touch-ms': `${TOUCH_MS}ms` } as Record<string, string>}>{touch.name}</span>
        ))}
      </span>
    </span>
  </button>
}

export function LetterEntry({ onLetter, placeholder }: { onLetter: (value: string) => void; placeholder: string }) {
  return <section class="ink-letters">
    <input
      class="ink-letters__input"
      type="text"
      autoFocus
      autocomplete="off"
      autocapitalize="characters"
      maxLength={1}
      aria-label="Next letter of the guess"
      placeholder={placeholder}
      onInput={(event) => {
        const typed = event.currentTarget.value.trim()
        event.currentTarget.value = ''
        if (typed) onLetter(typed.slice(-1))
      }}
    />
  </section>
}

function RowLetters({ row, type }: { row: InkRowView; type: number }) {
  const wrong = row.wrong ? row.letters.at(-1) : null
  const kept = wrong ? row.letters.slice(0, -1) : row.letters
  return <text x={14} y={H * 0.78} class={row.won ? 'ink-letter is-won' : 'ink-letter'} style={{ fontSize: `${type}px` }} filter="url(#ink-px)">
    {kept.join('')}
    {wrong && <tspan class="is-wrong">{wrong}</tspan>}
  </text>
}

function RowInk({ row, extra, type = LETTER_TYPE }: { row: InkRowView; extra?: InkPoint[][]; type?: number }) {
  const struck = (i: number) => row.strikes.some(([from, to]) => i >= from && i <= to)
  if (row.kind === 'guess') return <RowLetters row={row} type={type} />
  return <>
    {row.strokes.map((stroke, i) => (
      <path key={i} d={strokePath(stroke.points, W, H)} class={`ink-stroke${stroke.peek ? ' is-peek' : ''}${struck(i) ? ' is-struck' : ''}`} />
    ))}
    {row.strikes.map(([from, to]) => {
      const points = row.strokes.slice(from, to + 1).flatMap((stroke) => stroke.points)
      const xs = points.map(([x]) => x * W)
      return <line key={from} x1={Math.min(...xs) - 4} x2={Math.max(...xs) + 4} y1={H / 2} y2={H / 2} class="ink-strike" />
    })}
    {row.ended && row.strokes.length > 0 && (() => {
      const last = Math.max(...row.strokes.flatMap((stroke) => stroke.points.map(([x]) => x)))
      return <circle cx={last * W + 10} cy={H * 0.85} r={3.5} class="ink-period" />
    })()}
    {extra?.map((points, i) => <path key={`live${i}`} d={strokePath(points, W, H)} class="ink-stroke is-live" />)}
  </>
}

export function InkRowSvg({ row, extra = [], cursor, type = LETTER_TYPE }: { row: InkRowView; extra?: InkPoint[][]; cursor?: boolean; type?: number }) {
  return <svg class="ink-row__svg" style={ASPECT} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
    <line x1="0" x2={W} y1={H * 0.8} y2={H * 0.8} class="ink-row__rule" />
    <RowInk row={row} extra={extra} type={type} />
    {cursor && row.kind === 'guess' && <rect class="ink-cursor" x={14 + row.letters.length * letterAdvance(type)} y={H * 0.28} width={20} height={H * 0.5} />}
    {extra.map((points, i) => {
      const [x, y] = points[points.length - 1]
      return <circle key={`beam${i}`} class="ink-beam" cx={x * W} cy={y * H} r={5} />
    })}
  </svg>
}

export function InkRowCell({ state, frame, row, team, index, touches, onTouch, label, current, class: className, children }: {
  state: State
  frame: InkFrame
  row: InkRowView
  team: InkTeamName
  index: number
  touches: TimedTouch[]
  onTouch?: (target: string, x: number, y: number) => void
  label: ComponentChildren
  current?: boolean
  class?: string
  children?: ComponentChildren
}) {
  const live = frame.live.filter((entry) => entry.team === team && entry.row === index).map((entry) => entry.points)
  const blank = !row.strokes.length && !row.letters.length && !live.length
  return <Touchable state={state} target={`row:${team}:${index}`} touches={touches} onTouch={onTouch}
    class={`ink-row${current ? ' is-current' : ''}${row.won ? ' is-won' : ''}${blank ? ' is-blank' : ''}${className ? ` ${className}` : ''}`}>
    <span class="ink-row__num">{label}</span>
    <InkRowSvg row={row} extra={live} cursor={current} />
    {children}
  </Touchable>
}

function FitNames({ names }: { names: string[] }) {
  const line = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState(names.length)
  const [width, setWidth] = useState(0)
  const key = names.join('\u0000')
  useLayoutEffect(() => setShown(names.length), [key, width])
  useLayoutEffect(() => {
    const el = line.current
    if (el && shown > 1 && el.scrollWidth > el.clientWidth) setShown(shown - 1)
  })
  useLayoutEffect(() => {
    const el = line.current?.parentElement
    if (!el) return
    const watch = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const rest = names.length - shown
  return <span class="ink-set__guessers">
    <span ref={line} class="ink-set__names">{names.slice(0, shown).join(' · ')}</span>
    {rest > 0 && <span class="ink-set__more">+{rest}</span>}
  </span>
}

type PadProps = {
  state: State
  frame: InkFrame
  pad: NonNullable<InkFrame['pad']>
  touches: TimedTouch[]
  onTouch?: (target: string, x: number, y: number) => void
  peekRows: Record<InkTeamName, number[]>
}

type BoardMarks = { missRow?: number; live?: LiveRow | null; targets?: string[] }

export function InkScreen({ state, frame, pad, touches, onTouch, peekRows, team, missRow, live, targets }: PadProps & BoardMarks & { team: InkTeamName }) {
  const inked = pad[team].findLastIndex((row, i) => row.strokes.length || row.letters.length || frame.live.some((e) => e.team === team && e.row === i)) + 1
  const current = frame.turn === team && frame.step.at !== 'over' && frame.step.at !== 'choosing' ? frame.row + 1 : 0
  const onAir = Math.max(inked, current) / pad[team].length
  const mark = (i: number) => [missRow === i && 'is-missed', live?.team === team && live.row === i && 'is-live', targets?.includes(`${team}:${i}`) && 'is-target'].filter(Boolean).join(' ') || undefined
  return <div class={`ink-screen ink-screen--${team}${targets?.length ? ' has-targets' : ''}`} style={{ '--on-air': `${onAir * 100}%` } as Record<string, string>}>
    {pad[team].map((row, i) => (
      <InkRowCell key={i} state={state} frame={frame} row={row} team={team} index={i} touches={touches} onTouch={onTouch}
        current={frame.turn === team && frame.row === i && frame.step.at !== 'over' && frame.step.at !== 'choosing' && !row.ended && (!live || (live.team === team && live.row === i))}
        class={mark(i)}
        label={<>{i + 1}{peekRows[team].includes(i + 1) && <span class="ink-row__eye" role="img" aria-label="peek row"><EyeIcon /></span>}</>}
      />
    ))}
  </div>
}

export type SetLight = 'on' | 'dim' | 'miss'

export function InkPad(props: PadProps & BoardMarks & { sets?: boolean; aside?: (team: InkTeamName) => ComponentChildren; lit?: Partial<Record<InkTeamName, SetLight>> }) {
  const { state, frame, sets, aside, lit, missRow } = props
  const nameOf = (id: string) => playerName(state, id)
  return <div class={sets ? 'ink-pad ink-pad--sets' : 'ink-pad'}>
    {sets && aside?.('sun')}
    {(['sun', 'moon'] as const).map((team) => sets
      ? <figure key={team} class={`ink-set ink-set--${team}${lit?.[team] ? ` is-${lit[team]}` : ''}`}>
        <InkScreen {...props} team={team} missRow={lit?.[team] === 'miss' ? missRow : undefined} />
        <figcaption class="ink-set__chin">
          <span class="ink-team-name">{TEAM_LABEL[team]}</span>
          <span class="ink-set__roster">
            <span class="ink-set__writer"><PenIcon /><span>{nameOf(frame.roster[team].writer)}</span></span>
            <FitNames names={frame.roster[team].guessers.map(nameOf)} />
          </span>
          <span class={frame.turn === team && frame.step.at !== 'over' && frame.step.at !== 'choosing' ? 'ink-set__pilot is-on' : 'ink-set__pilot'} role="img"
            aria-label={frame.turn === team && frame.step.at !== 'choosing' ? 'this team’s turn' : 'waiting'} />
        </figcaption>
      </figure>
      : <InkScreen key={team} {...props} team={team} />)}
    {sets && aside?.('moon')}
  </div>
}

export function InkCanvas({ row, author, processed, canUndo, send, apart, children }: {
  row: InkRowView
  author: string
  processed: number
  canUndo: boolean
  send: (input: { kind: 'ink'; points: InkPoint[] } | { kind: 'stroke'; points: InkPoint[] } | { kind: 'undo' }) => void
  apart?: ComponentChildren
  children?: ComponentChildren
}) {
  const svg = useRef<SVGSVGElement>(null)
  const points = useRef<InkPoint[] | null>(null)
  const draft = useRef<InkDraft | null>(null)
  const lastSent = useRef(0)
  const [, redraw] = useState(0)
  draft.current = liveDraft(draft.current, processed, performance.now())
  const shown = draft.current ? { ...row, strokes: draft.current.strokes } : row
  const undoable = draftCanUndo(draft.current, canUndo)
  const server = { processed, strokes: row.strokes }

  const at = (event: PointerEvent): InkPoint => {
    const matrix = svg.current?.getScreenCTM()
    if (!matrix) return quantizePoint(0, 0)
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return quantizePoint(point.x / W, point.y / H)
  }
  const expire = () => setTimeout(() => redraw((n) => n + 1), DRAFT_MS)
  const finish = () => {
    const stroke = points.current
    points.current = null
    if (stroke?.length) {
      const committed = stroke.slice(0, 500)
      draft.current = draftStroke(draft.current, server, { points: committed, author }, performance.now())
      send({ kind: 'stroke', points: committed })
      expire()
    }
    redraw((n) => n + 1)
  }
  const undo = () => {
    if (!undoable) return
    draft.current = draftUndo(draft.current, server, performance.now())
    send({ kind: 'undo' })
    expire()
    redraw((n) => n + 1)
  }
  return <>
    <div
      class="ink-canvas-area"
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
          send({ kind: 'ink', points: points.current.slice(0, 500) })
        }
        redraw((n) => n + 1)
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <svg ref={svg} class="ink-canvas" style={ASPECT} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <line x1="0" x2={W} y1={H * 0.8} y2={H * 0.8} class="ink-row__rule" />
        <RowInk row={shown} extra={points.current ? [points.current] : []} />
      </svg>
    </div>
    <div class="ink-write__buttons">
      {apart}
      <button class="btn ink-write__undo" disabled={!undoable} onClick={undo}>Undo</button>
      {children}
    </div>
  </>
}

export function InkWin({ state, frame, settled }: { state: State; frame: InkFrame; settled: boolean }) {
  const winner = frame.step.at === 'over' ? frame.step.winner : null
  const word = frame.secret ?? ''
  const nameOf = (id: string) => playerName(state, id)
  const cls = `ink-win fx-fade${winner ? ` ink-win--${winner}` : ' ink-win--none'}${settled ? ' is-settled' : ''}`
  if (!winner) return <div class={cls} data-review-id="board:ink-win" data-overlap style={{ '--n': [...word].length }}>
    <p class="ink-win__none">Nobody found it</p>
    <p class="ink-win__word">{word}</p>
  </div>
  const { writer, guessers } = frame.roster[winner]
  return <div class={cls} data-review-id="board:ink-win" data-overlap style={{ '--n': [...word].length }}>
    <p class="ink-win__word"><Letters text={word} class="fx-cascade" /></p>
    <p class="ink-win__team fx-drop">{TEAM_LABEL[winner]} wins</p>
    <ul class="ink-win__names">
      {[writer, ...guessers].map((id, k) => <li key={id} class="fx-rise" style={{ '--k': k, color: colorForPlayer(state, id) }}>
        {id === writer && <PenIcon />}{nameOf(id)}
      </li>)}
    </ul>
  </div>
}

export function InkMonitor({ frame, pad, live, team, missed }: { frame: InkFrame; pad: NonNullable<InkFrame['pad']>; live: LiveRow; team: InkTeamName; missed: boolean }) {
  const extra = frame.live.filter((entry) => entry.team === live.team && entry.row === live.row).map((entry) => entry.points)
  const stopped = frame.step.at === 'clue' && frame.step.stopped
  return <figure class={`ink-monitor ink-monitor--${team} fx-fade${missed ? ' is-miss' : ''}${stopped ? ' is-stop' : ''}`}>
    {missed && <span class="ink-monitor__flare fx-fade fx-fade--out" aria-hidden="true" />}
    {stopped && <span class="ink-monitor__flare ink-monitor__flare--stop fx-fade fx-fade--out" aria-hidden="true" />}
    <div class={`ink-screen ink-screen--${live.team} ink-monitor__tube`}>
      <span class="ink-monitor__num">{live.row + 1}</span>
      <div key={missed ? 'miss' : 'live'} class={missed ? 'ink-monitor__signal fx-shake' : 'ink-monitor__signal'}>
        <InkRowSvg row={pad[live.team][live.row]} extra={extra} cursor={!missed && frame.step.at === 'guess'} type={signalType(pad[live.team][live.row].letters.length, W)} />
      </div>
    </div>
  </figure>
}

export function InkBallot({ state, frame, team }: { state: State; frame: InkFrame; team: InkTeamName }) {
  const ballot = frame.ballot
  if (!ballot) return null
  const guessers = frame.roster[team].guessers
  const nameOf = (id: string) => playerName(state, id)
  const cells = ballotCells(frame.step, ballot)
  const names = ballotNames(cells, nameOf, guessers.length)
  const voted = cells.some((cell) => cell.leading)
  const cols = guessers.length <= 4 ? guessers.length : Math.ceil(guessers.length / 2)
  return <figure class={`ink-monitor ink-monitor--${team} ink-ballot ink-ballot--${ballotStep(guessers.length)} fx-fade`} style={ASPECT}>
    <div class={`ink-screen ink-screen--${team} ink-monitor__tube ink-ballot__tube`}>
      {'picked' in ballot
        ? <ul class={guessers.length > 4 ? 'ink-ballot__plates is-two-rows' : 'ink-ballot__plates'} style={{ '--cols': cols }}>
          {guessers.map((id, i) => {
            const picked = ballot.picked.includes(id)
            return <li key={`${id}:${picked}`} class={picked ? 'ink-ballot__plate is-picked fx-pop' : 'ink-ballot__plate'}
              style={{ '--id': colorForPlayer(state, id), '--chars': nameOf(id).length + 2.5, gridColumnStart: i === cols && guessers.length % 2 ? 2 : undefined }}>{nameOf(id)}</li>
          })}
        </ul>
        : <ul class="ink-ballot__cells" style={{ '--row': NAME_UNITS[ballotStep(guessers.length)] }}>
          {cells.map((cell, i) => (
            <li key={cell.choice} class={`ink-ballot__cell${cell.leading ? ' is-leading' : voted ? ' is-dim' : ''}`}>
              <span class="ink-ballot__word">{cell.word}</span>
              <span class="ink-ballot__names" style={{ '--name': names[i].size }}>
                {names[i].shown.map((id) => <span key={id} class="ink-ballot__name fx-pop" style={{ color: colorForPlayer(state, id) }}>{nameOf(id)}</span>)}
                {names[i].more > 0 && <span class="ink-ballot__more">+{names[i].more}</span>}
              </span>
            </li>
          ))}
        </ul>}
    </div>
  </figure>
}
