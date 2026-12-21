import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium, type CDPSession, type Page } from '@playwright/test'
import { formatReport, gpuReport } from '../gpu-lint.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const PORT = 5200 + Math.floor(Math.random() * 700)

type SceneSpec = {
  id: string
  ms: number
  maxLayouts: number
  maxPaints: number
}

const DEFAULT_SCENES: SceneSpec[] = [
  { id: 'next-bill-peak', ms: 1200, maxLayouts: 6, maxPaints: 14 },
  { id: 'stage-aim-swing', ms: 2400, maxLayouts: 8, maxPaints: 20 },
  { id: 'reaction', ms: 1300, maxLayouts: 6, maxPaints: 16 },
  { id: 'duel-arm', ms: 1200, maxLayouts: 6, maxPaints: 24 },
  { id: 'title-ready', ms: 900, maxLayouts: 6, maxPaints: 18 },
  { id: 'phone-open', ms: 1000, maxLayouts: 6, maxPaints: 18 },
  { id: 'phone-press', ms: 900, maxLayouts: 6, maxPaints: 130 },
  { id: 'sketch-got-run', ms: 1200, maxLayouts: 45, maxPaints: 115 },
  { id: 'sketch-guess-right', ms: 1000, maxLayouts: 36, maxPaints: 72 },
  { id: 'ink-turn-cross', ms: 1200, maxLayouts: 6, maxPaints: 76 },
  { id: 'ink-phone-turn', ms: 1000, maxLayouts: 6, maxPaints: 16 },
  { id: 'poker-flop', ms: 1200, maxLayouts: 6, maxPaints: 30 },
  { id: 'poker-phone-stress', ms: 1200, maxLayouts: 6, maxPaints: 22 },
  { id: 'bow-volley', ms: 1200, maxLayouts: 14, maxPaints: 95 },
  { id: 'bow-ending', ms: 1200, maxLayouts: 14, maxPaints: 70 },
  { id: 'host-desk', ms: 900, maxLayouts: 6, maxPaints: 14 },
]

const args = process.argv.slice(2)
if (args.includes('--help')) {
  console.log(`usage: node tools/qa/perf.ts [--scene id1,id2] [--json]
  runs static GPU coverage ratchets and deterministic Chromium CDP layout/style/paint counters across core UI motion scenes`)
  process.exit(0)
}
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const asJson = args.includes('--json')
const pick = flag('scene')?.split(',').filter(Boolean)
const scenes: SceneSpec[] = pick?.length
  ? pick.map((id) => DEFAULT_SCENES.find((s) => s.id === id) ?? { id, ms: 1200, maxLayouts: 12, maxPaints: 20 })
  : DEFAULT_SCENES

type Metrics = { layouts: number; styles: number; nodes: number }

async function getMetrics(cdp: CDPSession): Promise<Metrics> {
  const { metrics } = await cdp.send('Performance.getMetrics')
  const map = new Map(metrics.map((m) => [m.name, m.value]))
  return {
    layouts: map.get('LayoutCount') ?? 0,
    styles: map.get('RecalcStyleCount') ?? 0,
    nodes: map.get('Nodes') ?? 0,
  }
}

type SceneResult = {
  id: string
  anims: number
  layouts: number
  styles: number
  paints: number
  nodesDelta: number
  errors: number
  ok: boolean
  reasons: string[]
}

