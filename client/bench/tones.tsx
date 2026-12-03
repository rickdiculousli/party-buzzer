import { render } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Part, Row, Said, ToneSet, TuneSet, Version } from '../../tools/qa/tones/set.ts'
import { spriteChart } from '../../tools/qa/tones/chart.ts'
import { VOLUME_MAX, VOLUME_MIN, decibels, gainOf } from '../../tools/qa/tones/volume.ts'
import { ahead, isRunning, layerOf, listen, play, playNote, reset, setLayer, stop } from './mixer.ts'
import { Position } from './deck.tsx'
import { AddRow, Card, Shape, isTune, Strip, VOLUME_KEY_DB, Volume, Waiting, chosenSet, clock, keepOffOf, keepSet, offOf, post, seconds, since, url, useWide, type Heard, type Loaded, type Shaping } from './shaper.tsx'
import { TuneApp } from './tune.tsx'
import { SoundIndex } from './sounds.tsx'

type Sheet = ToneSet & { id: string }
type Focus = { part: string; row: string; version: string }
type Spot = { part: Part; row: Row }
type Voice = { key: string; name: string; layer: string; shaped: boolean; stems: Record<string, string | null> }

function voicesOf(set: ToneSet): Voice[] {
  const shaped = set.parts.filter((p) => p.rows.length)
  const band = set.band ?? []
  return [
    ...shaped.map((p) => { const b = band.find((x) => x.part === p.part); return { key: p.part, name: b?.name ?? p.part, layer: p.part, shaped: true, stems: b?.stems ?? Object.fromEntries(set.tunes.map((t) => [t.name, 'yes'])) } }),
    ...band.filter((b) => !shaped.some((p) => p.part === b.part)).map((b) => ({ key: b.part, name: b.name, layer: `band:${b.part}`, shaped: false, stems: b.stems })),
  ]
}

const currentOf = (row: Row) => row.versions.find((v) => v.id === row.current) ?? row.versions[0]
const pickOf = (part: Part) => part.rows.find((r) => r.key === part.current) ?? part.rows[0]
const versionOf = (row: Row, id: string) => row.versions.find((v) => v.id === id)
const keyOf = (part: string, row: string) => `${part}/${row}`
const madeBy = (row: Row, v: Version) => row.key === 'game' && v.from === null ? 'the game' : row.chat?.some((c) => c.who === 'shaper' && (c.version === v.id || c.made?.includes(v.id))) ? 'shaper' : 'by hand'

const windowOf = (part: Part, v: Version) => v.slotMs ?? part.slotMs
const holdOf = (part: Part, v: Version) => v.hold ?? part.hold
const axisOf = (part: Part) => Math.max(part.slotMs, ...part.rows.flatMap((r) => r.versions.map((v) => windowOf(part, v))))
const RING_DB = -40
const soundName = (set: ToneSet, part: Part) => set.band?.find((b) => b.part === part.part)?.name ?? part.part

function ringOf(part: Part, v: Version): number {
  const last = v.shape.findLastIndex((db) => db > RING_DB)
  return ((last + 1) / v.shape.length) * windowOf(part, v)
}

const GAME_WORDS = { at: "the game's mix", over: "over the game's mix", back: "To the game's", hear: "Hear the game's mix", hearing: "Hearing the game's mix", title: "every sound at the game's volume while this is on" }

function SheetCard({ spot, v, focus, heard, fresh, onPick, onCurrent }: { spot: Spot; v: Version; focus: boolean; heard: Heard; fresh: boolean; onPick: () => void; onCurrent: () => void }) {
  const current = currentOf(spot.row) === v
  return <Card c={{ id: v.id, label: v.label, how: v.how, from: v.from, by: madeBy(spot.row, v), shape: v.shape, span: windowOf(spot.part, v) / axisOf(spot.part), axisMs: axisOf(spot.part), ring: v.shape.length ? seconds(ringOf(spot.part, v)) : undefined, current, chosen: current && pickOf(spot.part) === spot.row, chosenWord: 'in tune' }} focus={focus} heard={heard} fresh={fresh} onPick={onPick} onCurrent={onCurrent} />
}

function SheetStrip({ spot, focus, heardOf, fresh, now, onPick, onCurrent }: { spot: Spot; focus: Focus | null; heardOf: (v: Version) => Heard; fresh: (v: Version) => boolean; now: number; onPick: (v: Version) => void; onCurrent: (v: Version) => void }) {
  const mine = focus?.part === spot.part.part && focus.row === spot.row.key
  return (
    <Strip count={spot.row.versions.length + (spot.row.pending ? 1 : 0)} currentId={currentOf(spot.row).id} focusId={mine ? focus!.version : null}>
      {spot.row.versions.map((v) => (
        <SheetCard key={v.id} spot={spot} v={v} focus={mine && focus!.version === v.id} heard={heardOf(v)} fresh={fresh(v)} onPick={() => onPick(v)} onCurrent={() => onCurrent(v)} />
      ))}
      {spot.row.pending && <Waiting title="…" by="shaper" label={`on your words, from v${spot.row.pending.about}`} at={spot.row.pending.since} now={now} word="working" />}
    </Strip>
  )
}

