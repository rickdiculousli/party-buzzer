import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decodeWav } from './bench/audio.ts'
import type { Pcm } from './bench/dsp.ts'
import { eventsOf as hapsOf } from './groove/events.ts'
import { BPM, SIZES, STEPS, eventsOf, held, layoutsOf, loopOf, midiOf, num, panOf, tuneText, type Event, type Layer, type Layout, type Loop, type Pick, type Played, type Size } from './groove/tune.ts'
import { loopConvolve } from './groove/room.ts'
import { BAND_LIMIT_DB, BAND_RANGE_DB, NOTE_LIMIT_DB, NOTE_MS, bandGaps, noteGaps, worst } from './groove/tone.ts'
import { gameTap } from '../../client/music.ts'
import { BED_SEED, LIMITER_MS, cutSlots, flac, fold, spriteChart, stage } from './tones/render.ts'
import { FADE_MS, WINDOW_CAP_MS } from './tones.ts'
import { readSet, type Part, type ToneSet } from './tones/set.ts'
import { open as openBand } from '../band/render.ts'
import { codeOf } from '../band/loops.ts'
import { withShared } from '../band/shared.ts'
import { scratch as noPinning } from '../band/manifest.ts'
import { slotPcm } from '../band/slots.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const TUNE = join(ROOT, 'client', 'band', 'groove.strudel')
const LOOPS = join(ROOT, 'client', 'band', 'groove.ts')
const OUT = join(ROOT, '.qa', 'sound', 'groove')
const LEVELS = join(OUT, 'levels.json')
const BARS = 16
const TAIL_S = 6
const LEVEL_ROUNDS = 4
const LEVEL_TOL = 0.1
const NAMES: Record<string, string> = { keys: 'chords', tine: 'ting', mallet: 'melody', bass: 'bass', kick: 'beat head', hat: 'shaker', rim: 'click' }
const ORDER = ['keys', 'tine', 'mallet', 'bass', 'kick', 'hat', 'rim']
const AT: Record<Size, number> = { quiet: 0.1, bass: 0.3, drums: 0.6, full: 1 }

type Game = { bar(bed: string, index: number, intensity: number, seed: number): Played[]; sixteenthOf(bed: string): number }
type Levels = { slotGain: Record<string, number[]>; level: Record<string, number> }
type Score = { bySize: Record<Size, Record<string, Event[]>>; layouts: Layout[]; loops: Loop[]; text: string; picks: Pick[]; game: Game }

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
const synthPart = (events: Event[]) => typeof events[0].layers[0].source === 'string'

function picksOf(set: ToneSet, l: Levels): Pick[] {
  return ORDER.map((part) => {
    const p = set.parts.find((x) => x.part === part)!
    const { row, v } = pickOf(p)
    return { part, name: NAMES[part], voice: v.voice, notes: row.notes, ...(row.control ? { control: row.control } : {}), slots: p.slots, holdMs: v.hold ?? p.hold, chartMs: p.slotMs, slotGain: l.slotGain[part] ?? p.slots.map(() => 1), level: l.level[part] ?? 1, volume: p.volume ?? 0 }
  })
}

async function transcribe(set: ToneSet, l: Levels): Promise<Score> {
  const game = await gameAt(set.commit), six = game.sixteenthOf('groove')
  const bySize = Object.fromEntries(SIZES.map((size) => {
    const bars = Array.from({ length: BARS }, (_, b) => game.bar('groove', b, AT[size], BED_SEED))
    return [size, Object.fromEntries(ORDER.map((part) => [part, eventsOf(bars, part, six)]))]
  })) as Record<Size, Record<string, Event[]>>
  const picks = picksOf(set, l)
  const layouts = ORDER.flatMap((part) => layoutsOf(part, NAMES[part], Object.fromEntries(SIZES.map((s) => [s, bySize[s][part]])) as Record<Size, Event[]>, BARS))
  const tops = Object.fromEntries(ORDER.map((part) => [part, Math.max(...SIZES.flatMap((s) => bySize[s][part].map((e) => e.layers[0].gain ?? 1)))]))
  const text = tuneText(picks, layouts, BARS, (part) => synthPart(bySize.full[part]), tops, (part) => bySize.full[part])
  return { bySize, layouts, loops: layouts.map((x) => loopOf(x, NAMES[x.part])), text, picks, game }
}

