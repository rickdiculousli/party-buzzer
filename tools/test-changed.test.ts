import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  extractImports,
  gitChangedFiles,
  isBlindSpot,
  selectTests,
} from '../scripts/test-changed.ts'
import {
  LOCAL_BUILDINFO,
  publishBaseline,
  resolveBaselinePath,
  seedBaseline,
} from '../scripts/typecheck-seeded.ts'

function writeFixture(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }
}

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim()
}

test('extractImports captures static imports, re-exports, side-effect imports, and dynamic imports', () => {
  const src = [
    "import { a } from './a.ts'",
    "import type { B } from '../shared/b.ts'",
    "export * from './c.ts'",
    "export { d } from './d.ts'",
    "import './side.ts'",
    "const mod = await import('./dyn.ts')",
    "import type { E } from '#core/shared/e.ts'",
    "import pkg from 'node:fs'",
  ].join('\n')
  assert.deepEqual(extractImports(src).sort(), [
    '#core/shared/e.ts',
    '../shared/b.ts',
    './a.ts',
    './c.ts',
    './d.ts',
    './dyn.ts',
    './side.ts',
  ])
})

test('selectTests walks reverse import graph transitively and includes comments test on code changes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-test-changed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFixture(dir, {
    'shared/leaf.ts': 'export const x = 1\n',
    'shared/reexport.ts': "export { x } from './leaf.ts'\n",
    'server/mid.ts': "import { x } from '../shared/reexport.ts'\nexport const y = x + 1\n",
    'server/mid.test.ts': "import { y } from './mid.ts'\nimport { games } from './minigames/registry.ts'\nexport const ok = [y, games]\n",
    'server/dyn.test.ts': "export const load = () => import('../shared/leaf.ts')\n",
    'extensions/mine/chess/shared/move.test.ts': "import { x } from '#core/shared/leaf.ts'\nexport const ok = x\n",
    'extensions/mine/chess/shared/move.ts': 'export const m = 1\n',
    'extensions/mine/chess/server.ts': "export { m as default } from './shared/move.ts'\n",
    'server/minigames/registry.ts': 'export const games = {}\n',
    'client/other.ts': 'export const z = 2\n',
    'client/other.test.ts': "import { z } from './other.ts'\nexport const ok = z\n",
    'tools/comments.test.ts': 'export const ok = true\n',
  })

  const res = selectTests(dir, { files: ['shared/leaf.ts'] })
  assert.equal(res.mode, 'incremental')
  assert.deepEqual(res.tests, [
    'extensions/mine/chess/shared/move.test.ts',
    'server/dyn.test.ts',
    'server/mid.test.ts',
    'tools/comments.test.ts',
  ])

  const rules = selectTests(dir, { files: ['extensions/mine/chess/shared/move.ts'] })
  assert.deepEqual(rules.tests, ['server/mid.test.ts', 'tools/comments.test.ts'], 'a game reaches whatever loads it')

  const clientOnly = selectTests(dir, { files: ['client/other.ts'] })
  assert.equal(clientOnly.mode, 'incremental')
  assert.deepEqual(clientOnly.tests, [
    'client/other.test.ts',
    'tools/comments.test.ts',
  ])
})

test('selectTests falls back to full suite on blind-spot files and empty diff', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-test-changed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFixture(dir, {
    'server/a.test.ts': 'export const a = 1\n',
    'client/b.test.ts': 'export const b = 1\n',
    'tools/comments.test.ts': 'export const c = 1\n',
  })

  const blindSpots = [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'vite.config.ts',
    'vite.review.config.ts',
    'playwright.review.config.ts',
    'packs/sample.txt',
    'setlists/default.json',
    'nights/2026.json',
    'client/style.css',
    'client/tokens.css',
    'client/public/sounds/buzz.wav',
    'tools/comments.baseline.json',
    'scripts/test-changed.ts',
    'server/stt/stt.swift',
  ]
  for (const file of blindSpots) {
    assert.equal(isBlindSpot(file), true, file)
    const sel = selectTests(dir, { files: [file] })
    assert.equal(sel.mode, 'full', file)
    assert.deepEqual(sel.tests, ['client/b.test.ts', 'server/a.test.ts', 'tools/comments.test.ts'])
  }

  const empty = selectTests(dir, { files: [] })
  assert.equal(empty.mode, 'full')
  assert.equal(empty.tests.length, 3)
})

