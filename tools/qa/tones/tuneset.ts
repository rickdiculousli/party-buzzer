import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Pcm } from '../bench/dsp.ts'
import { envelope } from '../bench/analysis.ts'
import { encodeFlac } from '../../band/loops.ts'
import { ROOT } from '../../band/manifest.ts'
import type { Session } from '../../band/render.ts'
import { label, mappingOf, perSlot, soundsOf, withSound, type Sound } from '../../band/sounds.ts'
import { shapeOf } from './render.ts'
import { appendVersion, boardOf, isTune, nextId, readSet, rowOf, update, writeSet, type AnySet, type Instrument, type Part, type Patch, type Row, type Synthesized, type Kept, type KeptSaid, type Take, type ToneSet, type TuneSet, type Version, type Voiced } from './set.ts'
import { DRY, LINE, ONCE_CAP_S, WIDE, beatName, bpmOf, chartOf, drafts, stemsOf, heardOf, keptSound, layersOf, levelled, loadPcm, loopsNow, manifestFile, median, monoOf, notesOf, pastOf, playsOnce, renderNote, seamJump, tuneFile, tuneText, writtenMs, type Heard } from './tune.ts'
import { CREDITS, RECORDS, publicFile, wavFile } from '../../band/record.ts'
import { MANIFEST } from '../../band/manifest.ts'
import { CHARTS, bandFile, isLoops, isImpulse, isVoice, loopFile, type Chart, type Phrase } from '../../../client/band/charts.ts'
import { HEARD_ON, RECIPES, span } from '../../../client/cues.ts'
import type { Layer, Recipe } from '../../../client/synth.ts'
import { allAbove, rightFrom } from '../../../client/sketch.ts'
import { CUE, SYNTH, cueRecipe, cuesOf, groupsOf, isSynth, keptRecipe, playsFile, scaledLayers, sendsOf, stemLayer, stemsHeard, synthChart, synthHeard, synthLayers, tailFor, type Sounding } from './cue.ts'
import { RATE, fileAudio, level, measure, renderStereo, rescaled, rewritten } from '../../loudness.ts'
import { character } from '../sound.ts'
import { chartText, checkLayers, linesOf, noteName, playedOf } from './synth.ts'
import { gainOf } from './volume.ts'
import { decibels } from './volume.ts'

export const TONES = join(ROOT, '.qa', 'sound', 'tones')
export const dirOf = (set: string) => join(TONES, set)
const scratch = (set: string) => { const d = join(ROOT, 'cache', 'tones', set); mkdirSync(d, { recursive: true }); return d }

export const MIN_SPAN_MS = 200
export const MAX_SPAN_MS = 6000

export const partIn = (s: TuneSet, name: string): Voiced => { const p = s.parts.find((x) => x.part === name); if (!p) throw new Error(`the set has no sound ${name}`); return p }
export const slotValue = (part: Voiced, once = false) => (part.hits && !once ? part.slots.indexOf(part.note) : part.note)
export const declOf = (row: Pick<Instrument, 'map'>, v: Pick<Take, 'voice' | 'even' | 'level'>, volume = 0): Sound =>
  ({ voice: v.voice, ...row.map, ...(v.even && Object.keys(v.even).length ? { even: v.even } : {}), level: v.level, volume })

