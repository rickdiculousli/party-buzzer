import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeWav } from './audio.ts'
import type { Pcm } from './dsp.ts'

const FILE = /^\/([a-z0-9][a-z0-9-]*)\/((?:wav|png|thumb)\/[a-z0-9][a-z0-9.-]*\.(wav|png)|sheet-\d+\.(png)|(?:take|scorecard|recipes|rules|tune)\.(json))$/
const TYPES: Record<string, string> = { wav: 'audio/wav', png: 'image/png', json: 'application/json' }

export function takeFile(url: string): { take: string; path: string; type: string } | null {
  const m = url.split('?')[0].match(FILE)
  if (!m || m[2].includes('..')) return null
  return { take: m[1], path: m[2], type: TYPES[m[3] ?? m[4] ?? m[5]] }
}

const TONE = /^\/([a-z0-9][a-z0-9-]*)\/(tones\.json|[a-z0-9][a-z0-9._-]*\.(?:wav|flac))$/

export function toneFile(url: string): { set: string; path: string; type: string } | null {
  const m = url.split('?')[0].match(TONE)
  if (!m || m[2].includes('..')) return null
  return { set: m[1], path: m[2], type: m[2].endsWith('.wav') ? 'audio/wav' : m[2].endsWith('.flac') ? 'audio/flac' : 'application/json' }
}

const GROOVE = /^\/(tune\.json|[a-z]+\.[a-z_]+(?:\.[a-z]+)?\.flac)$/

export function grooveFile(url: string): { path: string; type: string } | null {
  const m = url.split('?')[0].match(GROOVE)
  return m ? { path: m[1], type: m[1].endsWith('.flac') ? 'audio/flac' : 'application/json' } : null
}

const TAKE = /^[a-z0-9][a-z0-9-]*$/
const TWIN_DB = -60

export function residualDb(a: Pcm, b: Pcm): number {
  const n = Math.max(a.left.length, b.left.length)
  let apart = 0, ea = 0, eb = 0
  for (const [x, y] of [[a.left, b.left], [a.right, b.right]] as const)
    for (let i = 0; i < n; i++) {
      const u = x[i] ?? 0, v = y[i] ?? 0
      apart += (u - v) ** 2
      ea += u * u
      eb += v * v
    }
  return apart === 0 ? -Infinity : 10 * Math.log10(apart / Math.max(ea, eb))
}

export function twins(takes: string, before: string, now: string): string[] {
  if (!TAKE.test(before) || !TAKE.test(now)) return []
  const was = join(takes, before, 'wav'), is = join(takes, now, 'wav')
  if (!existsSync(was) || !existsSync(is)) return []
  return readdirSync(is).filter((f) => f.endsWith('.wav') && existsSync(join(was, f))).filter((f) => {
    const x = readFileSync(join(was, f)), y = readFileSync(join(is, f))
    return x.equals(y) || residualDb(decodeWav(x), decodeWav(y)) <= TWIN_DB
  }).map((f) => f.slice(0, -4))
}
