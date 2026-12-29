import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkClientBoundaries,
  checkDesignTokensParity,
  checkDocScripts,
  checkLocalAssetsStatic,
  checkNoModuleMaterialSingletons,
  checkRepo,
  checkRuleFrameworkImports,
  checkSharedPurity,
} from './boundaries.ts'

test('checkSharedPurity rejects server/client/node imports, browser globals, and wall.ts clocks or colors', () => {
  assert.equal(checkSharedPurity('shared/foo.ts', "import { x } from '../server/hub.ts'\nexport const a = x\n").length, 1)
  assert.equal(checkSharedPurity('shared/foo.ts', "import { readFileSync } from 'node:fs'\nexport const a = readFileSync\n").length, 1)
  assert.equal(checkSharedPurity('shared/foo.ts', 'export const a = () => window.innerWidth\n').length, 1)
  assert.equal(checkSharedPurity('shared/foo.ts', 'export const a = (xs: number[]) => { const window = xs.slice(0, 2); return window.length }\n').length, 0)
  assert.equal(checkSharedPurity('shared/foo.ts', 'export type Box = { window?: number }\nexport const f = (b: Box) => b.window\n').length, 0)
  assert.equal(checkSharedPurity('shared/wall.ts', 'export const t = () => Date.now()\nexport const c = "#ffb454"\n').length, 2)
  assert.equal(checkSharedPurity('shared/extensions.ts', "import { loadExtensions } from '../server/extensions.ts'\nexport const x = loadExtensions\n").length, 0)
})

test('checkClientBoundaries rejects server imports, extra AudioContexts, mode branches, CDNs, and exclamation marks', () => {
  assert.equal(checkClientBoundaries('client/Host.tsx', "import { Hub } from '../server/hub.ts'\nexport const x = Hub\n").length, 1)
  assert.equal(checkClientBoundaries('client/Board.tsx', 'export const a = new AudioContext()\n').length, 1)
  assert.equal(checkClientBoundaries('client/audio/engine.ts', 'export const a = new AudioContext()\n').length, 0)
  assert.equal(checkClientBoundaries('client/css-tune.ts', 'export const v = getComputedStyle(document.documentElement)\n').length, 1)
  assert.equal(checkClientBoundaries('client/css-tune.ts', 'export const v = (s?: Element) => getComputedStyle(s ?? document.documentElement)\n').length, 0)
  assert.equal(checkClientBoundaries('client/Host.tsx', "export const f = (id: string) => id === 'quizbowl'\n").length, 1)
  assert.equal(checkClientBoundaries('client/Board.tsx', 'export const C = () => <p>Correct!</p>\n').length, 1)
  assert.equal(checkClientBoundaries('client/Board.tsx', 'export const C = () => <p>Correct</p>\n').length, 0)
  assert.equal(checkClientBoundaries('client/Board.tsx', 'export const C = () => <span>Live</span>\n').length, 1)
  assert.equal(checkClientBoundaries('client/Host.tsx', 'export const C = () => <button>Kick</button>\n').length, 1)
  assert.equal(checkClientBoundaries('client/Board.tsx', 'export const left = (r: { closesAt: number }) => r.closesAt - Date.now()\n').length, 1)
  assert.equal(checkClientBoundaries('client/Board.tsx', 'export const u = "https://cdn.example.com/font.woff2"\n').length, 1)
  assert.equal(checkLocalAssetsStatic('client/tokens.css', '@import url("https://fonts.googleapis.com/css2");').length, 1)
  assert.equal(checkLocalAssetsStatic('client/tokens.css', 'background: url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\'/>");').length, 0)
})

test('checkRuleFrameworkImports, checkDesignTokensParity, and checkDocScripts catch boundary drift', () => {
  assert.equal(checkRuleFrameworkImports('server/items.ts', "import { newState } from './state.ts'\nexport const s = newState\n").length, 1)
  assert.equal(checkDesignTokensParity('| `--stage` | `#ffffff` |', ':root { --stage: #0b0a08; }').length, 1)
  assert.equal(checkDesignTokensParity('| `--stage` | `#0b0a08` |', ':root { --stage: #0b0a08; }').length, 0)
  assert.equal(checkDocScripts('AGENTS.md', 'Run `npm run nope`.', { test: 'node --test' }).length, 1)
  assert.equal(checkDocScripts('AGENTS.md', 'Run `npm run test`.', { test: 'node --test' }).length, 0)
})

test('checkNoModuleMaterialSingletons rejects top-level THREE materials but allows factories', () => {
  assert.equal(checkNoModuleMaterialSingletons('client/x.ts', 'const M = new THREE.MeshStandardMaterial({ color: 0xffffff })\n').length, 1)
  assert.equal(checkNoModuleMaterialSingletons('client/x.ts', 'const G = new THREE.BoxGeometry(1, 1, 1)\n').length, 1)
  assert.equal(checkNoModuleMaterialSingletons('client/x.ts', 'const GS = [-1, 1].map(() => new THREE.CylinderGeometry(1, 1, 1))\n').length, 1)
  assert.equal(checkNoModuleMaterialSingletons('client/x.ts', 'const G2 = (() => new THREE.SphereGeometry(1))()\n').length, 1)
  assert.equal(checkNoModuleMaterialSingletons('client/x.ts', 'const make = () => new THREE.MeshStandardMaterial({ color: 0xffffff })\n').length, 0)
  assert.equal(checkNoModuleMaterialSingletons('client/x.ts', 'const makeGeo = () => new THREE.BoxGeometry(1, 1, 1)\n').length, 0)
})

test('the repository holds every codified architectural, asset, copy, and doc boundary', () => {
  const violations = checkRepo()
  assert.deepEqual(
    violations,
    [],
    violations.map((v) => `[${v.rule}] ${v.file}: ${v.detail}`).join('\n'),
  )
})
