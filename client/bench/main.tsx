import { render } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'

type Row = { name: string; kind: string; group: string; about?: string; role: string | null; tier: string | null; seconds: number; score: number; fails: number; warns: number }
type Take = { id: string; why: string; commit: string; dirty: boolean; created: string; score: number; sounds: Row[] }
type At = { sound: string; take: string }

const file = (take: string, path: string) => `./__bench/file/${take}/${path}`
const grade = (score: number) => (score >= 80 ? 'is-good' : score >= 60 ? 'is-fair' : 'is-poor')

let ctx: AudioContext | null = null
let source: AudioBufferSourceNode | null = null
let turn = 0
const buffers = new Map<string, Promise<AudioBuffer>>()

function buffer(url: string): Promise<AudioBuffer> {
  let b = buffers.get(url)
  if (!b) {
    b = fetch(url).then((r) => r.arrayBuffer()).then((bytes) => ctx!.decodeAudioData(bytes))
    b.catch(() => buffers.delete(url))
    buffers.set(url, b)
  }
  return b
}

function stop(): void {
  turn++
  try {
    source?.stop()
  } catch {}
  source = null
}

function sound(url: string, done: () => void): void {
  ctx ??= new AudioContext()
  void ctx.resume()
  stop()
  const mine = turn
  void buffer(url).then((buf) => {
    if (mine !== turn) return
    const node = ctx!.createBufferSource()
    node.buffer = buf
    node.connect(ctx!.destination)
    node.onended = () => { if (mine === turn) done() }
    node.start()
    source = node
  }).catch(done)
}