function Talk({ set, spot, focused, draft, error, now, onDraft, onSend, onPick, onCurrent, onNote, onFlip, talkRef }: {
  set: Sheet; spot: Spot; focused: Version; draft: string; error: string; now: number
  onDraft: (t: string) => void; onSend: () => void; onPick: (id: string) => void; onCurrent: () => void; onNote: () => void; onFlip: () => void; talkRef: { current: HTMLTextAreaElement | null }
}) {
  const base = currentOf(spot.row)
  const isBase = base.id === focused.id
  const inTune = isBase && pickOf(spot.part) === spot.row
  const list = useRef<HTMLDivElement>(null)
  const chat: Said[] = spot.row.chat ?? []
  useLayoutEffect(() => { list.current?.scrollTo({ top: chat.length ? list.current.scrollHeight : 0 }) }, [chat.length, !!spot.row.pending, spot.row.key, spot.part.part])
  const shapeable = !!focused.voice
  return (
    <aside class="shaper__talk" aria-label={`shaping ${spot.row.name}`}>
      <header class="shaper__talk-head">
        <span class="shaper__talk-row">{spot.part.about || spot.part.part} · {spot.row.name}</span>
        <h2 class="shaper__talk-title"><button type="button" class="shaper__talk-about" title="what this version is" onClick={() => list.current?.scrollTo({ top: 0, behavior: 'smooth' })}><span class="shaper__vid">v{focused.id}</span> {focused.label}</button></h2>
        <div class="shaper__acts">
          {inTune ? <span class="chip chip--won">current, in the tune</span> : <button class="btn btn--go" onClick={onCurrent}>{isBase ? 'Put in the tune' : 'Make current'}<span class="key">↵</span></button>}
          {focused.sprite ? <button class="btn btn--ghost" onClick={onNote}>Note<span class="key">N</span></button> : <span class="shaper__hint">no single note: the game synthesizes it as the music plays</span>}
          {spot.row.versions.length > 1 && <button class="btn btn--ghost" onClick={onFlip}>{isBase ? 'Flip back' : `Flip with v${base.id}`}<span class="key">X</span></button>}
        </div>
      </header>
      <div class="shaper__thread" ref={list}>
      <section class="shaper__about" aria-label="what this version is">
        <p class="shaper__how">{focused.how}</p>
        <p class="shaper__meta">{madeBy(spot.row, focused)}{focused.from ? `, from v${focused.from}` : ''}, {clock(focused.at)}</p>
        {spot.part.synth ? <p class="shaper__meta shaper__rings">Each {typeof spot.part.note === 'number' ? 'note' : 'hit'} is held as long as the music holds it, up to <span class="readout readout--ms">{seconds(spot.part.hold)}</span>, and let go over <span class="readout readout--ms">{seconds(spot.part.synth.release)}</span>{focused.sprite ? <>; the sheet gives each <span class="readout readout--ms">{seconds(windowOf(spot.part, focused))}</span> of room</> : null}.</p> : <p class="shaper__meta shaper__rings">Each {typeof spot.part.note === 'number' ? 'note' : 'hit'} is held <span class="readout readout--ms">{seconds(holdOf(spot.part, focused))}</span>, rings <span class="readout readout--ms">{seconds(ringOf(spot.part, focused))}</span> before it turns faint, and has <span class="readout readout--ms">{seconds(windowOf(spot.part, focused))}</span> of room in the sheet.</p>}
        <Shape points={focused.shape} span={windowOf(spot.part, focused) / axisOf(spot.part)} axisMs={axisOf(spot.part)} big />
      </section>
      <ol class="shaper__chat">
        {!chat.length && shapeable && <li class="shaper__said is-hint">Say what you hear or what you want, in plain words. The shaper makes the next version of {spot.row.name} from the one you are hearing and it slides into the strip; say it sits too quiet or too loud in the tune and it moves the volume instead. Ask a question and it answers here without making one, so you can talk an approach through first.</li>}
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
      {shapeable ? (
        <form class="shaper__say" onSubmit={(e) => { e.preventDefault(); onSend() }}>
          <label class="shaper__say-label" for="say">Your words shape <b>v{focused.id}, the one you are hearing</b></label>
          <textarea id="say" ref={talkRef} class="input shaper__say-in" rows={2} maxLength={2000} placeholder={typeof spot.part.note !== 'number' ? 'tighter, less boom. Or ask: damp it, or cut the lows?' : spot.part.synth ? 'warmer, softer start. Or ask: darker, or let it fade sooner?' : 'rounder, less knock. Or ask: softer mallet, or a lower cut?'} value={draft}
            onInput={(e) => onDraft((e.target as HTMLTextAreaElement).value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSend() } }} />
          <div class="shaper__say-foot">
            {error ? <span class="shaper__error">{error}</span> : <span class="shaper__hint"><span class="key">T</span> to type, <span class="key">↵</span> sends, <span class="key">Esc</span> back to keys</span>}
            <button class="btn btn--primary" disabled={!draft.trim()}>Send</button>
          </div>
        </form>
      ) : <p class="shaper__hint shaper__unshaped">{spot.part.synth ? 'The game synthesizes this row, so there is nothing here to shape. Pick an instrument below it to shape, or add one.' : 'This version has no Strudel voice, so it cannot be shaped.'}</p>}
    </aside>
  )
}


