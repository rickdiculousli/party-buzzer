import './title-card.css'
import { Fragment, type JSX } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { isMinigameId, type State } from '../shared/protocol.ts'
import { HANDOVER, type CastGroup, type CastMember, type RunningEntry, type TitleCard as Card } from '../shared/wall.ts'
import { MINIGAMES, type TitleParts } from './minigames.tsx'
import { reduced } from './fx.tsx'
import { colorForPlayer } from './ui.ts'
import { useAudio } from './audio/context.tsx'

const RUNNING_SHOWN = 7
const ENTER_MS = 2600

export function eyebrowOf(card: Card): string {
  if (card.place === 'first') return 'First block'
  const at = card.running?.findIndex((r) => r.state === 'now') ?? -1
  return card.running && at >= 0 ? `Block ${at + 1} of ${card.running.length}` : 'Next'
}

export const partsOf = (card: Card): TitleParts | undefined => (isMinigameId(card.game) ? MINIGAMES[card.game].title : undefined)

type After = 'beat' | 'match'

export function TitleCard({ state, card, live, still = false, after }: { state: State; card: Card; live: boolean; still?: boolean; after?: After }) {
  const at = card.running?.findIndex((r) => r.state === 'now') ?? -1
  return <Shown key={`${card.game}:${at}`} state={state} card={card} live={live} still={still} after={after} />
}

function useLights(card: Card, live: boolean): Map<string, number> {
  const audio = useAudio()
  const seen = useRef<Set<string> | null>(null)
  const pops = useRef(new Map<string, number>())
  const due = useRef(0)
  const ready = card.cast.flatMap((g) => g.members.filter((m) => m.ready).map((m) => m.id))
  if (seen.current) {
    for (const id of ready) {
      if (seen.current.has(id)) continue
      pops.current.set(id, (pops.current.get(id) ?? 0) + 1)
      due.current++
    }
  }
  seen.current = new Set(ready)
  useEffect(() => {
    const n = due.current
    due.current = 0
    if (live) for (let i = 0; i < n; i++) audio.playSpaced('stamp')
  })
  return pops.current
}

function Shown({ state, card, live, still, after }: { state: State; card: Card; live: boolean; still: boolean; after?: After }) {
  const [entering, setEntering] = useState(() => !still && !reduced())
  const [early] = useState(after)
  const lead = early === 'match' ? HANDOVER.dim + HANDOVER.rise : 0
  useEffect(() => {
    if (!entering) return
    const t = setTimeout(() => setEntering(false), ENTER_MS + lead)
    return () => clearTimeout(t)
  }, [])
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (entering && root.current) outward(root.current)
  }, [])
  const pops = useLights(card, live)
  const parts = partsOf(card)
  const order = card.cast.flatMap((g) => g.members.map((m) => m.id))
  const plate = (m: CastMember) => (
    <Plate key={m.id} state={state} member={m} lamp={!!card.ready} pop={pops.get(m.id) ?? 0} at={entering ? order.indexOf(m.id) : null} />
  )
  const fx = (cls: string, effect: string) => (entering ? `${cls} ${effect}` : cls)
  const Under = parts?.under
  const Layout = parts?.cast
  return (
    <div
      ref={root}
      class={`title-card${entering ? ' is-entering' : ''}${lead > 0 ? ' is-led' : ''}${order.length > 8 ? ' is-crowd' : ''}`}
      data-review-id="board:title"
      style={{ '--len': Math.max(6, card.title.length), '--cast-n': order.length, ...(early && { '--title-early': 'var(--title-name-at)' }), ...(lead > 0 && { '--title-lead': `${lead}ms` }) }}
    >
      {card.running ? <Running running={card.running} class={fx('title-running', 'fx-fade')} /> : <span />}
      <div class="title-card__body">
        <p class={fx('title-card__eyebrow', 'fx-fade')}>{eyebrowOf(card)}</p>
        <h2 class={fx('title-card__name', early ? 'fx-flash' : 'fx-zoom')} data-review-id="board:title-name" data-rig-target>{card.title}</h2>
        <p class={fx('title-card__goal', 'fx-rise')}>{card.goal}</p>
        {card.stakes && <p class={fx('chip title-card__stakes', 'fx-rise')} data-review-id="board:title-stakes"><Clauses text={card.stakes} /></p>}
        {Under && <div class={fx('title-card__part', 'fx-rise')}><Under state={state} card={card} /></div>}
        {Layout ? <Layout state={state} card={card} plate={plate} /> : <Cast groups={card.cast} plate={plate} rise={entering} />}
      </div>
      <p class={fx('title-card__waits', 'fx-fade')} data-review-id="board:title-waits">
        {card.ready && (
          <span class="title-card__count">
            <span class="title-card__tally">{card.ready.count}</span> of {card.ready.of} ready
          </span>
        )}
        <span class="title-card__wait">{card.waits}</span>
      </p>
    </div>
  )
}