function App() {
  const [takes, setTakes] = useState<Take[] | null>(null)
  const [error, setError] = useState('')
  const [at, setAt] = useState<At | null>(null)
  const [playing, setPlaying] = useState(false)
  const [picture, setPicture] = useState(false)
  const [read, setRead] = useState<string | null>(null)
  const table = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetch('./__bench/takes').then((r) => r.json()).then((j: { takes: Take[] }) => setTakes(j.takes)).catch((e: Error) => setError(e.message))
  }, [])

  const rows = useMemo(() => {
    const seen = new Map<string, Row>()
    for (const take of [...(takes ?? [])].reverse()) for (const row of take.sounds) if (!seen.has(row.name)) seen.set(row.name, row)
    const groups: string[] = []
    for (const row of seen.values()) if (!groups.includes(row.group)) groups.push(row.group)
    const last = ['other', 'beds', 'scenes']
    groups.sort((a, b) => last.indexOf(a) - last.indexOf(b))
    return groups.map((group) => ({ group, rows: [...seen.values()].filter((r) => r.group === group) }))
  }, [takes])
  const order = useMemo(() => rows.flatMap((g) => g.rows.map((r) => r.name)), [rows])
  const cell = (take: Take, name: string) => take.sounds.find((s) => s.name === name)

  const go = (next: At) => {
    setRead(null)
    setAt(next)
    setPlaying(true)
    sound(file(next.take, `wav/${next.sound}.wav`), () => setPlaying(false))
    const i = takes!.findIndex((t) => t.id === next.take)
    if (ctx) for (const near of [takes![i - 1], takes![i + 1]]) if (near && cell(near, next.sound)) void buffer(file(near.id, `wav/${next.sound}.wav`)).catch(() => {})
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!takes?.length || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'p') return setPicture((v) => !v)
      if (e.key === 'Escape') { stop(); return setPlaying(false) }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) return
      e.preventDefault()
      const here = at ?? { sound: order[0], take: takes.at(-1)!.id }
      if (!at || e.key === ' ') return go(here)
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const step = e.key === 'ArrowUp' ? -1 : 1
        const take = takes.find((t) => t.id === here.take)!
        for (let i = order.indexOf(here.sound) + step; i >= 0 && i < order.length; i += step)
          if (cell(take, order[i])) return go({ sound: order[i], take: here.take })
        return
      }
      const step = e.key === 'ArrowLeft' ? -1 : 1
      for (let i = takes.findIndex((t) => t.id === here.take) + step; i >= 0 && i < takes.length; i += step)
        if (cell(takes[i], here.sound)) return go({ sound: here.sound, take: takes[i].id })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    table.current?.querySelector('.bench__cell.is-at')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [at])

  if (error) return <p class="bench__empty">The take list did not load: {error}</p>
  if (!takes) return <p class="bench__empty">Loading takes</p>
  if (!takes.length) return <p class="bench__empty">No takes yet. Make one with <code>npm run bench -- take baseline --why "…"</code></p>

  const chosen = at && takes.find((t) => t.id === at.take)
  const row = chosen && at ? cell(chosen, at.sound) : undefined
  const told = takes.find((t) => t.id === (read ?? at?.take)) ?? takes.at(-1)!
  return (
    <div class={`bench${picture && at ? ' has-picture' : ''}`}>
      <header class="bench__head">
        <h1 class="bench__title">Sound bench</h1>
        <span class="bench__keys">
          take <kbd class="key">←</kbd><kbd class="key">→</kbd> sound <kbd class="key">↑</kbd><kbd class="key">↓</kbd> replay <kbd class="key">space</kbd> stop <kbd class="key">esc</kbd> picture <kbd class="key">p</kbd>
        </span>
        <button class="btn btn--ghost" onClick={() => setPicture((v) => !v)}>{picture ? 'Hide picture' : 'Show picture'}</button>
        <span class="bench__keys">score: share of the bench's rules a sound passes in that take</span>
        {at && row && <span class="bench__now readout">{at.sound} · {at.take} · score {row.score}{playing ? ' · playing' : ''}</span>}
      </header>
      <p class="bench__rationale"><b>{told.id}</b> {told.why}</p>
      <div class="bench__table" ref={table}>
        <table>
          <thead>
            <tr>
              <th class="bench__corner">sound</th>
              {takes.map((t) => (
                <th key={t.id} class={`bench__take${at?.take === t.id ? ' is-at' : ''}${told.id === t.id ? ' is-told' : ''}`}>
                  <button class="bench__take-id" onClick={() => setRead(t.id)} aria-label={`read the rationale of take ${t.id}`}>{t.id}</button>
                  <span class={`bench__score readout ${grade(t.score)}`}>{t.score}</span>
                  <span class="bench__why" title={t.why}>{t.why}</span>
                  <span class="bench__commit readout">{t.commit.slice(0, 7)}{t.dirty ? ' + uncommitted' : ''} · {t.created.slice(0, 10)}</span>
                </th>
              ))}
            </tr>
          </thead>
          {rows.map((g) => (
            <tbody key={g.group}>
              <tr class="bench__group"><th colSpan={takes.length + 1}><span class="eyebrow">{g.group}</span></th></tr>
              {g.rows.map((r) => (
                <tr key={r.name} class={at?.sound === r.name ? 'is-at' : ''}>
                  <th class="bench__name" title={r.about}>
                    <span>{r.name.replace(/^(scene|bed)-/, '')}</span>
                    <span class="bench__role">{[r.role, r.tier].filter(Boolean).join(' · ')}</span>
                  </th>
                  {takes.map((t) => {
                    const c = cell(t, r.name)
                    const on = at?.sound === r.name && at.take === t.id
                    return (
                      <td key={t.id}>
                        {c && (
                          <button class={`bench__cell${on ? ' is-at' : ''}${on && playing ? ' is-playing' : ''}`} onClick={() => go({ sound: r.name, take: t.id })} aria-label={`play ${r.name} from take ${t.id}`}>
                            <img src={file(t.id, `thumb/${r.name}.png`)} width="186" height="100" loading="lazy" alt="" />
                            <span class={`bench__score readout ${grade(c.score)}`}>{c.score}</span>
                            {(c.fails > 0 || c.warns > 0) && <span class="bench__flags readout" title="Bench rules this sound failed or came close to failing in this take. The sound still plays; the picture (p) lists the rules.">{c.fails > 0 && <b>{c.fails} {c.fails === 1 ? 'rule fails' : 'rules fail'}</b>} {c.warns > 0 && `${c.warns} warn`}</span>}
                          </button>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {picture && at && chosen && (
        <aside class="bench__picture">
          <p class="bench__about">{row?.about ?? chosen.why}</p>
          <img src={file(at.take, `png/${at.sound}.png`)} alt={`waveform, spectrogram and band levels of ${at.sound} in take ${at.take}`} />
        </aside>
      )}
    </div>
  )
}

render(<App />, document.getElementById('app')!)
