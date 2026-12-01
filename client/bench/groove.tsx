import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ahead, isRunning, layerOf, listen, play, setLayer, stop } from './mixer.ts'
import { Position } from './deck.tsx'

type Sound = { part: string; name: string; heard: string; volume: number; strudel: string; game: Record<string, string | null>; tone: { same: boolean; note: { gap: number }; band: { hz: number; gap: number } } }
type Tune = { ref: string; bars: number; loopMs: number; bands: { name: string; intensity: number }[]; thinner: Record<string, string[]>; sounds: Sound[] }
type Side = 'game' | 'strudel'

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

  useEffect(() => {
    fetch('./__bench/groove/tune.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`)))).then(setTune).catch((e: Error) => setError(e.message))
    return () => stop()
  }, [])
  useEffect(() => listen(() => setTick((t) => t + 1)), [])

  const here = (s: Sound) => !!s.game[band]
  const audible = (s: Sound) => here(s) && (alone ? alone === s.part : !off.includes(s.part))
  const fileOf = (s: Sound, which: Side) => (!s.game[band] ? null : which === 'game' ? s.game[band] : s.strudel)

  useEffect(() => {
    if (!tune) return
    for (const s of tune.sounds) {
      const file = fileOf(s, side)
      setLayer(s.part, file && url(file), audible(s) ? (side === 'game' ? 10 ** (s.volume / 20) : 1) : 0)
    }
    const now = tune.sounds.flatMap((s) => [fileOf(s, 'game'), fileOf(s, 'strudel')].flatMap((f) => (f ? [url(f)] : [])))
    ahead([...now, ...tune.sounds.flatMap((s) => [s.strudel, ...Object.values(s.game)].flatMap((f) => (f ? [url(f)] : [])))], now)
  }, [tune, band, side, off, alone])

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
  if (!tune) return <p class="shaper__empty">Loading the groove</p>
  const loading = playing && tune.sounds.some((s) => { const f = fileOf(s, side); return f && audible(s) && layerOf(s.part).playing !== url(f) })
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
        <p class="groove__lede">Both play the same notes: the {tune.bars} bars the game's sequencer makes for this groove at the full band, with its swing. <b>The game, live</b> places each note as it plays, as the game does today. <b>One Strudel tune</b> is the same notes written as one Strudel piece, a layer per sound. Each sound is rendered ahead of time to its own loop, so sounds still come in and out freely: the toggles above switch each loop while it plays. Flip between them with <span class="key">X</span> while it plays; the bar carries on.</p>
        <p class="groove__lede">Strudel plays each sound dry, and the game's own room is added to it as the game adds it. A sound reads <b>matches the game's</b> only when every note is within 1 dB of the game's and every third of an octave within 2 dB; otherwise it says where it differs.</p>
        {band !== 'full' && thinner.length > 0 && <p class="groove__note">At the {band} size the game thins out the {list(thinner)}. The Strudel tune is written for the full band, so it plays the full band's notes in every sound that plays here.</p>}
        <ol class="groove__sounds">
          {tune.sounds.map((s) => {
            return (
              <li key={s.part} class={`groove__sound${here(s) ? '' : ' is-absent'}`}>
                <span class="groove__name">{s.name}</span>
                <span class="groove__heard">{s.heard}{s.volume ? `, volume ${s.volume > 0 ? '+' : ''}${s.volume} dB` : ''}</span>
                <span class={`groove__level${s.tone.same ? '' : ' is-off'}`}>{s.tone.same ? "matches the game's" : <>not the same: {Math.abs(s.tone.note.gap) > 1 ? <>a note <span class="readout">{signed(s.tone.note.gap)} dB</span>, </> : null}{s.tone.band.gap > 0 ? 'more' : 'less'} around <span class="readout">{hz(s.tone.band.hz)}</span> (<span class="readout">{signed(s.tone.band.gap)} dB</span>)</>}</span>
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
