import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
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

const valued = (a: string | undefined) => !!a?.startsWith('--') && !['--list', '--reduce', '--no-board'].includes(a)
const list = (name: string) => (flag(name) ?? '').split(',').filter(Boolean)
const specs = [
  ...args.filter((a, i) => !a.startsWith('--') && !valued(args[i - 1])).map((spec) => {
    const [what, caption] = spec.split('=')
    const [surface, scenario, player] = what.split(':')
    return { surface, scenario, player, caption: caption ?? what }
  }),
  ...list('ids').flatMap((scenario) => [
    ...(args.includes('--no-board') ? [] : [{ surface: 'board', scenario, player: undefined as string | undefined, caption: scenario }]),
    ...list('players').map((player) => ({ surface: 'phone', scenario, player, caption: `${scenario} ${player}` })),
  ]),
]
if (!specs.length || specs.some((s) => (s.surface !== 'board' && s.surface !== 'phone') || !scenarios.some((x) => x.id === s.scenario))) {
  console.error(`usage: node tools/qa/states.ts [--list] [--out dir] [--name sheet] [--board 1920x1080[,1024x576]] [--phone 390x844[,360x640]] [--cols N] [--reduce] [--css a.css,b.css] [--js a.js] <board:scenario | phone:scenario:player>[=caption] …
       node tools/qa/states.ts --ids scenario,scenario [--players rick,sam] [--no-board] [same flags]`)
  process.exit(2)
}

const out = resolve(flag('out') ?? join(ROOT, '.qa', 'states'))
const name = flag('name') ?? 'sheet'
const sizes = (surface: string) => (flag(surface) ?? (surface === 'board' ? '1920x1080' : '390x844')).split(',').map((s) => {
  const [width, height] = s.split('x').map(Number)
  return { width, height }
})
const reduce = args.includes('--reduce')
const css = list('css').map((f) => readFileSync(resolve(f), 'utf8'))
const js = list('js').map((f) => readFileSync(resolve(f), 'utf8'))
mkdirSync(join(out, name), { recursive: true })

const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'vite.review.config.ts', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, env: { ...process.env, BROWSER: 'none' }, stdio: 'ignore' })
process.on('exit', () => vite.kill())
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1))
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
    for (const [i, spec] of specs.entries()) for (const size of sizes(spec.surface)) {
      const phone = spec.surface === 'phone'
      const context = await browser.newContext({ viewport: size, reducedMotion: reduce ? 'reduce' : 'no-preference', ...(phone ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}) })
      const page = await context.newPage()
      const url = new URL('/review-frame.html', base)
      url.searchParams.set('scenario', spec.scenario)
      url.searchParams.set('surface', spec.surface)
      if (spec.player) url.searchParams.set('player', spec.player)
      await page.goto(url.toString())
      await page.locator('html[data-review-ready]').waitFor({ state: 'attached' })
      for (const content of css) await page.addStyleTag({ content })
      for (const content of js) await page.addScriptTag({ content })
      await page.waitForTimeout(1200)
      const file = join(out, name, `${String(i + 1).padStart(2, '0')}-${spec.surface}-${spec.scenario}${spec.player ? `-${spec.player}` : ''}-${size.width}x${size.height}${reduce ? '-reduced' : ''}.png`)
      const png = await page.screenshot({ path: file })
      shots.push({ caption: `${i + 1}. ${spec.caption} ${size.width}x${size.height}`, png: png.toString('base64'), phone })
      console.log(file)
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
