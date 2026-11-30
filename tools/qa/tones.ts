import { execFileSync } from 'node:child_process'
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { BEDS, bar, sixteenthOf, type Bed } from '../../client/music.ts'
import type { Layer, Recipe } from '../../client/synth.ts'
import { decodeWav, encodeWav } from './bench/audio.ts'
import { energySpectrum, mid, type Pcm } from './bench/dsp.ts'
import { measures, table, type Measures } from './tones/measure.ts'
import { NAME, SOUND, VERSION, appendVersion, nextId, readSet, rowOf, slug, update, type Hit, type Part, type Row, type ToneSet, type Version } from './tones/set.ts'
import { sampleMaps } from '../band/reference.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const TONES = join(ROOT, '.qa', 'sound', 'tones')
const LEAD_MS = 20
const RELEASE = '.release(.1)'
const TOL = 0.5

const USAGE = `npm run tones -- <command>

  new <set> --part <name> --about "<plain words>" --note <pitch|none> --demo <bed:<bed>@<intensity>:<part> | "<pitch|x>:<ms> ..."> [--reference <recipe.json#key>] [--hold <ms>] [--why "<plain words>"]
      a new set, or a new part in a set, with the synthesized reference rendered through the game's engine
  row <set> <part> <sound> [--n <variant>]
      a new row in a part, its first version the recording as made
  version <set> <part> <row> --from <version id> --voice "<Strudel controls>" --label "<two or three words>" --how "<plain words>"
      a new version of a row: the note and the five-note demo with those controls, each levelled to the part's reference
  sounds
      the sounds a row can be made from, as JSON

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
const fmt = (v: number) => String(Math.round(v * 10000) / 10000)

function bedHits(spec: string): { hits: Hit[]; recipes: Recipe[] } {
  const m = spec.match(/^bed:([a-z]+)@([0-9.]+):([a-z]+)$/)
  if (!m) throw new Error(`--demo bed:<bed>@<intensity>:<part>, not ${spec}`)
  const [, bed, intensity, part] = m
  const len = sixteenthOf(bed as Bed) * 16
  const found: { t: number; layers: Layer[] }[] = []
  for (let b = 0; b < 16 && found.length < 5; b++)
    for (const n of bar(bed as Bed, b, Number(intensity), 1)) if (n.part === part && found.length < 5) found.push({ t: (b * len + n.t) * 1000, layers: n.layers })
  if (found.length < 5) throw new Error(`the ${part} of bed ${bed} plays ${found.length} notes in 16 bars`)
  const pitched = typeof found[0].layers[0].freq === 'number' && part !== 'rim' && part !== 'hat' && part !== 'kick' && part !== 'tic'
  return {
    hits: found.map((f) => ({ midi: pitched ? Math.round(69 + 12 * Math.log2(f.layers[0].freq! / 440)) : null, at: Math.round(f.t - found[0].t) })),
    recipes: found.map((f) => f.layers.map((l) => ({ ...l, gain: (l.gain ?? 1) / BEDS[bed as Bed].level }))),
  }
}

function listHits(spec: string): Hit[] {
  const hits = spec.trim().split(/\s+/).map((w) => {
    const [p, at] = w.split(':')
    if (at === undefined || !/^\d+$/.test(at)) throw new Error(`a demo hit is <pitch|x>:<ms>, not ${w}`)
    return { midi: p === 'x' ? null : midiOf(p), at: Number(at) }
  })
  if (hits.length !== 5) throw new Error('a demo is five hits')
  return hits
}

const dry = (r: Recipe, delay = 0, ratio = 1): Recipe => r.map((l) => {
  const { room: _room, hall: _hall, pan: _pan, ...rest } = l as Layer & { room?: number; hall?: number }
  return { ...rest, delay: (l.delay ?? 0) + delay, ...(l.freq ? { freq: l.freq * ratio } : {}), ...(l.freqTo ? { freqTo: l.freqTo * ratio } : {}) }
})

function pattern(hits: Hit[], hold: number, transpose: number): { cycleMs: number; code: string } {
  const cycleMs = LEAD_MS + hits.at(-1)!.at + hold + 300
  const one = (h: Hit) => {
    const step = h.midi === null ? 'x' : String(h.midi - transpose)
    return `${h.midi === null ? 's' : 'note'}("~@${LEAD_MS + h.at} ${step}@${hold} ~@${cycleMs - LEAD_MS - h.at - hold}")`
  }
  return { cycleMs, code: hits.length === 1 ? one(hits[0]) : `stack(\n  ${hits.map(one).join(',\n  ')}\n)` }
}

export function chart(hits: Hit[], hold: number, transpose: number, voice: string, gain: number): string {
  const p = pattern(hits, hold, transpose)
  return `setcpm(60/${fmt(p.cycleMs / 1000)})\n\n$: ${p.code}${voice}.gain(${fmt(gain)})\n`
}

function render(targets: string[], out: string): void {
  execFileSync('node', ['tools/qa/bench.ts', 'look', ...targets, '--cycles', '1', '--tail', '.5', '--mono', '--brief', '--out', out], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] })
}

const load = (path: string): Pcm => decodeWav(readFileSync(path))
const phonOf = (path: string) => measures(load(path), null).phon

export function monoTo(from: string, to: string): void {
  const p = load(from)
  let apart = 0
  for (let i = 0; i < p.left.length; i++) apart = Math.max(apart, Math.abs(p.left[i] - p.right[i]))
  if (apart > 1e-4) throw new Error(`${from} differs between its channels by ${apart}`)
  const tmp = `${to}.${process.pid}.tmp`
  writeFileSync(tmp, encodeWav(p, 1))
  copyFileSync(tmp, to, constants.COPYFILE_EXCL)
  rmSync(tmp)
}

type Made = { note: string; demo: string; gain: number; demoGain: number }

export function levelled(set: string, part: Part, row: Pick<Row, 'transpose' | 'hold'>, voice: string, base: string, gains: { gain: number; demoGain: number }, refs: { note: number; demo: number }): Made {
  const cache = join(ROOT, 'cache', 'tones', set), out = join(cache, 'out')
  mkdirSync(out, { recursive: true })
  const hold = row.hold ?? part.hold ?? 340, transpose = row.transpose ?? 0
  const one: Hit[] = [{ midi: part.note ?? null, at: 0 }]
  const want = { note: refs.note, demo: refs.demo }
  const g = { note: gains.gain, demo: gains.demoGain }
  const file = { note: join(cache, `${base}.strudel`), demo: join(cache, `${base}.demo.strudel`) }
  let todo: ('note' | 'demo')[] = ['note', 'demo']
  for (let round = 0; round < 5 && todo.length; round++) {
    for (const k of todo) writeFileSync(file[k], chart(k === 'note' ? one : part.demo!.hits, hold, transpose, voice, g[k]))
    render(todo.map((k) => file[k]), out)
    todo = todo.filter((k) => {
      const off = want[k] - phonOf(join(out, `${base}${k === 'demo' ? '.demo' : ''}.wav`))
      if (Math.abs(off) <= TOL) return false
      g[k] *= 10 ** (off / 20)
      return true
    })
  }
  if (todo.length) throw new Error(`could not level ${todo.join(' and ')} of ${base} to within ${TOL} phon`)
  return { note: join(out, `${base}.wav`), demo: join(out, `${base}.demo.wav`), gain: g.note, demoGain: g.demo }
}

export function referencePhon(dir: string, part: Part): { note: number; demo: number } {
  const synth = part.rows.find((r) => r.key === 'synth')?.versions[0]
  if (!synth?.demo) throw new Error(`part ${part.part} has no synthesizer reference with a demo`)
  return { note: phonOf(join(dir, synth.file)), demo: phonOf(join(dir, synth.demo)) }
}

function commit(dir: string, set: string, partName: string, rowKey: string, made: Made, v: Omit<Version, 'id' | 'file' | 'demo' | 'at'>, newRow?: Row): Version {
  const cache = join(ROOT, 'cache', 'tones', set)
  return update(dir, (s) => {
    let next = s
    if (newRow) {
      const part = next.parts.find((p) => p.part === partName)!
      if (part.rows.some((r) => r.key === newRow.key)) throw new Error(`row ${newRow.key} is already in part ${partName}`)
      next = { ...next, parts: next.parts.map((p) => p === part ? { ...p, rows: [...p.rows, newRow] } : p) }
    }
    const row = rowOf(next, partName, rowKey)
    const id = nextId(row, (base) => existsSync(join(dir, `${partName}.${base}.wav`)) || existsSync(join(dir, `${partName}.${base}.demo.wav`)))
    const base = `${partName}.${rowKey}.${id}`
    const version: Version = { id, file: `${base}.wav`, demo: `${base}.demo.wav`, ...v, at: new Date().toISOString() }
    next = appendVersion(next, partName, rowKey, version)
    monoTo(made.note, join(dir, version.file))
    monoTo(made.demo, join(dir, version.demo!))
    for (const [from, to] of [[made.note.replace(/\/out\/([^/]+)\.wav$/, '/$1.strudel'), `${base}.strudel`], [made.demo.replace(/\/out\/([^/]+)\.wav$/, '/$1.strudel'), `${base}.demo.strudel`]])
      if (existsSync(from)) renameSync(from, join(cache, to))
    return { set: next, out: version }
  })!
}

function octaveOf(path: string, midi: number): number {
  const p = load(path), { power, hz: bin } = energySpectrum(mid(p), p.rate)
  const near = (f: number) => { let e = 0; for (let k = Math.floor((f * 0.944) / bin); k <= Math.ceil((f * 1.059) / bin) && k < power.length; k++) e += power[k]; return e }
  const at = near(hz(midi)), up = near(hz(midi + 12)), down = near(hz(midi - 12))
  return up > 4 * at ? 12 : down > 4 * at ? -12 : 0
}

function newSet(): void {
  const set = named(words[1], 'set'), partName = named(flag('part'), '--part')
  const about = need(flag('about'), '--about'), demoSpec = need(flag('demo'), '--demo')
  const noteText = need(flag('note'), '--note')
  const note = noteText === 'none' ? null : midiOf(noteText)
  const hold = Number(flag('hold') ?? 340)
  const dir = join(TONES, set), cache = join(ROOT, 'cache', 'tones', set)
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(cache, 'out'), { recursive: true })
  if (existsSync(join(dir, 'tones.json')) && readSet(dir).parts.some((p) => p.part === partName)) throw new Error(`set ${set} already has a part ${partName}`)

  const fromBed = demoSpec.startsWith('bed:') ? bedHits(demoSpec) : null
  const hits = fromBed?.hits ?? listHits(demoSpec)
  let single: Recipe
  const ref = flag('reference')
  if (ref) {
    const [file, key] = ref.split('#')
    const json = JSON.parse(readFileSync(file, 'utf8'))
    single = key ? json[key] : json
    if (!Array.isArray(single)) throw new Error(`${ref} is not a recipe (an array of layers)`)
  } else if (fromBed) {
    const first = fromBed.recipes[0], f = first[0].freq
    single = note !== null && f ? dry(first, 0, hz(note) / f) : first
  } else throw new Error('a part with a written demo needs --reference')
  const demo: Recipe = hits.flatMap((h, i) => fromBed ? dry(fromBed.recipes[i], h.at) : dry(single, h.at, h.midi !== null && note !== null ? hz(h.midi) / hz(note) : 1))
  const recipes = join(cache, `${partName}.synth.json`)
  writeFileSync(recipes, JSON.stringify({ note: dry(single), demo }, null, 1))
  execFileSync('node', ['tools/qa/bench.ts', 'look', `recipe:${recipes}#note`, `recipe:${recipes}#demo`, '--brief', '--out', join(cache, 'out')], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] })

  const part: Part = { part: partName, about, note, hold, demo: { from: demoSpec, hits }, rows: [] }
  const synth: Row = { key: 'synth', name: 'synthesizer', about: 'what plays today', versions: [] }
  update(dir, (s) => {
    const next: ToneSet = { why: s.why || flag('why') || '', parts: [...s.parts.filter((p) => p.part !== partName), { ...part, rows: [synth] }] }
    const version: Version = { id: '1', file: `${partName}.synth.wav`, demo: `${partName}.synth.demo.wav`, label: 'now', how: ref ? `the recipe ${ref}, dry and centred` : `the ${demoSpec.split(':').pop()} of the ${demoSpec.slice(4).split('@')[0]} bed as client/music.ts plays it, dry and centred`, from: null, at: new Date().toISOString() }
    monoOrCopy(join(cache, 'out', `${partName}.synth-note.wav`), join(dir, version.file))
    monoOrCopy(join(cache, 'out', `${partName}.synth-demo.wav`), join(dir, version.demo!))
    return { set: appendVersion(next, partName, 'synth', version), out: null }
  })
  console.log(`made part ${partName} of ${set}: ${hits.map((h) => `${h.midi ?? 'x'}@${h.at}`).join(' ')}`)
}

