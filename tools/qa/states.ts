import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { makeReviewScenarios } from '../review/fixtures.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const PORT = 5900 + Math.floor(Math.random() * 600)

const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const scenarios = makeReviewScenarios()

if (args.includes('--list')) {
  for (const s of scenarios) console.log(`${s.id}  [${s.phones.map((p) => p.playerId).join(',')}]  ${s.label}`)
  process.exit(0)
}

const specs = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')).map((spec) => {
  const [what, caption] = spec.split('=')
  const [surface, scenario, player] = what.split(':')
  return { surface, scenario, player, caption: caption ?? what }
})
if (!specs.length || specs.some((s) => (s.surface !== 'board' && s.surface !== 'phone') || !scenarios.some((x) => x.id === s.scenario))) {
  console.error('usage: node tools/qa/states.ts [--list] [--out dir] [--name sheet] [--board 1920x1080] [--phone 390x844] [--cols N] <board:scenario | phone:scenario:player>[=caption] …')
  process.exit(2)
}

const out = resolve(flag('out') ?? join(ROOT, '.qa', 'states'))
const name = flag('name') ?? 'sheet'
const size = (surface: string) => {
  const [width, height] = (flag(surface) ?? (surface === 'board' ? '1920x1080' : '390x844')).split('x').map(Number)
  return { width, height }
}
mkdirSync(join(out, name), { recursive: true })

const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'vite.review.config.ts', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, env: { ...process.env, BROWSER: 'none' }, stdio: 'ignore' })
const base = `http://127.0.0.1:${PORT}`
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/review.html`)).ok) break } catch {}
    if (i > 200) throw new Error('vite did not start')
    await new Promise((r) => setTimeout(r, 150))
  }
  const browser = await chromium.launch({ headless: true })
  try {
    const shots: { caption: string; png: string; phone: boolean }[] = []
    for (const [i, spec] of specs.entries()) {
      const phone = spec.surface === 'phone'
      const context = await browser.newContext({ viewport: size(spec.surface), ...(phone ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}) })
      const page = await context.newPage()
      const url = new URL('/review-frame.html', base)
      url.searchParams.set('scenario', spec.scenario)
      url.searchParams.set('surface', spec.surface)
      if (spec.player) url.searchParams.set('player', spec.player)
      await page.goto(url.toString())
      await page.locator('html[data-review-ready]').waitFor({ state: 'attached' })
      await page.waitForTimeout(1200)
      const file = join(out, name, `${String(i + 1).padStart(2, '0')}-${spec.surface}-${spec.scenario}${spec.player ? `-${spec.player}` : ''}.png`)
      const png = await page.screenshot({ path: file })
      shots.push({ caption: `${i + 1}. ${spec.caption}`, png: png.toString('base64'), phone })
      await context.close()
    }
    const phones = shots.every((s) => s.phone)
    const cols = Number(flag('cols') ?? (phones ? 6 : 3))
    const sheet = await browser.newPage({ viewport: { width: phones ? cols * 400 : cols * 960, height: 400 } })
    await sheet.setContent(`<body style="margin:0;background:#111;color:#eee;font:${phones ? 15 : 24}px ui-monospace,monospace">
      <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;padding:8px">
      ${shots.map((s) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/png;base64,${s.png}"><figcaption style="padding:4px 0 8px">${s.caption}</figcaption></figure>`).join('')}
      </div></body>`)
    await sheet.screenshot({ path: join(out, `${name}.png`), fullPage: true })
    console.log(join(out, `${name}.png`))
  } finally {
    await browser.close()
  }
} finally {
  vite.kill()
}
