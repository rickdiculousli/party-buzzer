import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './manifest.ts'

export const SHARED = join(ROOT, 'client', 'band', 'shared.strudel')
export const sharedText = () => (existsSync(SHARED) ? readFileSync(SHARED, 'utf8') : '')

export function definitions(shared: string): Map<string, string> {
  return new Map(shared.split(/\n\s*\n/).flatMap((block) => { const m = block.match(/^const ([A-Za-z_$][\w$]*)\s*=/); return m ? [[m[1], block.trim()] as const] : [] }))
}

export const usedBy = (chart: string, shared = sharedText()) => [...definitions(shared)].filter(([name]) => new RegExp(`\\b${name.replace('$', '\\$')}\\b`).test(chart)).map(([, block]) => block)
export const withShared = (chart: string, shared = sharedText()) => (shared.trim() ? `${shared.trim()}\n\n${chart}` : chart)