test('selectTests runs boundaries test on active docs and skips unrelated docs', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-test-changed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFixture(dir, {
    'server/a.test.ts': 'export const a = 1\n',
    'tools/comments.test.ts': 'export const c = 1\n',
    'tools/boundaries.test.ts': 'export const b = 1\n',
  })

  const activeDoc = selectTests(dir, { files: ['README.md', 'AGENTS.md'] })
  assert.equal(activeDoc.mode, 'incremental')
  assert.deepEqual(activeDoc.tests, ['tools/boundaries.test.ts'])

  const unrelatedDoc = selectTests(dir, { files: ['docs/proposals/001-example.md'] })
  assert.equal(unrelatedDoc.mode, 'skip')
  assert.deepEqual(unrelatedDoc.tests, [])
})

test('gitChangedFiles tracks branch, staged, unstaged, and untracked changes against main', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-test-changed-git-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  git(dir, ['init', '-b', 'main'])
  writeFixture(dir, {
    'server/a.ts': 'export const a = 1\n',
    'server/a.test.ts': "import { a } from './a.ts'\nexport const t = a\n",
  })
  git(dir, ['add', '.'])
  git(dir, ['commit', '-m', 'init'])

  assert.deepEqual(gitChangedFiles(dir), { baseRef: 'main', files: [] })
  assert.equal(selectTests(dir).mode, 'full')

  git(dir, ['checkout', '-b', 'feat'])
  writeFixture(dir, { 'server/a.ts': 'export const a = 2\n' })
  git(dir, ['commit', '-am', 'bump a'])
  writeFixture(dir, { 'README.md': 'staged\n' })
  git(dir, ['add', 'README.md'])
  writeFixture(dir, { 'docs/note.md': 'untracked\n' })

  assert.deepEqual(gitChangedFiles(dir), {
    baseRef: 'main',
    files: ['README.md', 'docs/note.md', 'server/a.ts'],
  })
  const sel = selectTests(dir)
  assert.equal(sel.mode, 'incremental')
  assert.deepEqual(sel.tests, ['server/a.test.ts'])
})

test('tsbuildinfo baseline seeds fresh worktrees and publishes only from clean main or missing baseline', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-tsbuildinfo-'))
  const wt = join(dir, 'wt')
  const repo = join(dir, 'repo')
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  mkdirSync(repo, { recursive: true })
  git(repo, ['init', '-b', 'main'])
  writeFixture(repo, { '.gitignore': '/cache/\n', 'a.ts': 'export const a = 1\n' })
  git(repo, ['add', '.'])
  git(repo, ['commit', '-m', 'init'])

  const baseline = resolveBaselinePath(repo)
  assert.ok(baseline)
  assert.equal(existsSync(baseline), false)

  writeFixture(repo, { [LOCAL_BUILDINFO]: '{"version":"v1"}' })
  writeFixture(repo, { 'dirty.txt': 'untracked' })
  assert.equal(publishBaseline(repo, baseline), false)
  assert.equal(existsSync(baseline), false)
  rmSync(join(repo, 'dirty.txt'))

  assert.equal(publishBaseline(repo, baseline), true)
  assert.equal(readFileSync(baseline, 'utf8'), '{"version":"v1"}')

  git(repo, ['worktree', 'add', '-b', 'feat', wt])
  assert.equal(resolveBaselinePath(wt), baseline)
  assert.equal(seedBaseline(wt, baseline), true)
  assert.equal(readFileSync(join(wt, LOCAL_BUILDINFO), 'utf8'), '{"version":"v1"}')

  writeFixture(wt, { [LOCAL_BUILDINFO]: '{"version":"v2-feat"}' })
  assert.equal(seedBaseline(wt, baseline), false)
  assert.equal(readFileSync(join(wt, LOCAL_BUILDINFO), 'utf8'), '{"version":"v2-feat"}')

  assert.equal(publishBaseline(wt, baseline), false)
  assert.equal(readFileSync(baseline, 'utf8'), '{"version":"v1"}')

  rmSync(baseline)
  assert.equal(publishBaseline(wt, baseline), true)
  assert.equal(readFileSync(baseline, 'utf8'), '{"version":"v2-feat"}')

  writeFixture(repo, { [LOCAL_BUILDINFO]: '{"version":"v3-main"}' })
  assert.equal(publishBaseline(repo, baseline), true)
  assert.equal(readFileSync(baseline, 'utf8'), '{"version":"v3-main"}')
})
