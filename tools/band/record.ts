import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHARTS, isImpulse, isLoops, loopFile, type Chart } from '../../client/band/charts.ts'
import { impulseRenderer } from './impulse.ts'
import { SHARED, definitions, sharedText, usedBy } from './shared.ts'
import { loadManifest, MANIFEST, manifestText, ROOT, sha256, type Manifest } from './manifest.ts'

export const CHART_DIR = join(ROOT, 'client', 'band')
export const WAV_DIR = join(ROOT, 'client', 'public', 'sounds', 'band')
export const RECORDS = join(CHART_DIR, 'rendered.json')
export const CREDITS = join(ROOT, 'client', 'public', 'sounds', 'CREDITS.md')

export type Entry = { chart: string; params: string; renderer: string; instruments: Record<string, string>; wav: string; files?: Record<string, string>; used?: Record<string, string[]> }
export type Records = Record<string, Entry>

export const chartFile = (name: string) => join(CHART_DIR, `${name}.strudel`)
export { SHARED, definitions, sharedText, usedBy, withShared } from './shared.ts'
export const wavFile = (name: string) => join(WAV_DIR, `${name}.wav`)
export const publicFile = (url: string) => join(ROOT, 'client', 'public', url)
export const loopFiles = (name: string): string[] => { const c = chartOf(name); return c && isLoops(c) ? c.loops.map((l) => loopFile(name, l.name)) : [] }
export const chartOf = (name: string): Chart | undefined => (CHARTS as Record<string, Chart>)[name]

export const loadRecords = (): Records => (existsSync(RECORDS) ? (JSON.parse(readFileSync(RECORDS, 'utf8')) as Records) : {})
export const saveRecords = (r: Records) =>
  writeFileSync(RECORDS, `${JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`)

export function renderer(): string {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> }
  const engine = Object.entries(pkg.devDependencies).filter(([name]) => name.startsWith('@strudel/') || name === 'superdough').sort()
  const browser = (JSON.parse(readFileSync(join(ROOT, 'node_modules', 'playwright-core', 'package.json'), 'utf8')) as { version: string }).version
  const source = ['band/page.ts', 'band/render.ts', 'band/manifest.ts', 'qa/bench/audio.ts'].map((f) => readFileSync(join(ROOT, 'tools', f), 'utf8'))
  return sha256(JSON.stringify([engine, browser, source])).slice(0, 16)
}

export const sourceOf = (name: string) => { const c = chartOf(name); return c && isImpulse(c) ? SHARED : chartFile(name) }

const heardOf = (c: Chart | undefined) => (c && isLoops(c) ? { ...c, loops: c.loops.map(({ name, bars, pan }) => ({ name, bars, pan })) } : c)

export const hashes = (name: string) => ({
  chart: sha256(sourceText(name)),
  params: sha256(JSON.stringify(heardOf(chartOf(name)))),
})

export function pinOf(m: Manifest, key: string): string | undefined {
  const [source, ...rest] = key.split('/')
  const path = rest.join('/')
  const from = m.sources[source]
  return path === 'map' ? from?.map?.sha256 : path === 'alias' ? from?.alias?.sha256 : from?.files[path]
}

function sourceText(name: string): string {
  const c = chartOf(name)
  if (c && isImpulse(c)) return definitions(sharedText()).get(c.impulse) ?? ''
  const text = readFileSync(chartFile(name), 'utf8')
  return [text, ...usedBy(text)].join('\n\n')
}

