import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import type { HostAction, MinigameFrame, State } from '../../shared/protocol.ts'
import { CAPTURE_MARK, emptiable } from './out.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const GAMES = ['bow', 'tank', 'tug'] as const
type Game = (typeof GAMES)[number]
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const game = args[0] as Game
const night = args.includes('--night')
const seconds = Number(flag('seconds') ?? 20)

if (!GAMES.includes(game)) {
  console.log('usage: node tools/qa/arcade.ts <bow|tank|tug> [--out dir] [--seconds 20] [--dist built-dir] [--night]')
  process.exit(args.includes('--help') ? 0 : 1)
}

const out = resolve(flag('out') ?? join(ROOT, '.qa', 'arcade', night ? `${game}-night` : game))
if (!emptiable(out, ROOT)) {
  console.error(`refusing to empty ${out}: it is outside .qa/ and cache/ and is not an earlier capture of this tool`)
  process.exit(1)
}
const dir = mkdtempSync(join(tmpdir(), 'buzzer-arcade-'))
let simChild: ChildProcess | undefined
process.on('exit', () => {
  if (simChild && simChild.exitCode === null && simChild.signalCode === null) simChild.kill('SIGKILL')
  rmSync(dir, { recursive: true, force: true })
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1))
const distDir = flag('dist') ? resolve(flag('dist')!) : join(dir, 'dist')
if (!flag('dist')) execFileSync('npx', ['vite', 'build', '--outDir', distDir, '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' })
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
writeFileSync(join(out, CAPTURE_MARK), '')

const server = await startServer({
  port: 0,
  tls: false,
  transcribe: null,
  distDir,
  statePath: join(dir, 'state.json'),
  setlistDir: join(dir, 'setlists'),
  nightsDir: join(dir, 'nights'),
})
const url = `http://127.0.0.1:${server.port}`
const browser = await chromium.launch({ headless: true })
const errors: string[] = []
let n = 0

type Surface = 'board1080' | 'board720' | 'phone390' | 'phone360' | 'host'
const ALL: Surface[] = ['board1080', 'board720', 'phone390', 'phone360']

