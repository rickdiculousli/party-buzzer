import { execFileSync, spawnSync } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { extensionRepos } from '../server/extensions.ts'

export const TEST_GLOBS = [
  'server/*.test.ts',
  'server/modes/*.test.ts',
  'server/minigames/**/*.test.ts',
  'client/**/*.test.ts',
  'shared/**/*.test.ts',
  'tools/*.test.ts',
  'tools/audio/*.test.ts',
  'tools/qa/*.test.ts',
  'extensions/**/*.test.ts',
]

const SOURCE_GLOBS = [
  'server/**/*.ts',
  'server/**/*.tsx',
  'client/**/*.ts',
  'client/**/*.tsx',
  'shared/**/*.ts',
  'shared/**/*.tsx',
  'tools/**/*.ts',
  'tools/**/*.tsx',
  'scripts/**/*.ts',
  'extensions/**/*.ts',
  'extensions/**/*.tsx',
]

const BLIND_SPOT_FILES = new Set([
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'vite.review.config.ts',
  'vite.extensions.ts',
  'playwright.review.config.ts',
  'client/style.css',
  'tools/comments.baseline.json',
  'scripts/test-changed.ts',
])

const BLIND_SPOT_PREFIXES = [
  'packs/',
  'setlists/',
  'nights/',
  'client/public/',
]

const CODE_DIRS = /^(?:server|client|shared|tools|extensions)\//
const EXTENSION_ENTRY = /^extensions\/[^/]+\/[^/]+\/([\w-]+\.tsx?)$/
const EXTENSION_LOADERS: Record<string, string> = {
  'game.ts': 'shared/extensions.ts',
  'server.ts': 'server/minigames/registry.ts',
  'client.tsx': 'client/minigames.tsx',
  'review.ts': 'tools/review/fixtures.ts',
  'sound-kit.ts': 'client/audio/extensions.ts',
}
const COMMENT_CHECKED_EXT = /\.(?:ts|tsx|css|html|swift)$/
const COMMENTS_TEST = 'tools/comments.test.ts'
const BOUNDARIES_TEST = 'tools/boundaries.test.ts'
const BOUNDARY_DOC = /^(?:AGENTS\.md|ARCHTECTURE\.md|README\.md|PRODUCT\.md|docs\/(?:design\.md|adr\/|backlogs\/|question-styles\/)|extensions\/README\.md|tools\/README\.md|\.agents\/skills\/)/