function monoOrCopy(from: string, to: string): void {
  const p = load(from)
  const both = p.left.map((v, i) => (v + p.right[i]) / 2)
  const tmp = `${to}.${process.pid}.tmp`
  writeFileSync(tmp, encodeWav({ rate: p.rate, left: both, right: both }, 1))
  renameSync(tmp, to)
}

function newRow(): void {
  const set = named(words[1], 'set'), partName = named(words[2], 'part'), sound = need(words[3], 'sound')
  if (!SOUND.test(sound)) throw new Error(`sound must match ${SOUND}`)
  const n = flag('n') === undefined ? undefined : Number(flag('n'))
  if (n !== undefined && !(Number.isInteger(n) && n >= 0 && n < 64)) throw new Error('--n is a whole number from 0 to 63')
  const dir = join(TONES, set), s = readSet(dir)
  const part = s.parts.find((p) => p.part === partName)
  if (!part) throw new Error(`set ${set} has no part ${partName}`)
  let key = slug(`${sound}${n === undefined ? '' : `-${n}`}`)
  for (let i = 2; part.rows.some((r) => r.key === key); i++) key = slug(`${sound}${n === undefined ? '' : `-${n}`}-${i}`)
  const voice = `.s("${sound}")${n === undefined ? '' : `.n(${n})`}${RELEASE}`
  const refs = referencePhon(dir, part)
  let transpose = 0
  if (part.note !== null && part.note !== undefined) {
    const probe = `${partName}.${key}.probe-${process.pid}`, cache = join(ROOT, 'cache', 'tones', set)
    mkdirSync(join(cache, 'out'), { recursive: true })
    writeFileSync(join(cache, `${probe}.strudel`), chart([{ midi: part.note, at: 0 }], part.hold ?? 340, 0, voice, 1))
    render([join(cache, `${probe}.strudel`)], join(cache, 'out'))
    transpose = octaveOf(join(cache, 'out', `${probe}.wav`), part.note)
    rmSync(join(cache, `${probe}.strudel`))
  }
  const row: Row = { key, name: `${sound.replace(/_/g, ' ')}${n === undefined ? '' : `, variant ${n}`}`, about: `${sound}${n === undefined ? '' : ` n ${n}`}, as Strudel loads it${transpose ? `; its recordings sound ${transpose > 0 ? 'an octave above' : 'an octave below'} the note asked, so it plays ${transpose > 0 ? 'an octave lower' : 'an octave higher'}` : ''}`, sound, transpose, versions: [], chat: [] }
  const made = levelled(set, part, row, voice, `${partName}.${key}.next-${process.pid}`, { gain: 1, demoGain: 1 }, refs)
  const v = commit(dir, set, partName, key, made, { label: 'as recorded', how: 'the recording as made, held for the note and let go over 100 ms', voice, from: null, gain: made.gain, demoGain: made.demoGain }, row)
  console.log(JSON.stringify({ row: key, version: v.id }))
}

