import { execFileSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page, type WebSocketRoute } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import type { HostAction, State } from '../../shared/protocol.ts'
import { ASLEEP_MS } from '../../client/hostKeys.ts'
import { CAPTURE_MARK, emptiable } from './out.ts'
import { answerAct } from '../../shared/answers.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const only = flag('only')?.split(',')
const out = resolve(flag('out') ?? join(ROOT, '.qa', 'desk'))
const sizes = (flag('sizes') ?? '1280x800,1440x900').split(',').map((s) => s.split('x').map(Number))

if (args.includes('--help')) {
  console.log('usage: node tools/qa/desk.ts [--out dir] [--only stage,stage] [--sizes 1280x800,1440x900] [--no-build]')
  process.exit(0)
}

if (!emptiable(out, ROOT)) {
  console.error(`refusing to empty ${out}: it is outside .qa/ and cache/ and is not an earlier capture of this tool`)
  process.exit(1)
}

const dir = mkdtempSync(join(tmpdir(), 'buzzer-desk-'))
const built = !args.includes('--no-build')
const closers: (() => Promise<unknown>)[] = []
const errors: string[] = []
const failed: string[] = []
const states: Record<string, unknown>[] = []
const unfit = new Set<string>()
let n = 0

type Desk = { name: string; page: Page; h: number }

