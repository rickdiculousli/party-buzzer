import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { contactSheet } from './sheet.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const STEP = 16
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const id = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (args.includes('--help') || !id || !flag('at')) {
  console.log(`usage: node tools/qa/strip.ts <scenario> --at 0,160,320 [--anchor .board] [--out dir] [--size 1920x1080] [--probe selector [--var --rig-level]]
  exact cells of a motion-harness scenario on one virtual clock, at each mark in ms after the anchor mounts
  writes <out>/<scenario>-<ms>.png per cell and <out>/sheet.png; prints the board's light, the bill line and the Open chip per change
  --probe adds the selector's --var (default --rig-level), the rig's --var, its left edge and opacity
  --out defaults to .qa/strip/<scenario>; scenario ids: node tools/qa/filmstrip.ts --list`)
  process.exit(args.includes('--help') ? 0 : 2)
}
const anchor = flag('anchor') ?? '.board'
const probe = flag('probe') ?? ''
const prop = flag('var') ?? '--rig-level'
const marks = flag('at')!.split(',').map(Number).sort((a, b) => a - b)
const out = resolve(flag('out') ?? join(ROOT, '.qa', 'strip', id))
const [width, height] = (flag('size') ?? '1920x1080').split('x').map(Number)
mkdirSync(out, { recursive: true })

const port = await new Promise<number>((done) => {
  const probePort = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probePort.address() as { port: number }
    probePort.close(() => done(port))
  })
})
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, env: { ...process.env, BROWSER: 'none' }, stdio: 'ignore' })
process.on('exit', () => vite.kill())
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1))
const base = `http://127.0.0.1:${port}`

for (let i = 0; ; i++) {
  try { if ((await fetch(`${base}/anim.html`)).ok) break } catch {}
  if (i > 200 || vite.exitCode !== null) throw new Error('vite did not start')
  await new Promise((r) => setTimeout(r, 150))
}
const browser = await chromium.launch({ headless: true })
try {
  const warm = await browser.newPage({ viewport: { width, height } })
  await warm.addInitScript((s) => sessionStorage.setItem('anim:scenario', s), id)
  await warm.goto(`${base}/anim.html`)
  await warm.locator(`.harness__preview ${anchor}`).first().waitFor({ state: 'attached', timeout: 60_000 })
  await warm.evaluate(() => document.fonts.ready)
  await warm.close()

  const page = await browser.newPage({ viewport: { width, height } })
  page.on('pageerror', (e) => console.error(`page error: ${e.message}`))
  await page.clock.install({ time: 0 })
  await page.clock.pauseAt(1000)
  await page.addInitScript(({ s, anchor, probe, prop }) => {
    sessionStorage.setItem('anim:scenario', s)
    const style = document.createElement('style')
    style.textContent = '.harness{grid-template-columns:1fr !important;height:100dvh !important}.harness > aside,.harness__note{display:none !important}'
    document.addEventListener('DOMContentLoaded', () => document.head.append(style))
    const born = new Map<Animation, number>()
    const w = window as unknown as { vt: () => { rel: number; note: string }; t0?: number }
    w.vt = () => {
      const now = performance.now()
      if (w.t0 === undefined && document.querySelector(`.harness__preview ${anchor}`)) w.t0 = now
      for (const a of document.getAnimations()) {
        if (!born.has(a)) born.set(a, now)
        if (a.playState === 'finished') continue
        const at = now - born.get(a)!
        const end = Number(a.effect?.getComputedTiming().endTime ?? Infinity)
        try {
          if (at >= end) a.finish()
          else { a.pause(); a.currentTime = at }
        } catch {}
      }
      void document.body.offsetWidth
      const board = document.querySelector('.harness__preview .board') as HTMLElement | null
      const row = [board?.dataset.light ?? '-']
      if (probe) {
        const el = document.querySelector(probe) as HTMLElement | null
        const rig = board?.querySelector('.rig') as HTMLElement | null
        const num = (v: string | undefined) => (v === undefined || v.trim() === '' ? '-' : Number.isNaN(Number(v)) ? v.trim() : Number(v).toFixed(2))
        row.push(
          `${prop} ${num(el ? getComputedStyle(el).getPropertyValue(prop) : undefined)}`,
          `rig ${num(rig ? getComputedStyle(rig).getPropertyValue(prop) : undefined)}`,
          `left ${el ? Math.round(el.getBoundingClientRect().left) : '-'}`,
          `opacity ${num(el ? getComputedStyle(el).opacity : undefined)}`,
        )
      }
      row.push(document.querySelector('.harness__preview .bill__line')?.textContent ?? '', document.querySelector('.harness__preview .chip--open') ? 'chip' : 'no chip')
      return { rel: w.t0 === undefined ? -1 : Math.round(now - w.t0), note: row.join(' | ') }
    }
  }, { s: id, anchor, probe, prop })
  await page.goto(`${base}/anim.html`)
  const left = [...marks]
  const cells: { img: string; caption: string }[] = []
  let fonts = false
  let last = ''
  let rel = -1
  for (let i = 0; left.length && i < 2000; i++) {
    await page.clock.runFor(STEP)
    await page.waitForTimeout(25)
    const st = await page.evaluate(() => (window as unknown as { vt: () => { rel: number; note: string } }).vt())
    rel = st.rel
    if (rel < 0) continue
    if (!fonts) { await page.evaluate(() => document.fonts.ready); fonts = true }
    if (st.note !== last) { console.log(`${String(rel).padStart(5)} | ${st.note}`); last = st.note }
    if (rel < left[0]) continue
    const asked = left.shift()!
    const img = join(out, `${id}-${String(rel).padStart(5, '0')}.png`)
    await page.screenshot({ path: img })
    await page.evaluate(() => (window as unknown as { vt: () => unknown }).vt())
    cells.push({ img, caption: `+${rel} ms${rel === asked ? '' : ` (mark ${asked})`}` })
  }
  if (rel < 0) throw new Error(`${anchor} never mounted in scenario ${id}`)
  if (left.length) console.error(`marks not reached: ${left.join(',')}`)
  await contactSheet(browser, { out: 'sheet.png', title: `${id} on ${anchor}, exact states`, cols: Math.min(3, cells.length), frames: cells }, out)
  console.log(join(out, 'sheet.png'))
} finally {
  await browser.close()
  vite.kill()
}
