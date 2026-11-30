import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../..', import.meta.url))
export const MANIFEST = join(ROOT, 'tools', 'band', 'instruments.json')
export const CACHE = join(ROOT, 'cache', 'band', 'instruments')
export const SEEN = join(ROOT, 'cache', 'band', 'seen.json')

export type Pin = { from: string; sha256: string }
export type Source = {
  licence: string
  credit: string
  from: string
  map?: Pin
  alias?: Pin
  sounds?: Record<string, string[]>
  files: Record<string, string>
}
export type Manifest = { sources: Record<string, Source> }

export const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')

export const loadManifest = (): Manifest => JSON.parse(readFileSync(MANIFEST, 'utf8')) as Manifest

export function manifestText(m: Manifest): string {
  for (const source of Object.values(m.sources)) source.files = Object.fromEntries(Object.entries(source.files).sort(([a], [b]) => (a < b ? -1 : 1)))
  return `${JSON.stringify(m, null, 2)}\n`
}

export const saveManifest = (m: Manifest) => writeFileSync(MANIFEST, manifestText(m))

const FONT = /^\d+(?:_\d+)?_(.+)_sf2_file\.js$/

export const fontSource = (file: string): string | null => file.match(FONT)?.[1] ?? null

export function cached(sha: string): Buffer | null {
  const file = join(CACHE, sha)
  if (!existsSync(file)) return null
  const data = readFileSync(file)
  return sha256(data) === sha ? data : null
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

function keep(data: Buffer): string {
  const sha = sha256(data)
  mkdirSync(CACHE, { recursive: true })
  writeFileSync(join(CACHE, sha), data)
  return sha
}

export async function pinned(pin: Pin): Promise<Buffer> {
  const held = cached(pin.sha256)
  if (held) return held
  const data = await download(pin.from)
  if (sha256(data) !== pin.sha256) throw new Error(`${pin.from} is not the file the instrument manifest pins: its sha256 is ${sha256(data)}, the manifest holds ${pin.sha256}`)
  keep(data)
  return data
}

let pinning = true

export function scratch(): void {
  pinning = false
}

const loadSeen = (): Record<string, string> => (existsSync(SEEN) ? (JSON.parse(readFileSync(SEEN, 'utf8')) as Record<string, string>) : {})

export async function fetchFile(m: Manifest, source: string, path: string): Promise<'pinned' | 'fetched'> {
  const from = m.sources[source]
  if (!from) throw new Error(`the instrument manifest has no source ${source}`)
  const held = from.files[path]
  if (held) {
    await pinned({ from: from.from + path, sha256: held })
    return 'fetched'
  }
  const seen = loadSeen(), key = `${source}/${path}`
  if (!seen[key] || !cached(seen[key])) {
    seen[key] = keep(await download(from.from + path))
    writeFileSync(SEEN, `${JSON.stringify(seen, null, 1)}\n`)
  }
  from.files[path] = seen[key]
  if (!pinning) return 'fetched'
  saveManifest(m)
  return 'pinned'
}

export function prune(m: Manifest, used: Iterable<string>): string[] {
  const wanted = new Set(used), dropped: string[] = []
  for (const [name, source] of Object.entries(m.sources))
    for (const path of Object.keys(source.files))
      if (!wanted.has(`${name}/${path}`)) {
        delete source.files[path]
        dropped.push(`${name}/${path}`)
      }
  return dropped
}

export function fileOf(m: Manifest, source: string, path: string): Buffer | null {
  const sha = m.sources[source]?.files[path]
  return sha ? cached(sha) : null
}