type Onset = { at: number; value: string }
type Tone = { same: boolean; note: { at: number; gap: number }; band: { hz: number; gap: number }; median: number; byValue: [string, number][] }

function onsetsOf(events: Event[], pick: Pick): Onset[] {
  const barMs = 240000 / BPM, six = barMs / STEPS
  return events.map((e) => {
    const l = e.layers[0], synth = typeof l.source === 'string'
    const value = !synth ? String(pick.notes[Math.round((l.head ?? 0) / pick.chartMs)]) : e.layers.length > 1 ? pick.name : String(midiOf(l.freq ?? 440))
    return { at: e.bar * barMs + e.step * six + (e.step % 2 ? 0.2 * six : 0) + (l.delay ?? 0), value }
  })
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

const kept = () => (existsSync(LOOPS) ? (readFileSync(LOOPS, 'utf8').match(/export const ROOM: Room = '(game|tune)'/)?.[1] ?? 'game') : 'game')
const loopsText = (loops: Loop[]) => `export type Size = 'quiet' | 'bass' | 'drums' | 'full'\nexport type Loop = { name: string; sound: string; sizes: Size[]; bars: number; pan: number | null | 'stereo'; send: { kind: 'room' | 'hall'; amount: number } | null }\nexport type Room = 'game' | 'tune'\n\nexport const ROOM: Room = '${kept()}'\n\nexport const LOOPS: Loop[] = ${JSON.stringify(loops, null, 2)}\n`

async function writeTune(): Promise<void> {
  const { text, loops } = await transcribe(readSet(setDir()), levels())
  writeFileSync(TUNE, text)
  writeFileSync(LOOPS, loopsText(loops))
  console.log(`wrote ${TUNE} (${text.split('\n').length} lines) and ${LOOPS}: ${loops.map((x) => `${x.name} (${x.sizes.join(', ')}; ${x.bars} ${x.bars === 1 ? 'bar' : 'bars'}; ${x.pan === 'stereo' ? 'stereo' : 'mono'})`).join(', ')}`)
}

type Row = { onset: number; value: string; length: number; gain: number; pan: number }

async function check(): Promise<number> {
  if (!existsSync(LEVELS) || !existsSync(join(OUT, 'tune.json'))) {
    console.log(`the renders are missing in ${OUT}: the tune's levels come from them, so run npm run groove -- render first`)
    return 1
  }
  const set = readSet(setDir()), score = await transcribe(set, levels())
  const barMs = 240000 / BPM, six = barMs / STEPS
  const { haps } = await hapsOf(withShared(readFileSync(TUNE, 'utf8')), -0.02, BARS - 0.02)
  let wrong = 0
  for (const size of SIZES) {
    const said: string[] = []
    for (const pick of score.picks) {
      const evs = score.bySize[size][pick.part]
      const orbits = score.layouts.flatMap((x, i) => (x.part === pick.part && x.sizes.includes(size) ? [i + 1] : []))
      if (!evs.length && !orbits.length) continue
      const synth = synthPart(score.bySize.full[pick.part])
      const top = Math.max(...SIZES.flatMap((s) => score.bySize[s][pick.part].map((e) => e.layers[0].gain ?? 1)))
      const want: Row[] = evs.flatMap((e) => e.layers.map((l: Layer, k) => {
        const onset = e.bar * barMs + e.step * six + (e.step % 2 ? 0.2 * six : 0) + (l.delay ?? 0)
        if (!synth) { const slot = Math.round((l.head ?? 0) / pick.chartMs); return { onset, value: String(pick.notes[slot]), length: pick.holdMs, gain: ((l.gain ?? 1) / top) * pick.slotGain[slot], pan: l.pan === undefined ? 0.5 : panOf(l.pan) } }
        return { onset, value: e.layers.length > 1 ? `${k}` : String(midiOf(l.freq ?? 440)), length: held(l), gain: k ? (l.gain ?? 1) / (e.layers[0].gain ?? 1) : (l.gain ?? 1) / top, pan: l.pan === undefined ? 0.5 : panOf(l.pan) }
      }))
      const sources = score.bySize.full[pick.part][0].layers.map((l) => `${l.source}:${l.freqTo ?? ''}`)
      const drive = !!score.bySize.full[pick.part][0].layers[0].drive
      const got: Row[] = haps.filter((h) => orbits.includes(Number(h.value.orbit))).map((h) => {
        const v = h.value, sub = sources.indexOf(`${v.s === 'white' ? 'noise' : v.s}:${v.freq ?? ''}`)
        const value = !synth ? String(pick.control === 'n' ? v.n : v.note) : sources.length > 1 ? `${sub}` : String(v.note)
        const gain = synth && sources.length > 1 && sub > 0 ? Number(v.velocity) : drive ? 1 : Number(v.gain)
        return { onset: h.begin * barMs, value, length: h.duration * barMs, gain: (gain * Number(v.postgain)) / (pick.level * 10 ** (pick.volume / 20)), pan: v.pan === undefined ? 0.5 : Number(v.pan) }
      })
      if (!synth) got.splice(0, got.length, ...new Map(got.map((r) => [JSON.stringify(r), r])).values())
      const order = (x: Row, y: Row) => x.onset - y.onset || (x.value < y.value ? -1 : x.value > y.value ? 1 : 0)
      want.sort(order)
      got.sort(order)
      const bad: string[] = []
      for (let k = 0; k < Math.max(want.length, got.length); k++) {
        const x = want[k], y = got[k]
        if (!x || !y) { bad.push(`${x ? 'missing' : 'extra'} note at ${num((x ?? y).onset)} ms`); continue }
        const off = [Math.abs(x.onset - y.onset) > 0.5 && `onset ${num(x.onset)} -> ${num(y.onset)} ms`, x.value !== y.value && `value ${x.value} -> ${y.value}`, Math.abs(x.length - y.length) > 0.5 && `length ${num(x.length)} -> ${num(y.length)} ms`, Math.abs(x.gain - y.gain) > 1e-3 * Math.max(1, x.gain) && `level ${num(x.gain)} -> ${num(y.gain)}`, Math.abs(x.pan - y.pan) > 1e-3 && `pan ${num(x.pan)} -> ${num(y.pan)}`].filter(Boolean)
        if (off.length) bad.push(`${num(x.onset)} ms: ${off.join(', ')}`)
      }
      wrong += bad.length
      said.push(`${pick.name} ${want.length}${bad.length ? ` (${bad.length} off: ${bad.slice(0, 3).join('; ')})` : ''}`)
    }
    console.log(`notes at the ${size} size, sequencer against tune: ${said.join(', ')}`)
  }
  console.log(`${wrong} mismatches in ${BARS} bars at ${SIZES.length} sizes`)
  return wrong + tone(set, score)
}

const signed = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}`
const gameFile = (part: string, size: Size) => `game.${part}.${size}.flac`
const playedFile = (layer: string) => `strudel.${layer}.flac`
const sum = (xs: Float32Array[], n: number) => { const y = new Float32Array(n); for (const x of xs) for (let i = 0; i < n; i++) y[i] += x[i]; return y }

function tone(set: ToneSet, score: Score): number {
  const loopMs = (set.loopMs * BARS) / set.bars
  const use = Object.fromEntries(args.flatMap((a, i) => (args[i - 1] === '--use' ? [a.split('=')] : [])))
  console.log(`tone against the game's sound, his volume applied: each note's level over its first ${NOTE_MS} ms (or up to the next note), and the third-octave bands within ${BAND_RANGE_DB} dB of the game's loudest band; a sound is the same within ${NOTE_LIMIT_DB} dB on every note and ${BAND_LIMIT_DB} dB in every band`)
  let failed = 0
  for (const size of SIZES) for (const pick of score.picks) {
    const layers = score.layouts.filter((x) => x.part === pick.part && x.sizes.includes(size))
    if (!layers.length || !existsSync(join(OUT, gameFile(pick.part, size)))) continue
    const vol = set.parts.find((x) => x.part === pick.part)!.volume ?? 0
    const game = mono(load(OUT, gameFile(pick.part, size))).map((v) => v * 10 ** (vol / 20))
    const mine = sum(layers.map((x) => mono(use[x.name] ? load(ROOT, use[x.name]) : load(OUT, playedFile(x.name)))), game.length)
    const t = toneOf(game, mine, onsetsOf(score.bySize[size][pick.part], pick), loopMs)
    if (!t.same) failed++
    const values = t.byValue.length > 1 && t.byValue.length <= 12 ? `; median by ${pick.control === 'n' ? 'hit' : 'note'}: ${t.byValue.map(([v, g]) => `${v} ${signed(g)}`).join(', ')}` : ''
    console.log(`${t.same ? 'same' : 'OFF '}  ${pick.name} at ${size}${layers.some((x) => use[x.name]) ? ' (with a file given)' : ''}: largest note gap ${signed(t.note.gap)} dB at ${(t.note.at / 1000).toFixed(2)} s, largest band gap ${signed(t.band.gap)} dB at ${Math.round(t.band.hz)} Hz${values}`)
  }
  console.log(failed ? `${failed} ${failed === 1 ? 'sound sits' : 'sounds sit'} off the game's` : 'every sound is the same as the game\'s within those bands')
  return failed
}

