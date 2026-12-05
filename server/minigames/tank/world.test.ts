import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../bow/world.ts'
import { COLS, ROWS } from './types.ts'
import { applyTankInput, createTankWorld, formCrews, gunDirection, stepTank, tankResults } from './world.ts'
import type { TankCrew } from '../../../shared/protocol.ts'
import { tank } from './definition.ts'

const close = (actual: number, expected: number, epsilon = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} is not ${expected}`)

function open(crews: TankCrew[], at = [{ x: 800, y: 450 }, { x: 1200, y: 450 }]) {
  const world = createTankWorld({ seed: 1, crews, cover: new Uint8Array(COLS * ROWS) })
  world.tanks.forEach((tank, index) => { tank.position = { ...at[index] }; tank.hull = 0; tank.turret = 0 })
  return world
}
const steps = (world: ReturnType<typeof open>, count: number) => { for (let i = 0; i < count; i++) stepTank(world) }
const DG: TankCrew = { id: 'crew-0', driver: 'd', gunner: 'g' }

test('crews pair every participant once, with one solo crew for an odd count', () => {
  const crews = formCrews(mulberry32(3), ['a', 'b', 'c', 'd', 'e'])
  assert.equal(crews.length, 3)
  assert.equal(crews.filter((crew) => crew.driver === crew.gunner).length, 1)
  assert.deepEqual([...new Set(crews.flatMap((crew) => [crew.driver, crew.gunner]))].sort(), ['a', 'b', 'c', 'd', 'e'])
})

test('the gun turns with the hull, so the driver moves the gunner\'s aim', () => {
  const world = open([DG])
  const tank = world.tanks[0]
  assert.deepEqual(applyTankInput(world, 'g', { kind: 'wheel', turns: 0.5 }), { status: 'accepted' })
  close(tank.turret, Math.PI / 4)
  assert.equal(tank.hull, 0)
  applyTankInput(world, 'd', { kind: 'wheel', turns: 1 })
  close(tank.hull, Math.PI / 2)
  close(tank.turret, Math.PI / 4)
  close(gunDirection(tank), 3 * Math.PI / 4)
})

test('endless spinning keeps angles bounded', () => {
  const world = open([DG])
  for (let i = 0; i < 100; i++) applyTankInput(world, 'd', { kind: 'wheel', turns: 0.9 })
  assert.ok(Math.abs(world.tanks[0].hull) <= Math.PI)
})

test('a solo crew turns only its hull and keeps the turret pointing forward', () => {
  const world = open([{ id: 'crew-0', driver: 's', gunner: 's' }])
  assert.deepEqual(applyTankInput(world, 's', { kind: 'wheel', turns: 1, part: 'hull' }), { status: 'accepted' })
  close(world.tanks[0].hull, Math.PI / 2)
  assert.deepEqual(applyTankInput(world, 's', { kind: 'wheel', turns: 1, part: 'turret' }), { status: 'refused', reason: 'invalid' })
  assert.equal(world.tanks[0].turret, 0)
})

test('a turn rate rotates on every fixed simulation step', () => {
  const world = open([DG])
  const turn = { kind: 'turn', rate: 1 } as const
  assert.deepEqual(applyTankInput(world, 'd', turn), { status: 'accepted' })
  stepTank(world)
  const first = world.tanks[0].hull
  stepTank(world)
  close(first, Math.PI / 120)
  close(world.tanks[0].hull - first, Math.PI / 120)
})

test('the driver dial swings the hull gradually toward its heading, then holds it', () => {
  const world = open([DG])
  const start = world.tanks[0].hull
  const target = Math.atan2(Math.sin(start + Math.PI / 2), Math.cos(start + Math.PI / 2))
  assert.deepEqual(applyTankInput(world, 'g', { kind: 'hullAim', angle: target }), { status: 'refused', reason: 'invalid' })
  assert.deepEqual(applyTankInput(world, 'd', { kind: 'hullAim', angle: target }), { status: 'accepted' })
  steps(world, 30)
  close(world.tanks[0].hull, start + Math.PI * 0.75 / 2)
  steps(world, 60)
  close(world.tanks[0].hull, target)
})

test('a stale turn rate expires when its phone stops refreshing it', () => {
  const world = open([DG])
  const turn = { kind: 'turn', rate: 1 } as const
  applyTankInput(world, 'd', turn)
  steps(world, 30)
  const stoppedAt = world.tanks[0].hull
  assert.notEqual(stoppedAt, 0)
  steps(world, 10)
  close(world.tanks[0].hull, stoppedAt)
})

test('only the driver drives: 160 px/s forward, 100 px/s back', () => {
  const world = open([DG])
  assert.deepEqual(applyTankInput(world, 'g', { kind: 'drive', dir: 1 }), { status: 'refused', reason: 'invalid' })
  applyTankInput(world, 'd', { kind: 'drive', dir: 1 })
  steps(world, 60)
  close(world.tanks[0].position.x, 960, 1e-6)
  applyTankInput(world, 'd', { kind: 'drive', dir: -1 })
  steps(world, 60)
  close(world.tanks[0].position.x, 860, 1e-6)
})

test('cover and other tanks block movement', () => {
  const world = open([DG, { id: 'crew-1', driver: 'x', gunner: 'y' }], [{ x: 800, y: 450 }, { x: 800, y: 300 }])
  for (let row = 0; row < ROWS; row++) world.cover[row * COLS + 85] = 1
  applyTankInput(world, 'd', { kind: 'drive', dir: 1 })
  steps(world, 120)
  const tank = world.tanks[0]
  assert.ok(tank.position.x <= 828 && tank.position.x > 820, `stopped at ${tank.position.x}`)

  world.tanks[1].position = { x: 700, y: 300 }
  tank.position = { x: 600, y: 300 }
  steps(world, 120)
  assert.ok(Math.hypot(700 - tank.position.x, 0) >= 44 - 1e-9)
})

test('holding the gun fires 10 rounds a second, then reloads 2 s after the clip empties', () => {
  const world = open([DG])
  applyTankInput(world, 'g', { kind: 'trigger', weapon: 'gun', down: true, at: 0 })
  steps(world, 60)
  assert.equal(world.tanks[0].shots, 10)
  steps(world, 174)
  assert.equal(world.tanks[0].shots, 20)
  assert.equal(world.tanks[0].gunClip, 0)
  steps(world, 1)
  assert.equal(world.tanks[0].shots, 21)
})

test('the cannon fires once per tap and refuses taps for 4 s', () => {
  const world = open([DG])
  const tap = { kind: 'trigger', weapon: 'cannon', down: true, at: 0 } as const
  assert.deepEqual(applyTankInput(world, 'g', tap), { status: 'accepted' })
  assert.deepEqual(applyTankInput(world, 'g', { ...tap, down: false }), { status: 'accepted' })
  assert.deepEqual(applyTankInput(world, 'g', tap), { status: 'refused', reason: 'reloading' })
  steps(world, 240)
  assert.deepEqual(applyTankInput(world, 'g', tap), { status: 'accepted' })
  assert.equal(world.tanks[0].shots, 2)
})

const YZ: TankCrew = { id: 'crew-1', driver: 'y', gunner: 'z' }
const pullGun = (world: ReturnType<typeof open>) => {
  applyTankInput(world, 'g', { kind: 'trigger', weapon: 'gun', down: true, at: 0 })
  stepTank(world)
  applyTankInput(world, 'g', { kind: 'trigger', weapon: 'gun', down: false, at: 0 })
}
const cannon = (world: ReturnType<typeof open>) =>
  applyTankInput(world, 'g', { kind: 'trigger', weapon: 'cannon', down: true, at: 0 })

test('a gun round hits the first tank on its path for 5', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1000, y: 450 }])
  pullGun(world)
  steps(world, 20)
  assert.equal(world.tanks[1].hp, 95)
  assert.equal(world.tanks[0].score, 5)
  assert.equal(world.projectiles.length, 0)
  assert.deepEqual(world.blasts.map((blast) => blast.weapon), ['gun'])
})

test('opposing projectiles collide along swept paths and each explodes once', () => {
  const world = open([DG, YZ], [{ x: 100, y: 100 }, { x: 1500, y: 800 }])
  world.projectiles.push(
    { id: 'gun', tankId: 'crew-0', weapon: 'gun', position: { x: 500, y: 450 }, velocity: { x: 600, y: 0 }, bornAtMs: 0 },
    { id: 'cannon', tankId: 'crew-1', weapon: 'cannon', position: { x: 516, y: 450 }, velocity: { x: -600, y: 0 }, bornAtMs: 0 },
  )

  stepTank(world)

  assert.equal(world.projectiles.length, 0)
  assert.deepEqual(world.blasts.map((blast) => blast.weapon).sort(), ['cannon', 'gun'])
  assert.ok(world.blasts.every((blast) => Math.abs(blast.position.x - 508) < 1e-6))
})

test('projectiles fired by the same tank do not collide', () => {
  const world = open([DG], [{ x: 100, y: 100 }])
  world.projectiles.push(
    { id: 'gun', tankId: 'crew-0', weapon: 'gun', position: { x: 500, y: 450 }, velocity: { x: 600, y: 0 }, bornAtMs: 0 },
    { id: 'cannon', tankId: 'crew-0', weapon: 'cannon', position: { x: 516, y: 450 }, velocity: { x: -600, y: 0 }, bornAtMs: 0 },
  )

  stepTank(world)

  assert.equal(world.projectiles.length, 2)
  assert.equal(world.blasts.length, 0)
})

test('cover stops a shell, and the blast carves it', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1000, y: 450 }])
  for (let row = 0; row < ROWS; row++) world.cover[row * COLS + 90] = 1
  cannon(world)
  steps(world, 30)
  assert.equal(world.tanks[1].hp, 100)
  assert.equal(world.cover[45 * COLS + 90], 0)
  assert.ok(world.coverChanged.includes(45 * COLS + 90))
  assert.deepEqual(world.blasts.map((blast) => blast.radius), [60])
})

test('a direct cannon hit does 30 with no extra splash', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1000, y: 450 }])
  cannon(world)
  steps(world, 30)
  assert.equal(world.tanks[1].hp, 70)
  assert.equal(world.tanks[0].score, 30)
})

test('cannon splash falls off with distance', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1000, y: 480 }])
  world.cover[45 * COLS + 100] = 1
  cannon(world)
  steps(world, 30)
  assert.equal(world.tanks[1].hp, 83)
  assert.equal(world.tanks[0].score, 17)
})

test('splash hurts the firing tank and scores nothing', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1400, y: 800 }])
  world.cover[45 * COLS + 83] = 1
  cannon(world)
  stepTank(world)
  assert.ok(world.tanks[0].hp < 100 && world.tanks[0].hp > 80, `hp ${world.tanks[0].hp}`)
  assert.equal(world.tanks[0].score, 0)
})

test('a kill scores 50; the tank respawns after 3 s far from enemies, briefly invulnerable', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1000, y: 450 }])
  const target = world.tanks[1]
  target.hp = 5
  pullGun(world)
  while (target.deadUntilMs === null) stepTank(world)
  assert.equal(world.tanks[0].score, 55)
  steps(world, 179)
  assert.notEqual(target.deadUntilMs, null)
  stepTank(world)
  assert.equal(target.deadUntilMs, null)
  assert.equal(target.hp, 100)
  assert.deepEqual(target.position, { x: 100, y: 100 })
  close(target.invulnerableUntilMs, world.nowMs + 2_000, 1e-6)

  target.position = { x: 1000, y: 450 }
  pullGun(world)
  steps(world, 20)
  assert.equal(target.hp, 100, 'invulnerable tanks take no damage')
})

test('a kill reaches the board frame once, with its scorer, place and points', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1000, y: 450 }])
  world.tanks[1].hp = 5
  pullGun(world)
  while (world.tanks[1].deadUntilMs === null) stepTank(world)
  assert.deepEqual((tank.boardFrame(world, (ms) => ms) as { kills: unknown }).kills, [{ victim: 'crew-1', by: 'crew-0', position: { x: 1000, y: 450 }, points: 5 + world.config.killPoints }])
  tank.afterFrame!(world)
  assert.deepEqual((tank.boardFrame(world, (ms) => ms) as { kills: unknown }).kills, [])
})

test('two shells landing on one tank in one frame reach the board frame as two hits, cleared after the frame', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1000, y: 450 }])
  world.projectiles.push(
    { id: 'a', tankId: 'crew-0', weapon: 'cannon', position: { x: 978, y: 440 }, velocity: { x: 600, y: 0 }, bornAtMs: 0 },
    { id: 'b', tankId: 'crew-0', weapon: 'cannon', position: { x: 978, y: 460 }, velocity: { x: 600, y: 0 }, bornAtMs: 0 },
  )
  stepTank(world)
  const hit = { target: 'crew-1', by: 'crew-0', weapon: 'cannon', position: { x: 1000, y: 450 }, points: 30 }
  assert.deepEqual((tank.boardFrame(world, (ms) => ms) as { hits: unknown }).hits, [hit, hit])
  assert.equal(world.tanks[1].hp, 40)
  tank.afterFrame!(world)
  assert.deepEqual((tank.boardFrame(world, (ms) => ms) as { hits: unknown }).hits, [])
})

test('a killing shell is one kill whose points are everything that shot gained on its victim', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1300, y: 450 }])
  world.tanks[1].hp = 20
  cannon(world)
  while (world.tanks[1].deadUntilMs === null && world.nowMs < 2_500) stepTank(world)
  assert.equal(world.tanks[0].score, 20 + world.config.killPoints)
  assert.deepEqual(world.kills.map(({ victim, by, points }) => ({ victim, by, points })), [{ victim: 'crew-1', by: 'crew-0', points: world.tanks[0].score }])
})

test('a tank that destroys itself is its own scorer for no points', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1400, y: 800 }])
  world.tanks[0].hp = 5
  world.cover[45 * COLS + 83] = 1
  cannon(world)
  stepTank(world)
  assert.deepEqual(world.kills.map(({ victim, by, points }) => ({ victim, by, points })), [{ victim: 'crew-0', by: 'crew-0', points: 0 }])
})

test('weapons fall silent at the match deadline while tanks can still move', () => {
  const world = createTankWorld({ seed: 1, crews: [DG], cover: new Uint8Array(COLS * ROWS), config: { ceaseFireMs: 50 } })
  applyTankInput(world, 'g', { kind: 'trigger', weapon: 'gun', down: true, at: 0 })
  steps(world, 10)
  assert.equal(world.tanks[0].shots, 1)
  assert.deepEqual(
    applyTankInput(world, 'g', { kind: 'trigger', weapon: 'cannon', down: true, at: 0 }),
    { status: 'refused', reason: 'not-playing' },
  )
})

test('the match finishes once weapons are silent and the last shell has landed, and its kill still scores', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1300, y: 450 }])
  world.config.ceaseFireMs = 100
  world.tanks[1].hp = 5
  cannon(world)
  assert.equal(tank.finished!(world), false)
  while (world.nowMs < world.config.ceaseFireMs) stepTank(world)
  assert.equal(world.projectiles.length, 1)
  assert.equal(tank.finished!(world), false)
  while (world.projectiles.length > 0) stepTank(world)
  assert.equal(tank.finished!(world), true)
  assert.equal(world.tanks[1].deadUntilMs !== null, true)
  assert.equal(world.tanks[0].score > 0, true)
})

test('results give each crew member the crew score, and a solo player once', () => {
  const world = open([DG, { id: 'crew-1', driver: 's', gunner: 's' }])
  world.tanks[0].score = 40
  world.tanks[1].score = 70
  assert.deepEqual(tankResults(world).map((result) => [result.playerId, result.points]), [
    ['s', 70], ['d', 40], ['g', 40],
  ])
})

test('host rows: one per crew with its score, "destroyed" while down', () => {
  const world = open([DG, YZ], [{ x: 800, y: 450 }, { x: 1000, y: 450 }])
  world.tanks[1].hp = 5
  pullGun(world)
  while (world.tanks[1].deadUntilMs === null) stepTank(world)
  assert.deepEqual(tank.hostRows!(world, (ms) => ms), [
    { players: ['d', 'g'], score: 55 }, { players: ['y', 'z'], score: 0, word: 'destroyed', tone: 'out' },
  ])
  steps(world, 180)
  assert.equal(tank.hostRows!(world, (ms) => ms)[1].word, undefined)
})

test('host rows name a solo crew once', () => {
  const world = open([{ id: 'crew-0', driver: 'd', gunner: 'd' }])
  assert.deepEqual(tank.hostRows!(world, (ms) => ms)[0].players, ['d'])
})
