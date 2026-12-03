import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeWav } from '../bench/audio.ts'
import { envelope } from '../bench/analysis.ts'
import { energySpectrum, mid, type Pcm } from '../bench/dsp.ts'
import type { Loop } from '../../../client/band/groove.ts'
import { CHARTS, isLoops, loopFile, type Chart, type Phrase } from '../../../client/band/charts.ts'
import { kWeight } from '../../loudness.ts'
import { codeOf, encodeFlac, loopOf } from '../../band/loops.ts'
import { ROOT } from '../../band/manifest.ts'
import type { Session } from '../../band/render.ts'
import { withShared } from '../../band/shared.ts'
import { label, num, soundText, soundsOf, withSound, type Sound } from '../../band/sounds.ts'
import { eventsOf } from '../groove/events.ts'

export const BAND = join(ROOT, 'client', 'band')
export const tuneFile = (tune: string) => join(BAND, `${tune}.strudel`)
export const manifestFile = (tune: string) => join(BAND, `${tune}.ts`)
export const CYCLES = 16
export const TAIL_S = 6
export const EVEN_TOL_DB = 0.5
export const EVEN_MAX_DB = 20
export const NOTE_TAIL_S = 6
export const SILENT_DB = -60
export const NOTE_WINDOW_MS = 1000

export type Draft = { text: string; chart: Phrase; ref: Pcm }
export const drafts = new Map<string, Draft>()

export const tuneText = (tune: string) => drafts.get(tune)?.text ?? readFileSync(tuneFile(tune), 'utf8')

export function loopsNow(tune: string): Loop[] {
  const text = readFileSync(manifestFile(tune), 'utf8')
  const at = text.indexOf('export const LOOPS: Loop[] = ')
  if (at < 0) throw new Error(`client/band/${tune}.ts lists no LOOPS`)
  return JSON.parse(text.slice(at + 'export const LOOPS: Loop[] = '.length))
}

export const layersOf = (tune: string, sound: string) => loopsNow(tune).filter((l) => l.sound === sound)
export const keptSound = (tune: string, sound: string): Sound => {
  const s = soundsOf(tuneText(tune))[label(sound)]
  if (!s) throw new Error(`client/band/${tune}.strudel declares no sound ${label(sound)}`)
  return s
}

