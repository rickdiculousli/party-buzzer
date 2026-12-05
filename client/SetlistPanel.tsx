import { useState } from 'preact/hooks'
import { isMinigameId, type SetlistBlock, type HostAction, type State } from '../shared/protocol.ts'
import { MINIGAME_CATALOG } from './minigame-info.ts'
import { OptionField, defaultsOf } from './GameSettings.tsx'
import { REFUSAL_TEXT, packLabel } from './ui.ts'
import { refuses, type Refusal } from '../shared/legality.ts'

export function SetlistPanel({
  state,
  act,
  fire,
  said,
}: {
  state: State
  act: (action: HostAction) => void
  fire: (name: string, data?: unknown) => void
  said: Refusal | null
}) {
  const [saveAs, setSaveAs] = useState('')
  const blocks = state.setlist?.blocks ?? []
  const catalog = [...state.games, ...MINIGAME_CATALOG]

  const edits = refuses(state, { a: 'setSetlist', blocks: [] })
  const clear = refuses(state, { a: 'clearSetlist' })

  const demand = new Map<string, number>()
  for (const b of blocks) {
    if (b.pack) demand.set(b.pack, (demand.get(b.pack) ?? 0) + b.count)
  }
  const shortfall = (pack: string): number =>
    Math.max(0, (demand.get(pack) ?? 0) - (state.packSizes[pack] ?? 0))

  const write = (next: SetlistBlock[]) => act({ a: 'setSetlist', blocks: next })
  const edit = (i: number, patch: Partial<SetlistBlock>) =>
    write(blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)))
  const move = (i: number, by: number) => {
    const next = [...blocks]
    const to = i + by
    if (to < 0 || to >= next.length) return
    ;[next[i], next[to]] = [next[to], next[i]]
    write(next)
  }

  const add = () => {
    const game = state.games[0]
    if (!game) return
    write([
      ...blocks,
      {
        game: game.id,
        options: defaultsOf(game),
        count: 5,
      },
    ])
  }

  return (
    <section class="setlist">
      <div class="setlist__io">
        <select
          class="input"
          value=""
          disabled={!!edits || state.setlists.length === 0}
          onChange={(e) => {
            const name = (e.target as HTMLSelectElement).value
            if (name) fire('loadSetlist', name)
            ;(e.target as HTMLSelectElement).value = ''
          }}
        >
          <option value="">Load a setlist…</option>
          {state.setlists.map((f) => (
            <option key={f} value={f}>{f.replace(/\.json$/, '')}</option>
          ))}
        </select>
        <input
          class="input"
          placeholder="Save as…"
          value={saveAs}
          onInput={(e) => setSaveAs((e.target as HTMLInputElement).value)}
        />
        <button
          class="btn"
          disabled={!saveAs.trim() || blocks.length === 0}
          onClick={() => {
            fire('saveSetlist', saveAs.trim())
            setSaveAs('')
          }}
        >
          Save
        </button>
      </div>

      {blocks.length === 0 ? (
        <p class="muted">No setlist. The host drives freehand — add a block to plan the night.</p>
      ) : (
        <div class="setlist__head desk-tiny"><span /><span>Game</span><span>Count</span><span>Pack</span><span>Duel</span><span>Value</span></div>
      )}
      {blocks.map((b, i) => {
          const info = catalog.find((g) => g.id === b.game)
          const quiz = !isMinigameId(b.game)
          return (
            <div key={i} class={['setlist__block', i === state.setlist?.at && 'is-here', !quiz && 'is-match'].filter(Boolean).join(' ')}>
              <span class="setlist__n">{i + 1}</span>
                <select
                  class="input"
                  aria-label="Game"
                  value={b.game}
                  disabled={!!edits}
                  onChange={(e) => {
                    const id = (e.target as HTMLSelectElement).value
                    const next = catalog.find((g) => g.id === id)
                    if (!next) return
                    edit(i, isMinigameId(id)
                      ? { game: id, options: defaultsOf(next), count: 1, pack: undefined, value: undefined, duel: undefined }
                      : { game: id, options: defaultsOf(next) })
                  }}
                >
                  <optgroup label="Quiz">
                    {state.games.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Minigames">
                    {MINIGAME_CATALOG.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </optgroup>
                </select>

              {quiz && <>
                <input
                  class="input input--num"
                  type="number"
                  aria-label="Questions"
                  min={1}
                  max={99}
                  value={b.count}
                  disabled={!!edits}
                  onChange={(e) => edit(i, { count: Number((e.target as HTMLInputElement).value) })}
                />
                <select
                  class="input"
                  aria-label="Pack"
                  value={b.pack ?? ''}
                  disabled={!!edits}
                  onChange={(e) =>
                    edit(i, { pack: (e.target as HTMLSelectElement).value || undefined })
                  }
                >
                  <option value="">You read it</option>
                  {state.packs.map((p) => (
                    <option key={p} value={p}>{packLabel(state, p)}</option>
                  ))}
                </select>
                <select
                  class="input"
                  aria-label="Duel"
                  value={b.duel ?? ''}
                  disabled={!!edits}
                  onChange={(e) =>
                    edit(i, { duel: (e.target as HTMLSelectElement).value || undefined })
                  }
                >
                  <option value="">No duel</option>
                  {state.duelRules.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                <input
                  class="input input--num"
                  type="number"
                  aria-label="Value"
                  step={100}
                  placeholder="—"
                  value={b.value ?? ''}
                  disabled={!!edits}
                  onChange={(e) => {
                    const raw = (e.target as HTMLInputElement).value
                    edit(i, { value: raw === '' ? undefined : Number(raw) })
                  }}
                />
              </>}

              {!!info?.options.length && (
                <div class="setlist__opts">
                  {info.options.map((spec) => (
                    <OptionField
                      key={spec.key}
                      spec={spec}
                      value={b.options[spec.key]}
                      disabled={!!edits}
                      onChange={(v) => edit(i, { options: { ...b.options, [spec.key]: v } })}
                    />
                  ))}
                </div>
              )}

              {b.pack && shortfall(b.pack) > 0 && (
                <span class="setlist__tally is-short">
                  {b.pack} has {state.packSizes[b.pack] ?? 0} — the setlist asks it for{' '}
                  {demand.get(b.pack)}. The reading stops when it runs out.
                </span>
              )}

              <span class="setlist__acts">
                <button
                  class="btn btn--ghost"
                  title="Move up"
                  disabled={!!edits || i === 0}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </button>
                <button
                  class="btn btn--ghost"
                  title="Move down"
                  disabled={!!edits || i === blocks.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
                <button
                  class="btn btn--ghost"
                  title="Remove block"
                  disabled={!!edits}
                  onClick={() => write(blocks.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </span>
            </div>
          )
        })}

      <div class="host__minor">
        <button class="btn" disabled={!!edits} onClick={add}>+ block</button>
        {blocks.length > 0 && (
          <button
            class="btn btn--ghost host__clear"
            disabled={!!clear}
            onClick={() => act({ a: 'clearSetlist' })}
          >
            Clear setlist
          </button>
        )}
      </div>
      {edits && edits !== said && <p class="muted">{REFUSAL_TEXT[edits]}</p>}
    </section>
  )
}
