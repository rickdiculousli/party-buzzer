import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { decodeWav } from './bench/audio.ts'
import type { Pcm } from './bench/dsp.ts'
import { octaveOf } from './tones/tune.ts'
import { measures, table } from './tones/measure.ts'
import { LEVEL_MAX_DB, cutSlots, encodeFloatWav, flac, noteSlot, ringMs, peakOf, phonOf, levelSlots, refChart, shapeOf, spriteChart, stage, type Stage } from './tones/render.ts'
import { NAME, ROUTE_WORDS, SOUND, VERSION, appendVersion, setVolume, nextId, readSet, rowOf, slug, update, writeSet, isTune, type AnySet, type Instrument, type Part, type Row, type Sound, type ToneSet, type Tune, type TuneSet, type Version } from './tones/set.ts'
import { CUE, SYNTH, isSynth } from './tones/cue.ts'
import { DERIVED, chartFor, compareMove, cueGroups, cuesIn, cueSet, isCueSet, keepSet, makeAll, makePatch, makeTake, moveStructure, pageMatches, partIn, unmade, voiceError } from './tones/tuneset.ts'
import { renderNote, tuneText } from './tones/tune.ts'
import { mappingOf, withSound } from '../band/sounds.ts'
import { VOLUME_MAX, VOLUME_MIN, decibels, volumeError } from './tones/volume.ts'
import { open as openBand, type Session as Band } from '../band/render.ts'
import { scratch as noPinning } from '../band/manifest.ts'
import { slotPcm } from '../band/slots.ts'
import { sampleMaps } from '../band/reference.ts'

const ROOT = resolve(import.meta.dirname, '../..')
export const TONES = join(ROOT, '.qa', 'sound', 'tones')
const RELEASE = '.release(.1)'
const GAME = 'game'

const USAGE = `npm run tones -- <command>

  new <set> --ref <git ref> --bed <groove|tension> --tunes "<name>@<intensity> ..." [--why "<plain words>"]
      a set: one bed of the game at one commit, heard at the intensities named
  part <set> <part> --voice <band voice> [--note <pitch, or for named hits a slot>] [--about "<plain words>"]
  part <set> <part> --synth [--hit <name>] [--note <pitch>] [--about "<plain words>"]
      a part the game synthesizes: its slots are the pitches its line plays (or one named hit), its first row the game's own
      synthesizer with the band's recordings of it, and each row after it a sheet the line plays at each note's own length
      a part of the bed played by a band voice, pitched (--note required) or of named hits (the first slot heard
      alone by default); its first row is that voice as the game plays it
  row <set> <part> <sound> [--n <variant, or for named hits one per slot: 8,9>] [--name "<what the page calls it>"]
      a new row in a part, its first version the recording as made
  version <set> synth synth --from <version id> --layers '<JSON list of layers>' --label "<two or three words>" --how "<plain words>"
      a new version of a cue's synth row: the layers checked against the synth's fields and ranges, levelled to the from
      version's loudness, and its length, fall, brightness and loudness printed beside the from version's
  version <set> <part> <row> --from <version id> --voice "<Strudel chain>" --label "<two or three words>" --how "<plain words>" [--hold <ms>]
      a new version of a row. In a tune set, the sound's layers rendered with that voice chain over the tune's bars, every note
      levelled to the kept sound's, and the note heard alone. In a sheet set, the part's notes played with those controls, each
      held --hold ms (the from version's by default) and given a window in the sheet that ends where its ring falls silent, each
      note levelled to the game's, and the part's line rendered in each tune through the game's engine
  volume <set> <part> <dB>
      the sound's volume in dB, from ${VOLUME_MIN} to +${VOLUME_MAX} in steps of 0.5; 0 is the game's mix in a sheet set, the levelled sound in a tune set
  volume <set> ${CUE} <dB>
      a cue set's whole cue, against where the game has it now; a keep moves the cue's trim against its loudness tier by that
  move <set> [--tune groove]
      copies a sheet set's rows, versions, labels, chats, picks and volumes into the tune set <set>-tune and makes each version
      as a sound of the tune; never writes the sheet set, and a second run adds only what is missing
  keep <set>
      writes a tune set's picks and volumes into the tune, renders the loops that changed, moves the whole groove's level when
      that took it over its loudness ceiling or left the full band outside its loudness band, and names a band size still outside its own
  refresh <set>
      renders each sound of the set's bed and each version's line again in each tune, stored as FLAC
  cues [<set> ...]
      a cue set for every sound of the game but the beds: one per phrase chart, named after it, and one per group of synthesized
      cues with the same recipe, named after the first; each band sound's first row the instrument the game plays, and the
      synth layers a lane whose first row is the game's synth; a second run makes or adds only what is missing
  sounds [<name>]
      the sounds a row can be made from, as JSON; with a name, that sound's recordings by variant number, or the names containing it

A set is .qa/sound/tones/<set>/tones.json and its WAVs. Pitches are names (E5, eb4) or MIDI numbers.`

const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const words = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
const need = (v: string | undefined, what: string): string => { if (v === undefined || v === '') throw new Error(`missing ${what}\n\n${USAGE}`); return v }
const named = (v: string | undefined, what: string): string => { if (!NAME.test(need(v, what))) throw new Error(`${what} must match ${NAME}`); return v! }

