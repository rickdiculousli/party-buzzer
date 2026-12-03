import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Lane, Patch, Said, Take, TuneSet, Voiced } from '../../tools/qa/tones/set.ts'
import { VOLUME_MAX, VOLUME_MIN, decibels, gainOf } from '../../tools/qa/tones/volume.ts'
import { CUE, SYNTH, cueRecipe, cuesOf, groupsOf, isSynth, scaledLayers, stemsHeard, synthHeard, type Sounding } from '../../tools/qa/tones/cue.ts'
import { LOOPS, type Loop, type Size } from '../band/groove.ts'
import { CHARTS, bandFile, isLoops, type Chart } from '../band/charts.ts'
import { HEARD_ON, RECIPES, filesOf, span } from '../cues.ts'
import { playRecipe, primed, setSurfaceGain, unlock } from '../sound.ts'
import type { Recipe } from '../synth.ts'
import { ahead, isRunning, layerOf, listen, play, playNote, setLayer, stop } from './mixer.ts'
import { Position } from './deck.tsx'
import { RoomPanel, placingOf, useRoom } from './room.tsx'
import { AddRow, Card, Shape, Strip, VOLUME_KEY_DB, Volume, Waiting, clock, keepOffOf, offOf, post, seconds, since, url, useWide, type Heard, type Loaded } from './shaper.tsx'

type Tuned = TuneSet & { id: string }
type Focus = { part: string; row: string; version: string }
type Spot = { part: Voiced; row: Lane }
type V = Take | Patch
type Panel = '' | 'room' | 'keep'

const SIZES: Size[] = ['quiet', 'bass', 'drums', 'full']
const KEPT_WORDS = { at: 'as kept', over: 'not kept yet', back: 'To what is kept', hear: 'Hear what is kept', hearing: 'Hearing what is kept', title: 'every sound as the game plays it now, kept versions at kept volumes, while this is on' }

const ready = (v: V) => !v.making
const versionsOf = (row: Lane): V[] => row.versions
const currentOf = (row: Lane): V => versionsOf(row).find((v) => v.id === row.current) ?? row.versions[0]
const pickOf = (part: Voiced) => part.rows.find((r) => r.key === part.current) ?? part.rows[0]
const versionOf = (row: Lane, id: string) => versionsOf(row).find((v) => v.id === id)
const isPatch = (v: V): v is Patch => 'layers' in v
const keptOf = (part: Voiced): { row: Lane; v: V } | null => {
  const row = part.rows.find((r) => r.key === part.kept?.row), v = row && versionOf(row, part.kept!.version)
  return row && v ? { row, v } : null
}
const keyOf = (part: string, row: string) => `${part}/${row}`
const madeBy = (row: Lane, v: V) => v.from === null && /old game/.test(row.name) ? 'the old game' : v.from === null && (row.key === 'game' || isSynth(row)) ? 'the game' : row.chat?.some((c) => c.who === 'shaper' && (c.version === v.id || c.made?.includes(v.id))) ? 'shaper' : 'by hand'
const onceOf = (tune: string) => { const c = (CHARTS as Record<string, Chart>)[tune]; return !!c && !isLoops(c) }
const loopsOf = (part: Voiced) => LOOPS.filter((l) => l.sound === part.sound)
const playsAt = (part: Voiced, size: Size) => loopsOf(part).some((l) => l.sizes.includes(size))
const shown = (ms: number) => `${(ms / 1000).toFixed(2)} s`
const PHONE_GAIN = 0.5
const KINDS: Record<string, string> = { sine: 'sine', noise: 'noise', square: 'square', sawtooth: 'saw', triangle: 'triangle' }
const kindsOf = (r: Recipe) => {
  const n = new Map<string, number>()
  for (const l of r) { const k = KINDS[String(l.source)] ?? String(l.source); n.set(k, (n.get(k) ?? 0) + 1) }
  const parts = [...n].map(([k, c]) => (c === 1 ? `a ${k}` : `${c} ${k}s`))
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? ''
}
const axisOf = (part: Voiced) => Math.max(200, ...part.rows.flatMap((r) => versionsOf(r).filter(ready).map((v) => v.spanMs)))
const layerName = (part: Voiced, l: Loop) => `${part.part}:${l.name}`
const what = (part: Voiced) => (part.hits ? 'hit' : 'note')
const lastMade = (part: Voiced) => part.rows.flatMap(versionsOf).filter((v) => v.madeIn).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]?.madeIn
const rowWords = (row: Lane) => (isSynth(row) ? kindsOf((currentOf(row) as Patch).layers) : row.sound)

function changesOf(set: Tuned, volumeOf: (p: Voiced) => number, cue = 0): { name: string; from: string; to: string }[] {
  return [...set.parts.flatMap((part) => {
    const k = keptOf(part), row = pickOf(part), v = currentOf(row), vol = volumeOf(part), was = part.kept?.volume ?? 0
    if (!ready(v)) return []
    const moved = !k || k.row !== row || k.v.id !== v.id
    if (!moved && vol === was) return []
    const name = (r: Lane, t: V) => `${r.name} v${t.id} “${t.label}”`
    return [{ name: part.sound, from: `${k ? name(k.row, k.v) : 'none'}${vol !== was ? `, volume ${decibels(was)}` : ''}`, to: `${moved ? name(row, v) : 'same version'}${vol !== was ? `, volume ${decibels(vol)}` : ''}` }]
  }), ...(cue ? [{ name: 'whole cue', from: 'volume 0 dB', to: `volume ${decibels(cue)}` }] : [])]
}

