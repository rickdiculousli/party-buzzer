import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decodeWav } from './bench/audio.ts'
import type { Pcm } from './bench/dsp.ts'
import { eventsOf as hapsOf } from './groove/events.ts'
import { BPM, STEPS, eventsOf, held, label, midiOf, num, panOf, tuneText, type Event, type Layer, type Pick, type Played } from './groove/tune.ts'
import { flac, fold, phonOf, spriteChart, stage } from './tones/render.ts'
import { readSet, type Part, type ToneSet } from './tones/set.ts'
import { open as openBand } from '../band/render.ts'
import { scratch as noPinning } from '../band/manifest.ts'
import { slotPcm } from '../band/slots.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const TUNE = join(ROOT, 'tools', 'qa', 'groove', 'groove.strudel')
const OUT = join(ROOT, '.qa', 'sound', 'groove')
const LEVELS = join(OUT, 'levels.json')
const BARS = 16
const SEED = 1
const TAIL_S = 6
const LEVEL_ROUNDS = 4
const LEVEL_TOL = 0.5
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
  const bars = Array.from({ length: BARS }, (_, b) => game.bar('groove', b, 1, SEED))
  const six = game.sixteenthOf('groove')
  const events = Object.fromEntries(ORDER.map((part) => [part, eventsOf(bars, part, six)]))
  const picks = picksOf(set, l)
  const synth = (part: string) => typeof events[part][0].layers[0].source === 'string'
  return { text: tuneText(picks, events, BARS, synth), events, picks, game }
}

async function writeTune(): Promise<void> {
  const { text } = await transcribe(readSet(setDir()), levels())
  writeFileSync(TUNE, text)
  console.log(`wrote ${TUNE}: ${text.length} characters, ${text.split('\n').length} lines`)
}

type Row = { onset: number; value: string; length: number; gain: number; pan: number }

async function check(): Promise<number> {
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
  return wrong
}

