import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decodeWav } from './bench/audio.ts'
import type { Pcm } from './bench/dsp.ts'
import { eventsOf as hapsOf } from './groove/events.ts'
import { BPM, STEPS, eventsOf, held, label, midiOf, num, panOf, tuneText, type Event, type Layer, type Pick, type Played } from './groove/tune.ts'
import { loopConvolve } from './groove/room.ts'
import { BAND_LIMIT_DB, BAND_RANGE_DB, NOTE_LIMIT_DB, NOTE_MS, bandGaps, noteGaps, worst } from './groove/tone.ts'
import { BED_SEED, LIMITER_MS, cutSlots, flac, fold, spriteChart, stage } from './tones/render.ts'
import { FADE_MS, WINDOW_CAP_MS } from './tones.ts'
import { readSet, type Part, type ToneSet } from './tones/set.ts'
import { open as openBand } from '../band/render.ts'
import { scratch as noPinning } from '../band/manifest.ts'
import { slotPcm } from '../band/slots.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const TUNE = join(ROOT, 'tools', 'qa', 'groove', 'groove.strudel')
const OUT = join(ROOT, '.qa', 'sound', 'groove')
const LEVELS = join(OUT, 'levels.json')
const BARS = 16
const TAIL_S = 6
const LEVEL_ROUNDS = 4
const LEVEL_TOL = 0.1
const NAMES: Record<string, string> = { keys: 'chords', tine: 'ting', mallet: 'melody', bass: 'bass', kick: 'beat head', hat: 'shaker', rim: 'click' }
const ORDER = ['keys', 'tine', 'mallet', 'bass', 'kick', 'hat', 'rim']
const BANDS = [{ name: 'bass', intensity: 0.3 }, { name: 'drums', intensity: 0.6 }, { name: 'full', intensity: 1 }]

type Game = { bar(bed: string, index: number, intensity: number, seed: number): Played[]; sixteenthOf(bed: string): number }
type Levels = { slotGain: Record<string, number[]>; level: Record<string, number> }

const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const setDir = () => { const d = flag('set'); if (!d) throw new Error('--set <the tone set folder whose picks the tune uses>'); return resolve(d) }

async function gameAt(commit: string): Promise<Game> {
  const dir = join(ROOT, 'cache', 'groove', 'src', commit)
  if (!existsSync(join(dir, 'client', 'music.ts'))) {
    mkdirSync(dir, { recursive: true })
    execFileSync('sh', ['-c', `git archive ${commit} client/music.ts client/synth.ts client/band/charts.ts shared/random.ts | tar -x -C "${dir}"`], { cwd: ROOT })
  }
  return import(pathToFileURL(join(dir, 'client', 'music.ts')).href) as Promise<Game>
}

const pickOf = (p: Part) => { const r = p.rows.find((x) => x.key === p.current) ?? p.rows[0]; return { row: r, v: r.versions.find((x) => x.id === r.current) ?? r.versions[0] } }
const levels = (): Levels => (existsSync(LEVELS) ? JSON.parse(readFileSync(LEVELS, 'utf8')) : { slotGain: {}, level: {} })

function picksOf(set: ToneSet, l: Levels): Pick[] {
  return ORDER.map((part) => {
    const p = set.parts.find((x) => x.part === part)!
    const { row, v } = pickOf(p)
    return { part, name: NAMES[part], voice: v.voice, notes: row.notes, ...(row.control ? { control: row.control } : {}), holdMs: v.hold ?? p.hold, chartMs: p.slotMs, slotGain: l.slotGain[part] ?? p.slots.map(() => 1), level: (l.level[part] ?? 1) * 10 ** ((p.volume ?? 0) / 20) }
  })
}

async function transcribe(set: ToneSet, l: Levels): Promise<{ text: string; events: Record<string, Event[]>; picks: Pick[]; game: Game }> {
  const game = await gameAt(set.commit)
  const bars = Array.from({ length: BARS }, (_, b) => game.bar('groove', b, 1, BED_SEED))
  const six = game.sixteenthOf('groove')
  const events = Object.fromEntries(ORDER.map((part) => [part, eventsOf(bars, part, six)]))
  const picks = picksOf(set, l)
  const synth = (part: string) => typeof events[part][0].layers[0].source === 'string'
  return { text: tuneText(picks, events, BARS, synth), events, picks, game }
}

type Onset = { at: number; value: string }
type Tone = { same: boolean; note: { at: number; gap: number }; band: { hz: number; gap: number }; median: number; byValue: [string, number][] }

