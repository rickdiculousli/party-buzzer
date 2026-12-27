import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { startServer } from '../../server/index.ts'
import { answerAct, type AnswerValue } from '../../shared/answers.ts'
import { nameSayAct } from '../../shared/name.ts'
import { decodeOrder, encodeOrder } from '../../shared/order.ts'
import { encodePin } from '../../shared/pin.ts'
import type { State } from '../../shared/protocol.ts'
import { connect, type Conn } from '../conn.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const NAMES = ['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Fen']

type Scene = {
  pack?: string
  drive?: { tool: string; args: string[]; env?: Record<string, string> }
  answers?: (s: State) => [string, number, AnswerValue][]
  says?: string[]
  buzzSec?: number
  leadMs?: number
  forMs: number
  from?: 'settled' | 'window' | 'results'
}

const NAMED = ['Texas', 'Ohio', 'Maine', 'Utah', 'Iowa', 'Nevada', 'Oregon', 'Florida', 'Texas', 'Alaska', 'Kansas', 'Idaho', 'Georgia', 'Vermont', 'Hawaii', 'Montana', 'Arizona', 'Virginia', 'Indiana', 'New York', 'Colorado', 'Delaware', 'Michigan', 'Illinois']
const PLANETS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']
const swapped = (code: number, a: number, b: number) => {
  const stamps = [...decodeOrder(code)!]
  const i = stamps.indexOf(a), j = stamps.indexOf(b)
  stamps[i] = b
  stamps[j] = a
  return encodeOrder(stamps)
}

