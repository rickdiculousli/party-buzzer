import test from 'node:test'
import assert from 'node:assert/strict'
import { newState } from '../state.ts'
import { MinigameRuntime } from './runtime.ts'
import { MINIGAMES } from './registry.ts'
import type { MinigameInputAck, HostAction, MinigameFrame } from '../../shared/protocol.ts'
import type { MinigameDefinition } from './definition.ts'

function rig() {
  let now = 1_000
  const state = newState()
  state.players = [
    { id: 'ada', name: 'Ada', hue: 1, connected: true },
    { id: 'bo', name: 'Bo', hue: 1, connected: true },
  ]
  const changes: string[] = []
  const frames: MinigameFrame[] = []
  const boardFrames: MinigameFrame[] = []
  const acks: MinigameInputAck[] = []
  const completions: unknown[] = []
  const runtime = new MinigameRuntime(state, {
    now: () => now,
    onState: (cause) => changes.push(cause),
    onFrame: (boardDue) => {
      const frame = runtime.frameFor('board')
      if (frame) frames.push(frame)
      if (frame && boardDue) boardFrames.push(frame)
    },
    onAck: (_playerId, ack) => acks.push(ack),
    onComplete: (matchId, results) => completions.push({ matchId, results }),
  })
  return {
    state, runtime, changes, frames, boardFrames, acks, completions,
    setNow(value: number) { now = value },
    advance(ms: number) { now += ms; runtime.pump() },
  }
}

test('prepare and start create one synchronized bow match for connected players', () => {
  const r = rig()
  assert.deepEqual(r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: { durationSec: 10, seed: 7 } }), { status: 'applied' })
  assert.equal(r.state.minigame?.phase, 'ready')
  assert.deepEqual(r.runtime.host({ a: 'startMinigame' }), { status: 'applied' })
  assert.equal(r.state.minigame?.phase, 'countdown')
  assert.deepEqual(r.state.minigame?.participants, ['ada', 'bo'])
  assert.equal(r.state.minigame?.startsAt, 4_000)
  assert.equal(r.state.minigame?.endsAt, 14_000)
})

test('countdown publishes frames so every surface can advance its clock', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: {} })
  r.runtime.host({ a: 'startMinigame' })
  r.advance(60)
  assert.equal(r.frames.length, 1)
  assert.equal(r.state.minigame?.phase, 'countdown')
})

test('playing publishes a fresh frame on every 16ms runtime pump', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: {} })
  r.runtime.host({ a: 'startMinigame' })
  r.setNow(r.state.minigame!.startsAt!)
  r.runtime.pump()
  const before = r.frames.length
  r.advance(16)
  r.advance(16)
  assert.equal(r.frames.length, before + 2)
})

test('an accepted release fires once on the next legal fixed step', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: { durationSec: 10, seed: 7 } })
  r.runtime.host({ a: 'startMinigame' })
  r.setNow(r.state.minigame!.startsAt!)
  r.runtime.pump()
  assert.equal(r.state.minigame?.phase, 'playing')

  r.runtime.input('ada', { t: 'minigameInput', matchId: r.state.minigame!.matchId, seq: 1, input: { kind: 'aim', angle: 0, tension: 1 } })
  r.runtime.input('ada', { t: 'minigameInput', matchId: r.state.minigame!.matchId, seq: 2, input: { kind: 'release', at: r.state.minigame!.startsAt! } })
  assert.equal(r.acks.length, 0)
  r.advance(17)
  assert.deepEqual(r.acks, [{ matchId: r.state.minigame!.matchId, seq: 2, status: 'accepted' }])
  const board = r.runtime.frameFor('board')
  assert.equal(board?.role, 'board')
  if (board?.role === 'board' && board.id === 'bow') assert.equal(board.arrows.length, 1)

  r.runtime.input('ada', { t: 'minigameInput', matchId: r.state.minigame!.matchId, seq: 2, input: { kind: 'release', at: r.state.minigame!.startsAt! } })
  r.advance(17)
  const again = r.runtime.frameFor('board')
  if (again?.role === 'board' && again.id === 'bow') assert.equal(again.arrows.length, 1)
  assert.equal(r.acks.length, 2, 'a retry receives the remembered disposition')
})

