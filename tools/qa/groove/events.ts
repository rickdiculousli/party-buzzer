import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

export type Hap = { begin: number; duration: number; value: Record<string, unknown> }

export async function eventsOf(code: string, from: number, to: number): Promise<{ cps: number; haps: Hap[] }> {
  const bundle = (await build({ entryPoints: [fileURLToPath(new URL('./events-page.ts', import.meta.url))], bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'silent' })).outputFiles[0].text
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.goto('about:blank')
    await page.addScriptTag({ content: bundle })
    return await page.evaluate(([c, a, b]) => (globalThis as unknown as { query(c: string, a: number, b: number): Promise<{ cps: number; haps: Hap[] }> }).query(c, a, b), [code, from, to] as const)
  } finally {
    await browser.close()
  }
}