function TuneTalk({ spot, focused, draft, error, now, once, onDraft, onSend, onPick, onCurrent, onNote, onFlip, talkRef }: {
  spot: Spot; focused: V; draft: string; error: string; now: number; once: { ms: number } | null
  onDraft: (t: string) => void; onSend: () => void; onPick: (id: string) => void; onCurrent: () => void; onNote: () => void; onFlip: () => void; talkRef: { current: HTMLTextAreaElement | null }
}) {
  const base = currentOf(spot.row)
  const isBase = base.id === focused.id
  const picked = isBase && pickOf(spot.part) === spot.row
  const list = useRef<HTMLDivElement>(null)
  const chat: Said[] = spot.row.chat ?? []
  useLayoutEffect(() => { list.current?.scrollTo({ top: chat.length ? list.current.scrollHeight : 0 }) }, [chat.length, !!spot.row.pending, spot.row.key, spot.part.part])
  const axis = axisOf(spot.part)
  return (
    <aside class="shaper__talk" aria-label={`shaping ${spot.row.name}`}>
      <header class="shaper__talk-head">
        <span class="shaper__talk-row">the {spot.part.sound} · {spot.row.name}</span>
        <h2 class="shaper__talk-title"><button type="button" class="shaper__talk-about" title="what this version is" onClick={() => list.current?.scrollTo({ top: 0, behavior: 'smooth' })}><span class="shaper__vid">v{focused.id}</span> {focused.label}</button></h2>
        <div class="shaper__acts">
          {focused.making ? <span class="shaper__hint">being made</span> : picked ? <span class="chip chip--won">picked</span> : <button class="btn btn--go" onClick={onCurrent}>{isBase ? 'Pick' : 'Make current'}<span class="key">↵</span></button>}
          {!focused.making && <button class="btn btn--ghost" onClick={onNote}>Note<span class="key">N</span></button>}
          {spot.row.versions.length > 1 && <button class="btn btn--ghost" onClick={onFlip}>{isBase ? 'Flip back' : `Flip with v${base.id}`}<span class="key">X</span></button>}
        </div>
      </header>
      <div class="shaper__thread" ref={list}>
        <section class="shaper__about" aria-label="what this version is">
          <p class="shaper__how">{focused.how}</p>
          <p class="shaper__meta">{madeBy(spot.row, focused)}{focused.from ? `, from v${focused.from}` : ''}, {clock(focused.at)}{(focused.madeIn ?? 0) >= 1 ? `, made in ${Math.round(focused.madeIn!)} s` : ''}</p>
          {isPatch(focused)
            ? <p class="shaper__meta shaper__voice-line">{focused.layers.length} {focused.layers.length === 1 ? 'layer' : 'layers'}: {kindsOf(focused.layers)}</p>
            : <p class="shaper__meta shaper__voice-line"><code>{focused.voice}</code></p>}
          {!focused.making && (isPatch(focused)
            ? <p class="shaper__meta shaper__rings">Heard alone, it rings <span class="readout readout--ms">{seconds(focused.ringMs)}</span> before it turns faint.</p>
            : once
            ? <p class="shaper__meta shaper__rings">Heard alone, its lines ring <span class="readout readout--ms">{seconds(focused.ringMs)}</span> before they turn faint{(focused.lengthMs ?? 0) > once.ms ? <>, and it sounds <span class="readout readout--ms">{seconds((focused.lengthMs ?? 0) - once.ms)}</span> past the cue's end, which a keep adds to the cue</> : ', inside the cue'}.</p>
            : <p class="shaper__meta shaper__rings">The tune holds each {what(spot.part)} <span class="readout readout--ms">{seconds(spot.part.heldMs)}</span>; heard alone this version rings <span class="readout readout--ms">{seconds(focused.ringMs)}</span> before it turns faint.</p>)}
          {!focused.making && <Shape points={focused.shape} span={focused.spanMs / axis} axisMs={axis} big />}
        </section>
        <ol class="shaper__chat">
          {!chat.length && isSynth(spot.row) && <li class="shaper__said is-hint">Say what you hear or what you want, in plain words: “a longer ring”, “softer”, “a gentler start”. The shaper makes a new version of the game's synth from the one you are hearing, levelled to it, and it slides into the strip; say it sits too quiet or too loud and it moves the volume instead. For a sound a synth cannot make, like a real bell or a wooden knock, it names instruments to add in the box under the lane. Ask a question and it answers here without making one.</li>}
          {!chat.length && !isSynth(spot.row) && <li class="shaper__said is-hint">Say what you hear or what you want, in plain words: {once ? '“a longer ring”, “brighter”, “a little room”' : '“add an echo on the beat”, “a clack on top”, “warmer”'}. The shaper makes a new version from the one you are hearing, levelled note by note to the others, and it slides into the strip; say it sits too quiet or too loud and it moves the volume instead. Ask a question and it answers here without making one.</li>}
          {chat.map((c, i) => (
            <li key={i} class={`shaper__said is-${c.who}`}>
              <span class="shaper__said-who">{c.who === 'you' ? `you, on v${c.version}` : 'shaper'} <span class="shaper__at">{clock(c.at)}</span></span>
              <span class="shaper__said-text">{c.text}</span>
              {c.who === 'shaper' && c.version && versionOf(spot.row, c.version) && <button class="btn btn--ghost shaper__made" onClick={() => onPick(c.version!)}>made v{c.version} →</button>}
            </li>
          ))}
          {spot.row.pending && <li class="shaper__said is-working" role="status">The shaper is on your words, <span class="readout readout--ms">{since(spot.row.pending.since, now)}</span>. Keep listening: a new version lands in the strip, an answer to a question lands here.</li>}
        </ol>
      </div>
      <form class="shaper__say" onSubmit={(e) => { e.preventDefault(); onSend() }}>
        <label class="shaper__say-label" for="say">Your words shape <b>v{focused.id}, the one you are hearing</b></label>
        <textarea id="say" ref={talkRef} class="input shaper__say-in" rows={2} maxLength={2000} placeholder={isSynth(spot.row) ? 'a longer ring, softer. Or ask: could it sound like a bell?' : once ? 'a longer ring, brighter. Or ask: more room, or a softer start?' : spot.part.hits ? 'a clack on top, tighter. Or ask: damp it, or more room?' : 'an echo on the beat, warmer. Or ask: more room, or a softer start?'} value={draft}
          onInput={(e) => onDraft((e.target as HTMLTextAreaElement).value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSend() } }} />
        <div class="shaper__say-foot">
          {error ? <span class="shaper__error">{error}</span> : <span class="shaper__hint"><span class="key">T</span> to type, <span class="key">↵</span> sends, <span class="key">Esc</span> back to keys</span>}
          <button class="btn btn--primary" disabled={!draft.trim()}>Send</button>
        </div>
      </form>
    </aside>
  )
}

export function TuneApp({ sets, set: any, seen, reload, poll, choose, patch, cue, index }: Loaded) {
  const set = any as Tuned
  const id = set.id
  const band = onceOf(set.tune) ? set.tune : null
  const once = !!set.cues || !!band
  const file = band ? bandFile(band) : null
  const heardIn = useMemo(() => (once ? groupsOf(RECIPES as Record<string, Recipe>, set.cues ?? cuesOf(RECIPES as Record<string, Recipe>, file!).flat()) : []), [set.tune, set.cues?.join()])
  const [inCue, setInCue] = useState(() => Math.max(0, heardIn.findIndex((g) => !!cue && g.includes(cue))))
  const recipe = heardIn.length ? (RECIPES as Record<string, Recipe>)[heardIn[inCue][0]] : []
  const stopCue = useRef<() => void>(() => {})
  const cueTimer = useRef(0)
  const [runs, setRuns] = useState(0)
  const [size, setSize] = useState<Size>('full')
  const [focus, setFocus] = useState<Focus | null>(null)
  const [playing, setPlaying] = useState(false)
  const [off, setOff] = useState<string[]>(() => offOf(id))
  const [alone, setAlone] = useState<string | null>(null)
  const [, setTick] = useState(0)
  const startNext = useRef(false)
  const [noting, setNoting] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [sounds, setSounds] = useState<{ pitched: string[]; unpitched: string[] }>({ pitched: [], unpitched: [] })
  const [panel, setPanel] = useState<Panel>(() => (any.kind === 'tune' && any.keeping ? 'keep' : ''))
  const [held, setHeld] = useState<Record<string, number>>({})
  const [keptMix, setKeptMix] = useState(false)
  const [volumeError, setVolumeError] = useState('')
  const [asked, setAsked] = useState<{ at: string; error: string } | null>(null)
  const volumes = useRef<Promise<unknown>>(Promise.resolve())
  const [now, setNow] = useState(Date.now())
  const [heard, setHeard] = useState<Set<string>>(new Set())
  const last = useRef<Record<string, string>>({})
  const talkRef = useRef<HTMLTextAreaElement | null>(null)
  const wide = useWide()
  const room = useRoom()

  useEffect(() => {
    fetch('./__bench/sounds').then((r) => r.json()).then((j: { pitched?: string[]; unpitched?: string[] }) => { if (j.pitched && j.unpitched) setSounds({ pitched: j.pitched, unpitched: j.unpitched }) }).catch(() => {})
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => { clearInterval(clockTimer); stop() }
  }, [])
  useEffect(() => listen(() => setTick((t) => t + 1)), [])
  const keepOff = (next: string[]) => { setOff(next); keepOffOf(id, next) }

  const spots = useMemo<Spot[]>(() => set.parts.flatMap((part) => part.rows.map((row) => ({ part, row }))), [set])
  useEffect(() => {
    setFocus((f) => {
      if (f && spots.some((s) => s.part.part === f.part && s.row.key === f.row)) return f
      const part = set.parts[0]
      if (!part) return null
      const row = pickOf(part)
      return { part: part.part, row: row.key, version: currentOf(row).id }
    })
  }, [set])

  const at = focus ? spots.findIndex((s) => s.part.part === focus.part && s.row.key === focus.row) : -1
  const spot = at >= 0 ? spots[at] : null
  const focused = spot ? versionOf(spot.row, focus!.version) ?? currentOf(spot.row) : null

  const volumeOf = (part: Voiced) => (keptMix ? part.kept?.volume ?? 0 : held[`${id}/${part.part}`] ?? part.volume ?? 0)
  const cueVolume = keptMix ? 0 : held[`${id}/${CUE}`] ?? set.volume ?? 0
  const soundingOf = (part: Voiced): { row: Lane; v: V } => {
    if (keptMix) { const k = keptOf(part); if (k) return k }
    if (spot && focused && spot.part.part === part.part && ready(focused)) return { row: spot.row, v: focused }
    const row = pickOf(part), v = currentOf(row), k = keptOf(part)
    return ready(v) || !k ? { row, v } : k
  }
  const fileOf = (v: Take, l: Loop, s: Size = size) => (l.sizes.includes(s) && v.files[l.name] ? url(id, v.files[l.name]) : null)
  const audible = (part: { part: string }) => (alone ? alone === part.part : !off.includes(part.part))
  const wholeCue = { part: CUE }

  const turn = (part: { part: string }, db: number) => {
    const next = Math.min(VOLUME_MAX, Math.max(VOLUME_MIN, db)), k = `${id}/${part.part}`
    if (keptMix || next === (part.part === CUE ? cueVolume : volumeOf(part as Voiced))) return
    setHeld((h) => ({ ...h, [k]: next }))
    volumes.current = volumes.current.then(async () => {
      const r = await post('./__bench/tone/volume', { set: id, part: part.part, volume: next })
      setVolumeError(r.error ? `the volume was not saved: ${r.error}` : '')
      await reload()
      setHeld((h) => { if (h[k] !== next) return h; const { [k]: _, ...rest } = h; return rest })
    })
  }

  const heardNow = (p: Voiced): Sounding => (audible(p) ? { ...soundingOf(p), volume: volumeOf(p) } : null)
  const playedRecipe = () => cueRecipe(recipe, file, stemsHeard(set, heardNow, (f) => url(id, f)), synthHeard(set, recipe, file, heardNow, (f) => url(id, f)))
  const cueMs = once ? Math.max(set.loopMs, ...set.parts.filter((p) => p.part !== SYNTH).map((p) => { const v = soundingOf(p).v; return isPatch(v) ? 0 : v.lengthMs ?? 0 })) : 0
  const [playedMs, setPlayedMs] = useState(0)
  const playOnce = async () => {
    stopCue.current()
    clearTimeout(cueTimer.current)
    const r = playedRecipe()
    setPlayedMs(span(r))
    setPlaying(true)
    setRuns((n) => n + 1)
    setNoting('')
    unlock()
    await primed(filesOf(r))
    setSurfaceGain((HEARD_ON[heardIn[inCue][0]] === 'phone' ? PHONE_GAIN : 1) * gainOf(cueVolume))
    stopCue.current = playRecipe(r)
    setSurfaceGain(1)
    cueTimer.current = window.setTimeout(() => setPlaying(false), span(r))
  }
  const stopOnce = () => { stopCue.current(); clearTimeout(cueTimer.current); setPlaying(false) }
  useEffect(() => () => { stopCue.current(); clearTimeout(cueTimer.current) }, [])

  const layered = useRef<string[]>([])
  useEffect(() => {
    if (once) {
      if (startNext.current) { startNext.current = false; void playOnce() }
      return
    }
    const names: string[] = []
    for (const part of set.parts) {
      const v = soundingOf(part).v as Take
      for (const l of loopsOf(part)) {
        const name = layerName(part, l)
        names.push(name)
        setLayer(name, fileOf(v, l), audible(part) ? gainOf(volumeOf(part)) : 0, placingOf(l, room.use, !v.stereo?.includes(l.name)))
      }
    }
    for (const n of layered.current) if (!names.includes(n)) setLayer(n, null)
    layered.current = names
    if (startNext.current) {
      startNext.current = false
      play(set.loopMs / 1000)
      setPlaying(true)
    }
  }, [set, size, focus, off, alone, held, keptMix, room.use])

  useEffect(() => {
    if (!spot || !focused || once) return
    const files = (row: Lane, s: Size = size) => versionsOf(row).filter(ready).flatMap((v) => loopsOf(spot.part).flatMap((l) => fileOf(v as Take, l, s) ?? []))
    const sounding = set.parts.flatMap((p) => loopsOf(p).flatMap((l) => fileOf(soundingOf(p).v as Take, l) ?? []))
    const mine = files(spot.row)
    const near = [spots[at - 1], spots[at + 1]].filter((s) => s && s.part === spot.part).flatMap((s) => files(s.row))
    const everything = spots.flatMap((s) => (s.part === spot.part ? files(s.row) : []))
    const otherSizes = SIZES.filter((s) => s !== size).flatMap((s) => set.parts.flatMap((p) => loopsOf(p).flatMap((l) => fileOf(soundingOf(p).v as Take, l, s) ?? [])))
    ahead([...sounding, ...mine, ...near, ...everything, ...otherSizes], [...sounding, ...mine, ...near])
  }, [set, size, focus])

  const openPart = spot?.part.part
  const shownPart = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!openPart) return
    if (shownPart.current !== undefined && shownPart.current !== openPart) document.querySelector(`[data-lane="${openPart}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    shownPart.current = openPart
  }, [openPart])

  const heardOf = (s: Spot) => (v: V): Heard => {
    if (!playing) return noting === `${s.part.part}/${s.row.key}/${v.id}` ? 'sounding' : ''
    const now = soundingOf(s.part)
    if (now.row !== s.row || now.v !== v) return ''
    if (once) return audible(s.part) ? 'sounding' : ''
    const here = loopsOf(s.part).filter((l) => fileOf(v as Take, l))
    if (!here.length) return ''
    return here.every((l) => layerOf(layerName(s.part, l)).playing === fileOf(v as Take, l)) ? 'sounding' : 'loading'
  }

  const toggle = () => {
    if (once) { if (playing) stopOnce(); else void playOnce(); return }
    if (isRunning()) { stop(); setPlaying(false); return }
    play(set.loopMs / 1000)
    setPlaying(true)
    setNoting('')
  }
  const note = (s: Spot, v: V) => {
    if (!ready(v) || (!isPatch(v) && !v.note)) return
    if (once) stopOnce()
    setPlaying(false)
    const k = `${s.part.part}/${s.row.key}/${v.id}`, done = () => setNoting((n) => (n === k ? '' : n))
    setNoting(k)
    if (!isPatch(v)) return playNote(url(id, v.note), 0, 30, gainOf(volumeOf(s.part)), done)
    unlock()
    const r = scaledLayers(v.layers, gainOf(volumeOf(s.part)))
    setSurfaceGain(HEARD_ON[heardIn[inCue]?.[0]] === 'phone' ? PHONE_GAIN : 1)
    stopCue.current = playRecipe(r)
    setSurfaceGain(1)
    cueTimer.current = window.setTimeout(done, span(r))
  }
  const pick = (s: Spot, v: V, start = true) => {
    last.current[keyOf(s.part.part, s.row.key)] = v.id
    setFocus({ part: s.part.part, row: s.row.key, version: v.id })
    setHeard((h) => new Set(h).add(`${id}/${s.part.part}/${s.row.key}/${v.id}`))
    if (start && ready(v) && (once || !isRunning())) { startNext.current = true; setNoting('') }
  }
  const makeCurrent = async (s: Spot, v: V) => {
    if (!ready(v)) return
    patch(id, (x) => ({ ...(x as Tuned), parts: (x as Tuned).parts.map((p) => p.part !== s.part.part ? p : { ...p, current: s.row.key, rows: p.rows.map((r) => r.key !== s.row.key ? r : { ...r, current: v.id }) }) }))
    const r = await post('./__bench/tone/current', { set: id, part: s.part.part, row: s.row.key, version: v.id })
    if (r.error) setErrors((e) => ({ ...e, [keyOf(s.part.part, s.row.key)]: `could not pick it: ${r.error}` }))
    void reload()
  }
  const flip = (s: Spot, v: V) => {
    const base = currentOf(s.row), k = keyOf(s.part.part, s.row.key)
    if (v.id !== base.id) { last.current[`${k}:flip`] = v.id; pick(s, base) }
    else { const back = versionOf(s.row, last.current[`${k}:flip`] ?? ''); if (back) pick(s, back) }
  }
  const openLane = (part: Voiced) => {
    const row = pickOf(part)
    pick({ part, row }, versionOf(row, last.current[keyOf(part.part, row.key)] ?? '') ?? currentOf(row), false)
  }
  const flipSound = (part: { part: string }, solo: boolean) => {
    if (solo) return setAlone((a) => (a === part.part ? null : part.part))
    setAlone(null)
    keepOff(off.includes(part.part) ? off.filter((k) => k !== part.part) : [...off, part.part])
  }
  const everySound = () => { setAlone(null); keepOff([]) }
  const sending = useRef(false)
  const send = async (s: Spot, v: V) => {
    if (sending.current) return
    const k = keyOf(s.part.part, s.row.key), text = (drafts[k] ?? '').trim()
    if (!text) return
    sending.current = true
    const r = await post('./__bench/tone/say', { set: id, part: s.part.part, row: s.row.key, version: v.id, text }).finally(() => { sending.current = false })
    if (r.error !== undefined) return setErrors((e) => ({ ...e, [k]: r.error! }))
    setDrafts((d) => ({ ...d, [k]: '' }))
    setErrors((e) => ({ ...e, [k]: '' }))
    talkRef.current?.blur()
    await poll()
    document.querySelector('.shaper__row.is-on .shaper__strip')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  const keep = async () => {
    const at = new Date().toISOString()
    setAsked({ at, error: '' })
    await volumes.current
    const r = post('./__bench/tone/keep', { set: id })
    window.setTimeout(() => void poll(), 1500)
    const done = await r
    if (done.error && !/did not answer/.test(done.error)) setAsked({ at, error: done.error })
    await poll()
  }
  const back = async () => {
    const r = await post('./__bench/tone/back', { set: id })
    setAsked(r.error ? { at: new Date().toISOString(), error: `not back: ${r.error}` } : null)
    setHeld({})
    await reload()
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const typing = (e.target as HTMLElement).closest('input, textarea, select')
    if (typing) { if (e.key === 'Escape') (e.target as HTMLElement).blur(); return }
    if (!spot || !focused) return
    const step = SIZES.indexOf(size)
    if ((e.key === '[' || e.key === ']') && once) { e.preventDefault(); const n = inCue + (e.key === '[' ? -1 : 1); if (heardIn[n]) setInCue(n); return }
    if (e.key === '[' || e.key === ']') { e.preventDefault(); const s = SIZES[step + (e.key === '[' ? -1 : 1)]; if (s) setSize(s); return }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); turn(spot.part, volumeOf(spot.part) - VOLUME_KEY_DB); return }
    if (e.key === '=' || e.key === '+') { e.preventDefault(); turn(spot.part, volumeOf(spot.part) + VOLUME_KEY_DB); return }
    if (e.code === 'Digit0') { e.preventDefault(); turn(spot.part, spot.part.kept?.volume ?? 0); return }
    const digit = /^Digit([1-9])$/.exec(e.code)
    if (digit) {
      e.preventDefault()
      const n = Number(digit[1]) - 1, part = set.parts[n]
      if (part && (once || playsAt(part, size))) flipSound(part, e.shiftKey)
      return
    }
    const vs = versionsOf(spot.row), i = vs.indexOf(focused)
    const go = (fn: () => void) => { e.preventDefault(); fn() }
    if (e.key === ' ') go(toggle)
    else if (e.key === 'ArrowLeft') go(() => vs[i - 1] && pick(spot, vs[i - 1]))
    else if (e.key === 'ArrowRight') go(() => vs[i + 1] && pick(spot, vs[i + 1]))
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') go(() => {
      const next = spots[at + (e.key === 'ArrowUp' ? -1 : 1)]
      if (!next) return
      const remembered = versionOf(next.row, last.current[keyOf(next.part.part, next.row.key)] ?? '')
      pick(next, remembered ?? currentOf(next.row))
    })
    else if (e.key === 'Enter') go(() => void makeCurrent(spot, focused))
    else if (e.key === 'x' || e.key === 'X') go(() => flip(spot, focused))
    else if (e.key === 's' || e.key === 'S') go(() => setAlone((a) => (a === spot.part.part ? null : spot.part.part)))
    else if (e.key === 'a' || e.key === 'A') go(everySound)
    else if (e.key === 'n' || e.key === 'N') go(() => note(spot, focused))
    else if (e.key === 't' || e.key === 'T') go(() => talkRef.current?.focus())
    else if (e.key === 'g' || e.key === 'G') go(() => setKeptMix((g) => !g))
    else if (e.key === 'Escape') go(() => { if (once) stopOnce(); stop(); setPlaying(false); setNoting('') })
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  if (!spot || !focused) return <p class="shaper__empty">This tune set has no sounds yet.</p>

  const keeping = set.keeping ? set.keeping.since : asked && !asked.error && !(set.keptSaid && set.keptSaid.at > asked.at) ? asked.at : ''
  const keptSaid = asked?.error ? asked.error : set.keptSaid && (!asked || set.keptSaid.at > asked.at) ? set.keptSaid.text : ''

  const fresh = (s: Spot) => (v: V) => { const k = `${id}/${s.part.part}/${s.row.key}/${v.id}`; return ready(v) && !seen.has(k) && !heard.has(k) }
  const k = keyOf(spot.part.part, spot.row.key)
  const pendingCue = held[`${id}/${CUE}`] ?? set.volume ?? 0
  const changes = changesOf(set, (p) => held[`${id}/${p.part}`] ?? p.volume ?? 0, pendingCue)
  const anyMoved = set.parts.some((p) => (held[`${id}/${p.part}`] ?? p.volume ?? 0) !== (p.kept?.volume ?? 0)) || changes.length > 0
  const talk = (
    <TuneTalk spot={spot} focused={focused} draft={drafts[k] ?? ''} error={errors[k] ?? ''} now={now} talkRef={talkRef} once={once ? { ms: set.loopMs } : null}
      onDraft={(t) => setDrafts((d) => ({ ...d, [k]: t }))} onSend={() => void send(spot, focused)}
      onPick={(vid) => { const v = versionOf(spot.row, vid); if (v) pick(spot, v) }}
      onCurrent={() => void makeCurrent(spot, focused)} onNote={() => note(spot, focused)} onFlip={() => flip(spot, focused)} />
  )

  return (
    <div class={`shaper${playing ? ' is-playing' : ''}${alone ? ' is-solo' : ''}${keptMix ? ' is-game-mix' : ''}`}>
      <header class="shaper__top">
        <h1 class="shaper__title">Tone shaper</h1>
        <span class="shaper__set">
          {index}
          {band
            ? <span>the <b>{band}</b> chart, played once{(CHARTS as Record<string, Chart>)[band].channels === 1 ? <>, <b>mono</b>: a wide effect folds to the middle</> : ''}</span>
            : once
            ? <span>the <b>{set.name}</b> cue, made by the game's synth</span>
            : <span>the <b>{set.name}</b> as one Strudel tune, <span class="readout">{set.bars}</span> bars</span>}
        </span>
        {!once && <a class="btn btn--ghost" href="./groove.html">Groove</a>}
        {!once && <button class="btn btn--ghost" aria-expanded={panel === 'room'} onClick={() => setPanel((p) => (p === 'room' ? '' : 'room'))}>Room</button>}
        <button class={`btn ${changes.length ? 'btn--primary' : 'btn--ghost'}`} aria-expanded={panel === 'keep'} onClick={() => setPanel((p) => (p === 'keep' ? '' : 'keep'))}>{keeping ? 'Keeping for the game…' : `Keep for the game${changes.length ? ` · ${changes.length}` : ''}`}</button>
      </header>
      {panel === 'room' && <div class="shaper__panel"><RoomPanel r={room} note="One room for every sound of the tune; each sound sends its own share into it, on top of any room or echo a version has in its own voice. The game keeps its own room until you keep the tune's." /></div>}
      {panel === 'keep' && (
        <section class="shaper__panel shaper__keep" aria-label="keep for the game">
          {changes.length ? (
            <ul class="shaper__changes">
              {changes.map((c) => <li key={c.name}><b>the {c.name}</b> <span class="shaper__change-from">{c.from}</span> → <span class="shaper__change-to">{c.to}</span></li>)}
            </ul>
          ) : <p class="shaper__hint">The game plays every pick and volume shown here.</p>}
          {once && changes.length > 0 && <p class="shaper__hint">The page plays the whole cue's volume as the keep writes it. The keep then turns each cue as a whole back to the loudness the game has it at{pendingCue ? `, ${decibels(pendingCue)} from there` : ''}: a pick that sounds louder here than the game keeps its balance against the other sounds, not that difference.</p>}
          <div class="room__acts">
            <button class="btn btn--primary" disabled={!changes.length || !!keeping} onClick={() => void keep()}>Keep for the game</button>
            <button class="btn btn--ghost" disabled={!changes.length || !!keeping} onClick={() => void back()}>Back to what is kept</button>
            <span class="shaper__hint shaper__kept-said" role="status">{keeping ? <>{once ? "writing the cue, rendering what changed and holding each cue's loudness" : 'writing the tune and rendering the loops that changed'}, <span class="readout readout--ms">{since(keeping, now)}</span></> : keptSaid}</span>
          </div>
        </section>
      )}
      <div class="shaper__deck" role="toolbar" aria-label="transport">
        <button class={`btn btn--major ${playing ? 'btn--ghost' : 'btn--primary'} shaper__play`} onClick={toggle}>{playing ? 'Stop' : once ? 'Play once' : 'Play'}<span class="key">Space</span></button>
        {once ? (
          heardIn.length > 1 ? (
            <span class="shaper__tunes" role="radiogroup" aria-label="heard in">
              <span class="shaper__tunes-word">heard in</span>
              <span class="key shaper__tunes-key">[</span>
              {heardIn.map((g, i) => <button key={g[0]} role="radio" aria-checked={inCue === i} class={`shaper__tune${inCue === i ? ' is-on' : ''}`} onClick={() => setInCue(i)}>{g.join(' · ')}</button>)}
              <span class="key shaper__tunes-key">]</span>
            </span>
          ) : <span class="shaper__heard">heard in <b>{heardIn[0]?.join(' · ') ?? 'no cue'}</b></span>
        ) : (
          <span class="shaper__tunes" role="radiogroup" aria-label="band size">
            <span class="key shaper__tunes-key">[</span>
            {SIZES.map((s) => <button key={s} role="radio" aria-checked={size === s} class={`shaper__tune${size === s ? ' is-on' : ''}`} onClick={() => setSize(s)}>{s}</button>)}
            <span class="key shaper__tunes-key">]</span>
          </span>
        )}
        {once
          ? <span class="shaper__where shaper__cue-length" aria-label="how long the cue runs">
              <span class="readout readout--ms">{shown(cueMs)}</span>
              <span class="shaper__cue-bar">{playing && <i key={runs} style={{ animationDuration: `${playedMs}ms` }} />}</span>
              <span class="shaper__hint">{cueMs > set.loopMs ? `${shown(cueMs - set.loopMs)} past its end of ${shown(set.loopMs)}, which a keep adds` : 'as the game plays it'}</span>
            </span>
          : <Position loop={set.loopMs / 1000} bars={set.bars} on={playing} />}
        <span class="shaper__keys"><span class="key">←</span><span class="key">→</span> versions <span class="key">↑</span><span class="key">↓</span> instruments <span class="key">-</span><span class="key">=</span> volume</span>
        <div class="shaper__voices" role="group" aria-label="sounds of the tune">
          {set.parts.map((part, i) => {
            const here = once || playsAt(part, size), on = here && audible(part), db = volumeOf(part)
            return (
              <span key={part.part} class={`shaper__voice-pair${part === spot.part ? ' is-open' : ''}`}>
                <button type="button" class={`shaper__voice${on ? ' is-on' : ''}${!here ? ' is-absent' : ''}${alone === part.part ? ' is-alone' : ''}${part === spot.part ? ' is-shaping' : ''}`}
                  aria-pressed={on} disabled={!here} title={here ? `${part.sound}: ${on ? 'on' : 'off'}${db ? `, volume ${decibels(db)}` : ''}; shift-click to hear it alone` : `the ${part.sound} does not play at the ${size} size`}
                  onClick={(e) => flipSound(part, e.shiftKey)}>
                  <span class="shaper__voice-name">{part.sound}</span>
                  {db !== 0 && <span class="readout shaper__voice-volume">{db > 0 ? '+' : ''}{db}</span>}
                  {here ? <span class="key">{i + 1}</span> : <span class="shaper__voice-absent">not at {size}</span>}
                </button>
                <button type="button" class="shaper__voice-open" aria-label={`shape the ${part.sound}`} title={`shape the ${part.sound}`} disabled={part === spot.part} onClick={() => openLane(part)} />
              </span>
            )
          })}
          <button class={`btn ${alone ? 'btn--primary' : 'btn--ghost'} shaper__solo`} aria-pressed={alone === spot.part.part} onClick={() => setAlone((a) => (a === spot.part.part ? null : spot.part.part))} title={`the ${spot.part.sound} alone, and back`}>{alone ? `${set.parts.find((p) => p.part === alone)?.sound ?? alone} alone` : 'Solo'}<span class="key">S</span></button>
          <button class="btn btn--ghost shaper__all" disabled={!alone && !off.length} onClick={everySound}>All<span class="key">A</span></button>
          <span class="shaper__hint shaper__voices-hint"><span class="key">⇧</span> with a number: that sound alone</span>
        </div>
      </div>
      <main class="shaper__main">
        <div class="shaper__lanes">
          <nav class="shaper__index" aria-label="the sounds you can shape">
            {set.parts.map((part) => {
              const row = pickOf(part), base = currentOf(row), open = spot.part === part, k = keptOf(part)
              const making = part.rows.reduce((n, r) => n + r.versions.filter((v) => v.making).length, 0)
              return (
                <button key={part.part} type="button" class={`shaper__fold${open ? ' is-open' : ''}`} aria-current={open} onClick={() => { if (!open) openLane(part) }}>
                  <span class="shaper__fold-title">the {part.sound}</span>
                  {volumeOf(part) !== 0 && <span class="readout shaper__fold-volume">volume {decibels(volumeOf(part))}</span>}
                  <span class="shaper__fold-pick">picked: <b>{row.name} v{base.id}</b> {base.label}{k && (k.row !== row || k.v !== base) ? ' · not kept yet' : ''}</span>
                  <span class="shaper__fold-count">{part.rows.length} {part.rows.length === 1 ? 'instrument' : 'instruments'} · {part.rows.reduce((n, r) => n + r.versions.length, 0)} {part.rows.reduce((n, r) => n + r.versions.length, 0) === 1 ? 'version' : 'versions'}{making ? ` · ${making} being made` : ''}{part.rows.some((r) => r.pending) ? ' · the shaper is working' : ''}</span>
                  <span class="shaper__fold-open">{open ? 'open below' : 'shape'}</span>
                </button>
              )
            })}
            {once && (
              <div class="shaper__fold shaper__fold--cue" role="group" aria-label="the whole cue">
                <span class="shaper__fold-title">the whole cue</span>
                <span class="shaper__fold-pick">every sound together, {VOLUME_MIN} to +{VOLUME_MAX} dB; a keep writes it as the cue's trim</span>
                <Volume name="whole cue" db={cueVolume} base={0} words={KEPT_WORDS} bypassed={keptMix} anyMoved={anyMoved} error={volumeError}
                  onTurn={(db) => turn(wholeCue, db)} onCompare={() => setKeptMix((g) => !g)} />
              </div>
            )}
          </nav>
          {[spot.part].map((part) => {
            const tuned = soundingOf(part), row0 = pickOf(part), base = currentOf(row0), took = lastMade(part)
            const state = heardOf({ part, row: tuned.row })(tuned.v)
            return (
              <section key={part.part} class="shaper__lane is-lit" data-lane={part.part} aria-label={`the ${part.sound}`}>
                <header class="shaper__lane-head">
                  <h2 class="shaper__lane-title">the {part.sound}</h2>
                  <span class="shaper__lane-pick">picked: <b>{row0.name} v{base.id}</b> {base.label}</span>
                  <Volume name={part.sound} db={volumeOf(part)} base={part.kept?.volume ?? 0} words={KEPT_WORDS} bypassed={keptMix} anyMoved={anyMoved} error={volumeError}
                    onTurn={(db) => turn(part, db)} onCompare={() => setKeptMix((g) => !g)} />
                  {tuned.v !== base && !keptMix && (
                    <span class={`shaper__previewing${state === 'loading' ? ' is-loading' : ''}`} role="status">
                      {playing ? (state === 'loading' ? 'loading the preview of ' : 'previewing ') : 'chosen, not picked: '}
                      <b>{tuned.row === row0 ? '' : `${tuned.row.name} `}v{tuned.v.id}</b> {tuned.v.label}
                      <span class="shaper__previewing-keys"><span class="key">↵</span> {tuned.row === row0 ? 'pick' : 'make current'} <span class="key">X</span> flip with {tuned.row === row0 ? '' : `${tuned.row.name} `}v{currentOf(tuned.row).id}</span>
                    </span>
                  )}
                  <span class="shaper__lane-note">{part.part === SYNTH ? `every version levelled to the game's synth, an instrument ${what(part)} by ${what(part)}` : `every ${what(part)} of every version levelled note by note to the kept ${part.sound}`}; volume sits on top{(took ?? 0) >= 1 ? `; the last new version took ${Math.round(took!)} s to make` : ''}{once || playsAt(part, size) ? '' : `; it does not play at the ${size} size`}</span>
                </header>
                {part.rows.map((row) => {
                  const s = { part, row }, on = spot.row === row, mine = focus?.part === part.part && focus.row === row.key
                  const k0 = keptOf(part)
                  return (
                    <div key={row.key} class={`shaper__row${on ? ' is-on' : ''}`}>
                      <button class="shaper__row-name" onClick={() => pick(s, versionOf(row, last.current[keyOf(part.part, row.key)] ?? '') ?? currentOf(row), false)}>
                        <b>{row.name}</b>
                        <span>{rowWords(row)}{row.versions.length > 1 ? ` · ${row.versions.length} versions` : ''}</span>
                        {pickOf(part) === row && <span class="shaper__tag">picked</span>}
                      </button>
                      <Strip count={row.versions.length + (row.pending ? 1 : 0)} currentId={currentOf(row).id} focusId={mine ? focus!.version : null}>
                        {versionsOf(row).map((v) => v.making
                          ? <Waiting key={v.id} title={`v${v.id}`} by={madeBy(row, v)} label={v.label} now={now} word="being made" />
                          : <Card key={v.id} c={{ id: v.id, label: v.label, how: v.how, from: v.from, by: madeBy(row, v), shape: v.shape, span: v.spanMs / axisOf(part), axisMs: axisOf(part), ring: seconds(v.ringMs), current: currentOf(row) === v, chosen: currentOf(row) === v && pickOf(part) === row, chosenWord: 'picked', kept: k0?.v === v }}
                              focus={mine && focus!.version === v.id} heard={heardOf(s)(v)} fresh={fresh(s)(v)} onPick={() => pick(s, v)} onCurrent={() => void makeCurrent(s, v)} />)}
                        {row.pending && <Waiting title="…" by="shaper" label={`on your words, from v${row.pending.about}`} at={row.pending.since} now={now} word="working" />}
                      </Strip>
                      {on && !wide && talk}
                    </div>
                  )
                })}
                <AddRow set={id} part={part.part} name={part.sound} pitched={!part.hits} sounds={part.hits ? sounds.unpitched : sounds.pitched} waiting={set.parts.some((x) => (x !== part && !!x.adding) || x.rows.some((y) => y.pending))} adding={part.adding} added={part.added} now={now} onAdded={() => void reload()} />
              </section>
            )
          })}
        </div>
        {wide && talk}
      </main>
    </div>
  )
}
