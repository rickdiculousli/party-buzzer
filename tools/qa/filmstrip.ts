import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Locator, type Page } from '@playwright/test'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const PORT = 5200 + Math.floor(Math.random() * 700)

const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
if (args.includes('--list')) {
  const src = readFileSync(join(ROOT, 'client/anim/scenarios.tsx'), 'utf8')
  console.log([...src.matchAll(/^\s+id: '([^']+)'|Scenario\('([^']+)'|fx\('[^']+', '([^']+)'/gm)].map((m) => m[1] ?? m[2] ?? m[3]).join('\n'))
  process.exit(0)
}
const id = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (!id) { console.error('usage: node tools/qa/filmstrip.ts <scenario-id> [--frames N | --at t1,t2,… | --live ms [--every ms]] [--out dir]'); process.exit(2) }
const live = flag('live')
if (live !== undefined && (args.includes('--at') || args.includes('--frames'))) { console.error('--live shoots in real time and takes --every, not --at or --frames'); process.exit(2) }
const out = resolve(flag('out') ?? join(ROOT, '.qa', id))
mkdirSync(out, { recursive: true })

type Shot = { png: string; caption: string }

const subject = async (stage: Locator) => {
  const tight = stage.locator('.fx-stage > *').first()
  return await tight.count() ? tight : stage
}

const seek = async (page: Page, stage: Locator) => {
  await page.waitForTimeout(900)
  const timing = await page.evaluate(() => {
    const root = document.querySelector('.harness__preview')!
    const runs = document.getAnimations().filter((a) => {
      const el = a.effect && 'target' in a.effect ? (a.effect as KeyframeEffect).target : null
      return el && root.contains(el)
    })
    for (const a of runs) a.pause()
    ;(window as unknown as { qaRuns: Animation[] }).qaRuns = runs
    return runs.map((a) => {
      const t = a.effect!.getComputedTiming()
      const el = (a.effect as KeyframeEffect).target as Element
      return { target: `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`, kind: a.constructor.name, delay: t.delay, duration: t.duration, endTime: t.endTime, easing: (a.effect as KeyframeEffect).getKeyframes()[0]?.easing ?? t.easing }
    })
  })
  if (!timing.length) throw new Error(`scenario ${id} mounted no animations on the stage`)
  const end = Math.max(...timing.map((t) => Number(t.endTime) || 0))
  const n = Number(flag('frames') ?? 12)
  const times = flag('at')?.split(',').map(Number) ?? Array.from({ length: n }, (_, i) => Math.round((end * i) / (n - 1)))
  const shot = await subject(stage)
  const shots: Shot[] = []
  for (const t of times) {
    await page.evaluate((at) => {
      for (const a of (window as unknown as { qaRuns: Animation[] }).qaRuns) a.currentTime = at
      return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    }, t)
    shots.push({ png: (await shot.screenshot()).toString('base64'), caption: `#${shots.length + 1} t=${t}ms` })
  }
  writeFileSync(join(out, 'timing.json'), JSON.stringify({ scenario: id, endMs: end, frames: times, animations: timing }, null, 2))
  return { shots, summary: `${timing.length} animations, ${end.toFixed(0)}ms` }
}

const film = async (page: Page, stage: Locator, ms: number) => {
  const every = Number(flag('every') ?? 150)
  const shot = await subject(stage)
  const shots: Shot[] = []
  const times: number[] = []
  const t0 = Date.now()
  for (let t = 0; t < ms; t = Date.now() - t0) {
    times.push(t)
    shots.push({ png: (await shot.screenshot()).toString('base64'), caption: `t=${t}ms` })
    await page.waitForTimeout(Math.max(0, every * times.length - (Date.now() - t0)))
  }
  writeFileSync(join(out, 'timing.json'), JSON.stringify({ scenario: id, live: true, ms, every, shots: times }, null, 2))
  return { shots, summary: `live, ${shots.length} shots over ${ms}ms` }
}

const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, env: { ...process.env, BROWSER: 'none' }, stdio: 'ignore' })
const base = `http://127.0.0.1:${PORT}`
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/anim.html`)).ok) break } catch {}
    if (i > 100) throw new Error('vite did not start')
    await new Promise((r) => setTimeout(r, 150))
  }
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
    await page.route('**/qr.svg', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }))
    await page.addInitScript((scenario) => sessionStorage.setItem('anim:scenario', scenario), id)
    await page.goto(`${base}/anim.html`)
    const stage = page.locator('.harness__preview')
    await stage.waitFor()
    const { shots, summary } = live !== undefined ? await film(page, stage, Number(live)) : await seek(page, stage)
    const sheet = await browser.newPage({ viewport: { width: 1600, height: 400 } })
    await sheet.setContent(`<body style="margin:0;background:#111;color:#eee;font:14px ui-monospace,monospace">
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px">
      ${shots.map((s) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/png;base64,${s.png}"><figcaption>${s.caption}</figcaption></figure>`).join('')}
      </div></body>`)
    await sheet.screenshot({ path: join(out, 'sheet.png'), fullPage: true })
    console.log(`${join(out, 'sheet.png')}\n${join(out, 'timing.json')}  (${summary})`)
  } finally {
    await browser.close()
  }
} finally {
  vite.kill()
}
