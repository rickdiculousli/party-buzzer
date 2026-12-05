import test from 'node:test'
import assert from 'node:assert/strict'
import * as tankControl from './tank-control.ts'
import {
  coverPath, reloadProgress, tankFelt, type TankPlayerTank,
} from './tank-control.ts'

const close = (actual: number, expected: number) => assert.ok(
  Math.abs(actual - expected) < 1e-10,
  `expected ${actual} to be close to ${expected}`,
)

test('reload progress fills from 0 to 1 and stays full when ready', () => {
  const weapon = { clip: 0, size: 1, reloadUntil: 5_000, reloadMs: 3_000 }
  assert.equal(reloadProgress(weapon, 2_000), 0)
  assert.equal(reloadProgress(weapon, 3_500), 0.5)
  assert.equal(reloadProgress(weapon, 6_000), 1)
})

test('board angles take the short path across the wrapped angle seam', () => {
  const nearest = (tankControl as typeof tankControl & {
    nearestAngleDegrees?: (previous: number | undefined, radians: number) => number
  }).nearestAngleDegrees
  assert.equal(typeof nearest, 'function')
  close(nearest!(179, -179 * Math.PI / 180), 181)
  close(nearest!(-179, 179 * Math.PI / 180), -181)
  close(nearest!(undefined, Math.PI / 2), 90)
})

test('tank view rotates to one fixed landscape side for every reported orientation', () => {
  const rotate = (tankControl as typeof tankControl & {
    tankViewRotation?: (screenAngle: number, viewportLandscape: boolean) => number
  }).tankViewRotation
  assert.deepEqual([
    rotate?.(0, false),
    rotate?.(180, false),
    rotate?.(90, true),
    rotate?.(270, true),
    rotate?.(-90, true),
    rotate?.(0, true),
  ], [90, -90, 0, 180, 180, 0])
})

test('cover becomes one path with a rectangle per run of solid cells', () => {
  const cells = new Uint8Array(160 * 90)
  cells[2] = cells[3] = cells[4] = 1
  cells[160] = 1
  assert.equal(coverPath(cells), 'M20 0h30v10h-30zM0 10h10v10h-10z')
})

const tank = (over: Partial<TankPlayerTank> = {}): TankPlayerTank => ({
  id: 't', crew: { id: 'c', driver: 'a', gunner: 'a' }, position: { x: 0, y: 0 }, hull: 0, turret: 0, hullTarget: null,
  hp: 100, dead: false, invulnerable: false, score: 0, respawnAt: null,
  gun: { clip: 20, size: 20, reloadUntil: 0, reloadMs: 2_000 },
  cannon: { clip: 1, size: 1, reloadUntil: 0, reloadMs: 4_000 },
  ...over,
})
const gun = (clip: number) => ({ clip, size: 20, reloadUntil: 0, reloadMs: 2_000 })
const cannon = (clip: number) => ({ clip, size: 1, reloadUntil: 0, reloadMs: 4_000 })

test('a frame pair is felt in order: cannon, gun shots, reloads, then the hit', () => {
  assert.deepEqual(tankFelt(tank(), tank()), [])
  assert.deepEqual(tankFelt(tank(), tank({ cannon: cannon(0), gun: gun(18), hp: 70 })), ['thud', 'tick', 'tick', 'hurt'])
  assert.deepEqual(tankFelt(tank(), tank({ gun: gun(10) })), ['tick', 'tick', 'tick'])
  assert.deepEqual(tankFelt(tank({ gun: gun(0), cannon: cannon(0) }), tank()), ['tick', 'tick'])
})

test('dying is felt as out, never as a hit, and a respawn heal is not felt', () => {
  assert.deepEqual(tankFelt(tank({ hp: 20 }), tank({ hp: 0, dead: true })), ['out'])
  assert.deepEqual(tankFelt(tank({ hp: 0, dead: true }), tank({ hp: 0, dead: true })), [])
  assert.deepEqual(tankFelt(tank({ hp: 0, dead: true }), tank({ hp: 100 })), [])
})