export const OWNED = /\.(gain|postgain)\(/

export function voiceError(voice: string): string | null {
  if (!voice.startsWith('.s(') && !voice.startsWith('.sound(') && !voice.startsWith('.layer(')) return 'a voice starts with .s("<sound>") (or .layer(...) of voices that each start with one) and chains Strudel controls'
  if (OWNED.test(voice)) return 'a voice sets no gain or postgain: every version is levelled note by note to the others, and how loud the sound sits is its volume'
  if (/\.(orbit|o)\(/.test(voice)) return "a voice sets no orbit: each sound plays on its own, so its room and echo stay its own"
  if (voice.length > 2000) return 'a voice is at most 2000 characters'
  return null
}

export type Made = { take: Take; said: string[] }

const signed = (x: number, digits = 1) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(digits)}`

function echoesOf(wet: Float32Array, dry: Float32Array, rate: number): number[] {
  const diff = wet.map((v, i) => v - (dry[i] ?? 0))
  const e = envelope(diff, rate, 10, 20), d = envelope(dry, rate, 10, 20)
  const peakAt = d.rms.indexOf(d.peak), hopMs = e.hop * 1000
  const db = (i: number) => 20 * Math.log10(Math.max(e.rms[i] ?? 0, 1e-9) / Math.max(e.peak, 1e-9))
  const echoes: number[] = []
  let low = Infinity
  for (let i = peakAt + 1; i < e.rms.length - 1 && echoes.length < 4; i++) {
    const x = db(i)
    low = Math.min(low, x)
    if (x > -30 && x >= db(i - 1) && x > db(i + 1) && x - low >= 6) { echoes.push(Math.round((i - peakAt) * hopMs)); low = x }
  }
  return echoes
}

const heardLine = (h: Heard) => `rings ${h.ringMs} ms to 40 dB under its strike; ${h.after.filter((a) => a.db > -100).map((a) => `${a.db} dB at ${a.ms / 1000} s`).join(', ') || 'silent by 0.25 s'}`

export async function makeTake(session: Session, setId: string, partName: string, rowKey: string, voice: string, meta: Pick<Take, 'label' | 'how' | 'from'> & { at?: string }, newRow?: Instrument, reuse?: string): Promise<Made> {
  const t0 = performance.now(), dir = dirOf(setId), s = readSet<TuneSet>(dir), part = partIn(s, partName), tune = chartFor(s, part)
  const row = (newRow ?? rowOf(s, partName, rowKey)) as Instrument
  const was = meta.from ? row.versions.find((v) => v.id === meta.from) : undefined
  const kept = keptSound(tune, part.sound)
  const start = was && !was.making ? { even: was.even ?? {}, level: was.level } : { even: kept.even ?? {}, level: kept.level }
  const l = await levelled(session, tune, part.sound, { voice, ...row.map, ...start })
  const text = withSound(tuneText(tune), part.sound, declOf(row, { voice, even: l.even, level: l.level }))
  const note = playsOnce(tune) ? Object.values(l.layers)[0].pcm : await renderNote(session, text, part.sound, part.hits, slotValue(part), part.heldMs)
  const mono = monoOf(note), heard = heardOf(mono, note.rate)
  const said: string[] = []
  const bar = 240000 / bpmOf(text)
  const once = playsOnce(tune), whose = `${part.sound}${part.sound.endsWith('s') ? "'" : "'s"}`
  said.push(`rendered the ${whose} ${once ? `lines once through the cue` : `${Object.keys(l.layers).length === 1 ? 'layer' : `${Object.keys(l.layers).length} layers`} over the tune's ${s.bars} bars`} in ${l.seconds.toFixed(1)} s (${l.renders} ${l.renders === 1 ? 'render' : 'renders'})`)
  said.push(`levelled note by note to what the game plays now: ${Math.abs(l.gap) < 0.05 ? 'it came out level with it' : `it came out ${signed(l.gap)} dB against it and was turned ${l.gap > 0 ? 'down' : 'up'} by that`}; each ${part.hits ? 'hit' : 'pitch'} within ${l.spread.toFixed(1)} dB of the others`)
  const old = was && !was.making && existsSync(join(dir, was.note)) ? heardOf(monoOf(loadPcm(join(dir, was.note))), note.rate) : null
  said.push(`${playsOnce(tune) ? 'its lines heard alone,' : `the ${part.hits ? 'hit' : 'note'} heard alone`} ${heardLine(heard)}${old ? `; v${was!.id} ${heardLine(old)}` : ''}`)
  if (/\.delay\w*\(/.test(voice) && !playsOnce(tune)) {
    const dry = await renderNote(session, withSound(text, part.sound, declOf(row, { voice: `${voice}${DRY}`, even: l.even, level: l.level })), part.sound, part.hits, slotValue(part), part.heldMs)
    const echoes = echoesOf(mono, monoOf(dry), note.rate)
    const spacing = echoes.map((e, i) => (i ? e - echoes[i - 1] : e))
    said.push(`its echo${echoes.length ? ` repeats ${spacing.join(', ')} ms apart${spacing.map((x) => beatName(x, bar)).some(Boolean) ? ` (${spacing.map((x) => beatName(x, bar) ?? 'off the beat').join(', ')} at the tune's tempo)` : ''}` : ' makes no separate repeats'}`)
  }
  const past = once ? pastOf(tune, Object.values(l.layers)[0], text) : 0
  if (once) {
    const layer = Object.values(l.layers)[0], ms = Math.round(writtenMs(tune, text))
    const capped = past >= ONCE_CAP_S * 1000 - 10
    said.push(`${capped ? `it rings to the cap, ${ONCE_CAP_S} s past the cue's written end of ${ms} ms: a keep lengthens the cue that far and cuts the ring there` : past ? `it rings ${past} ms past the cue's written end of ${ms} ms; a keep lengthens the cue by that` : `it ends within the cue's ${ms} ms`}${chartOf(tune).channels === 1 && WIDE.test(voice) ? '; the cue is mono, so a wide effect folds to the middle' : ''}${layer.problems.length ? `; ${layer.problems.join('; ')}` : ''}`)
  }
  for (const [name, layer] of once ? [] : Object.entries(l.layers)) {
    const j = seamJump(layer.pcm)
    const loop = layersOf(tune, part.sound).find((x) => x.name === name)!
    said.push(`${name}: ${loop.bars} ${loop.bars === 1 ? 'bar' : 'bars'}, ${layer.stereo ? 'stereo' : 'mono'}, ${j.jump <= j.usual ? 'the seam is smooth' : `the seam jumps ${(20 * Math.log10(j.jump / j.usual)).toFixed(0)} dB over the loop's usual step`}${layer.problems.length ? `; ${layer.problems.join('; ')}` : ''}`)
  }
  const spanMs = Math.min(MAX_SPAN_MS, Math.max(MIN_SPAN_MS, Math.ceil((heard.ringMs + 40) / 10) * 10))
  const take: Omit<Take, 'id' | 'files' | 'note'> = {
    ...meta, voice, at: meta.at ?? new Date().toISOString(), level: l.level, ...(Object.keys(l.even).length ? { even: l.even } : {}),
    ...(Object.values(l.layers).some((x) => x.stereo) ? { stereo: Object.entries(l.layers).filter(([, x]) => x.stereo).map(([k]) => k) } : {}),
    shape: shapeOf(mono, note.rate, spanMs), spanMs, ringMs: heard.ringMs, ...(once ? { lengthMs: Math.round((Object.values(l.layers)[0].pcm.left.length / note.rate) * 1000) } : {}), madeIn: Math.round((performance.now() - t0) / 100) / 10,
  }
  const tmp = scratch(setId), stamp = `${process.pid}.${Date.now()}`
  const temp = (name: string) => join(tmp, `next.${stamp}.${name}.flac`)
  const outputs: [string, Pcm, 1 | 2][] = [...Object.entries(l.layers).map(([k, x]) => [k, x.pcm, x.stereo ? 2 : 1] as [string, Pcm, 1 | 2]), ['note', note, note.left === note.right ? 1 : 2]]
  try {
    for (const [name, pcm, ch] of outputs) writeFileSync(temp(name), encodeFlac(pcm, ch))
    const made = update<Take, TuneSet>(dir, (now) => {
      let next = now
      if (newRow && !partIn(next, partName).rows.some((r) => r.key === newRow.key)) next = { ...next, parts: next.parts.map((p) => (p.part === partName ? { ...p, rows: [...p.rows, newRow] } : p)) }
      const r = rowOf(next, partName, rowKey)
      const id = reuse ?? nextId(r, (base) => existsSync(join(dir, `${partName}.${base}.note.flac`)))
      const base = `${partName}.${rowKey}.${id}`
      const v: Take = { id, ...take, files: Object.fromEntries(Object.keys(l.layers).map((k) => [k, `${base}.${k}.flac`])), note: `${base}.note.flac` }
      for (const [name] of outputs) renameSync(temp(name), join(dir, name === 'note' ? v.note : v.files[name]))
      if (reuse) next = { ...next, parts: next.parts.map((p) => (p.part !== partName ? p : { ...p, rows: p.rows.map((x) => (x.key !== rowKey ? x : { ...(x as Instrument), versions: (x as Instrument).versions.map((y) => (y.id === reuse ? v : y)) })) })) }
      else next = appendVersion(next, partName, rowKey, v)
      return { set: next, out: v }
    })!
    return { take: made, said }
  } finally {
    for (const [name] of outputs) rmSync(temp(name), { force: true })
  }
}


export const NAMES: Record<string, string> = { keys: 'chords', tine: 'ting', mallet: 'melody', bass: 'bass', kick: 'beat head', hat: 'shaker', rim: 'click' }
export const tuneIdOf = (from: string) => `${from}-tune`
const OLD = /, as the game plays it$/

const making = (v: Version, voice: string, how: string, label: string): Take =>
  ({ id: v.id, label, how, voice, from: v.from, at: v.at, files: {}, note: '', level: 0, shape: [], spanMs: 0, ringMs: 0, making: true })

function movedRow(part: Part, row: Row, tune: string): Instrument {
  const sound = NAMES[part.part] ?? part.part, hits = typeof part.note === 'string', synth = !!part.synth, old = row.key === 'game'
  const keptVoice = keptSound(tune, sound).voice
  const strip = (v: Version) => (synth && old && !v.voice ? { voice: keptVoice, by: [] } : perSlot(v.voice, part.slots.length))
  const by = row.versions.map(strip).find((x) => x.by.some((c) => Object.keys(c).length))?.by ?? []
  const map = synth && old ? {} : mappingOf(part.slots, row.notes.length ? row.notes : part.slots.map((_, i) => i), hits, by)
  const name = old ? `${row.name.replace(OLD, '')}, from the old game` : row.name
  const about = old ? (synth ? `the synth the old game played for the ${sound}, written in Strudel` : `the instrument and voice the old game played for the ${sound}`) : row.about
  const versions = row.versions.map((v) => {
    const label = old && v.from === null && v.label === 'in the game' ? "the old game's" : v.label
    const how = old && v.from === null ? (synth ? `the old game's synth for the ${sound}, written in Strudel` : `the ${row.sound || sound} and voice the old game played, as it was`) : v.how
    return making(v, strip(v).voice, how, label)
  })
  return { key: row.key, name, about, sound: row.sound || (synth ? 'synth' : sound), map, versions, ...(row.current ? { current: row.current } : {}), chat: row.chat ?? [] }
}

export async function moveStructure(from: string, tune: string): Promise<{ id: string; added: { rows: number; versions: number } }> {
  const src = readSet<ToneSet>(dirOf(from)), id = tuneIdOf(from), dir = dirOf(id)
  if ((src as { kind?: string }).kind === 'tune') throw new Error(`${from} is already a tune set`)
  const text = tuneText(tune), bar = 240000 / bpmOf(text)
  const parts: Voiced[] = []
  for (const p of src.parts) {
    const sound = NAMES[p.part] ?? p.part, hits = typeof p.note === 'string'
    const loops = layersOf(tune, sound)
    if (!loops.length) throw new Error(`the tune ${tune} has no layers for the ${sound}`)
    const notes = Object.values(await notesOf(text, sound, loops)).flat()
    const value = String(hits ? (p.synth ? p.note : p.slots.indexOf(p.note)) : p.note)
    const held = notes.filter((n) => n.slot === value).map((n) => n.heldMs)
    const pick = p.rows.find((r) => r.key === p.current) ?? p.rows[0]
    parts.push({
      part: p.part, sound, about: p.about || `the ${sound}`, hits, slots: p.slots, note: p.note, heldMs: Math.round(median(held.length ? held : notes.map((n) => n.heldMs)) * 100) / 100,
      ...(p.volume ? { volume: p.volume } : {}), ...(p.current ? { current: p.current } : {}),
      rows: p.rows.map((r) => movedRow(p, r, tune)),
      kept: { row: pick.key, version: pick.current ?? pick.versions[0].id, volume: p.volume ?? 0 },
    })
  }
  mkdirSync(dir, { recursive: true })
  const fresh: TuneSet = { kind: 'tune', name: from, tune, from, why: src.why, bars: 16, loopMs: 16 * bar, parts }
  if (!existsSync(join(dir, 'tones.json'))) { writeSet(dir, fresh); return { id, added: { rows: parts.reduce((n, p) => n + p.rows.length, 0), versions: parts.reduce((n, p) => n + p.rows.reduce((m, r) => m + r.versions.length, 0), 0) } } }
  const added = { rows: 0, versions: 0 }
  update<null, TuneSet>(dir, (now) => {
    const merged = fresh.parts.map((fp) => {
      const np = now.parts.find((x) => x.part === fp.part)
      if (!np) { added.rows += fp.rows.length; added.versions += fp.rows.reduce((m, r) => m + r.versions.length, 0); return fp }
      return { ...np, rows: [...np.rows.map((nr) => {
        const fr = fp.rows.find((x) => x.key === nr.key)
        const missing = fr ? (fr as Instrument).versions.filter((v) => !nr.versions.some((x) => x.id === v.id)) : []
        added.versions += missing.length
        return missing.length ? { ...(nr as Instrument), versions: [...(nr as Instrument).versions, ...missing].sort((a, b) => Number(a.id) - Number(b.id)) } : nr
      }), ...fp.rows.filter((fr) => !np.rows.some((x) => x.key === fr.key)).map((fr) => { added.rows++; added.versions += fr.versions.length; return fr })] }
    })
    return { set: { ...now, parts: [...merged, ...now.parts.filter((x) => !fresh.parts.some((f) => f.part === x.part))] }, out: null }
  })
  return { id, added }
}

export function unmade(id: string): { part: string; row: string; version: Take }[] {
  const s = readSet<TuneSet>(dirOf(id))
  return s.parts.flatMap((p) => p.rows.flatMap((r) => isSynth(r) ? [] : r.versions.filter((v) => v.making).map((v) => ({ part: p.part, row: r.key, version: v }))))
}

export const POOL = 3

export async function makeAll(session: Session, id: string, said: (line: string) => void = console.log): Promise<{ made: number; failed: string[] }> {
  const todo = unmade(id), failed: string[] = []
  let made = 0, next = 0
  const work = async () => {
    for (let i = next++; i < todo.length; i = next++) {
      const { part, row, version: v } = todo[i]
      try {
        const m = await makeTake(session, id, part, row, v.voice, { label: v.label, how: v.how, from: v.from, at: v.at }, undefined, v.id)
        made++
        said(`${part}/${row} v${v.id} "${v.label}": ${m.said[0]}; ${m.said[1]}`)
      } catch (e) {
        failed.push(`${part}/${row} v${v.id}: ${(e as Error).message.split('\n')[0]}`)
        said(`${part}/${row} v${v.id} not made: ${(e as Error).message.split('\n')[0]}`)
      }
    }
  }
  await Promise.all(Array.from({ length: POOL }, work))
  return { made, failed }
}

type Shaped = { parts: { part: string; volume?: number; current?: string; rows: { key: string; current?: string; chat?: { text: string; who: string }[]; session?: string; versions: { id: string; label: string }[] }[] }[] }

export function compareMove(src: Shaped, dst: Shaped): { lines: string[]; lost: number } {
  const lines: string[] = []
  let lost = 0
  const rows = (s: Shaped) => s.parts.flatMap((p) => p.rows.map((r) => ({ p, r })))
  const find = (p: string, r: string) => dst.parts.find((x) => x.part === p)?.rows.find((x) => x.key === r)
  const a = rows(src), b = rows(dst)
  const missingRows = a.filter(({ p, r }) => !find(p.part, r.key))
  lost += missingRows.length
  lines.push(`sounds ${src.parts.length} -> ${dst.parts.length}; rows ${a.length} -> ${b.length}${missingRows.length ? ` (missing ${missingRows.map(({ p, r }) => `${p.part}/${r.key}`).join(', ')})` : ''}`)
  let versions = 0, here = 0, same = 0
  const renamed: string[] = []
  for (const { p, r } of a) for (const v of r.versions) {
    versions++
    const w = find(p.part, r.key)?.versions.find((x) => x.id === v.id)
    if (!w) { lost++; continue }
    here++
    if (w.label === v.label) same++
    else renamed.push(`"${v.label}" -> "${w.label}"`)
  }
  lines.push(`versions ${versions} -> ${here}; labels the same on ${same}${renamed.length ? `, renamed on ${renamed.length}: ${[...new Set(renamed)].join(', ')}` : ''}`)
  const said = (s: Shaped) => rows(s).reduce((n, { r }) => n + (r.chat?.length ?? 0), 0)
  const chatsSame = a.every(({ p, r }) => JSON.stringify((r.chat ?? []).map((c) => [c.who, c.text])) === JSON.stringify((find(p.part, r.key)?.chat ?? []).slice(0, r.chat?.length ?? 0).map((c) => [c.who, c.text])))
  if (!chatsSame) lost++
  lines.push(`chats on ${a.filter(({ r }) => r.chat?.length).length} rows, ${said(src)} messages -> ${said(dst)} messages, ${chatsSame ? 'every one word for word' : 'SOME DIFFER'}`)
  const picks = src.parts.every((p) => { const q = dst.parts.find((x) => x.part === p.part); return q?.current === p.current && p.rows.every((r) => find(p.part, r.key)?.current === r.current) })
  if (!picks) lost++
  lines.push(`picks (the row in the tune for each sound, and each row's current version): ${picks ? 'all the same' : 'SOME DIFFER'}`)
  const volumes = src.parts.map((p) => `${p.part} ${p.volume ?? 0}`), vols = src.parts.every((p) => (dst.parts.find((x) => x.part === p.part)?.volume ?? 0) === (p.volume ?? 0))
  if (!vols) lost++
  lines.push(`volumes ${volumes.join(', ')}: ${vols ? 'all the same' : 'SOME DIFFER'}`)
  lines.push(`conversations: ${a.filter(({ r }) => r.session).length} rows had one; each starts a new one on its next message, its chat kept on the page for the shaper to read`)
  return { lines, lost }
}

export const pickIn = (p: Voiced): { row: Instrument | Synthesized; v: Take | Patch } | null => {
  const row = p.rows.find((r) => r.key === p.current) ?? p.rows[0]
  const v = row?.versions.find((x) => x.id === row.current) ?? row?.versions[0]
  return row && v && !v.making ? { row, v } : null
}

export function backToKept(s: TuneSet): TuneSet {
  return { ...s, parts: s.parts.map((p) => {
    if (!p.kept) return p
    const k = p.kept, { volume: _, ...rest } = p
    return { ...rest, ...(k.volume ? { volume: k.volume } : {}), current: k.row, rows: p.rows.map((r) => (r.key === k.row ? { ...r, current: k.version } : r)) }
  }), ...(s.cues ? { volume: undefined } : {}) }
}

const LOOPS_AT = 'export const LOOPS: Loop[] = '
const MUSIC = join(ROOT, 'client', 'music.ts')
const GROOVE_LEVEL = /(groove: \{ bpm: [\d.]+, bars: \d+, level: )([\d.]+)( \})/
const MEASURE = `import { BED_CEILING, BED_LEVELS, SLACK, measure, renderBedStereo, sustained } from './tools/loudness.ts'
console.log(JSON.stringify({ ceiling: BED_CEILING, slack: SLACK, at: BED_LEVELS.groove.map((target, i) => { const x = renderBedStereo('groove', i); return { target, held: sustained(x), loudest: measure(x).lufs } }) }))`

export type Loudness = { ceiling: number; slack: number; at: { target: number; held: number; loudest: number }[] }
export const loudness = (): Loudness => JSON.parse(execFileSync('node', ['--input-type=module', '-e', MEASURE], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 24 }).trim().split('\n').at(-1)!)
export const overBy = (l: Loudness) => Math.max(...l.at.map((x) => x.loudest - l.ceiling))
export const levelMove = (l: Loudness) => {
  const over = overBy(l), full = l.at.at(-1)!, off = full.held - full.target
  if (over > 0) return -(over + 0.05)
  return Math.abs(off) > l.slack ? Math.min(-off, -over - 0.05) : 0
}
const SIZE_WORDS = ['the quiet groove', 'the full groove']
export const offBands = (l: Loudness) => l.at.flatMap((x, i) => {
  const off = x.held - x.target
  return Math.abs(off) > l.slack ? [`${SIZE_WORDS[i] ?? `the groove at ${i}`} sits ${Math.abs(off).toFixed(1)} dB ${off > 0 ? 'over' : 'under'} its ${x.target} LUFS`] : []
})

export function keepTune(setId: string, say: (line: string) => void = console.log): string {
  const dir = dirOf(setId), s = readSet<TuneSet>(dir), tune = s.tune
  let text = tuneText(tune)
  const loops = loopsNow(tune), next = new Map<string, Kept>(), layers: string[] = [], named: string[] = []
  for (const p of s.parts) {
    const pick = pickIn(p)
    if (!pick) continue
    const volume = p.volume ?? 0
    if (p.kept && p.kept.row === pick.row.key && p.kept.version === pick.v.id && p.kept.volume === volume) continue
    text = withSound(text, p.sound, declOf(pick.row as Instrument, pick.v as Take, volume))
    for (const l of loops) if (l.sound === p.sound) {
      layers.push(l.name)
      if ((pick.v as Take).stereo?.includes(l.name)) l.pan = 'stereo'
    }
    next.set(p.part, { row: pick.row.key, version: pick.v.id, volume })
    named.push(`the ${p.sound} as ${pick.row.name} v${pick.v.id} “${pick.v.label}”${volume !== (p.kept?.volume ?? 0) ? ` at ${decibels(volume)}` : ''}`)
  }
  const mark = (keeping: TuneSet['keeping'], said?: KeptSaid) => update<null, TuneSet>(dir, (now) => ({ set: { ...now, keeping, ...(said ? { keptSaid: said } : {}) }, out: null }))
  if (!next.size) return 'the game already plays every pick and volume here'
  mark({ since: new Date().toISOString(), pid: process.pid })
  const touched = [tuneFile(tune), manifestFile(tune), RECORDS, CREDITS, MANIFEST, MUSIC, ...layers.map((l) => publicFile(loopFile(tune, l)))]
  const before = new Map(touched.map((f) => [f, existsSync(f) ? readFileSync(f) : null]))
  const t0 = performance.now()
  try {
    writeFileSync(tuneFile(tune), text)
    const manifest = readFileSync(manifestFile(tune), 'utf8'), at = manifest.indexOf(LOOPS_AT)
    if (at < 0) throw new Error(`${manifestFile(tune)} declares no LOOPS`)
    const placed = `${manifest.slice(0, at + LOOPS_AT.length)}${JSON.stringify(loops, null, 2)}\n`
    if (placed !== manifest) writeFileSync(manifestFile(tune), placed)
    say(`wrote ${named.join('; ')} into client/band/${tune}.strudel; rendering ${layers.length} ${layers.length === 1 ? 'loop' : 'loops'}: ${layers.join(', ')}`)
    try {
      execFileSync('node', ['tools/band/band.ts', tune, '--loops', layers.join(',')], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      const out = `${(e as { stdout?: string }).stdout ?? ''}${(e as { stderr?: string }).stderr ?? ''}`.trim().split('\n').slice(-3).join('; ')
      throw new Error(`the band render failed: ${out || (e as Error).message}`)
    }
    let said = `kept ${named.join('; ')}: rendered in ${Math.round((performance.now() - t0) / 1000)} s`
    let l = loudness()
    const over = overBy(l), full = l.at.at(-1)!, away = full.held - full.target, move = levelMove(l)
    if (move) {
      const music = readFileSync(MUSIC, 'utf8'), m = music.match(GROOVE_LEVEL)
      if (!m) throw new Error('client/music.ts sets no groove level')
      const was = Number(m[2]), level = Number((was * 10 ** (move / 20)).toPrecision(4))
      writeFileSync(MUSIC, music.replace(GROOVE_LEVEL, `$1${level}$3`))
      l = loudness()
      const why = over > 0 ? `that took the groove ${over.toFixed(1)} dB over its loudness ceiling of ${l.ceiling} LUFS` : `that left the full groove ${Math.abs(away).toFixed(1)} dB ${away > 0 ? 'over' : 'under'} its ${full.target} LUFS`
      said += `; ${why}, so the whole groove went ${move > 0 ? 'up' : 'down'} ${Math.abs(20 * Math.log10(level / was)).toFixed(1)} dB (its level in client/music.ts from ${was} to ${level})`
    }
    const off = offBands(l)
    said += off.length ? `; ${off.join(' and ')}, which npm run loudness flags: the whole groove's level cannot move one band size alone, so turn a sound that size plays ${off.some((x) => / under /.test(x)) ? 'up' : 'down'} and keep again` : `; the groove is ${l.at.at(-1)!.held.toFixed(1)} LUFS at full band, inside its loudness band`
    update<null, TuneSet>(dir, (now) => ({ set: { ...now, keeping: null, keptSaid: { at: new Date().toISOString(), text: said, ok: true }, parts: now.parts.map((p) => (next.has(p.part) ? { ...p, kept: next.get(p.part)! } : p)) }, out: null }))
    say(said)
    return said
  } catch (e) {
    for (const [f, b] of before) { if (!b) rmSync(f, { force: true }); else if (!existsSync(f) || !readFileSync(f).equals(b)) writeFileSync(f, b) }
    const text = `not kept: ${(e as Error).message}; the tune, its loops and the groove level are back as they were`
    mark(null, { at: new Date().toISOString(), text, ok: false })
    throw new Error(text)
  }
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

export function settleKeep(setId: string): void {
  const s = readSet<TuneSet>(dirOf(setId))
  if (!s.keeping || alive(s.keeping.pid)) return
  update<null, TuneSet>(dirOf(setId), (now) => (now.keeping && !alive(now.keeping.pid) ? { set: { ...now, keeping: null, keptSaid: { at: new Date().toISOString(), text: 'the last keep stopped before it finished: keep again to finish it', ok: false } }, out: null } : null))
}

export const instrumentName = (sound: string) => (sound.startsWith('gm_') ? `General MIDI ${sound.slice(3)}` : sound).replace(/_/g, ' ')
export const soundIn = (voice: string) => voice.match(/^\.s(?:ound)?\("([^":]+)/)?.[1] ?? ''
const phrase = (name: string) => { const c = (CHARTS as Record<string, Chart>)[name]; return !!c && !isLoops(c) && !isVoice(c) && !isImpulse(c) }
export const onceCharts = () => Object.keys(CHARTS).filter(phrase)
export const bandCharts = () => onceCharts().filter((c) => !c.endsWith(`-${SYNTH}`))
const recipes = () => RECIPES as Record<string, Recipe>

export const isCueSet = (s: TuneSet) => !!s.cues || phrase(s.tune)
export const bandOf = (s: TuneSet): string | null => (phrase(s.tune) ? s.tune : null)
export const cuesIn = (s: TuneSet): string[] => s.cues ?? cuesOf(recipes(), bandFile(s.tune)).flat()
export const cueWords = (cues: string[]) => `heard in ${groupsOf(recipes(), cues).map((g) => g.join(' and ')).join(', ')}`
const phoneOnly = (cues: string[]) => cues.every((c) => HEARD_ON[c] === 'phone')

export type Group = { id: string; cues: string[]; band: string | null }

export function cueGroups(): Group[] {
  const r = recipes()
  const bands = bandCharts().map((b) => ({ id: b, cues: Object.keys(r).filter((c) => r[c].some((l) => playsFile(l, bandFile(b)))), band: b })).filter((g) => g.cues.length)
  const taken = new Set(bands.flatMap((g) => g.cues))
  return [...bands, ...groupsOf(r, Object.keys(r).filter((c) => !taken.has(c))).map((cues) => ({ id: cues[0], cues, band: null }))]
}

const stereoOf = (layers: Layer[]) => renderStereo(layers)
const monoOfStereo = (x: { left: Float32Array; right: Float32Array }) => x.left.map((v, i) => (v + x.right[i]) / 2)

export function patchOf(layers: Layer[], meta: Pick<Patch, 'label' | 'how' | 'from'> & { id: string; at?: string; madeIn?: number }): Patch {
  const mono = monoOfStereo(stereoOf(layers)), heard = heardOf(mono, RATE)
  const spanMs = Math.min(MAX_SPAN_MS, Math.max(MIN_SPAN_MS, Math.ceil((heard.ringMs + 40) / 10) * 10))
  return { id: meta.id, label: meta.label, how: meta.how, layers, from: meta.from, at: meta.at ?? new Date().toISOString(), shape: shapeOf(mono, RATE, spanMs), spanMs, ringMs: heard.ringMs, ...(meta.madeIn ? { madeIn: meta.madeIn } : {}) }
}

export type Measured = { lengthMs: number; fallMs: number; brightHz: number; lufs: number }

export function measuredOf(layers: Layer[]): Measured {
  const mono = monoOfStereo(stereoOf(layers)), e = envelope(mono, RATE, 5, 10), hop = e.hop * 1000
  const db = (i: number) => 20 * Math.log10(Math.max(e.rms[i], 1e-9) / Math.max(e.peak, 1e-9))
  const peakAt = e.rms.indexOf(e.peak), first = e.rms.findIndex((_, i) => db(i) > -40)
  let last = first
  for (let i = 0; i < e.rms.length; i++) if (db(i) > -40) last = i
  let fall = peakAt
  while (fall < e.rms.length - 1 && db(fall) > -20) fall++
  return { lengthMs: Math.round((last - first + 1) * hop), fallMs: Math.round((fall - peakAt) * hop), brightHz: Math.round(character(mono).centroidHz), lufs: Math.round(level(layers).lufs * 10) / 10 }
}

const hzWords = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${hz} Hz`)
export const measuredLine = (name: string, m: Measured) => `${name}: ${m.lengthMs} ms long (to 40 dB under its loudest), falls 20 dB in ${m.fallMs} ms after its peak, brightness ${hzWords(m.brightHz)} (where the middle of its sound sits: higher is brighter), ${m.lufs} LUFS at its loudest moment`

export function drivenErrors(r: Record<string, Recipe>): string[] {
  const out: string[] = [], bell = r['sketch-got']?.[0]?.freq
  if (!r['sketch-got']) return out
  if (!(typeof bell === 'number' && bell > 0)) return ["sketch-got's first layer is no steady tone: the game reads the bell's pitch from it to tune sketch-right and sketch-all to each guesser's place (client/sketch.ts)"]
  const finite = (l: Layer) => [l.freq, l.freqTo, l.filter?.freq, l.filter?.freqTo, l.delay].every((v) => v === undefined || Number.isFinite(v))
  for (const at of [bell, bell * 2]) {
    if (r['sketch-right']) {
      try {
        const x = rightFrom(at, r['sketch-right'])
        if (x.length !== r['sketch-right'].length || !x.every(finite)) out.push('the game cannot tune sketch-right to the guesser\'s place: its first layer needs a steady pitch and its later notes (layers with a delay) a pitch each (client/sketch.ts rightFrom)')
      } catch { out.push('the game cannot tune sketch-right to the guesser\'s place: its first layer needs a steady pitch and a later layer with a delay a pitch (client/sketch.ts rightFrom)') }
    }
    if (r['sketch-all']) {
      try {
        const x = allAbove(at, r['sketch-all'])
        if (!x.length || !x.every(finite) || x.some((l) => (l.delay ?? 0) < 0)) out.push('the game cannot start sketch-all above the last guesser\'s bell: its tones are the layers with fm, each with a pitch (client/sketch.ts allAbove)')
      } catch { out.push('the game cannot start sketch-all above the last guesser\'s bell: its tones are the layers with fm, each with a pitch (client/sketch.ts allAbove)') }
    }
  }
  return [...new Set(out)]
}

const DERIVED = new Set(['sketch-got', 'sketch-right', 'sketch-all'])

export const gameLayers = (lane: Voiced): Layer[] => lane.rows.find(isSynth)?.versions[0]?.layers ?? []
export const scoreOf = (lane: Voiced) => linesOf(playedOf(gameLayers(lane)).notes, SYNTH)
const PLACEHOLDER = { voice: '.s("sine").velocity(0)', level: 1, volume: 0 }
const SYNTH_TAIL = 0.05

function laneRef(lane: Voiced): Layer[] {
  const k = lane.kept && lane.rows.find((r) => r.key === lane.kept!.row)
  const v = k && isSynth(k) ? k.versions.find((x) => x.id === lane.kept!.version) : undefined
  return v?.layers ?? gameLayers(lane)
}

export function chartFor(s: TuneSet, part: Voiced): string {
  if (part.part !== SYNTH) return s.tune
  const name = synthChart(s.name), score = scoreOf(part)
  const ref = stereoOf(laneRef(part).map((l) => ({ ...l, delay: (l.delay ?? 0) - score.onsetMs })))
  drafts.set(name, { text: chartText(score.cycleMs, SYNTH, PLACEHOLDER, score.lines), chart: { channels: phoneOnly(cuesIn(s)) ? 1 : 2, cycles: 1, tail: SYNTH_TAIL }, ref: { rate: RATE, left: ref.left, right: ref.right } })
  return name
}

function synthLane(layers: Layer[], band: string | null, at: string): Voiced {
  const played = playedOf(layers), counts = new Map<string, number>()
  for (const n of played.notes) { const k = n.midi === null ? '0' : String(n.midi); counts.set(k, (counts.get(k) ?? 0) + 1) }
  const most = [...counts].sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]))[0][0]
  const slots = played.pitched ? [...counts.keys()].map(Number).sort((a, b) => a - b) : ['0']
  const held = played.notes.filter((n) => (n.midi === null ? '0' : String(n.midi)) === most).map((n) => n.ms)
  const v1 = patchOf(layers, { id: '1', label: "the game's", how: 'the layers the game plays now', from: null, at })
  return {
    part: SYNTH, sound: SYNTH, about: band ? 'the synth layers the game plays with the band' : 'the sound the game synthesizes', hits: !played.pitched, slots, note: played.pitched ? Number(most) : most,
    heldMs: Math.round(median(held) * 100) / 100, current: SYNTH,
    rows: [{ kind: 'synth', key: SYNTH, name: "the game's synth", about: 'layers of oscillators and noise, written in client/cues.ts', versions: [v1], current: '1', chat: [] }],
    kept: { row: SYNTH, version: '1', volume: 0 },
  }
}

function sharedSynth(cues: string[]): { layers: Layer[]; why?: string } {
  const r = recipes(), band = (l: Layer) => typeof l.source === 'object' && !l.source.file.endsWith(`-${SYNTH}.wav`)
  const of = (c: string) => r[c].filter((l) => !band(l))
  const layers = of(cues[0])
  if (cues.some((c) => JSON.stringify(of(c)) !== JSON.stringify(layers))) return { layers: [], why: `the cues ${cues.join(', ')} play different synth layers, so their synth has no lane` }
  return { layers: synthLayers(layers) }
}

export async function cueSet(g: Group): Promise<{ id: string; made: boolean; said: string[] }> {
  const dir = dirOf(g.id), at = new Date().toISOString(), said: string[] = []
  const synth = sharedSynth(g.cues)
  if (synth.why) said.push(synth.why)
  if (existsSync(join(dir, 'tones.json'))) {
    const was = readSet<TuneSet & { synth?: unknown }>(dir)
    if (!isTune(was) || (g.band ? was.tune !== g.band : !was.cues)) throw new Error(`the set ${g.id} is not this cue's set; move it away to make one`)
    update<null, TuneSet & { synth?: unknown }>(dir, (now) => {
      const { synth: _, ...rest } = now
      const lane = !rest.parts.some((p) => p.part === SYNTH) && synth.layers.length ? [synthLane(synth.layers, g.band, at)] : []
      if (lane.length) said.push('added the synth lane')
      const tail = rest.tail ?? (g.band ? (chartOf(g.band) as Phrase).tail : undefined)
      const next = { ...rest, cues: g.cues, ...(tail !== undefined ? { tail } : {}), parts: [...rest.parts, ...lane] }
      return JSON.stringify(next) === JSON.stringify(now) ? null : { set: next, out: null }
    })
    return { id: g.id, made: false, said }
  }
  const parts: Voiced[] = []
  if (g.band) {
    const text = tuneText(g.band), sounds = soundsOf(text)
    if (!Object.keys(sounds).length) throw new Error(`client/band/${g.band}.strudel declares no sound: write each sound once as sound((x) => x<voice>, { ... })`)
    const stray = (text.match(LINE) ?? []).filter((l) => !Object.keys(sounds).some((k) => l.includes(`.apply(${k})`)))
    if (stray.length) throw new Error(`a line of client/band/${g.band}.strudel plays no declared sound: ${stray[0].slice(0, 80)}`)
    for (const [name, kept] of Object.entries(sounds)) {
      const sound = name.replace(/_/g, ' ')
      if (name === SYNTH) throw new Error(`a sound of client/band/${g.band}.strudel is named ${SYNTH}, which is the synth lane's name: rename it`)
      const notes = Object.values(await notesOf(text, sound, stemsOf(g.band, sound))).flat()
      if (!notes.length) throw new Error(`the ${sound} plays no note in client/band/${g.band}.strudel`)
      const hits = notes.every((n) => n.hit)
      const slots = [...new Set(notes.map((n) => n.slot))].sort((a, b) => Number(a) - Number(b))
      const counts = slots.map((x) => notes.filter((n) => n.slot === x).length), most = slots[counts.indexOf(Math.max(...counts))]
      const strudel = soundIn(kept.voice)
      const take: Take = { id: '1', label: "the game's", how: 'the instrument and voice the game plays now', voice: kept.voice, from: null, at, files: {}, note: '', level: kept.level, ...(kept.even ? { even: kept.even } : {}), shape: [], spanMs: 0, ringMs: 0, making: true }
      parts.push({
        part: name.replace(/_/g, '-'), sound, about: `the ${sound}`, hits, slots: hits ? slots : slots.map(Number), note: hits ? most : Number(most),
        heldMs: Math.round(median(notes.filter((n) => n.slot === most).map((n) => n.heldMs)) * 100) / 100,
        ...(kept.volume ? { volume: kept.volume } : {}), current: 'game',
        rows: [{ key: 'game', name: strudel ? instrumentName(strudel) : 'the game\'s voice', about: 'the instrument and voice the game plays', sound: strudel, map: { ...(kept.slots ? { slots: kept.slots } : {}), ...(kept.transpose ? { transpose: kept.transpose } : {}) }, versions: [take], current: '1', chat: [] }],
        kept: { row: 'game', version: '1', volume: kept.volume },
      })
    }
  }
  if (synth.layers.length) parts.push(synthLane(synth.layers, g.band, at))
  if (!parts.length) throw new Error(`${g.cues.join(', ')} has no sound to shape`)
  const loopMs = g.band ? Math.round(writtenMs(g.band)) : Math.ceil(span(synth.layers))
  mkdirSync(dir, { recursive: true })
  writeSet(dir, { kind: 'tune', name: g.id, tune: g.band ?? g.id, cues: g.cues, ...(g.band ? { tail: (chartOf(g.band) as Phrase).tail } : {}), why: `every sound of ${g.band ? `the ${g.band} chart` : `the ${g.id} cue`}, ${cueWords(g.cues)}`, bars: 1, loopMs, parts } satisfies TuneSet)
  return { id: g.id, made: true, said }
}

export const keptPick = (p: Voiced): Sounding => { const r = p.rows.find((x) => x.key === p.kept?.row), v = r?.versions.find((x) => x.id === p.kept?.version); return r && v && !v.making ? { row: r, v, volume: p.kept!.volume } : null }

export function pageMatches(setId: string): string[] {
  const dir = dirOf(setId), s = readSet<TuneSet>(dir), band = bandOf(s)
  const stems = stemsHeard(s, keptPick, (f) => `stem:${join(dir, f)}`), synth = synthHeard(s, keptPick, (f) => `stem:${join(dir, f)}`)
  const audio = (u: string) => (u.startsWith('stem:') ? loadPcm(u.slice(5)) : fileAudio(u))
  return groupsOf(recipes(), cuesIn(s)).map((group) => {
    const recipe = recipes()[group[0]]
    const game = renderStereo(recipe), page = renderStereo(cueRecipe(recipe, band ? bandFile(band) : null, stems, synth), 1, audio)
    let signal = 0, rest = 0, most = 0
    const n = Math.max(game.left.length, page.left.length)
    for (const [a, b] of [[game.left, page.left], [game.right, page.right]]) for (let i = 0; i < n; i++) {
      const d = (a[i] ?? 0) - (b[i] ?? 0)
      signal += (a[i] ?? 0) ** 2; rest += d * d; most = Math.max(most, Math.abs(d))
    }
    const lufs = measure(game).lufs - measure(page).lufs
    const parts = [...(stems.length ? [`${stems.length} ${stems.length === 1 ? 'stem' : 'stems'}`] : []), ...(synth.length ? [`the synth lane's ${synth.length} ${synth.length === 1 ? 'layer' : 'layers'}`] : [])]
    return `${group.join(' and ')}: ${parts.join(' and ')} in place of the game's recipe; the difference is ${(10 * Math.log10(Math.max(rest, 1e-30) / signal)).toFixed(1)} dB under the cue, its largest sample ${(20 * Math.log10(Math.max(most, 1e-12))).toFixed(1)} dBFS; loudness differs by ${Math.abs(lufs).toFixed(3)} dB`
  })
}

const CHARTS_TS = join(ROOT, 'client', 'band', 'charts.ts')
const CUES_TS = join(ROOT, 'client', 'cues.ts')
const RULES = join(ROOT, 'tools', 'qa', 'bench', 'rules.json')
export const TRIM_MIN = -12
export const TRIM_MAX = 6
const LEVELS = (cues: string[]) => `import { level } from './tools/loudness.ts'
import { RECIPES } from './client/cues.ts'
console.log(JSON.stringify(Object.fromEntries(${JSON.stringify(cues)}.map((c) => [c, level(RECIPES[c]).lufs]))))`
const levelsOf = (cues: string[]): Record<string, number> => JSON.parse(execFileSync('node', ['--input-type=module', '-e', LEVELS(cues)], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 24 }).trim().split('\n').at(-1)!)
const entryLine = (name: string) => new RegExp(`\\n  '?${name}'?: \\{[^}\\n]*\\},`)
const tailLine = (name: string) => new RegExp(`(\\n  '?${name}'?: \\{[^}\\n]*tail: )([\\d.]+)`)
const entryOf = (name: string, p: Phrase) => `\n  ${/^[a-z_]\w*$/i.test(name) ? name : `'${name}'`}: { channels: ${p.channels}, cycles: ${p.cycles}, tail: ${p.tail} },`