async function measureScene(page: Page, cdp: CDPSession, base: string, spec: SceneSpec): Promise<SceneResult> {
  let errors = 0
  const onError = () => { errors++ }
  page.on('pageerror', onError)
  try {
    await page.addInitScript((scenario) => sessionStorage.setItem('anim:scenario', scenario), spec.id)
    await page.goto(`${base}/anim.html`)
    await page.locator('.harness__preview').waitFor()
    await page.waitForTimeout(800)

    const retrigger = page.getByRole('button', { name: 'Retrigger' })
    await retrigger.click()
    await page.waitForTimeout(300)

    const traceEvents: { name?: string; ph?: string }[] = []
    const onData = (e: { value: { name?: string; ph?: string }[] }) => traceEvents.push(...e.value)
    cdp.on('Tracing.dataCollected', onData)
    const doneTrace = new Promise<void>((resolve) => cdp.once('Tracing.tracingComplete', () => resolve()))
    await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' })
    const before = await getMetrics(cdp)

    let peakAnims = 0
    const samples = 4
    const step = Math.max(80, Math.floor(spec.ms / samples))
    for (let i = 0; i < samples; i++) {
      await page.waitForTimeout(step)
      const active = await page.evaluate(() => {
        const root = document.querySelector('.harness__preview')
        if (!root) return 0
        return document.getAnimations().filter((a) => {
          const el = a.effect && 'target' in a.effect ? (a.effect as KeyframeEffect).target : null
          return !!el && root.contains(el)
        }).length
      })
      if (active > peakAnims) peakAnims = active
    }

    const after = await getMetrics(cdp)
    await cdp.send('Tracing.end')
    await doneTrace
    cdp.off('Tracing.dataCollected', onData)

    const layouts = Math.max(0, Math.round(after.layouts - before.layouts))
    const styles = Math.max(0, Math.round(after.styles - before.styles))
    const paints = traceEvents.filter((e) => e.name === 'Paint' && e.ph === 'X').length
    const nodesDelta = Math.round(after.nodes - before.nodes)
    const reasons: string[] = []
    if (errors > 0) reasons.push(`${errors} pageerror`)
    if (peakAnims === 0) reasons.push('0 animations observed')
    if (layouts > spec.maxLayouts) reasons.push(`layouts ${layouts} > ${spec.maxLayouts}`)
    if (paints > spec.maxPaints) reasons.push(`paints ${paints} > ${spec.maxPaints}`)
    return { id: spec.id, anims: peakAnims, layouts, styles, paints, nodesDelta, errors, ok: reasons.length === 0, reasons }
  } finally {
    page.off('pageerror', onError)
  }
}

const lint = gpuReport()
const lintOk = lint.badKeyframes.length === 0 && lint.budgetOver.length === 0 && lint.budgetLoose.length === 0

const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: ROOT,
  env: { ...process.env, BROWSER: 'none' },
  stdio: 'ignore',
})
const base = `http://127.0.0.1:${PORT}`

const results: SceneResult[] = []
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/anim.html`)).ok) break } catch {}
    if (i > 100) throw new Error('vite did not start')
    await new Promise((r) => setTimeout(r, 150))
  }
  const browser = await chromium.launch({ headless: true })
  try {
    for (const spec of scenes) {
      const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } })
      const page = await context.newPage()
      await page.route('**/qr.svg', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }))
      const cdp = await context.newCDPSession(page)
      await cdp.send('Performance.enable')
      results.push(await measureScene(page, cdp, base, spec))
      await context.close()
    }
  } finally {
    await browser.close()
  }
} finally {
  vite.kill()
}

const scenesOk = results.every((r) => r.ok)
if (asJson) {
  console.log(JSON.stringify({ lint: { keyframesGpu: lint.keyframesGpu, keyframesTotal: lint.keyframesTotal, transitionsGpu: lint.transitionsGpu, transitionsTotal: lint.transitionsTotal, ok: lintOk }, scenes: results }, null, 2))
} else {
  console.log(formatReport(lint, false))
  console.log('')
  console.log('qa:perf (Chromium CDP counters, warm replay):')
  for (const r of results) {
    const tag = r.ok ? 'PASS' : 'FAIL'
    const note = r.reasons.length ? `  [${r.reasons.join(', ')}]` : ''
    console.log(`  [${tag}] ${r.id.padEnd(18)} anims ${String(r.anims).padStart(2)}  layouts ${String(r.layouts).padStart(2)}  styles ${String(r.styles).padStart(3)}  paints ${String(r.paints).padStart(2)}  nodesΔ ${String(r.nodesDelta).padStart(3)}${note}`)
  }
}

if (!lintOk || !scenesOk) process.exit(1)
