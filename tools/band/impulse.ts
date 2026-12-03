import { chromium, type Browser } from '@playwright/test'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Pcm } from '../qa/bench/dsp.ts'
import { ROOT, sha256 } from './manifest.ts'
import type { Room } from './impulse-page.ts'

export type { Room }
export const RATE = 48_000
const SEED = 1

const decode = (s: string) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }

export function impulseRenderer(): string {
  const pkg = JSON.parse(readFileSync(`${ROOT}/package.json`, 'utf8')) as { devDependencies: Record<string, string> }
  const engine = Object.entries(pkg.devDependencies).filter(([name]) => name.startsWith('@strudel/') || name === 'superdough').sort()
  return sha256(JSON.stringify([engine, ...['band/impulse-page.ts', 'band/impulse.ts'].map((f) => readFileSync(`${ROOT}/tools/${f}`, 'utf8'))])).slice(0, 16)
}

export type Rooms = { roomOf(shared: string): Promise<Room>; impulse(room: Room): Promise<Pcm>; close(): Promise<void> }

export async function openRooms(): Promise<Rooms> {
  const bundle = (await build({ entryPoints: [fileURLToPath(new URL('./impulse-page.ts', import.meta.url))], bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'silent' })).outputFiles[0].text
  let browser: Browser | null = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  await page.goto('about:blank')
  await page.addScriptTag({ content: bundle })
  return {
    roomOf: (shared) => page.evaluate((s) => (globalThis as unknown as { bandRoom: { roomOf(s: string): Promise<Room> } }).bandRoom.roomOf(s), shared),
    async impulse(room) {
      const out = await page.evaluate(([r, rate, seed]) => (globalThis as unknown as { bandRoom: { impulse(r: Room, rate: number, seed: number): Promise<{ left: string; right: string }> } }).bandRoom.impulse(r, rate, seed), [room, RATE, SEED] as const)
      return { rate: RATE, left: decode(out.left), right: decode(out.right) }
    },
    async close() {
      await browser?.close()
      browser = null
    },
  }
}