test('dropped catch-up time keeps projected reload aligned with server acceptance', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: { reloadMs: 700 } })
  r.runtime.host({ a: 'startMinigame' })
  r.setNow(r.state.minigame!.startsAt!)
  r.runtime.pump()
  const matchId = r.state.minigame!.matchId
  r.runtime.input('ada', { t: 'minigameInput', matchId, seq: 1, input: { kind: 'release', at: r.state.minigame!.startsAt! } })
  r.advance(17)
  r.advance(1_000)
  const player = r.runtime.frameFor('player', 'ada')
  assert.equal(player?.role, 'player')
  if (player?.role === 'player' && player.id === 'bow') assert.ok(player.player.reloadUntilMs > player.serverTime)
})

test('frames are role-specific and a late joiner spectates', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: {} })
  r.runtime.host({ a: 'startMinigame' })
  r.state.players.push({ id: 'cy', name: 'Cy', hue: 1, connected: true })
  const board = r.runtime.frameFor('board')
  const ada = r.runtime.frameFor('player', 'ada')
  const cy = r.runtime.frameFor('player', 'cy')
  assert.equal(board?.role, 'board')
  assert.equal(ada?.role, 'player')
  assert.equal(cy?.role, 'spectator')
  if (ada?.role === 'player' && ada.id === 'bow') assert.equal('arrows' in ada, false)
})

test('deadline completes once after landing grace', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: { durationSec: 5 } })
  r.runtime.host({ a: 'startMinigame' })
  r.setNow(r.state.minigame!.endsAt! + 2_999)
  r.runtime.pump()
  assert.equal(r.completions.length, 0)
  r.advance(1)
  assert.equal(r.completions.length, 1)
  r.advance(1_000)
  assert.equal(r.completions.length, 1)
})

test('cancel clears transient play without awarding', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: {} })
  r.runtime.host({ a: 'startMinigame' })
  const first = r.state.minigame!.matchId
  const seed = r.state.minigame!.options.seed
  assert.deepEqual(r.runtime.host({ a: 'cancelMinigame' }), { status: 'applied' })
  assert.equal(r.state.minigame?.phase, 'ready')
  assert.notEqual(r.state.minigame?.matchId, first)
  assert.notEqual(r.state.minigame?.options.seed, seed, 'a replay deals from a fresh seed, so crews and seats are not repeated')
  assert.equal(r.completions.length, 0)
})

test('prepare refuses a minigame the registry does not know', () => {
  const r = rig()
  assert.deepEqual(
    r.runtime.host({ a: 'prepareMinigame', id: 'nope' as 'bow', options: {} }),
    { status: 'refused', reason: 'unknown-mode' },
  )
  assert.equal(r.state.minigame, undefined)
})

test('a tank match forms crews, runs inputs, sends cover once, and credits both crew members', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'tank', options: { durationSec: 5, seed: 3 } })
  r.runtime.host({ a: 'startMinigame' })
  const session = r.state.minigame!
  assert.equal(session.crews?.length, 1)
  const { driver, gunner } = session.crews![0]
  assert.deepEqual([driver, gunner].sort(), ['ada', 'bo'])

  r.advance(60)
  r.advance(60)
  const [first, second] = r.frames
  assert.ok(first.role === 'board' && first.id === 'tank' && first.cover?.length === 160 * 90)
  assert.ok(second.role === 'board' && second.id === 'tank' && second.cover === undefined)

  r.setNow(session.startsAt!)
  r.runtime.pump()
  const turn = { kind: 'turn', rate: 1 } as const
  r.runtime.input(gunner, { t: 'minigameInput', matchId: session.matchId, seq: 1, input: turn })
  r.runtime.input(gunner, { t: 'minigameInput', matchId: session.matchId, seq: 2, input: { kind: 'trigger', weapon: 'cannon', down: true, at: session.startsAt! } })
  r.advance(17)
  assert.deepEqual(r.acks.at(-1), { matchId: session.matchId, seq: 2, status: 'accepted' })
  const mine = r.runtime.frameFor('player', gunner)
  assert.ok(mine?.role === 'player' && mine.id === 'tank')
  if (mine?.role === 'player' && mine.id === 'tank') {
    assert.ok(mine.tank.turret > 0)
    assert.equal(mine.tank.cannon.clip, 0)
    assert.ok(mine.tank.cannon.reloadUntil > mine.serverTime)
  }

  r.setNow(session.endsAt! + 3_000)
  r.runtime.pump()
  const { results } = r.completions[0] as { results: { playerId: string }[] }
  assert.deepEqual(results.map((result) => result.playerId).sort(), ['ada', 'bo'])
})

