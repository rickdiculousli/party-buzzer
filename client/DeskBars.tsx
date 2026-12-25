import { gameName } from '../shared/desk.ts'
import { isMinigameId, type HostAction, type State } from '../shared/protocol.ts'
import type { Moment } from '../shared/wall.ts'
import type { Panel } from './hostKeys.ts'
import { HostSound } from './HostSound.tsx'

type Fire = (a: string, data?: unknown) => void

function Beat({ label, now, done }: { label: string; now: boolean; done?: boolean }) {
  return <span class={['desk-rail__beat', now && 'is-now', done && 'is-done'].filter(Boolean).join(' ')}>{label}</span>
}

function Rail({ state, moment }: { state: State; moment: Moment }) {
  const list = state.setlist
  const paid = moment === 'block:scores' ? state.scoresBeat?.block : undefined
  const at = paid ?? list?.at ?? 0
  const block = list?.blocks[at]
  if (!list || !block) {
    const text = list ? 'Finale' : `Tonight · direct play · ${gameName(state, state.minigame?.id ?? state.game.id)}`
    return <div class="desk-rail"><div class="desk-rail__b is-here">{text}</div></div>
  }
  const scores = paid !== undefined
  const done = scores ? block.count : list.done
  const title = !scores && (moment === 'arrival:introduction' || (moment === 'block:title' && (!state.minigame || isMinigameId(block.game))))
  const ahead = !scores && isMinigameId(block.game) && !state.minigame
  const after = (i: number) => list.blocks[i] ? `${i + 1} · ${gameName(state, list.blocks[i].game)}` : 'Finale'
  return (
    <div class="desk-rail">
      <div class="desk-rail__b is-here">
        <span class="desk-rail__name">{at + 1} of {list.blocks.length} · {gameName(state, block.game)}</span>
        <span class="desk-rail__beats">
          <Beat label="Title" now={title} done={!title && !ahead} />
          {isMinigameId(block.game) ? <Beat label="Match" now={!title && !ahead && !scores} done={scores} /> : (
            <span class={scores ? 'desk-rail__beat is-done' : title ? 'desk-rail__beat' : 'desk-rail__beat is-now'}>
              Questions {block.count > 10
                ? `${Math.min(done + 1, block.count)} of ${block.count}`
                : <span class="desk-rail__pips">{Array.from({ length: block.count }, (_, i) => <i key={i} class={i < done ? 'is-done' : i === done && !title ? 'is-now' : undefined} />)}</span>}
            </span>
          )}
          <Beat label="Scores" now={scores} />
        </span>
      </div>
      <div class="desk-rail__b is-next"><span class="desk-rail__name"><b>Next</b> {after(at + 1)}</span></div>
      {list.blocks[at + 1] && <div class="desk-rail__b is-then"><span class="desk-rail__name">then {after(at + 2)}</span></div>}
    </div>
  )
}

export function DeskTop({ state, moment, offline, panel, setPanel, act }: {
  moment: Moment
  state: State
  offline: boolean
  panel: Panel | null
  setPanel: (p: Panel | null) => void
  act: (a: HostAction) => void
}) {
  const boards = state.desk?.boards
  const pin = state.desk?.hostPin
  const paused = state.pausedAt !== undefined
  return (
    <header class="desk-top">
      <span class="desk-top__title">Host</span>
      <span class={offline ? 'lamp is-alarm' : 'lamp'} data-desk="lamp"><span class={offline ? 'lamp-dot is-off' : 'lamp-dot is-on'} />{offline ? 'Desk offline' : 'Desk'}</span>
      {boards !== undefined && !offline && (
        <span class="lamp"><span class={boards ? 'lamp-dot is-on' : 'lamp-dot is-off'} />{boards ? 'Board' : 'No board open'}</span>
      )}
      <Rail state={state} moment={moment} />
      {pin && !offline && (
        <span class="desk-top__pin" title="Enter this PIN on a player phone to unlock spoiler-free host controls">
          <span>PIN</span><b>{pin}</b>
        </span>
      )}
      <button
        class={paused ? 'btn btn--primary' : 'btn btn--ghost'}
        aria-pressed={paused}
        disabled={offline}
        onClick={() => act({ a: paused ? 'resume' : 'pause' })}
      >
        {paused ? 'Resume' : 'Pause'}
      </button>
      <button class="btn btn--ghost" aria-pressed={panel === 'games'} onClick={() => setPanel(panel === 'games' ? null : 'games')}>Games<span class="key">G</span></button>
      <button class="btn btn--ghost" aria-pressed={panel === 'players'} onClick={() => setPanel(panel === 'players' ? null : 'players')}>Players<span class="key">L</span></button>
    </header>
  )
}

export function DeskTape({ state, offline, undoOff, flash, undo, fire }: {
  state: State
  offline: boolean
  undoOff: boolean
  flash: string | null
  undo: () => void
  fire: Fire
}) {
  const steps = state.desk?.undo ?? []
  const off = offline ? 'off while offline' : undoOff ? 'off during a match' : null
  return (
    <footer class="desk-tape" data-desk="tape">
      {flash ? <>
        <span class="desk-tape__undo is-flash">Undid <b>{flash}</b></span>
        {steps[0] && !off && <button class="desk-tape__undo" onClick={undo}>Undo<span class="key">Z</span> <b>{steps[0]}</b></button>}
        <span class="desk-tape__steps">{!off && steps.slice(1).map((u, i) => <span key={i}>{i === 0 ? 'then ' : '· '}{u}</span>)}</span>
      </> : <>
        <button key={off ? '' : state.desk?.undoId} class={off || !steps.length ? 'desk-tape__undo is-empty' : 'desk-tape__undo fx-fade'} disabled={!!off || !steps.length} onClick={undo}>
          Undo<span class="key">Z</span>{off ? ` · ${off}` : steps.length ? <> <b>{steps[0]}</b></> : ' · empty'}
        </button>
        <span class="desk-tape__steps">{!off && steps.slice(1).map((u, i) => <span key={i}>{i === 0 ? 'then ' : '· '}{u}</span>)}</span>
      </>}
      <HostSound sound={state.sound} fire={fire} />
    </footer>
  )
}
