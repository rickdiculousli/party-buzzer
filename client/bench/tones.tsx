import { render } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sound, stop } from './play.ts'

type Tone = { file: string; label: string; how: string }
type Row = { name: string; about: string; tones: Tone[] }
type Part = { part: string; about: string; rows: Row[] }
type ToneSet = { id: string; why: string; parts: Part[] }
type Kept = { picks: Record<string, string>; notes: Record<string, string> }

const STORE = 'tone-test'
const EMPTY: Kept = { picks: {}, notes: {} }
const url = (set: string, file: string) => `./__bench/tone/${set}/${file}`
const ordered = (tones: Tone[]) => (tones.length > 1 && /hollow/.test(tones[0].label) && /felt/.test(tones.at(-1)!.label) ? [...tones].reverse() : tones)

function kept(set: string): Kept {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(`${STORE}:${set}`) ?? '{}') }
  } catch {
    return EMPTY
  }
}

function App() {
  const [sets, setSets] = useState<ToneSet[] | null>(null)
  const [error, setError] = useState('')
  const [id, setId] = useState('')
  const [playing, setPlaying] = useState('')
  const [last, setLast] = useState<{ row: number; at: number } | null>(null)
  const [mine, setMine] = useState<Kept>(EMPTY)

  useEffect(() => {
    fetch('./__bench/tones').then((r) => r.json()).then((j: { sets: ToneSet[] }) => {
      setSets(j.sets)
      setId(j.sets.at(-1)?.id ?? '')
    }).catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    setMine(id ? kept(id) : EMPTY)
    setLast(null)
  }, [id])

  const set = sets?.find((s) => s.id === id)
  const spots = useMemo(() => (set?.parts ?? []).flatMap((p) => p.rows.map((row) => ({ part: p.part, row: { ...row, tones: ordered(row.tones) } }))), [set])

  const play = (row: number, at: number) => {
    const tone = spots[row]?.row.tones[at]
    if (!tone || !set) return
    setLast({ row, at })
    setPlaying(tone.file)
    sound(url(set.id, tone.file), () => setPlaying((p) => (p === tone.file ? '' : p)))
  }

  const move = useRef<(e: KeyboardEvent) => void>(() => {})
  move.current = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      stop()
      setPlaying('')
      return
    }
    if ((e.target as HTMLElement).closest('input, textarea, select') || !last) return
    const { row, at } = last
    const step: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }
    const [dr, da] = step[e.key] ?? [0, 0]
    if (!dr && !da) return
    e.preventDefault()
    const next = Math.max(0, Math.min(spots.length - 1, row + dr))
    play(next, Math.max(0, Math.min(spots[next].row.tones.length - 1, at + da)))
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

  if (error) return <p class="bench__empty">The tone sets did not load: {error}</p>
  if (!sets) return <p class="bench__empty">Loading tone sets</p>
  if (!set) return <p class="bench__empty">No tone sets yet. A set is a folder in .qa/sound/tones/ with a tones.json.</p>

  const lines = set.parts.map((p) => {
    const file = mine.picks[p.part], note = mine.notes[p.part]?.trim()
    const row = p.rows.find((r) => r.tones.some((t) => t.file === file)), tone = row?.tones.find((t) => t.file === file)
    const picked = row && tone ? `${row.name}, "${tone.label}" (${tone.file})` : ''
    return picked || note ? `${p.part}: ${[picked, note].filter(Boolean).join(': ')}` : ''
  }).filter(Boolean)
  const summary = lines.length ? [`tone set ${set.id}`, ...lines].join('\n') : ''

  return (
    <div class="tunes">
      <header class="bench__head">
        <h1 class="bench__title">Tone test</h1>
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
        {set.parts.map((p) => (
          <section key={p.part} class="tunes__group">
            <h2 class="eyebrow">{p.part}</h2>
            <p class="tune__about">{p.about}</p>
            {spots.map((s, r) => s.part !== p.part ? null : (
              <article key={s.row.name} class="tune">
                <header class="tune__head">
                  <h3 class="tune__title">{s.row.name}</h3>
                  <span class="tune__about">{s.row.about}</span>
                </header>
                <div class="tones__strip" style={{ '--n': s.row.tones.length }}>
                  {s.row.tones.map((t, at) => (
                    <div key={t.file} class="tones__tone">
                      <button class={`btn btn--ghost${playing === t.file ? ' is-playing' : ''}${last?.row === r && last.at === at ? ' is-at' : ''}`} onClick={() => play(r, at)}>{t.label}</button>
                      <label class={`tones__pick${mine.picks[p.part] === t.file ? ' is-on' : ''}`}>
                        <input type="radio" name={`pick-${p.part}`} checked={mine.picks[p.part] === t.file} onChange={() => keep({ ...mine, picks: { ...mine.picks, [p.part]: t.file } })} /> pick
                      </label>
                    </div>
                  ))}
                </div>
                {last?.row === r && <p class="tones__how">{s.row.tones[last.at].label}: {s.row.tones[last.at].how}</p>}
              </article>
            ))}
            <input class="tune__note-in" placeholder={`about ${p.part}, in your words`} value={mine.notes[p.part] ?? ''} onInput={(e) => keep({ ...mine, notes: { ...mine.notes, [p.part]: (e.target as HTMLInputElement).value } })} />
          </section>
        ))}
      </div>
    </div>
  )
}

render(<App />, document.getElementById('app')!)