type Toy = { tick: number; done: boolean; lobby: unknown }

function withToy(run: (toy: MinigameDefinition<Toy>) => void, refusal: 'ink-cards' | null = null) {
  const toy: MinigameDefinition<Toy> = {
    stepMs: 50,
    untimed: true,
    prepare: () => refusal,
    startable: (lobby, connected) => connected.every((id) => lobby.teams[id]) ? null : 'unpicked',
    create: (_seed, _participants, _options, lobby) => ({ world: { tick: 0, done: false, lobby } }),
    finished: (world) => world.done,
    classify: (input) => (input as { kind?: string })?.kind === 'finish' ? 'discrete' : null,
    apply: (world) => { world.done = true; return { status: 'accepted' } },
    step: (world) => { world.tick++ },
    tick: (world) => world.tick,
    boardFrame: () => ({}),
    playerFrame: () => ({}),
    results: () => [{ playerId: 'ada', points: 1, shots: 0 }],
    touchAudience: (_world, playerId, target) => ({ players: [playerId], board: target.startsWith('row:') }),
  }
  const registry = MINIGAMES as Record<string, MinigameDefinition<any>>
  registry.toy = toy
  try { run(toy) } finally { delete registry.toy }
}

const prepareToy = (r: ReturnType<typeof rig>) =>
  r.runtime.host({ a: 'prepareMinigame', id: 'toy' as never, options: {} })

test('prepare refuses with the definition reason and creates an empty lobby otherwise', () => {
  withToy(() => {
    const r = rig()
    assert.deepEqual(prepareToy(r), { status: 'refused', reason: 'ink-cards' })
    assert.equal(r.state.minigame, undefined)
  }, 'ink-cards')
  withToy(() => {
    const r = rig()
    assert.deepEqual(prepareToy(r), { status: 'applied' })
    assert.deepEqual(r.state.minigame?.lobby, { teams: {}, volunteers: [], ready: [] })
  })
})

test('lobby changes apply only while ready and start checks the lobby', () => {
  withToy(() => {
    const r = rig()
    prepareToy(r)
    assert.deepEqual(r.runtime.host({ a: 'startMinigame' }), { status: 'refused', reason: 'unpicked' })
    assert.equal(r.runtime.lobby('ada', { do: 'join', team: 'sun' }), true)
    assert.equal(r.runtime.lobby('bo', { do: 'join', team: 'moon' }), true)
    assert.equal(r.runtime.lobby('nobody', { do: 'join', team: 'moon' }), false)
    assert.deepEqual(r.runtime.host({ a: 'startMinigame' }), { status: 'applied' })
    assert.equal(r.runtime.lobby('ada', { do: 'leave' }), false)
    assert.equal(r.state.minigame?.endsAt, undefined)
  })
})

test('an untimed match runs past any duration and completes when finished', () => {
  withToy(() => {
    const r = rig()
    prepareToy(r)
    r.runtime.lobby('ada', { do: 'join', team: 'sun' })
    r.runtime.lobby('bo', { do: 'join', team: 'moon' })
    r.runtime.host({ a: 'startMinigame' })
    r.setNow(r.state.minigame!.startsAt!)
    r.runtime.pump()
    r.advance(600_000)
    assert.equal(r.completions.length, 0)
    const matchId = r.state.minigame!.matchId
    r.runtime.input('ada', { t: 'minigameInput', matchId, seq: 1, input: { kind: 'finish', at: r.state.minigame!.startsAt! } as never })
    r.advance(60)
    assert.equal(r.completions.length, 1)
  })
})