const load = (dir: string, f: string): Pcm => decodeWav(f.endsWith('.flac') ? execFileSync('ffmpeg', ['-loglevel', 'error', '-i', join(dir, f), '-f', 'wav', 'pipe:1'], { maxBuffer: 1 << 28 }) : readFileSync(join(dir, f)))
const rms = (x: Float32Array) => { let e = 0; for (const v of x) e += v * v; return Math.sqrt(e / Math.max(1, x.length)) }
const early = (p: Pcm, ms: number): Pcm => { const n = Math.round((ms / 1000) * p.rate), turn = (x: Float32Array) => { const y = new Float32Array(x.length); y.set(x.subarray(n)); y.set(x.subarray(0, n), x.length - n); return y }; return { rate: p.rate, left: turn(p.left), right: turn(p.right) } }

export function played(dry: Pcm, loop: Loop, impulse: (kind: string, rate: number) => Float32Array[], tuneRoom: Float32Array[] | null = null): Pcm {
  const m = loop.pan === 'stereo' ? null : mono(dry)
  const th = typeof loop.pan === 'number' ? (loop.pan * Math.PI) / 2 : null
  const left = m ? (th === null ? m : m.map((v) => v * Math.cos(th))) : dry.left
  const right = m ? (th === null ? m : m.map((v) => v * Math.sin(th))) : dry.right
  if (!loop.send) return { rate: dry.rate, left, right }
  const [wl, wr] = tuneRoom
    ? tuneRoom.map((h, c) => loopConvolve((c ? right : left).map((v) => v * loop.send!.amount), h))
    : impulse(loop.send.kind, dry.rate).map((h) => loopConvolve((m ?? mono(dry)).map((v) => v * gameTap(loop)), h))
  return { rate: dry.rate, left: left.map((v, i) => v + wl[i]), right: right.map((v, i) => v + wr[i]) }
}