function handover(set: Sheet): string {
  return [`tone set ${set.id}: the ${set.bed} bed at ${set.ref}`, ...set.parts.filter((p) => p.rows.length).map((p) => {
    const row = pickOf(p), v = currentOf(row), at = `sprite .qa/sound/tones/${set.id}/${v.sprite}`
    const chart = () => `chart ${spriteChart(row.notes, holdOf(p, v), windowOf(p, v), `${v.voice}${v.gains ? `.gain("<${v.gains.join(' ')}>")` : ''}`, row.control ?? 'note').trim().replace(/\n+/g, ' ')}${v.gains ? '' : ' (gains not recorded: level each slot to the sprite)'}`
    if (p.synth && !v.sprite) return `${p.part}: the game's own synthesizer, as client/music.ts plays it at ${set.ref}; nothing to adopt`
    if (p.synth) return `${p.part}: the game synthesizes this part today, so adopting this pick means a new voice "${p.voice}" in client/band/charts.ts (slots ${p.slots.join(' ')}, slotMs ${windowOf(p, v)}) and client/music.ts playing each ${p.part} note as that voice's slot for its ${typeof p.note === 'number' ? 'pitch' : 'hit'}, held as long as the game holds the note and let go over ${p.synth.release} ms, at the note's own gain times ${v.lineGain ?? 1}, with its own pan and room. Pick: ${row.name}, v${v.id} "${v.label}"; ${chart()}; ${at}`
    if (row.key === 'game' && v.from === null) return `${p.part} (${p.voice}, slots ${p.slots.join(' ')}): ${row.name}, v${v.id} "${v.label}"; the game's own chart, client/band/${p.voice}.strudel at ${set.ref}`
    return `${p.part} (${p.voice}, slots ${p.slots.join(' ')}): ${row.name}, v${v.id} "${v.label}"; held ${holdOf(p, v)} ms, window ${windowOf(p, v)} ms (slotMs); ${chart()}; ${at}`
  }), ...set.parts.filter((p) => p.rows.length && p.volume).map((p) => `${p.part} volume: ${decibels(p.volume!)}, a factor of ${gainOf(p.volume!).toFixed(3)} on the ${soundName(set, p)} part's gain in the bed's music (client/music.ts on the beds branch), not in its voice's chart`)].join('\n')
}