export function chartsWith(charts: string, name: string, p: Phrase | null): string {
  if (entryLine(name).test(charts)) return charts.replace(entryLine(name), p ? entryOf(name, p) : '')
  if (!p) return charts
  const at = charts.indexOf('\n  groove:')
  if (at < 0) throw new Error('client/band/charts.ts has no groove entry to put a chart before')
  return `${charts.slice(0, at)}${entryOf(name, p)}${charts.slice(at)}`
}

export function trimmed(rules: string, cue: string, by: number): string {
  const line = new RegExp(`^(    "${cue}": )(\\{.*\\})(,?)$`, 'm'), m = rules.match(line)
  if (!m) throw new Error(`tools/qa/bench/rules.json has no one-line entry for ${cue}`)
  const entry = JSON.parse(m[2]) as { trim?: number }, trim = Math.round(((entry.trim ?? 0) + by) * 10) / 10
  if (trim < TRIM_MIN || trim > TRIM_MAX) throw new Error(`${cue} would sit ${trim} dB off its loudness tier; a cue's trim stays from ${TRIM_MIN} to +${TRIM_MAX} dB`)
  const { trim: _, ...rest } = entry
  const next = JSON.stringify(trim ? { ...rest, trim } : rest).replace(/,"/g, ', "').replace(/":/g, '": ')
  return rules.replace(line, `$1${next}$3`)
}

function factorOf(recipe: Recipe, lane: Voiced, band: string | null): number {
  const k = keptPick(lane)
  if (!k) return 1
  const now = recipe.filter((l) => !band || !playsFile(l, bandFile(band)))
  const sum = (ls: Layer[]) => ls.reduce((a, l) => a + (l.gain ?? 1), 0)
  const want = isSynth(k.row) ? sum((k.v as Patch).layers) * gainOf(k.volume) : gainOf(k.volume)
  return want > 0 && now.length ? sum(now) / want : 1
}

const run = (args: string[]) => {
  try {
    execFileSync('node', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    const out = `${(e as { stdout?: string }).stdout ?? ''}${(e as { stderr?: string }).stderr ?? ''}`.trim().split('\n').slice(-3).join('; ')
    throw new Error(`the band render failed: ${out || (e as Error).message}`)
  }
}

export function keepCue(setId: string, say: (line: string) => void = console.log): string {
  const dir = dirOf(setId), s = readSet<TuneSet>(dir), band = bandOf(s), cues = cuesIn(s), cueVolume = s.volume ?? 0
  const lane = s.parts.find((p) => p.part === SYNTH), next = new Map<string, Kept>(), named: string[] = []
  let text = band ? tuneText(band) : '', longest = 0, bandMoved = false, synthMoved = false
  const differs = (p: Voiced, row: string, v: string, volume: number) => !p.kept || p.kept.row !== row || p.kept.version !== v || p.kept.volume !== volume
  for (const p of s.parts) {
    const pick = pickIn(p), volume = p.volume ?? 0
    if (!pick) continue
    if (p.part !== SYNTH) longest = Math.max(longest, (pick.v as Take).lengthMs ?? 0)
    if (!differs(p, pick.row.key, pick.v.id, volume)) continue
    if (p.part === SYNTH) synthMoved = true
    else { text = withSound(text, p.sound, declOf(pick.row as Instrument, pick.v as Take, volume)); bandMoved = true }
    next.set(p.part, { row: pick.row.key, version: pick.v.id, volume })
    named.push(`the ${p.part === SYNTH ? 'synth' : p.sound} as ${pick.row.name} v${pick.v.id} “${pick.v.label}”${volume !== (p.kept?.volume ?? 0) ? ` at ${decibels(volume)}` : ''}`)
  }
  if (cueVolume) named.push(`the whole cue ${decibels(cueVolume)}`)
  if (!named.length) return 'the game already plays every pick and volume here'
  const synthPick = lane ? pickIn(lane) : null, toInstrument = !!synthPick && !isSynth(synthPick.row)
  if (synthMoved && toInstrument && cues.some((c) => DERIVED.has(c))) return failKeep(dir, `the game tunes ${cues.filter((c) => DERIVED.has(c)).join(' and ')} to each guesser's place from its synth layers (client/sketch.ts), so its synth stays a synth: pick a synth version`)
  const mark = (keeping: TuneSet['keeping'], said?: KeptSaid) => update<null, TuneSet>(dir, (now) => ({ set: { ...now, keeping, ...(said ? { keptSaid: said } : {}) }, out: null }))
  mark({ since: new Date().toISOString(), pid: process.pid })
  const own = synthChart(s.name)
  const touched = [...(band ? [tuneFile(band), wavFile(band)] : []), tuneFile(own), wavFile(own), CHARTS_TS, CUES_TS, RECORDS, CREDITS, MANIFEST, RULES]
  const before = new Map(touched.map((f) => [f, existsSync(f) ? readFileSync(f) : null]))
  const t0 = performance.now()
  try {
    const was = levelsOf(cues)
    let charts = readFileSync(CHARTS_TS, 'utf8'), bandMs: number | null = null, tailSaid = ''
    if (band && bandMoved) {
      const chart = chartOf(band) as Phrase, body = writtenMs(band) - chart.tail * 1000, base = s.tail ?? chart.tail
      const tail = tailFor(Math.max(longest, body + base * 1000), body, base, ONCE_CAP_S)
      if (tail !== chart.tail) {
        if (!tailLine(band).test(charts)) throw new Error(`client/band/charts.ts gives the ${band} chart no tail`)
        charts = charts.replace(tailLine(band), `$1${tail}`)
        writeFileSync(CHARTS_TS, charts)
        bandMs = body + tail * 1000
        tailSaid = `; its tail from ${chart.tail} s to ${tail} s`
      }
      writeFileSync(tuneFile(band), text)
      say(`wrote ${named.join('; ')} into client/band/${band}.strudel${tailSaid}; rendering it`)
      run(['tools/band/band.ts', band])
    }
    let synth: ((recipe: Recipe) => Layer[]) | null = null
    if (lane && synthPick && synthMoved) {
      const volume = lane.volume ?? 0
      if (isSynth(synthPick.row)) {
        if (existsSync(tuneFile(own))) {
          rmSync(tuneFile(own), { force: true }); rmSync(wavFile(own), { force: true })
          charts = chartsWith(charts, own, null)
          writeFileSync(CHARTS_TS, charts)
          const records = JSON.parse(readFileSync(RECORDS, 'utf8')) as Record<string, unknown>
          delete records[own]
          writeFileSync(RECORDS, `${JSON.stringify(records, null, 2)}\n`)
          run(['tools/band/band.ts'])
        }
        const layers = (synthPick.v as Patch).layers
        synth = (recipe) => scaledLayers(layers, gainOf(volume) * factorOf(recipe, lane, band))
      } else {
        const v = synthPick.v as Take, score = scoreOf(lane)
        const tail = tailFor(v.lengthMs ?? score.cycleMs, score.cycleMs, SYNTH_TAIL, ONCE_CAP_S)
        writeFileSync(tuneFile(own), chartText(score.cycleMs, SYNTH, declOf(synthPick.row as Instrument, v, 0), score.lines))
        charts = chartsWith(charts, own, { channels: phoneOnly(cues) ? 1 : 2, cycles: 1, tail })
        writeFileSync(CHARTS_TS, charts)
        say(`wrote the synth as ${synthPick.row.name} v${v.id} into client/band/${own}.strudel; rendering it`)
        run(['tools/band/band.ts', own])
        const ms = score.cycleMs + tail * 1000, game = gameLayers(lane)
        synth = (recipe) => [stemLayer(bandFile(own), ms, score.onsetMs, gainOf(volume) * factorOf(recipe, lane, band), sendsOf(game))]
      }
    }
    let source = readFileSync(CUES_TS, 'utf8')
    const written: Record<string, Recipe> = { ...recipes() }
    for (const cue of cues) {
      const r = rewritten(source, cue, (recipe) => {
        const kept = keptRecipe(recipe, band ? bandFile(band) : null, bandMs, synth ? synth(recipe) : recipe.filter((l) => !band || !playsFile(l, bandFile(band))))
        written[cue] = kept
        return kept
      })
      if (r === null) throw new Error(`client/cues.ts has no one-line recipe for ${cue}`)
      source = r
    }
    const driven = drivenErrors(written)
    if (driven.length) throw new Error(driven.join('; '))
    writeFileSync(CUES_TS, source)
    const moved = levelsOf(cues), held: string[] = []
    for (const cue of cues) {
      const by = was[cue] + cueVolume - moved[cue]
      if (Math.abs(by) < 0.05) continue
      source = rescaled(source, cue, 10 ** (by / 20))!
      held.push(`${cue} ${by > 0 ? 'up' : 'down'} ${Math.abs(by).toFixed(1)} dB`)
    }
    writeFileSync(CUES_TS, source)
    if (cueVolume) {
      let rules = readFileSync(RULES, 'utf8')
      for (const cue of cues) rules = trimmed(rules, cue, cueVolume)
      writeFileSync(RULES, rules)
    }
    const now = levelsOf(cues)
    const hold = cueVolume ? `to put each cue ${decibels(cueVolume)} from where it was, its trim against its loudness tier moved by that` : 'to hold each cue where it was'
    const said = `kept ${named.join('; ')}: rendered in ${Math.round((performance.now() - t0) / 1000)} s${tailSaid ? `; the cue runs ${Math.round(bandMs!)} ms, its band layer held to match` : ''}; ${held.length ? `${hold}, the whole cue moved: ${held.join(', ')}` : `each cue stayed within 0.05 dB of ${cueVolume ? 'its new loudness' : 'where it was'}`}; now ${cues.map((c) => `${c} ${now[c].toFixed(1)} LUFS`).join(', ')}`
    update<null, TuneSet>(dir, (x) => {
      const { volume: _, ...rest } = x
      return { set: { ...rest, keeping: null, keptSaid: { at: new Date().toISOString(), text: said, ok: true }, ...(bandMs ? { loopMs: Math.round(bandMs) } : {}), parts: rest.parts.map((p) => (next.has(p.part) ? { ...p, kept: next.get(p.part)! } : p)) }, out: null }
    })
    say(said)
    return said
  } catch (e) {
    for (const [f, b] of before) { if (!b) rmSync(f, { force: true }); else if (!existsSync(f) || !readFileSync(f).equals(b)) writeFileSync(f, b) }
    const text = `not kept: ${(e as Error).message}; the charts, their WAVs, the cues and the trims are back as they were`
    mark(null, { at: new Date().toISOString(), text, ok: false })
    throw new Error(text)
  }
}

function failKeep(dir: string, why: string): never {
  const text = `not kept: ${why}`
  update<null, TuneSet>(dir, (now) => ({ set: { ...now, keptSaid: { at: new Date().toISOString(), text, ok: false } }, out: null }))
  throw new Error(text)
}

export const keepSet = (setId: string) => (isCueSet(readSet<TuneSet>(dirOf(setId))) ? keepCue(setId) : keepTune(setId))

export function gameLines(except: string[]): string[] {
  const charts = Object.entries(CHARTS as Record<string, Chart>).filter(([name, c]) => !except.includes(name) && !isVoice(c) && !isImpulse(c)).map(([name]) => name)
  const lines = charts.map((name) => {
    const sounds = Object.entries(soundsOf(tuneText(name)))
    return `- ${name}: ${sounds.length ? sounds.map(([k, x]) => `${k.replace(/_/g, ' ')} (${soundIn(x.voice) || 'layered'})`).join(', ') : 'its chart declares no sounds'}`
  })
  const synth = Object.keys(RECIPES).filter((cue) => !(RECIPES as Record<string, Recipe>)[cue].some((l) => typeof l.source === 'object'))
  return ['The rest of the game: each band chart and the instruments the game plays in it.', ...lines, `The other ${synth.length} cues are synthesized, with no band instruments.`]
}

export function wholeBoard(s: AnySet): string {
  if (!isTune(s)) return boardOf(s)
  if (!isCueSet(s)) return [boardOf(s), ...gameLines([s.tune])].join('\n')
  const band = bandOf(s), cues = cuesIn(s), lane = s.parts.find((p) => p.part === SYNTH)
  const head = [`The cue: ${band ? `the ${band} chart with the synth layers under it` : `the ${s.name} sound, synthesized`}, played once, ${cueWords(cues)}, ${s.loopMs} ms long, ${phoneOnly(cues) ? 'mono, on a phone' : 'stereo'}. The whole cue's volume is ${decibels(s.volume ?? 0)} (part ${CUE}), against where the game has it now.`]
  const synth = lane ? [`The synth lane (part ${SYNTH}) ${lane.hits ? `plays hits at ${scoreOf(lane).lines.length} onsets, no steady pitch` : `plays the notes ${[...new Set(playedOf(gameLayers(lane)).notes.map((n) => noteName(n.midi!)))].join(' ')}`}; an instrument on it plays those as client/band/${synthChart(s.name)}.strudel, with these lines:`, ...scoreOf(lane).lines.map((l) => `  ${l}`)] : []
  return [...head, boardOf(s), ...synth, ...gameLines([...(band ? [band] : []), synthChart(s.name)])].join('\n')
}

export function makePatch(setId: string, from: string, json: string, meta: { label: string; how: string }): { patch: Patch; said: string[] } {
  const t0 = performance.now(), checked = checkLayers(json)
  if ('errors' in checked) throw new Error(`no version made; the layers need these changes:\n${checked.errors.map((e) => `- ${e}`).join('\n')}`)
  const dir = dirOf(setId), s = readSet<TuneSet>(dir), lane = partIn(s, SYNTH), row = lane.rows.find(isSynth)
  if (!row) throw new Error('the synth lane has no synth row')
  const was = row.versions.find((v) => v.id === from)
  if (!was) throw new Error(`the synth row has no version ${from}`)
  const before = level(was.layers).lufs, raw = level(checked.layers).lufs
  const layers = scaledLayers(checked.layers, 10 ** ((before - raw) / 20))
  const test = { ...recipes() }
  for (const cue of cuesIn(s)) test[cue] = keptRecipe(test[cue], bandOf(s) ? bandFile(bandOf(s)!) : null, null, layers)
  const driven = drivenErrors(test)
  if (driven.length) throw new Error(`no version made: ${driven.join('; ')}`)
  const said = [
    `levelled to v${from}: it came out ${signed(raw - before)} dB against it and was turned ${raw > before ? 'down' : 'up'} by that, every layer's gain alike`,
    measuredLine(`v${from}`, measuredOf(was.layers)),
  ]
  const out = update<Patch, TuneSet>(dir, (now) => {
    const r = rowOf(now, SYNTH, row.key), id = nextId(r)
    const patch = patchOf(layers, { id, label: meta.label, how: meta.how, from, madeIn: Math.round((performance.now() - t0) / 100) / 10 })
    return { set: appendVersion(now, SYNTH, row.key, patch), out: patch }
  })!
  said.push(measuredLine(`v${out.id}`, measuredOf(out.layers)))
  return { patch: out, said }
}