export function stale(name: string, records: Records, m: Manifest, engine = renderer()): string | null {
  const held = records[name], chart = chartOf(name)
  if (chart && isImpulse(chart)) {
    if (!definitions(sharedText()).has(chart.impulse)) return `client/band/shared.strudel declares no ${chart.impulse}`
    engine = impulseRenderer()
  } else if (!existsSync(chartFile(name))) return `has no chart at client/band/${name}.strudel`
  if (!held) return 'has never been rendered'
  const now = hashes(name)
  if (held.chart !== now.chart) return 'chart changed since its render'
  if (held.params !== now.params) return 'entry in charts.ts changed since its render'
  if (held.renderer !== engine) return 'renderer changed since its render'
  const moved = Object.entries(held.instruments).find(([key, sha]) => pinOf(m, key) !== sha)
  if (moved) return `instrument file ${moved[0]} is not the one it was rendered with`
  const files = loopFiles(name)
  if (files.length) {
    for (const url of files) {
      if (!existsSync(publicFile(url))) return `${url} is missing`
      if (sha256(readFileSync(publicFile(url))) !== held.files?.[url]) return `${url} is not the one its render wrote`
    }
    return null
  }
  if (!existsSync(wavFile(name))) return 'WAV is missing'
  if (sha256(readFileSync(wavFile(name))) !== held.wav) return 'WAV is not the one its render wrote'
  return null
}

export function check(): string[] {
  const records = loadRecords(), m = loadManifest(), engine = renderer()
  const names = Object.keys(CHARTS)
  const out = names.flatMap((name) => {
    const why = stale(name, records, m, engine)
    return why ? [`${name}: ${why}`] : []
  })
  const strays = (dir: string, ext: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(ext) && !names.includes(f.slice(0, -ext.length))) : [])
  for (const f of strays(CHART_DIR, '.strudel')) if (join(CHART_DIR, f) !== SHARED) out.push(`client/band/${f} has no entry in charts.ts`)
  for (const f of strays(WAV_DIR, '.wav')) out.push(`client/public/sounds/band/${f} has no chart`)
  const looped = names.flatMap(loopFiles)
  for (const f of existsSync(WAV_DIR) ? readdirSync(WAV_DIR).filter((x) => x.endsWith('.flac')) : []) if (!looped.includes(`/sounds/band/${f}`)) out.push(`client/public/sounds/band/${f} is no loop of a chart`)
  for (const name of Object.keys(records)) if (!names.includes(name)) out.push(`rendered.json holds ${name}, which has no entry in charts.ts`)
  for (const source of usedSources(records)) if (!m.sources[source]) out.push(`rendered.json names the source ${source}, which the instrument manifest does not have`)
  const credits = readFileSync(CREDITS, 'utf8')
  if (credited(credits, records, m) !== credits) out.push('CREDITS.md\'s band table is not the one rendered.json and the instrument manifest give: npm run band writes it')
  if (readFileSync(MANIFEST, 'utf8') !== manifestText(m)) out.push('tools/band/instruments.json is out of its order (each source\'s files by name): npm run band writes it')
  return out
}

const CREDIT_HEAD = '| WAV | Instrument source | Licence as stated |\n| --- | --- | --- |\n'

export function credited(text: string, records: Records, m: Manifest): string {
  const at = text.indexOf(CREDIT_HEAD)
  if (at < 0) throw new Error(`CREDITS.md has no band table headed ${CREDIT_HEAD.split('\n')[0]}`)
  const from = at + CREDIT_HEAD.length, end = text.indexOf('\n\n', from)
  const wavs = (source: string) => Object.keys(records).filter((w) => Object.keys(records[w].instruments).some((k) => k.split('/')[0] === source)).sort((a, b) => (a < b ? -1 : 1))
  const file = (w: string) => (records[w].files ? `band/${w}.*.flac` : `band/${w}.wav`)
  const rows = Object.entries(m.sources).filter(([name]) => wavs(name).length).map(([name, { credit, licence }]) => `| ${wavs(name).map((w) => `\`${file(w)}\``).join(', ')} | ${credit} | ${licence} |`)
  return text.slice(0, from) + rows.join('\n') + text.slice(end)
}

export const usedSources = (records: Records): string[] =>
  [...new Set(Object.values(records).flatMap((r) => Object.keys(r.instruments).map((key) => key.split('/')[0])))].sort()
