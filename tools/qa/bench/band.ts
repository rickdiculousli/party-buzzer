import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeWav } from './audio.ts'
import { levels, TELEMETRY_FLOOR } from './analysis.ts'
import { db10, mid, type Pcm } from './dsp.ts'
import { ROOT } from './engine.ts'
import { bandFileOf } from './rules.ts'

const CUT = { stepMs: 5, endMs: 40 }

export type Layer = { source?: unknown; attack?: number; sustain?: number; head?: number }
export type Band = { cutDb: number }

export type Read = (path: string) => Buffer | null

export const readAt = (commit?: string | null): Read => (path) => {
  if (!commit) return existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path)) : null
  try {
    return execFileSync('git', ['show', `${commit}:${path}`], { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
}

export function cutDb(pcm: Pcm, closesMs: number): number {
  const step = CUT.stepMs
  const db = Array.from(levels(mid(pcm), pcm.rate, step), (v) => Math.max(TELEMETRY_FLOOR, db10(v)))
  const top = Math.max(...db)
  const at = (ms: number) => db[Math.max(0, Math.min(db.length - 1, Math.round(ms / step)))]
  const lengthMs = (pcm.left.length / pcm.rate) * 1000
  return Math.round(Math.max(at(Math.min(closesMs, lengthMs - CUT.endMs)), at(lengthMs - CUT.endMs)) - top)
}

export function bandOf(recipe: readonly Layer[] | undefined, read: Read): Band | undefined {
  const cuts = (recipe ?? []).flatMap((l) => {
    const file = bandFileOf(l), wav = file && read(join('client', 'public', file))
    return wav ? [cutDb(decodeWav(wav), (l.head ?? 0) + (l.attack ?? 0) + (l.sustain ?? 0))] : []
  })
  return cuts.length ? { cutDb: Math.max(...cuts) } : undefined
}