function onsetsOf(events: Record<string, Event[]>, picks: Pick[]): Record<string, Onset[]> {
  const barMs = 240000 / BPM, six = barMs / STEPS
  return Object.fromEntries(picks.map((pick) => [pick.part, events[pick.part].map((e) => {
    const l = e.layers[0], synth = typeof l.source === 'string'
    const value = !synth ? String(pick.notes[Math.round((l.head ?? 0) / pick.chartMs)]) : e.layers.length > 1 ? pick.name : String(midiOf(l.freq ?? 440))
    return { at: e.bar * barMs + e.step * six + (e.step % 2 ? 0.2 * six : 0) + (l.delay ?? 0), value }
  })]))
}

function sendOf(events: Event[]): { kind: 'room' | 'hall'; amount: number; panned: boolean } | null {
  const l = events[0].layers[0], kind = l.room ? 'room' : l.hall ? 'hall' : null
  if (!kind) return null
  if (!events.every((e) => e.layers.every((x) => x[kind] === l[kind]))) throw new Error('a part sends its notes to the room at different amounts')
  return { kind, amount: l[kind]!, panned: events.some((e) => e.layers.some((x) => x.pan !== undefined)) }
}

const median = (xs: number[]) => [...xs].sort((a, c) => a - c)[Math.floor((xs.length - 1) / 2)]
const mono = (p: Pcm) => p.left.map((v, i) => (v + p.right[i]) / 2)

function toneOf(game: Float32Array, mine: Float32Array, onsets: Onset[], loopMs: number): Tone {
  const notes = noteGaps(game, mine, 48000, onsets.map((o) => o.at), loopMs)
  const bands = bandGaps(game, mine, 48000)
  const wrap = (t: number) => Math.round((((t % loopMs) + loopMs) % loopMs) * 1000) / 1000
  const gapAt = new Map(notes.map((n) => [n.at, n.gap]))
  const byValue = new Map<string, number[]>()
  for (const o of onsets) { const g = gapAt.get(wrap(o.at)); if (g !== undefined) byValue.set(o.value, [...(byValue.get(o.value) ?? []), g]) }
  const note = worst(notes), band = worst(bands)
  return { same: Math.abs(note.gap) <= NOTE_LIMIT_DB && Math.abs(band.gap) <= BAND_LIMIT_DB, note, band, median: median(notes.map((n) => n.gap)), byValue: [...byValue].map(([v, g]) => [v, median(g)] as [string, number]).sort(([a], [c]) => (Number(a) || 0) - (Number(c) || 0)) }
}

async function writeTune(): Promise<void> {
  const { text } = await transcribe(readSet(setDir()), levels())
  writeFileSync(TUNE, text)
  console.log(`wrote ${TUNE}: ${text.length} characters, ${text.split('\n').length} lines`)
}

type Row = { onset: number; value: string; length: number; gain: number; pan: number }