function SheetApp({ sets, set, seen, reload, poll, choose, patch, index }: Omit<Loaded, 'set'> & { set: Sheet }) {
  const id = set.id
  const [tune, setTune] = useState('')
  const [focus, setFocus] = useState<Focus | null>(null)
  const [playing, setPlaying] = useState(false)
  const [off, setOff] = useState<string[]>([])
  const [alone, setAlone] = useState<string | null>(null)
  const [, setTick] = useState(0)
  const startNext = useRef(false)
  const [noting, setNoting] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [sounds, setSounds] = useState<{ pitched: string[]; unpitched: string[] }>({ pitched: [], unpitched: [] })
  const [showHand, setShowHand] = useState(false)
  const [held, setHeld] = useState<Record<string, number>>({})
  const [gameMix, setGameMix] = useState(false)
  const [volumeError, setVolumeError] = useState('')
  const volumes = useRef<Promise<unknown>>(Promise.resolve())
  const [now, setNow] = useState(Date.now())
  const [heard, setHeard] = useState<Set<string>>(new Set())
  const last = useRef<Record<string, string>>({})
  const talkRef = useRef<HTMLTextAreaElement | null>(null)
  const wide = useWide()

  useEffect(() => {
    fetch('./__bench/sounds').then((r) => r.json()).then((j: { pitched?: string[]; unpitched?: string[] }) => { if (j.pitched && j.unpitched) setSounds({ pitched: j.pitched, unpitched: j.unpitched }) }).catch(() => {})
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => { clearInterval(clockTimer); stop() }
  }, [])

  useEffect(() => listen(() => setTick((t) => t + 1)), [])
  useEffect(() => { setOff(id ? offOf(id) : []); setAlone(null) }, [id])
  const keepOff = (next: string[]) => {
    setOff(next)
    keepOffOf(id, next)
  }

  const voices = useMemo(() => (set ? voicesOf(set) : []), [set])
  const [deck, setDeck] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!deck) return
    const fit = () => document.documentElement.style.setProperty('--deck-now', `${deck.offsetHeight}px`)
    fit()
    const seen = new ResizeObserver(fit)
    seen.observe(deck)
    return () => seen.disconnect()
  }, [deck])
  const spots = useMemo<Spot[]>(() => (set?.parts ?? []).filter((p) => p.rows.length).flatMap((part) => part.rows.map((row) => ({ part, row }))), [set])

  useEffect(() => {
    if (!set) return
    setTune((t) => (set.tunes.some((x) => x.name === t) ? t : set.tunes.at(-1)!.name))
    setFocus((f) => {
      if (f && spots.some((s) => s.part.part === f.part && s.row.key === f.row)) return f
      const part = set.parts.find((p) => p.rows.length)
      if (!part) return null
      const row = pickOf(part)
      return { part: part.part, row: row.key, version: currentOf(row).id }
    })
  }, [set])

  const at = focus ? spots.findIndex((s) => s.part.part === focus.part && s.row.key === focus.row) : -1
  const spot = at >= 0 ? spots[at] : null
  const focused = spot ? versionOf(spot.row, focus!.version) ?? currentOf(spot.row) : null

  const soundingOf = (part: Part): { row: Row; v: Version } => {
    if (spot && focused && spot.part.part === part.part) return { row: spot.row, v: focused }
    const row = pickOf(part)
    return { row, v: currentOf(row) }
  }

  const urlOf = (voice: Voice, t: string): string | null => {
    if (!set || !voice.stems[t]) return null
    if (!voice.shaped) return url(set.id, voice.stems[t]!)
    const part = set.parts.find((p) => p.part === voice.key)!
    return url(set.id, soundingOf(part).v.stems[t])
  }
  const audible = (voice: Voice) => (alone ? alone === voice.key : !off.includes(voice.key))
  const volumeOf = (part: Part) => (set ? held[`${set.id}/${part.part}`] : undefined) ?? part.volume ?? 0
  const gainOfVoice = (voice: Voice) => { const part = !gameMix && voice.shaped ? set?.parts.find((p) => p.part === voice.key) : undefined; return part ? gainOf(volumeOf(part)) : 1 }
  const turn = (part: Part, db: number) => {
    if (!set) return
    const next = Math.min(VOLUME_MAX, Math.max(VOLUME_MIN, db)), k = `${set.id}/${part.part}`, setId = set.id
    if (next === volumeOf(part)) return
    setHeld((h) => ({ ...h, [k]: next }))
    volumes.current = volumes.current.then(async () => {
      const r = await post('./__bench/tone/volume', { set: setId, part: part.part, volume: next })
      setVolumeError(r.error ? `the volume was not saved: ${r.error}` : '')
      await reload()
      setHeld((h) => { if (h[k] !== next) return h; const { [k]: _, ...rest } = h; return rest })
    })
  }

  const layered = useRef<string[]>([])
  useEffect(() => {
    if (!set || !tune) return
    const names = voices.map((v) => v.layer)
    for (const n of layered.current) if (!names.includes(n)) setLayer(n, null)
    layered.current = names
    for (const v of voices) setLayer(v.layer, urlOf(v, tune), audible(v) ? gainOfVoice(v) : 0)
    if (startNext.current) {
      startNext.current = false
      play(set.loopMs / 1000)
      setPlaying(true)
    }
  }, [set, tune, focus, off, alone, held, gameMix])

  useEffect(() => {
    if (!set || !spot || !focused || !tune) return
    const stems = (row: Row, t = tune) => row.versions.flatMap((v) => (v.stems[t] ? [url(set.id, v.stems[t])] : []))
    const near = [spots[at - 1], spots[at + 1]].filter(Boolean).flatMap((s) => stems(s.row))
    const sounding = voices.flatMap((v) => urlOf(v, tune) ?? [])
    const mine = stems(spot.row)
    const everything = spots.flatMap((s) => stems(s.row))
    const otherTunes = set.tunes.filter((t) => t.name !== tune).flatMap((t) => [...voices.flatMap((v) => urlOf(v, t.name) ?? []), ...stems(spot.row, t.name)])
    ahead([...sounding, ...mine, ...near, ...everything, ...otherTunes], [...sounding, ...mine, ...near])
  }, [set, tune, focus])

  const openPart = spot?.part.part
  const shownPart = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!openPart) return
    if (shownPart.current !== undefined && shownPart.current !== openPart) document.querySelector(`[data-lane="${openPart}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    shownPart.current = openPart
  }, [openPart])

  const heardOf = (s: Spot) => (v: Version): Heard => {
    if (!set || !tune || !playing) return noting === `${s.part.part}/${s.row.key}/${v.id}` ? 'sounding' : ''
    const voice = voices.find((x) => x.key === s.part.part)
    if (!voice || soundingOf(s.part).row !== s.row) return ''
    if (soundingOf(s.part).v !== v || !voice.stems[tune]) return ''
    return layerOf(voice.layer).playing === url(set.id, v.stems[tune]) ? 'sounding' : 'loading'
  }

  const toggle = () => {
    if (!set) return
    if (isRunning()) { stop(); setPlaying(false); return }
    play(set.loopMs / 1000)
    setPlaying(true)
    setNoting('')
  }
  const note = (s: Spot, v: Version) => {
    if (!set || !v.sprite) return
    setPlaying(false)
    const k = `${s.part.part}/${s.row.key}/${v.id}`
    setNoting(k)
    playNote(url(set.id, v.sprite), (s.part.slots.indexOf(s.part.note) * windowOf(s.part, v)) / 1000, windowOf(s.part, v) / 1000, s.part.gain * (v.lineGain ?? 1), () => setNoting((n) => (n === k ? '' : n)))
  }
  const pick = (s: Spot, v: Version, start = true) => {
    if (!set) return
    last.current[keyOf(s.part.part, s.row.key)] = v.id
    setFocus({ part: s.part.part, row: s.row.key, version: v.id })
    setHeard((h) => new Set(h).add(`${set.id}/${s.part.part}/${s.row.key}/${v.id}`))
    if (start && !isRunning()) { startNext.current = true; setNoting('') }
  }
  const makeCurrent = async (s: Spot, v: Version) => {
    if (!set) return
    patch(set.id, (x) => ({ ...(x as Sheet), parts: (x as Sheet).parts.map((p) => p.part !== s.part.part ? p : { ...p, current: s.row.key, rows: p.rows.map((r) => r.key !== s.row.key ? r : { ...r, current: v.id }) }) }))
    const r = await post('./__bench/tone/current', { set: set.id, part: s.part.part, row: s.row.key, version: v.id })
    if (r.error) setErrors((e) => ({ ...e, [keyOf(s.part.part, s.row.key)]: `could not make it current: ${r.error}` }))
    void reload()
  }
  const flip = (s: Spot, v: Version) => {
    const base = currentOf(s.row), k = keyOf(s.part.part, s.row.key)
    if (v.id !== base.id) { last.current[`${k}:flip`] = v.id; pick(s, base) }
    else { const back = versionOf(s.row, last.current[`${k}:flip`] ?? ''); if (back) pick(s, back) }
  }
  const openLane = (part: Part) => {
    const row = pickOf(part)
    pick({ part, row }, versionOf(row, last.current[keyOf(part.part, row.key)] ?? '') ?? currentOf(row), false)
  }
  const flipVoice = (voice: Voice, solo: boolean) => {
    if (solo) return setAlone((a) => (a === voice.key ? null : voice.key))
    setAlone(null)
    keepOff(off.includes(voice.key) ? off.filter((k) => k !== voice.key) : [...off, voice.key])
  }
  const everyVoice = () => { setAlone(null); keepOff([]) }
  const sending = useRef(false)
  const send = async (s: Spot, v: Version) => {
    if (!set || sending.current) return
    const k = keyOf(s.part.part, s.row.key), text = (drafts[k] ?? '').trim()
    if (!text) return
    sending.current = true
    const r = await post('./__bench/tone/say', { set: set.id, part: s.part.part, row: s.row.key, version: v.id, text }).finally(() => { sending.current = false })
    if (r.error !== undefined) return setErrors((e) => ({ ...e, [k]: r.error! }))
    setDrafts((d) => ({ ...d, [k]: '' }))
    setErrors((e) => ({ ...e, [k]: '' }))
    talkRef.current?.blur()
    await poll()
    document.querySelector('.shaper__row.is-on .shaper__strip')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const typing = (e.target as HTMLElement).closest('input, textarea, select')
    if (typing) { if (e.key === 'Escape') (e.target as HTMLElement).blur(); return }
    if (!set || !spot || !focused) return
    const level = set.tunes.findIndex((t) => t.name === tune)
    if (e.key === '[' || e.key === ']') { e.preventDefault(); const t = set.tunes[level + (e.key === '[' ? -1 : 1)]; if (t) setTune(t.name); return }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); turn(spot.part, volumeOf(spot.part) - VOLUME_KEY_DB); return }
    if (e.key === '=' || e.key === '+') { e.preventDefault(); turn(spot.part, volumeOf(spot.part) + VOLUME_KEY_DB); return }
    if (e.code === 'Digit0') { e.preventDefault(); turn(spot.part, 0); return }
    const digit = /^Digit([1-9])$/.exec(e.code)
    if (digit) {
      e.preventDefault()
      const voice = voices[Number(digit[1]) - 1]
      if (voice) flipVoice(voice, e.shiftKey)
      return
    }
    const vs = spot.row.versions, i = vs.indexOf(focused)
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
    else if (e.key === 'a' || e.key === 'A') go(everyVoice)
    else if (e.key === 'n' || e.key === 'N') go(() => note(spot, focused))
    else if (e.key === 't' || e.key === 'T') go(() => talkRef.current?.focus())
    else if (e.key === 'g' || e.key === 'G') go(() => setGameMix((g) => !g))
    else if (e.key === 'Escape') go(() => { stop(); setPlaying(false); setNoting('') })
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  if (!spot || !focused) return <p class="shaper__empty">No tone sets yet. Make one with npm run tones -- new, then add a part with npm run tones -- part.</p>

  const fresh = (s: Spot) => (v: Version) => { const k = `${set.id}/${s.part.part}/${s.row.key}/${v.id}`; return !seen.has(k) && !heard.has(k) }
  const k = keyOf(spot.part.part, spot.row.key)
  const talk = (
    <Talk set={set} spot={spot} focused={focused} draft={drafts[k] ?? ''} error={errors[k] ?? ''} now={now} talkRef={talkRef}
      onDraft={(t) => setDrafts((d) => ({ ...d, [k]: t }))} onSend={() => void send(spot, focused)}
      onPick={(vid) => { const v = versionOf(spot.row, vid); if (v) pick(spot, v) }}
      onCurrent={() => void makeCurrent(spot, focused)} onNote={() => note(spot, focused)} onFlip={() => flip(spot, focused)} />
  )

  return (
    <div class={`shaper${playing ? ' is-playing' : ''}${alone ? ' is-solo' : ''}${gameMix ? ' is-game-mix' : ''}`}>
      <header class="shaper__top">
        <h1 class="shaper__title">Tone shaper</h1>
        <span class="shaper__set">
          {index}
          <span>the <b>{set.bed}</b> bed as the game plays it at <span class="readout">{set.ref}</span></span>
        </span>
        <a class="btn btn--ghost" href="./tunes.html">Tune sheet</a>
        <button class="btn btn--ghost" aria-expanded={showHand} onClick={() => setShowHand((v) => !v)}>Hand over</button>
      </header>
      {showHand && (
        <section class="shaper__hand">
          <p>What plays in the tune now, for the lead. Select it and copy it into the chat.</p>
          <textarea class="input" readOnly rows={set.parts.length + 1} value={handover(set)} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
        </section>
      )}
      <div class="shaper__deck" role="toolbar" aria-label="transport" ref={setDeck}>
        <button class={`btn btn--major ${playing ? 'btn--ghost' : 'btn--primary'} shaper__play`} onClick={toggle}>{playing ? 'Stop' : 'Play'}<span class="key">Space</span></button>
        <span class="shaper__tunes" role="radiogroup" aria-label="level of the tune">
          <span class="key shaper__tunes-key">[</span>
          {set.tunes.map((t) => (
            <button key={t.name} role="radio" aria-checked={tune === t.name} class={`shaper__tune${tune === t.name ? ' is-on' : ''}`} onClick={() => setTune(t.name)}>{t.name}</button>
          ))}
          <span class="key shaper__tunes-key">]</span>
        </span>
        <Position loop={set.loopMs / 1000} bars={set.bars} on={playing} />
        <span class="shaper__keys"><span class="key">←</span><span class="key">→</span> versions <span class="key">↑</span><span class="key">↓</span> instruments <span class="key">-</span><span class="key">=</span> volume</span>
        <div class="shaper__voices" role="group" aria-label="sounds of the tune">
          {voices.map((v, i) => {
            const here = !!v.stems[tune], on = here && audible(v)
            const lane = set.parts.find((p) => p.part === v.key && p.rows.length), db = lane ? volumeOf(lane) : 0
            const pill = (
              <button key={v.key} type="button" class={`shaper__voice${on ? ' is-on' : ''}${!here ? ' is-absent' : ''}${alone === v.key ? ' is-alone' : ''}${v.key === spot.part.part ? ' is-shaping' : ''}`}
                aria-pressed={on} disabled={!here} title={here ? `${v.name}: ${on ? 'on' : 'off'}${db ? `, volume ${decibels(db)}` : ''}; shift-click to hear it alone` : `${v.name} does not play at the ${tune} level`}
                onClick={(e) => flipVoice(v, e.shiftKey)}>
                <span class="shaper__voice-name">{v.name}</span>
                {db !== 0 && <span class="readout shaper__voice-volume">{db > 0 ? '+' : ''}{db}</span>}
                {here ? <span class="key">{i + 1}</span> : <span class="shaper__voice-absent">not at {tune}</span>}
              </button>
            )
            return lane ? (
              <span key={v.key} class={`shaper__voice-pair${v.key === spot.part.part ? ' is-open' : ''}`}>
                {pill}
                <button type="button" class="shaper__voice-open" aria-label={`shape the ${v.name}`} title={`shape the ${v.name}`} disabled={v.key === spot.part.part} onClick={() => openLane(lane)} />
              </span>
            ) : pill
          })}
          <button class={`btn ${alone ? 'btn--primary' : 'btn--ghost'} shaper__solo`} aria-pressed={alone === spot.part.part} onClick={() => setAlone((a) => (a === spot.part.part ? null : spot.part.part))} title={`${voices.find((v) => v.key === spot.part.part)?.name ?? spot.part.part} alone, and back`}>{alone ? `${voices.find((v) => v.key === alone)?.name ?? alone} alone` : 'Solo'}<span class="key">S</span></button>
          <button class="btn btn--ghost shaper__all" disabled={!alone && !off.length} onClick={everyVoice}>All<span class="key">A</span></button>
          <span class="shaper__hint shaper__voices-hint"><span class="key">⇧</span> with a number: that sound alone</span>
        </div>
      </div>
      <main class="shaper__main">
        <div class="shaper__lanes">
          <nav class="shaper__index" aria-label="the sounds you can shape">
            {set.parts.filter((p) => p.rows.length).map((part) => {
              const pick0 = pickOf(part), base = currentOf(pick0), open = spot.part === part
              return (
                <button key={part.part} type="button" class={`shaper__fold${open ? ' is-open' : ''}`} aria-current={open} onClick={() => { if (!open) openLane(part) }}>
                  <span class="shaper__fold-title">{part.about || part.part}</span>
                  {volumeOf(part) !== 0 && <span class="readout shaper__fold-volume">volume {decibels(volumeOf(part))}</span>}
                  <span class="shaper__fold-pick">in the tune: <b>{pick0.name} v{base.id}</b> {base.label}</span>
                  <span class="shaper__fold-count">{part.rows.length} {part.rows.length === 1 ? 'instrument' : 'instruments'} · {part.rows.reduce((n, r) => n + r.versions.length, 0)} versions{part.rows.some((r) => r.pending) ? ' · the shaper is working' : ''}</span>
                  <span class="shaper__fold-open">{open ? 'open below' : 'shape'}</span>
                </button>
              )
            })}
          </nav>
          {set.parts.filter((p) => p.rows.length).map((part) => {
            const tuned = soundingOf(part), pick0 = pickOf(part), base = currentOf(pick0)
            const lit = spot.part.part === part.part
            if (!lit) return null
            return (
              <section key={part.part} class={`shaper__lane${lit ? ' is-lit' : ''}`} data-lane={part.part} aria-label={part.about || part.part}>
                <header class="shaper__lane-head">
                  <h2 class="shaper__lane-title">{part.about || part.part}</h2>
                  <span class="shaper__lane-pick">in the tune: <b>{pick0.name} v{base.id}</b> {base.label}</span>
                  <Volume name={soundName(set, part)} db={volumeOf(part)} words={GAME_WORDS} bypassed={gameMix} anyMoved={set.parts.some((p) => volumeOf(p) !== 0)} error={volumeError}
                    onTurn={(db) => turn(part, db)} onCompare={() => setGameMix((g) => !g)} />
                  {lit && tuned.v !== base && (
                    <span class={`shaper__previewing${heardOf({ part, row: tuned.row })(tuned.v) === 'loading' ? ' is-loading' : ''}`} role="status">
                      {playing ? (heardOf({ part, row: tuned.row })(tuned.v) === 'loading' ? 'loading the preview of ' : 'previewing ') : 'picked, not current: '}
                      <b>{tuned.row === pick0 ? '' : `${tuned.row.name} `}v{tuned.v.id}</b> {tuned.v.label}
                      <span class="shaper__previewing-keys"><span class="key">↵</span> make current <span class="key">X</span> flip with {tuned.row === pick0 ? '' : `${tuned.row.name} `}v{currentOf(tuned.row).id}</span>
                    </span>
                  )}
                  <span class="shaper__lane-note">{part.synth ? `the game synthesizes the ${part.about.replace(/^the /, '') || part.part}; every ${typeof part.note === 'number' ? 'pitch' : 'hit'} of an instrument levelled with the others, and its line to the game's${part.synth.tone ? '; each note keeps the filter the game opens as the bed rises' : ''}` : `every ${typeof part.note === 'number' ? 'note' : 'hit'} levelled to the game's ${part.voice}`}</span>
                </header>
                {part.rows.map((row) => {
                  const s = { part, row }
                  const on = spot.row === row
                  return (
                    <div key={row.key} class={`shaper__row${on ? ' is-on' : ''}`}>
                      <button class="shaper__row-name" onClick={() => pick(s, versionOf(row, last.current[keyOf(part.part, row.key)] ?? '') ?? currentOf(row), false)}>
                        <b>{row.name}</b>
                        <span>{row.sound}{row.versions.length > 1 ? ` · ${row.versions.length} versions` : ''}</span>
                        {pickOf(part) === row && <span class="shaper__tag">in tune</span>}
                      </button>
                      <SheetStrip spot={s} focus={focus} now={now} fresh={fresh(s)}
                        heardOf={heardOf(s)}
                        onPick={(v) => pick(s, v)} onCurrent={(v) => void makeCurrent(s, v)} />
                      {on && !wide && talk}
                    </div>
                  )
                })}
                <AddRow set={set.id} part={part.part} name={set.band.find((b) => b.part === part.part)?.name ?? part.part} pitched={typeof part.note === 'number'} sounds={typeof part.note === 'number' ? sounds.pitched : sounds.unpitched} waiting={set.parts.some((x) => (x !== part && !!x.adding) || x.rows.some((y) => y.pending))} adding={part.adding} added={part.added} now={now} onAdded={() => void reload()} />
              </section>
            )
          })}
        </div>
        {wide && talk}
      </main>
    </div>
  )
}

const versionsOf = (s: Shaping) => s.parts.flatMap((p: { part: string; rows: { key: string; versions: { id: string; making?: true }[] }[] }) => p.rows.flatMap((r) => r.versions.filter((v) => !v.making).map((v) => `${s.id}/${p.part}/${r.key}/${v.id}`)))
const busy = (s: Shaping) => (s.kind === 'tune' && !!s.keeping) || s.parts.some((p: { adding?: unknown; rows: { pending?: unknown; versions: { making?: true }[] }[] }) => !!p.adding || p.rows.some((r) => r.pending || r.versions.some((v) => v.making)))

function Root() {
  const [sets, setSets] = useState<Shaping[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [id, setId] = useState('')
  const [cue, setCue] = useState<string | undefined>(undefined)
  const seen = useRef<Set<string> | null>(null)
  const pending = useRef(false)
  const reload = () => fetch('./__bench/tones').then((r) => r.json()).then((j: { sets: Shaping[] }) => {
    const moved = new Set(j.sets.flatMap((s) => (isTune(s) && s.from ? [s.from] : [])))
    const ok = j.sets.filter((s) => !moved.has(s.id) && (isTune(s) || Array.isArray(s.tunes)) && s.parts.some((p: { rows: unknown[] }) => p.rows.length))
    seen.current ??= new Set(ok.flatMap(versionsOf))
    pending.current = ok.some(busy)
    setSets(ok)
    const chosen = chosenSet()
    setId((was) => was || (ok.find((x) => x.id === chosen || (isTune(x) && x.from === chosen))?.id ?? ok[0]?.id ?? ''))
    setLoadError('')
  }).catch((e: Error) => setLoadError(e.message))
  const poll = useRef<() => Promise<void>>(reload)
  useEffect(() => {
    let timer = 0
    const tick = () => { clearTimeout(timer); return reload().finally(() => { timer = window.setTimeout(tick, pending.current ? 2000 : 10000) }) }
    poll.current = tick
    void tick()
    return () => { clearTimeout(timer); stop() }
  }, [])
  if (loadError && !sets) return <p class="shaper__empty">The tone sets did not load: {loadError}</p>
  if (!sets) return <p class="shaper__empty">Loading tone sets</p>
  const set = sets.find((s) => s.id === id)
  if (!set) return <p class="shaper__empty">No tone sets yet. Make one with npm run tones -- new, then add a part with npm run tones -- part.</p>
  const choose = (next: string, heard?: string) => { reset(); keepSet(next); setId(next); setCue(heard) }
  const loaded: Loaded = {
    sets, set, seen: seen.current!, reload, poll: () => poll.current(), choose, cue,
    patch: (sid, fn) => setSets((all) => all!.map((x) => (x.id === sid ? fn(x) : x))),
    index: <SoundIndex sets={sets} id={set.id} onChoose={choose} />,
  }
  return isTune(set) ? <TuneApp key={`${set.id}/${cue ?? ''}`} {...loaded} set={set} /> : <SheetApp key={set.id} {...loaded} set={set as Sheet} />
}

render(<Root />, document.getElementById('app')!)
