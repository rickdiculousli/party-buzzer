import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const PORT = 5200 + Math.floor(Math.random() * 700)
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const id = args[0]
if (!id || id.startsWith('--')) { console.error('usage: node tools/qa/scene-film.ts <scene-id> [--ms N] [--every N] [--pre N] [--rate R] [--phone] [--reduced] [--out dir]'); process.exit(2) }
const ms = Number(flag('ms') ?? 6000)
const every = Number(flag('every') ?? 120)
const pre = Number(flag('pre') ?? 240)
const reduced = args.includes('--reduced')
const rate = Number(flag('rate') ?? 0.1)
const phone = args.includes('--phone')
const [W, H, BIT] = phone ? [390, 844, 12] : [1920, 1080, 24]
const out = resolve(flag('out') ?? join(ROOT, '.qa', `${id}${reduced ? '-reduced' : ''}`))
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const vite = spawn(join(ROOT, 'node_modules/.bin/vite'), [ '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, env: { ...process.env, BROWSER: 'none' }, stdio: 'ignore', detached: true })
const base = `http://127.0.0.1:${PORT}`
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/anim.html`)).ok) break } catch {}
    if (i > 800) throw new Error('vite did not start')
    await new Promise((r) => setTimeout(r, 150))
  }
  const browser = await chromium.launch({ headless: true })
  try {
    const context = await browser.newContext({ viewport: { width: W, height: H }, reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await context.route('**/qr.svg', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }))
    const page = await context.newPage()
    page.setDefaultTimeout(300_000)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(String(e)))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await page.addInitScript((scenario) => sessionStorage.setItem('anim:scenario', scenario), id)
    await page.addInitScript((r) => {
      const realNow = performance.now.bind(performance)
      const realDate = Date.now
      const base = realNow()
      const dateBase = realDate()
      performance.now = () => base + (realNow() - base) * r
      Date.now = () => Math.round(dateBase + (realDate() - dateBase) * r)
      const st = window.setTimeout.bind(window)
      const si = window.setInterval.bind(window)
      const raf = window.requestAnimationFrame.bind(window)
      ;(window as any).setTimeout = (fn: TimerHandler, ms = 0, ...a: unknown[]) => st(fn, ms / r, ...a)
      ;(window as any).setInterval = (fn: TimerHandler, ms = 0, ...a: unknown[]) => si(fn, ms / r, ...a)
      window.requestAnimationFrame = (cb) => raf(() => cb(performance.now()))
    }, rate)
    await page.goto(`${base}/anim.html`)
    await page.locator('[data-step]').waitFor()
    await page.addStyleTag({ content: `[data-step] { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; max-height: none !important; aspect-ratio: auto !important; margin: 0 !important; z-index: 50; background: #050505; } .qa-bit { transition: none !important; animation: none !important; position: fixed; z-index: 61; width: ${BIT}px; height: ${BIT}px; top: ${H - BIT - 4}px; background: #000; } .qa-bit.on { background: #fff; } .qa-clock { position: fixed; right: 4px; top: 2px; z-index: 60; font: 700 ${BIT}px ui-monospace, monospace; color: #ff0; background: #000c; padding: 1px 4px; }` })
    await page.waitForTimeout(1500)
    await page.evaluate((size) => {
      const log: { step: string; t: number }[] = [{ step: document.querySelector('[data-step]')?.getAttribute('data-step') ?? '', t: Date.now() }]
      ;(window as unknown as { qaSteps: typeof log }).qaSteps = log
      new MutationObserver(() => {
        const step = document.querySelector('[data-step]')?.getAttribute('data-step') ?? ''
        if (log.at(-1)?.step !== step) log.push({ step, t: Date.now() })
      }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-step'] })
      const clock = document.body.appendChild(document.createElement('div'))
      clock.className = 'qa-clock'
      const bits = Array.from({ length: 15 }, (_, i) => {
        const bit = document.body.appendChild(document.createElement('div'))
        bit.className = 'qa-bit'
        bit.style.left = `${4 + i * size}px`
        return bit
      })
      const tick = () => {
        const lastLead = log.map((s) => s.step).lastIndexOf('lead')
        const first = lastLead < 0 ? undefined : log.slice(lastLead).find((s) => s.step !== 'lead')
        const since = first ? Date.now() - first.t : null
        clock.textContent = since === null ? 'page lead' : `page +${since}ms`
        const code = lastLead < 0 ? 0 : since === null ? 1 : Math.max(2, Math.min(32767, since + 4096))
        bits.forEach((bit, i) => bit.classList.toggle('on', !!(code & (1 << i))))
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, BIT)
    const cdp = await context.newCDPSession(page)
    const frames: { t: number; data: string }[] = []
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      frames.push({ t: (metadata.timestamp ?? Date.now() / 1000) * 1000, data })
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: phone ? W : 1280, maxHeight: phone ? H : 720, everyNthFrame: 1 })
    await cdp.send('Animation.enable')
    await cdp.send('Animation.setPlaybackRate', { playbackRate: rate })
    await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Retrigger' }).dispatchEvent('click')
    await page.waitForTimeout((ms + 1500) / rate)
    await cdp.send('Page.stopScreencast')
    const steps = await page.evaluate(() => (window as unknown as { qaSteps: { step: string; t: number }[] }).qaSteps)
    const first = steps.slice(steps.map((s) => s.step).lastIndexOf('lead')).find((s) => s.step !== 'lead')
    if (!first) throw new Error(`no scripted step fired: ${JSON.stringify(steps)}`)
    const t0 = first.t
    const decoder = await browser.newPage()
    const pageAt: (number | null)[] = []
    for (let from = 0; from < frames.length; from += 40) pageAt.push(...await decoder.evaluate(async ({ all, w, h, bit }) => {
      const canvas = document.createElement('canvas')
      const g = canvas.getContext('2d')!
      const out: (number | null)[] = []
      for (const data of all) {
        const img = new Image()
        img.src = `data:image/jpeg;base64,${data}`
        await img.decode()
        canvas.width = img.width; canvas.height = img.height
        g.drawImage(img, 0, 0)
        const k = img.width / w
        let code = 0
        for (let i = 0; i < 15; i++) {
          const [r] = g.getImageData(Math.round((4 + i * bit + bit / 2) * k), Math.round((h - bit / 2 - 4) * k), 1, 1).data
          if (r > 128) code |= 1 << i
        }
        out.push(code === 0 ? null : code === 1 ? -100_000 : code - 4096)
      }
      return out
    }, { all: frames.slice(from, from + 40).map((f) => f.data), w: W, h: H, bit: BIT }))
    const picks: { at: number; frame: number; step: string }[] = []
    for (let at = -pre; at <= ms; at += every) {
      let k = -1
      for (let i = 0; i < frames.length; i++) if (pageAt[i] !== null && pageAt[i]! <= at) k = i
      if (k < 0) continue
      const t = t0 + Math.max(-pre, pageAt[k]!)
      picks.push({ at, frame: k, step: steps.filter((s) => s.t <= t).at(-1)?.step ?? 'lead' })
    }
    const used = [...new Set(picks.map((p) => p.frame))]
    for (const k of used) writeFileSync(join(out, `f${k}.jpg`), Buffer.from(frames[k].data, 'base64'))
    const manifest = {
      out: 'sheet.png', cols: phone ? 8 : 4, width: phone ? 2160 : 2240,
      title: `${id}${reduced ? ' (reduced motion)' : ''}: ms from "${first.step}", every ${every} ms of page time (filmed at ${rate}x), ${used.length} distinct frames of ${frames.length} captured`,
      frames: picks.map((p) => ({ img: `f${p.frame}.jpg`, caption: `at ${p.at}: page ${pageAt[p.frame]! < 0 ? 'lead' : `+${pageAt[p.frame]}ms`} ${p.step}` })),
    }
    writeFileSync(join(out, 'sheet.json'), JSON.stringify([manifest], null, 2))
    writeFileSync(join(out, 'steps.json'), JSON.stringify({ steps: steps.map((s) => ({ ...s, ms: s.t - t0 })), captured: pageAt, errors }, null, 2))
    execFileSync('node', [join(ROOT, 'tools/qa/sheet.ts'), '--spec', join(out, 'sheet.json')], { stdio: 'inherit' })
    console.log(`${id}: ${used.length} distinct frames, ${frames.length} captured, steps ${steps.map((s) => `${s.step}@${s.t - t0}`).join(' | ')}${errors.length ? `\nERRORS: ${errors.join('\n')}` : ''}`)
  } finally {
    await browser.close()
  }
} finally {
  process.kill(-vite.pid!, 'SIGTERM')
}