test('the board gets the finishing frame even between its regular frames', () => {
  withToy((toy) => {
    toy.boardFrameEveryTicks = 1_000
    toy.boardFrame = (world) => ({ done: world.done })
    const r = rig()
    prepareToy(r)
    r.runtime.lobby('ada', { do: 'join', team: 'sun' })
    r.runtime.lobby('bo', { do: 'join', team: 'moon' })
    r.runtime.host({ a: 'startMinigame' })
    r.setNow(r.state.minigame!.startsAt!)
    r.runtime.pump()
    r.advance(100)
    const { matchId, startsAt } = r.state.minigame!
    r.runtime.input('ada', { t: 'minigameInput', matchId, seq: 1, input: { kind: 'finish', at: startsAt! } as never })
    r.advance(60)
    assert.equal(r.completions.length, 1)
    assert.equal((r.boardFrames.at(-1) as unknown as { done: boolean }).done, true)
  })
})

test('the board gets the last frame of a match the clock ends', () => {
  withToy((toy) => {
    delete toy.untimed
    toy.boardFrameEveryTicks = 1_000_000
    toy.boardFrame = () => ({})
    const r = rig()
    prepareToy(r)
    r.runtime.lobby('ada', { do: 'join', team: 'sun' })
    r.runtime.lobby('bo', { do: 'join', team: 'moon' })
    r.runtime.host({ a: 'startMinigame' })
    r.setNow(r.state.minigame!.startsAt!)
    r.runtime.pump()
    const before = r.boardFrames.length
    r.setNow(r.state.minigame!.endsAt! + 10_000)
    r.runtime.pump()
    assert.equal(r.completions.length, 1)
    assert.equal(r.boardFrames.length, before + 1)
  })
})

test('touches reach the audience the definition names, only while playing', () => {
  withToy(() => {
    const r = rig()
    prepareToy(r)
    const touch = (target: string) => ({ t: 'minigameTouch' as const, matchId: r.state.minigame!.matchId, target, x: 0.5, y: 0.5 })
    assert.equal(r.runtime.touch('ada', touch('row:sun:0')), null)
    r.runtime.lobby('ada', { do: 'join', team: 'sun' })
    r.runtime.lobby('bo', { do: 'join', team: 'moon' })
    r.runtime.host({ a: 'startMinigame' })
    r.setNow(r.state.minigame!.startsAt!)
    r.runtime.pump()
    assert.deepEqual(r.runtime.touch('ada', touch('row:sun:0')), { players: ['ada'], board: true })
    assert.equal(r.runtime.touch('ada', { ...touch('card:1'), x: 2 }), null)
    assert.equal(r.runtime.touch('ada', { ...touch('card:1'), matchId: 'old' }), null)
  })
})

test('cancel keeps the lobby and close removes it', () => {
  withToy(() => {
    const r = rig()
    prepareToy(r)
    r.runtime.lobby('ada', { do: 'join', team: 'sun' })
    r.runtime.lobby('bo', { do: 'join', team: 'moon' })
    r.runtime.host({ a: 'startMinigame' })
    r.runtime.host({ a: 'cancelMinigame' })
    assert.deepEqual(r.state.minigame?.lobby?.teams, { ada: 'sun', bo: 'moon' })
    r.runtime.host({ a: 'closeMinigame' })
    assert.equal(r.state.minigame, undefined)
  })
})

const _actions: HostAction[] = [
  { a: 'prepareMinigame', id: 'bow', options: {} },
  { a: 'startMinigame' },
  { a: 'cancelMinigame' },
  { a: 'closeMinigame' },
]
void _actions

