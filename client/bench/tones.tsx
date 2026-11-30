import { render } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sound, stop } from './play.ts'

type Version = { id: string; file: string; demo?: string; label: string; how: string; voice?: string; from?: string | null }
type Said = { who: 'you' | 'shaper'; text: string; version?: string; at: string }
type Row = { key: string; name: string; about: string; versions: Version[]; chat?: Said[]; pending?: { since: string; about: string } | null }
type Part = { part: string; about: string; note?: number | null; demo?: unknown; rows: Row[] }
type ToneSet = { id: string; why: string; parts: Part[] }
type Kept = { picks: Record<string, string>; notes: Record<string, string> }
type Kind = 'note' | 'demo'
type Sounds = { pitched: string[]; unpitched: string[] }

const STORE = 'tone-test'
const EMPTY: Kept = { picks: {}, notes: {} }
const url = (set: string, file: string) => `./__bench/tone/${set}/${file}`
const ordered = (vs: Version[]) => (vs.length > 1 && /hollow/.test(vs[0].label) && /felt/.test(vs.at(-1)!.label) ? [...vs].reverse() : vs)
const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

function kept(set: string): Kept {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(`${STORE}:${set}`) ?? '{}') }
  } catch {
    return EMPTY
  }
}

async function post(path: string, body: unknown): Promise<{ error?: string }> {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return r.json().catch(() => ({ error: `${r.status}` }))
}