async function check(): Promise<number> {
  if (!existsSync(LEVELS) || !existsSync(join(OUT, 'tune.json'))) {
    console.log(`the renders are missing in ${OUT}: the tune's levels come from them, so run npm run groove -- render first`)
    return 1
  }
  const set = readSet(setDir()), { events, picks } = await transcribe(set, levels())
  const barMs = 240000 / BPM, six = barMs / STEPS
  const text = readFileSync(TUNE, 'utf8')
  const { haps } = await hapsOf(text, -0.02, BARS - 0.02)
  let wrong = 0
  picks.forEach((pick, i) => {
    const evs = events[pick.part], synth = typeof evs[0].layers[0].source === 'string'
    const top = Math.max(...evs.map((e) => e.layers[0].gain ?? 1))
    const want: Row[] = evs.flatMap((e) => e.layers.map((l: Layer, k) => {
      const onset = e.bar * barMs + e.step * six + (e.step % 2 ? 0.2 * six : 0) + (l.delay ?? 0)
      if (!synth) { const slot = Math.round((l.head ?? 0) / pick.chartMs); return { onset, value: String(pick.notes[slot]), length: pick.holdMs, gain: ((l.gain ?? 1) / top) * pick.slotGain[slot], pan: l.pan === undefined ? 0.5 : panOf(l.pan) } }
      return { onset, value: e.layers.length > 1 ? `${k}` : String(midiOf(l.freq ?? 440)), length: held(l), gain: k ? (l.gain ?? 1) / (e.layers[0].gain ?? 1) : (l.gain ?? 1) / top, pan: l.pan === undefined ? 0.5 : panOf(l.pan) }
    }))
    const sources = evs[0].layers.map((l) => `${l.source}:${l.freqTo ?? ''}`)
    const got: Row[] = haps.filter((h) => h.value.orbit === i + 1).map((h) => {
      const v = h.value, sub = sources.indexOf(`${v.s === 'white' ? 'noise' : v.s}:${v.freq ?? ''}`)
      const value = !synth ? String(pick.control === 'n' ? v.n : v.note) : evs[0].layers.length > 1 ? `${sub}` : String(v.note)
      const gain = synth && evs[0].layers.length > 1 && sub > 0 ? Number(v.velocity) : Number(v.gain)
      return { onset: h.begin * barMs, value, length: h.duration * barMs, gain: evs[0].layers[0].drive ? Number(v.postgain) / pick.level : gain, pan: v.pan === undefined ? 0.5 : Number(v.pan) }
    })
    if (!synth) got.splice(0, got.length, ...new Map(got.map((r) => [JSON.stringify(r), r])).values())
    const order = (a: Row, b: Row) => a.onset - b.onset || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0)
    want.sort(order)
    got.sort(order)
    const bad: string[] = []
    for (let k = 0; k < Math.max(want.length, got.length); k++) {
      const a = want[k], b = got[k]
      if (!a || !b) { bad.push(`${a ? 'missing' : 'extra'} note at ${num((a ?? b).onset)} ms`); continue }
      const off = [Math.abs(a.onset - b.onset) > 0.5 && `onset ${num(a.onset)} -> ${num(b.onset)} ms`, a.value !== b.value && `value ${a.value} -> ${b.value}`, Math.abs(a.length - b.length) > 0.5 && `length ${num(a.length)} -> ${num(b.length)} ms`, Math.abs(a.gain - b.gain) > 1e-3 * Math.max(1, a.gain) && `level ${num(a.gain)} -> ${num(b.gain)}`, Math.abs(a.pan - b.pan) > 1e-3 && `pan ${num(a.pan)} -> ${num(b.pan)}`].filter(Boolean)
      if (off.length) bad.push(`${num(a.onset)} ms: ${off.join(', ')}`)
    }
    wrong += bad.length
    console.log(`${pick.name}: ${want.length} notes in the sequencer, ${got.length} in the tune, ${bad.length} mismatched${bad.length ? `: ${bad.slice(0, 4).join('; ')}` : ''}`)
  })
  console.log(`${wrong} mismatches in ${BARS} bars`)
  return wrong + tone(set, picks, onsetsOf(events, picks))
}

const signed = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}`

function tone(set: ToneSet, picks: Pick[], onsets: Record<string, Onset[]>): number {
  const loopMs = (set.loopMs * BARS) / set.bars
  const use = Object.fromEntries(args.flatMap((a, i) => (args[i - 1] === '--use' ? [a.split('=')] : [])))
  console.log(`tone against the game's sound at the full band, his volume applied: each note's level over its first ${NOTE_MS} ms (or up to the next note), and the third-octave bands within ${BAND_RANGE_DB} dB of the game's loudest band; a sound is the same within ${NOTE_LIMIT_DB} dB on every note and ${BAND_LIMIT_DB} dB in every band`)
  let failed = 0
  for (const pick of picks) {
    const vol = set.parts.find((x) => x.part === pick.part)!.volume ?? 0
    const game = mono(load(OUT, `game.${pick.part}.full.flac`)).map((v) => v * 10 ** (vol / 20))
    const mine = mono(use[pick.part] ? load(ROOT, use[pick.part]) : load(OUT, `strudel.${pick.part}.flac`))
    const t = toneOf(game, mine, onsets[pick.part], loopMs)
    if (!t.same) failed++
    const values = t.byValue.length > 1 && t.byValue.length <= 12 ? `; median by ${pick.control === 'n' ? 'hit' : 'note'}: ${t.byValue.map(([v, g]) => `${v} ${signed(g)}`).join(', ')}` : ''
    console.log(`${t.same ? 'same' : 'OFF '}  ${pick.name}${use[pick.part] ? ` (${use[pick.part]})` : ''}: largest note gap ${signed(t.note.gap)} dB at ${(t.note.at / 1000).toFixed(2)} s, largest band gap ${signed(t.band.gap)} dB at ${Math.round(t.band.hz)} Hz${values}`)
  }
  console.log(failed ? `${failed} ${failed === 1 ? 'sound sits' : 'sounds sit'} off the game's` : 'every sound is the same as the game\'s within those bands')
  return failed
}

