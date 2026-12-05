import { execFileSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import type { HostAction, State } from '../../shared/protocol.ts'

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

const dir = mkdtempSync(join(tmpdir(), 'buzzer-desk-'))
const built = !args.includes('--no-build')
if (built) execFileSync('npx', ['vite', 'build', '--outDir', join(dir, 'dist'), '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' })
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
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
const url = `http://127.0.0.1:${server.port}`
const browser = await chromium.launch({ headless: true })
const errors: string[] = []
const failed: string[] = []
const states: Record<string, unknown>[] = []
let n = 0

try {
  const desks: { name: string; page: Page; h: number }[] = []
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
  const tab = async (name: 'play' | 'games' | 'players') => {
    for (const d of desks) await d.page.locator('.host__tab', { hasText: new RegExp(`^${name}$`) }).click()
    await sleep(150)
  }
  const click = async (label: string | RegExp) => {
    await main.getByRole('button', { name: label }).first().click()
    await sleep(350)
  }
  const key = async (k: string) => {
    await main.locator('body').click({ position: { x: 4, y: 4 } })
    await main.keyboard.press(k)
    await sleep(350)
  }

  const shot = async (id: string, caption: string) => {
    const tag = `${String(++n).padStart(2, '0')}-${id}`
    for (const d of desks) {
      await d.page.evaluate(() => window.scrollTo(0, 0))
      await d.page.screenshot({ path: join(out, `${tag}.${d.name}.png`) })
    }
    await main.screenshot({ path: join(out, `${tag}.full.png`), fullPage: true })
    await board.screenshot({ path: join(out, `${tag}.board.png`) })
    const facts = await main.evaluate((fold) => {
      const seen = (el: Element) => (el as HTMLElement).offsetParent !== null
      return {
        pageHeight: document.documentElement.scrollHeight,
        status: [...document.querySelectorAll('[role=status]')].map((el) => el.textContent),
        buttons: [...document.querySelectorAll('button.btn')].filter(seen).map((el) => {
          const r = el.getBoundingClientRect()
          return {
            text: el.textContent,
            major: el.classList.contains('btn--major'),
            primary: el.classList.contains('btn--primary'),
            disabled: (el as HTMLButtonElement).disabled,
            top: Math.round(r.top),
            belowFold: r.bottom > fold,
          }
        }),
      }
    }, desks[0].h)
    const s = host.state()!
    states.push({ tag, caption, phase: s.round.phase, minigame: s.minigame ? `${s.minigame.id}:${s.minigame.phase}` : null, arrival: s.arrival?.kind ?? null, ...facts })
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
  const watch = async (id: string, script: string, simArgs: string[], capMs: number) => {
    const child = spawn('node', [script, ...simArgs], { cwd: ROOT, stdio: 'ignore' })
    const gone = new Promise<void>((done) => child.on('exit', () => done()))
    const t0 = Date.now()
    let last = ''
    let mid = false
    let playingAt = 0
    await tab('play')
    while (Date.now() - t0 < capMs && child.exitCode === null) {
      const phase = host.state()?.minigame?.phase ?? ''
      if (phase && phase !== last) {
        last = phase
        if (phase === 'playing') playingAt = Date.now()
        await sleep(phase === 'playing' ? 1500 : 500)
        await shot(`${id}-${phase}`, `${id}: ${phase}`)
      } else if (phase === 'playing' && !mid && Date.now() - playingAt > 9000) {
        mid = true
        await shot(`${id}-playing-later`, `${id}: playing, 9 s in`)
      }
      await sleep(200)
    }
    if (child.exitCode === null) child.kill('SIGINT')
    await Promise.race([gone, sleep(4000)])
    if (child.exitCode === null) child.kill('SIGKILL')
    await settle()
  }

  await board.goto(`${url}/board`)
  for (const d of desks) {
    await d.page.goto(`${url}/host`)
    await d.page.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  }
  await sleep(600)

  await stage('first', async () => {
    await shot('empty-play', 'First open, nobody joined: Play')
    await key('z')
    await shot('undo-empty', 'Z pressed with no history')
    await tab('games')
    await shot('empty-games', 'First open: Games')
    await tab('players')
    await shot('empty-players', 'First open: Players')
    await tab('play')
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
    await key('Space')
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
    await key('c')
    await sleep(900)
    await key('n')
    await shot('after-next', 'N: next, idle with scores')
    await main.getByRole('button', { name: '+', exact: true }).first().click()
    await main.getByRole('button', { name: '+', exact: true }).first().click()
    await sleep(300)
    await key('z')
    await sleep(400)
    await shot('undo-after-value', 'Value +200 by two clicks, then Z once: one step, back to 100')
    await key('Space')
    await opened()
    await sleep(4000)
    await shot('open-stall', 'Buzzers open 4 s, nobody buzzes')
    await key('n')
  })

  await stage('choice', async () => {
    act({ a: 'arm', kind: 'choice' })
    await opened()
    host.send({ t: 'act', act: 'fragment', data: 'Which planet has the shortest day?' })
    host.send({ t: 'act', act: 'choices', data: ['Mercury', 'Jupiter', 'Saturn', 'Neptune'] })
    host.send({ t: 'act', act: 'closesAt', data: Math.round(host.now()) + 9000 })
    bots.get('Ruth')!.send({ t: 'act', act: 'pick', data: 1 })
    bots.get('Quinn')!.send({ t: 'act', act: 'pick', data: 0 })
    await sleep(1200)
    await shot('choice-picking', 'Choice question: picking, 2 of 5 in')
    act({ a: 'settleChoice', correct: 1 })
    await sleep(1500)
    await shot('choice-reveal', 'Choice question: reveal')
    await key('n')
  })

  await stage('duel', async () => {
    await main.getByRole('button', { name: /Room votes/ }).click()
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
  })

  await stage('players', async () => {
    await tab('players')
    await shot('players', 'Players mid-night')
    await main.getByRole('button', { name: 'Remove' }).nth(2).click()
    await sleep(500)
    await shot('players-removed', 'Remove clicked on Vera: the roster names the removal')
    await key('z')
    await sleep(500)
    await shot('players-z', 'Z pressed on the Players tab: Vera back, lamp lit')
    await main.getByRole('button', { name: 'Remove' }).nth(2).click()
    await sleep(400)
    await main.locator('.host__removed button').click()
    await sleep(500)
    await shot('players-undo-button', 'Vera removed again, then the roster line\'s Undo')
    await main.getByRole('button', { name: 'Remove' }).last().click()
    await sleep(400)
    await tab('play')
    await key('Space')
    await opened()
    press('Bea', 200)
    await sleep(1800)
    await shot('removed-buzz', 'Bea removed, then her phone buzzes')
    await key('n')
    await tab('players')
    await main.locator('label', { hasText: 'Play as teams' }).locator('input').check()
    await click('Add team')
    await click('Add team')
    await shot('players-teams', 'Teams on, two teams added')
    await main.locator('label', { hasText: 'Play as teams' }).locator('input').uncheck()
    await sleep(300)
    await tab('play')
  })

  await stage('read', async () => {
    await tab('games')
    await main.locator('.host__game select').nth(1).selectOption('sample.txt')
    await sleep(1500)
    await shot('pack-chosen', 'Games: pack chosen')
    await tab('play')
    await shot('pack-ready', 'Play: pack chosen, before Read')
    await click(/^Read/)
    await sleep(3000)
    await shot('reading', 'Play: 3 s after Read')
    host.send({ t: 'act', act: 'stopRead' })
    await settle()
  })

  await stage('refused', async () => {
    act({ a: 'prepareMinigame', id: 'ink', options: {} })
    await sleep(600)
    await tab('play')
    await click('Start match')
    await sleep(500)
    await shot('ink-start-refused', 'Phantom Ink: Start match with nobody on a side')
    await settle()
  })

  await stage('bow', async () => {
    await tab('games')
    await shot('games-direct', 'Games, direct play, quiz fold open')
    await main.locator('summary', { hasText: 'Bow' }).click()
    for (const d of desks.slice(1)) await d.page.locator('summary', { hasText: 'Bow' }).click()
    await sleep(300)
    await shot('games-bow-fold', 'Games: Bow fold')
    for (const d of desks.slice(1)) await d.page.locator('.host__tab', { hasText: /^play$/ }).click()
    await click('Open Bow')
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
  await stage('sketch', () => watch('sketch', 'tools/sim-sketch.ts', ['300', url], 45000))
  await stage('ink', () => watch('ink', 'tools/sim-ink.ts', ['700', url], 45000))
  await stage('poker', () => watch('poker', 'tools/sim-poker.ts', ['250', url], 60000))

  await stage('setlist', async () => {
    await tab('games')
    await click('Setlist')
    await shot('setlist-new', 'Games: Setlist chosen, one block')
    await main.locator('.setlist__io select').selectOption('quick-night.json')
    await sleep(700)
    await shot('setlist-loaded', 'Games: quick-night loaded')
    await tab('play')
    await shot('setlist-intro', 'Play: first block introduction')
    await click('Continue')
    await shot('setlist-block1', 'Play: block 1 idle')
    await key('Space')
    await opened()
    press('Milo', 200)
    await locked()
    await key('Space')
    await sleep(900)
    await shot('setlist-block1-award', 'Play: block 1, question 1 awarded')
    await tab('games')
    await shot('setlist-edit-locked', 'Games: setlist while a round is in flight')
    await tab('play')
    await key('n')
    await click('Skip block')
    await sleep(600)
    await shot('setlist-block2-intro', 'Play: after Skip block')
    const intro = host.state()!.arrival
    if (intro) await click('Continue')
    await shot('setlist-upnext', 'Play: block 2 is a minigame')
    await click('Open Tug of war')
    await sleep(600)
    await shot('setlist-tug-ready', 'Play: Tug of war lobby inside the setlist')
    act({ a: 'startMinigame' })
    await until((s) => s.minigame?.phase === 'results', 50000).catch(() => {})
    await sleep(600)
    await shot('setlist-tug-results', 'Play: Tug of war results inside the setlist')
    await click(/^Close Tug/)
    await sleep(700)
    await shot('setlist-block3-intro', 'Play: after closing the minigame')
    if (host.state()!.arrival) await click('Continue')
    await shot('setlist-block3-duel', 'Play: block 3 opens with a duel')
    act({ a: 'cancelDuel' })
    act({ a: 'setlistJump', at: host.state()!.setlist!.blocks.length })
    await sleep(2500)
    await shot('setlist-complete', 'Play: setlist complete, finale on the board')
    await tab('players')
    await shot('night-end', 'Players: end of the night')
    await tab('play')
  })

  for (const conn of bots.values()) conn.close()
  host.close()
} finally {
  await browser.close()
  await server.close()
  rmSync(dir, { recursive: true, force: true })
}

writeFileSync(join(out, 'states.json'), JSON.stringify(states, null, 1))
console.log(`\n  ${n} states in ${out}`)
if (failed.length) console.log(`\n  ${failed.length} stages failed:\n${failed.map((f) => `    ${f}`).join('\n')}`)
if (errors.length) console.log(`\n  page errors:\n${[...new Set(errors)].map((e) => `    ${e}`).join('\n')}`)
process.exit(0)