function App() {
  const [sets, setSets] = useState<ToneSet[] | null>(null)
  const [error, setError] = useState('')
  const [id, setId] = useState('')
  const [playing, setPlaying] = useState('')
  const [last, setLast] = useState<{ row: number; at: number; kind: Kind } | null>(null)
  const [mine, setMine] = useState<Kept>(EMPTY)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [heard, setHeard] = useState<Record<string, string>>({})
  const [played, setPlayed] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState<Record<string, { sound: string; busy: boolean; error: string }>>({})
  const [sounds, setSounds] = useState<Sounds>({ pitched: [], unpitched: [] })
  const known = useRef<Set<string> | null>(null)
  const pending = useRef(false)

  const load = () => fetch('./__bench/tones').then((r) => r.json()).then((j: { sets: ToneSet[] }) => {
    known.current ??= new Set(j.sets.flatMap((s) => s.parts.flatMap((p) => p.rows.flatMap((r) => r.versions.map((v) => `${s.id}/${v.file}`)))))
    pending.current = j.sets.some((s) => s.parts.some((p) => p.rows.some((r) => r.pending)))
    setSets(j.sets)
    setId((was) => was || (j.sets.at(-1)?.id ?? ''))
    setError('')
  }).catch((e: Error) => setError(e.message))

  useEffect(() => {
    let timer = 0
    const tick = () => { void load().finally(() => { timer = window.setTimeout(tick, pending.current ? 2000 : 10000) }) }
    tick()
    fetch('./__bench/sounds').then((r) => r.json()).then((j: Sounds) => { if (j.pitched) setSounds(j) }).catch(() => {})
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    setMine(id ? kept(id) : EMPTY)
    setLast(null)
  }, [id])

  const set = sets?.find((s) => s.id === id)
  const spots = useMemo(() => (set?.parts ?? []).flatMap((p) => p.rows.map((row) => ({ part: p, row: { ...row, versions: ordered(row.versions) } }))), [set])

  const play = (r: number, at: number, kind: Kind) => {
    const spot = spots[r], v = spot?.row.versions[at]
    const file = kind === 'demo' ? v?.demo : v?.file
    if (!v || !file || !set) return
    setLast({ row: r, at, kind })
    setPlaying(file)
    setHeard((h) => ({ ...h, [`${spot.part.part}/${spot.row.key}`]: v.id }))
    setPlayed((p) => new Set(p).add(`${set.id}/${v.file}`))
    sound(url(set.id, file), () => setPlaying((p) => (p === file ? '' : p)))
  }

  const move = useRef<(e: KeyboardEvent) => void>(() => {})
  move.current = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      stop()
      setPlaying('')
      return
    }
    if ((e.target as HTMLElement).closest('input, textarea, select') || !last) return
    const step: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }
    const [dr, da] = step[e.key] ?? [0, 0]
    if (!dr && !da) return
    e.preventDefault()
    const next = Math.max(0, Math.min(spots.length - 1, last.row + dr))
    const versions = spots[next].row.versions
    play(next, Math.max(0, Math.min(versions.length - 1, last.at + da)), versions.some((v) => v.demo) ? last.kind : 'note')
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => move.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const keep = (next: Kept) => {
    setMine(next)
    try {
      localStorage.setItem(`${STORE}:${id}`, JSON.stringify(next))
    } catch {}
  }
  const clear = () => {
    setMine(EMPTY)
    try {
      localStorage.removeItem(`${STORE}:${id}`)
    } catch {}
  }

  const send = async (part: string, row: Row, version: string) => {
    const k = `${part}/${row.key}`, text = (drafts[k] ?? '').trim()
    if (!text || !set) return
    const r = await post('./__bench/tone/say', { set: set.id, part, row: row.key, version, text })
    if (r.error) return setDrafts((d) => ({ ...d, [`${k}:error`]: r.error! }))
    setDrafts((d) => ({ ...d, [k]: '', [`${k}:error`]: '' }))
    void load()
  }

  const add = async (part: string) => {
    const a = adding[part], m = a?.sound.trim().match(/^([a-z0-9_]+)(?:[ :](\d+))?$/i)
    if (!set || !m) return setAdding((x) => ({ ...x, [part]: { sound: a?.sound ?? '', busy: false, error: 'a sound name from the list, and a variant number after it if you like' } }))
    setAdding((x) => ({ ...x, [part]: { ...a, busy: true, error: '' } }))
    const r = await post('./__bench/tone/row', { set: set.id, part, sound: m[1].toLowerCase(), ...(m[2] ? { n: Number(m[2]) } : {}) })
    setAdding((x) => ({ ...x, [part]: { sound: r.error ? a.sound : '', busy: false, error: r.error ?? '' } }))
    void load()
  }

  if (error && !sets) return <p class="bench__empty">The tone sets did not load: {error}</p>
  if (!sets) return <p class="bench__empty">Loading tone sets</p>
  if (!set) return <p class="bench__empty">No tone sets yet. Make one with npm run tones -- new.</p>

  const lines = set.parts.map((p) => {
    const file = mine.picks[p.part], note = mine.notes[p.part]?.trim()
    const row = p.rows.find((r) => r.versions.some((v) => v.file === file)), v = row?.versions.find((x) => x.file === file)
    const picked = row && v ? `${row.name} v${v.id}, "${v.label}" (${v.file})` : ''
    return picked || note ? `${p.part}: ${[picked, note].filter(Boolean).join(': ')}` : ''
  }).filter(Boolean)
  const summary = lines.length ? [`tone set ${set.id}`, ...lines].join('\n') : ''

  return (
    <div class="tunes">
      <header class="bench__head">
        <h1 class="bench__title">Tone shaper</h1>
        <a class="btn btn--ghost" href="./tunes.html">Tune sheet</a>
        {sets.length > 1 && <label class="bench__keys">set <select class="tunes__pick" value={id} onChange={(e) => setId((e.target as HTMLSelectElement).value)}>{sets.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}</select></label>}
        <span class="bench__keys">along a row <kbd class="key">←</kbd><kbd class="key">→</kbd></span>
        <span class="bench__keys">between rows <kbd class="key">↑</kbd><kbd class="key">↓</kbd></span>
        <span class="bench__keys">stop <kbd class="key">esc</kbd></span>
      </header>
      <p class="bench__rationale"><b>{set.id}</b> {set.why}</p>
      <div class="tunes__body">
        <section class="tunes__said">
          <span class="eyebrow">Your picks on {set.id}. Select all and copy into the chat. <button class="btn btn--ghost" disabled={!lines.length} onClick={clear}>Clear</button></span>
          <textarea class="tunes__copy" readOnly rows={Math.min(8, Math.max(2, summary.split('\n').length))} value={summary} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
        </section>
        {set.parts.map((p) => {
          const a = adding[p.part] ?? { sound: '', busy: false, error: '' }
          return (
            <section key={p.part} class="tunes__group">
              <h2 class="eyebrow">{p.part}</h2>
              <p class="tune__about">{p.about}</p>
              {spots.map((s, r) => {
                if (s.part.part !== p.part) return null
                const k = `${p.part}/${s.row.key}`, newest = s.row.versions.reduce((m, v) => Math.max(m, Number(v.id) || 0), 0)
                const shapeable = s.row.versions.some((v) => v.voice)
                const about = heard[k] ?? String(newest)
                const at = last?.row === r ? s.row.versions[last.at] : undefined
                return (
                  <article key={k} class="tune">
                    <header class="tune__head">
                      <h3 class="tune__title">{s.row.name}</h3>
                      <span class="tune__about">{s.row.about}</span>
                    </header>
                    <div class="tones__strip">
                      {s.row.versions.map((v, i) => {
                        const fresh = !known.current?.has(`${set.id}/${v.file}`) && !played.has(`${set.id}/${v.file}`)
                        return (
                          <div key={v.file} class={`tones__tone${Number(v.id) === newest && s.row.versions.length > 1 ? ' is-newest' : ''}${fresh ? ' is-new' : ''}`}>
                            <button class={`btn btn--ghost${playing === v.file ? ' is-playing' : ''}${last?.row === r && last.at === i ? ' is-at' : ''}`} onClick={() => play(r, i, 'note')}>{s.row.versions.length > 1 || shapeable ? `v${v.id} · ` : ''}{v.label}{fresh ? ' · new' : ''}</button>
                            {v.demo && <button class={`btn btn--ghost tones__demo${playing === v.demo ? ' is-playing' : ''}`} onClick={() => play(r, i, 'demo')}>five notes</button>}
                            <label class={`tones__pick${mine.picks[p.part] === v.file ? ' is-on' : ''}`}>
                              <input type="radio" name={`pick-${p.part}`} checked={mine.picks[p.part] === v.file} onChange={() => keep({ ...mine, picks: { ...mine.picks, [p.part]: v.file } })} /> pick
                            </label>
                          </div>
                        )
                      })}
                    </div>
                    {at && <p class="tones__how">v{at.id} {at.label}: {at.how}{at.from ? ` (made from v${at.from})` : ''}</p>}
                    {!!s.row.chat?.length && (
                      <ol class="tones__chat">
                        {s.row.chat.map((c, j) => <li key={j} class={`is-${c.who}`}><b>{c.who === 'you' ? `you, on v${c.version}` : `shaper${c.version ? `, made v${c.version}` : ''}`}</b> <span class="tones__at">{clock(c.at)}</span> {c.text}</li>)}
                      </ol>
                    )}
                    {s.row.pending && <p class="tones__working">Working on your words about v{s.row.pending.about}, since {clock(s.row.pending.since)}. The new version shows up here by itself.</p>}
                    {shapeable && (
                      <div class="tune__say">
                        <input class="tune__note-in" maxLength={2000} placeholder={`about v${about}: what you hear, or what you want (Enter sends)`} value={drafts[k] ?? ''} onInput={(e) => setDrafts((d) => ({ ...d, [k]: (e.target as HTMLInputElement).value }))} onKeyDown={(e) => { if (e.key === 'Enter') void send(p.part, s.row, about) }} />
                        {drafts[`${k}:error`] && <span class="tune__same">{drafts[`${k}:error`]}</span>}
                      </div>
                    )}
                  </article>
                )
              })}
              {!!p.demo && (
                <div class="tune__say">
                  <input class="tune__note-in tones__sound" list={`sounds-${p.part}`} placeholder="add an instrument: a sound name, then a variant number if you like" value={a.sound} disabled={a.busy} onInput={(e) => setAdding((x) => ({ ...x, [p.part]: { ...a, sound: (e.target as HTMLInputElement).value } }))} onKeyDown={(e) => { if (e.key === 'Enter') void add(p.part) }} />
                  <datalist id={`sounds-${p.part}`}>{(p.note === null ? sounds.unpitched : sounds.pitched).map((n) => <option key={n} value={n} />)}</datalist>
                  <button class="btn btn--ghost" disabled={a.busy || !a.sound.trim()} onClick={() => void add(p.part)}>{a.busy ? 'Adding…' : 'Add'}</button>
                  {a.error && <span class="tune__same">{a.error}</span>}
                </div>
              )}
              <input class="tune__note-in" placeholder={`your note on ${p.part}, for the copy box`} value={mine.notes[p.part] ?? ''} onInput={(e) => keep({ ...mine, notes: { ...mine.notes, [p.part]: (e.target as HTMLInputElement).value } })} />
            </section>
          )
        })}
      </div>
    </div>
  )
}

render(<App />, document.getElementById('app')!)