try {
  const pages = {} as Record<Surface, Page>
  const open = async (name: Surface, width: number, height: number, phone: boolean) => {
    const ctx = await browser.newContext(phone
      ? { viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { viewport: { width, height } })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
    pages[name] = page
    return page
  }
  await open('board1080', 1920, 1080, false)
  await open('board720', 1280, 720, false)
  await open('phone390', 390, 844, true)
  await open('phone360', 360, 640, true)
  await open('host', 1280, 800, false)

  const host = await connect(url, 'host')
  const watch = await connect(url, 'board')
  const act = (action: HostAction) => host.send({ t: 'host', action })
  const until = (pred: (s: State) => boolean, ms = 15000) => host.waitFor(pred, ms)
  const nameOf = (id: string) => host.state()?.players.find((p) => p.id === id)?.name ?? id

  const summary = (frame: MinigameFrame | null): Record<string, unknown> => {
    if (!frame || frame.role !== 'board') return {}
    if (frame.id === 'bow') return {
      scores: Object.fromEntries(frame.players.map((p) => [nameOf(p.id), p.score])),
      flying: frame.arrows.filter((a) => a.state === 'flying').length,
      lodged: frame.arrows.length - frame.arrows.filter((a) => a.state === 'flying').length,
    }
    if (frame.id === 'tank') return {
      tanks: frame.tanks.map((t) => ({ crew: [...new Set([t.crew.driver, t.crew.gunner])].map(nameOf).join('+'), hp: t.hp, dead: t.dead, score: t.score })),
      shots: frame.projectiles.length,
      blasts: frame.blasts.length,
    }
    if (frame.id === 'tug') return { flag: Number(frame.flag.toFixed(3)), effort: frame.effort.map((e) => Number(e.toFixed(2))), winner: frame.winner }
    return {}
  }

  const lightOf = (page: Page) => page.evaluate(() => (document.querySelector('.board') as HTMLElement | null)?.dataset.light)

  const shot = async (stage: string, surfaces: Surface[] = ALL) => {
    const id = `${String(++n).padStart(2, '0')}-${stage}`
    const light = await lightOf(pages.board1080)
    await Promise.all(surfaces.map((s) => pages[s].screenshot({ path: join(out, `${id}.${s}.png`) })))
    console.log(`  ${id}  [${surfaces.join(' ')}]  ${JSON.stringify({ light, ...summary(watch.frame()) })}`)
  }

  const record = (surface: Surface, name: string, everyMs = 100) => {
    const into = join(out, `rec-${name}`)
    mkdirSync(into, { recursive: true })
    const t0 = performance.now()
    const log: Record<string, unknown>[] = []
    let on = true
    const loop = (async () => {
      while (on) {
        const t = Math.round(performance.now() - t0)
        const file = `${String(t).padStart(6, '0')}.jpg`
        await pages[surface].screenshot({ path: join(into, file), type: 'jpeg', quality: 72 })
        const light = await lightOf(pages[surface])
        log.push({ t, file, phase: host.state()?.minigame?.phase ?? host.state()?.arrival?.kind ?? 'quiz', light, ...summary(watch.frame()) })
        await sleep(Math.max(0, everyMs - (performance.now() - t0 - t)))
      }
    })()
    return async () => {
      on = false
      await loop
      writeFileSync(join(into, 'frames.json'), JSON.stringify(log, null, 1))
      console.log(`  rec-${name}: ${log.length} frames`)
    }
  }

  const joinPhone = async (page: Page, name: string) => {
    await page.goto(url)
    await page.getByPlaceholder('Your name').fill(name)
    await page.getByRole('button', { name: /join|play as/i }).tap()
  }

  const centre = async (page: Page, selector: string) => {
    const box = await page.locator(selector).first().boundingBox()
    if (!box) throw new Error(`${selector} is not on the page`)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, w: box.width, h: box.height, top: box.y, left: box.x }
  }

  const drawBow = async (surface: Surface, tag: string, sideways: number) => {
    const page = pages[surface]
    const c = await centre(page, '.bow-control')
    const top = c.top + c.h * 0.25
    await page.mouse.move(c.x, top)
    await page.mouse.down()
    await shot(`${tag}-touch`, [surface])
    await page.mouse.move(c.x, top + 70, { steps: 4 })
    await shot(`${tag}-draw-light`, [surface, 'board1080'])
    await page.mouse.move(c.x, top + 225, { steps: 6 })
    await sleep(120)
    await shot(`${tag}-draw-full`, [surface, 'board1080'])
    await page.mouse.move(c.x + sideways, top + 190, { steps: 6 })
    await sleep(120)
    await shot(`${tag}-aim-side`, [surface, 'board1080'])
    await page.mouse.move(c.x + sideways * 4, top + 40, { steps: 4 })
    await sleep(120)
    await shot(`${tag}-aim-limit`, [surface])
    await page.mouse.move(c.x + sideways, top + 200, { steps: 4 })
    await sleep(80)
    const stop = record(surface, `${tag}-release`, 60)
    await sleep(150)
    await page.mouse.up()
    await sleep(900)
    await stop()
    await shot(`${tag}-after`, [surface, 'board1080'])
  }

  const quickShots = async (surface: Surface, count: number) => {
    const page = pages[surface]
    const c = await centre(page, '.bow-control')
    const top = c.top + c.h * 0.25
    for (let i = 0; i < count; i++) {
      await page.mouse.move(c.x, top)
      await page.mouse.down()
      await page.mouse.move(c.x + (i % 2 ? 26 : -18) + i * 4, top + 190 + i * 8, { steps: 5 })
      await sleep(180)
      await page.mouse.up()
      await sleep(450)
    }
  }

  const playTank = async (surface: Surface, tag: string) => {
    const page = pages[surface]
    const role = await page.locator('.tank-role--driver').count() ? (await page.locator('.tank-role--gunner').count() ? 'solo' : 'driver') : 'gunner'
    console.log(`  ${surface} is the ${role}`)
    const hold = async (label: string, ms: number, stage: string) => {
      const c = await centre(page, `.tank-btn:has-text("${label}")`)
      await page.mouse.move(c.x, c.y)
      await page.mouse.down()
      await sleep(ms / 2)
      await shot(`${tag}-${role}-${stage}`, [surface, 'board1080'])
      await sleep(ms / 2)
      await page.mouse.up()
    }
    if (await page.locator('.tank-wheel').count()) {
      const c = await centre(page, '.tank-wheel svg')
      const r = Math.min(c.w, c.h) * 0.36
      await page.mouse.move(c.x + r, c.y)
      await page.mouse.down()
      await shot(`${tag}-${role}-wheel-touch`, [surface])
      for (let a = 0; a <= 200; a += 20) await page.mouse.move(c.x + r * Math.cos(a * Math.PI / 180), c.y + r * Math.sin(a * Math.PI / 180))
      await sleep(100)
      await shot(`${tag}-${role}-wheel-turned`, [surface, 'board1080'])
      await page.mouse.up()
    }
    if (role !== 'gunner') await hold('Forward', 1600, 'forward-held')
    if (role !== 'driver') {
      await hold('Gun', 1400, 'gun-held')
      await hold('Cannon', 300, 'cannon-fired')
      await sleep(500)
      await shot(`${tag}-${role}-cannon-reloading`, [surface])
      await hold('Gun', 1800, 'gun-emptying')
      await sleep(300)
      await shot(`${tag}-${role}-gun-reloading`, [surface])
    }
  }

  const tapTug = async (surface: Surface, ms: number, hz: number, shootAs?: string) => {
    const page = pages[surface]
    const c = await centre(page, '.tug-handle')
    const end = performance.now() + ms
    let taps = 0
    while (performance.now() < end) {
      await page.mouse.move(c.x + (taps % 3 - 1) * 12, c.y)
      await page.mouse.down()
      if (shootAs && taps === 4) await shot(`${shootAs}-down`, [surface])
      await page.mouse.up()
      taps++
      await sleep(1000 / hz)
    }
  }

  const live = () => host.state()?.minigame?.phase === 'playing'
  const whilePlaying = async (tag: string, stage: () => Promise<void>) => {
    if (!live()) return console.log(`  ${tag}: the match is over`)
    await stage().catch((e) => {
      if (live()) throw e
      console.log(`  ${tag}: the match ended mid-stage`)
    })
  }
  const playPhone = (surface: Surface, tag: string) => whilePlaying(tag, async () => {
    if (game === 'bow') await drawBow(surface, tag, surface === 'phone390' ? 110 : -90)
    else if (game === 'tank') await playTank(surface, tag)
    else await tapTug(surface, 2500, 7, tag)
  })

  await Promise.all([pages.board1080.goto(`${url}/board`), pages.board720.goto(`${url}/board`), pages.host.goto(`${url}/host`)])
  for (const s of ['board1080', 'board720'] as const) {
    await pages[s].waitForFunction(() => !/Connecting/.test(document.body.innerText))
    await pages[s].mouse.click(40, 40)
  }
  act({ a: 'openLobby' })
  await joinPhone(pages.phone390, 'Rick')
  await joinPhone(pages.phone360, 'Mia')
  await until((s) => s.players.length >= 2)
  const lobby = host.state()!.arrival
  if (lobby) act({ a: 'closeArrival', arrivalId: lobby.id })
  await until((s) => !s.arrival)
  await sleep(500)

  if (night) {
    const bots: Conn[] = []
    for (const name of ['Ada', 'Bo', 'Cy', 'Dee']) bots.push(await connect(url, 'player', name, `arcade-${name.toLowerCase()}`))
    act({ a: 'setAutoplay', on: true, nextSec: 4, buzzSec: 10, reboundSec: 2, introSec: 5 })
    act({ a: 'setSetlist', blocks: [{ game, options: { durationSec: Math.max(10, seconds) }, count: 1 }, { game: 'trivia', options: {}, count: 2, value: 400 }] })
    const intro = await until((s) => s.arrival?.kind === 'introduction')
    const stop = record('board1080', 'night', 150)
    await sleep(1500)
    await shot('intro', [...ALL, 'host'])
    act({ a: 'closeArrival', arrivalId: intro.arrival!.id })
    await until((s) => s.minigame?.phase === 'ready')
    await sleep(900)
    await shot('ready-bar', [...ALL, 'host'])
    await pages.phone390.locator('.minigame-ready__btn').tap()
    await sleep(500)
    await shot('ready-mine', ['phone390', 'board1080'])
    for (const bot of bots.slice(0, 2)) bot.send({ t: 'minigameLobby', change: { do: 'ready', on: true } })
    await sleep(700)
    await shot('ready-some', ['board1080', 'phone360', 'host'])
    for (const bot of bots.slice(2)) bot.send({ t: 'minigameLobby', change: { do: 'ready', on: true } })
    await pages.phone360.locator('.minigame-ready__btn').tap()
    const session = (await until((s) => s.minigame?.phase === 'countdown')).minigame!
    await sleep(600)
    await shot('countdown', ALL)
    await sleep(Math.max(0, session.startsAt! - host.now()) + 300)
    let seq = Date.now()
    const pulling = game === 'tug' ? setInterval(() => {
      bots.forEach((bot, i) => { if (Math.random() < (i < 2 ? 0.75 : 0.45)) bot.send({ t: 'minigameInput', matchId: session.matchId, seq: seq++, input: { kind: 'pull' } }) })
    }, 160) : undefined
    await playPhone('phone390', 'night-play')
    await shot('night-play', ALL)
    await until((s) => s.minigame?.phase === 'results' || !s.minigame, 60000)
    clearInterval(pulling)
    await sleep(1200)
    await shot('night-results', [...ALL, 'host'])
    await until((s) => !s.minigame, 20000)
    await sleep(1200)
    await shot('night-back', [...ALL, 'host'])
    await sleep(3000)
    await shot('night-back-later', ALL)
    await stop()
    for (const bot of bots) bot.close()
  } else {
    const prior = host.state()?.minigame?.matchId
    act({ a: 'prepareMinigame', id: game, options: { durationSec: seconds } })
    await until((s) => s.minigame?.phase === 'ready' && s.minigame.matchId !== prior)
    await sleep(900)
    await shot('ready', [...ALL, 'host'])
    act({ a: 'cancelMinigame' })
    act({ a: 'closeMinigame' })
    await until((s) => !s.minigame, 4000).catch(() => {})

    const sim = spawn('node', [`tools/sim-${game}.ts`, '1', String(seconds), url], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
    simChild = sim
    let simLog = ''
    sim.stdout.on('data', (d) => { simLog += d })
    sim.stderr.on('data', (d) => { simLog += d })
    const simDone = new Promise<void>((done) => sim.on('exit', () => done()))

    const session = (await until((s) => s.minigame?.phase === 'countdown', 30000)).minigame!
    const stop = record('board1080', 'match')
    await sleep(500)
    await shot('countdown', [...ALL, 'host'])
    await sleep(Math.max(0, session.startsAt! - host.now()) + 400)
    await shot('play-first', ALL)
    if (game === 'tank') for (const surface of ['phone390', 'phone360'] as const) {
      const page = pages[surface]
      void page.waitForFunction(() => /Respawning/.test(document.body.innerText), null, { timeout: seconds * 1000 })
        .then(() => Promise.all([
          page.screenshot({ path: join(out, `killed.${surface}.png`) }),
          pages.board1080.screenshot({ path: join(out, `killed.${surface}.board1080.png`) }),
        ]))
        .then(() => console.log(`  killed.${surface}`))
        .catch(() => {})
    }
    await sleep(700)
    await playPhone('phone390', 'play')
    await shot('play-mid', [...ALL, 'host'])

    const late = await open('phone390', 390, 844, true).then(() => pages.phone390)
    pages.phone390 = late
    const lateJoin = joinPhone(late, 'Lou').then(() => sleep(900)).then(() => shot('late-joiner', ['phone390'])).catch((e) => console.log(`  late joiner: ${e.message}`))
    await playPhone('phone360', 'play-small')
    await lateJoin
    if (game === 'bow') await whilePlaying('quick-shots', () => quickShots('phone360', 6))
    if (game === 'tug') await whilePlaying('taps', () => tapTug('phone360', 3000, 6))

    const left = () => session.endsAt! - host.now()
    if (host.state()?.minigame?.phase === 'playing' && left() > 5200) await sleep(left() - 4600)
    if (host.state()?.minigame?.phase === 'playing') await shot('last-5', ['board1080', 'board720', 'phone360'])
    if (host.state()?.minigame?.phase === 'playing' && left() > 900) await sleep(left() - 700)
    if (host.state()?.minigame?.phase === 'playing') await shot('last-1', ['board1080', 'phone360'])
    if (host.state()?.minigame?.phase === 'playing' && game === 'bow') {
      await sleep(Math.max(0, left()) + 250)
      await shot('finishing-arrows', ['board1080', 'phone360'])
    }
    await until((s) => s.minigame?.phase === 'results' || !s.minigame, 30000)
    await sleep(250)
    await shot('results-first', ['board1080', 'phone360'])
    await sleep(1500)
    await shot('results', [...ALL, 'host'])
    await until((s) => !s.minigame, 15000).catch(() => {})
    await sleep(1200)
    await shot('back', [...ALL, 'host'])
    await stop()
    await Promise.race([simDone, sleep(3000)])
    sim.kill('SIGKILL')
    writeFileSync(join(out, 'sim.log'), simLog)
  }

  watch.close()
  host.close()
} finally {
  await browser.close()
  await server.close()
}

console.log(`\n  ${n} captures in ${out}`)
if (errors.length) console.error(`\n  ${errors.length} page errors:\n${[...new Set(errors)].map((e) => `    ${e}`).join('\n')}`)
