import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHARTS, type Chart } from '../../client/band/charts.ts'
import { loadManifest, ROOT, sha256, type Manifest } from './manifest.ts'

export const CHART_DIR = join(ROOT, 'client', 'band')
export const WAV_DIR = join(ROOT, 'client', 'public', 'sounds', 'band')
export const RECORDS = join(CHART_DIR, 'rendered.json')
export const CREDITS = join(ROOT, 'client', 'public', 'sounds', 'CREDITS.md')

export type Entry = { chart: string; params: string; renderer: string; instruments: Record<string, string>; wav: string }
export type Records = Record<string, Entry>

export const chartFile = (name: string) => join(CHART_DIR, `${name}.strudel`)
export const wavFile = (name: string) => join(WAV_DIR, `${name}.wav`)
export const chartOf = (name: string): Chart | undefined => (CHARTS as Record<string, Chart>)[name]

export const loadRecords = (): Records => (existsSync(RECORDS) ? (JSON.parse(readFileSync(RECORDS, 'utf8')) as Records) : {})
export const saveRecords = (r: Records) =>
  writeFileSync(RECORDS, `${JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`)

export function renderer(): string {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> }
  const engine = Object.entries(pkg.devDependencies).filter(([name]) => name.startsWith('@strudel/') || name === 'superdough').sort()
  const browser = (JSON.parse(readFileSync(join(ROOT, 'node_modules', 'playwright-core', 'package.json'), 'utf8')) as { version: string }).version
  const source = ['page.ts', 'render.ts'].map((f) => readFileSync(join(ROOT, 'tools', 'band', f), 'utf8'))
  return sha256(JSON.stringify([engine, browser, source])).slice(0, 16)
}

export const hashes = (name: string) => ({
  chart: sha256(readFileSync(chartFile(name))),
  params: sha256(JSON.stringify(chartOf(name))),
})

export function pinOf(m: Manifest, key: string): string | undefined {
  const [source, ...rest] = key.split('/')
  const path = rest.join('/')
  const from = m.sources[source]
  return path === 'map' ? from?.map?.sha256 : path === 'alias' ? from?.alias?.sha256 : from?.files[path]
}

export function stale(name: string, records: Records, m: Manifest, engine = renderer()): string | null {
  const held = records[name]
  if (!existsSync(chartFile(name))) return `has no chart at client/band/${name}.strudel`
  if (!held) return 'has never been rendered'
  const now = hashes(name)
  if (held.chart !== now.chart) return 'chart changed since its render'
  if (held.params !== now.params) return 'entry in charts.ts changed since its render'
  if (held.renderer !== engine) return 'renderer changed since its render'
  const moved = Object.entries(held.instruments).find(([key, sha]) => pinOf(m, key) !== sha)
  if (moved) return `instrument file ${moved[0]} is not the one it was rendered with`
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
  for (const f of strays(CHART_DIR, '.strudel')) out.push(`client/band/${f} has no entry in charts.ts`)
  for (const f of strays(WAV_DIR, '.wav')) out.push(`client/public/sounds/band/${f} has no chart`)
  for (const name of Object.keys(records)) if (!names.includes(name)) out.push(`rendered.json holds ${name}, which has no entry in charts.ts`)
  const credits = readFileSync(CREDITS, 'utf8').split('\n')
  for (const source of usedSources(records)) {
    const { credit, licence } = m.sources[source] ?? {}
    if (!credit) out.push(`rendered.json names the source ${source}, which the instrument manifest does not have`)
    else if (!credits.some((line) => line.includes(credit) && line.includes(licence))) out.push(`CREDITS.md has no line giving "${credit}" and its licence "${licence}"`)
  }
  return out
}

export const usedSources = (records: Records): string[] =>
  [...new Set(Object.values(records).flatMap((r) => Object.keys(r.instruments).map((key) => key.split('/')[0])))].sort()
