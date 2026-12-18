import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

export const BASELINE_NAME = 'party-buzzer-tsbuildinfo'
export const LOCAL_BUILDINFO = join('cache', 'tsbuildinfo')

function runGit(root: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}

export function resolveBaselinePath(root: string): string | null {
  const commonDir = runGit(root, ['rev-parse', '--git-common-dir'])
  if (!commonDir) return null
  return join(resolve(root, commonDir), BASELINE_NAME)
}

export function atomicCopy(src: string, dst: string): void {
  const dir = dirname(dst)
  mkdirSync(dir, { recursive: true })
  const tmp = join(dir, `.${basename(dst)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`)
  try {
    copyFileSync(src, tmp)
    renameSync(tmp, dst)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
}

export function seedBaseline(root: string, baselinePath = resolveBaselinePath(root)): boolean {
  if (!baselinePath) return false
  const localPath = join(root, LOCAL_BUILDINFO)
  if (existsSync(localPath) || !existsSync(baselinePath)) return false
  try {
    atomicCopy(baselinePath, localPath)
    return true
  } catch {
    return false
  }
}

export function publishBaseline(root: string, baselinePath = resolveBaselinePath(root)): boolean {
  if (!baselinePath) return false
  const localPath = join(root, LOCAL_BUILDINFO)
  if (!existsSync(localPath)) return false
  const status = runGit(root, ['status', '--porcelain'])
  if (status === null || status.length > 0) return false
  const branch = runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (existsSync(baselinePath) && branch !== 'main') return false
  try {
    atomicCopy(localPath, baselinePath)
    return true
  } catch {
    return false
  }
}

export function runTypecheck(root: string, extraArgs: string[] = []): number {
  const baselinePath = resolveBaselinePath(root)
  seedBaseline(root, baselinePath)
  const localTsc = join(root, 'node_modules', '.bin', 'tsc')
  const useLocal = existsSync(localTsc)
  const cmd = useLocal ? localTsc : 'npx'
  const args = useLocal
    ? ['--noEmit', '--incremental', '--tsBuildInfoFile', LOCAL_BUILDINFO, ...extraArgs]
    : ['tsc', '--noEmit', '--incremental', '--tsBuildInfoFile', LOCAL_BUILDINFO, ...extraArgs]
  const res = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' })
  const code = res.status ?? 1
  if (code === 0) publishBaseline(root, baselinePath)
  return code
}

if (import.meta.main) {
  process.exit(runTypecheck(process.cwd(), process.argv.slice(2)))
}
