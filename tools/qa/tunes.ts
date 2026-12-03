import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { withShared } from '../band/shared.ts'
import { mulberry32 } from '../../shared/random.ts'

export type TuneNote = { at: number; ms: number; midi: number | null; to?: number; by: string; gain: number; over?: true }
export type Tune = { bpm?: number; bars?: number; notes: TuneNote[] }
export type ChartNote = { at: number; ms: number; midi: number | null; by: string; gain: number }
export type Layer = { source: string | { file: string }; freq?: number; freqTo?: number; delay?: number; attack?: number; decay?: number; sustain?: number; release?: number; gain?: number; head?: number; rate?: number; fm?: unknown }

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TAKES = join(ROOT, '.qa', 'sound', 'takes')
const TREES = join(ROOT, 'cache', 'tunes')
const BED_BARS = 4
const BED_SEED = Math.floor(mulberry32(1)() * 2 ** 31)
const SOUNDS_HIGHER: Record<string, number> = { vibraphone: 12, 'gm_glockenspiel:0': 12 }
const OVERTONE = { ratio: 1.9, quieter: 0.67, together: 5 }

registerHooks({
  resolve(specifier, context, nextResolve) {
    const r = nextResolve(specifier, context)
    return /@kabelsalat\/[a-z]+\/dist\/index\.js$/.test(r.url) ? { ...r, url: r.url.replace(/index\.js$/, 'index.mjs'), format: 'module' } : r
  },
})

const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places
const midiOf = (hz: number) => 69 + 12 * Math.log2(hz / 440)
const lengthOf = (l: Layer) => (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0)

export function notesOf(layers: Layer[], chart: (file: string) => ChartNote[], rate = 1): TuneNote[] {
  const out: TuneNote[] = []
  const up = 12 * Math.log2(rate)
  for (const l of layers) {
    const at = (l.delay ?? 0) / rate, gain = l.gain ?? 1, length = lengthOf(l)
    if (typeof l.source === 'object') {
      const speed = (l.rate ?? 1) * rate, head = l.head ?? 0, end = head + length * (l.rate ?? 1)
      for (const n of chart(l.source.file)) {
        if (n.at < head - 1 || n.at >= end) continue
        out.push({ at: round(at + (n.at - head) / speed), ms: round(Math.min(n.ms, end - n.at) / speed), midi: n.midi === null ? null : round(n.midi + 12 * Math.log2(speed)), by: n.by, gain: round(n.gain * gain, 3) })
      }
    } else if (l.source === 'noise' || l.freq === undefined) out.push({ at: round(at), ms: round(length / rate), midi: null, by: 'noise', gain: round(gain, 3) })
    else out.push({ at: round(at), ms: round(length / rate), midi: round(midiOf(l.freq) + up), ...(l.freqTo ? { to: round(midiOf(l.freqTo) + up) } : {}), by: l.fm ? `${l.source} bell` : l.source, gain: round(gain, 3) })
  }
  for (const n of out) {
    if (n.midi === null || n.to !== undefined || !/^(sine|triangle|square|sawtooth)$/.test(n.by)) continue
    const under = out.some((m) => m !== n && m.midi !== null && m.to === undefined && Math.abs(m.at - n.at) <= OVERTONE.together
      && 2 ** ((n.midi! - m.midi) / 12) >= OVERTONE.ratio && n.gain <= m.gain * OVERTONE.quieter && n.ms <= m.ms)
    if (under) n.over = true
  }
  return out.sort((a, b) => a.at - b.at || (a.midi ?? 0) - (b.midi ?? 0))
}

function tree(commit: string): string {
  const dir = join(TREES, commit)
  if (existsSync(dir)) return dir
  const files = execFileSync('git', ['ls-tree', '-r', '--name-only', commit, 'client', 'shared'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n').filter((f) => /^(shared\/[^/]+\.ts|client\/[^/]+\.ts|client\/band\/[^/]+\.(ts|strudel))$/.test(f) && !f.endsWith('.test.ts'))
  mkdirSync(dir, { recursive: true })
  execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['archive', commit, ...files], { cwd: ROOT, maxBuffer: 1 << 28 }) })
  return dir
}

type Slot = number | string
type Chart = { cycles?: number; slotMs?: number; slots?: readonly Slot[] }

