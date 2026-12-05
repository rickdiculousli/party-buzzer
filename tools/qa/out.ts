import { existsSync, readdirSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

export const CAPTURE_MARK = '.qa-capture'

export function emptiable(out: string, root: string): boolean {
  const dir = resolve(out)
  if (['.qa', 'cache'].some((scratch) => dir.startsWith(join(resolve(root), scratch) + sep))) return true
  return !existsSync(dir) || readdirSync(dir).length === 0 || existsSync(join(dir, CAPTURE_MARK))
}