const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
export function midiOf(text: string): number {
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text)
  const m = text.toLowerCase().match(/^([a-g])(#|s|b|f)?(-?\d)$/)
  if (!m) throw new Error(`not a pitch: ${text}`)
  return 12 * (Number(m[3]) + 1) + LETTERS[m[1]] + (m[2] === '#' || m[2] === 's' ? 1 : m[2] ? -1 : 0)
}
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

export function tunesOf(text: string): Tune[] {
  const tunes = text.trim().split(/\s+/).map((w) => {
    const m = w.match(/^([a-z][a-z0-9-]{0,15})@(0|1|0?\.\d+)$/)
    if (!m) throw new Error(`a tune is <name>@<intensity from 0 to 1>, not ${w}`)
    return { name: m[1], intensity: Number(m[2]) }
  })
  if (new Set(tunes.map((t) => t.name)).size !== tunes.length) throw new Error('two tunes share a name')
  return tunes
}

const dirOf = (set: string) => join(TONES, set)
const leftovers = new Set<string>()
const forget = (path: string) => { rmSync(path, { recursive: true, force: true }); leftovers.delete(path) }
async function staged(commit: string): Promise<Stage> {
  const st = await stage(commit, (root) => leftovers.add(root))
  return { ...st, close: async () => { await st.close(); for (const root of st.roots) forget(root) } }
}
const scratch = (set: string) => { const d = join(ROOT, 'cache', 'tones', set); mkdirSync(d, { recursive: true }); return d }
const load = (path: string): Pcm => decodeWav(path.endsWith('.flac') ? execFileSync('ffmpeg', ['-loglevel', 'error', '-i', path, '-f', 'wav', 'pipe:1'], { maxBuffer: 1 << 28 }) : readFileSync(path))
const partOf = (s: ToneSet, name: string): Part => { const p = s.parts.find((x) => x.part === name); if (!p) throw new Error(`the set has no part ${name}`); return p }
const gameSprite = (dir: string, part: Part) => load(join(dir, rowOf({ parts: [part] } as ToneSet, part.part, GAME).versions[0].sprite!))

export const WINDOW_CAP_MS = 6000
const STRUDEL_GAIN = 0.8
const SYNTH_SPAN_MS = 1000

function equalOf(sheet: Pcm, slotMs: number, count: number, spanMs: number): number[] {
  const n = Math.round((spanMs / 1000) * sheet.rate)
  const each = Array.from({ length: count }, (_, i) => { const x = slotPcm(sheet, slotMs, i); return phonOf({ rate: x.rate, left: x.left.slice(0, n), right: x.left.slice(0, n) }) }).filter(Number.isFinite).sort((a, b) => a - b)
  return Array<number>(count).fill(each[Math.floor((each.length - 1) / 2)])
}
const RING_FLOOR_DB = 60
export const FADE_MS = 10
const windowOf = (part: Part, v: Pick<Version, 'slotMs'>) => v.slotMs ?? part.slotMs
const holdOf = (part: Part, v: Pick<Version, 'hold'>) => v.hold ?? part.hold

const pitched = (part: Pick<Part, 'note'>) => typeof part.note === 'number'

async function sprite(band: Band, set: string, part: Part, row: Pick<Row, 'notes' | 'control'>, voice: string, hold = part.hold, slotMs = part.slotMs): Promise<Pcm> {
  const code = spriteChart(row.notes, hold, slotMs, voice, row.control ?? 'note')
  writeFileSync(join(scratch(set), 'last.strudel'), code)
  const r = await band.render(code, { channels: 1, slotMs, slots: part.slots })
  for (const p of r.problems.filter((x) => /silent|still sounds|not a number/.test(x))) console.log(`warning: ${p}`)
  return r.pcm
}

const SOUND_NAMES: Record<string, string> = { keys: 'chords', tine: 'ting', mallet: 'melody', bass: 'bass', kick: 'beat head', hat: 'shaker', rim: 'click', pulse: 'pulse', tic: 'brush tap', riser: 'riser' }
const SILENT = 1e-6

function keep(dir: string, file: string, bytes: Buffer): void {
  const tmp = join(dir, `.${file}.${process.pid}`)
  leftovers.add(tmp)
  writeFileSync(tmp, bytes)
  renameSync(tmp, join(dir, file))
  leftovers.delete(tmp)
}

async function ensureBand(st: Stage, set: string, again = false): Promise<ToneSet> {
  const dir = dirOf(set), s = readSet(dir)
  const gapsOf = (part: string) => Object.fromEntries(s.tunes.map((t) => [t.name, st.gaps(s, t, part)]))
  if (!again && s.band?.length && s.tunes.every((t) => s.band.every((b) => t.name in b.stems))) {
    if (s.band.every((b) => b.gaps)) return s
    return update(dir, (now) => { const next = { ...now, band: now.band.map((b) => ({ ...b, gaps: gapsOf(b.part) })) }; return { set: next, out: next } })!
  }
  for (const p of s.parts) st.place(p.voice, null)
  const band: Sound[] = []
  for (const part of st.parts) {
    const stems: Record<string, string | null> = {}
    for (const t of s.tunes) {
      const pcm = await st.tune(s, t, [part])
      stems[t.name] = peakOf(pcm) < SILENT ? null : `band.${part}.${t.name}.flac`
      if (stems[t.name]) keep(dir, stems[t.name]!, flac(pcm, 2))
    }
    if (Object.values(stems).some(Boolean)) band.push({ part, name: SOUND_NAMES[part] ?? part, stems, gaps: gapsOf(part) })
  }
  return update(dir, (now) => { const next = { ...now, band }; return { set: next, out: next } })!
}

type Made = { sprite: Pcm; stems: Record<string, Pcm> }

const LINE_FLOOR_PHON = 30
const scaled = (p: Pcm, k: number): Pcm => { const left = p.left.map((v) => v * k); return { rate: p.rate, left, right: p.right === p.left ? left : p.right.map((v) => v * k) } }

export function halfBars(p: Pcm, bars: number): number[] {
  const n = Math.floor(p.left.length / (bars * 2))
  return Array.from({ length: bars * 2 }, (_, i) => phonOf({ rate: p.rate, left: p.left.slice(i * n, (i + 1) * n), right: p.right.slice(i * n, (i + 1) * n) }))
}

export function lineOffsets(mine: Pcm, game: Pcm, bars: number): number[] {
  const g = halfBars(game, bars), m = halfBars(mine, bars), top = Math.max(...g)
  return g.flatMap((x, i) => (x > top - LINE_FLOOR_PHON ? [m[i] - x] : []))
}

function matchLine(made: Made, s: ToneSet, part: Part, dir: string): { lineGain: number; said: string } {
  const sound = s.band.find((b) => b.part === part.part)
  if (!sound) throw new Error(`the set's band has no ${part.part}; run refresh first`)
  const tunes = s.tunes.filter((t) => sound.stems[t.name]), game = Object.fromEntries(tunes.map((t) => [t.name, load(join(dir, sound.stems[t.name]!))]))
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  let k = 1
  for (let round = 0; round < 4; round++) {
    const off = mean(tunes.map((t) => mean(lineOffsets(scaled(made.stems[t.name], k), game[t.name], s.bars))))
    if (Math.abs(off) < 0.1) break
    k *= 10 ** (-off / 20)
  }
  for (const t of s.tunes) made.stems[t.name] = scaled(made.stems[t.name], k)
  const said = tunes.map((t) => { const o = lineOffsets(made.stems[t.name], game[t.name], s.bars); return `${t.name} ${mean(o) >= 0 ? '+' : ''}${mean(o).toFixed(1)} (half bars ${Math.min(...o).toFixed(1)} to ${Math.max(...o).toFixed(1)})` }).join(', ')
  return { lineGain: Number(k.toPrecision(4)), said }
}

async function stems(st: Stage, s: ToneSet, part: Part, pcm: Pcm, slotMs?: number, lineGain = 1): Promise<Made> {
  st.place(part.voice, pcm)
  const voices = slotMs === undefined ? undefined : { [part.voice]: { slotMs, ...(part.synth ? { slots: part.slots } : {}) } }
  const stand = part.synth ? { [part.part]: { voice: part.voice, k: lineGain, ...(typeof part.note === 'string' ? { slot: part.note } : {}), ...(part.synth.tone ? { tone: true } : {}) } } : undefined
  const out: Record<string, Pcm> = {}
  for (const t of s.tunes) out[t.name] = await st.tune(s, t, [part.part], voices, stand)
  st.place(part.voice, null)
  return { sprite: pcm, stems: out }
}

function commit(set: string, partName: string, rowKey: string, made: Made, v: Pick<Version, 'label' | 'how' | 'voice' | 'from' | 'hold' | 'slotMs' | 'gains' | 'lineGain'>, newRow?: Row): Version {
  const tmp = scratch(set)
  const temp = (tune: string | null) => join(tmp, tune === null ? `next.${process.pid}.sprite.wav` : `next.${process.pid}.stem.${tune}.flac`)
  const files: [string | null, Pcm, 1 | 2][] = [[null, made.sprite, 1], ...Object.entries(made.stems).map(([t, p]) => [t, p, 2] as [string, Pcm, 2])]
  for (const [k] of files) leftovers.add(temp(k))
  try {
    for (const [k, p, ch] of files) writeFileSync(temp(k), k === null ? encodeFloatWav(p, ch) : flac(p, ch))
    return place(set, partName, rowKey, made, v, files.map(([k]) => [k, temp(k)]), newRow)
  } finally {
    for (const [k] of files) forget(temp(k))
  }
}

function place(set: string, partName: string, rowKey: string, made: Made, v: Pick<Version, 'label' | 'how' | 'voice' | 'from' | 'hold' | 'slotMs' | 'gains' | 'lineGain'>, files: [string | null, string][], newRow?: Row): Version {
  const dir = dirOf(set)
  return update(dir, (s) => {
    let next = s
    const part = partOf(next, partName)
    if (newRow) {
      if (part.rows.some((r) => r.key === newRow.key)) throw new Error(`row ${newRow.key} is already in part ${partName}`)
      next = { ...next, parts: next.parts.map((p) => p === part ? { ...p, rows: [...p.rows, newRow] } : p) }
    }
    const row = rowOf(next, partName, rowKey)
    const id = nextId(row, (base) => existsSync(join(dir, `${partName}.${base}.wav`)))
    const base = `${partName}.${rowKey}.${id}`
    const version: Version = {
      id, ...v, at: new Date().toISOString(), sprite: `${base}.wav`,
      stems: Object.fromEntries(Object.keys(made.stems).map((t) => [t, `${base}.${t}.flac`])),
      shape: shapeOf(noteSlot({ ...part, slotMs: windowOf(part, v) }, made.sprite).left, made.sprite.rate, windowOf(part, v)),
    }
    next = appendVersion(next, partName, rowKey, version)
    for (const [k, from] of files) renameSync(from, join(dir, k === null ? version.sprite! : version.stems[k]))
    return { set: next, out: version }
  })!
}

export async function shape(set: string, partName: string, rowKey: string, voice: string, meta: Pick<Version, 'label' | 'how' | 'from' | 'hold'>, newRow?: Row, tools?: { band: Band; st: Stage }): Promise<Version> {
  const dir = dirOf(set)
  const band = tools?.band ?? await openBand()
  let st = tools?.st
  try {
    st ??= await staged(readSet(dir).commit)
    const s = await ensureBand(st, set)
    const part = partOf(s, partName), row = newRow ?? rowOf(s, partName, rowKey)
    const hold = part.synth ? part.hold : meta.hold ?? part.hold
    const open = await sprite(band, set, part, row, voice, hold, WINDOW_CAP_MS)
    const ring = Math.max(...part.slots.map((_, i) => ringMs(slotPcm(open, WINDOW_CAP_MS, i).left, open.rate, RING_FLOOR_DB)), part.synth ? part.hold + part.synth.release : 0)
    const slotMs = Math.min(WINDOW_CAP_MS, Math.ceil((ring + FADE_MS) / 10) * 10)
    if (ring + FADE_MS > WINDOW_CAP_MS) console.log(`warning: a note still rang ${WINDOW_CAP_MS / 1000} s after its strike, so its window stops it there`)
    const cut = cutSlots(open, WINDOW_CAP_MS, slotMs, part.slots.length, FADE_MS), span = part.synth ? Math.min(slotMs, SYNTH_SPAN_MS) : part.slotMs
    const want = part.synth ? equalOf(cut, slotMs, part.slots.length, span) : part.slots.map((_, i) => phonOf(slotPcm(gameSprite(dir, part), part.slotMs, i)))
    const { pcm, quiet, gains } = levelSlots(cut, slotMs, want, phonOf, span)
    for (const i of quiet) console.log(`warning: slot ${part.slots[i]} would need over ${LEVEL_MAX_DB} dB more than the instrument's other notes to match the game's; it gets their gain instead, so it stays as quiet as the instrument plays it`)
    const made = await stems(st, s, part, pcm, slotMs)
    const line = part.synth ? matchLine(made, s, part, dir) : null
    if (line) console.log(`the line in the tune against the game's, loudness as heard over the loop: ${line.said} phon`)
    return commit(set, partName, rowKey, made, { ...meta, voice, ...(part.synth ? {} : { hold }), slotMs, gains: gains.map((g) => Number((g * STRUDEL_GAIN).toPrecision(4))), ...(line ? { lineGain: line.lineGain } : {}) }, newRow)
  } finally {
    if (!tools) { await band.close(); await st?.close() }
  }
}

function newSet(): void {
  const set = named(words[1], 'set'), ref = need(flag('ref'), '--ref'), bed = need(flag('bed'), '--bed')
  const tunes = tunesOf(need(flag('tunes'), '--tunes'))
  const dir = dirOf(set)
  if (ROUTE_WORDS.includes(set)) throw new Error(`a set cannot be named ${set}: the page's routes use that word`)
  if (existsSync(join(dir, 'tones.json'))) throw new Error(`set ${set} already exists`)
  const commit = execFileSync('git', ['rev-parse', `${ref}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).trim()
  const music = execFileSync('git', ['show', `${commit}:client/music.ts`], { cwd: ROOT, encoding: 'utf8' })
  const m = music.match(new RegExp(`${bed}: \\{ bpm: (\\d+), bars: (\\d+)`))
  if (!m) throw new Error(`client/music.ts at ${ref} has no bed ${bed}`)
  mkdirSync(dir, { recursive: true })
  writeSet(dir, { why: flag('why') ?? '', ref, commit, bed, bars: Number(m[2]), loopMs: (Number(m[2]) * 240_000) / Number(m[1]), tunes, band: [], parts: [] })
  console.log(`made set ${set}: the ${bed} bed at ${ref} (${commit.slice(0, 7)}), heard ${tunes.map((t) => `${t.name} at ${t.intensity}`).join(', ')}`)
}

async function newSynthPart(): Promise<void> {
  const set = named(words[1], 'set'), partName = named(words[2], 'part'), hit = flag('hit')
  if (flag('voice') !== undefined) throw new Error('a part the game synthesizes has no band voice: leave out --voice')
  if (hit !== undefined && !NAME.test(hit)) throw new Error(`--hit must match ${NAME}`)
  const dir = dirOf(set), s = readSet(dir)
  if (s.parts.some((p) => p.part === partName)) throw new Error(`set ${set} already has a part ${partName}`)
  const st = await staged(s.commit)
  try {
    const sound = (await ensureBand(st, set)).band.find((b) => b.part === partName)
    if (!sound) throw new Error(`the ${s.bed} bed at ${s.ref} plays no ${partName} at this set's tunes`)
    if (partName in st.charts) throw new Error(`${partName} is a band voice at ${s.ref}: make the part with --voice ${partName}`)
    const line = st.line(s, partName)
    const slots: (number | string)[] = hit ? [hit] : line.pitches
    const note = hit ?? (flag('note') === undefined ? line.usual : midiOf(flag('note')!))
    if (!slots.includes(note)) throw new Error(`the ${partName} line never plays ${note}; it plays ${slots.join(' ')}`)
    const name = SOUND_NAMES[partName] ?? partName
    const game: Version = { id: '1', label: 'in the game', how: `the game's own synthesizer for the ${name}, client/music.ts at ${s.ref}`, voice: '', from: null, at: new Date().toISOString(), stems: Object.fromEntries(Object.entries(sound.stems).flatMap(([t, f]) => (f ? [[t, f]] : []))), shape: [] }
    const row: Row = { key: GAME, name: `${name}, as the game plays it`, about: `the game synthesizes the ${name}: client/music.ts at ${s.ref}`, sound: '', transpose: 0, notes: [], versions: [game], current: '1', chat: [] }
    const part: Part = { part: partName, about: flag('about') ?? '', voice: partName, synth: { release: line.release, ...(line.tone ? { tone: true as const } : {}) }, note, hold: line.hold, slotMs: Math.ceil((line.hold + line.release + FADE_MS) / 10) * 10, slots, gain: line.gain, current: GAME, rows: [row] }
    update(dir, (now) => ({ set: { ...now, parts: [...now.parts, part] }, out: null }))
    console.log(`made part ${partName} of ${set}, synthesized by the game: ${hit ? `one hit, ${hit}` : `pitches ${slots.join(' ')}`}; its longest note is held ${line.hold} ms and let go over ${line.release} ms${line.tone ? '; its notes change their filter as the bed rises, and every row follows it' : ''}`)
  } finally {
    await st.close()
  }
}

async function newPart(): Promise<void> {
  if (args.includes('--synth')) return newSynthPart()
  const set = named(words[1], 'set'), partName = named(words[2], 'part'), voiceName = named(flag('voice'), '--voice')
  const dir = dirOf(set), s = readSet(dir)
  if (s.parts.some((p) => p.part === partName)) throw new Error(`set ${set} already has a part ${partName}`)
  if (s.parts.some((p) => p.voice === voiceName)) throw new Error(`the voice ${voiceName} already plays a part of ${set}`)
  const st = await staged(s.commit)
  let added = false
  try {
    const chart = st.charts[voiceName]
    if (!chart || !('slots' in chart)) throw new Error(`${voiceName} is not a band voice at ${s.ref}`)
    const slots = [...chart.slots], named = slots.every((x) => typeof x === 'string')
    if (!named && slots.some((x) => typeof x !== 'number')) throw new Error(`${voiceName} mixes pitches and named hits`)
    const note = named ? flag('note') ?? slots[0] : midiOf(need(flag('note'), '--note'))
    if (!slots.includes(note)) throw new Error(`${voiceName} has no slot ${note}; its slots are ${slots.join(' ')}`)
    const ref = refChart(st.chartText(voiceName), chart.slotMs, slots.length)
    const own = st.sprite(voiceName)
    const part: Part = { part: partName, about: flag('about') ?? '', voice: voiceName, note, hold: ref.hold, slotMs: chart.slotMs, slots, gain: 1, current: GAME, rows: [] }
    update(dir, (now) => ({ set: { ...now, parts: [...now.parts, part] }, out: null }))
    added = true
    const row: Row = { key: GAME, name: `${voiceName}, as the game plays it`, about: `client/band/${voiceName}.strudel at ${s.ref}`, sound: ref.sound, transpose: chart.transpose ?? 0, notes: ref.notes, ...(ref.control ? { control: ref.control } : {}), versions: [], current: '1', chat: [] }
    const base = await ensureBand(st, set)
    const made = await stems(st, base, part, own)
    commit(set, partName, GAME, made, { label: 'in the game', how: `the ${voiceName} sprite the game plays at ${s.ref}, as it is`, voice: ref.voice, from: null }, row)
    const loudest = base.tunes.at(-1)!.name
    update(dir, (now) => ({ set: { ...now, parts: now.parts.map((p) => p.part === partName ? { ...p, gain: Math.round((peakOf(made.stems[loudest]) / peakOf(own)) * 10000) / 10000 } : p) }, out: null }))
    console.log(`made part ${partName} of ${set}, played by ${voiceName}: slots ${slots.join(' ')}, each held ${ref.hold} of ${chart.slotMs} ms`)
  } catch (e) {
    if (added) update(dir, (now) => ({ set: { ...now, parts: now.parts.filter((p) => p.part !== partName || p.rows.length) }, out: null }))
    throw e
  } finally {
    await st.close()
  }
}

async function newRow(): Promise<void> {
  const set = named(words[1], 'set'), partName = named(words[2], 'part'), sound = need(words[3], 'sound')
  if (!SOUND.test(sound)) throw new Error(`sound must match ${SOUND}`)
  const ns = flag('n') === undefined ? [] : flag('n')!.split(',').map(Number)
  if (isTune(readSet<AnySet>(dirOf(set)))) return tuneRow(set, partName, sound, ns)
  const s = readSet(dirOf(set)), part = partOf(s, partName)
  if (ns.some((n) => !(Number.isInteger(n) && n >= 0 && n < 64))) throw new Error('--n is a variant from 0 to 63, or one per slot separated by commas')
  if (ns.length > 1 && (pitched(part) || ns.length !== part.slots.length)) throw new Error(`--n takes one variant per slot only for a part of named hits; this one has ${part.slots.length} slots`)
  const tag = ns.length ? `-${ns.join('-')}` : ''
  let key = slug(`${sound}${tag}`)
  for (let i = 2; part.rows.some((r) => r.key === key); i++) key = slug(`${sound}${tag}-${i}`)
  const variants = ns.length ? ` ${ns.length > 1 ? 'variants' : 'variant'} ${ns.join(' and ')}` : ''
  const name = flag('name') ?? `${sound.replace(/_/g, ' ')}${variants ? `,${variants}` : ''}`
  const band = await openBand()
  let st: Stage | undefined
  try {
    st = await staged(s.commit)
    let row: Row
    if (pitched(part)) {
      const voice = `.s("${sound}")${ns.length ? `.n(${ns[0]})` : ''}${RELEASE}`
      const probe = await sprite(band, set, part, { notes: part.slots as number[] }, voice, part.hold, WINDOW_CAP_MS)
      const transpose = octaveOf(slotPcm(probe, WINDOW_CAP_MS, part.slots.indexOf(part.note)), part.note as number)
      row = {
        key, name,
        about: `${sound}${variants}, as Strudel loads it${transpose ? `; its recordings sound ${transpose > 0 ? 'an octave above' : 'an octave below'} the note asked, so it plays ${transpose > 0 ? 'an octave lower' : 'an octave higher'}` : ''}`,
        sound, transpose, notes: (part.slots as number[]).map((x) => x - transpose), versions: [], current: '1', chat: [],
      }
      const v = await shape(set, partName, key, voice, { label: 'as recorded', how: 'the recording as made, held for the note and let go over 100 ms', from: null }, row, { band, st })
      console.log(JSON.stringify({ row: key, version: v.id }))
    } else {
      const notes = part.slots.map((_, i) => ns[ns.length > 1 ? i : 0] ?? 0)
      row = { key, name, about: `${sound}${variants}, as Strudel loads it, one hit per slot (${part.slots.map((x, i) => `${x}: ${sound}:${notes[i]}`).join(', ')})`, sound, transpose: 0, notes, control: 'n', versions: [], current: '1', chat: [] }
      const v = await shape(set, partName, key, `.s("${sound}")${RELEASE}`, { label: 'as recorded', how: 'the recording as made, held as long as the game holds this part and let go over 100 ms', from: null }, row, { band, st })
      console.log(JSON.stringify({ row: key, version: v.id }))
    }
  } finally {
    await band.close()
    await st?.close()
  }
}

function synthVersion(set: string, from: string, layers: string, label: string, how: string): void {
  if (label.length > 40 || how.length > 600) throw new Error('--label or --how is too long')
  const { patch, said } = makePatch(set, from, layers, { label, how })
  console.log(`version ${patch.id} of the synth, from version ${from}:`)
  for (const line of said) console.log(`  ${line}`)
}

async function tuneVersion(set: string, partName: string, rowKey: string, from: string, voice: string, label: string, how: string, holdText: string | undefined): Promise<void> {
  if (holdText !== undefined) throw new Error('how long each note is held is the tune\'s, so --hold does not apply to a version of a tune set: let it ring longer with release, decay or sustain in the voice')
  const wrong = voiceError(voice)
  if (wrong) throw new Error(wrong)
  if (label.length > 40 || how.length > 600) throw new Error('--label or --how is too long')
  const s = readSet<TuneSet>(dirOf(set)), part = partIn(s, partName), row = rowOf(s, partName, rowKey)
  if (!row.versions.some((v) => v.id === from)) throw new Error(`row ${rowKey} has no version ${from}`)
  const band = await openBand()
  try {
    const { take, said } = await makeTake(band, set, partName, rowKey, voice, { label, how, from })
    console.log(`version ${take.id} of the ${part.sound} (${partName}), ${row.name}, from version ${from}:`)
    for (const line of said) console.log(`  ${line}`)
  } finally {
    await band.close()
  }
}

async function tuneRow(set: string, partName: string, sound: string, ns: number[]): Promise<void> {
  const s = readSet<TuneSet>(dirOf(set)), part = partIn(s, partName)
  if (part.part === SYNTH && cuesIn(s).some((c) => DERIVED.has(c))) throw new Error(`the game tunes ${cuesIn(s).filter((c) => DERIVED.has(c)).join(' and ')} to each guesser's place from its synth layers (client/sketch.ts), so its synth stays a synth: shape it with words`)
  const chart = chartFor(s, part)
  if (ns.some((n) => !(Number.isInteger(n) && n >= 0 && n < 64))) throw new Error('--n is a variant from 0 to 63, or one per hit separated by commas')
  if (ns.length > 1 && (!part.hits || ns.length !== part.slots.length)) throw new Error(`--n takes one variant per hit only for a sound of named hits; this one has ${part.slots.length}`)
  const tag = ns.length ? `-${ns.join('-')}` : ''
  let key = slug(`${sound}${tag}`)
  for (let i = 2; part.rows.some((r) => r.key === key); i++) key = slug(`${sound}${tag}-${i}`)
  const variants = ns.length ? ` ${ns.length > 1 ? 'variants' : 'variant'} ${ns.join(' and ')}` : ''
  const name = flag('name') ?? `${sound.replace(/_/g, ' ')}${variants ? `,${variants}` : ''}`
  const band = await openBand(), once = isCueSet(s), held = once ? '' : RELEASE
  try {
    let row: Instrument
    if (!part.hits) {
      const voice = `.s("${sound}")${ns.length ? `.n(${ns[0]})` : ''}`
      const probe = await renderNote(band, withSound(tuneText(chart), part.sound, { voice, level: 1, volume: 0 }), part.sound, false, part.note, part.heldMs)
      const up = octaveOf(probe, part.note as number)
      row = { key, name, about: `${sound}${variants}, as Strudel loads it${up ? `; its recordings sound ${up > 0 ? 'an octave above' : 'an octave below'} the note asked, so it plays ${up > 0 ? 'an octave lower' : 'an octave higher'}` : ''}`, sound, map: up ? { transpose: -up } : {}, versions: [], current: '1', chat: [] }
      const { take } = await makeTake(band, set, partName, key, `${voice}${held}`, { label: 'as recorded', how: once ? "the recording as made, each note played as the cue's lines play it" : 'the recording as made, held as the tune holds each note and let go over 100 ms', from: null }, row)
      console.log(JSON.stringify({ row: key, version: take.id }))
    } else {
      const notes = part.slots.map((_, i) => ns[ns.length > 1 ? i : 0] ?? 0)
      row = { key, name, about: `${sound}${variants}, as Strudel loads it, one hit each (${part.slots.map((x, i) => `${x}: ${sound}:${notes[i]}`).join(', ')})`, sound, map: once ? { slots: Object.fromEntries(part.slots.map((x, i) => [String(x), { n: notes[i] }])) } : mappingOf(part.slots, notes, true), versions: [], current: '1', chat: [] }
      const { take } = await makeTake(band, set, partName, key, `.s("${sound}")${held}`, { label: 'as recorded', how: once ? "the recording as made, each hit played as the cue's lines play it" : 'the recording as made, held as the tune holds each hit and let go over 100 ms', from: null }, row)
      console.log(JSON.stringify({ row: key, version: take.id }))
    }
  } finally {
    await band.close()
  }
}

async function newVersion(): Promise<void> {
  const set = named(words[1], 'set'), partName = named(words[2], 'part'), rowKey = named(words[3], 'row')
  const from = need(flag('from'), '--from'), label = need(flag('label'), '--label'), how = need(flag('how'), '--how')
  if (!VERSION.test(from)) throw new Error('--from is a version id')
  const any = readSet<AnySet>(dirOf(set)), row = isTune(any) ? any.parts.find((p) => p.part === partName)?.rows.find((r) => r.key === rowKey) : undefined
  if (row && isSynth(row)) {
    if (flag('voice') !== undefined) throw new Error('the synth row takes --layers, a JSON list of synth layers, not a Strudel voice')
    return synthVersion(set, from, need(flag('layers'), '--layers'), label, how)
  }
  if (flag('layers') !== undefined) throw new Error(`--layers is for the synth row (part ${SYNTH}, row ${SYNTH}); this row takes --voice`)
  const voice = need(flag('voice'), '--voice').trim()
  const holdText = flag('hold')
  if (isTune(readSet<AnySet>(dirOf(set)))) return tuneVersion(set, partName, rowKey, from, voice, label, how, holdText)
  if (holdText !== undefined && !(/^\d+$/.test(holdText) && Number(holdText) >= 20 && Number(holdText) <= WINDOW_CAP_MS / 2)) throw new Error(`--hold is a whole number of ms from 20 to ${WINDOW_CAP_MS / 2}`)
  if (!voice.startsWith('.s(') && !voice.startsWith('.sound(')) throw new Error('--voice starts with .s("<sound>") and chains Strudel controls')
  if (voice.length > 2000 || label.length > 40 || how.length > 600) throw new Error('--voice, --label or --how is too long')
  const dir = dirOf(set), s = readSet(dir), part = partOf(s, partName)
  const was = rowOf(s, partName, rowKey).versions.find((v) => v.id === from)
  if (!was) throw new Error(`row ${rowKey} has no version ${from}`)
  if (part.synth && holdText !== undefined) throw new Error(`the game decides how long each ${part.part} note is held (up to ${part.hold} ms, then let go over ${part.synth.release} ms), so --hold does not apply here: shape the sound, and the ring follows the music`)
  const v = await shape(set, partName, rowKey, voice, { label, how, from, hold: holdText === undefined ? holdOf(part, was) : Number(holdText) })
  const m = (x: Version) => measures(noteSlot({ ...part, slotMs: windowOf(part, x) }, load(join(dir, x.sprite!))), typeof part.note === 'number' ? hz(part.note) : null)
  const said = (x: Version) => (part.synth ? `held as the music holds each note, in a window of ${windowOf(part, x)} ms` : `held ${holdOf(part, x)} ms, rings in a window of ${windowOf(part, x)} ms`)
  console.log(`version ${v.id} of ${partName}/${rowKey}, from version ${from}: ${v.sprite}, heard in ${Object.keys(v.stems).join(', ')}`)
  console.log(`version ${from} is ${said(was)}; version ${v.id} is ${said(v)}. Each note is its own sound in the game, so the next note never cuts a ring; the window follows the ring by itself.`)
  const gaps = Object.entries(readSet(dir).band.find((b) => b.part === partName)?.gaps ?? {}).flatMap(([tune, g]) => (g ? [`${tune}: ${g.shortest === g.usual ? `${g.usual} ms` : `${g.shortest} ms at the closest, usually ${g.usual} ms`}, ${windowOf(part, v) > g.shortest ? 'so a note is still sounding when the next starts' : 'so a note is over before the next starts'}`] : []))
  if (gaps.length) console.log(`how far apart this part's notes start in each tune, against version ${v.id}'s ${windowOf(part, v)} ms: ${gaps.join('; ')}`)
  console.log(table([...(was.sprite ? [{ name: `from ${from}`, m: m(was) }] : []), { name: `new ${v.id}`, m: m(v) }]))
}

async function move(): Promise<void> {
  const from = named(words[1], 'set'), tune = flag('tune') ?? 'groove'
  if (!existsSync(join(dirOf(from), 'tones.json'))) throw new Error(`no set ${from}`)
  const t0 = Date.now()
  const { id, added } = await moveStructure(from, tune)
  console.log(`the ${from} set's rows and versions are in ${id} (${added.rows} rows and ${added.versions} versions added this run); the ${from} set itself is read, never written`)
  const band = await openBand()
  try {
    const { made, failed } = await makeAll(band, id)
    console.log(`made ${made} versions${failed.length ? `; ${failed.length} not made, run the move again to make them: ${failed.join('; ')}` : ''} in ${Math.round((Date.now() - t0) / 1000)} s`)
  } finally {
    await band.close()
  }
  const src = readSet<ToneSet>(dirOf(from)), dst = readSet<TuneSet>(dirOf(id))
  const { lines, lost } = compareMove(src, dst)
  for (const line of lines) console.log(line)
  const waiting = unmade(id).length
  console.log(lost || waiting ? `not finished: ${lost ? `${lost} kinds of work differ` : ''}${lost && waiting ? '; ' : ''}${waiting ? `${waiting} versions still to make` : ''}; run the move again` : `the ${from} set is all in ${id}, which the tone shaper shows as ${dst.name}`)
  if (lost || waiting) process.exitCode = 1
}

async function cues(): Promise<void> {
  const all = cueGroups(), wanted = words.slice(1).length ? words.slice(1) : all.map((g) => g.id)
  for (const w of wanted) if (!all.some((g) => g.id === w)) throw new Error(`no cue set ${w}: one of ${all.map((g) => g.id).join(', ')}`)
  const band = await openBand(), failed: string[] = []
  try {
    for (const g of all.filter((x) => wanted.includes(x.id))) {
      try {
        const { id, made, said } = await cueSet(g)
        const { made: n, failed: f } = await makeAll(band, id, () => {})
        failed.push(...f.map((x) => `${id} ${x}`))
        console.log(`${id}: ${made ? 'a new set' : 'the set was there'}${said.length ? `; ${said.join('; ')}` : ''}${n ? `, ${n} ${n === 1 ? 'version' : 'versions'} made` : ''}${f.length ? `, ${f.length} not made` : ''}`)
        if (!f.length) for (const line of pageMatches(id)) console.log(`  with every pick kept, the page's ${line}`)
      } catch (e) {
        failed.push(`${g.id}: ${(e as Error).message.split('\n')[0]}`)
      }
    }
  } finally {
    await band.close()
  }
  if (failed.length) throw new Error(`not finished, run it again: ${failed.join('; ')}`)
}

function volume(): void {
  const set = named(words[1], 'set'), partName = named(words[2], 'part'), text = need(words[3], 'a volume in dB')
  const db = /^[+-]?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
  const wrong = volumeError(db)
  if (wrong) throw new Error(`${wrong}, not ${text}`)
  const was = update<{ old: number; name: string; tune: boolean }, AnySet>(dirOf(set), (s) => {
    const whole = partName === CUE && isTune(s) && isCueSet(s)
    const old = whole ? (s as TuneSet).volume ?? 0 : s.parts.find((p) => p.part === partName)?.volume ?? 0
    const name = whole ? 'whole cue' : isTune(s) ? partIn(s, partName).sound : s.band.find((b) => b.part === partName)?.name ?? partName
    return { set: setVolume(s, partName, db), out: { old, name, tune: isTune(s) } }
  })!
  const said = (x: number) => (was.tune ? decibels(x) : x === 0 ? "0 dB (the game's mix)" : `${decibels(x)} over the game's mix`)
  console.log(`the ${was.name}${partName === CUE ? '' : ` (${partName})`} of ${set}: volume was ${said(was.old)}, now ${said(db)}`)
}

async function refresh(): Promise<void> {
  const set = named(words[1], 'set'), dir = dirOf(set)
  const flacOf = (file: string) => file.replace(/\.wav$/, '.flac')
  const st = await staged(readSet(dir).commit), gone: string[] = []
  try {
    const s = await ensureBand(st, set, true) as ToneSet & { base?: Record<string, string> }
    gone.push(...Object.values(s.base ?? {}))
    for (const part of s.parts) for (const r of part.rows) for (const v of r.versions) {
      if (!v.sprite) continue
      const made = await stems(st, s, part, load(join(dir, v.sprite)), v.slotMs, v.lineGain)
      for (const [t, file] of Object.entries(v.stems)) {
        keep(dir, flacOf(file), flac(made.stems[t], 2))
        if (file.endsWith('.wav')) gone.push(file)
      }
    }
  } finally {
    await st.close()
  }
  update(dir, (now) => {
    const { base: _base, silenced: _silenced, ...rest } = now as ToneSet & { base?: unknown; silenced?: unknown }
    return { set: { ...rest, parts: rest.parts.map((p) => ({ ...p, rows: p.rows.map((r) => ({ ...r, versions: r.versions.map((v) => ({ ...v, stems: Object.fromEntries(Object.entries(v.stems).map(([t, f]) => [t, flacOf(f)])) })) })) })) }, out: null }
  })
  for (const file of gone) rmSync(join(dir, file), { force: true })
  console.log(`refreshed ${set}: ${readSet(dir).band.map((b) => `${b.name} (${Object.entries(b.stems).filter(([, f]) => f).map(([t]) => t).join(', ')})`).join('; ')}`)
}

const WAVES = ['sine', 'triangle', 'square', 'sawtooth', 'supersaw', 'pulse']
const fileName = (path: string) => decodeURIComponent(path.split('/').at(-1) ?? path)

export function soundLines(entries: [string, unknown][], fonts: string[], query: string): string[] {
  const q = query.toLowerCase()
  if (WAVES.includes(q)) return [`${q}: a synthesizer waveform, pitched`]
  if (fonts.includes(q)) return [`${q}: a General MIDI soundfont instrument, pitched; it may have no recording at the highest or lowest notes`]
  const found = entries.find(([k]) => k.toLowerCase() === q)
  if (found) {
    const v = found[1]
    if (typeof v === 'string') return [`${q}: one recording, a hit: 0 ${fileName(v)}`]
    if (Array.isArray(v)) return [`${q}: ${v.length} ${v.length === 1 ? 'recording, a hit' : 'recordings, hits'}; --n picks one by its number:`, ...v.map((f, i) => `${i} ${fileName(String(f))}`)]
    return [`${q}: pitched recordings at ${Object.keys(v as object).join(' ')}`]
  }
  const near = [...new Set([...WAVES, ...fonts, ...entries.map(([k]) => k.toLowerCase())])].filter((k) => k.includes(q)).sort()
  const filed = [...new Set(entries.filter(([k, v]) => !k.toLowerCase().includes(q) && JSON.stringify(v).toLowerCase().includes(q)).map(([k]) => k.toLowerCase()))].sort()
  if (!near.length && !filed.length) return [`no sound is named ${q}, contains it, or has a recording named with it`]
  return [`no sound is named ${q}`, ...(near.length ? [`names containing it: ${near.join(' ')}`] : []), ...(filed.length ? [`sounds with a recording named with it: ${filed.join(' ')}`] : [])]
}

async function sounds(): Promise<void> {
  const maps = sampleMaps()
  if (!maps) throw new Error('the sample maps are not all in cache/band/instruments/: run npm run band once')
  const { default: gm } = await import('@strudel/soundfonts/gm.mjs')
  const entries = maps.flatMap(({ map }) => Object.entries(map as Record<string, unknown>).filter(([k]) => !k.startsWith('_') && SOUND.test(k.toLowerCase())))
  if (words[1]) return console.log(soundLines(entries, Object.keys(gm), words[1]).join('\n'))
  const pitched = new Set<string>([...WAVES, ...Object.keys(gm)])
  const unpitched = new Set<string>()
  for (const [k, v] of entries) (Array.isArray(v) || typeof v === 'string' ? unpitched : pitched).add(k.toLowerCase())
  console.log(JSON.stringify({ pitched: [...pitched].sort(), unpitched: [...unpitched].sort() }))
}

if (import.meta.main) {
  noPinning()
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => {
    for (const path of leftovers) rmSync(path, { recursive: true, force: true })
    process.exit(128 + (signal === 'SIGTERM' ? 15 : 2))
  })
  try {
    const command = words[0]
    if (command === 'new') newSet()
    else if (command === 'part') await newPart()
    else if (command === 'row') await newRow()
    else if (command === 'version') await newVersion()
    else if (command === 'volume') volume()
    else if (command === 'move') await move()
    else if (command === 'keep') keepSet(named(words[1], 'set'))
    else if (command === 'refresh') await refresh()
    else if (command === 'sounds') await sounds()
    else if (command === 'cues') await cues()
    else console.log(USAGE)
  } catch (err) {
    console.error((err as Error).message)
    process.exitCode = 1
  }
}
