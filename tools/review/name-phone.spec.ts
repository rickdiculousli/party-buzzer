import { test, expect } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../../server/index.ts'

const PACK = `V: 200
K: name
Name a place.
A: California | Cali
A: Massachusetts | Mass
A: Texas
A: Maine
A: Ohio
A: Utah
A: Iowa
A: Idaho
A: Nevada
A: Oregon
A: Niger
A: Nigeria
`

let srv: Awaited<ReturnType<typeof startServer>>
let dir: string
let baseUrl: string
const hostConn = { id: 'e2e-host', role: 'host' as const, send: () => {} }

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pb-name-e2e-'))
  const packDir = join(dir, 'packs')
  const { mkdirSync } = await import('node:fs')
  mkdirSync(packDir, { recursive: true })
  writeFileSync(join(packDir, 'name-test.txt'), PACK)
  srv = await startServer({
    port: 0,
    tls: false,
    transcribe: null,
    statePath: join(dir, 'state.json'),
    packDir,
    setlistDir: join(dir, 'setlists'),
  })
  baseUrl = `http://127.0.0.1:${srv.port}`
})

test.afterAll(async () => {
  await srv?.close()
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test('phone touch flow: focus stays open, bubble and box never shift, taken stops and wipes on Clear or Backspace, live takeover stops immediately, niger then nigeria works', { tag: ['@phone', '@core', '@name'] }, async ({ browser }) => {
  const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()

  try {
    await pageA.goto(`${baseUrl}/?slot=a&name=Dee`)
    await pageB.goto(`${baseUrl}/?slot=b&name=Cy`)
    await expect(pageA.locator('.player__name')).toHaveText('Dee')
    await expect(pageB.locator('.player__name')).toHaveText('Cy')

    srv.hub.handle(hostConn, { t: 'act', act: 'selectPack', data: 'name-test.txt' })
    await expect.poll(() => srv.hub.state.reading?.pack).toBe('name-test.txt')
    srv.hub.handle(hostConn, { t: 'act', act: 'read' })

    const inputA = pageA.locator('[data-review-id="phone:name-input"]')
    const inputB = pageB.locator('[data-review-id="phone:name-input"]')
    await expect(inputA).toBeVisible({ timeout: 5000 })
    await expect(inputB).toBeVisible({ timeout: 5000 })

    const boxBefore = await pageA.locator('[data-review-id="phone:name-row"]').boundingBox()
    const slotBefore = await pageA.locator('[data-review-id="phone:name-bubble"]').boundingBox()

    await inputA.tap()
    await pageA.keyboard.type('mas')
    const offerA = pageA.locator('[data-review-id="phone:name-offer"]')
    await expect(offerA.locator('.name-bubble__item')).toHaveText('Massachusetts')
    await offerA.tap()
    await expect(pageA.locator('[data-review-id="phone:name-list"] li')).toHaveText(['Massachusetts'])
    await expect(inputA).toHaveValue('')
    await expect(inputA).toBeFocused()

    for (const w of ['maine', 'ohio', 'utah', 'iowa', 'idaho', 'nevada', 'oregon']) {
      await pageA.keyboard.type(w)
      await pageA.keyboard.press('Enter')
      await expect(inputA).toHaveValue('')
      await expect(inputA).toBeFocused()
    }
    const boxAfter = await pageA.locator('[data-review-id="phone:name-row"]').boundingBox()
    const slotAfter = await pageA.locator('[data-review-id="phone:name-bubble"]').boundingBox()
    expect(Math.abs(boxAfter!.y - boxBefore!.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(slotAfter!.y - slotBefore!.y)).toBeLessThanOrEqual(1)

    await inputB.tap()
    await pageB.keyboard.type('cal')
    await expect(pageB.locator('[data-review-id="phone:name-offer"] .name-bubble__item')).toHaveText('California')
    await pageB.locator('[data-review-id="phone:name-go"]').tap()
    await expect(pageB.locator('[data-review-id="phone:name-list"] li')).toHaveText(['California'])

    await pageA.keyboard.type('cal')
    const takenA = pageA.locator('[data-review-id="phone:name-taken"]')
    await expect(takenA).toBeVisible()
    await expect(takenA.locator('.name-bubble__who')).toHaveText('Cy')
    await expect(takenA.locator('.name-bubble__has')).toHaveText('has California')
    await expect(inputA).toHaveClass(/is-taken/)
    await expect(pageA.locator('[data-review-id="phone:name-go"]')).toHaveText('Clear')

    await pageA.keyboard.type('if')
    await pageA.keyboard.press('Enter')
    await expect(inputA).toHaveValue('cal')
    await expect(takenA).toBeVisible()

    await inputA.evaluate((el: HTMLInputElement) => {
      el.value = 'calz'
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: 'z' }))
    })
    await expect(inputA).toHaveValue('cal')

    await pageA.locator('[data-review-id="phone:name-go"]').tap()
    await expect(inputA).toHaveValue('')
    await expect(takenA).toBeHidden()
    await expect(inputA).toBeFocused()

    await pageA.keyboard.type('tex')
    await expect(offerA.locator('.name-bubble__item')).toHaveText('Texas')
    await pageB.keyboard.type('tex')
    await pageB.keyboard.press('Enter')
    await expect(takenA).toBeVisible()
    await expect(takenA.locator('.name-bubble__who')).toHaveText('Cy')
    await expect(takenA.locator('.name-bubble__has')).toHaveText('has Texas')

    await pageA.keyboard.press('Backspace')
    await expect(inputA).toHaveValue('')
    await expect(takenA).toBeHidden()
    await expect(inputA).toBeFocused()

    await pageB.keyboard.type('niger')
    await pageB.keyboard.press('Enter')
    await expect(pageB.locator('[data-review-id="phone:name-list"]')).toContainText('Niger')

    await pageA.keyboard.type('niger')
    await expect(offerA.locator('.name-bubble__item')).toHaveText('Niger')
    await expect(takenA).toBeHidden()
    await pageA.keyboard.type('ia')
    await pageA.keyboard.press('Enter')
    await expect(pageA.locator('[data-review-id="phone:name-list"]')).toContainText('Nigeria')
    await expect(takenA).toBeHidden()
    await expect(inputA).toHaveValue('')

    srv.hub.handle(hostConn, { t: 'act', act: 'stopRead' })
  } finally {
    await ctxA.close()
    await ctxB.close()
  }
})
