import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect } from '../conn.ts'
import type { State } from '../../shared/protocol.ts'

if (process.argv.includes('--help')) {
  console.log('usage: node tools/qa/link.ts   (builds to a private directory; about 90 seconds)')
  process.exit(0)
}

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'buzzer-link-'))
const dist = join(dir, 'dist')
const index = join(dist, 'index.html')

let passed = 0
let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const waitFor = async (what: string, ready: () => boolean, ms = 8000) => {
  const t0 = performance.now()
  while (!ready()) {
    if (performance.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`)
    await sleep(10)
  }
  return performance.now() - t0
}

try {
  execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir'], { cwd: ROOT, stdio: 'pipe' })
} catch (e) {
  check('the client builds', false, String((e as { stderr?: Buffer }).stderr ?? e).trim().split('\n')[0])
  rmSync(dir, { recursive: true, force: true })
  process.exit(1)
}

const say = console.log
console.log = () => {}
const server = await startServer({
  port: 0, tls: false, transcribe: null, distDir: dist,
  statePath: join(dir, 'state.json'), setlistDir: join(dir, 'setlists'), nightsDir: join(dir, 'nights'),
})
console.log = say

type Pair = { a: net.Socket; b: net.Socket; dead: boolean }
const pairs = new Set<Pair>()
const makeProxy = () => net.createServer((a) => {
  const b = net.connect(server.port, '127.0.0.1')
  const pair: Pair = { a, b, dead: false }
  pairs.add(pair)
  a.on('data', (d) => { if (!pair.dead) b.write(d) })
  b.on('data', (d) => { if (!pair.dead) a.write(d) })
  const end = () => { a.destroy(); b.destroy(); pairs.delete(pair) }
  for (const s of [a, b]) { s.on('close', end); s.on('error', end) }
})
let proxy = makeProxy()
await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r))
const proxyPort = (proxy.address() as net.AddressInfo).port
let up = true
const cut = async () => {
  up = false
  const closed = new Promise<void>((r) => proxy.close(() => r()))
  for (const p of pairs) { p.a.destroy(); p.b.destroy() }
  await closed
}
const restore = async () => {
  if (up) return
  proxy = makeProxy()
  await new Promise<void>((r) => proxy.listen(proxyPort, '127.0.0.1', r))
  up = true
}
const blackHole = () => { for (const p of pairs) p.dead = true }

type Sent = { t: string; at?: number; attemptId?: string; wall: number; sock: number }
function watch(page: Page) {
  const sent: Sent[] = []
  const got: { t: string; sock: number }[] = []
  const socks: { closed: boolean }[] = []
  const tally = { loads: 0 }
  page.on('load', () => { tally.loads++ })
  page.on('websocket', (ws) => {
    const sock = { closed: false }
    socks.push(sock)
    const n = socks.length
    ws.on('framesent', (f) => sent.push({ ...JSON.parse(String(f.payload)), wall: Date.now(), sock: n }))
    ws.on('framereceived', (f) => got.push({ t: JSON.parse(String(f.payload)).t, sock: n }))
    ws.on('close', () => { sock.closed = true })
  })
  return { sent, got, socks, tally }
}

const browser = await chromium.launch({ headless: true })
const errors: string[] = []
try {
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const boardCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const phone = await phoneCtx.newPage()
  const board = await boardCtx.newPage()
  for (const [name, page] of [['phone', phone], ['board', board]] as const) page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  await phone.addInitScript(() => {
    const real = performance.now.bind(performance)
    const w = window as unknown as { __skew: number }
    w.__skew = 0
    performance.now = () => real() + w.__skew
  })
  const skew = (ms: number) => phone.evaluate((v) => { (window as unknown as { __skew: number }).__skew = v }, ms)
  const p = watch(phone)
  const b = watch(board)

  const url = `http://127.0.0.1:${proxyPort}`
  const host = await connect(`http://127.0.0.1:${server.port}`, 'host')
  const hs = () => host.state()!
  const until = (pred: (s: State) => boolean, ms = 8000) => host.waitFor(pred, ms)
  const act = (action: Parameters<typeof host.send>[0] & { t: 'host' }) => host.send(action)
  const online = () => until((s) => s.players.find((x) => x.name === 'Rick')?.connected === true, 15000)
  const buzzer = phone.locator('[data-review-id="phone:buzzer"]')
  const joinControl = phone.getByRole('button', { name: /join|play as/i })
  const entryOf = (page: Page) => page.evaluate(() => document.querySelector('script[src^="/assets/"]')?.getAttribute('src') ?? null)
  const ledgers = () => b.got.filter((g) => g.t === 'night').length
  const pings = () => p.sent.filter((f) => f.t === 'ping').length
  const lastBuzz = () => p.sent.findLast((f) => f.t === 'buzz')!
  const arm = async () => {
    if (hs().round.phase !== 'IDLE' || hs().round.questionId) {
      act({ t: 'host', action: { a: 'resetRound' } })
      await until((s) => s.round.phase === 'IDLE' && !s.round.questionId)
    }
    act({ t: 'host', action: { a: 'arm' } })
    const s = await until((x) => x.round.phase === 'ARMED')
    await sleep(Math.max(0, s.round.armedAt - Date.now()) + 120)
    return s.round
  }
  const locked = () => until((s) => s.round.phase === 'LOCKED')
  const cutPhone = async () => {
    const live = p.socks[p.socks.length - 1]
    await cut()
    await waitFor('the phone to notice its socket closed', () => live.closed)
  }
  const scene = async (name: string, run: () => Promise<void>) => {
    try {
      await run()
    } catch (e) {
      check(name, false, (e as Error).message.split('\n')[0])
    }
    await restore()
    if (hs().players.some((x) => x.name === 'Rick')) await online().catch(() => {})
  }

  await board.goto(`${url}/board`)
  await phone.goto(url)
  const entry0 = await entryOf(phone)
  const html0 = readFileSync(index, 'utf8')

  await scene('a phone that has not joined', async () => {
    await waitFor('the first frame on the phone', () => p.got.length > 0)
    act({ t: 'host', action: { a: 'setValue', value: 200 } })
    await until((s) => s.round.value === 200)
    await sleep(300)
    const heard = [...new Set(p.got.map((g) => g.t))]
    check('an unjoined phone hears the build first and is sent no state', p.got[0].t === 'build' && !heard.includes('state') && !heard.includes('night'), `heard ${heard.join(', ')}; running ${entry0}`)
    await phone.getByPlaceholder('Your name').fill('Rick')
    await joinControl.tap()
    await online()
  })

  await scene('a buzz and the ledger', async () => {
    const round = await arm()
    const before = ledgers()
    await buzzer.tap()
    let s = await locked()
    check('the bundle names the attempt and the buzz lands', s.round.order[0]?.name === 'Rick' && lastBuzz().attemptId === round.attemptId, `attemptId ${lastBuzz().attemptId?.slice(0, 8)}`)
    check('a buzz and its lock send the board no ledger', ledgers() === before, `${ledgers() - before} ledger message(s) over ${b.got.filter((g) => g.t === 'state').length} states so far`)
    act({ t: 'host', action: { a: 'correct' } })
    s = await until((x) => !!x.round.award)
    await board.waitForFunction(() => document.body.textContent?.includes('First correct: Rick'), null, { timeout: 5000 })
    check('a verdict sends the ledger once and the board shows the milestone it gives', ledgers() === before + 1, 'board shows "First correct: Rick"')

    await board.evaluate(() => {
      const w = window as unknown as { __gone: number }
      w.__gone = 0
      new MutationObserver(() => { if (!document.body.textContent?.includes('First correct: Rick')) w.__gone++ })
        .observe(document.body, { childList: true, subtree: true, characterData: true })
    })
    const live = b.socks[b.socks.length - 1]
    const sock = b.socks.length
    await cut()
    await waitFor('the board to notice its socket closed', () => live.closed)
    await sleep(700)
    await restore()
    await waitFor('the board to hear a state on a new socket', () => b.got.some((g) => g.sock > sock && g.t === 'state'), 15000)
    await sleep(400)
    const fresh = b.got.filter((g) => g.sock === b.got[b.got.length - 1].sock && (g.t === 'night' || g.t === 'state')).map((g) => g.t)
    const gone = await board.evaluate(() => (window as unknown as { __gone: number }).__gone)
    check('a reconnecting board keeps its ledger: the milestone never leaves the wall', gone === 0 && fresh[0] === 'night' && fresh[1] === 'state', `absent ${gone} time(s); new socket heard ${fresh.slice(0, 2).join(' then ')}`)
  })

  await scene('a buzz while the socket is down', async () => {
    await arm()
    await cutPhone()
    const face = await buzzer.evaluate((el) => el.outerHTML)
    const pressed = Date.now()
    await buzzer.tap()
    await sleep(150)
    check('a press while the socket is down shows as taken at once', face !== await buzzer.evaluate((el) => el.outerHTML) && hs().round.phase === 'ARMED', `buzzer reads "${(await buzzer.innerText()).replace(/\s+/g, ' ')}"; server still ARMED`)
    await sleep(1500)
    const back = Date.now()
    await restore()
    const s = await until((x) => x.round.order.some((o) => o.name === 'Rick') || x.round.phase === 'LOCKED', 12000)
    const mine = s.round.order.find((o) => o.name === 'Rick')
    check('the held buzz lands after the reconnect with its own press time', !!mine && Math.abs(mine.at - pressed) < 150 && mine.at < back - 1000,
      mine ? `stamped ${Math.round(mine.at - pressed)} ms from the press, ${back - Math.round(mine.at)} ms before the link came back` : 'not in the order')
    await locked()
  })

  await scene('a held buzz for a past attempt', async () => {
    const stale = (await arm()).attemptId
    await cutPhone()
    await buzzer.tap()
    const next = await arm()
    const sock = p.socks.length
    await restore()
    await waitFor('the phone to hear a state on a new socket', () => p.got.some((g) => g.sock > sock && g.t === 'state'), 15000)
    await sleep(400)
    const resent = p.sent.filter((f) => f.t === 'buzz' && f.attemptId === stale && f.sock > sock).length
    check('a held buzz for a past attempt is sent and dropped by the Hub', resent > 0 && hs().round.phase === 'ARMED' && hs().round.order.length === 0 && hs().round.attemptId === next.attemptId, `sent ${resent} time(s); server ARMED with an empty order`)
    await buzzer.tap()
    const s = await locked()
    check('and the phone is back on BUZZ: the next press lands in the new attempt', s.round.order[0]?.name === 'Rick' && lastBuzz().attemptId === next.attemptId)
  })

  await scene('a silent socket', async () => {
    await sleep(500)
    let socks = p.socks.length
    blackHole()
    await phone.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    let took = await waitFor('a new socket after the page became visible', () => p.socks.length > socks, 10000)
    check('a silent open socket is cut about 1.5 s after the page becomes visible', took > 1300 && took < 2300, `${Math.round(took)} ms to a new socket`)
    await online()

    await sleep(500)
    socks = p.socks.length
    blackHole()
    took = await waitFor('a new socket with no resume event', () => p.socks.length > socks, 15000)
    check('with no resume event the watchdog cuts it at the beat limit', took > 4500 && took < 9000, `${Math.round(took)} ms to a new socket`)
    await online()

    await arm()
    blackHole()
    await sleep(200)
    const pressed = Date.now()
    await buzzer.tap()
    await sleep(400)
    const unseen = hs().round.phase === 'ARMED'
    await phone.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    const s = await until((x) => x.round.order.some((o) => o.name === 'Rick') || x.round.phase === 'LOCKED', 12000)
    const mine = s.round.order.find((o) => o.name === 'Rick')
    check('a buzz written to a socket that was already dead is sent again on the next one', unseen && !!mine && Math.abs(mine.at - pressed) < 150,
      mine ? `server saw no buzz for 400 ms; landed ${Date.now() - pressed} ms after the press, stamped ${Math.round(mine.at - pressed)} ms from it` : 'not in the order')
    await locked()
  })

  await scene('coming back online', async () => {
    await cutPhone()
    await sleep(6000)
    await restore()
    const socks = p.socks.length
    await phone.evaluate(() => window.dispatchEvent(new Event('online')))
    const took = await waitFor('a new socket after the online event', () => p.socks.length > socks, 6000)
    check('an online event reconnects at once instead of waiting out the backoff', took < 300, `${Math.round(took)} ms`)
    await online()
  })

  await scene('a page clock that stood still for 5 s', async () => {
    await sleep(4500)
    await arm()
    await skew(-5000)
    await buzzer.tap()
    await sleep(100)
    const off = lastBuzz().at! - lastBuzz().wall
    check('a press straight after the page clock stood still for 5 s is stamped at its true time', Math.abs(off) < 120, `stamped ${Math.round(off)} ms from true time, before any resync`)
    await locked()
  })

  await scene('a clock that then jumped 8 s ahead', async () => {
    await sleep(4500)
    await arm()
    const had = pings()
    await skew(3000)
    const took = await waitFor('a resync burst', () => pings() >= had + 7, 6000)
    await sleep(400)
    await buzzer.tap()
    await sleep(100)
    const off = lastBuzz().at! - lastBuzz().wall
    check('a clock that then jumped 8 s ahead is resynced on the next beat', took < 2600 && Math.abs(off) < 120, `resync burst after ${Math.round(took)} ms; next press stamped ${Math.round(off)} ms from true time`)
    await locked()
  })

  await scene('a healthy clock', async () => {
    await sleep(4200)
    const had = pings()
    await sleep(6500)
    check('a healthy clock asks for no resync between the 30 s rounds', pings() - had === 0 || pings() - had === 7, `${pings() - had} pings in 6.5 s of beats`)
  })

  const rebuild = (tag: string) => {
    const name = entry0!.replace(/index-[^.]+/, `index-${tag}`)
    copyFileSync(join(dist, entry0!), join(dist, name))
    writeFileSync(index, html0.replace(entry0!, name))
    return name
  }

  await scene('a rebuilt dist', async () => {
    const entry1 = rebuild('REBUILT1')
    const loads = [p.tally.loads, b.tally.loads]
    await cutPhone()
    await restore()
    await phone.waitForFunction((e) => document.querySelector('script[src^="/assets/"]')?.getAttribute('src') === e, entry1, { timeout: 15000 })
    await board.waitForFunction((e) => document.querySelector('script[src^="/assets/"]')?.getAttribute('src') === e, entry1, { timeout: 15000 })
    await sleep(2500)
    check('a phone and a board that reconnect onto a rebuilt dist each reload once', p.tally.loads - loads[0] === 1 && b.tally.loads - loads[1] === 1, `phone ${p.tally.loads - loads[0]}, board ${b.tally.loads - loads[1]} reload(s); now running ${entry1}`)
    await joinControl.tap()
    await online()
    await arm()
    await buzzer.tap()
    const s = await locked()
    check('the reloaded phone plays on after its join tap', s.round.order[0]?.name === 'Rick')
  })

  await scene('a build the page cannot get', async () => {
    await phone.route((u) => u.pathname === '/', (route) => route.fulfill({ body: html0, contentType: 'text/html' }))
    rebuild('REBUILT2')
    const loads = p.tally.loads
    for (let i = 0; i < 2; i++) {
      await cutPhone()
      await restore()
      await sleep(4500)
    }
    const own = await entryOf(phone)
    check('a page served a stale index.html reloads once, not in a loop', p.tally.loads - loads === 1 && own === entry0, `${p.tally.loads - loads} reload(s) across two reconnects; running ${own}`)
  })

  check('no uncaught page errors', errors.length === 0, errors[0] ?? '')
  host.close()
} catch (e) {
  check('the run completes', false, (e as Error).message.split('\n')[0])
} finally {
  await browser.close()
  for (const pair of pairs) { pair.a.destroy(); pair.b.destroy() }
  if (up) await new Promise<void>((r) => proxy.close(() => r()))
  await server.close()
  rmSync(dir, { recursive: true, force: true })
}
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
