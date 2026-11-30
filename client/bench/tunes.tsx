import { render } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { file, sound, stop } from './play.ts'

type Row = { name: string; kind: string; group: string; about?: string; role: string | null; tier: string | null; seconds: number }
type Take = { id: string; why: string; sounds: Row[] }
type Note = { at: number; ms: number; midi: number | null; to?: number; by: string; gain: number; over?: boolean }
type Tune = { bpm?: number; bars?: number; notes: Note[] }
type Sheet = Record<string, Tune>
type Say = { verdict: '' | 'ok' | 'change'; note: string }

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
const FOLEY = ['tap', 'tick', 'card', 'whoosh']
const STORE = 'tune-sheet'
const stored = (take: string): Record<string, Say> => {
  try {
    return JSON.parse(localStorage.getItem(`${STORE}:${take}`) ?? '{}')
  } catch {
    return {}
  }
}
const WIDTH = 900, GUTTER = 52, LANE = 11, COLOURS = 10

function named(midi: number): string {
  const near = Math.round(midi), cents = Math.round((midi - near) * 100)
  return `${NAMES[((near % 12) + 12) % 12]}${Math.floor(near / 12) - 1}${Math.abs(cents) >= 10 ? `${cents > 0 ? '+' : ''}${cents}` : ''}`
}

function once(notes: Note[]): Note[] {
  const longest = new Map<string, Note>()
  for (const n of notes) {
    const key = `${Math.round(n.at)}|${n.midi}|${n.by}`
    if (!longest.has(key) || n.ms > longest.get(key)!.ms) longest.set(key, n)
  }
  return [...longest.values()]
}