const load = (dir: string, f: string): Pcm => decodeWav(f.endsWith('.flac') ? execFileSync('ffmpeg', ['-loglevel', 'error', '-i', join(dir, f), '-f', 'wav', 'pipe:1'], { maxBuffer: 1 << 28 }) : readFileSync(join(dir, f)))
const rms = (x: Float32Array) => { let e = 0; for (const v of x) e += v * v; return Math.sqrt(e / Math.max(1, x.length)) }
const early = (p: Pcm, ms: number): Pcm => { const n = Math.round((ms / 1000) * p.rate), turn = (x: Float32Array) => { const y = new Float32Array(x.length); y.set(x.subarray(n)); y.set(x.subarray(0, n), x.length - n); return y }; return { rate: p.rate, left: turn(p.left), right: turn(p.right) } }
const alone = (text: string, name: string) => text.replace(/^([a-z_]+):/gm, (m, l) => (l === label(name) ? m : `_${l}:`))

async function render(): Promise<void> {
  const dir = setDir(), set = readSet(dir)
  mkdirSync(OUT, { recursive: true })
  const loop16 = { ...set, bars: BARS, loopMs: set.loopMs * (BARS / set.bars) }
  const loopS = loop16.loopMs / 1000
  const l = levels()
  const gameFile = (part: string, b: string) => `game.${part}.${b}.flac`
  const games: Record<string, Record<string, Pcm | null>> = {}
  const band = await openBand()
  try {
    for (const part of ORDER) {
      const p = set.parts.find((x) => x.part === part)!, { row, v } = pickOf(p)
      if (!v.sprite) continue
      const win = v.slotMs ?? p.slotMs, mine = load(dir, v.sprite)
      const open = v.gains ? null : await band.render(spriteChart(row.notes, v.hold ?? p.hold, WINDOW_CAP_MS, v.voice, row.control ?? 'note'), { channels: 1, slotMs: WINDOW_CAP_MS, slots: p.slots })
      const raw = open && cutSlots(open.pcm, WINDOW_CAP_MS, win, p.slots.length, FADE_MS)
      const g = v.gains ?? p.slots.map((_, i) => rms(slotPcm(mine, win, i).left) / rms(slotPcm(raw!, win, i).left))
      l.slotGain[part] = g.map((x) => Number((x / Math.max(...g)).toPrecision(5)))
    }
    if (!ORDER.every((part) => existsSync(join(OUT, gameFile(part, 'full'))))) {
      const st = await stage(set.commit)
      try {
        for (const part of ORDER) {
          const p = set.parts.find((x) => x.part === part)!, { v } = pickOf(p)
          if (v.sprite) st.place(p.voice, load(dir, v.sprite))
          const voices = v.slotMs && v.slotMs !== p.slotMs ? { [p.voice]: { slotMs: v.slotMs } } : undefined
          for (const b of BANDS) {
            const pcm = early(await st.tune(loop16, { name: b.name, intensity: b.intensity }, [part], voices), LIMITER_MS)
            if (rms(pcm.left) > 1e-6) writeFileSync(join(OUT, gameFile(part, b.name)), flac(pcm, 2))
          }
          if (v.sprite) st.place(p.voice, null)
        }
      } finally {
        await st.close()
      }
    }
    await gameAt(set.commit)
    const { events, picks } = await transcribe(set, l)
    for (const part of ORDER) games[part] = Object.fromEntries(BANDS.map((b) => [b.name, existsSync(join(OUT, gameFile(part, b.name))) ? load(OUT, gameFile(part, b.name)) : null]))
    const synth = (await import(pathToFileURL(join(ROOT, 'cache', 'groove', 'src', set.commit, 'client', 'synth.ts')).href)) as { impulse(kind: string, rate: number): Float32Array[] }
    const once = async (text: string, name: string) => {
      const r = await band.render(alone(text, name), { channels: 2, cycles: BARS, tail: TAIL_S })
      for (const problem of r.problems.filter((x) => !/true peak/.test(x))) console.log(`${name}: ${problem}`)
      return fold(r.pcm, 0, Math.round(loopS * r.pcm.rate))
    }
    const strudel = async (text: string, name: string, part: string): Promise<Pcm> => {
      const dry = await once(text, name), send = sendOf(events[part])
      if (!send) return dry
      const tap = mono(await once(text.replace(/\.pan\((?:"[^"]*"|[^)]*)\)/g, ''), name)).map((v) => v * send.amount * (send.panned ? Math.SQRT1_2 : 1))
      const [l, r] = synth.impulse(send.kind, dry.rate).map((h) => loopConvolve(tap, h))
      return { rate: dry.rate, left: dry.left.map((v, i) => v + l[i]), right: dry.right.map((v, i) => v + r[i]) }
    }
    const onsets = onsetsOf(events, picks)
    const made: Record<string, { game: Record<string, string | null>; strudel: string; tone: Tone; rounds: number; seconds: number }> = {}
    for (const part of ORDER) {
      const vol = set.parts.find((x) => x.part === part)!.volume ?? 0
      const game = mono(games[part].full!).map((v) => v * 10 ** (vol / 20))
      let pcm: Pcm | null = null, t: Tone | null = null, seconds = 0
      const offs: string[] = []
      for (;;) {
        const t0 = Date.now()
        pcm = await strudel((await transcribe(set, l)).text, NAMES[part], part)
        seconds = (Date.now() - t0) / 1000
        t = toneOf(game, mono(pcm), onsets[part], loopS * 1000)
        offs.push(signed(t.median))
        if (Math.abs(t.median) < LEVEL_TOL || offs.length >= LEVEL_ROUNDS) break
        l.level[part] = Number(((l.level[part] ?? 1) * 10 ** (-t.median / 20)).toPrecision(5))
      }
      writeFileSync(join(OUT, `strudel.${part}.flac`), flac(pcm!, 2))
      made[part] = { strudel: `strudel.${part}.flac`, game: Object.fromEntries(BANDS.map((b) => [b.name, games[part][b.name] ? gameFile(part, b.name) : null])), tone: t!, rounds: offs.length, seconds }
      console.log(`${t!.same ? 'same' : 'OFF '}  ${NAMES[part]}: median note gap ${offs.join(' then ')} dB over ${offs.length} renders of ${seconds.toFixed(1)} s; largest note gap ${signed(t!.note.gap)} dB, largest band gap ${signed(t!.band.gap)} dB at ${Math.round(t!.band.hz)} Hz`)
    }
    writeFileSync(LEVELS, JSON.stringify(l, null, 2) + '\n')
    const { text } = await transcribe(set, l)
    writeFileSync(TUNE, text)
    const whole = Date.now()
    await band.render(text, { channels: 2, cycles: BARS, tail: TAIL_S })
    console.log(`the whole tune rendered in ${((Date.now() - whole) / 1000).toFixed(1)} s`)
    const game = await gameAt(set.commit)
    const notesAt = (part: string, i: number) => Array.from({ length: BARS }, (_, b) => game.bar('groove', b, i, BED_SEED).filter((n) => n.part === part).map((n) => `${b}:${n.t}:${JSON.stringify(n.layers)}`)).flat()
    const thinner = Object.fromEntries(BANDS.map((b) => [b.name, ORDER.filter((part) => { const at = notesAt(part, b.intensity); return at.length > 0 && at.join() !== notesAt(part, 1).join() }).map((part) => NAMES[part])]))
    writeFileSync(join(OUT, 'tune.json'), JSON.stringify({
      ref: set.ref, bars: BARS, loopMs: loop16.loopMs, bands: BANDS, thinner,
      sounds: ORDER.map((part) => {
        const p = set.parts.find((x) => x.part === part)!, { row, v } = pickOf(p)
        const sources = [...new Set(game.bar('groove', 0, 1, BED_SEED).filter((n) => n.part === part).flatMap((n) => n.layers.map((x) => (x.source === 'noise' ? 'noise' : String(x.source)))))]
        const heard = v.sprite ? (row.key === 'game' ? 'the game\'s own recording' : `${row.name}, v${v.id} "${v.label}"`) : `the game's synth, rebuilt in Strudel: ${sources.join(' and ')}`
        return { part, name: NAMES[part], heard, volume: p.volume ?? 0, ...made[part] }
      }),
    }, null, 2) + '\n')
  } finally {
    await band.close()
  }
}

if (import.meta.main) {
  noPinning()
  try {
    const command = args[0]
    if (command === 'tune') await writeTune()
    else if (command === 'check') process.exitCode = (await check()) ? 1 : 0
    else if (command === 'render') await render()
    else console.log('npm run groove -- tune|check|render --set <tone set folder>\n  tune    writes tools/qa/groove/groove.strudel from the sequencer and the set\'s picks\n  check   compares the tune\'s notes with the sequencer\'s\n  render  renders each layer alone and the game\'s sounds to .qa/sound/groove/, levels the layers to the game\'s, and rewrites the tune')
  } catch (err) {
    console.error((err as Error).message)
    process.exitCode = 1
  }
}
