import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, type Browser } from '@playwright/test'

export type Frame = { img: string; caption: string; inset?: string; fold?: number; rotate?: 90 | -90 }
export type Sheet = { out: string; title?: string; cols?: number; width?: number; frames: Frame[] }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

export async function contactSheet(browser: Browser, sheet: Sheet, base?: string) {
  const at = (p: string) => (base && !p.startsWith('data:') ? pathToFileURL(resolve(base, p)).href : p)
  const cols = sheet.cols ?? 2
  const page = await browser.newPage({ viewport: { width: sheet.width ?? 2000, height: 600 } })
  if (base) await page.goto(pathToFileURL(base).href)
  await page.setContent(`<body style="margin:0;background:#1b1b1b;color:#f2f2f2;font:22px ui-monospace,monospace">
    ${sheet.title ? `<h1 style="font-size:26px;margin:0;padding:10px 12px">${esc(sheet.title)}</h1>` : ''}
    <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:10px;padding:${sheet.title ? 0 : 10}px 10px 10px">
    ${sheet.frames.map((f, i) => `<figure style="margin:0;position:relative;border:1px solid #555">
      <figcaption style="padding:6px 8px;background:#333">${i + 1}. ${esc(f.caption)}</figcaption>
      <div style="position:relative"><img class="shot" data-fold="${f.fold ?? ''}" data-rotate="${f.rotate ?? ''}" style="width:100%;display:block" src="${at(f.img)}"></div>
      ${f.inset ? `<img style="position:absolute;right:0;bottom:0;width:38%;border:2px solid #ffb454" src="${at(f.inset)}">` : ''}
    </figure>`).join('')}
    </div></body>`)
  await page.waitForFunction(() => [...document.images].every((img) => img.complete))
  await page.evaluate(() => {
    for (const img of document.querySelectorAll<HTMLImageElement>('img.shot')) {
      const turn = Number(img.dataset.rotate)
      if (turn) {
        const box = img.parentElement!
        const height = box.clientWidth * img.naturalWidth / img.naturalHeight
        box.style.height = `${height}px`
        box.style.overflow = 'hidden'
        img.style.cssText = `position:absolute;left:50%;top:50%;width:${height}px;transform:translate(-50%,-50%) rotate(${turn}deg)`
      }
      const fold = Number(img.dataset.fold)
      if (!fold || fold >= img.naturalHeight) continue
      const line = document.createElement('div')
      line.textContent = `fold at ${fold}px`
      line.style.cssText = `position:absolute;left:0;right:0;top:${(fold / img.naturalHeight) * 100}%;border-top:3px dashed #4dd8e6;color:#4dd8e6;font-size:18px;text-align:right;padding-right:8px`
      img.parentElement!.append(line)
    }
  })
  await page.screenshot({ path: base ? resolve(base, sheet.out) : sheet.out, fullPage: true })
  await page.close()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
  if (args.includes('--help') || !flag('spec')) {
    console.log('usage: node tools/qa/sheet.ts --spec sheets.json\n  spec: [{ "out": "a.png", "title": "…", "cols": 2, "width": 2000, "frames": [{ "img": "x.png", "caption": "…", "inset": "y.png", "fold": 800, "rotate": -90 }] }]\n  paths resolve from the spec file\'s directory')
    process.exit(0)
  }
  const specPath = resolve(flag('spec')!)
  const sheets = JSON.parse(readFileSync(specPath, 'utf8')) as Sheet[]
  const browser = await chromium.launch({ headless: true })
  try {
    for (const sheet of sheets) {
      await contactSheet(browser, sheet, resolve(specPath, '..'))
      console.log(`  ${sheet.out}  (${sheet.frames.length} frames)`)
    }
  } finally {
    await browser.close()
  }
}