const IMPORT_FROM = /\b(?:import|export)\s+(?:type\s+)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\}|[\w$]+(?:\s*,\s*(?:\*\s+as\s+[\w$]+|\{[^}]*\}))?)\s+from\s+(['"])((?:\.|#core\/)[^'"]+)\1/g
const IMPORT_SIDE = /\bimport\s+(['"])((?:\.|#core\/)[^'"]+)\1/g
const IMPORT_DYN = /\bimport\s*\(\s*(['"])((?:\.|#core\/)[^'"]+)\1/g

export type Selection = {
  mode: 'full' | 'incremental' | 'skip'
  reason: string
  changed: string[]
  tests: string[]
}

export function isBlindSpot(file: string): boolean {
  const norm = file.replaceAll('\\', '/')
  if (BLIND_SPOT_FILES.has(norm)) return true
  if (BLIND_SPOT_PREFIXES.some((p) => norm.startsWith(p))) return true
  if (CODE_DIRS.test(norm) && !/\.tsx?$/.test(norm)) return true
  return false
}

export function extractImports(src: string): string[] {
  const specs = new Set<string>()
  for (const rx of [IMPORT_FROM, IMPORT_SIDE, IMPORT_DYN]) {
    rx.lastIndex = 0
    for (const m of src.matchAll(rx)) specs.add(m[2])
  }
  return [...specs]
}

export function resolveRelativeImport(fromFile: string, spec: string, allFiles: Set<string>): string | null {
  const base = spec.startsWith('#core/') ? spec.slice('#core/'.length) : posix.normalize(posix.join(posix.dirname(fromFile), spec))
  if (base.startsWith('..')) return null
  const cands = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
  if (base.endsWith('.js')) cands.push(`${base.slice(0, -3)}.ts`, `${base.slice(0, -3)}.tsx`)
  if (base.endsWith('.jsx')) cands.push(`${base.slice(0, -4)}.tsx`)
  for (const c of cands) if (allFiles.has(c)) return c
  if (/\.tsx?$/.test(base)) return base
  return null
}

function globAll(root: string, patterns: string[]): string[] {
  const out = new Set<string>()
  for (const pattern of patterns) {
    for (const file of globSync(pattern, { cwd: root })) {
      out.add(file.replaceAll('\\', '/'))
    }
  }
  return [...out].sort()
}

export function discoverTestFiles(root: string): string[] {
  return globAll(root, TEST_GLOBS)
}

export function discoverSourceFiles(root: string): string[] {
  return globAll(root, SOURCE_GLOBS)
}

export function buildReverseGraph(root: string, sourceFiles: string[]): Map<string, Set<string>> {
  const all = new Set(sourceFiles)
  const rev = new Map<string, Set<string>>()
  for (const file of sourceFiles) {
    const loader = EXTENSION_LOADERS[EXTENSION_ENTRY.exec(file)?.[1] ?? '']
    if (loader) rev.set(file, new Set([loader]))
  }
  for (const file of sourceFiles) {
    const src = readFileSync(join(root, file), 'utf8')
    for (const spec of extractImports(src)) {
      const target = resolveRelativeImport(file, spec, all)
      if (!target) continue
      let importers = rev.get(target)
      if (!importers) {
        importers = new Set()
        rev.set(target, importers)
      }
      importers.add(file)
    }
  }
  return rev
}

function runGit(root: string, args: string[]): string | null {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return null
  }
}

export function gitChangedFiles(root: string): { baseRef: string | null; files: string[] } {
  const baseRef =
    runGit(root, ['rev-parse', '--verify', '--quiet', 'origin/main']) !== null
      ? 'origin/main'
      : runGit(root, ['rev-parse', '--verify', '--quiet', 'main']) !== null
        ? 'main'
        : null
  if (!baseRef) return { baseRef: null, files: [] }
  const mergeBase = runGit(root, ['merge-base', baseRef, 'HEAD'])?.trim()
  if (!mergeBase) return { baseRef: null, files: [] }
  const diffOut = runGit(root, ['diff', '--name-only', mergeBase])
  const untrackedOut = runGit(root, ['ls-files', '--others', '--exclude-standard'])
  if (diffOut === null || untrackedOut === null) return { baseRef: null, files: [] }
  const files = new Set<string>()
  for (const out of [diffOut, untrackedOut]) {
    for (const line of out.split('\n')) {
      const trimmed = line.trim().replaceAll('\\', '/')
      if (trimmed) files.add(trimmed)
    }
  }
  return { baseRef, files: [...files].sort() }
}

export function selectTests(root: string, options: { files?: string[] } = {}): Selection {
  const allTests = discoverTestFiles(root)
  let changed: string[]
  if (options.files !== undefined) {
    changed = [...new Set(options.files.map((f) => f.trim().replaceAll('\\', '/')).filter(Boolean))].sort()
  } else {
    const git = gitChangedFiles(root)
    if (!git.baseRef) {
      return { mode: 'full', reason: 'no base ref (origin/main or main)', changed: [], tests: allTests }
    }
    changed = [...git.files]
    for (const repo of extensionRepos(root)) {
      const own = gitChangedFiles(join(root, repo))
      if (!own.baseRef) return { mode: 'full', reason: `no base ref in ${repo}`, changed: [], tests: allTests }
      changed.push(...own.files.map((file) => `${repo}/${file}`))
    }
  }

  if (changed.length === 0) {
    return { mode: 'full', reason: 'empty diff', changed, tests: allTests }
  }

  const blindSpot = changed.find((f) => isBlindSpot(f))
  if (blindSpot) {
    return { mode: 'full', reason: `blind-spot file changed: ${blindSpot}`, changed, tests: allTests }
  }

  const testSet = new Set(allTests)
  const sourceFiles = discoverSourceFiles(root)
  const rev = buildReverseGraph(root, sourceFiles)
  const visited = new Set<string>()
  const queue: string[] = []
  for (const file of changed) {
    if (!visited.has(file)) {
      visited.add(file)
      queue.push(file)
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift()!
    const importers = rev.get(cur)
    if (!importers) continue
    for (const imp of importers) {
      if (!visited.has(imp)) {
        visited.add(imp)
        queue.push(imp)
      }
    }
  }

  const affected = new Set<string>()
  for (const f of visited) {
    if (testSet.has(f)) affected.add(f)
  }
  if (testSet.has(COMMENTS_TEST) && changed.some((f) => COMMENT_CHECKED_EXT.test(f))) {
    affected.add(COMMENTS_TEST)
  }
  if (testSet.has(BOUNDARIES_TEST) && changed.some((f) => COMMENT_CHECKED_EXT.test(f) || BOUNDARY_DOC.test(f))) {
    affected.add(BOUNDARIES_TEST)
  }

  const tests = [...affected].sort()
  if (tests.length === 0) {
    return { mode: 'skip', reason: 'no affected tests', changed, tests: [] }
  }
  return { mode: 'incremental', reason: `${tests.length} of ${allTests.length} test files affected`, changed, tests }
}

function parseArgs(argv: string[]): { dryRun: boolean; files?: string[] } {
  let dryRun = false
  let files: string[] | undefined
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--files') {
      const next = argv[++i] ?? ''
      files = next.split(',').map((s) => s.trim()).filter(Boolean)
    } else if (arg.startsWith('--files=')) {
      files = arg.slice('--files='.length).split(',').map((s) => s.trim()).filter(Boolean)
    }
  }
  return { dryRun, files }
}

if (import.meta.main) {
  const { dryRun, files } = parseArgs(process.argv.slice(2))
  const root = process.cwd()
  const selection = selectTests(root, files !== undefined ? { files } : {})
  console.log(`test:changed [${selection.mode}] ${selection.reason}`)
  if (dryRun) {
    for (const t of selection.tests) console.log(t)
    process.exit(0)
  }
  if (selection.tests.length === 0) {
    process.exit(0)
  }
  const res = spawnSync(process.execPath, ['--test', '--test-timeout=30000', ...selection.tests], {
    cwd: root,
    stdio: 'inherit',
  })
  process.exit(res.status ?? 1)
}