const load = (dir: string, f: string): Pcm => decodeWav(f.endsWith('.flac') ? execFileSync('ffmpeg', ['-loglevel', 'error', '-i', join(dir, f), '-f', 'wav', 'pipe:1'], { maxBuffer: 1 << 28 }) : readFileSync(join(dir, f)))
const rms = (x: Float32Array) => { let e = 0; for (const v of x) e += v * v; return Math.sqrt(e / Math.max(1, x.length)) }
const scaled = (p: Pcm, k: number): Pcm => ({ rate: p.rate, left: p.left.map((v) => v * k), right: p.right.map((v) => v * k) })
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
    if (!ORDER.every((part) => existsSync(join(OUT, gameFile(part, 'full'))))) {
      const st = await stage(set.commit)
      try {
        for (const part of ORDER) {
          const p = set.parts.find((x) => x.part === part)!, { row, v } = pickOf(p)
          if (v.sprite) {
            const win = v.slotMs ?? p.slotMs
            const raw = await band.render(spriteChart(row.notes, v.hold ?? p.hold, win, v.voice, row.control ?? 'note'), { channels: 1, slotMs: win, slots: p.slots })
            const mine = load(dir, v.sprite)
            const g = p.slots.map((_, i) => rms(slotPcm(mine, win, i).left) / rms(slotPcm(raw.pcm, win, i).left))
            l.slotGain[part] = g.map((x) => Number((x / Math.max(...g)).toPrecision(4)))
            st.place(p.voice, mine)
          }
          const voices = v.slotMs && v.slotMs !== p.slotMs ? { [p.voice]: { slotMs: v.slotMs } } : undefined
          for (const b of BANDS) {
            const pcm = await st.tune(loop16, { name: b.name, intensity: b.intensity }, [part], voices)
            if (rms(pcm.left) > 1e-6) writeFileSync(join(OUT, gameFile(part, b.name)), flac(pcm, 2))
          }
          if (v.sprite) st.place(p.voice, null)
        }
      } finally {
        await st.close()
      }
    }
    for (const part of ORDER) games[part] = Object.fromEntries(BANDS.map((b) => [b.name, existsSync(join(OUT, gameFile(part, b.name))) ? load(OUT, gameFile(part, b.name)) : null]))
    const strudel = async (text: string, name: string) => {
      const r = await band.render(alone(text, name), { channels: 2, cycles: BARS, tail: TAIL_S })
      for (const problem of r.problems.filter((x) => !/true peak/.test(x))) console.log(`${name}: ${problem}`)
      return fold(r.pcm, 0, Math.round(loopS * r.pcm.rate))
    }
    const made: Record<string, { game: Record<string, string | null>; strudel: string; phon: { game: number; strudel: number }; rounds: number; seconds: number }> = {}
    for (const part of ORDER) {
      const vol = set.parts.find((x) => x.part === part)!.volume ?? 0
      const target = phonOf(scaled(games[part].full!, 10 ** (vol / 20)))
      let pcm: Pcm | null = null, rounds = 0, seconds = 0
      const offs: string[] = []
      let was: { db: number; off: number } | null = null
      for (;;) {
        const t0 = Date.now()
        pcm = await strudel((await transcribe(set, l)).text, NAMES[part])
        seconds = (Date.now() - t0) / 1000
        const off = phonOf(pcm) - target, db = 20 * Math.log10(l.level[part] ?? 1)
        offs.push(off.toFixed(1))
        if (Math.abs(off) < LEVEL_TOL || ++rounds >= LEVEL_ROUNDS) break
        const slope = was && Math.abs(db - was.db) > 1e-3 ? Math.max(0.5, (off - was.off) / (db - was.db)) : 1
        was = { db, off }
        l.level[part] = Number((10 ** ((db - off / slope) / 20)).toPrecision(4))
      }
      console.log(`${NAMES[part]}: off by ${offs.join(', ')} phon`)
      writeFileSync(join(OUT, `strudel.${part}.flac`), flac(pcm!, 2))
      made[part] = { strudel: `strudel.${part}.flac`, game: Object.fromEntries(BANDS.map((b) => [b.name, games[part][b.name] ? gameFile(part, b.name) : null])), phon: { game: target, strudel: phonOf(pcm!) }, rounds: offs.length, seconds }
      console.log(`${NAMES[part]}: ${made[part].phon.strudel.toFixed(1)} phon over the loop against the game's ${target.toFixed(1)} (with his volume), after ${made[part].rounds} renders of ${seconds.toFixed(1)} s`)
    }
    writeFileSync(LEVELS, JSON.stringify(l, null, 2) + '\n')
    const { text } = await transcribe(set, l)
    writeFileSync(TUNE, text)
    const whole = Date.now()
    await band.render(text, { channels: 2, cycles: BARS, tail: TAIL_S })
    console.log(`the whole tune rendered in ${((Date.now() - whole) / 1000).toFixed(1)} s`)
    const game = await gameAt(set.commit)
    const notesAt = (part: string, i: number) => Array.from({ length: BARS }, (_, b) => game.bar('groove', b, i, SEED).filter((n) => n.part === part).map((n) => `${b}:${n.t}:${JSON.stringify(n.layers)}`)).flat()
    const thinner = Object.fromEntries(BANDS.map((b) => [b.name, ORDER.filter((part) => { const at = notesAt(part, b.intensity); return at.length > 0 && at.join() !== notesAt(part, 1).join() }).map((part) => NAMES[part])]))
    writeFileSync(join(OUT, 'tune.json'), JSON.stringify({
      ref: set.ref, bars: BARS, loopMs: loop16.loopMs, bands: BANDS, thinner,
      sounds: ORDER.map((part) => {
        const p = set.parts.find((x) => x.part === part)!, { row, v } = pickOf(p)
        const sources = [...new Set(game.bar('groove', 0, 1, SEED).filter((n) => n.part === part).flatMap((n) => n.layers.map((x) => (x.source === 'noise' ? 'noise' : String(x.source)))))]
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