async function strudel(): Promise<(code: string, cycles: number) => Promise<ChartNote[]>> {
  const saved = { log: console.log, warn: console.warn }
  console.log = () => {}
  console.warn = () => {}
  const core = await import('@strudel/core')
  const mini = await import('@strudel/mini')
  const tonal = await import('@strudel/tonal')
  const webaudio = await import('@strudel/webaudio')
  const { transpiler } = await import('@strudel/transpiler')
  await core.evalScope(core, mini, tonal, webaudio)
  const repl = core.repl({ defaultOutput: () => {}, getTime: () => 0, transpiler, onEvalError: (err: Error) => { throw err } })
  Object.assign(console, saved)
  return async (code, cycles) => {
    console.log = () => {}
    try {
      repl.setCps(0.5)
      const pattern = await repl.evaluate(code, false)
      const cps = repl.scheduler.cps as number
      const haps = pattern.queryArc(0, cycles, { _cps: cps }) as { value: Record<string, unknown>; whole: { begin: unknown; end: unknown }; hasOnset(): boolean }[]
      return haps.filter((h) => h.hasOnset()).map((h) => {
        const v = h.value, begin = Number(h.whole.begin), end = Number(h.whole.end)
        const clip = typeof v.clip === 'number' ? v.clip : 1
        const written = typeof v.freq === 'number' ? core.freqToMidi(v.freq) : typeof v.note === 'number' ? v.note : typeof v.note === 'string' ? core.noteToMidi(v.note) : null
        const s = String(v.s ?? 'triangle')
        const midi = written === null ? null : written + (SOUNDS_HIGHER[`${s}:${v.n ?? 0}`] ?? SOUNDS_HIGHER[s] ?? 0) + (typeof v.speed === 'number' && v.speed > 0 ? 12 * Math.log2(v.speed) : 0)
        const rung = v.sustain === 0 && typeof v.decay === 'number' ? v.decay * 1000 : Infinity
        const held = ((typeof v.duration === 'number' ? v.duration : ((end - begin) / cps) * clip) + (typeof v.release === 'number' ? v.release : 0)) * 1000
        return { at: (begin / cps) * 1000, ms: Math.min(held, rung), midi, by: midi === null && v.n !== undefined ? `${s}:${v.n}` : s, gain: (typeof v.gain === 'number' ? v.gain : 1) * (typeof v.velocity === 'number' ? v.velocity : 1) }
      })
    } finally {
      Object.assign(console, saved)
    }
  }
}

export async function tunes(take: string): Promise<Record<string, Tune>> {
  const dir = join(TAKES, take)
  const meta = JSON.parse(readFileSync(join(dir, 'take.json'), 'utf8')) as { commit: string; dirty?: boolean; sounds: { name: string; kind: string }[] }
  const stored = JSON.parse(readFileSync(join(dir, 'recipes.json'), 'utf8')) as { recipes: Record<string, Layer[]>; beds: Record<string, { bpm: number; bars: number }> }
  const program = JSON.parse(readFileSync(join(ROOT, 'tools', 'qa', 'bench', 'program.json'), 'utf8')) as { variants: Record<string, { cue: string; rateScale: number }> }
  const at = meta.dirty ? ROOT : tree(meta.commit)
  const table = join(at, 'client', 'band', 'charts.ts')
  const charts = existsSync(table) ? ((await import(pathToFileURL(table).href)).CHARTS as Record<string, Chart>) : {}
  const play = await strudel()
  const read = new Map<string, ChartNote[]>()
  for (const [name, chart] of Object.entries(charts)) {
    const { slots, slotMs } = chart
    if ('impulse' in chart) continue
    const shared = join(at, 'client', 'band', 'shared.strudel')
    const played = await play(withShared(readFileSync(join(at, 'client', 'band', `${name}.strudel`), 'utf8'), existsSync(shared) ? readFileSync(shared, 'utf8') : ''), slots?.length ?? chart.cycles ?? 1)
    if (slots && slotMs) read.set(name, slots.map((s, i) => ({ at: i * slotMs, ms: Math.max(0, ...played.filter((n) => Math.round(n.at / slotMs) === i).map((n) => n.ms)) || slotMs, midi: typeof s === 'number' ? s : null, by: typeof s === 'number' ? name : `${name} ${s.replace(/-\d+$/, '')}`, gain: 1 })))
    else read.set(name, played)
  }
  const chart = (file: string) => read.get(file.split('/').pop()!.replace(/\.wav$/, '')) ?? []
  const music = await import(pathToFileURL(join(at, 'client', 'music.ts')).href)
  const out: Record<string, Tune> = {}
  for (const { name, kind } of meta.sounds) {
    const variant = program.variants[name]
    const recipe = stored.recipes[variant?.cue ?? name]
    if (kind === 'bed') {
      const m = name.match(/^bed-([a-z]+)-([\d.]+)$/)
      if (!m || !stored.beds[m[1]] || (m[1] === 'groove' && music.GROOVE_FILES)) continue
      const bars = Math.min(BED_BARS, stored.beds[m[1]].bars), len = music.sixteenthOf(m[1]) * 16
      const notes: TuneNote[] = []
      for (let b = 0; b < bars; b++)
        for (const n of music.bar(m[1], b, Number(m[2]), BED_SEED) as { part: string; t: number; layers: Layer[] }[])
          for (const note of notesOf(n.layers.map((l) => ({ ...l, delay: (l.delay ?? 0) + (n.t + b * len) * 1000 })), chart)) notes.push({ ...note, by: `${n.part}: ${note.by}` })
      out[name] = { bpm: stored.beds[m[1]].bpm, bars, notes: notes.sort((a, b) => a.at - b.at) }
    } else if (recipe) out[name] = { notes: notesOf(recipe, chart, variant?.rateScale ?? 1) }
  }
  return out
}

export async function writeTune(take: string): Promise<string> {
  const sounds = await tunes(take)
  writeFileSync(join(TAKES, take, 'tune.json'), JSON.stringify({ sounds }))
  return `${take}: the tune of ${Object.keys(sounds).length} sounds, ${Object.values(sounds).reduce((n, t) => n + t.notes.length, 0)} notes`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = readdirSync(TAKES).sort()
  const wanted = process.argv.slice(2)
  const takes = wanted.length ? wanted.map((w) => all.find((t) => t === w || t.startsWith(`${w}-`)) ?? w) : all
  for (const take of takes) {
    if (!all.includes(take)) {
      console.error(`no take ${take} in .qa/sound/takes`)
      process.exitCode = 1
      continue
    }
    console.log(await writeTune(take))
  }
  process.exit(process.exitCode ?? 0)
}