export const SCENES: Record<string, Scene> = {
  choice: { pack: 'V: 300\nC: Mars | Venus | Saturn | Jupiter\nWhich planet has the most known moons?\nA: Saturn\n', from: 'window', forMs: 29500, answers: () => [['Ada', 4200, 2], ['Bo', 7400, 3], ['Cy', 9100, 0], ['Di', 12600, 2], ['Fen', 16400, 2]] },
  closest: { pack: 'V: 200\nK: closest\nU: steps\nHow many steps are in the Eiffel Tower to the top?\nA: 1665\n', from: 'window', forMs: 24500, answers: () => [['Ada', 4900, 1700], ['Bo', 6300, 1200], ['Cy', 9700, 1500], ['Di', 11200, 2100], ['Ed', 13600, 1650], ['Fen', 15400, 900]] },
  order: { pack: 'V: 200\nK: order\nOldest first\nO: Nintendo = 1889\nO: Betty White = 1922\nO: Sliced bread = 1928\nO: Chocolate chip cookies = 1938\n', from: 'window', forMs: 28500 },
  link: { pack: 'V: 200\nK: link\nCrow | Eagles | Swift | Queen | Prince\nA: Music acts | musicians | singers | bands | artists\n', from: 'window', forMs: 40000, answers: () => [['Bo', 4500, 'birds'], ['Di', 14500, 'bands'], ['Ada', 23500, 'singers'], ['Ed', 31500, 'royalty'], ['Cy', 32200, 'music acts'], ['Fen', 33000, 'artists']] },
  name: { pack: '@name.txt', from: 'window', forMs: 50500, says: NAMED },
  'choice-none': { pack: 'V: 300\nC: Mars | Venus | Saturn | Jupiter\nWhich planet has the most known moons?\nA: Saturn\n', from: 'window', forMs: 19500, answers: () => [['Ada', 4200, 0], ['Bo', 5400, 3], ['Cy', 7100, 0], ['Di', 8600, 3], ['Ed', 10400, 1], ['Fen', 12400, 1]] },
  'closest-none': { pack: 'V: 200\nK: closest\nU: steps\nHow many steps are in the Eiffel Tower to the top?\nA: 1665\n', from: 'window', forMs: 33000 },
  'order-none': { pack: 'V: 200\nK: order\nOldest first\nO: Nintendo = 1889\nO: Betty White = 1922\nO: Sliced bread = 1928\nO: Chocolate chip cookies = 1938\n', from: 'window', forMs: 26000 },
  'link-none': { pack: 'V: 200\nK: link\nCrow | Eagles | Swift | Queen | Prince\nA: Music acts | musicians | singers | bands | artists\n', forMs: 6500, leadMs: 4200, answers: () => NAMES.map((who, i): [string, number, AnswerValue] => [who, 2000 + i * 400, 'birds']) },
  'name-full': { pack: `V: 200\nK: name\nName a planet in the Solar System.\n${PLANETS.map((p) => `A: ${p}\n`).join('')}`, forMs: 4500, leadMs: 4500, says: PLANETS },
  'name-none': { pack: `V: 200\nK: name\nName a planet in the Solar System.\n${PLANETS.map((p) => `A: ${p}\n`).join('')}`, from: 'window', forMs: 55000 },
  'order-near': { pack: 'V: 200\nK: order\nOldest first\nO: Nintendo = 1889\nO: Betty White = 1922\nO: Sliced bread = 1928\nO: Chocolate chip cookies = 1938\n', from: 'window', forMs: 26000 },
  'name-few': { pack: `V: 200\nK: name\nName a planet in the Solar System.\n${PLANETS.map((p) => `A: ${p}\n`).join('')}`, forMs: 4500, leadMs: 4500, says: PLANETS.slice(0, 6) },
  'buzz-late': { pack: 'V: 200\nWhat is the capital of Australia?\nA: Canberra\n', from: 'window', forMs: 11000, buzzSec: 6 },
  'pin-none': { pack: 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n', forMs: 6500, leadMs: 5000 },
  pin: { pack: 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n', forMs: 8000, leadMs: 1200, answers: () => [['Ada', 900, encodePin(17.4, -2.4)], ['Bo', 1300, encodePin(-25, 134)], ['Cy', 1700, encodePin(12.6, -8)], ['Di', 2200, encodePin(15, 2)], ['Ed', 2600, encodePin(40.4, -3.7)], ['Fen', 3100, encodePin(9, 7)]] },
  'pin-one': { pack: 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n', forMs: 8000, leadMs: 1200, answers: () => [['Ada', 900, encodePin(17.4, -2.4)]] },
  countdown: { pack: 'V: 200\nK: pin\nWhere is Timbuktu?\nA: 16.7666, -3.0026 | Timbuktu, Mali\n', from: 'window', forMs: 26500, answers: () => [['Ada', 5200, encodePin(17.4, -2.4)], ['Bo', 9300, encodePin(-25, 134)], ['Cy', 13700, encodePin(12.6, -8)], ['Di', 17200, encodePin(15, 2)]] },
  reveal: { pack: 'V: 200\nK: reveal\nI: images/penguin.jpg\nWhat is this?\nA: Penguin\n', from: 'window', forMs: 12000 },
  duel: { drive: { tool: 'tools/probe.ts', args: ['join:Bo,Cy,Dee,Eve,Fen,Gus', 'wait:1500', 'duel:vote', 'wait:1500', 'vote:Cy=Bo,Dee=Bo', 'wait:900', 'vote:Gus=Fen', 'wait:900', 'vote:Eve=Fen', 'wait:1200', 'seat', 'wait:3000', 'arm', 'buzz:Fen@700', 'wait:2500', 'correct', 'wait:3500'] }, forMs: 19000 },
  ink: { drive: { tool: 'tools/sim-ink.ts', args: ['1100'], env: { INK_SAMPLE: '1' } }, forMs: 170000 },
  poker: { drive: { tool: 'tools/sim-poker.ts', args: ['120'] }, from: 'results', leadMs: 4500, forMs: 5500 },
  sketch: { drive: { tool: 'tools/sim-sketch.ts', args: ['700'] }, forMs: 110000 },
}

const STAMP = { bits: 24, px: 8 }

const stampClock = ({ bits, px }: typeof STAMP) => {
  const strip = document.createElement('canvas')
  strip.width = bits * px
  strip.height = px
  strip.style.cssText = `position:fixed;left:0;bottom:0;width:${bits * px}px;height:${px}px;z-index:2147483647;pointer-events:none`
  const ctx = strip.getContext('2d')!
  const tick = () => {
    if (!strip.isConnected && document.body) document.body.append(strip)
    const now = Date.now() % 2 ** bits
    for (let i = 0; i < bits; i++) {
      ctx.fillStyle = Math.floor(now / 2 ** i) % 2 ? '#fff' : '#000'
      ctx.fillRect(i * px, 0, px, px)
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

function readStamps(dir: string, frames: { t: number; file: string }[]): void {
  const { bits, px } = STAMP
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', 'frames/%05d.jpg', '-vf', `crop=${bits * px}:${px}:0:ih-${px},scale=${bits}:1:flags=area,format=gray`, '-f', 'rawvideo', '-'], { cwd: dir, maxBuffer: 1 << 28 }).stdout
  if (raw.length !== frames.length * bits) throw new Error(`read ${raw.length / bits} stamps from ${frames.length} frames`)
  const span = 2 ** bits
  for (const [i, f] of frames.entries()) {
    let stamp = 0
    for (let b = 0; b < bits; b++) if (raw[i * bits + b]! > 127) stamp += 2 ** b
    const late = (((f.t - stamp) % span) + span) % span
    if (late < 2000) f.t -= late
    if (i > 0) f.t = Math.max(f.t, frames[i - 1]!.t)
  }
}

type Log = { at: number; what: string; detail?: unknown }

async function film(name: string, out: string): Promise<void> {
  const scene = SCENES[name]
  if (!scene) throw new Error(`no scene ${name}; have ${Object.keys(SCENES).join(', ')}`)
  const dir = join(out, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'frames'), { recursive: true })
  const temp = mkdtempSync(join(tmpdir(), 'foley-film-'))
  Object.assign(process.env, scene.drive?.env)
  const packs = join(temp, 'packs')
  mkdirSync(packs)
  if (scene.pack && !scene.pack.startsWith('@')) {
    writeFileSync(join(packs, 'film.txt'), scene.pack)
    symlinkSync(join(ROOT, 'packs/images'), join(packs, 'images'))
  }
  const own = scene.pack && !scene.pack.startsWith('@')
  const server = await startServer({ port: 0, tls: false, transcribe: null, distDir: join(ROOT, 'dist'), statePath: join(temp, 'state.json'), setlistDir: join(temp, 'setlists'), nightsDir: join(temp, 'nights'), ...(own && { packDir: packs }) })
  const url = `http://127.0.0.1:${server.port}`
  const browser = await chromium.launch({ headless: true })
  const log: Log[] = []
  const bots = new Map<string, Conn>()
  let child: ReturnType<typeof spawn> | undefined
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
    page.on('pageerror', (e) => log.push({ at: Date.now(), what: 'error', detail: e.message }))
    await page.exposeFunction('heardCue', (c: { at: number }) => log.push({ at: c.at, what: 'cue', detail: c }))
    await page.addInitScript(() => addEventListener('cue', (e) => (window as unknown as { heardCue(c: object): void }).heardCue({ ...(e as CustomEvent).detail, at: Date.now() })))
    await page.addInitScript(stampClock, STAMP)
    await page.goto(`${url}/board`)
    await page.waitForFunction(() => !/Connecting/.test(document.body.innerText))
    await page.mouse.click(640, 360)
    const host = await connect(url, 'host')
    const cdp = await page.context().newCDPSession(page)
    const frames: { t: number; file: string }[] = []
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = `frames/${String(frames.length).padStart(5, '0')}.jpg`
      writeFileSync(join(dir, file), Buffer.from(data, 'base64'))
      frames.push({ t: (metadata.timestamp ?? Date.now() / 1000) * 1000, file })
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    const roll = () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 })
    let start = Date.now()
    let zero = start
    if (scene.pack) {
      for (const n of NAMES) bots.set(n, await connect(url, 'player', n))
      await host.waitFor((s) => s.players.length >= NAMES.length)
      const pack = own ? 'film.txt' : scene.pack.slice(1)
      host.send({ t: 'act', act: 'selectPack', data: pack })
      await host.waitFor((s) => s.reading?.pack === pack, 15000)
      if (scene.buzzSec) host.send({ t: 'host', action: { a: 'setAutoplay', on: true, nextSec: 15, buzzSec: scene.buzzSec, reboundSec: 2, introSec: 5 } })
      host.send({ t: 'act', act: 'read' })
      await roll()
      const s = await host.waitFor((q) => q.round.window !== undefined || q.round.phase === 'ARMED', 40000)
      const opened = Date.now()
      log.push({ at: opened, what: 'window' })
      if (name.startsWith('order')) {
        const dealt = await host.waitFor((q) => !!q.round.ordering, 20000)
        const by = ['Nintendo', 'Betty White', 'Sliced bread', 'Chocolate chip cookies']
        const right = encodeOrder(dealt.round.ordering!.items.map((i) => by.indexOf(i) + 1))
        const none = encodeOrder([...decodeOrder(right)!].map((stamp) => 5 - stamp))
        scene.answers = name === 'order-none' ? () => NAMES.map((who, i): [string, number, AnswerValue] => [who, 8000 + i * 900, none]) : name === 'order-near' ? () => [['Ada', 6900, swapped(right, 1, 2)], ['Bo', 8500, swapped(right, 1, 2)], ['Cy', 10000, swapped(right, 1, 4)], ['Di', 11500, swapped(right, 2, 3)], ['Ed', 12500, none], ['Fen', 13500, swapped(right, 3, 4)]] : () => [['Ada', 6900, right], ['Bo', 8500, swapped(right, 1, 2)], ['Cy', 10000, swapped(right, 1, 4)], ['Di', 12500, right], ['Ed', 14000, swapped(right, 2, 3)], ['Fen', 15500, swapped(right, 3, 4)]]
      }
      for (const [who, ms, value] of scene.answers?.(s) ?? []) void sleep(ms).then(() => {
        bots.get(who)!.send(answerAct(bots.get(who)!.state()?.round, value))
        log.push({ at: Date.now(), what: 'answer', detail: { who, value } })
      })
      scene.says?.forEach((text, i) => void sleep(1500 + i * 1500 + (i * 7919 % 5) * 130).then(() => {
        const bot = bots.get(NAMES[[0, 1, 0, 2, 0, 1][i % 6]!])!
        bot.send(nameSayAct(bot.state()?.round, i + 1, text))
        log.push({ at: Date.now(), what: 'say', detail: text })
      }))
      zero = opened
      if (scene.from !== 'window') {
        const done = await host.waitFor((q) => q.round.truth !== undefined && q.round.settledAt !== undefined, 60000)
        zero = Date.now()
        log.push({ at: zero, what: 'settled', detail: { settledAt: done.round.settledAt } })
      }
      start = zero - (scene.leadMs ?? 0)
      await sleep(scene.forMs)
    } else if (scene.drive) {
      await roll()
      start = zero = Date.now()
      child = spawn(process.execPath, [scene.drive.tool, ...scene.drive.args, ...(scene.drive.tool.includes('probe') ? [] : [url])], { cwd: ROOT, env: { ...process.env, URL: url }, stdio: ['ignore', 'pipe', 'pipe'] })
      for (const pipe of [child.stdout!, child.stderr!]) pipe.on('data', (d) => log.push({ at: Date.now(), what: 'drive', detail: String(d).trim() }))
      if (scene.from === 'results') {
        await host.waitFor((q) => q.minigame?.phase === 'results', 600_000)
        zero = Date.now()
        start = zero - (scene.leadMs ?? 0)
      }
      await sleep(scene.forMs)
    }
    await cdp.send('Page.stopScreencast')
    const end = Date.now()
    readStamps(dir, frames)
    const kept = frames.filter((f, i) => f.t <= end && (frames[i + 1]?.t ?? end) >= start)
    const list = kept.flatMap((f, i) => [`file '${f.file}'`, `duration ${(((kept[i + 1]?.t ?? end) - Math.max(f.t, start)) / 1000).toFixed(4)}`])
    writeFileSync(join(dir, 'frames.txt'), `${list.join('\n')}\n`)
    writeFileSync(join(dir, 'events.json'), JSON.stringify({ zeroMs: Math.round(zero - start), lengthMs: end - start, events: log.filter((e) => e.at >= start - 50).map((e) => ({ ...e, at: Math.round(e.at - start) })) }, null, 1))
    await new Promise<void>((ok, no) => spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-i', 'frames.txt', '-vf', `crop=iw:ih-${STAMP.px}:0:0`, '-r', '60', '-c:v', 'libx264', '-crf', '20', '-preset', 'fast', '-pix_fmt', 'yuv420p', 'silent.mp4'], { cwd: dir, stdio: 'inherit' }).on('exit', (c) => (c ? no(new Error(`ffmpeg ${c}`)) : ok())))
    rmSync(join(dir, 'frames'), { recursive: true })
    console.log(`${name}: ${kept.length} frames over ${((end - start) / 1000).toFixed(1)} s -> ${join(dir, 'silent.mp4')}`)
  } finally {
    child?.kill('SIGINT')
    for (const b of bots.values()) b.close()
    await browser.close()
    await server.close()
    process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
  }
}

const [out, ...names] = process.argv.slice(2)
if (!out) {
  console.log(`usage: node tools/foley/film.ts <out dir> [scene ...]\nscenes: ${Object.keys(SCENES).join(' ')}`)
  process.exit(1)
}
for (const name of names.length ? names : Object.keys(SCENES)) await film(name, out)
process.exit(0)