test('a checkpointing minigame is saved as it plays, kept by cancel, resumed by start and dropped by results', () => {
  withToy((toy) => {
    const resumed: unknown[] = []
    const seen: string[][] = []
    delete toy.startable
    Object.assign(toy, {
      checkpoint: (world: Toy) => ({ version: Math.floor(world.tick / 10), label: `tick ${world.tick}`, data: world.tick }),
      resume: (data: unknown) => {
        resumed.push(data)
        return { world: { tick: data as number, done: false, lobby: null }, participants: ['ada', 'bo', 'cy'] }
      },
      presence: (_world: Toy, connected: string[]) => { seen.push(connected) },
    })
    const r = rig()
    r.state.players[1].connected = false
    prepareToy(r)
    r.runtime.host({ a: 'startMinigame' })
    r.advance(3_000)
    for (let i = 0; i < 4; i++) r.advance(150)
    assert.equal(r.state.minigame?.checkpoint?.version, 1)
    assert.ok(r.changes.includes('minigame:checkpoint'))
    assert.deepEqual(seen.at(-1), ['ada'])
    const saved = r.state.minigame!.checkpoint!
    r.runtime.host({ a: 'cancelMinigame' })
    assert.deepEqual(r.state.minigame?.checkpoint, saved)
    r.runtime.host({ a: 'startMinigame' })
    assert.deepEqual(resumed, [saved.data])
    assert.deepEqual(r.state.minigame?.participants, ['ada', 'bo', 'cy'])
    r.advance(3_000)
    r.runtime.input('ada', { t: 'minigameInput', matchId: r.state.minigame!.matchId, seq: 1, input: { kind: 'finish', at: 0 } as never })
    r.advance(100)
    const done = r.completions[0] as { matchId: string; results: [] }
    r.runtime.finish(done.matchId, done.results)
    assert.equal(r.state.minigame?.checkpoint, undefined)
  })
})

test('prepare starts fresh, without an earlier checkpoint', () => {
  withToy((toy) => {
    delete toy.startable
    Object.assign(toy, { checkpoint: (world: Toy) => ({ version: world.tick, label: 'x', data: 1 }) })
    const r = rig()
    prepareToy(r)
    r.runtime.host({ a: 'startMinigame' })
    r.advance(3_100)
    r.runtime.host({ a: 'cancelMinigame' })
    assert.ok(r.state.minigame?.checkpoint)
    prepareToy(r)
    assert.equal(r.state.minigame?.checkpoint, undefined)
  })
})


function pokerRig() {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'poker', options: { shotSec: 30 } })
  r.runtime.host({ a: 'startMinigame' })
  r.advance(3_000)
  for (let i = 0; i < 200 && r.runtime.frameFor('board')?.id === 'poker'; i++) {
    const frame = r.runtime.frameFor('board')
    if (frame?.id === 'poker' && frame.role === 'board' && frame.actor) break
    r.advance(50)
  }
  return r
}

test('poker stays quiet while a player thinks; actions and presence publish', () => {
  const r = pokerRig()
  const frame = r.runtime.frameFor('board')
  assert.ok(frame?.id === 'poker' && frame.role === 'board' && frame.actor)
  const before = r.frames.length
  for (let i = 0; i < 60; i++) r.advance(16)
  assert.equal(r.frames.length, before)
  r.runtime.input(frame.actor, { t: 'minigameInput', matchId: frame.matchId, seq: 1, input: { kind: 'raise', to: -1, at: 0 } })
  r.advance(50)
  assert.equal(r.acks.at(-1)?.status, 'refused')
  assert.equal(r.frames.length, before, 'a refused action does not publish')
  r.runtime.input(frame.actor, { t: 'minigameInput', matchId: frame.matchId, seq: 2, input: { kind: 'call', at: 0 } })
  r.advance(50)
  assert.equal(r.acks.at(-1)?.status, 'accepted')
  assert.equal(r.frames.length, before + 1)
  r.state.players[0].connected = false
  r.advance(16)
  assert.equal(r.frames.length, before + 2)
  r.advance(16)
  assert.equal(r.frames.length, before + 2)
  r.state.players[0].connected = true
  r.advance(16)
  assert.equal(r.frames.length, before + 3)
})

test('poker publishes a rebased deadline after dropped catch-up time', () => {
  const r = pokerRig()
  const before = r.runtime.frameFor('board')
  assert.ok(before?.id === 'poker' && before.role === 'board' && before.actBy)
  const count = r.frames.length
  r.advance(1_000)
  const after = r.frames.at(-1)
  assert.ok(after?.id === 'poker' && after.role === 'board' && after.actBy)
  assert.equal(r.frames.length, count + 1)
  assert.equal(after.actBy - before.actBy, 600)
})

