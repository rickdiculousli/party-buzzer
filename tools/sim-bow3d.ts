import { setTimeout as sleep } from 'node:timers/promises'
import { BOW3D_CHARGE_MS } from '../shared/bow3d.ts'
import { link } from '../server/net.ts'
import { connect, reachable, type Conn } from './conn.ts'

const [argMatches, argSeconds, argUrl] = process.argv.slice(2)
const MATCHES = Number(argMatches ?? Infinity)
const SECONDS = Number(argSeconds ?? 40)
const URL = await reachable(argUrl)

type Bot = {
  name: string
  holdMs: number
  pauseMs: number
  conn?: Conn
  seq: number
}

const ROSTER: Omit<Bot, 'seq'>[] = [
  { name: 'Nia', holdMs: 220, pauseMs: 220 },
  { name: 'Owen', holdMs: 420, pauseMs: 260 },
  { name: 'Priya', holdMs: 700, pauseMs: 320 },
  { name: 'Sam', holdMs: 180, pauseMs: 150 },
  { name: 'Tess', holdMs: 520, pauseMs: 280 },
  { name: 'Wes', holdMs: 680, pauseMs: 400 },
]

const log = (s = '') => console.log(s)

async function play(bot: Bot, matchId: string, startsAt: number, endsAt: number, reloadMs: number) {
  const conn = bot.conn!
  await sleep(Math.max(0, startsAt - conn.now()) + Math.random() * 450)
  while (conn.now() + bot.holdMs < endsAt) {
    const lane = Math.floor(Math.random() * 3)
    const hold = Math.round((lane === 0 ? 0.2 : lane === 1 ? 0.55 : 0.92) * BOW3D_CHARGE_MS * (0.88 + Math.random() * 0.2))
    const u = 0.2 + Math.random() * 0.6
    const v = lane === 0 ? 0.52 + Math.random() * 0.16 : lane === 1 ? 0.38 + Math.random() * 0.16 : 0.24 + Math.random() * 0.16
    const steps = Math.max(2, Math.round(hold / 33))
    for (let i = 0; i < steps; i++) {
      conn.send({
        t: 'minigameInput',
        matchId,
        seq: 0,
        input: { kind: 'aim', u: Math.min(0.95, Math.max(0.05, u + (i / steps) * 0.04)), v, holding: true },
      })
      await sleep(hold / steps)
    }
    conn.send({
      t: 'minigameInput',
      matchId,
      seq: bot.seq++,
      input: { kind: 'release', u, v, charge: Math.min(1, hold / BOW3D_CHARGE_MS), at: conn.now() },
    })
    await sleep(reloadMs + bot.pauseMs * (0.6 + Math.random() * 0.8))
  }
}

async function main() {
  log(`\n  Party Buzzer — bow3d self-play against ${link(URL)}`)
  log(`  ${SECONDS}-second matches${MATCHES === Infinity ? '' : `, ${MATCHES} of them`}  ·  Ctrl-C to stop\n`)

  const host = await connect(URL, 'host')
  const bots: Bot[] = []
  for (const spec of ROSTER) {
    const bot: Bot = { ...spec, seq: 1 }
    bot.conn = await connect(URL, 'player', bot.name)
    bots.push(bot)
    await sleep(30)
  }
  log(`  ${bots.length} bots in the room: ${bots.map((b) => b.name).join(', ')}`)

  const cleanup = () => {
    host.send({ t: 'host', action: { a: 'cancelMinigame' } })
    host.send({ t: 'host', action: { a: 'closeMinigame' } })
    for (const bot of bots) host.send({ t: 'host', action: { a: 'kick', playerId: bot.conn!.playerId } })
    log('\n  match closed, bots removed.\n')
    setTimeout(() => process.exit(0), 200)
  }
  process.on('SIGINT', cleanup)

  if (host.state()?.round.phase !== 'IDLE') {
    host.send({ t: 'host', action: { a: 'next' } })
    await host.waitFor((s) => s.round.phase === 'IDLE')
  }
  const names = (id: string) => host.state()?.players.find((p) => p.id === id)?.name ?? '?'

  for (let m = 1; m <= MATCHES; m++) {
    const previous = host.state()?.minigame?.matchId
    if (host.state()?.minigame?.phase === 'playing' || host.state()?.minigame?.phase === 'countdown') {
      host.send({ t: 'host', action: { a: 'cancelMinigame' } })
    }
    host.send({ t: 'host', action: { a: 'prepareMinigame', id: 'bow3d', options: { durationSec: SECONDS } } })
    await host.waitFor((s) => s.minigame?.id === 'bow3d' && s.minigame.phase === 'ready' && s.minigame.matchId !== previous)
    host.send({ t: 'host', action: { a: 'startMinigame' } })
    const live = await host.waitFor((s) => s.minigame?.id === 'bow3d' && (s.minigame.phase === 'countdown' || s.minigame.phase === 'playing'))
    const session = live.minigame!
    log(`  match ${m}: started (${session.participants.length} players)`)
    await Promise.all(bots.map((bot) => play(bot, session.matchId, session.startsAt!, session.endsAt!, session.options.reloadMs ?? 250)))
    const done = await host.waitFor((s) => s.minigame?.matchId === session.matchId && s.minigame.phase === 'results', (SECONDS + 10) * 1000)
    const rows = (done.minigame?.results ?? []).map((r) => `${names(r.playerId)} ${r.points} (${r.shots})`).join(' · ')
    log(`  match ${m}: ${rows}`)
    await sleep(3_000)
  }
  cleanup()
}

main().catch((err) => { console.error(err); process.exit(1) })