function newVersion(): void {
  const set = named(words[1], 'set'), partName = named(words[2], 'part'), rowKey = named(words[3], 'row')
  const from = need(flag('from'), '--from'), voice = need(flag('voice'), '--voice').trim()
  const label = need(flag('label'), '--label'), how = need(flag('how'), '--how')
  if (!VERSION.test(from)) throw new Error('--from is a version id')
  if (!voice.startsWith('.s(') && !voice.startsWith('.sound(')) throw new Error('--voice starts with .s("<sound>") and chains Strudel controls')
  if (voice.length > 2000 || label.length > 40 || how.length > 600) throw new Error('--voice, --label or --how is too long')
  const dir = join(TONES, set), s = readSet(dir)
  const part = s.parts.find((p) => p.part === partName)
  if (!part) throw new Error(`set ${set} has no part ${partName}`)
  const row = rowOf(s, partName, rowKey), was = row.versions.find((v) => v.id === from)
  if (!was) throw new Error(`row ${rowKey} has no version ${from}`)
  if (!part.demo) throw new Error(`part ${partName} has no demo, so it cannot take versions`)
  const made = levelled(set, part, row, voice, `${partName}.${rowKey}.next-${process.pid}`, { gain: was.gain ?? 1, demoGain: was.demoGain ?? was.gain ?? 1 }, referencePhon(dir, part))
  const v = commit(dir, set, partName, rowKey, made, { label, how, voice, from, gain: made.gain, demoGain: made.demoGain })
  const hzOf = part.note === null || part.note === undefined ? null : hz(part.note)
  const m = (file: string): Measures => measures(load(join(dir, file)), hzOf)
  console.log(`version ${v.id} of ${partName}/${rowKey}, from version ${from}: ${v.file}, ${v.demo}`)
  console.log(table([{ name: `from ${from}`, m: m(was.file) }, { name: `new ${v.id}`, m: m(v.file) }]))
}

async function sounds(): Promise<void> {
  const maps = sampleMaps()
  if (!maps) throw new Error('the sample maps are not all in cache/band/instruments/: run npm run band once')
  const { default: gm } = await import('@strudel/soundfonts/gm.mjs')
  const pitched = new Set<string>(['sine', 'triangle', 'square', 'sawtooth', 'supersaw', 'pulse', ...Object.keys(gm)])
  const unpitched = new Set<string>()
  for (const { map } of maps) for (const [k, v] of Object.entries(map as Record<string, unknown>)) {
    if (k.startsWith('_') || !SOUND.test(k.toLowerCase())) continue
    ;(Array.isArray(v) || typeof v === 'string' ? unpitched : pitched).add(k.toLowerCase())
  }
  console.log(JSON.stringify({ pitched: [...pitched].sort(), unpitched: [...unpitched].sort() }))
}

if (import.meta.main) {
  try {
    const command = words[0]
    if (command === 'new') newSet()
    else if (command === 'row') newRow()
    else if (command === 'version') newVersion()
    else if (command === 'sounds') await sounds()
    else console.log(USAGE)
  } catch (err) {
    console.error((err as Error).message)
    process.exitCode = 1
  }
}