test('a timed tug ignores countdown taps and ends early once the flag is past a mark', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'tug', options: {} })
  r.runtime.host({ a: 'startMinigame' })
  const session = r.state.minigame!
  assert.equal(session.endsAt! - session.startsAt!, 30_000)
  const tap = (playerId: string, seq: number) =>
    r.runtime.input(playerId, { t: 'minigameInput', matchId: session.matchId, seq, input: { kind: 'pull' } })
  for (let seq = 0; seq < 50; seq++) tap('bo', seq)
  r.setNow(session.startsAt!)
  r.advance(100)
  const flag = () => (r.runtime.frameFor('board') as Extract<MinigameFrame, { id: 'tug'; role: 'board' }>).flag
  assert.equal(flag(), 0, 'taps sent in the countdown do nothing')
  let seq = 100
  while (r.completions.length === 0 && seq < 100 + 30_000 / 50) {
    tap('bo', seq++)
    r.advance(50)
  }
  assert.equal(r.completions.length, 1)
  const { results } = r.completions[0] as { results: { playerId: string; points: number }[] }
  assert.equal(results.find((result) => result.playerId === 'bo')!.points, 100)
  assert.equal(results.find((result) => result.playerId === 'ada')!.points, 0)
  assert.ok(seq < 100 + 30_000 / 50, 'the match ended before the clock')
})

test('the host gets a host frame of rows while a phone still gets its own frame', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: { seed: 7 } })
  r.runtime.host({ a: 'startMinigame' })
  const host = r.runtime.frameFor('host')
  assert.equal(host?.role, 'host')
  assert.deepEqual(host?.role === 'host' && host.rows.map((row) => row.word), ['no shot yet', 'no shot yet'])
  assert.equal(r.runtime.frameFor('player', 'ada')?.role, 'player')
  assert.equal(r.runtime.frameFor('player', 'stranger')?.role, 'spectator')
})

test('a tug meter rides only the host frame', () => {
  const r = rig()
  r.runtime.host({ a: 'prepareMinigame', id: 'tug', options: { seed: 7, value: 9999 } })
  assert.equal(r.state.minigame?.stakes, '1000 points to each winner', 'a waiting match states its stakes from its clamped options')
  r.runtime.host({ a: 'startMinigame' })
  const host = r.runtime.frameFor('host')
  assert.ok(host?.role === 'host' && host.meter)
  assert.deepEqual(host.meter.sides.map((side) => side.label), ['Red', 'Blue'])
  for (const frame of [r.runtime.frameFor('board'), r.runtime.frameFor('player', 'ada'), r.runtime.frameFor('player', 'stranger')]) {
    assert.ok(frame && !('meter' in frame) && !('rows' in frame), `${frame?.role} gets no host fields`)
  }
})

test('a skippable intro exposes canSkip and clears it when the host skips or the intro finishes', () => {
  const saved = (MINIGAMES as Record<string, MinigameDefinition<unknown>>).bow
  let skipped = 0
  ;(MINIGAMES as Record<string, MinigameDefinition<unknown>>).bow = {
    ...saved,
    create: (seed, participants, options, lobby, room) => ({
      world: { inner: saved.create(seed, participants, options, lobby, room).world, intro: true },
    }),
    canSkip: (w: unknown) => (w as { intro: boolean }).intro,
    skip: (w: unknown) => {
      const box = w as { intro: boolean }
      if (!box.intro) return false
      box.intro = false
      skipped += 1
      return true
    },
    step: (w: unknown) => saved.step((w as { inner: unknown }).inner),
    tick: (w: unknown) => saved.tick((w as { inner: unknown }).inner),
    boardFrame: (w: unknown, clock) => saved.boardFrame((w as { inner: unknown }).inner, clock),
    playerFrame: (w: unknown, id, clock) => saved.playerFrame((w as { inner: unknown }).inner, id, clock),
    results: (w: unknown) => saved.results((w as { inner: unknown }).inner),
  }
  try {
    const r = rig()
    r.runtime.host({ a: 'prepareMinigame', id: 'bow', options: { seed: 7 } })
    r.runtime.host({ a: 'startMinigame' })
    assert.equal(r.state.minigame?.canSkip, true)
    assert.deepEqual(r.runtime.host({ a: 'skipMinigameIntro' }), { status: 'applied' })
    assert.equal(skipped, 1)
    assert.equal(r.state.minigame?.canSkip, undefined)
    assert.deepEqual(r.runtime.host({ a: 'skipMinigameIntro' }), { status: 'unchanged' })
  } finally {
    ;(MINIGAMES as Record<string, MinigameDefinition<unknown>>).bow = saved
  }
})