const BAR_MS = (bpm: number) => 240000 / bpm
export const cpmOf = (text: string) => {
  const m = text.match(/setcpm\(([\d.\s/*+-]+)\)/)
  if (!m) throw new Error('the chart sets no setcpm(<number>)')
  return Number(new Function(`return (${m[1]})`)())
}
export const bpmOf = (text: string) => cpmOf(text) * 4

export const ONCE_CAP_S = 3
export const QUIET_DB = -40
const FADE_S = 0.01
const EDGE_S = 0.03

export const chartOf = (tune: string): Chart => {
  const c = drafts.get(tune)?.chart ?? (CHARTS as Record<string, Chart>)[tune]
  if (!c) throw new Error(`client/band/charts.ts lists no chart ${tune}`)
  return c
}
export const playsOnce = (tune: string) => !isLoops(chartOf(tune))
export const writtenMs = (tune: string, text = tuneText(tune)) => { const c = chartOf(tune) as Phrase; return (c.cycles * 60000) / cpmOf(text) + c.tail * 1000 }
export const onceStem = (tune: string, sound: string): Loop => ({ name: tune, sound, sizes: [], bars: (chartOf(tune) as Phrase).cycles, pan: null, send: null })
export const stemsOf = (tune: string, sound: string): Loop[] => (playsOnce(tune) ? [onceStem(tune, sound)] : layersOf(tune, sound))

export const LINE = /^\$:[^\n]*(?:\n[ \t]+[^\n]*)*/gm
export const aloneOnce = (text: string, sound: string) => {
  const own = new RegExp(`\\.apply\\(${label(sound)}\\)`)
  return text.replace(LINE, (line) => (own.test(line) ? line : `_${line}`))
}

export type Note = { at: number; slot: string; heldMs: number; hit?: true }

const orbitOf = (text: string, layer: string) => {
  const block = text.split(/\n\s*\n/).find((b) => b.startsWith(`${layer}:`))
  const m = block?.match(/\.orbit\((\d+)\)/)
  if (!m) throw new Error(`the layer ${layer} has no orbit of its own`)
  return Number(m[1])
}

const notesMemo = new Map<string, Record<string, Note[]>>()

export async function notesOf(text: string, sound: string, loops: Loop[]): Promise<Record<string, Note[]>> {
  const bare = withSound(text, sound, { voice: '', level: 1, volume: 0 })
  const key = createHash('sha256').update(bare).update(JSON.stringify(loops)).digest('hex')
  const memo = notesMemo.get(key)
  if (memo) return memo
  const bar = BAR_MS(bpmOf(text))
  if (loops.length === 1 && !loops[0].sizes.length) {
    const { noteToMidi } = await import('@strudel/core')
    const { haps } = await eventsOf(withShared(aloneOnce(bare, sound)), 0, loops[0].bars)
    const seen = new Map<string, Note>()
    for (const h of haps) {
      const at = Math.round(h.begin * bar * 1000) / 1000, v = h.value
      const slot = String(typeof v.note === 'string' ? noteToMidi(v.note) : v.note ?? v.n ?? v.s ?? '')
      seen.set(`${at}|${slot}`, { at, slot, heldMs: (v.duration === undefined ? h.duration : Number(v.duration)) * bar, ...(v.note === undefined ? { hit: true as const } : {}) })
    }
    const out = { [loops[0].name]: [...seen.values()].sort((a, b) => a.at - b.at) }
    notesMemo.set(key, out)
    return out
  }
  const { haps } = await eventsOf(withShared(bare), 0, CYCLES)
  const out = Object.fromEntries(loops.map((loop) => {
    const orbit = orbitOf(text, loop.name), period = loop.bars * bar
    const seen = new Map<string, Note>()
    for (const h of haps) {
      if (Number(h.value.orbit) !== orbit) continue
      const at = Math.round(((((h.begin * bar) % period) + period) % period) * 1000) / 1000
      const slot = String(h.value.note ?? h.value.n ?? h.value.s ?? '')
      const held = (h.value.duration === undefined ? h.duration : Number(h.value.duration)) * bar
      seen.set(`${at}|${slot}`, { at, slot, heldMs: held })
    }
    return [loop.name, [...seen.values()].sort((a, b) => a.at - b.at)]
  }))
  notesMemo.set(key, out)
  return out
}

export const monoOf = (p: Pcm) => (p.left === p.right ? p.left : p.left.map((v, i) => (v + p.right[i]) / 2))

export function powerOf(p: Pcm): Float32Array {
  const l = kWeight(p.left)
  if (p.right === p.left) return l.map((v) => v * v)
  const r = kWeight(p.right)
  return l.map((v, i) => v * v + r[i] * r[i])
}

export function noteEnergies(power: Float32Array, rate: number, notes: Note[], loopMs: number): { at: number; slots: string[]; db: number }[] {
  const at = [...new Set(notes.map((n) => n.at))].sort((a, b) => a - b)
  return at.map((t, i) => {
    const here = notes.filter((n) => n.at === t), next = i + 1 < at.length ? at[i + 1] : at[0] + loopMs
    const ms = Math.max(1, Math.min(next - t, NOTE_WINDOW_MS, Math.max(...here.map((n) => n.heldMs))))
    const a = Math.round((t / 1000) * rate), b = a + Math.max(1, Math.round((ms / 1000) * rate))
    let e = 0
    for (let j = a; j < b; j++) e += power[j % power.length]
    return { at: t, slots: [...new Set(here.map((n) => n.slot))], db: 10 * Math.log10(Math.max(e / (b - a), 1e-20)) }
  })
}

export type Gaps = { all: number[]; bySlot: Record<string, number[]> }

export function gapsAgainst(ref: Record<string, Float32Array>, mine: Record<string, Float32Array>, rate: number, notes: Record<string, Note[]>, loops: Loop[], barMs: number): Gaps {
  const all: number[] = [], bySlot: Record<string, number[]> = {}
  for (const loop of loops) {
    const r = noteEnergies(ref[loop.name], rate, notes[loop.name], loop.bars * barMs)
    const m = noteEnergies(mine[loop.name], rate, notes[loop.name], loop.bars * barMs)
    r.forEach((x, i) => {
      if (x.db < -160) return
      const gap = m[i].db - x.db
      all.push(gap)
      if (x.slots.length === 1) (bySlot[x.slots[0]] ??= []).push(gap)
    })
  }
  return { all, bySlot }
}

export const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0 }

export function evened(even: Record<string, number>, gaps: Gaps): { even: Record<string, number>; spread: number } {
  const whole = median(gaps.all), next = { ...even }
  let spread = 0
  for (const [slot, gs] of Object.entries(gaps.bySlot)) {
    const off = median(gs) - whole
    spread = Math.max(spread, Math.abs(off))
    const was = next[slot] ?? 1, now = was * 10 ** (-off / 20)
    const clamped = Math.min(10 ** (EVEN_MAX_DB / 20), Math.max(10 ** (-EVEN_MAX_DB / 20), now))
    if (Math.abs(clamped - 1) < 1e-4) delete next[slot]
    else next[slot] = Number(clamped.toPrecision(5))
  }
  return { even: next, spread }
}

const decodeFile = (path: string): Pcm => decodeWav(path.endsWith('.flac') ? execFileSync('ffmpeg', ['-loglevel', 'error', '-i', path, '-f', 'wav', 'pipe:1'], { maxBuffer: 1 << 28 }) : readFileSync(path))
export const loadPcm = decodeFile

const REFS = join(ROOT, 'cache', 'tones', 'refs')

export async function referenceOf(session: Session, tune: string, sound: string, loops: Loop[]): Promise<Record<string, Float32Array>> {
  const draft = drafts.get(tune)
  if (draft) return { [tune]: powerOf(draft.ref) }
  if (playsOnce(tune)) {
    const kept = keptSound(tune, sound), text = withSound(tuneText(tune), sound, { ...kept, volume: 0 })
    const file = join(REFS, `${createHash('sha256').update(withShared(aloneOnce(text, sound))).update(JSON.stringify(chartOf(tune))).digest('hex').slice(0, 24)}.flac`)
    if (!existsSync(file)) {
      const l = await renderOnce(session, text, tune, sound, true)
      mkdirSync(REFS, { recursive: true })
      writeFileSync(file, encodeFlac(l.pcm, l.stereo ? 2 : 1))
    }
    return { [tune]: powerOf(decodeFile(file)) }
  }
  const volume = keptSound(tune, sound).volume, k = 10 ** (-volume / 20)
  return Object.fromEntries(loops.map((loop) => {
    const path = join(ROOT, 'client', 'public', loopFile(tune, loop.name))
    if (!existsSync(path)) throw new Error(`the game has no loop ${loopFile(tune, loop.name)} to level against: run npm run band`)
    return [loop.name, powerOf(scaled(decodeFile(path), k))]
  }))
}

export type Layered = { pcm: Pcm; stereo: boolean; problems: string[] }

export const WIDE = /\.(room|size|roomsize|pan|jux\w*)\(/
export const SENDS = /\.(room|size|roomsize|delay\w*)\(/
export const DRY = '.room(0).delay(0)'

export async function renderLayer(session: Session, text: string, loop: Loop, stereo: boolean): Promise<Layered> {
  const l = stereo ? { ...loop, pan: 'stereo' as const } : loop
  const r = await session.render(withShared(codeOf(text, l)), { channels: 2, cycles: CYCLES, tail: TAIL_S })
  return { pcm: loopOf(r.pcm, 1 / r.cps, CYCLES, l), stereo, problems: r.problems.filter((p) => !/true peak/.test(p)) }
}

export async function renderOnce(session: Session, text: string, tune: string, sound: string, asKept: boolean): Promise<Layered> {
  const chart = chartOf(tune) as Phrase
  const r = await session.render(withShared(aloneOnce(text, sound)), { channels: chart.channels, cycles: chart.cycles, tail: chart.tail + ONCE_CAP_S })
  const written = Math.ceil((chart.cycles / r.cps + chart.tail) * r.pcm.rate), most = written + Math.round(ONCE_CAP_S * r.pcm.rate)
  const quiet = 10 ** (QUIET_DB / 20), step = Math.round(0.01 * r.pcm.rate)
  let last = 0
  for (const x of [r.pcm.left, r.pcm.right]) for (let i = x.length - 1; i > last; i--) if (Math.abs(x[i]) > quiet) { last = i; break }
  const end = asKept ? written : Math.min(most, Math.max(written, Math.ceil((last + (EDGE_S + FADE_S) * r.pcm.rate) / step) * step))
  const fade = Math.round(FADE_S * r.pcm.rate)
  const cut = (x: Float32Array) => { const y = x.slice(0, end); for (let i = 0; i < fade; i++) y[end - fade + i] *= 1 - (i + 1) / fade; return y }
  const left = cut(r.pcm.left), right = chart.channels === 1 ? left : cut(r.pcm.right)
  return { pcm: { rate: r.pcm.rate, left, right }, stereo: chart.channels === 2, problems: r.problems.filter((p) => !/true peak|still sounds/.test(p)) }
}

export const pastOf = (tune: string, l: Layered, text?: string) => Math.max(0, Math.round((l.pcm.left.length / l.pcm.rate) * 1000 - writtenMs(tune, text)))

export const scaled = (p: Pcm, k: number): Pcm => { const left = p.left.map((v) => v * k); return { rate: p.rate, left, right: p.right === p.left ? left : p.right.map((v) => v * k) } }

export type Levelled = { layers: Record<string, Layered>; even: Record<string, number>; level: number; gap: number; spread: number; renders: number; seconds: number }

export const sameSound = (a: Omit<Sound, 'volume'>, b: Omit<Sound, 'volume'>) => soundText('x', { ...a, volume: 0 }) === soundText('x', { ...b, volume: 0 })

export async function levelled(session: Session, tune: string, sound: string, s: Omit<Sound, 'volume'>): Promise<Levelled> {
  const t0 = Date.now(), base = tuneText(tune), loops = stemsOf(tune, sound), bar = BAR_MS(bpmOf(base)), once = playsOnce(tune)
  const sends = SENDS.test(s.voice), wide = WIDE.test(s.voice), asKept = sameSound(s, keptSound(tune, sound))
  const all = (voice: string, even: Record<string, number>, level: number) => {
    const text = withSound(base, sound, { ...s, voice, even, level, volume: 0 })
    return Promise.all(loops.map(async (l) => [l.name, once ? await renderOnce(session, text, tune, sound, asKept) : await renderLayer(session, text, l, wide || l.pan === 'stereo')] as const)).then(Object.fromEntries) as Promise<Record<string, Layered>>
  }
  if (asKept) return { layers: await all(s.voice, s.even ?? {}, s.level), even: s.even ?? {}, level: s.level, gap: 0, spread: 0, renders: 1, seconds: (Date.now() - t0) / 1000 }
  const notes = await notesOf(base, sound, loops), ref = await referenceOf(session, tune, sound, loops)
  let even = { ...(s.even ?? {}) }, level = s.level, renders = 0
  for (;;) {
    const layers = await all(sends ? `${s.voice}${DRY}` : s.voice, even, level)
    renders++
    const gaps = gapsAgainst(ref, Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, powerOf(v.pcm)])), layers[loops[0].name].pcm.rate, notes, loops, bar)
    const next = evened(even, gaps), gap = median(gaps.all)
    if (next.spread > EVEN_TOL_DB && renders < 3) { even = next.even; level *= 10 ** (-gap / 20); continue }
    const k = 10 ** (-gap / 20)
    level = Number((level * k).toPrecision(6))
    const heard = sends ? await all(s.voice, even, level) : Object.fromEntries(Object.entries(layers).map(([name, l]) => [name, { ...l, pcm: scaled(l.pcm, k) }]))
    if (sends) renders++
    return { layers: heard, even, level, gap, spread: next.spread, renders, seconds: (Date.now() - t0) / 1000 }
  }
}

export function noteCode(text: string, sound: string, hits: boolean, slot: number | string, heldMs: number): string {
  const bpm = bpmOf(text), decl = text.split(/\n\s*\n/).find((b) => b.startsWith(`const ${label(sound)} = sound(`))
  if (!decl) throw new Error(`the tune declares no sound ${label(sound)}`)
  const value = hits ? `n("${slot}")` : `note("${slot}")`
  return withShared(`setcpm(${bpm} / 4)\nconst ms = msAt(${bpm})\n\n${decl}\n\nnote: ${value}.gain(1).duration(ms(${num(heldMs)})).orbit(1).apply(${label(sound)})\n`)
}

export async function renderNote(session: Session, text: string, sound: string, hits: boolean, slot: number | string, heldMs: number): Promise<Pcm> {
  const r = await session.render(noteCode(text, sound, hits, slot, heldMs), { channels: 2, cycles: 1, tail: NOTE_TAIL_S })
  return r.pcm
}

export type Heard = { ringMs: number; after: { ms: number; db: number }[]; echoes: number[] }

export function heardOf(x: Float32Array, rate: number): Heard {
  const e = envelope(x, rate, 10, 20), peakAt = e.rms.indexOf(e.peak)
  const dbAt = (i: number) => 20 * Math.log10(Math.max(e.rms[i] ?? 0, 1e-9) / e.peak)
  let last = 0
  for (let i = 0; i < e.rms.length; i++) if (dbAt(i) > -40) last = i
  const hopMs = e.hop * 1000
  const after = [250, 500, 1000, 2000].map((ms) => ({ ms, db: Math.round(dbAt(peakAt + Math.round(ms / hopMs))) }))
  const echoes: number[] = []
  let low = Infinity
  for (let i = peakAt + 1; i < e.rms.length - 1 && echoes.length < 4; i++) {
    const d = dbAt(i)
    low = Math.min(low, d)
    if (d > -50 && d >= dbAt(i - 1) && d > dbAt(i + 1) && d - low >= 6) { echoes.push(Math.round((i - peakAt) * hopMs)); low = d }
  }
  return { ringMs: Math.round((last - peakAt + 1) * hopMs), after, echoes }
}

export function seamJump(p: Pcm): { jump: number; usual: number } {
  const x = monoOf(p), steps = new Float32Array(x.length - 1)
  for (let i = 1; i < x.length; i++) steps[i - 1] = Math.abs(x[i] - x[i - 1])
  const sorted = Float32Array.from(steps).sort()
  return { jump: Math.abs(x[0] - x[x.length - 1]), usual: sorted[Math.floor(sorted.length * 0.999)] }
}

export const beatName = (ms: number, barMs: number) => {
  const names: [number, string][] = [[1 / 16, 'a sixteenth'], [1 / 8, 'an eighth'], [3 / 16, 'a dotted eighth'], [1 / 4, 'a beat'], [1 / 3, 'a third of a bar'], [3 / 8, 'a dotted beat'], [1 / 2, 'half a bar'], [3 / 4, 'three beats'], [1, 'a bar']]
  const [frac, name] = names.reduce((a, b) => (Math.abs(b[0] * barMs - ms) < Math.abs(a[0] * barMs - ms) ? b : a))
  return Math.abs(frac * barMs - ms) <= 15 ? name : null
}

const hzOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

export function octaveOf(p: Pcm, midi: number): number {
  const { power, hz: bin } = energySpectrum(mid(p), p.rate)
  const near = (f: number) => { let e = 0; for (let k = Math.floor((f * 0.944) / bin); k <= Math.ceil((f * 1.059) / bin) && k < power.length; k++) e += power[k]; return e }
  const at = near(hzOf(midi)), up = near(hzOf(midi + 12)), down = near(hzOf(midi - 12))
  return up > 4 * at ? 12 : down > 4 * at ? -12 : 0
}
