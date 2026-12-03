import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Pcm } from '../bench/dsp.ts'
import { envelope } from '../bench/analysis.ts'
import { encodeFlac } from '../../band/loops.ts'
import { ROOT } from '../../band/manifest.ts'
import type { Session } from '../../band/render.ts'
import { mappingOf, perSlot, withSound, type Sound } from '../../band/sounds.ts'
import { shapeOf } from './render.ts'
import { appendVersion, nextId, readSet, rowOf, update, writeSet, type Instrument, type Part, type Row, type Kept, type KeptSaid, type Take, type ToneSet, type TuneSet, type Version, type Voiced } from './set.ts'
import { DRY, beatName, bpmOf, heardOf, keptSound, layersOf, levelled, loadPcm, loopsNow, manifestFile, median, monoOf, notesOf, renderNote, seamJump, tuneFile, tuneText, type Heard } from './tune.ts'
import { RECORDS, publicFile } from '../../band/record.ts'
import { loopFile } from '../../../client/band/charts.ts'
import { decibels } from './volume.ts'

export const TONES = join(ROOT, '.qa', 'sound', 'tones')
export const dirOf = (set: string) => join(TONES, set)
const scratch = (set: string) => { const d = join(ROOT, 'cache', 'tones', set); mkdirSync(d, { recursive: true }); return d }

export const MIN_SPAN_MS = 200
export const MAX_SPAN_MS = 6000

export const partIn = (s: TuneSet, name: string): Voiced => { const p = s.parts.find((x) => x.part === name); if (!p) throw new Error(`the set has no sound ${name}`); return p }
export const slotValue = (part: Voiced) => (part.hits ? part.slots.indexOf(part.note) : part.note)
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
  const t0 = performance.now(), dir = dirOf(setId), s = readSet<TuneSet>(dir), part = partIn(s, partName)
  const row = newRow ?? rowOf(s, partName, rowKey)
  const was = meta.from ? row.versions.find((v) => v.id === meta.from) : undefined
  const kept = keptSound(s.tune, part.sound)
  const start = was && !was.making ? { even: was.even ?? {}, level: was.level } : { even: kept.even ?? {}, level: kept.level }
  const l = await levelled(session, s.tune, part.sound, { voice, ...row.map, ...start })
  const text = withSound(tuneText(s.tune), part.sound, declOf(row, { voice, even: l.even, level: l.level }))
  const note = await renderNote(session, text, part.sound, part.hits, slotValue(part), part.heldMs)
  const mono = monoOf(note), heard = heardOf(mono, note.rate)
  const said: string[] = []
  const bar = 240000 / bpmOf(text)
  said.push(`rendered the ${part.sound}${part.sound.endsWith('s') ? "'" : "'s"} ${Object.keys(l.layers).length === 1 ? 'layer' : `${Object.keys(l.layers).length} layers`} over the tune's ${s.bars} bars in ${l.seconds.toFixed(1)} s (${l.renders} ${l.renders === 1 ? 'render' : 'renders'})`)
  said.push(`levelled note by note to what the game plays now: ${Math.abs(l.gap) < 0.05 ? 'it came out level with it' : `it came out ${signed(l.gap)} dB against it and was turned ${l.gap > 0 ? 'down' : 'up'} by that`}; each ${part.hits ? 'hit' : 'pitch'} within ${l.spread.toFixed(1)} dB of the others`)
  const old = was && !was.making && existsSync(join(dir, was.note)) ? heardOf(monoOf(loadPcm(join(dir, was.note))), note.rate) : null
  said.push(`the ${part.hits ? 'hit' : 'note'} heard alone ${heardLine(heard)}${old ? `; v${was!.id} ${heardLine(old)}` : ''}`)
  if (/\.delay\w*\(/.test(voice)) {
    const dry = await renderNote(session, withSound(text, part.sound, declOf(row, { voice: `${voice}${DRY}`, even: l.even, level: l.level })), part.sound, part.hits, slotValue(part), part.heldMs)
    const echoes = echoesOf(mono, monoOf(dry), note.rate)
    const spacing = echoes.map((e, i) => (i ? e - echoes[i - 1] : e))
    said.push(`its echo${echoes.length ? ` repeats ${spacing.join(', ')} ms apart${spacing.map((x) => beatName(x, bar)).some(Boolean) ? ` (${spacing.map((x) => beatName(x, bar) ?? 'off the beat').join(', ')} at the tune's tempo)` : ''}` : ' makes no separate repeats'}`)
  }
  for (const [name, layer] of Object.entries(l.layers)) {
    const j = seamJump(layer.pcm)
    const loop = layersOf(s.tune, part.sound).find((x) => x.name === name)!
    said.push(`${name}: ${loop.bars} ${loop.bars === 1 ? 'bar' : 'bars'}, ${layer.stereo ? 'stereo' : 'mono'}, ${j.jump <= j.usual ? 'the seam is smooth' : `the seam jumps ${(20 * Math.log10(j.jump / j.usual)).toFixed(0)} dB over the loop's usual step`}${layer.problems.length ? `; ${layer.problems.join('; ')}` : ''}`)
  }
  const spanMs = Math.min(MAX_SPAN_MS, Math.max(MIN_SPAN_MS, Math.ceil((heard.ringMs + 40) / 10) * 10))
  const take: Omit<Take, 'id' | 'files' | 'note'> = {
    ...meta, voice, at: meta.at ?? new Date().toISOString(), level: l.level, ...(Object.keys(l.even).length ? { even: l.even } : {}),
    ...(Object.values(l.layers).some((x) => x.stereo) ? { stereo: Object.entries(l.layers).filter(([, x]) => x.stereo).map(([k]) => k) } : {}),
    shape: shapeOf(mono, note.rate, spanMs), spanMs, ringMs: heard.ringMs, madeIn: Math.round((performance.now() - t0) / 100) / 10,
  }
  const tmp = scratch(setId), stamp = `${process.pid}.${Date.now()}`
  const temp = (name: string) => join(tmp, `next.${stamp}.${name}.flac`)
  const outputs: [string, Pcm, 1 | 2][] = [...Object.entries(l.layers).map(([k, x]) => [k, x.pcm, x.stereo ? 2 : 1] as [string, Pcm, 1 | 2]), ['note', note, 2]]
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
      if (reuse) next = { ...next, parts: next.parts.map((p) => (p.part !== partName ? p : { ...p, rows: p.rows.map((x) => (x.key !== rowKey ? x : { ...x, versions: x.versions.map((y) => (y.id === reuse ? v : y)) })) })) }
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
        const missing = fr ? fr.versions.filter((v) => !nr.versions.some((x) => x.id === v.id)) : []
        added.versions += missing.length
        return missing.length ? { ...nr, versions: [...nr.versions, ...missing].sort((a, b) => Number(a.id) - Number(b.id)) } : nr
      }), ...fp.rows.filter((fr) => !np.rows.some((x) => x.key === fr.key)).map((fr) => { added.rows++; added.versions += fr.versions.length; return fr })] }
    })
    return { set: { ...now, parts: [...merged, ...now.parts.filter((x) => !fresh.parts.some((f) => f.part === x.part))] }, out: null }
  })
  return { id, added }
}

