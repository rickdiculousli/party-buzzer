import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import type { HostAction, MinigameFrame, PlayerId, State } from '../../shared/protocol.ts'

type Table = Extract<MinigameFrame, { id: 'poker'; role: 'board' }>
type Hand = Extract<MinigameFrame, { id: 'poker'; role: 'player' }>
type Act = { kind: 'fold' | 'check' | 'call' | 'allIn' } | { kind: 'raise'; to: number }
type Policy = (name: string, hand: Hand, table: Table) => Act | null
type Mine = 'hold' | 'passive' | 'fold'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const out = resolve(flag('out') ?? join(ROOT, '.qa', 'poker-tour'))
const [phoneW, phoneH] = (flag('phone') ?? '390x844').split('x').map(Number)
const OPTIONS = { stack: 500, bigBlind: 20, levelMin: 2, shotSec: 30 }
const GUEST = 'Mia'

if (args.includes('--help')) {
  console.log('usage: node tools/qa/poker-tour.ts [--out dir] [--phone 390x844] [--no-build]')
  process.exit(0)
}

const dir = mkdtempSync(join(tmpdir(), 'buzzer-poker-tour-'))
const built = !args.includes('--no-build')
if (built) execFileSync('npx', ['vite', 'build', '--outDir', join(dir, 'dist'), '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' })
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const server = await startServer({
  port: 0,
  tls: false,
  transcribe: null,
  distDir: built ? join(dir, 'dist') : undefined,
  statePath: join(dir, 'state.json'),
  setlistDir: join(dir, 'setlists'),
  nightsDir: join(dir, 'nights'),
})
const url = `http://127.0.0.1:${server.port}`
const browser = await chromium.launch({ headless: true })
const errors: string[] = []
let n = 0

