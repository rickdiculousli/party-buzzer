import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { connect, type Conn } from '../conn.ts'
import { CAPTURE_MARK, emptiable } from './out.ts'
import type { HostAction, QuestionKind, QuizReactKind, State } from '../../shared/protocol.ts'
import { CHOICE_REVEAL, choiceTimes } from '../../shared/choice.ts'
import { answerAct } from '../../shared/answers.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const only = flag('only')?.split(',')
const out = resolve(flag('out') ?? join(ROOT, '.qa', 'around'))
const [boardW, boardH] = (flag('board') ?? '1920x1080').split('x').map(Number)
const [phoneW, phoneH] = (flag('phone') ?? '390x844').split('x').map(Number)
const STAGES = ['ref', 'dead', 'duel', 'teams', 'react', 'lockout', 'choice', 'closest', 'picture', 'spoken', 'items']

if (args.includes('--help')) {
  console.log(`usage: node tools/qa/around.ts [--out dir] [--only ${STAGES.join(',')}] [--board 1920x1080] [--phone 390x844] [--no-build] [--no-film]`)
  process.exit(0)
}

if (!emptiable(out, ROOT)) {
  console.error(`refusing to empty ${out}: it is outside .qa/ and cache/ and is not an earlier capture of this tool`)
  process.exit(1)
}

