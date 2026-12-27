import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodeWav, load } from '../qa/bench/audio.ts'
import type { Pcm } from '../qa/bench/dsp.ts'
import { type Action, cut, open, RATE } from '../qa/bench/engine.ts'
import { loudness } from '../loudness-model.ts'
import { RECIPES } from '../../client/cues.ts'
import { POUR_CUES } from '../../client/board-cues.ts'
import type { Cue } from '../../client/sound.ts'
import { ownLevel, renderStereo } from '../loudness.ts'
import { runsOf, spreadOf, type Stem } from '../qa/bench/moment.ts'
import { loadRules } from '../qa/bench/rules.ts'
import { kitTarget, SCORES, type Score } from './scores.ts'

type Logged = { at: number; what: string; detail?: { cue: string; offsetMs: number; rateScale: number; gain?: number } }
type Sound = { atMs: number; name: string; rate: number; gain?: number }

const [work, ...wanted] = process.argv.slice(2)
if (!work) {
  console.log(`usage: node tools/foley/score.ts <work dir> [score ...]\nreads <work dir>/film/<scene> and <work dir>/kits/*.flac, writes <work dir>/samples\nscores: ${Object.keys(SCORES).join(' ')}`)
  process.exit(1)
}

const phonOf = (p: Pcm) => loudness(p.left, p.right, p.rate).phon
const scaled = (p: Pcm, gain: number): Pcm => ({ rate: p.rate, left: p.left.map((v) => v * gain), right: p.right.map((v) => v * gain) })
const faster = (p: Pcm, rate: number): Pcm => {
  if (rate === 1) return p
  const read = (x: Float32Array) => Float32Array.from({ length: Math.floor(x.length / rate) }, (_, i) => {
    const at = i * rate, k = Math.floor(at)
    return x[k] + (at - k) * ((x[k + 1] ?? 0) - x[k])
  })
  return { rate: p.rate, left: read(p.left), right: read(p.right) }
}

const levelled = new Map<string, Pcm>()
function kitSound(name: string, rate: number): Pcm {
  const known = levelled.get(name)
  if (known) return faster(known, rate)
  const target = kitTarget(name)
  const raw = load(join(work, 'kits', `${name}.flac`))
  let gain = 0.1
  for (let i = 0; i < 6; i++) gain *= 10 ** ((target - phonOf(scaled(raw, gain))) / 20)
  const out = scaled(raw, gain)
  levelled.set(name, out)
  return faster(out, rate)
}

const lay = (onto: Pcm, sound: Pcm, atMs: number) => {
  const from = Math.round((atMs / 1000) * RATE)
  for (let i = Math.max(0, -from); i < sound.left.length && from + i < onto.left.length; i++) {
    onto.left[from + i] += sound.left[i]
    onto.right[from + i] += sound.right[i]
  }
}

const gameSounds = new Map<string, Pcm>()
function gameSound(cue: string): Pcm {
  if (!gameSounds.has(cue)) gameSounds.set(cue, { rate: RATE, ...renderStereo(RECIPES[cue as Cue]) })
  return gameSounds.get(cue)!
}

const rules = loadRules().momentRules!
let broken = 0
function judgeCut(label: string, sounds: Sound[], fromKit: Set<Sound>): void {
  const stems = sounds.map((s): Stem => ({ sound: s.name, atMs: s.atMs, leadMs: 0, gain: s.gain ?? 1, pcm: scaled(fromKit.has(s) ? kitSound(s.name, s.rate) : faster(gameSound(s.name), s.rate), s.gain ?? 1) }))
  const spread = spreadOf(rules, stems.filter((s) => !(POUR_CUES as string[]).includes(s.sound)))
  if (!spread) return
  const runs = runsOf(rules, stems.filter((s) => !ownLevel(s.sound))).filter((r) => r.overPhon > rules.run.over.pass)
  const bad = spread.apartPhon > rules.spread.pass || runs.length > 0
  if (bad) broken++
  console.log(`${bad ? '✗' : ' '} ${label}: ${sounds.map((s, i) => `${s.name} ${phonOf(stems[i].pcm).toFixed(0)}`).join(', ')}; loudest ${spread.loudest} ${spread.loudestPhon}, quietest ${spread.quietest} ${spread.quietestPhon}, ${spread.apartPhon} apart (most ${rules.spread.pass}, the points left out)${runs.map((r) => `; ${r.count} ${r.sound} together are ${r.overPhon} over one`).join('')}`)
}