async function render(): Promise<void> {
  const dir = setDir(), set = readSet(dir)
  mkdirSync(OUT, { recursive: true })
  const loop16 = { ...set, bars: BARS, loopMs: set.loopMs * (BARS / set.bars) }
  const loopS = loop16.loopMs / 1000
  const l = levels()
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
    const missing = ORDER.flatMap((part) => SIZES.flatMap((size) => (existsSync(join(OUT, gameFile(part, size))) || existsSync(join(OUT, `${gameFile(part, size)}.silent`)) ? [] : [[part, size] as const])))
    if (missing.length) {
      const st = await stage(set.commit)
      try {
        for (const part of new Set(missing.map(([x]) => x))) {
          const p = set.parts.find((x) => x.part === part)!, { v } = pickOf(p)
          if (v.sprite) st.place(p.voice, load(dir, v.sprite))
          const voices = v.slotMs && v.slotMs !== p.slotMs ? { [p.voice]: { slotMs: v.slotMs } } : undefined
          for (const [, size] of missing.filter(([x]) => x === part)) {
            const pcm = early(await st.tune(loop16, { name: size, intensity: AT[size] }, [part], voices), LIMITER_MS)
            writeFileSync(join(OUT, rms(pcm.left) > 1e-6 ? gameFile(part, size) : `${gameFile(part, size)}.silent`), rms(pcm.left) > 1e-6 ? flac(pcm, 2) : '')
          }
          if (v.sprite) st.place(p.voice, null)
        }
      } finally {
        await st.close()
      }
    }
    const synth = (await import(pathToFileURL(join(ROOT, 'cache', 'groove', 'src', set.commit, 'client', 'synth.ts')).href)) as { impulse(kind: string, rate: number): Float32Array[] }
    const once = async (text: string, loop: Loop) => {
      const r = await band.render(codeOf(withShared(text), loop), { channels: 2, cycles: BARS, tail: TAIL_S })
      for (const problem of r.problems.filter((x) => !/true peak/.test(x))) console.log(`${loop.name}: ${problem}`)
      return played(fold(r.pcm, 0, Math.round(loopS * r.pcm.rate)), loop, synth.impulse)
    }
    const made: Record<string, Pcm> = {}
    for (const part of ORDER) {
      const vol = set.parts.find((x) => x.part === part)!.volume ?? 0
      const game = mono(load(OUT, gameFile(part, 'full'))).map((v) => v * 10 ** (vol / 20))
      const offs: string[] = []
      let seconds = 0
      for (;;) {
        const score = await transcribe(set, l), t0 = Date.now()
        const layers = score.loops.filter((x) => score.layouts.find((y) => y.name === x.name)!.part === part)
        for (const loop of layers) made[loop.name] = await once(score.text, loop)
        seconds = (Date.now() - t0) / 1000
        const full = layers.filter((x) => x.sizes.includes('full'))
        const t = toneOf(game, sum(full.map((x) => mono(made[x.name])), game.length), onsetsOf(score.bySize.full[part], score.picks.find((x) => x.part === part)!), loopS * 1000)
        offs.push(signed(t.median))
        if (Math.abs(t.median) < LEVEL_TOL || offs.length >= LEVEL_ROUNDS) break
        l.level[part] = Number(((l.level[part] ?? 1) * 10 ** (-t.median / 20)).toPrecision(5))
      }
      console.log(`${NAMES[part]}: median note gap at the full band ${offs.join(' then ')} dB, ${offs.length} rounds of ${seconds.toFixed(1)} s`)
    }
    writeFileSync(LEVELS, JSON.stringify(l, null, 2) + '\n')
    const score = await transcribe(set, l)
    writeFileSync(TUNE, score.text)
    writeFileSync(LOOPS, loopsText(score.loops))
    for (const [name, pcm] of Object.entries(made)) writeFileSync(join(OUT, playedFile(name)), flac(pcm, 2))
    const thinner = Object.fromEntries(SIZES.map((size) => [size, ORDER.filter((part) => score.bySize[size][part].length && JSON.stringify(score.bySize[size][part]) !== JSON.stringify(score.bySize.full[part])).map((part) => NAMES[part])]))
    writeFileSync(join(OUT, 'tune.json'), JSON.stringify({
      ref: set.ref, bars: BARS, loopMs: loop16.loopMs, bands: SIZES.map((name) => ({ name, intensity: AT[name] })), thinner,
      sounds: ORDER.map((part) => {
        const p = set.parts.find((x) => x.part === part)!, { row, v } = pickOf(p)
        const sources = [...new Set(score.bySize.full[part].flatMap((n) => n.layers.map((x) => (x.source === 'noise' ? 'noise' : String(x.source)))))]
        const heard = v.sprite ? (row.key === 'game' ? 'the game\'s own recording' : `${row.name}, v${v.id} "${v.label}"`) : `the game's synth, rebuilt in Strudel: ${sources.join(' and ')}`
        const pick = score.picks.find((x) => x.part === part)!
        const layers = score.layouts.filter((x) => x.part === part)
        const game = Object.fromEntries(SIZES.map((size) => [size, existsSync(join(OUT, gameFile(part, size))) ? gameFile(part, size) : null]))
        const full = mono(load(OUT, gameFile(part, 'full'))).map((x) => x * 10 ** ((p.volume ?? 0) / 20))
        const tone = toneOf(full, sum(layers.filter((x) => x.sizes.includes('full')).map((x) => mono(made[x.name])), full.length), onsetsOf(score.bySize.full[part], pick), loopS * 1000)
        return { part, name: NAMES[part], heard, volume: p.volume ?? 0, game, layers: layers.map((x) => ({ name: x.name, file: playedFile(x.name), sizes: x.sizes })), tone }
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
    else console.log('npm run groove -- tune|check|render --set <tone set folder>\n  tune    writes client/band/groove.strudel and its loops, client/band/groove.ts, from the sequencer and the set\'s picks\n  check   compares the tune\'s notes with the sequencer\'s at every band size, then each sound\'s tone with the game\'s\n  render  renders the game\'s sounds and each loop as the game plays it to .qa/sound/groove/, levels each sound to the game\'s, and rewrites the tune')
  } catch (err) {
    console.error((err as Error).message)
    process.exitCode = 1
  }
}
