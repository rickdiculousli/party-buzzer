import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Added, Adding, AnySet } from '../../tools/qa/tones/set.ts'
import { VOLUME_MAX, VOLUME_MIN, decibels } from '../../tools/qa/tones/volume.ts'

export type Shaping = AnySet & { id: string }
export type Heard = 'sounding' | 'loading' | ''
export type Loaded = { sets: Shaping[]; set: Shaping; seen: Set<string>; reload: () => Promise<void>; poll: () => Promise<void>; choose: (id: string) => void; patch: (id: string, fn: (s: Shaping) => Shaping) => void }

const OFF = 'tone-shaper:off:'
const SET = 'tone-shaper:set'
export const VOLUME_KEY_DB = 1

export function chosenSet(): string | null {
  try {
    return localStorage.getItem(SET)
  } catch {
    return null
  }
}

export function keepSet(id: string): void {
  try {
    localStorage.setItem(SET, id)
  } catch {}
}

export function offOf(set: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(OFF + set) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function keepOffOf(set: string, off: string[]): void {
  try {
    localStorage.setItem(OFF + set, JSON.stringify(off))
  } catch {}
}

export const url = (set: string, file: string) => `./__bench/tone/${set}/${file}`
export const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
export const since = (at: string, now: number) => { const s = Math.max(0, Math.round((now - Date.parse(at)) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export const seconds = (ms: number) => (ms < 950 ? `${Math.max(0.1, Math.round(ms / 100) / 10)} s` : `${Math.round(ms / 100) / 10} s`)

export async function post(path: string, body: unknown): Promise<{ error?: string; said?: string }> {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  if (!r) return { error: 'the dev server did not answer' }
  const j: { error?: string; said?: string } = await r.json().catch(() => ({}))
  return r.ok ? j : { error: j.error || `the dev server answered ${r.status}` }
}

const FINE_BELOW_MS = 2000
const FINE_MS = 100

export function Shape({ points, span = 1, axisMs, big, ring }: { points: number[]; span?: number; axisMs: number; big?: boolean; ring?: string }) {
  if (!points.length) return <span class={`shaper__shape is-synth${big ? ' is-big' : ''}`}>the game's synthesizer: no single note to draw</span>
  const w = 100, h = 32, floor = -48
  const xy = points.map((db, i) => `${((i / (points.length - 1)) * w * span).toFixed(1)},${((db / floor) * h).toFixed(1)}`)
  const at = (ms: number) => ((ms / axisMs) * w).toFixed(2)
  const whole = Array.from({ length: Math.ceil(axisMs / 1000) - 1 }, (_, i) => (i + 1) * 1000)
  const fine = axisMs < FINE_BELOW_MS ? Array.from({ length: Math.ceil(axisMs / FINE_MS) - 1 }, (_, i) => (i + 1) * FINE_MS).filter((ms) => ms % 1000) : []
  const named = whole.length ? whole : fine.filter((ms) => ms % 500 === 0)
  return (
    <span class={`shaper__shape${big ? ' is-big' : ''}`} aria-hidden="true">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        {fine.map((ms) => <line key={ms} class="shaper__tick" x1={at(ms)} x2={at(ms)} y1={h * 0.72} y2={h} />)}
        {whole.map((ms) => <line key={ms} class="shaper__second" x1={at(ms)} x2={at(ms)} y1={0} y2={h} />)}
        <path class="shaper__shape-fill" d={`M0,${h} L${xy.join(' L')} L${(w * span).toFixed(1)},${h} Z`} />
        <polyline class="shaper__shape-line" points={`${xy.join(' ')} ${w},${h}`} />
      </svg>
      {big && named.map((ms) => <span key={ms} class="shaper__second-name" style={{ left: `${(ms / axisMs) * 100}%` }}>{ms / 1000} s</span>)}
      {ring && <span class="readout readout--ms shaper__ring">{ring}</span>}
    </span>
  )
}

export type CardOf = { id: string; label: string; how: string; from: string | null; by: string; shape: number[]; span: number; axisMs: number; ring?: string; current: boolean; chosen: boolean; chosenWord: string; kept?: boolean }

export function Card({ c, focus, heard, fresh, onPick, onCurrent }: { c: CardOf; focus: boolean; heard: Heard; fresh: boolean; onPick: () => void; onCurrent: () => void }) {
  const preview = heard !== '' && !c.chosen
  return (
    <button
      type="button"
      data-version={c.id}
      class={`shaper__card${focus ? ' is-focus' : ''}${heard ? ` is-${heard}` : ''}${preview ? ' is-preview' : ''}${c.current ? ' is-current' : ''}${c.chosen ? ' is-tune' : ''}${fresh ? ' is-new' : ''}`}
      aria-pressed={focus}
      onClick={onPick}
      onDblClick={onCurrent}
      title={c.how}
    >
      <span class="shaper__card-top">
        <span class="shaper__vid">v{c.id}</span>
        <span class={`shaper__by is-${c.by.replace(' ', '-')}`}>{c.by}</span>
      </span>
      <span class="shaper__label">{c.label}</span>
      <Shape points={c.shape} span={c.span} axisMs={c.axisMs} ring={c.ring} />
      <span class="shaper__card-foot">
        <span>{c.from ? `from v${c.from}` : ''}</span>
        {c.kept && <span class="shaper__tag is-kept">kept</span>}
        {heard === 'loading' ? <span class="shaper__tag is-loading">loading</span>
          : preview ? <span class="shaper__tag is-preview">preview</span>
          : c.current ? <span class={`shaper__tag${c.chosen ? ' is-tune' : ''}`}>{c.chosen ? c.chosenWord : 'current'}</span>
          : fresh ? <span class="shaper__tag is-new">new</span> : null}
      </span>
    </button>
  )
}

export function Waiting({ title, by, label, at, now, word }: { title: string; by: string; label: string; at?: string; now: number; word: string }) {
  return (
    <div class="shaper__card is-pending" role="status">
      <span class="shaper__card-top"><span class="shaper__vid">{title}</span><span class="shaper__by">{by}</span></span>
      <span class="shaper__label">{label}</span>
      <span class="shaper__pending-bar" />
      <span class="shaper__card-foot"><span class="readout readout--ms">{at ? since(at, now) : ''}</span><span>{word}</span></span>
    </div>
  )
}

export function Strip({ count, currentId, focusId, children }: { count: number; currentId: string; focusId: string | null; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null)
  const atEnd = useRef(false)
  const shown = useRef(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const base = el.querySelector<HTMLElement>(`[data-version="${currentId}"]`)
    if (!shown.current && base) el.scrollLeft = base.offsetLeft - (el.clientWidth - base.offsetWidth) / 2
    else if (count > shown.current && atEnd.current) el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' })
    shown.current = count
  }, [count])
  const moved = useRef(false)
  useEffect(() => {
    if (focusId === null || !moved.current) { moved.current = true; return }
    ref.current?.querySelector<HTMLElement>(`[data-version="${focusId}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [focusId])
  return (
    <div class="shaper__strip" ref={ref} onScroll={(e) => { const el = e.currentTarget as HTMLDivElement; atEnd.current = el.scrollLeft + el.clientWidth >= el.scrollWidth - 48 }}>
      {children}
    </div>
  )
}

export type VolumeWords = { at: string; over: string; back: string; hear: string; hearing: string; title: string }

export function Volume({ name, db, base = 0, words, bypassed, anyMoved, error, onTurn, onCompare }: { name: string; db: number; base?: number; words: VolumeWords; bypassed: boolean; anyMoved: boolean; error: string; onTurn: (db: number) => void; onCompare: () => void }) {
  const moved = db !== base
  return (
    <span class={`shaper__volume${moved ? ' is-moved' : ''}`} role="group" aria-label={`volume of the ${name}`}>
      <span class="shaper__volume-word">volume</span>
      <button type="button" class="shaper__volume-step" title={`${VOLUME_KEY_DB} dB quieter (key -)`} aria-label={`${VOLUME_KEY_DB} dB quieter`} disabled={db <= VOLUME_MIN} onClick={() => onTurn(db - VOLUME_KEY_DB)}>−</button>
      <span class="readout shaper__volume-value" aria-live="polite">{decibels(db)}</span>
      <button type="button" class="shaper__volume-step" title={`${VOLUME_KEY_DB} dB louder (key =)`} aria-label={`${VOLUME_KEY_DB} dB louder`} disabled={db >= VOLUME_MAX} onClick={() => onTurn(db + VOLUME_KEY_DB)}>+</button>
      <span class="shaper__volume-said">{moved ? words.over : words.at}</span>
      <button type="button" class={`btn btn--ghost shaper__volume-act${moved ? '' : ' is-idle'}`} disabled={!moved} onClick={() => onTurn(base)}>{words.back}<span class="key">0</span></button>
      <button type="button" class={`btn ${bypassed ? 'btn--primary' : 'btn--ghost'} shaper__volume-act${anyMoved ? '' : ' is-idle'}`} disabled={!anyMoved} aria-pressed={bypassed} title={words.title} onClick={onCompare}>{bypassed ? words.hearing : words.hear}<span class="key">G</span></button>
      {error && <span class="shaper__error">{error}</span>}
    </span>
  )
}

export function AddRow({ set, part, name, pitched, sounds, waiting, adding, added, now, onAdded }: { set: string; part: string; name: string; pitched: boolean; sounds: string[]; waiting: boolean; adding?: Adding | null; added?: Added; now: number; onAdded: () => void }) {
  const [text, setText] = useState('')
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' })
  const exact = text.trim().match(/^([a-z0-9_]+)(?:[ :](\d+))?$/i)
  const id = exact && sounds.includes(exact[1].toLowerCase()) ? { sound: exact[1].toLowerCase(), ...(exact[2] ? { n: Number(exact[2]) } : {}) } : null
  const add = async () => {
    if (!text.trim()) return
    setState({ busy: true, error: '' })
    const r = await post('./__bench/tone/row', { set, part, ...(id ?? { words: text.trim() }) })
    setState({ busy: false, error: r.error ?? '' })
    if (r.error === undefined) setText('')
    onAdded()
  }
  const finding = !!adding
  return (
    <div class="shaper__adding">
      <form class="shaper__add" onSubmit={(e) => { e.preventDefault(); void add() }}>
        <input class="input" list={`sounds-${part}`} aria-label={`another instrument for the ${name}`} placeholder={`describe an instrument (${pitched ? '“something that rings longer”' : '“a thocky kick”'}) or name a sound (${pitched ? 'gm_marimba' : 'conga'})`} value={text} disabled={state.busy || finding} maxLength={2000} onInput={(e) => setText((e.target as HTMLInputElement).value)} />
        <datalist id={`sounds-${part}`}>{sounds.map((n) => <option key={n} value={n} />)}</datalist>
        <button class="btn btn--ghost" disabled={state.busy || finding || !text.trim()}>{state.busy && id ? (waiting ? 'Waiting for the shaper to finish, then about ten seconds…' : 'Adding, about ten seconds…') : id || !text.trim() ? 'Add instrument' : 'Find instruments'}</button>
        {state.error && <span class="shaper__error">{state.error}</span>}
      </form>
      {adding ? (
        <div class="shaper__found is-working" role="status">
          <span class="shaper__found-who">shaper, on “{adding.words}” <span class="readout readout--ms">{since(adding.since, now)}</span></span>
          <span class="shaper__found-text">Choosing instruments that fit and adding each as a row above, a few seconds to half a minute apiece{waiting ? ', after the run before it' : ''}.</span>
          <span class="shaper__pending-bar" />
        </div>
      ) : added && (
        <div class={`shaper__found ${added.ok ? 'is-done' : 'is-failed'}`} role="status">
          <span class="shaper__found-who">shaper, on “{added.words}” <span class="shaper__at">{clock(added.at)}</span>{added.rows.length ? <span class="shaper__found-count"> · added {added.rows.length}</span> : <span class="shaper__found-count"> · added none</span>}</span>
          <span class="shaper__found-text">{added.text}</span>
        </div>
      )}
    </div>
  )
}

export function SetPicker({ sets, id, onChoose }: { sets: Shaping[]; id: string; onChoose: (id: string) => void }) {
  if (sets.length < 2) return null
  return <select class="input" aria-label="tone set" value={id} onChange={(e) => onChoose((e.target as HTMLSelectElement).value)}>{sets.map((s) => <option key={s.id} value={s.id}>{s.kind === 'tune' ? s.name : s.id}</option>)}</select>
}

export function useWide(): boolean {
  const query = '(min-width: 1080px)'
  const [wide, setWide] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query), on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}