const pitched = (t: Tune | undefined) => once(t?.notes ?? []).filter((n) => n.midi !== null && n.to === undefined && !n.over)
const NEAR = 25
function outline(t: Tune | undefined): [midi: number, at: number][] {
  const all = pitched(t).map((n): [number, number] => [Math.round(n.midi!), n.at]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  return all.filter(([midi, at], i) => !i || all[i - 1][0] !== midi || at - all[i - 1][1] > NEAR)
}
function alike(a: Tune, b: Tune): boolean {
  const x = outline(a), y = outline(b)
  return x.length === y.length && x.every(([midi, at], i) => midi === y[i][0] && Math.abs(at - y[i][1]) <= NEAR)
}
const makersOf = (t: Tune) => [...new Set(t.notes.map((n) => n.by))].sort().join('|')

function starts(t: Tune): number[] {
  const out: number[] = []
  for (const n of pitched(t).filter((n) => n.midi! >= 45)) if (!out.length || n.at - out.at(-1)! > 40) out.push(n.at)
  return out
}

function tempo(t: Tune, row: Row): string {
  if (t.bpm) return `${t.bpm} beats a minute, four beats to a bar, one bar ${(240 / t.bpm).toFixed(2)} s. Drawn: the first ${t.bars} bars.`
  const at = starts(t)
  const gaps = at.slice(1).map((v, i) => v - at[i]).filter((g) => g >= 60)
  const least = gaps.length ? Math.min(...gaps) : 0
  return [
    `${row.seconds.toFixed(2)} s long`,
    at.length > 1 ? `notes start at ${at.map((v) => Math.round(v)).join(' · ')} ms` : at.length ? 'one note' : 'no pitched note',
    least ? `closest two are ${Math.round(least)} ms apart (sixteenth notes at ${Math.round(15000 / least)} beats a minute)` : '',
  ].filter(Boolean).join('; ')
}

function Roll({ tune, span, low, high, colour, faint }: { tune: Tune; span: number; low: number; high: number; colour: (by: string) => number; faint?: boolean }) {
  const notes = once(tune.notes)
  const bed = !!tune.bpm
  const step = bed ? 4 : high - low > 36 ? 6 : 8
  const lanes = [...new Set(notes.filter((n) => n.midi === null).map((n) => n.by))]
  const top = 14, body = (high - low + 1) * step, height = top + body + lanes.length * LANE + 6
  const x = (ms: number) => GUTTER + (ms / span) * (WIDTH - GUTTER - 8)
  const y = (midi: number) => top + (high - midi) * step
  const beat = tune.bpm ? 60000 / tune.bpm : 0
  const marks: { at: number; strong: boolean; label: string }[] = []
  if (beat) for (let i = 0; i * beat < span; i++) marks.push({ at: i * beat, strong: i % 4 === 0, label: i % 4 === 0 ? `bar ${i / 4 + 1}` : '' })
  else for (let ms = 0; ms <= span; ms += 100) marks.push({ at: ms, strong: ms % 500 === 0, label: ms % 500 === 0 ? `${ms / 1000} s` : '' })
  const cs: number[] = []
  for (let m = Math.ceil(low / 12) * 12; m <= high; m += 12) cs.push(m)
  return (
    <svg class={`tune__roll${faint ? ' is-faint' : ''}`} viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label="notes over time">
      {marks.map((m) => (
        <g key={m.at}>
          <line class={m.strong ? 'tune__bar' : 'tune__beat'} x1={x(m.at)} x2={x(m.at)} y1={top} y2={height - 6} />
          {m.label && x(m.at) < WIDTH - 40 && <text class="tune__mark" x={x(m.at) + 2} y={10}>{m.label}</text>}
        </g>
      ))}
      {cs.map((m) => (
        <g key={m}>
          <line class="tune__c" x1={GUTTER} x2={WIDTH - 8} y1={y(m) + step} y2={y(m) + step} />
          <text class="tune__mark" x={2} y={y(m) + step}>{named(m)}</text>
        </g>
      ))}
      {notes.map((n, i) => {
        const left = x(n.at), wide = Math.max(3, x(n.at + n.ms) - left)
        if (n.midi === null) {
          const lane = top + body + lanes.indexOf(n.by) * LANE + 2
          return <rect key={i} class={`tune__hit is-c${colour(n.by)}`} x={left} y={lane} width={Math.min(wide, 6)} height={LANE - 4} />
        }
        if (n.to !== undefined) return <line key={i} class={`tune__slide is-c${colour(n.by)}`} x1={left} y1={y(n.midi) + step / 2} x2={left + wide} y2={y(n.to) + step / 2} />
        return (
          <g key={i}>
            <rect class={`tune__note is-c${colour(n.by)}${n.over ? ' is-over' : ''}`} x={left} y={y(n.midi)} width={wide} height={step - 1} rx={1} />
            {!bed && !faint && !n.over && <text class="tune__name" x={left} y={y(n.midi) - 2}>{named(n.midi)}</text>}
          </g>
        )
      })}
      {lanes.map((by, i) => <text key={by} class="tune__mark" x={2} y={top + body + i * LANE + LANE - 2}>{by.split(': ').pop()!.replace(/^kit /, '').slice(0, 10)}</text>)}
    </svg>
  )
}

function App() {
  const [takes, setTakes] = useState<Take[] | null>(null)
  const [error, setError] = useState('')
  const [before, setBefore] = useState('')
  const [now, setNow] = useState('')
  const [sheets, setSheets] = useState<Record<string, Sheet | null>>({})
  const [playing, setPlaying] = useState('')
  const [foley, setFoley] = useState(false)
  const [said, setSaid] = useState<Record<string, Say>>({})
  const [twins, setTwins] = useState<{ pair: string; same: Set<string> } | null>(null)

  useEffect(() => {
    fetch('./__bench/takes').then((r) => r.json()).then((j: { takes: Take[] }) => {
      setTakes(j.takes)
      setBefore((j.takes.find((t) => t.id === '12-balance') ?? j.takes[0])?.id ?? '')
      const full = Math.max(0, ...j.takes.map((t) => t.sounds.length))
      setNow(j.takes.filter((t) => t.sounds.length === full).at(-1)?.id ?? '')
    }).catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    for (const id of [before, now]) {
      if (!id || id in sheets) continue
      fetch(file(id, 'tune.json')).then((r) => (r.ok ? r.json() : null)).then((j: { sounds: Sheet } | null) => setSheets((s) => ({ ...s, [id]: j?.sounds ?? null }))).catch(() => setSheets((s) => ({ ...s, [id]: null })))
    }
  }, [before, now])

  useEffect(() => {
    try {
      localStorage.removeItem(STORE)
    } catch {}
  }, [])

  useEffect(() => setSaid(now ? stored(now) : {}), [now])

  useEffect(() => {
    if (!before || !now || before === now) return
    const pair = `${before}/${now}`
    fetch(`./__bench/same/${pair}`).then((r) => r.json()).then((j: { same: string[] }) => setTwins({ pair, same: new Set(j.same) })).catch(() => {})
  }, [before, now])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { stop(); setPlaying('') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const say = (name: string, next: Partial<Say>) => setSaid((all) => {
    const out: Record<string, Say> = { ...all, [name]: { ...(all[name] ?? { verdict: '', note: '' }), ...next } }
    try {
      localStorage.setItem(`${STORE}:${now}`, JSON.stringify(out))
    } catch {}
    return out
  })
  const clear = () => {
    setSaid({})
    try {
      localStorage.removeItem(`${STORE}:${now}`)
    } catch {}
  }

  const nowTake = takes?.find((t) => t.id === now), beforeTake = takes?.find((t) => t.id === before)
  const groups = useMemo(() => {
    const rows = (nowTake?.sounds ?? []).filter((r) => foley || !FOLEY.includes(r.role ?? ''))
    const names = [...new Set(rows.map((r) => r.group))]
    return names.map((group) => ({ group, rows: rows.filter((r) => r.group === group) }))
  }, [nowTake, foley])

  if (error) return <p class="bench__empty">The take list did not load: {error}</p>
  if (!takes) return <p class="bench__empty">Loading takes</p>
  if (!nowTake) return <p class="bench__empty">No takes yet.</p>

  const sheet = sheets[now], old = sheets[before]
  const play = (take: string, name: string) => {
    setPlaying(`${take}/${name}`)
    sound(file(take, `wav/${name}.wav`), () => setPlaying(''))
  }
  const lines = Object.entries(said).filter(([, s]) => s.verdict || s.note).map(([name, s]) => `${name}: ${s.verdict || 'note'}${s.note ? `: ${s.note}` : ''}`)
  const summary = lines.length ? [`${now}, heard against ${before}`, ...lines].join('\n') : ''
  const marked = Object.values(said).filter((s) => s.verdict).length
  const heard = twins?.pair === `${before}/${now}` ? twins.same : null

  return (
    <div class="tunes">
      <header class="bench__head">
        <h1 class="bench__title">Tune sheet</h1>
        <a class="btn btn--ghost" href="./bench.html">Sound bench</a>
        <a class="btn btn--ghost" href="./tones.html">Tone shaper</a>
        <label class="bench__keys">before <select class="tunes__pick" value={before} onChange={(e) => setBefore((e.target as HTMLSelectElement).value)}>{takes.map((t) => <option key={t.id} value={t.id}>{t.id}</option>)}</select></label>
        <label class="bench__keys">now <select class="tunes__pick" value={now} onChange={(e) => setNow((e.target as HTMLSelectElement).value)}>{takes.map((t) => <option key={t.id} value={t.id}>{t.id}</option>)}</select></label>
        <label class="bench__keys"><input type="checkbox" checked={foley} onChange={(e) => setFoley((e.target as HTMLInputElement).checked)} /> ticks and foley</label>
        <span class="bench__keys">stop <kbd class="key">esc</kbd></span>
      </header>
      <p class="bench__rationale"><b>{nowTake.id}</b> {nowTake.why}</p>
      <div class="tunes__body">
        {sheet === null && <p class="bench__empty">Take {now} has no tune sheet. Make one with <code>npm run tunes -- {now.split('-')[0]}</code></p>}
        <p class="tune__about">Each bar is a note at the pitch it sounds. A pale bar is an overtone layer of a synthesized note: part of its tone, left out when two takes are compared.</p>
        <section class="tunes__said">
          <span class="eyebrow">Your notes on {now}, {marked} sounds marked. Select all and copy into the chat. <button class="btn btn--ghost" disabled={!lines.length} onClick={clear}>Clear notes</button></span>
          <textarea class="tunes__copy" readOnly rows={Math.min(8, Math.max(2, summary.split('\n').length))} value={summary} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
        </section>
        {sheet && groups.map((g) => (
          <section key={g.group} class="tunes__group">
            <h2 class="eyebrow">{g.group}</h2>
            {g.rows.map((row) => {
              const tune = sheet[row.name]
              if (!tune && row.kind !== 'scene') return null
              const was = tune && old?.[row.name]
              const same = !!tune && !!was && alike(was, tune)
              const both = [...pitched(tune), ...(was && !same ? pitched(was) : [])].map((n) => n.midi!)
              const low = Math.floor(both.length ? Math.min(...both) : 60) - 2, high = Math.ceil(both.length ? Math.max(...both) : 60) + 2
              const span = !tune ? 0 : tune.bpm ? (240000 / tune.bpm) * (tune.bars ?? 1) : Math.max(500, Math.ceil(Math.max(...tune.notes.map((n) => n.at + n.ms), ...(was && !same ? was.notes.map((n) => n.at + n.ms) : [0])) / 100) * 100)
              const makers = [...new Set([...(tune?.notes ?? []), ...(was && !same ? was.notes : [])].map((n) => n.by))]
              const colour = (by: string) => makers.indexOf(by) % COLOURS
              const mine = said[row.name] ?? { verdict: '', note: '' }
              const hasOld = !!beforeTake?.sounds.some((s) => s.name === row.name) && before !== now
              return (
                <article key={row.name} class={`tune${mine.verdict ? ` is-${mine.verdict}` : ''}`}>
                  <header class="tune__head">
                    <h3 class="tune__title">{row.name.replace(/^(bed|scene)-/, '')}</h3>
                    <span class="bench__role">{[row.role, row.tier].filter(Boolean).join(' · ')}</span>
                    {row.about && <span class="tune__about">{row.about}</span>}
                  </header>
                  <p class="tune__tempo">{tune ? tempo(tune, row) : `${row.seconds.toFixed(2)} s of the game through the whole mixer: its bed with the cues that play over it. No notes are drawn for a scene.`}</p>
                  <div class="tune__plays">
                    {hasOld && <button class={`btn btn--ghost${playing === `${before}/${row.name}` ? ' is-playing' : ''}`} onClick={() => play(before, row.name)}>Play before ({before})</button>}
                    <button class={`btn${playing === `${now}/${row.name}` ? ' is-playing' : ''}`} onClick={() => play(now, row.name)}>Play now ({now})</button>
                    {hasOld && heard?.has(row.name) && <span class="tune__same is-twin">✓ the same sound as {before}</span>}
                    {hasOld && heard && !heard.has(row.name) && <span class="tune__same">{!tune || !was ? `not the same sound as ${before}` : !same ? `notes differ from ${before}: the faint sheet is before` : makersOf(was) === makersOf(tune) ? `same notes, timing and instruments as ${before}, played differently` : `same notes and timing as ${before}, on different instruments`}</span>}
                  </div>
                  {was && !same && <Roll tune={was} span={span} low={low} high={high} colour={colour} faint />}
                  {tune && <Roll tune={tune} span={span} low={low} high={high} colour={colour} />}
                  {tune && <p class="tune__makers">{makers.map((by) => <span key={by} class={`tune__maker is-c${colour(by)}`}>{by}</span>)}</p>}
                  <div class="tune__say">
                    <button class={`btn btn--ghost${mine.verdict === 'ok' ? ' is-on' : ''}`} onClick={() => say(row.name, { verdict: mine.verdict === 'ok' ? '' : 'ok' })}>Tempo and tune are right</button>
                    <button class={`btn btn--ghost${mine.verdict === 'change' ? ' is-on' : ''}`} onClick={() => say(row.name, { verdict: mine.verdict === 'change' ? '' : 'change' })}>Change</button>
                    <input class="tune__note-in" placeholder="what to change, in your words" value={mine.note} onInput={(e) => say(row.name, { note: (e.target as HTMLInputElement).value })} />
                  </div>
                </article>
              )
            })}
          </section>
        ))}
      </div>
    </div>
  )
}

render(<App />, document.getElementById('app')!)
