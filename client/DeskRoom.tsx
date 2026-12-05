import type { CastRow, DeskCast } from '../shared/desk.ts'
import type { State } from '../shared/protocol.ts'
import { colorForPlayer } from './ui.ts'
import { ordinal } from '../shared/recap.ts'

const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`)

function colorOf(state: State, row: CastRow): string {
  return row.playerId ? colorForPlayer(state, row.playerId) : 'var(--rule)'
}

export function DeskRoom({ state, cast, pick, onPick }: {
  state: State
  cast: DeskCast
  pick: string[]
  onPick: ((id: string) => void) | null
}) {
  return (
    <section class="desk-room" data-desk="room">
      <div class="desk-room__head">
        <span class="eyebrow">{cast.head}</span>
        <span class="chip">{cast.count}</span>
      </div>
      {onPick && <p class="desk-room__hint">Click two names to seat them</p>}
      <div class="desk-room__cols desk-tiny">{cast.column}</div>
      {cast.rows.length === 0 ? <p class="desk-room__empty">Nobody yet. Names land here as phones join.</p> : (
        <ol class="desk-room__rows">
          {cast.rows.map((row) => {
            const rank = <span class={row.place && row.place <= 3 ? `rank rank--${row.place}` : 'rank'}>{row.place ? ordinal(row.place) : ''}</span>
            const delta = row.delta !== undefined && <span class={row.delta > 0 ? 'desk-delta is-up' : 'desk-delta is-down'}>{signed(row.delta)}</span>
            if (row.head) {
              return (
                <li key={row.key} class={row.connected ? 'desk-room__team' : 'desk-room__team is-quiet'} style={{ '--c': row.sideColor ?? 'var(--paper)' }}>
                  {rank}
                  <span class="desk-room__team-name">{row.label}</span>
                  {delta}
                  <span class="row__score readout">{row.score ?? ''}</span>
                </li>
              )
            }
            const picked = pick.includes(row.key)
            const cls = ['row', row.tag?.kind === 'floor' && 'is-lead', (!row.connected || row.outside || row.resting || row.tag?.kind === 'out') && 'is-quiet', row.teamless && 'is-teamless', picked && 'is-picked'].filter(Boolean).join(' ')
            const body = <>
              {rank}
              <span class={row.connected ? 'lamp-dot is-on' : 'lamp-dot is-off'} />
              <span class="row__label">
                {row.label}
                {(row.side || row.sideKey) && <span class={row.side ? 'desk-side is-team' : 'desk-side is-team is-key'}>{row.side ?? row.sideKey}</span>}
                {!row.connected && <span class="desk-side">away</span>}
              </span>
              {row.tag && <span class={`desk-tag is-${row.tag.kind}`}>{row.tag.text}</span>}
              {delta}
              <span class="row__score readout">{row.score ?? ''}</span>
            </>
            return (
              <li key={row.key} class={cls} data-side={row.sideKey} style={row.sideKey ? undefined : { '--c': row.sideColor ?? (row.outside ? 'transparent' : colorOf(state, row)) }}>
                {onPick && row.playerId && row.connected
                  ? <button class="desk-room__pick" aria-pressed={picked} onClick={() => onPick(row.key)}>{body}</button>
                  : body}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