try {
  const big = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
  const small = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
  const phoneCtx = () => browser.newContext({ viewport: { width: phoneW, height: phoneH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const phone = await (await phoneCtx()).newPage()
  const desk = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
  for (const [name, page] of [['board', big], ['board-720', small], ['phone', phone], ['host', desk]] as const) {
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
  }

  const host = await connect(url, 'host')
  const watch = await connect(url, 'board')
  const act = (action: HostAction) => host.send({ t: 'host', action })
  const until = (pred: (s: State) => boolean, ms = 8000) => host.waitFor(pred, ms)
  const bots = new Map<string, Conn>()
  const gone = new Set<string>()
  const seqs = new Map<string, number>()

  const id = (stage: string) => `${String(++n).padStart(2, '0')}-${stage}`
  const shot = async (stage: string, pages: { board?: boolean; phone?: boolean; host?: boolean } = { board: true, phone: true }) => {
    const name = id(stage)
    await Promise.all([
      pages.board && big.screenshot({ path: join(out, `${name}.board.png`) }),
      pages.board && small.screenshot({ path: join(out, `${name}.board-720.png`) }),
      pages.phone && phone.screenshot({ path: join(out, `${name}.phone.png`) }),
      pages.host && desk.screenshot({ path: join(out, `${name}.host.png`) }),
    ])
    console.log(`  ${name}`)
  }
  const film = async (stage: string, page: Page, ms: number, everyMs = 110) => {
    const name = id(stage)
    const t0 = performance.now()
    const frames: { t: number; jpg: string }[] = []
    while (performance.now() - t0 < ms) {
      const t = Math.round(performance.now() - t0)
      frames.push({ t, jpg: (await page.screenshot({ type: 'jpeg', quality: 70 })).toString('base64') })
      await sleep(Math.max(0, everyMs - (performance.now() - t0 - t)))
    }
    const cols = page === phone ? 8 : 4
    const sheet = await browser.newPage({ viewport: { width: 2560, height: 600 } })
    await sheet.setContent(`<body style="margin:0;background:#111;color:#eee;font:15px ui-monospace,monospace">
      <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px;padding:4px">
      ${frames.map((f) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${f.jpg}"><figcaption>t=${f.t}ms</figcaption></figure>`).join('')}
      </div></body>`)
    await sheet.screenshot({ path: join(out, `${name}.${page === phone ? 'phone' : 'board'}.film.png`), fullPage: true })
    await sheet.close()
    console.log(`  ${name}  (${frames.length} frames)`)
  }

  await big.goto(`${url}/board`)
  await small.goto(`${url}/board`)
  await big.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  await big.mouse.click(960, 540)
  await small.mouse.click(640, 360)
  await phone.goto(url)
  await desk.goto(`${url}/host`)
  await desk.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  act({ a: 'openLobby' })
  await phone.getByPlaceholder('Your name').fill(GUEST)
  await phone.getByRole('button', { name: /join/i }).tap()
  await sleep(400)
  for (const name of ['Ada', 'Bo', 'Cy', 'Dee', 'Evelyn']) {
    bots.set(name, await connect(url, 'player', name, `poker-tour-${name.toLowerCase()}`))
    await sleep(200)
  }
  const me = host.state()!.players.find((p) => p.name === GUEST)!.id
  const nameOf = (player: PlayerId) => host.state()!.players.find((p) => p.id === player)?.name ?? ''
  act({ a: 'closeArrival', arrivalId: host.state()!.arrival!.id })
  await until((s) => !s.arrival)

  act({ a: 'setAutoplay', on: true, nextSec: 5, buzzSec: 5, reboundSec: 5, introSec: 8 })
  act({ a: 'setSetlist', blocks: [{ game: 'poker', options: OPTIONS, count: 1 }, { game: 'trivia', options: {}, count: 1, value: 400 }] })
  const intro = await until((s) => s.arrival?.kind === 'introduction')
  await sleep(1200)
  await shot('introduction', { board: true, phone: true, host: true })
  act({ a: 'closeArrival', arrivalId: intro.arrival!.id })
  await until((s) => !s.arrival)
  await sleep(900)
  await shot('block-before-open', { board: true, phone: true, host: true })
  act({ a: 'prepareMinigame', id: 'poker', options: OPTIONS })
  await until((s) => s.minigame?.id === 'poker' && s.minigame.phase === 'ready')
  await sleep(900)
  await shot('ready', { board: true, phone: true, host: true })

  const table = (): Table | null => { const f = watch.frame(); return f?.id === 'poker' && f.role === 'board' ? f : null }
  const over = () => host.state()?.minigame?.phase !== 'playing'
  const mark = (f: Table) => `${f.handNo}|${f.phase}|${f.actor}|${f.feed.at(-1)?.id}|${f.board.length}`
  const changed = async (before: string, ms = 3000) => {
    const t0 = performance.now()
    while (performance.now() - t0 < ms && !over()) {
      const f = table()
      if (f && mark(f) !== before) return
      await sleep(30)
    }
  }
  const when = async (pred: (f: Table) => boolean, ms = 30_000) => {
    const t0 = performance.now()
    while (performance.now() - t0 < ms && !over()) {
      const f = table()
      if (f && pred(f)) return f
      await sleep(30)
    }
    return table()
  }
  const seat = (f: Table, player: PlayerId) => f.seats.find((s) => s.player === player)!
  const send = (name: string, a: Act) => {
    const conn = bots.get(name)!
    const seq = (seqs.get(name) ?? Date.now()) + 1
    seqs.set(name, seq)
    const input = a.kind === 'fold' ? { ...a, flick: { dx: Math.random() - 0.5, dy: -1, speed: 0.3 + Math.random() * 0.7 } } : a
    conn.send({ t: 'minigameInput', matchId: host.state()!.minigame!.matchId, seq, input: { ...input, at: conn.now() } as never })
  }

  type Step = [type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number, waitMs: number]
  const pointer = (steps: Step[]) => phone.evaluate(async (list) => {
    const zone = document.querySelector('.poker-phone__table')!
    for (const [type, x, y, wait] of list) {
      const target = type === 'pointerdown' ? document.elementFromPoint(x, y) ?? zone : zone
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', isPrimary: true }))
      await new Promise((done) => setTimeout(done, wait))
    }
  }, steps)
  const box = async (selector: string) => (await phone.locator(selector).first().boundingBox())!
  const doubleTap = async () => {
    const t = await box('.poker-phone__table')
    const x = t.x + t.width * 0.12
    const y = t.y + t.height * 0.3
    await pointer([['pointerdown', x, y, 30], ['pointerup', x, y, 110], ['pointerdown', x, y, 30], ['pointerup', x, y, 30]])
  }
  const flick = async () => {
    const c = await box('.poker-hole')
    const x = c.x + c.width / 2
    const y = c.y + c.height * 0.3
    await pointer([['pointerdown', x, y, 16], ...Array.from({ length: 8 }, (_, k): Step => ['pointermove', x + k * 3, y - (k + 1) * 34, 12]), ['pointerup', x + 24, y - 290, 30]])
  }
  const canCheck = () => phone.evaluate(() => document.querySelector('main')!.textContent!.includes('Double tap to check'))
  const myTurn = () => phone.waitForSelector('.poker-phone--turn', { timeout: 5000 }).then(() => true, () => false)
  const plaque = (text: RegExp) => phone.locator('.poker-plaque', { hasText: text }).first()
  const hold = async (ms: number, midway?: () => Promise<unknown>) => {
    const b = await box('.poker-plaque--hold')
    await phone.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await phone.mouse.down()
    const during = midway?.()
    await sleep(ms)
    await phone.mouse.up()
    await during
  }

  const play = async (stop: (f: Table) => boolean, bot: Policy, mine: Mine, gap = 650): Promise<Table> => {
    for (;;) {
      const f = table()
      if (over()) return f!
      if (!f) { await sleep(40); continue }
      if (stop(f)) return f
      if (f.phase !== 'bet' || !f.actor) { await sleep(40); continue }
      const before = mark(f)
      if (f.actor === me) {
        if (mine === 'hold') return f
        if (!(await myTurn())) continue
        if (mine === 'fold' && !(await canCheck())) await flick()
        else await doubleTap()
      } else {
        const name = nameOf(f.actor)
        if (!gone.has(name)) {
          const hand = bots.get(name)!.frame() as Hand | null
          if (!hand?.legal || hand.handNo !== f.handNo) { await sleep(40); continue }
          const a = bot(name, hand, f)
          if (!a) return f
          send(name, a)
        }
      }
      await changed(before)
      await sleep(gap)
    }
  }
  const passive: Policy = (_name, hand) => ({ kind: hand.legal!.canCheck ? 'check' : 'call' })
  const folder: Policy = (_name, hand) => ({ kind: hand.legal!.canCheck ? 'check' : 'fold' })
  const pair: Policy = (_name, hand, f) => {
    const allIn = f.seats.filter((s) => s.allIn).length
    return allIn === 0 ? { kind: 'allIn' } : allIn === 1 ? { kind: hand.legal!.canCheck ? 'check' : 'call' } : { kind: hand.legal!.canCheck ? 'check' : 'fold' }
  }
  const left = (f: Table) => f.seats.filter((s) => !s.busted).length
  const myStop = (f: Table) => f.phase === 'bet' && f.actor === me
  const nextHand = (after: number) => when((x) => x.handNo > after && (x.phase === 'bet' || x.phase === 'deal'), 20_000)
  let levelFilm: Promise<void> | null = null
  const levelWatch = (async () => {
    let levelAt = 0
    let due = false
    let started = false
    for (;;) {
      if (!over()) started = true
      else if (started) return
      const f = table()
      if (f) {
        if (levelAt && f.nextLevelAt > levelAt + 30_000) due = true
        levelAt = f.nextLevelAt
        if (due && !levelFilm && (f.phase === 'showdown' || f.phase === 'muck')) levelFilm = film('level-up', big, 9000, 300)
      }
      await sleep(100)
      if (levelFilm) return
    }
  })()

  act({ a: 'startMinigame' })
  await until((s) => s.minigame?.phase === 'playing', 10_000)
  await Promise.all([film('first-deal', big, 4200), sleep(900).then(() => phone.screenshot({ path: join(out, `${id('first-deal-mid')}.phone.png`) }))])
  await when((f) => f.phase === 'bet')
  await sleep(600)
  if (table()!.actor !== me) await shot('h1-someone-to-act', { board: true, phone: true, host: true })
  if (table()!.actor !== me) {
    const nope = film('h1-flick-out-of-turn', phone, 1100, 90)
    await sleep(150)
    await flick()
    await nope
    await phone.locator('.poker-token').first().tap()
    await sleep(350)
    await shot('h1-reaction')
  }

  await play(myStop, passive, 'hold')
  await myTurn()
  await sleep(500)
  await shot('h1-my-turn', { board: true, phone: true, host: true })
  const cards = await box('.poker-hole')
  const px = cards.x + cards.width * 0.5
  const py = cards.y + cards.height - 8
  await pointer([['pointerdown', px, py, 220], ...Array.from({ length: 12 }, (_, k): Step => ['pointermove', px, py - (k + 1) * 5, 16])])
  await sleep(350)
  await shot('h1-peek', { phone: true })
  await pointer([['pointerup', px, py - 60, 200]])
  await plaque(/raise|bet/i).tap()
  await sleep(350)
  await shot('h1-sheet-min', { phone: true })
  const stops = await phone.locator('.poker-sheet__stops li').count()
  await phone.locator('.poker-sheet__slider').fill(String(Math.max(0, stops - 1)))
  await sleep(300)
  await shot('h1-sheet-top', { phone: true })
  await plaque(/back/i).tap()
  await sleep(200)
  await plaque(/all in/i).tap()
  await sleep(300)
  await shot('h1-all-in-tap-hint', { phone: true })
  await sleep(1400)
  const call = film('h1-double-tap-call', phone, 1300, 90)
  await sleep(150)
  await doubleTap()
  await call

  await play((f) => f.phase === 'reveal' || f.street !== 'preflop', passive, 'passive')
  await film('h1-flop', big, 3600)
  let bet = false
  const opener: Policy = (name, hand, f) => {
    if (!bet && hand.legal!.canRaise && f.street === 'flop') { bet = true; return { kind: 'raise', to: hand.legal!.minTo } }
    return passive(name, hand, f)
  }
  let f = await play((x) => x.street !== 'flop' || (myStop(x) && seat(x, me).bet < Math.max(...x.seats.map((s) => s.bet))), opener, 'passive')
  if (myStop(f)) {
    await myTurn()
    await sleep(400)
    await shot('h1-facing-a-bet')
    await doubleTap()
  }
  await play((x) => x.street === 'river' || x.phase === 'showdown' || x.handNo > 1, passive, 'passive')
  await when((x) => x.phase === 'bet' || x.phase === 'showdown' || x.handNo > 1)
  await sleep(1500)
  const reveal = film('h1-showdown', big, 7000, 220)
  await sleep(300)
  await play((x) => x.phase === 'showdown' || x.handNo > 1, passive, 'passive', 250)
  await sleep(2200)
  await shot('h1-showdown')
  await reveal
  await film('h1-next-hand', big, 3200, 200)

  f = (await nextHand(1))!
  const hand2 = f.handNo
  await film('h2-my-deal', phone, 3200, 100)
  await play(myStop, passive, 'hold')
  if (await myTurn()) {
    await plaque(/raise|bet/i).tap()
    await sleep(250)
    const top = await phone.locator('.poker-sheet__stops li').count()
    await phone.locator('.poker-sheet__slider').fill(String(Math.max(0, top - 1)))
    await sleep(250)
    const raise = film('h2-raise-confirm', phone, 1400, 90)
    await sleep(200)
    const before = mark(table()!)
    await phone.locator('.poker-rail--sheet .poker-plaque--go').tap()
    await raise
    await changed(before)
    await shot('h2-after-my-raise')
  }
  const folds = film('h2-everyone-folds', big, 6500, 260)
  await play((x) => x.phase === 'muck' || x.handNo > hand2, folder, 'passive', 500)
  await sleep(700)
  await shot('h2-won-uncontested')
  if (await plaque(/show/i).isVisible()) {
    await plaque(/show/i).tap()
    await sleep(1100)
    await shot('h2-showed')
  }
  await folds

  f = (await nextHand(hand2))!
  const hand3 = f.handNo
  await play(myStop, passive, 'hold')
  if (table()!.handNo === hand3 && await myTurn()) {
    const fold = film('h3-my-fold', phone, 1700, 90)
    await sleep(150)
    await flick()
    await fold
    await sleep(900)
    await shot('h3-folded')
  }
  const shove = film('h3-all-in', big, 4200, 140)
  await play((x) => x.runout || x.phase === 'showdown' || x.handNo > hand3 || x.seats.filter((s) => s.allIn).length >= 2, pair, 'fold', 900)
  await shove
  await shot('h3-all-in-called')
  await play((x) => x.runout || x.phase === 'showdown' || x.handNo > hand3, pair, 'fold', 500)
  await shot('h3-runout-start')
  await film('h3-runout', big, 8200, 330)
  await when((x) => x.phase === 'showdown' || x.handNo > hand3, 12_000)
  await sleep(1200)
  await shot('h3-all-in-showdown')
  await film('h3-bust-or-next', big, 6500, 260)
  await shot('h3-after')

  let tries = 0
  let clocked = false
  let shoved = false
  while (!over() && !seat(table()!, me).busted && tries++ < 12) {
    f = (await nextHand(table()!.handNo - (table()!.phase === 'bet' || table()!.phase === 'deal' ? 1 : 0)))!
    if (over()) break
    const hand = f.handNo
    const mineNow = seat(f, me)
    const others = f.seats.filter((s) => !s.busted && s.player !== me).sort((a, b) => b.stack + b.bet - (a.stack + a.bet))
    if (!others.length) break
    const shover = nameOf(others[0].player)
    const short = mineNow.stack + mineNow.bet <= Math.max(120, f.bb * 3)
    const callers = new Set(others.slice(0, 1).map((s) => nameOf(s.player)))
    const bleed: Policy = (name, h, x) => {
      const mineBet = seat(x, me)
      if (mineBet.allIn) return callers.has(name) ? { kind: h.legal!.canCheck ? 'check' : 'call' } : { kind: 'fold' }
      if (mineBet.bet <= x.bb || mineBet.folded) return x.street === 'preflop' && !mineBet.folded ? passive(name, h, x) : folder(name, h, x)
      if (x.seats.some((s) => s.allIn)) return folder(name, h, x)
      return name === shover ? { kind: 'allIn' } : folder(name, h, x)
    }
    await play((x) => myStop(x) || x.handNo > hand, bleed, 'hold', 450)
    if (table()!.handNo > hand || over()) continue
    if (!(await myTurn())) continue
    if (short || !(await plaque(/raise|bet/i).isEnabled())) {
      const mineShove = shoved ? null : film('my-all-in', phone, 1600, 90)
      await sleep(150)
      const shovedAt = mark(table()!)
      await hold(900, async () => {
        await sleep(300)
        const fill = await phone.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.poker-plaque__fill')!).transform).a)
        console.log(`  all-in plaque filled to ${Math.round(fill * 100)}% at 300 ms of the hold`)
      })
      await mineShove
      await changed(shovedAt)
      if (!shoved) await shot('my-all-in')
      await play((x) => x.runout || x.phase === 'showdown' || x.handNo > hand, bleed, 'hold', 450)
      if (!shoved) {
        await sleep(1500)
        await shot('my-all-in-runout')
        await when((x) => x.phase === 'showdown' || x.handNo > hand, 12_000)
        await sleep(1500)
        await shot('my-all-in-showdown')
        await film('my-bust-or-survive', phone, 6000, 240)
      }
      shoved = true
      await when((x) => x.handNo > hand || seat(x, me).busted, 15_000)
      continue
    }
    await plaque(/raise|bet/i).tap()
    await sleep(200)
    const top = await phone.locator('.poker-sheet__stops li').count()
    await phone.locator('.poker-sheet__slider').fill(String(Math.max(0, top - 1)))
    await sleep(150)
    const raised = mark(table()!)
    await phone.locator('.poker-rail--sheet .poker-plaque--go').tap()
    await changed(raised)
    await play((x) => myStop(x) || x.handNo > hand || x.phase !== 'bet', bleed, 'hold', 450)
    if (table()!.handNo > hand || !myStop(table()!)) continue
    await myTurn()
    if (!clocked) {
      clocked = true
      await shot('facing-all-in', { board: true, phone: true, host: true })
      await sleep(Math.max(0, table()!.actBy! - watch.now() - 4200))
      await shot('clock-last-seconds')
      await film('clock-runs-out', phone, 5200, 200)
      await shot('folded-by-the-clock')
    } else await flick()
    await when((x) => x.handNo > hand, 15_000)
  }

  const busted = !over() && seat(table()!, me).busted
  if (busted) {
    await sleep(600)
    await shot('out', { board: true, phone: true, host: true })
  }
  const late = await (await phoneCtx()).newPage()
  await late.goto(url)
  await late.getByPlaceholder('Your name').fill('Zed')
  await late.getByRole('button', { name: /join/i }).tap()
  await sleep(900)
  await late.screenshot({ path: join(out, `${id('late-joiner')}.phone.png`) })
  await late.context().close()

  if (!over() && left(table()!) > 2) {
    f = (await nextHand(table()!.handNo - (table()!.phase === 'bet' || table()!.phase === 'deal' ? 1 : 0)))!
    const hand = f.handNo
    await play((x) => x.street === 'turn' || x.handNo > hand, passive, 'passive', 500)
    await sleep(900)
    if (busted) await shot('out-watching-a-hand')
    const leaver = f.seats.filter((s) => !s.busted && s.player !== me).sort((a, b) => a.stack - b.stack)[0]
    if (leaver && left(f) > 3) {
      gone.add(nameOf(leaver.player))
      bots.get(nameOf(leaver.player))!.close()
      await when((x) => seat(x, leaver.player).away, 9000)
      await sleep(400)
      await shot('seat-away', { board: true })
    }
    await play((x) => x.phase === 'showdown' || x.handNo > hand, passive, 'passive', 500)
    await sleep(1800)
    if (busted) await shot('out-watching-showdown')
  }

  let sides = false
  while (!over() && left(table()!) > 2) {
    f = (await nextHand(table()!.handNo - (table()!.phase === 'bet' || table()!.phase === 'deal' ? 1 : 0)))!
    if (over()) break
    const hand = f.handNo
    const everyone: Policy = (_name, h, x) => ({ kind: h.legal!.canCheck && x.seats.some((s) => s.allIn) ? 'check' : 'allIn' })
    await play((x) => x.runout || x.phase === 'showdown' || x.phase === 'muck' || x.handNo > hand, left(f) > 3 && !sides ? everyone : pair, 'passive', 350)
    const now = table()!
    if (!sides && now.pots.length > 1) { sides = true; await sleep(900); await shot('side-pots', { board: true }) }
    await when((x) => x.handNo > hand, 25_000)
  }

  if (!over()) {
    await when((x) => x.phase === 'bet', 15_000)
    await sleep(800)
    await shot('heads-up', { board: true, phone: true, host: true })
  }
  let finalShot = false
  let finals = 0
  while (!over()) {
    const hand = table()!.handNo
    await play((x) => x.runout || x.phase === 'showdown' || x.phase === 'muck' || x.handNo > hand, pair, 'passive', 350)
    if (!finalShot && !over()) { finalShot = true; await sleep(700); await shot('heads-up-all-in') }
    if (table()!.runout && finals++ < 3) {
      await when((x) => x.phase === 'showdown' || x.handNo > hand, 15_000)
      await Promise.all([film(`heads-up-showdown-${finals}`, big, 8000, 330), sleep(2000).then(() => phone.screenshot({ path: join(out, `${id(`heads-up-showdown-${finals}`)}.phone.png`) }))])
    }
    await when((x) => x.handNo > hand, 12_000)
  }

  await sleep(1500)
  await shot('results', { board: true, phone: true, host: true })
  await sleep(5000)
  await shot('results-settled')
  const back = film('back-to-the-night', big, 3600, 150)
  await sleep(200)
  act({ a: 'closeMinigame' })
  await back
  await sleep(600)
  await shot('next-block', { board: true, phone: true, host: true })
  const arrival = host.state()!.arrival
  if (arrival) act({ a: 'closeArrival', arrivalId: arrival.id })
  await until((s) => !s.arrival).catch(() => {})
  await sleep(900)
  await shot('quiz-reference')

  await levelWatch
  await levelFilm
  for (const [name, conn] of bots) if (!gone.has(name)) conn.close()
  host.close()
  watch.close()
} finally {
  await browser.close()
  await server.close()
  rmSync(dir, { recursive: true, force: true })
}

console.log(`\n  ${n} captures in ${out}`)
if (errors.length) {
  console.error(`\n  ${errors.length} page errors:\n${[...new Set(errors)].map((e) => `    ${e}`).join('\n')}`)
  process.exit(1)
}
