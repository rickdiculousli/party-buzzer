import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ahead, bufferOf, decode, isRunning, layerOf, listen, play, sampleRate, setLayer, setSpace, stop, type Placing } from './mixer.ts'
import { Position } from './deck.tsx'
import { LOOPS, type Loop } from '../band/groove.ts'
import { loopFile } from '../band/charts.ts'
import { gameTap } from '../music.ts'
import { impulse } from '../synth.ts'

type Sound = { part: string; name: string; heard: string; volume: number; game: Record<string, string | null>; tone: { same: boolean; note: { gap: number }; band: { hz: number; gap: number } } }
type Tune = { ref: string; bars: number; loopMs: number; bands: { name: string; intensity: number }[]; thinner: Record<string, string[]>; sounds: Sound[] }
type Side = 'game' | 'strudel'
type Use = 'game' | 'tune'
type Room = { roomsize: number; roomfade: number; roomlp: number; roomdim: number; amount: number }
type Dial = { key: keyof Room; name: string; hint: string; min: number; max: number; step: number; shown: (v: number) => string }

const DIALS: Dial[] = [
  { key: 'roomsize', name: 'How long it rings', hint: 'seconds until the ring has died away', min: 0.2, max: 6, step: 0.05, shown: (v) => `${v.toFixed(2)} s` },
  { key: 'roomfade', name: 'How slowly it swells', hint: 'how long the ring takes to come in after a note', min: 0, max: 1, step: 0.01, shown: (v) => `${Math.round(v * 1000)} ms` },
  { key: 'roomlp', name: 'Brightness', hint: 'the highest the ring reaches as it starts', min: 500, max: 20000, step: 100, shown: (v) => hzOf(v) },
  { key: 'roomdim', name: 'Brightness at the end', hint: 'the highest the ring still reaches as it dies away', min: 100, max: 15000, step: 50, shown: (v) => hzOf(v) },
  { key: 'amount', name: 'Amount', hint: 'how much of every sound goes into the room', min: 0, max: 3, step: 0.05, shown: (v) => `${Math.round(v * 100)}%` },
]
const USES: { use: Use; name: string }[] = [{ use: 'game', name: "The game's room" }, { use: 'tune', name: "The tune's room" }]
const hzOf = (f: number) => (f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} kHz`)
const same = (a: Room | null, b: Room | null) => !!a && !!b && DIALS.every((d) => a[d.key] === b[d.key])
const fine = (t: unknown): t is Tune => {
  const x = t as Tune | null
  return !!x && Array.isArray(x.bands) && !!x.thinner && Array.isArray(x.sounds) && x.sounds.every((s) => typeof s.name === 'string' && !!s.game && !!s.tone && !!s.tone.band)
}
const placingOf = (loop: Loop, use: Use): Placing => ({
  ...(typeof loop.pan === 'number' ? { pan: loop.pan } : {}),
  ...(loop.send ? { send: use === 'tune' ? { space: 'tune', gain: loop.send.amount, post: true } : { space: loop.send.kind, gain: gameTap(loop), post: false } } : {}),
})

const SIDES: { side: Side; name: string }[] = [{ side: 'game', name: 'The game, live' }, { side: 'strudel', name: 'One Strudel tune' }]
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`
const hz = (f: number) => (f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} kHz`)
const url = (file: string) => `./__bench/groove/${file}`
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

function App() {
  const [tune, setTune] = useState<Tune | null>(null)
  const [error, setError] = useState('')
  const [band, setBand] = useState('full')
  const [side, setSide] = useState<Side>('game')
  const [playing, setPlaying] = useState(false)
  const [off, setOff] = useState<string[]>([])
  const [alone, setAlone] = useState<string | null>(null)
  const [, setTick] = useState(0)
  const [stale, setStale] = useState(false)
  const [use, setUse] = useState<Use>('game')
  const [room, setRoom] = useState<Room | null>(null)
  const [kept, setKept] = useState<{ room: Room; use: Use } | null>(null)
  const [heard, setHeard] = useState('')
  const [keeping, setKeeping] = useState('')
  const asked = useRef(0)

  useEffect(() => {
    fetch('./__bench/groove/tune.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`)))).then((t: unknown) => (fine(t) ? setTune(t) : setStale(true))).catch((e: Error) => setError(e.message))
    fetch('./__bench/groove-room').then((r) => r.json()).then((k: { room: Room; use: Use }) => { setKept(k); setRoom(k.room); setUse(k.use) }).catch(() => {})
    for (const kind of ['room', 'hall'] as const) setSpace(kind, bufferOf(impulse(kind, sampleRate()), sampleRate()))
    return () => stop()
  }, [])

  useEffect(() => {
    if (!room) return
    const asking = ++asked.current, t0 = performance.now()
    setHeard('making the room')
    const timer = setTimeout(() => {
      fetch('./__bench/groove-room/hear', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room }) })
        .then((r) => (r.ok ? r.arrayBuffer() : r.json().then((j: { error?: string }) => Promise.reject(new Error(j.error ?? `${r.status}`)))))
        .then(decode)
        .then((buf) => {
          if (asking !== asked.current) return
          setSpace('tune', buf)
          setHeard(`in ${Math.round(performance.now() - t0)} ms`)
        })
        .catch((e: Error) => asking === asked.current && setHeard(`the room did not render: ${e.message}`))
    }, 120)
    return () => clearTimeout(timer)
  }, [room])
  useEffect(() => listen(() => setTick((t) => t + 1)), [])

  const here = (s: Sound) => !!s.game[band]
  const audible = (s: Sound) => here(s) && (alone ? alone === s.part : !off.includes(s.part))
  const loopsOf = (s: Sound) => LOOPS.filter((l) => l.sound === s.name)
  const loopUrl = (l: Loop) => `.${loopFile('groove', l.name)}`
  const filesOf = (s: Sound, which: Side): string[] => (!s.game[band] ? [] : which === 'game' ? [url(s.game[band]!)] : loopsOf(s).filter((l) => (l.sizes as string[]).includes(band)).map(loopUrl))

  useEffect(() => {
    if (!tune) return
    for (const s of tune.sounds) {
      const gain = audible(s) ? (side === 'game' ? 10 ** (s.volume / 20) : 1) : 0
      setLayer(s.part, side === 'game' && s.game[band] ? url(s.game[band]!) : null, gain)
      for (const l of loopsOf(s)) setLayer(`${s.part}:${l.name}`, side === 'strudel' && (l.sizes as string[]).includes(band) && s.game[band] ? loopUrl(l) : null, gain, placingOf(l, use))
    }
    const now = tune.sounds.flatMap((s) => [...filesOf(s, 'game'), ...filesOf(s, 'strudel')])
    ahead([...now, ...LOOPS.map(loopUrl), ...tune.sounds.flatMap((s) => Object.values(s.game).flatMap((f) => (f ? [url(f)] : [])))], now)
  }, [tune, band, side, off, alone, use])

  const keep = () => {
    if (!room) return
    setKeeping('keeping')
    fetch('./__bench/groove-room/keep', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room, use }) })
      .then((r) => r.json().then((j: { error?: string }) => (r.ok ? j : Promise.reject(new Error(j.error ?? `${r.status}`)))))
      .then(() => { setKept({ room, use }); setKeeping('kept') })
      .catch((e: Error) => setKeeping(`not kept: ${e.message}`))
  }

  const toggle = () => {
    if (!tune) return
    if (isRunning()) { stop(); setPlaying(false); return }
    play(tune.loopMs / 1000)
    setPlaying(true)
  }
  const flipSound = (s: Sound, solo: boolean) => {
    if (solo) return setAlone((a) => (a === s.part ? null : s.part))
    setAlone(null)
    setOff((o) => (o.includes(s.part) ? o.filter((k) => k !== s.part) : [...o, s.part]))
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e: KeyboardEvent) => {
    if (!tune || e.metaKey || e.ctrlKey || e.altKey) return
    const at = tune.bands.findIndex((b) => b.name === band)
    const digit = /^Digit([1-9])$/.exec(e.code)
    const go = (fn: () => void) => { e.preventDefault(); fn() }
    if (digit) { const s = tune.sounds[Number(digit[1]) - 1]; if (s && here(s)) go(() => flipSound(s, e.shiftKey)) }
    else if (e.key === ' ') go(toggle)
    else if (e.key === 'x' || e.key === 'X') go(() => setSide((v) => (v === 'game' ? 'strudel' : 'game')))
    else if (e.key === '[' || e.key === ']') go(() => { const b = tune.bands[at + (e.key === '[' ? -1 : 1)]; if (b) setBand(b.name) })
    else if (e.key === 'a' || e.key === 'A') go(() => { setAlone(null); setOff([]) })
    else if (e.key === 'Escape') go(() => { stop(); setPlaying(false) })
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  if (error) return <p class="shaper__empty">The groove's recordings did not load ({error}). Make them with npm run groove -- render --set .qa/sound/tones/groove.</p>
  if (stale) return <p class="shaper__empty">The recordings in .qa/sound/groove are from an older version of this page. Make them again with npm run groove -- render --set .qa/sound/tones/groove.</p>
  if (!tune) return <p class="shaper__empty">Loading the groove</p>
  const loading = playing && tune.sounds.some((s) => audible(s) && (side === 'game' ? [s.part] : loopsOf(s).filter((l) => (l.sizes as string[]).includes(band)).map((l) => `${s.part}:${l.name}`)).some((name) => layerOf(name).playing !== layerOf(name).wanted))
  const changed = !!kept && (kept.use !== use || !same(kept.room, room))
  const thinner = tune.thinner[band] ?? []

  return (
    <div class={`shaper groove${playing ? ' is-playing' : ''}`}>
      <header class="shaper__top">
        <h1 class="shaper__title">Groove in Strudel</h1>
        <span class="shaper__set"><span>{tune.bars} bars of the groove, as the game plays it and as one Strudel tune</span></span>
      </header>
      <div class="shaper__deck" role="toolbar" aria-label="transport">
        <button class={`btn btn--major ${playing ? 'btn--ghost' : 'btn--primary'} shaper__play`} onClick={toggle}>{playing ? 'Stop' : 'Play'}<span class="key">Space</span></button>
        <span class="shaper__tunes" role="radiogroup" aria-label="band size">
          <span class="key shaper__tunes-key">[</span>
          {tune.bands.map((b) => <button key={b.name} role="radio" aria-checked={band === b.name} class={`shaper__tune${band === b.name ? ' is-on' : ''}`} onClick={() => setBand(b.name)}>{b.name}</button>)}
          <span class="key shaper__tunes-key">]</span>
        </span>
        <span class="shaper__tunes groove__sides" role="radiogroup" aria-label="which groove plays">
          {SIDES.map((x) => <button key={x.side} role="radio" aria-checked={side === x.side} class={`shaper__tune${side === x.side ? ' is-on' : ''}`} onClick={() => setSide(x.side)}>{x.name}</button>)}
          <span class="key shaper__tunes-key">X</span>
        </span>
        <Position loop={tune.loopMs / 1000} bars={tune.bars} on={playing} />
        {loading && <span class="shaper__hint" role="status">loading</span>}
        <div class="shaper__voices" role="group" aria-label="sounds of the groove">
          {tune.sounds.map((s, i) => {
            const on = audible(s)
            return (
              <button key={s.part} type="button" class={`shaper__voice${on ? ' is-on' : ''}${!here(s) ? ' is-absent' : ''}${alone === s.part ? ' is-alone' : ''}`}
                aria-pressed={on} disabled={!here(s)} title={here(s) ? `${s.name}: ${on ? 'on' : 'off'}; shift-click to hear it alone` : `the ${s.name} does not play at the ${band} size`}
                onClick={(e) => flipSound(s, e.shiftKey)}>
                <span class="shaper__voice-name">{s.name}</span>
                {here(s) ? <span class="key">{i + 1}</span> : <span class="shaper__voice-absent">not at {band}</span>}
              </button>
            )
          })}
          <button class="btn btn--ghost shaper__all" disabled={!alone && !off.length} onClick={() => { setAlone(null); setOff([]) }}>All<span class="key">A</span></button>
          <span class="shaper__hint shaper__voices-hint"><span class="key">⇧</span> with a number: that sound alone</span>
        </div>
      </div>
      <main class="groove__main">
        <p class="groove__lede">Both play the same notes at every band size: the {tune.bars} bars the old sequencer made for this groove, with its swing. <b>The game, live</b> is that sequencer placing each note as it played. <b>One Strudel tune</b> is the same notes written as one Strudel piece, a layer per sound and band size, each rendered to its own loop, as the game now plays it. Flip between them with <span class="key">X</span> while it plays; the bar carries on.</p>
        <section class="groove__room" aria-label="the room">
          <header class="groove__room-head">
            <h2 class="groove__room-title">Room</h2>
            <span class="shaper__tunes" role="radiogroup" aria-label="which room the tune plays in">
              {USES.map((x) => <button key={x.use} role="radio" aria-checked={use === x.use} class={`shaper__tune${use === x.use ? ' is-on' : ''}`} onClick={() => setUse(x.use)}>{x.name}</button>)}
            </span>
            <span class="groove__room-said" role="status">{use === 'tune' ? `heard ${heard}` : 'the room the game has always had'}</span>
          </header>
          <p class="groove__room-note">One room for every sound of the tune; each sound sends its own share into it. The game keeps its own room until you keep the tune's.</p>
          <div class={`groove__dials${use === 'tune' ? '' : ' is-idle'}`}>
            {room && DIALS.map((d) => (
              <label key={d.key} class="groove__dial" title={d.hint}>
                <span class="groove__dial-name">{d.name}</span>
                <input type="range" min={d.min} max={d.max} step={d.step} value={room[d.key]} disabled={use !== 'tune'} onInput={(e) => setRoom({ ...room, [d.key]: Number(e.currentTarget.value) })} />
                <span class="readout groove__dial-value">{d.shown(room[d.key])}</span>
              </label>
            ))}
          </div>
          <div class="groove__room-acts">
            <button class="btn btn--primary" disabled={!changed || keeping === 'keeping'} onClick={keep}>{use === 'tune' ? "Keep this room for the game" : "Keep the game's room"}</button>
            <button class="btn btn--ghost" disabled={!changed} onClick={() => { if (kept) { setRoom(kept.room); setUse(kept.use) } }}>Back to what is kept</button>
            <span class="shaper__hint">{keeping === 'kept' && !changed ? `kept: the game plays ${kept?.use === 'tune' ? "the tune's room" : "its own room"}` : keeping === 'keeping' ? 'keeping' : keeping.startsWith('not') ? keeping : kept ? `the game plays ${kept.use === 'tune' ? "the tune's room" : 'its own room'}` : ''}</span>
          </div>
        </section>
        <p class="groove__lede">Strudel plays each sound dry; the room is added as the game adds it. A sound reads <b>matches the game's</b> only when every note is within 1 dB of the game's and every third of an octave within 2 dB; otherwise it says where it differs.</p>
        {band !== 'full' && thinner.length > 0 && <p class="groove__note">At the {band} size the {list(thinner)} play fewer notes than at the full band, in the tune as in the game.</p>}
        <ol class="groove__sounds">
          {tune.sounds.map((s) => {
            return (
              <li key={s.part} class={`groove__sound${here(s) ? '' : ' is-absent'}`}>
                <span class="groove__name">{s.name}</span>
                <span class="groove__heard">{s.heard}{s.volume ? `, volume ${s.volume > 0 ? '+' : ''}${s.volume} dB` : ''}</span>
                <span class={`groove__level${s.tone.same ? '' : ' is-off'}`}>{use === 'tune' ? "compared in the game's room, not this one" : s.tone.same ? "matches the game's" : <>not the same: {Math.abs(s.tone.note.gap) > 1 ? <>a note <span class="readout">{signed(s.tone.note.gap)} dB</span>, </> : null}{s.tone.band.gap > 0 ? 'more' : 'less'} around <span class="readout">{hz(s.tone.band.hz)}</span> (<span class="readout">{signed(s.tone.band.gap)} dB</span>)</>}</span>
                <span class="groove__bands">plays at {tune.bands.filter((b) => s.game[b.name]).map((b) => b.name).join(', ')}</span>
              </li>
            )
          })}
        </ol>
      </main>
    </div>
  )
}

render(<App />, document.getElementById('app')!)
