import { useEffect, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import type { DeskBoard, DeskNow } from '../shared/desk.ts'
import { asking, deskBandOf, gameName } from '../shared/desk.ts'
import { clueBlockReason, refuses } from '../shared/legality.ts'
import { everyoneAnswers } from '../shared/answers.ts'
import { LETTERS } from '../shared/choice.ts'
import { linkPay } from '../shared/link.ts'
import type { HostAction, State } from '../shared/protocol.ts'
import { colorForPlayer, credits } from './ui.ts'

type Fire = (a: string, data?: unknown) => void

function Typed({ state, fire }: { state: State; fire: Fire }) {
  const [draft, setDraft] = useState(state.typed ?? '')
  useEffect(() => {
    if (!state.typed) setDraft('')
  }, [state.typed])
  const blocked = !!clueBlockReason(state)
  return (
    <form class="desk-tools__row" onSubmit={(e) => { e.preventDefault(); fire('typeClue', draft) }}>
      <input class="input" placeholder={blocked ? 'Unavailable right now' : 'Display custom text on board'} aria-label="Custom board text"
        value={draft} disabled={blocked} onInput={(e) => setDraft((e.target as HTMLInputElement).value)} />
      <button class="btn" type="submit" disabled={blocked || !draft.trim()}>Show<span class="key">Enter</span></button>
      {state.typed && <button class="btn btn--ghost" type="button" onClick={() => fire('typeClue', '')}>Clear</button>}
    </form>
  )
}

function Reader({ state, fire }: { state: State; fire: Fire }) {
  const r = state.reading
  const list = state.setlist
  const pack = list ? list.blocks[list.at]?.pack : r?.pack
  const unpaid = state.packCost[pack ?? ''] ?? 0
  const status = state.minigame ? 'Reader · inactive during match'
    : r ? [
        `Reader · question ${r.qIndex + 1} of ${r.qTotal}`,
        state.readingActive && r.fragTotal > 0 && `fragment ${r.fragIndex} of ${r.fragTotal}`,
        r.paused && 'paused',
        r.rendering && `rendering ${r.rendering.done} of ${r.rendering.total}`,
        r.pack,
        unpaid > 0 && `~${credits(unpaid)} credits to read`,
        state.autoplay.on && 'autoplay',
      ].filter(Boolean).join(' · ')
    : pack ? `Reader · ${pack}` : list ? 'Reader · no pack for this block' : 'Reader · no pack selected'
  const off = !!state.minigame || !pack
  return <>
    <span class="desk-tiny desk-tools__status">{status}</span>
    <div class="desk-tools__row">
      <button class="btn" disabled={!state.readingActive} onClick={() => fire(r?.paused ? 'resumeRead' : 'pauseRead')}>
        {r?.paused ? 'Resume' : 'Pause'}<span class="key">P</span>
      </button>
      <button class="btn btn--ghost" disabled={!r || (!!r.rendering && !state.readingActive)} onClick={() => fire('stopRead')}>Stop</button>
      <button class="btn btn--ghost" disabled={off || !!clueBlockReason(state)} onClick={() => fire('read')}>Read</button>
    </div>
  </>
}

function Checks({ state, boards, openGames }: { state: State; boards: number; openGames: () => void }) {
  const here = state.players.filter((p) => p.connected).length
  const tonight = state.setlist ? `setlist · ${state.setlist.blocks.length} blocks, then the finale` : `direct play · ${gameName(state, state.game.id)} · ${state.reading?.pack ?? 'no pack'}`
  const items: [boolean, string, ComponentChildren?][] = [
    [boards > 0, boards > 0 ? 'Board connected' : `Open the board on a TV: ${location.host}/board`],
    [here > 0, `Phones join at ${location.host} or via QR code · ${here} joined`],
    [true, `Tonight: ${tonight}`, <button class="btn" onClick={openGames}>Change</button>],
  ]
  return (
    <div class="desk-card desk-checks">
      {items.map(([on, text, btn]) => <div key={text}><span class={on ? 'lamp-dot is-on' : 'lamp-dot is-off'} /><span>{text}</span>{btn}</div>)}
    </div>
  )
}

export function DeskWall({ state, board: b, card, act, fire, boards, panel, openGames }: {
  state: State
  board: DeskBoard
  card: Pick<DeskNow, 'eyebrow' | 'headline'>
  act: (a: HostAction) => void
  fire: Fire
  boards: number
  panel: boolean
  openGames: () => void
}) {
  const q = b.question
  const r = state.round
  const lead = r.order[0]?.playerId
  const blank = boards === 0 && !state.players.length
  const { label, sub } = deskBandOf(state, b, blank, card)
  const scoreless = !!state.games.find((g) => g.id === state.game.id)?.scoreless
  const picks = (i: number) => Object.values(r.answers ?? {}).filter((p) => p === i).length
  return (
    <section class="desk-wall" data-desk="wall">
      <div class={label.length > 14 ? 'desk-band is-long' : 'desk-band'} data-light={panel ? 'house' : blank ? 'standby' : b.light}
        style={lead && b.light === 'spot' ? { '--c': colorForPlayer(state, lead) } : undefined} data-desk="band">
        <span class="chip desk-band__tag">On the board</span>
        <span class="desk-band__label">{label}</span>
        {sub && <span class="desk-band__sub">{sub}</span>}
      </div>
      {asking(state) && <div class="desk-bill">
        <span>{q ? [q.position, everyoneAnswers(q.kind) ? q.kind : ''].filter(Boolean).join(' · ') : scoreless ? '' : 'Points for this question'}</span>
        {state.game.status && <span class={state.game.status.tone === 'inactive' ? 'chip chip--barred' : 'chip chip--data'}>{state.game.status.label}</span>}
        {!scoreless && (
          <span class="stepper">
            <button class="btn btn--ghost" aria-label="Lower the value" onClick={() => act({ a: 'setValue', value: Math.max(0, r.value - 100) })}>−</button>
            <input class="input input--num" type="number" step={100} aria-label="Points for this question" value={r.value}
              onInput={(e) => act({ a: 'setValue', value: Number((e.target as HTMLInputElement).value) })} />
            <button class="btn btn--ghost" aria-label="Raise the value" onClick={() => act({ a: 'setValue', value: r.value + 100 })}>+</button>
          </span>
        )}
      </div>}
      {(state.arrival?.kind === 'lobby' || (!state.players.length && !r.played)) && <Checks state={state} boards={boards} openGames={openGames} />}
      {q && (
        <div class="desk-card" data-desk="question">
          <div class="desk-answer">
            <span class="desk-tiny">{q.onBoard ? 'answer · on the board' : 'answer · only on this desk'}</span>
            <b>{q.answer}</b>
          </div>
          <span class="desk-tiny">{q.now ? (q.unread ? 'Question · white = read · grey = upcoming' : 'Question') : 'Up next'}</span>
          <p class={q.now ? undefined : 'is-unseen'}>{q.read}<span class="desk-unread">{q.unread}</span></p>
          {q.choices && <div class="desk-opts">
            {q.choices.map((c, i) => <div key={i} class={i === q.correct ? 'desk-opt is-right' : 'desk-opt'}>
              <b>{LETTERS[i]}</b><span>{c}{i === q.correct && <span class="desk-tiny"> right</span>}</span><em>{picks(i)} {picks(i) === 1 ? 'pick' : 'picks'}</em>
            </div>)}
          </div>}
        </div>
      )}
      {r.kind === 'link' && r.truth !== undefined && r.link && Object.keys(r.link.locks).length > 0 && (
        <div class="desk-card" data-desk="link-judge">
          <span class="desk-tiny">Locked answers · count a refused answer</span>
          <div class="desk-link-list">
            {Object.entries(r.link.locks).map(([id, lock]) => {
              const name = state.players.find((p) => p.id === id)?.name ?? '?'
              const right = !!r.link!.hits?.[id]
              const pay = linkPay(r.link!.value ?? r.value, lock.shown)
              return (
                <div key={id} class={right ? 'desk-link-row is-right' : 'desk-link-row'}>
                  <span class="desk-link-row__who">
                    <b>{name}</b>
                    <span class="desk-link-row__text">“{lock.text ?? ''}”</span>
                  </span>
                  {right ? (
                    <span class="chip chip--won">+{pay}</span>
                  ) : !refuses(state, { a: 'countLink', playerId: id }) ? (
                    <button class="btn" onClick={() => act({ a: 'countLink', playerId: id })}>Count +{pay}</button>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      )}
      {!q && asking(state) && !scoreless && state.players.length > 0 && <p class="desk-wall__empty">No pack loaded. Pick a pack or type a question below.</p>}
      <div class="desk-tools">
        <Reader state={state} fire={fire} />
        <Typed state={state} fire={fire} />
      </div>
    </section>
  )
}