const session = await open()
const seconds = (p: Pcm) => p.left.length / p.rate
for (const name of wanted.length ? wanted : Object.keys(SCORES)) {
  const score: Score = SCORES[name]
  const dir = join(work, 'film', score.film ?? name)
  if (!existsSync(join(dir, 'events.json'))) {
    console.log(`${name}: no film yet`)
    continue
  }
  const { zeroMs, events } = JSON.parse(readFileSync(join(dir, 'events.json'), 'utf8')) as { zeroMs: number; events: Logged[] }
  const cues = events.filter((e) => e.what === 'cue').map((e) => ({ atMs: e.at + e.detail!.offsetMs - zeroMs, name: e.detail!.cue, rate: e.detail!.rateScale, gain: e.detail!.gain ?? 1 })).sort((a, b) => a.atMs - b.atMs)
  const nth: Record<string, number> = {}
  const kept: Sound[] = [], added: Sound[] = [...(score.add ?? []).map(([atMs, sound, gain]) => ({ atMs, name: sound, rate: 1, gain }))]
  for (const c of cues) {
    const swap = score.swap[c.name]
    if (score.mute?.some(([cue, at]) => cue === c.name && Math.abs(at - c.atMs) < 60)) continue
    if (swap === undefined) kept.push(c)
    else {
      const i = nth[c.name] = (nth[c.name] ?? -1) + 1
      const to = swap === null ? null : Array.isArray(swap) ? swap[Math.min(i, swap.length - 1)] : swap
      if (to === '=') kept.push(c)
      else if (to) added.push({ atMs: c.atMs + (score.shift?.[to] ?? 0), name: to, rate: score.rates?.[to]?.[i] ?? (score.keepRate ? c.rate : 1), gain: [score.gains?.[to] ?? 1].flat()[i] ?? [score.gains?.[to] ?? 1].flat().at(-1) })
    }
  }
  const film = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(dir, 'silent.mp4')], { encoding: 'utf8' })
  const whole = Number(film.stdout)
  const mix = async (list: Sound[], extra: Sound[]): Promise<Pcm> => {
    const actions: Action[] = list.filter((c) => c.atMs + zeroMs >= 0).map((c) => ({ at: (c.atMs + zeroMs) / 1000, cue: c.name, rateScale: c.rate, gain: c.gain }))
    if (score.bed) {
      const [from, to] = score.bed, heardFrom = Math.max(from, -zeroMs), at = (heardFrom + zeroMs) / 1000, left = to - heardFrom
      actions.push({ at, bed: 'tension', intensity: (heardFrom - from) / (to - from), offsetMs: left % 1000, endsInMs: left }, { at, intensity: 1, overMs: left }, { at: ((score.bedStops ?? to) + zeroMs) / 1000, stopBed: true })
    }
    const made = actions.length ? (await session.render({ actions, seconds: whole + 0.1 })).pcm : { rate: RATE, left: new Float32Array(whole * RATE), right: new Float32Array(whole * RATE) }
    const pcm = { rate: RATE, left: made.left.slice(), right: made.right.slice() }
    for (const s of extra) lay(pcm, scaled(kitSound(s.name, s.rate), s.gain ?? 1), s.atMs + zeroMs)
    return pcm
  }
  mkdirSync(join(work, 'samples'), { recursive: true })
  for (const [tag, pcm] of [['new', await mix(kept, added)], ['now', await mix(cues, [])]] as const) {
    const pieces = score.cuts.map(([from, to]) => ({ from: (from + zeroMs) / 1000, to: Math.min(whole, (to + zeroMs) / 1000) }))
    const parts = pieces.map(({ from, to }) => {
      const part = cut(pcm, from)
      const length = Math.round((to - from) * RATE), edge = Math.round(0.04 * RATE)
      const fade = (x: Float32Array) => x.slice(0, length).map((v, i) => v * Math.min(1, i / edge, (length - i) / edge))
      return { rate: RATE, left: fade(part.left), right: fade(part.right) }
    })
    const join2 = (side: 'left' | 'right') => Float32Array.from(parts.flatMap((p) => [...p[side]]))
    const out = { rate: RATE, left: join2('left'), right: join2('right') }
    const wav = join(work, 'samples', `${name}-${tag}.wav`), mp4 = join(work, 'samples', `${name}-${tag}.mp4`)
    writeFileSync(wav, encodeWav(out))
    const cuts = pieces.map(({ from, to }, i) => `[0:v]trim=${from}:${to},setpts=PTS-STARTPTS[v${i}]`).join(';')
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', join(dir, 'silent.mp4'), '-i', wav, '-filter_complex', `${cuts};${pieces.map((_, i) => `[v${i}]`).join('')}concat=n=${pieces.length}:v=1[v]`, '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-crf', '21', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', mp4], { encoding: 'utf8' })
    if (made.status) throw new Error(made.stderr)
    const peak = out.left.reduce((m, v, i) => Math.max(m, Math.abs(v), Math.abs(out.right[i])), 0)
    console.log(`${name}-${tag}: ${seconds(out).toFixed(1)} s, loudest ${phonOf(out)} phon, peak ${(20 * Math.log10(peak)).toFixed(1)} dB`)
  }
  const near = [...added, ...kept].sort((a, b) => a.atMs - b.atMs).filter((s) => score.cuts.some(([a, b]) => s.atMs >= a && s.atMs < b))
  writeFileSync(join(work, 'samples', `${name}.txt`), near.map((s) => `${Math.round(s.atMs)} ${s.name}`).join('\n') + '\n')
  if (!score.builds) score.cuts.forEach(([a, b], i) => judgeCut(`${name} ${i + 1}`, near.filter((s) => s.atMs >= a && s.atMs < b), new Set(added)))
  const parts = join(work, 'samples', 'parts')
  mkdirSync(parts, { recursive: true })
  const placed = score.cuts.flatMap(([from, to], i) => {
    const before = score.cuts.slice(0, i).reduce((sum, [a, b]) => sum + b - a, 0)
    return near.filter((s) => s.atMs >= from && s.atMs < to).map((s) => {
      const at = (before + s.atMs - from) / 1000
      if (kept.includes(s)) return { at, cue: s.name, rateScale: s.rate, gain: s.gain }
      const file = resolve(parts, `${s.name}${s.rate === 1 ? '' : `@${s.rate.toFixed(3)}`}.wav`)
      writeFileSync(file, encodeWav(kitSound(s.name, s.rate)))
      return { at, file, gain: s.gain }
    })
  })
  writeFileSync(join(work, 'samples', `${name}.json`), JSON.stringify({ about: score.about, actions: placed }, null, 1))
}
await session.close()
if (broken) {
  console.log(`${broken} cuts break a loudness rule: move a sound's tier in client/cues.ts, its trim in rules.json or its gain in SCORES`)
  process.exitCode = 1
}