try {
  if (built) execFileSync('npx', ['vite', 'build', '--outDir', join(dir, 'dist'), '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' })
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, CAPTURE_MARK), '')
  cpSync(join(ROOT, 'setlists'), join(dir, 'setlists'), { recursive: true })
  process.env.INK_SAMPLE = '1'

  const server = await startServer({
    port: 0,
    tls: false,
    transcribe: null,
    distDir: built ? join(dir, 'dist') : undefined,
    statePath: join(dir, 'state.json'),
    setlistDir: join(dir, 'setlists'),
    nightsDir: join(dir, 'nights'),
  })
  closers.push(() => server.close())
  const url = `http://127.0.0.1:${server.port}`
  const browser = await chromium.launch({ headless: true })
  closers.push(() => browser.close())
  const desks: Desk[] = []
  for (const [w, h] of sizes) {
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage()
    page.on('pageerror', (e) => errors.push(`host ${w}: ${e.message}`))
    desks.push({ name: `${w}x${h}`, page, h })
  }
  const main = desks[0].page
  const board = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()

  const host = await connect(url, 'host')
  const act = (action: HostAction) => host.send({ t: 'host', action })
  const until = (pred: (s: State) => boolean, ms = 8000) => host.waitFor(pred, ms)
  const bots = new Map<string, Conn>()
  const join_ = async (...names: string[]) => {
    for (const name of names) {
      bots.set(name, await connect(url, 'player', name, `desk-${name.toLowerCase()}`))
      await sleep(120)
    }
  }
  const press = (name: string, offset: number) => {
    const conn = bots.get(name)!
    const { armedAt, attemptId } = host.state()!.round
    const at = armedAt + offset
    void sleep(Math.max(0, at - conn.now())).then(() => conn.send({ t: 'buzz', at, attemptId }))
  }
  const opened = async () => {
    const s = await until((x) => x.round.phase === 'ARMED')
    await sleep(Math.max(0, s.round.armedAt - host.now()) + 80)
  }
  const locked = () => until((s) => s.round.phase === 'LOCKED')
  const click = async (label: string | RegExp) => {
    await main.getByRole('button', { name: label }).first().click()
    await sleep(350)
  }
  const tap = async (page: Page, k: string) => {
    if (k === 'Space' || k === 'n') await sleep(ASLEEP_MS + 50)
    await page.locator('body').click({ position: { x: 4, y: 4 } })
    await page.keyboard.press(k)
  }
  const key = async (k: string) => {
    await tap(main, k)
    await sleep(350)
  }
  const drawer = async (want: 'Games' | 'Players' | null) => {
    for (const d of desks) {
      const open = await d.page.locator('[data-desk=drawer]').getAttribute('aria-label', { timeout: 300 }).catch(() => null)
      if (open === want) continue
      await tap(d.page, want === 'Games' ? 'g' : want === 'Players' ? 'l' : 'Escape')
    }
    await sleep(200)
  }

  const factsOf = (page: Page) => page.evaluate(() => {
    const seen = (el: Element) => (el as HTMLElement).offsetParent !== null
    const text = (sel: string) => document.querySelector(sel)?.textContent?.trim() || null
    const slab = document.querySelector('[data-desk=slab]')
    return {
      scrolls: document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth,
      clipped: [...document.querySelectorAll('[data-desk]')]
        .filter((el) => getComputedStyle(el).overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 1)
        .map((el) => (el as HTMLElement).dataset.desk),
      drawerScrolls: [...document.querySelectorAll('.desk-drawer__body')].some((el) => el.scrollHeight > el.clientHeight + 1),
      lamp: text('[data-desk=lamp]'),
      band: text('[data-desk=band] .desk-band__label'),
      eyebrow: text('[data-desk=now] .eyebrow'),
      headline: text('[data-desk=now] h1'),
      go: slab?.textContent ?? null,
      asleep: !!slab?.classList.contains('is-asleep'),
      plate: text('[data-desk=plate]'),
      then: text('[data-desk=then]'),
      status: [...document.querySelectorAll('[role=status]')].map((el) => el.textContent),
      drawer: document.querySelector('[data-desk=drawer]')?.getAttribute('aria-label') ?? null,
      room: [...document.querySelectorAll('[data-desk=room] li')].map((li) => {
        const tag = li.querySelector('.desk-tag')
        return [li.querySelector('.row__label')?.textContent, tag?.textContent, tag?.className.replace('desk-tag ', '')].filter(Boolean).join(' · ')
      }),
      buttons: [...document.querySelectorAll('button')].filter(seen).map((el) => {
        const r = el.getBoundingClientRect()
        return {
          text: el.textContent,
          primary: el.classList.contains('btn--primary'),
          disabled: (el as HTMLButtonElement).disabled,
          top: Math.round(r.top),
          outside: (r.bottom > innerHeight || r.right > innerWidth) && !el.closest('.desk-drawer__body, .desk-room__rows'),
        }
      }),
    }
  })

  const shot = async (id: string, caption: string, on: Desk[] = desks, awake = true) => {
    if (awake) await on[0].page.waitForSelector('[data-desk=slab].is-asleep', { state: 'detached', timeout: ASLEEP_MS + 400 }).catch(() => {})
    await Promise.all(on.map((d) => d.page.mouse.move(2, 2)))
    const tag = `${String(++n).padStart(2, '0')}-${id}`
    const [[first, ...rest]] = await Promise.all([
      Promise.all(on.map((d) => factsOf(d.page))),
      ...on.map((d) => d.page.screenshot({ path: join(out, `${tag}.${d.name}.png`) })),
    ])
    await on[0].page.screenshot({ path: join(out, `${tag}.full.png`), fullPage: true })
    await board.screenshot({ path: join(out, `${tag}.board.png`) })
    const fit = Object.fromEntries(on.map((d, i) => {
      const f = i === 0 ? first : rest[i - 1]
      if (f.scrolls || f.clipped.length || f.buttons.some((b) => b.outside)) unfit.add(`${tag} ${d.name}`)
      return [d.name, { scrolls: f.scrolls, clipped: f.clipped, drawerScrolls: f.drawerScrolls, outside: f.buttons.filter((b) => b.outside).map((b) => b.text) }]
    }))
    const s = host.state()!
    states.push({ tag, caption, phase: s.round.phase, minigame: s.minigame ? `${s.minigame.id}:${s.minigame.phase}` : null, arrival: s.arrival?.kind ?? null, fit, ...first })
    console.log(`  ${tag}  ${caption}`)
  }

  const stage = async (name: string, run: () => Promise<void>) => {
    if (only && !only.includes(name)) return
    console.log(`\n${name}`)
    try {
      await run()
    } catch (e) {
      failed.push(`${name}: ${(e as Error).message.split('\n')[0]}`)
      console.log(`  FAILED ${(e as Error).message.split('\n')[0]}`)
    }
  }
  const settle = async () => {
    act({ a: 'cancelMinigame' })
    act({ a: 'closeMinigame' })
    act({ a: 'cancelDuel' })
    act({ a: 'next' })
    await sleep(200)
    const s = host.state()!
    if (s.arrival) act({ a: 'closeArrival', arrivalId: s.arrival.id })
    await sleep(300)
  }
  const watch = async (id: string, script: string, simArgs: string[], capMs: number, laterMs = 9000) => {
    const child = spawn('node', [script, ...simArgs], { cwd: ROOT, stdio: 'ignore' })
    const gone = new Promise<void>((done) => child.on('exit', () => done()))
    const t0 = Date.now()
    let last = ''
    let mid = false
    let playingAt = 0
    try {
      await drawer(null)
      while (Date.now() - t0 < capMs && child.exitCode === null) {
        const phase = host.state()?.minigame?.phase ?? ''
        if (phase && phase !== last) {
          last = phase
          if (phase === 'playing') playingAt = Date.now()
          await sleep(phase === 'playing' ? 1500 : 500)
          await shot(`${id}-${phase}`, `${id}: ${phase}`)
        } else if (phase === 'playing' && !mid && Date.now() - playingAt > laterMs) {
          mid = true
          await shot(`${id}-playing-later`, `${id}: playing, ${laterMs / 1000} s in`)
        }
        await sleep(200)
      }
    } finally {
      if (child.exitCode === null) child.kill('SIGINT')
      await Promise.race([gone, sleep(4000)])
      if (child.exitCode === null) child.kill('SIGKILL')
      await settle()
    }
  }

  await board.goto(`${url}/board`)
  for (const d of desks) {
    await d.page.goto(`${url}/host`)
    await d.page.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  }
  await sleep(600)

  await stage('first', async () => {
    await shot('empty-play', 'First open, nobody joined: no panel open')
    await key('z')
    await shot('undo-empty', 'Z pressed with no history')
    await drawer('Games')
    await shot('empty-games', 'First open: Games drawer')
    await drawer('Players')
    await shot('empty-players', 'First open: Players drawer')
    await drawer(null)
    await click('Open lobby')
    await shot('lobby-empty', 'Lobby open, nobody joined')
    await join_('Ruth', 'Quinn', 'Vera', 'Milo', 'Bea')
    const lobbyId = host.state()!.arrival!.id
    for (const name of ['Ruth', 'Vera']) bots.get(name)!.send({ t: 'practiceBuzz', lobbyId })
    await sleep(500)
    await shot('lobby-joined', 'Lobby, five joined, two tested')
    await click('Close lobby')
    await shot('idle', 'Idle, five players, direct play')
  })

  await stage('round', async () => {
    await key('Space')
    await shot('arming', 'Space pressed: arm delay')
    await opened()
    await shot('open', 'Buzzers open, nobody in')
    press('Quinn', 300)
    press('Ruth', 340)
    press('Milo', 520)
    await sleep(450)
    await shot('collecting', 'Buzzes arriving')
    await locked()
    await sleep(300)
    await shot('locked', 'Locked: Quinn to judge')
    await tap(main, 'Space')
    await main.waitForSelector('[data-desk=slab].is-asleep', { timeout: ASLEEP_MS }).catch(() => {})
    await shot('asleep-verdict', 'Space: correct awarded, the slab asleep for 0.6 s', desks, false)
    await sleep(900)
    await shot('correct', 'Space: correct awarded, Undo names it')
    await key('z')
    await sleep(500)
    await shot('undo-correct', 'Z after the award')
    await key('w')
    await sleep(700)
    await shot('wrong-hold', 'W: wrong, miss held')
    await opened().catch(() => {})
    await sleep(2600)
    await shot('rebound-open', 'Rebound open')
    press('Bea', Math.max(0, host.now() - host.state()!.round.armedAt) + 80)
    await locked()
    await sleep(300)
    await shot('rebound-locked', 'Rebound: Bea to judge')
    await drawer('Players')
    await shot('drawer-floor', 'L pressed while Bea has the floor: Players drawer over the desk')
    await drawer(null)
    await key('c')
    await sleep(900)
    await key('n')
    await shot('after-next', 'N: next, idle with scores')
    await main.getByRole('button', { name: 'Raise the value' }).click()
    await main.getByRole('button', { name: 'Raise the value' }).click()
    await sleep(300)
    await key('z')
    await sleep(400)
    await shot('undo-after-value', 'Value +200 by two clicks, then Z once: one step, back to 100')
    await key('Space')
    await opened()
    await sleep(4000)
    await shot('open-stall', 'Buzzers open 4 s, nobody buzzes')
    await sleep(Math.max(0, host.state()!.round.armedAt + 10_000 - host.now()))
    await Promise.all(desks.map((d) => d.page.waitForSelector('[data-desk=slab]', { timeout: 4000 })))
    await shot('stalled', 'Buzzers open 10 s, nobody buzzes: Time up is the go')
    await key('Space')
    await sleep(400)
    await shot('stalled-time-up', 'Space on a stalled room: time up, Next question is the go')
  })

  await stage('choice', async () => {
    act({ a: 'arm', kind: 'choice' })
    await opened()
    host.send({ t: 'act', act: 'fragment', data: 'Which planet has the shortest day?' })
    host.send({ t: 'act', act: 'openAnswers', data: { window: 0, choices: ['Mercury', 'Jupiter', 'Saturn', 'Neptune'] } })
    host.send({ t: 'act', act: 'closesAt', data: Math.round(host.now()) + 9000 })
    bots.get('Ruth')!.send(answerAct(host.state()!.round, 1))
    bots.get('Quinn')!.send(answerAct(host.state()!.round, 0))
    await sleep(1200)
    await shot('choice-picking', 'Choice question: picking, 2 of 5 in')
    act({ a: 'settleAnswers', truth: 1 })
    await sleep(1500)
    await shot('choice-reveal', 'Choice question: reveal')
    await key('n')
  })

  await stage('duel', async () => {
    await main.locator('select.desk-also__menu').selectOption({ label: 'Room votes — most voted go' })
    await sleep(500)
    await shot('duel-open', 'Duel opened from the desk (Room votes)')
    await key('Space')
    await shot('duel-space-nominating', 'Space pressed while the duel has no pair')
    const id = (name: string) => bots.get(name)!.playerId
    bots.get('Vera')!.send({ t: 'act', act: 'duelVote', data: id('Quinn') })
    bots.get('Milo')!.send({ t: 'act', act: 'duelVote', data: id('Quinn') })
    bots.get('Bea')!.send({ t: 'act', act: 'duelVote', data: id('Ruth') })
    bots.get('Quinn')!.send({ t: 'act', act: 'duelVote', data: id('Ruth') })
    await sleep(700)
    await shot('duel-votes', 'Duel: votes in')
    await click('Seat them')
    await sleep(700)
    await shot('duel-seated', 'Duel: pair seated')
    await key('Space')
    await opened()
    press('Quinn', 200)
    await locked()
    await sleep(300)
    await shot('duel-locked', 'Duel: Quinn to judge')
    await key('w')
    await opened().catch(() => {})
    await sleep(2600)
    press('Ruth', Math.max(0, host.now() - host.state()!.round.armedAt) + 80)
    await locked().catch(() => {})
    await sleep(300)
    await key('w')
    await sleep(2800)
    await shot('duel-dead', 'Duel: both missed')
    await settle()
    await main.locator('select.desk-also__menu').selectOption({ label: 'Volunteers, random draw' })
    await sleep(500)
    for (const d of desks) await d.page.getByRole('button', { name: 'Draw two' }).click({ force: true })
    await shot('duel-draw-refused', 'Draw two clicked with no volunteers: the line under the slab says why')
    await click('Cancel duel')
    await sleep(300)
  })

  await stage('players', async () => {
    await drawer('Players')
    await shot('players', 'Players mid-night')
    await main.getByRole('button', { name: 'Remove' }).nth(2).click()
    await sleep(500)
    await shot('players-removed', 'Remove clicked on Vera: the roster names the removal')
    await key('z')
    await sleep(500)
    await shot('players-z', 'Z pressed with Players open: Vera back, lamp lit')
    await main.getByRole('button', { name: 'Remove' }).nth(2).click()
    await sleep(400)
    await main.locator('.host__removed button').click()
    await sleep(500)
    await shot('players-undo-button', 'Vera removed again, then the roster line\'s Undo')
    await main.getByRole('button', { name: 'Remove' }).last().click()
    await sleep(400)
    await drawer(null)
    await key('Space')
    await opened()
    press('Bea', 200)
    await sleep(1800)
    await shot('removed-buzz', 'Bea removed, then her phone buzzes')
    await key('n')
    await drawer('Players')
    await main.locator('label', { hasText: 'Play as teams' }).locator('input').check()
    await click('Add team')
    await click('Add team')
    await shot('players-teams', 'Teams on, two teams added')
    const night = host.state()!
    night.players.forEach((p, i) => i < 3 && act({ a: 'assign', playerId: p.id, teamId: night.teams[i % 2].id }))
    await drawer(null)
    await sleep(400)
    await shot('teams-room', 'A team night: the room list in blocks, one player on no team')
    host.state()!.players.forEach((p) => act({ a: 'assign', playerId: p.id }))
    await drawer('Players')
    await main.locator('label', { hasText: 'Play as teams' }).locator('input').uncheck()
    await sleep(300)
    await drawer(null)
  })

  await stage('read', async () => {
    await settle()
    await drawer('Games')
    await main.locator('.host__game select').nth(1).selectOption('sample.txt')
    await sleep(1500)
    await shot('pack-chosen', 'Games: pack chosen')
    await drawer(null)
    await shot('pack-ready', 'Pack chosen, before Read')
    await key('Space')
    await sleep(3000)
    await shot('reading', '3 s after Read')
    host.send({ t: 'act', act: 'stopRead' })
    await settle()
  })

  await stage('refused', async () => {
    act({ a: 'prepareMinigame', id: 'ink', options: {} })
    await sleep(600)
    await drawer(null)
    await sleep(500)
    await shot('ink-start-refused', 'Phantom Ink: Start match dimmed with nobody on a side, the reason under it')
    await settle()
  })

  await stage('bow', async () => {
    await drawer('Games')
    await shot('games-direct', 'Games, direct play, quiz fold open')
    for (const d of desks) await d.page.locator('summary', { hasText: 'Bow' }).click()
    await sleep(300)
    await shot('games-bow-fold', 'Games: Bow fold')
    await click('Open Bow')
    await drawer(null)
    await sleep(600)
    await shot('bow-ready-none', 'Bow lobby: nobody ready')
    for (const conn of bots.values()) conn.send({ t: 'minigameLobby', change: { do: 'ready', on: true } })
    await sleep(600)
    await shot('bow-ready-all', 'Bow lobby: all ready')
    act({ a: 'cancelMinigame' })
    act({ a: 'closeMinigame' })
    await sleep(400)
    await watch('bow', 'tools/sim-bow.ts', ['1', '12', url], 40000)
  })

  await stage('tug', () => watch('tug', 'tools/sim-tug.ts', ['1', '12', url], 40000))
  await stage('tank', () => watch('tank', 'tools/sim-tank.ts', ['1', '14', url], 45000))
  await stage('sketch', () => watch('sketch', 'tools/sim-sketch.ts', ['300', url], 45000, 13000))
  await stage('ink', async () => {
    const sides = (async () => {
      for (let i = 0; i < 100 && host.state()?.minigame?.id !== 'ink'; i++) await sleep(100)
      await sleep(300)
      ;[...bots.values()].forEach((conn, i) => conn.send({ t: 'minigameLobby', change: { do: 'join', team: i % 2 ? 'moon' : 'sun' } }))
    })()
    await watch('ink', 'tools/sim-ink.ts', ['700', url], 45000)
    await sides
  })
  await stage('poker', () => watch('poker', 'tools/sim-poker.ts', ['250', url], 60000))

  await stage('seam', async () => {
    try {
      act({ a: 'setSetlist', blocks: [{ game: 'trivia', options: {}, count: 1 }, { game: 'tug', options: {}, count: 1 }] })
      await sleep(400)
      if (host.state()!.arrival) await key('Space')
      await key('a')
      await opened()
      press('Milo', 200)
      await locked()
      await key('Space')
      await sleep(900)
      await key('n')
      await until((s) => !!s.scoresBeat)
      await sleep(500)
      await shot('seam-scores', 'The scores beat after block 1, with the next block waiting')
      await sleep(7000)
      await shot('seam-title', 'Block 2 is a match: its title card is up, the match not opened')
      act({ a: 'setAutoplay', ...host.state()!.autoplay, on: true })
      await sleep(300)
      await key('Space')
      await sleep(600)
      await shot('seam-match-by-hand', 'Autoplay is on and the host opened the match by hand')
      await key('Space')
      await until((s) => s.minigame?.phase === 'playing')
      await sleep(800)
      await shot('seam-tug-level', 'Tug of war running with nobody pulling: the rope is level')
    } finally {
      act({ a: 'cancelMinigame' })
      act({ a: 'closeMinigame' })
      act({ a: 'setAutoplay', ...host.state()!.autoplay, on: false })
      act({ a: 'clearSetlist' })
      await settle()
    }
  })

  await stage('setlist', async () => {
    await drawer('Games')
    await click('Setlist')
    await shot('setlist-new', 'Games: Setlist chosen, one block')
    await main.locator('.setlist__io select').selectOption('quick-night.json')
    await sleep(700)
    await shot('setlist-loaded', 'Games: quick-night loaded')
    await drawer(null)
    await shot('setlist-intro', 'First block introduction')
    await key('Space')
    await shot('setlist-block1', 'Block 1 idle')
    await key('a')
    await opened()
    press('Milo', 200)
    await locked()
    await key('Space')
    await sleep(900)
    await shot('setlist-block1-award', 'Block 1, question 1 awarded')
    await drawer('Games')
    await shot('setlist-edit-locked', 'Games: setlist while a round is in flight')
    await drawer(null)
    await key('n')
    await click('Skip block')
    await sleep(600)
    await shot('setlist-block2-intro', 'After Skip block')
    if (host.state()!.arrival) await key('Space')
    await shot('setlist-upnext', 'Block 2 is a minigame')
    await key('Space')
    await sleep(600)
    await shot('setlist-tug-ready', 'Tug of war lobby inside the setlist')
    act({ a: 'startMinigame' })
    await until((s) => s.minigame?.phase === 'results', 50000).catch(() => {})
    await sleep(600)
    await shot('setlist-tug-results', 'Tug of war results inside the setlist')
    await key('Space')
    await sleep(700)
    await shot('setlist-block3-intro', 'After closing the minigame')
    if (host.state()!.arrival) await key('Space')
    await shot('setlist-block3-duel', 'Block 3 opens with a duel')
    act({ a: 'cancelDuel' })
    act({ a: 'setlistJump', at: host.state()!.setlist!.blocks.length })
    await sleep(2500)
    await shot('setlist-complete', 'Setlist complete, finale on the board')
    await drawer('Players')
    await shot('night-end', 'Players: end of the night')
    await drawer(null)
    await Promise.all(desks.map((d) => d.page.waitForFunction(() => /Good night/.test(document.body.innerText), undefined, { timeout: 90000 })))
    await shot('night-over', 'The podium is done: Keep playing, Replay finale or New night')
  })

  await stage('below', async () => {
    const { players, scores } = host.state()!
    try {
      for (const p of players) act({ a: 'setScore', key: p.id, score: p.name === 'Milo' ? -100 : 0 })
      await sleep(400)
      await shot('below-zero', 'Every score at or below zero: one penalty and no places')
    } finally {
      for (const p of players) act({ a: 'setScore', key: p.id, score: scores[p.id] ?? 0 })
      await sleep(300)
    }
  })

  await stage('offline', async () => {
    let cut = false
    const sockets: WebSocketRoute[] = []
    const lost: Desk[] = []
    for (const d of desks) {
      const page = await (await browser.newContext({ viewport: d.page.viewportSize()! })).newPage()
      page.on('pageerror', (e) => errors.push(`offline host ${d.name}: ${e.message}`))
      await page.routeWebSocket(/\/ws$/, (ws) => {
        if (cut) return ws.close()
        ws.connectToServer()
        sockets.push(ws)
      })
      await page.goto(`${url}/host`)
      await page.waitForFunction(() => !/Connecting/.test(document.body.innerText))
      lost.push({ ...d, page })
    }
    cut = true
    for (const ws of sockets) await ws.close()
    await lost[0].page.waitForSelector('.desk.is-offline', { timeout: 5000 })
    await sleep(3200)
    await shot('offline', 'Desk offline: the server dropped 3 s ago', lost)
    for (const d of lost) await d.page.context().close()
  })

  for (const conn of bots.values()) conn.close()
  host.close()
} finally {
  for (const close of closers.reverse()) await close()
  rmSync(dir, { recursive: true, force: true })
}

writeFileSync(join(out, 'states.json'), JSON.stringify(states, null, 1))
console.log(`\n  ${n} states in ${out}`)
if (unfit.size) console.log(`\n  ${unfit.size} shots scroll, clip or push a button off screen (see "fit" in states.json):\n${[...unfit].map((u) => `    ${u}`).join('\n')}`)
if (failed.length) console.log(`\n  ${failed.length} stages failed:\n${failed.map((f) => `    ${f}`).join('\n')}`)
if (errors.length) console.log(`\n  page errors:\n${[...new Set(errors)].map((e) => `    ${e}`).join('\n')}`)
process.exit(0)
