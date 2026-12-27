import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import type * as Kit from './kit.ts'
import { deckHtml, type Deck } from './page.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SIZE = { width: 1280, height: 720 }
const LINUX_GPU = existsSync('/dev/dri/renderD128') ? ['--use-gl=angle', '--use-angle=gl-egl', '--enable-gpu'] : []

const dir = process.argv[2] && resolve(process.argv[2])
const ideas = dir && join(dir, 'ideas.ts')
if (!dir || !ideas || !existsSync(ideas)) {
  console.error('usage: npm run previs -- <folder with an ideas.ts>   (start from tools/previs/example.ts)')
  process.exit(2)
}

const server = await createServer({ configFile: false, root: ROOT, logLevel: 'error', optimizeDeps: { noDiscovery: true }, server: { port: 0, host: '127.0.0.1' } })
await server.listen()
const { port } = server.httpServer!.address() as { port: number }
const browser = await chromium.launch({ channel: 'chromium', args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...LINUX_GPU] })
try {
  const page = await browser.newPage({ viewport: SIZE })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const base = `http://127.0.0.1:${port}`
  await page.route(`${base}/previs`, (route) => route.fulfill({
    contentType: 'text/html',
    body: '<link rel="icon" href="data:,"><style>@font-face{font-family:"Big Shoulders";src:url(/client/public/fonts/big-shoulders-display.woff2);font-weight:400 900}body{margin:0}canvas{display:block}</style>',
  }))
  await page.goto(`${base}/previs`)

  const deck: Deck = await page.evaluate(async ({ kitUrl, ideasUrl, width, height }) => {
    const { THREE } = await import(kitUrl) as typeof Kit
    const sections = (await import(ideasUrl)).default as Kit.Section[]
    await document.fonts.load('900 88px "Big Shoulders"')
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setSize(width, height)
    renderer.shadowMap.enabled = true
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    document.body.append(renderer.domElement)
    return sections.map(({ title, ideas }) => ({
      title,
      ideas: ideas.map(({ scene: build, over, ...card }) => {
        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 200)
        build(scene, camera)
        renderer.render(scene, camera)
        const spot: Kit.Spot = (x, y, z) => {
          const at = new THREE.Vector3(x, y, z).project(camera)
          return [Math.round((at.x + 1) * 480), Math.round((1 - at.y) * 270)]
        }
        return { ...card, over: typeof over === 'function' ? over(spot) : over, image: renderer.domElement.toDataURL('image/jpeg', 0.85) }
      }),
    }))
  }, { kitUrl: '/tools/previs/kit.ts', ideasUrl: `/@fs${ideas}`, ...SIZE })

  const frames = join(dir, 'frames')
  mkdirSync(frames, { recursive: true })
  for (const card of deck.flatMap((section) => section.ideas)) {
    const file = join(frames, `${card.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.jpg`)
    writeFileSync(file, Buffer.from(card.image.split(',')[1], 'base64'))
    card.image = file
    console.log(file)
  }
  writeFileSync(join(dir, 'page.html'), deckHtml(deck))
  console.log(join(dir, 'page.html'))
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
} finally {
  await browser.close()
  await server.close()
}