const dir = mkdtempSync(join(tmpdir(), 'buzzer-around-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1))
const built = !args.includes('--no-build')
const filming = !args.includes('--no-film')
if (built) execFileSync('npx', ['vite', 'build', '--outDir', join(dir, 'dist'), '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' })
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
writeFileSync(join(out, CAPTURE_MARK), '')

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
const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const errors: string[] = []
let n = 0

try {
  const phoneView = { viewport: { width: phoneW, height: phoneH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
  const board = await (await browser.newContext({ viewport: { width: boardW, height: boardH } })).newPage()
  const rick = await (await browser.newContext({ ...phoneView, permissions: ['microphone'] })).newPage()
  const samCtx = await browser.newContext(phoneView)
  await samCtx.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')) })
  const sam = await samCtx.newPage()
  for (const [name, page] of [['board', board], ['rick', rick], ['sam', sam]] as const) {
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
  }

  const host = await connect(url, 'host')
  const act = (action: HostAction) => host.send({ t: 'host', action })
  const say = (name: string, data?: unknown) => host.send({ t: 'act', act: name, data })
  const until = (pred: (s: State) => boolean, ms = 8000) => host.waitFor(pred, ms)
  const bots = new Map<string, Conn>()
  const idOf = (name: string) => host.state()!.players.find((p) => p.name === name)!.id
  const press = (name: string, offset: number) => {
    const conn = bots.get(name)!
    const { armedAt, attemptId } = host.state()!.round
    const at = Math.max(armedAt + offset, conn.now() + 20)
    void sleep(Math.max(0, at - conn.now())).then(() => conn.send({ t: 'buzz', at, attemptId }))
  }
  const opened = async () => {
    const s = await until((x) => x.round.phase === 'ARMED')
    await sleep(Math.max(0, s.round.armedAt - host.now()) + 80)
  }
  const arm = async (kind?: QuestionKind) => {
    act(kind ? { a: 'arm', kind } : { a: 'arm' })
    await opened()
  }
  const locked = () => until((s) => s.round.phase === 'LOCKED')
  const reopened = async () => {
    await until((s) => s.round.phase === 'ARMED', 12000)
    await sleep(Math.max(0, host.state()!.round.armedAt - host.now()) + 300)
  }
  const next = async () => {
    act({ a: 'next' })
    await sleep(350)
  }
  const buzzer = (p: Page) => p.locator('[data-review-id="phone:buzzer"]')

  const want = (stage: string) => !only || only.includes(stage)
  const id = (stage: string) => `${String(++n).padStart(3, '0')}-${stage}`
  const shot = async (stage: string, pages: { board?: boolean; rick?: boolean; sam?: boolean } = { board: true, rick: true, sam: true }) => {
    const name = id(stage)
    if (pages.board) await board.screenshot({ path: join(out, `${name}.board.png`) })
    if (pages.rick) await rick.screenshot({ path: join(out, `${name}.rick.png`) })
    if (pages.sam) await sam.screenshot({ path: join(out, `${name}.sam.png`) })
    console.log(`  ${name}`)
  }
  const film = async (stage: string, page: Page, ms: number, everyMs = 130) => {
    if (!filming) return void (await sleep(ms))
    const name = id(stage)
    const t0 = performance.now()
    const frames: { t: number; jpg: string }[] = []
    while (performance.now() - t0 < ms) {
      const t = Math.round(performance.now() - t0)
      frames.push({ t, jpg: (await page.screenshot({ type: 'jpeg', quality: 70 })).toString('base64') })
      await sleep(Math.max(0, everyMs - (performance.now() - t0 - t)))
    }
    const phone = page !== board
    const sheet = await browser.newPage({ viewport: { width: 1920, height: 600 } })
    await sheet.setContent(`<body style="margin:0;background:#111;color:#eee;font:13px ui-monospace,monospace">
      <div style="display:grid;grid-template-columns:repeat(${phone ? 8 : 4},1fr);gap:4px;padding:4px">
      ${frames.map((f) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${f.jpg}"><figcaption>t=${f.t}ms</figcaption></figure>`).join('')}
      </div></body>`)
    await sheet.screenshot({ path: join(out, `${name}.${page === board ? 'board' : page === rick ? 'rick' : 'sam'}.film.png`), fullPage: true })
    await sheet.close()
    console.log(`  ${name}  (${frames.length} frames)`)
  }

  await board.goto(`${url}/board`)
  await board.waitForFunction(() => !/Connecting/.test(document.body.innerText))
  await board.mouse.click(boardW / 2, boardH / 2)
  for (const [page, name] of [[rick, 'Rick'], [sam, 'Sam']] as const) {
    await page.goto(url)
    await page.getByPlaceholder('Your name').fill(name)
    await page.getByRole('button', { name: /join/i }).tap()
    await until((s) => s.players.some((p) => p.name === name))
  }
  for (const name of ['Ada', 'Bo', 'Cy', 'Dee', 'Evelyn']) {
    bots.set(name, await connect(url, 'player', name, `around-${name.toLowerCase()}`))
    await sleep(120)
  }
  act({ a: 'setValue', value: 400 })
  await sleep(600)

  if (want('ref')) {
    await arm()
    press('Ada', 300)
    press('Bo', 380)
    await locked()
    await sleep(500)
    await shot('ref-answering')
    const f = film('ref-award', board, 2400)
    act({ a: 'correct' })
    await f
    await shot('ref-award')
    await next()
  }

  if (want('dead')) {
    await arm()
    act({ a: 'timeUp' })
    await sleep(900)
    await shot('dead-armed')
    const armedAnswer = film('dead-armed-answer', board, 2000)
    say('revealAnswer', 'The Treaty of Westphalia, 1648')
    await armedAnswer
    await shot('dead-armed-answer')
    await next()
    await arm()
    say('whole', 'Which peace ended the Thirty Years War?')
    say('fragment', 'Which peace ended')
    await sleep(600)
    say('fragment', 'the Thirty Years War?')
    await sleep(600)
    act({ a: 'timeUp' })
    await sleep(900)
    await shot('dead-read')
    const readAnswer = film('dead-read-answer', board, 2000)
    say('revealAnswer', 'The Treaty of Westphalia, 1648')
    await readAnswer
    await shot('dead-read-answer')
    await next()
  }

  if (want('duel')) {
    act({ a: 'openDuel', rule: 'vote' })
    await until((s) => !!s.duel)
    await sleep(700)
    await shot('duel-open')
    const vote = (voter: string, target: string) => bots.get(voter)!.send({ t: 'act', act: 'duelVote', data: idOf(target) })
    vote('Ada', 'Rick')
    await sleep(300)
    vote('Bo', 'Rick')
    await sleep(300)
    vote('Cy', 'Ada')
    await sleep(300)
    const tap = film('duel-vote-tap', rick, 1100, 90)
    await sleep(200)
    await rick.locator('.nom-btn', { hasText: 'Ada' }).tap()
    await tap
    await sam.locator('.nom-btn', { hasText: 'Bo' }).tap()
    vote('Dee', 'Ada')
    vote('Evelyn', 'Bo')
    await sleep(900)
    await shot('duel-voting')
    await rick.locator('.nom-btn', { hasText: 'Ada' }).tap()
    await sleep(500)
    await shot('duel-vote-taken-back', { board: true, rick: true })
    await rick.locator('.nom-btn', { hasText: 'Ada' }).tap()
    await sleep(500)
    const seat = film('duel-seat', board, 2800)
    await sleep(150)
    act({ a: 'closeDuel', playerIds: [idOf('Rick'), idOf('Ada')] })
    await seat
    await shot('duel-seated')
    await arm()
    await shot('duel-buzzers-open')
    press('Ada', 150)
    await locked()
    await sleep(500)
    await shot('duel-answering')
    const miss = film('duel-miss', board, 1000)
    act({ a: 'wrong', neg: 200 })
    await miss
    await shot('duel-miss')
    await film('duel-rebound-return', board, 2400)
    await reopened()
    await shot('duel-rebound')
    await buzzer(rick).tap()
    await locked()
    await sleep(400)
    const win = film('duel-win', board, 2600)
    act({ a: 'correct' })
    await win
    await shot('duel-result')
    await next()
    await shot('duel-after-next')
    if (!host.state()!.duel?.seated) {
      act({ a: 'openDuel', rule: 'host-pick' })
      await until((s) => !!s.duel)
      await sleep(600)
      await shot('duel-host-pick-open')
      act({ a: 'closeDuel', playerIds: [idOf('Rick'), idOf('Sam')] })
      await sleep(1800)
    }
    await arm()
    await buzzer(sam).tap()
    await locked()
    const cut = film('duel-press-in-dwell', board, 2000)
    await sleep(300)
    act({ a: 'wrong', neg: 0 })
    await reopened()
    await buzzer(rick).tap()
    await locked()
    await cut
    const both = film('duel-both-missed', board, 2800)
    act({ a: 'wrong', neg: 0 })
    await both
    await shot('duel-both-missed')
    const answer = film('duel-both-missed-answer', board, 1600)
    say('revealAnswer', 'Jupiter')
    await answer
    await shot('duel-both-missed-answer')
    await next()
    act({ a: 'cancelDuel' })
    await sleep(300)
    act({ a: 'openDuel', rule: 'volunteer-backoff' })
    await until((s) => !!s.duel)
    await sleep(600)
    await shot('duel-volunteer-open')
    await rick.getByRole('button', { name: 'I’m in' }).tap()
    for (const name of ['Ada', 'Bo']) bots.get(name)!.send({ t: 'act', act: 'duelVolunteer' })
    await sleep(800)
    await shot('duel-volunteer-three-in')
    act({ a: 'cancelDuel' })
    await sleep(400)
    act({ a: 'openDuel', rule: 'vote' })
    await until((s) => !!s.duel)
    for (const [voter, target] of [['Ada', 'Bo'], ['Bo', 'Cy'], ['Cy', 'Dee'], ['Dee', 'Evelyn'], ['Evelyn', 'Ada']]) vote(voter, target)
    await sam.locator('.nom-btn', { hasText: 'Rick' }).tap()
    await rick.locator('.nom-btn', { hasText: 'Sam' }).tap()
    await sleep(900)
    await shot('duel-six-nominees')
    act({ a: 'cancelDuel' })
    await sleep(400)
  }

  if (want('teams')) {
    act({ a: 'setGrouping', grouping: 'teams' })
    await until((s) => s.grouping === 'teams')
    for (const [team, color] of [['Red', 'var(--id-1)'], ['Blue', 'var(--id-4)']]) {
      if (!host.state()!.teams.some((t) => t.name === team)) act({ a: 'addTeam', name: team, color })
      await until((s) => s.teams.some((t) => t.name === team))
    }
    const teamId = (name: string) => host.state()!.teams.find((t) => t.name === name)!.id
    for (const name of ['Rick', 'Ada', 'Bo', 'Cy']) act({ a: 'assign', playerId: idOf(name), teamId: teamId('Red') })
    for (const name of ['Sam', 'Dee', 'Evelyn']) act({ a: 'assign', playerId: idOf(name), teamId: teamId('Blue') })
    await sleep(700)
    await shot('teams-idle')
    act({ a: 'openDuel', rule: 'vote' })
    await until((s) => !!s.duel)
    const vote = (voter: string, target: string) => bots.get(voter)!.send({ t: 'act', act: 'duelVote', data: idOf(target) })
    vote('Ada', 'Rick')
    vote('Bo', 'Rick')
    vote('Dee', 'Sam')
    await sleep(300)
    await rick.locator('.nom-btn', { hasText: 'Ada' }).tap()
    await sleep(800)
    await shot('teams-nominations')
    act({ a: 'closeDuel' })
    await sleep(2200)
    await shot('teams-seated')
    act({ a: 'cancelDuel' })
    await sleep(300)
    await arm()
    press('Ada', 200)
    await locked()
    await sleep(400)
    await shot('teams-answering')
    act({ a: 'wrong', neg: 200 })
    await reopened()
    await shot('teams-lockout')
    press('Dee', Math.max(0, host.now() - host.state()!.round.armedAt) + 100)
    await locked()
    act({ a: 'correct' })
    await sleep(2000)
    await shot('teams-award')
    await next()
    for (const p of host.state()!.players) act({ a: 'assign', playerId: p.id })
    act({ a: 'setGrouping', grouping: 'solo' })
    await until((s) => s.grouping === 'solo')
    await sleep(400)
  }

  if (want('react')) {
    await arm()
    press('Ada', 250)
    await locked()
    await sleep(500)
    await shot('react-row-up')
    const react = (name: string, kind: QuizReactKind) => bots.get(name)!.send({ t: 'react', kind })
    const pills = film('reactions', board, 3400, 170)
    const tap = film('react-tap', rick, 1300, 90)
    await sleep(200)
    await rick.getByRole('button', { name: 'Ooh' }).tap()
    react('Bo', 'tooslow')
    await sleep(150)
    react('Cy', 'noway')
    await sleep(150)
    react('Dee', 'legend')
    await sam.getByRole('button', { name: 'Too slow' }).tap()
    react('Evelyn', 'ooh')
    await tap
    await shot('react-pills')
    await pills
    act({ a: 'correct' })
    await sleep(3300)
    react('Bo', 'legend')
    react('Cy', 'legend')
    await rick.getByRole('button', { name: 'Legend' }).tap()
    await sleep(700)
    await shot('react-on-verdict')
    await next()
  }

  if (want('lockout')) {
    await arm()
    press('Ada', 200)
    await locked()
    act({ a: 'wrong', neg: 200 })
    await reopened()
    await buzzer(sam).tap()
    await locked()
    await sleep(300)
    act({ a: 'wrong', neg: 200 })
    await sleep(900)
    await shot('lockout-miss')
    await reopened()
    await shot('lockout-two-out')
    say('revealAnswer', 'The Pacific Ocean')
    act({ a: 'timeUp' })
    await sleep(1500)
    await shot('lockout-nobody')
    await next()
  }

  if (want('choice')) {
    await arm('choice')
    say('whole', 'Which planet has the shortest day?')
    say('fragment', 'Which planet')
    await sleep(900)
    await shot('choice-listening')
    say('extend', 'Which planet has the shortest day?')
    say('openAnswers', { window: 0, choices: ['Mercury', 'Jupiter', 'Saturn', 'Neptune'] })
    say('closesAt', Math.round(host.now()) + 9000)
    await sleep(900)
    await shot('choice-picking')
    const tap = film('choice-pick-tap', rick, 1200, 90)
    await sleep(200)
    await rick.locator('.player__choice').nth(1).tap()
    await tap
    await sam.locator('.player__choice').nth(0).tap()
    bots.get('Ada')!.send(answerAct(host.state()!.round, 3))
    bots.get('Bo')!.send(answerAct(host.state()!.round, 0))
    bots.get('Cy')!.send(answerAct(host.state()!.round, 3))
    await sleep(700)
    await shot('choice-picked')
    await sleep(Math.max(0, host.state()!.round.closesAt! - host.now() - 3400))
    await film('choice-last-seconds', board, 3900, 240)
    await shot('choice-closed')
    const oneRight = choiceTimes(3, 1)
    const reveal = film('choice-reveal-one-right', board, oneRight.doneAt + 400, 200)
    const mine = film('choice-reveal-phone', rick, oneRight.doneAt + 400, 250)
    act({ a: 'settleAnswers', truth: 1 })
    await Promise.all([reveal, mine])
    await shot('choice-reveal-one-right')
    await next()

    const beats = async (stage: string, correct: number, right: number) => {
      const t = choiceTimes(3, right)
      const t0 = performance.now()
      act({ a: 'settleAnswers', truth: correct })
      for (const [beat, at] of [['falling', t.fallAt[1] + 150], ['travelling', t.headlineAt + CHOICE_REVEAL.travelMs / 2], ['names', t.stampAt + 100]] as const) {
        await sleep(Math.max(0, at - (performance.now() - t0)))
        await shot(`${stage}-${beat}`, { board: true, rick: true })
      }
      await sleep(Math.max(0, t.doneAt + 400 - (performance.now() - t0)))
      await shot(stage)
    }

    await arm('choice')
    say('fragment', 'Which planet has the shortest day?')
    say('openAnswers', { window: 0, choices: ['Mercury', 'Jupiter', 'Saturn', 'Neptune'] })
    say('closesAt', Math.round(host.now()) + 20000)
    await sleep(700)
    for (const name of bots.keys()) bots.get(name)!.send(answerAct(host.state()!.round, 1))
    await rick.locator('.player__choice').nth(1).tap()
    await sam.locator('.player__choice').nth(1).tap()
    await sleep(700)
    await beats('choice-seven-right', 1, 7)
    await next()

    await arm('choice')
    say('fragment', 'Which of these elements is a noble gas?')
    say('openAnswers', { window: 0, choices: ['Nitrogen', 'Chlorine', 'Krypton', 'A very long option that has to wrap onto a second line'] })
    say('closesAt', Math.round(host.now()) + 20000)
    await sleep(700)
    for (const name of bots.keys()) bots.get(name)!.send(answerAct(host.state()!.round, 0))
    await rick.locator('.player__choice').nth(1).tap()
    const allIn = film('choice-all-in', board, 1500)
    await sleep(150)
    await sam.locator('.player__choice').nth(3).tap()
    await allIn
    await shot('choice-all-in')
    await beats('choice-nobody-right', 2, 0)
    await next()
  }

  if (want('closest')) {
    await arm('closest')
    say('fragment', 'How tall is Mount Everest, in metres?')
    await sleep(900)
    await shot('closest-listening')
    say('openAnswers', { window: 0, unit: 'm', closesAt: Math.round(host.now()) + 11000 })
    await sleep(900)
    await shot('closest-guessing')
    const key = (p: Page, k: string) => p.locator('.pad__key', { hasText: new RegExp(`^${k}$`) }).tap()
    for (const k of '8800') await key(rick, k)
    await sleep(200)
    await shot('closest-typed', { rick: true })
    const lock = film('closest-lock-in', rick, 1200, 90)
    await sleep(200)
    await rick.getByRole('button', { name: 'Lock in' }).tap()
    await lock
    for (const k of '9000') await key(sam, k)
    await sam.getByRole('button', { name: 'Lock in' }).tap()
    const guess = (name: string, v: number) => bots.get(name)!.send(answerAct(host.state()!.round, v))
    guess('Ada', 8850)
    guess('Bo', 7200)
    guess('Cy', 10000)
    guess('Dee', 29000)
    await sleep(700)
    await shot('closest-locked')
    await sleep(Math.max(0, host.state()!.round.closesAt! - host.now() + 500))
    await shot('closest-closed')
    const reveal = film('closest-reveal', board, 4200, 210)
    const mine = film('closest-reveal-phone', rick, 4200, 420)
    act({ a: 'settleAnswers', truth: 8849 })
    await Promise.all([reveal, mine])
    await sleep(600)
    await shot('closest-reveal')
    await next()
  }

  if (want('picture')) {
    act({ a: 'setMirror', on: true })
    act({ a: 'setRevealTime', sec: 8 })
    await sleep(300)
    await arm('reveal')
    say('image', '/pack-media/images/camel.svg')
    say('fragment', 'What is this?')
    await film('picture-reveal', board, 8600, 700)
    await shot('picture-whole')
    say('revealAnswer', 'A camel')
    act({ a: 'timeUp' })
    await sleep(1500)
    await shot('picture-nobody')
    await next()

    await arm('reveal')
    say('image', '/pack-media/images/lighthouse.svg')
    say('fragment', 'What is this?')
    await sleep(2200)
    await shot('picture-early')
    press('Ada', 3000)
    await locked()
    await sleep(500)
    await shot('picture-held')
    const miss = film('picture-miss-rebound', board, 5200, 420)
    act({ a: 'wrong', neg: 100 })
    await miss
    await reopened().catch(() => {})
    await shot('picture-rebound')
    await buzzer(rick).tap()
    await locked()
    await sleep(400)
    act({ a: 'correct' })
    await sleep(2000)
    await shot('picture-award')
    await next()
    act({ a: 'setMirror', on: false })
    await sleep(300)
  }

  if (want('spoken')) {
    act({ a: 'setMirror', on: true })
    await sleep(200)
    await arm()
    say('whole', 'This ocean, the largest on Earth, covers about a third of the planet’s surface.')
    say('fragment', 'This ocean,')
    await sleep(700)
    say('fragment', 'the largest on Earth,')
    await sleep(700)
    await shot('read-mid-question')
    await buzzer(rick).tap()
    await locked()
    say('judgeWindow', { until: Math.round(host.now()) + 9000 })
    await sleep(600)
    await shot('talk-ready')
    const dome = rick.locator('[data-review-id="phone:answer"]')
    const box = (await dome.boundingBox())!
    await rick.route('**/spoken?*', (route) => route.fulfill({ json: { ok: true, hit: true, transcript: 'the Pacific Ocean' } }))
    const hold = film('talk-hold', rick, 1500, 110)
    await sleep(200)
    await dome.dispatchEvent('pointerdown', { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true })
    await hold
    await shot('talk-holding', { rick: true })
    await dome.dispatchEvent('pointerup', { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true })
    await sleep(300)
    const typing = film('spoken-right', board, 4200, 260)
    const told = film('spoken-right-phone', sam, 4200, 420)
    say('judgeWindow', undefined)
    say('spoken', { name: 'Rick', transcript: 'the Pacific Ocean', hit: true })
    say('revealAnswer', 'The Pacific Ocean')
    act({ a: 'correct' })
    await Promise.all([typing, told])
    await shot('spoken-award')
    await next()

    await arm()
    say('fragment', 'Who discovered the structure of DNA with Watson and Crick?')
    await buzzer(sam).tap()
    await locked()
    say('judgeWindow', { until: Math.round(host.now()) + 9000 })
    await sleep(600)
    await shot('talk-no-mic')
    const miss = film('spoken-wrong', board, 4600, 280)
    say('judgeWindow', undefined)
    say('spoken', { name: 'Sam', transcript: 'um Marie Curie I think', hit: false })
    act({ a: 'wrong', neg: 200 })
    await miss
    await shot('spoken-miss')
    await reopened().catch(() => {})
    await shot('spoken-rebound')
    act({ a: 'timeUp' })
    await next()
    act({ a: 'setMirror', on: false })
    await sleep(300)
  }

  if (want('items')) {
    act({ a: 'setMode', id: 'quizbowl', options: { itemsEnabled: true }, keepScores: true })
    await until((s) => s.game.id === 'quizbowl')
    await sleep(500)
    await shot('items-none-held')
    await arm()
    await buzzer(rick).tap()
    await locked()
    await sleep(400)
    const grant = film('item-grant-phone', rick, 2600, 170)
    const wall = film('item-grant-board', board, 2600)
    act({ a: 'correct' })
    await Promise.all([grant, wall])
    await shot('item-granted')
    await next()
    const held = server.hub.state.items
    held[idOf('Rick')] = ['freeze', 'steal', 'shield']
    held[idOf('Sam')] = ['freeze', 'freeze']
    act({ a: 'setValue', value: 300 })
    await sleep(700)
    await shot('items-held')
    await rick.locator('.player__items .btn', { hasText: 'Freeze' }).tap()
    await sleep(400)
    await shot('item-pick-target', { rick: true })
    const fire = film('item-freeze-phone', rick, 1300, 90)
    const room = film('item-freeze-board', board, 1800)
    await sleep(200)
    await rick.locator('.player__items .btn', { hasText: 'Sam' }).tap()
    await Promise.all([fire, room])
    await shot('item-freeze-fired')
    await arm()
    await shot('item-frozen-open')
    await buzzer(sam).tap().catch(() => {})
    await sleep(300)
    await shot('item-frozen-press', { sam: true })
    press('Ada', Math.max(0, host.now() - host.state()!.round.armedAt) + 100)
    await locked()
    act({ a: 'wrong', neg: 0 })
    await reopened()
    await shot('item-steal-ready')
    const steal = film('item-steal-phone', rick, 2600, 170)
    const stolen = film('item-steal-board', board, 2600)
    await sleep(200)
    await rick.locator('.player__items .btn', { hasText: 'Steal' }).tap()
    await sleep(500)
    press('Bo', Math.max(0, host.now() - host.state()!.round.armedAt) + 100)
    await Promise.all([steal, stolen])
    await locked()
    await sleep(300)
    await shot('item-steal-locked')
    act({ a: 'correct' })
    await sleep(2000)
    await shot('item-steal-award')
    await next()
    await sam.locator('.player__items .btn', { hasText: 'Freeze' }).tap()
    await sleep(300)
    await sam.locator('.player__items .btn', { hasText: 'Rick' }).tap()
    await sleep(900)
    await shot('item-shield-absorbs')
    await arm()
    await shot('item-shielded-open')
    act({ a: 'timeUp' })
    await next()
    act({ a: 'setMode', id: 'trivia', options: {}, keepScores: true })
    await sleep(300)
  }

  for (const conn of bots.values()) conn.close()
  host.close()
} finally {
  await browser.close()
  await server.close()
}

console.log(`\n  ${n} captures in ${out}`)
if (errors.length) {
  console.error(`\n  ${errors.length} page errors:\n${[...new Set(errors)].map((e) => `    ${e}`).join('\n')}`)
  process.exit(1)
}