export function Clauses({ text }: { text: string }) {
  const parts = text.split(', ')
  return <>{parts.map((part, i) => <span key={i}>{part}{i < parts.length - 1 ? ',' : ''}</span>)}</>
}

function outward(root: HTMLElement) {
  const box = root.getBoundingClientRect()
  const axis = box.left + box.width / 2
  const seats = [...root.querySelectorAll<HTMLElement>('.title-cast__seat')]
  const away = (seat: HTMLElement) => { const r = seat.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - axis) }
  seats.map((seat) => ({ seat, d: away(seat) })).sort((a, b) => a.d - b.d).forEach(({ seat }, i) => seat.style.setProperty('--out', String(i)))
}

function Tick() {
  return (
    <svg class="title-running__tick" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 6.5l2.6 2.6L10 3.4" />
    </svg>
  )
}

function Running({ running, class: cls }: { running: RunningEntry[]; class: string }) {
  const now = Math.max(0, running.findIndex((r) => r.state === 'now'))
  const start = running.length <= RUNNING_SHOWN ? 0 : Math.min(Math.max(0, now - 3), running.length - RUNNING_SHOWN)
  const end = Math.min(running.length, start + RUNNING_SHOWN)
  const shown = running.slice(start, end)
  const more = [start, running.length - end].filter((n) => n > 0)
  const chars = [...shown.map((r) => r.title.length + (r.state === 'done' ? 1.6 : 0)), ...more.map((n) => String(n).length + 1)]
    .reduce((sum, n) => sum + n + 3.4, -1.4)
  return (
    <ol class={cls} data-review-id="board:running" aria-label="Running order" style={{ '--chars': chars }}>
      {start > 0 && <li class="title-running__more">+{start}</li>}
      {shown.map((r, i) => (
        <li key={start + i} class={`title-running__block is-${r.state}`}>
          {r.state === 'done' && <Tick />}
          <span class="title-running__title">{r.title}</span>
        </li>
      ))}
      {end < running.length && <li class="title-running__more">+{running.length - end}</li>}
    </ol>
  )
}

function Plate({ state, member, lamp, pop, at }: { state: State; member: CastMember; lamp: boolean; pop: number; at: number | null }) {
  const lit = lamp && member.ready
  return (
    <span class={at === null ? 'title-cast__seat' : 'title-cast__seat fx-rise'} style={at === null ? undefined : { '--i': at }}>
      <span
        key={pop}
        class={`title-cast__plate${lit ? ' is-ready' : ''}${member.away ? ' is-away' : ''}${lit && pop ? ' fx-squash' : ''}`}
        style={{ '--id': colorForPlayer(state, member.id) }}
        data-review-id={`board:cast:${member.id}`}
      >
        {lamp && <span class={lit ? 'title-cast__lamp is-on' : 'title-cast__lamp'} aria-hidden="true" />}
        <span class="title-cast__name">{member.name}</span>
        {member.role && <span class="title-cast__role">{member.role}</span>}
        {member.away && <span class="chip chip--away">away</span>}
      </span>
    </span>
  )
}

const colsFor = (n: number, groups: number) =>
  groups === 1 ? (n <= 6 ? n : n <= 12 ? Math.ceil(n / 2) : 6) : groups === 2 ? (n <= 3 ? n : Math.min(4, Math.ceil(n / 2))) : n <= 3 ? 1 : 2

const rowsOf = <T,>(items: T[], cols: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / cols) }, (_, i) => items.slice(i * cols, i * cols + cols))

function Cast({ groups, plate, rise }: { groups: CastGroup[]; plate: (m: CastMember) => JSX.Element; rise: boolean }) {
  const shown = groups.filter((g) => g.members.length > 0)
  const vs = shown.length === 2 && shown.every((g) => g.name)
  return (
    <div
      class={shown.length > 2 ? 'title-cast is-crews' : vs ? 'title-cast is-vs' : 'title-cast'}
      data-review-id="board:cast"
      style={{ '--groups': shown.length > 4 ? Math.ceil(shown.length / 2) : shown.length }}
    >
      {shown.map((g, i) => (
        <Fragment key={g.name ?? i}>
          {vs && i === 1 && <span class={rise ? 'title-cast__vs fx-rise' : 'title-cast__vs'}>vs</span>}
          <div class="title-cast__group" style={{ '--side': g.color }}>
            {g.name && <p class={`title-cast__side${g.color ? '' : ' is-plain'}${rise ? ' fx-rise' : ''}`}>{g.name}</p>}
            {rowsOf(g.members, colsFor(g.members.length, shown.length)).map((row, r) => (
              <div key={r} class="title-cast__row">{row.map(plate)}</div>
            ))}
          </div>
        </Fragment>
      ))}
    </div>
  )
}