export function unmade(id: string): { part: string; row: string; version: Take }[] {
  const s = readSet<TuneSet>(dirOf(id))
  return s.parts.flatMap((p) => p.rows.flatMap((r) => r.versions.filter((v) => v.making).map((v) => ({ part: p.part, row: r.key, version: v }))))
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

export const pickIn = (p: Voiced): { row: Instrument; v: Take } | null => {
  const row = p.rows.find((r) => r.key === p.current) ?? p.rows[0]
  const v = row?.versions.find((x) => x.id === row.current) ?? row?.versions[0]
  return row && v && !v.making ? { row, v } : null
}

export function backToKept(s: TuneSet): TuneSet {
  return { ...s, parts: s.parts.map((p) => {
    if (!p.kept) return p
    const k = p.kept, { volume: _, ...rest } = p
    return { ...rest, ...(k.volume ? { volume: k.volume } : {}), current: k.row, rows: p.rows.map((r) => (r.key === k.row ? { ...r, current: k.version } : r)) }
  }) }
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
    text = withSound(text, p.sound, declOf(pick.row, pick.v, volume))
    for (const l of loops) if (l.sound === p.sound) {
      layers.push(l.name)
      if (pick.v.stereo?.includes(l.name)) l.pan = 'stereo'
    }
    next.set(p.part, { row: pick.row.key, version: pick.v.id, volume })
    named.push(`the ${p.sound} as ${pick.row.name} v${pick.v.id} “${pick.v.label}”${volume !== (p.kept?.volume ?? 0) ? ` at ${decibels(volume)}` : ''}`)
  }
  const mark = (keeping: TuneSet['keeping'], said?: KeptSaid) => update<null, TuneSet>(dir, (now) => ({ set: { ...now, keeping, ...(said ? { keptSaid: said } : {}) }, out: null }))
  if (!next.size) return 'the game already plays every pick and volume here'
  mark({ since: new Date().toISOString(), pid: process.pid })
  const touched = [tuneFile(tune), manifestFile(tune), RECORDS, MUSIC, ...layers.map((l) => publicFile(loopFile(tune, l)))]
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
