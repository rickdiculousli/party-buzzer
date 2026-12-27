import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  decodePin,
  dragCenterForAnchor,
  encodePin,
  formatKm,
  geodesicRing,
  glideVelocity,
  isValidPin,
  orthoForward,
  orthoInverse,
  parsePinAnswer,
  PIN_GLIDE,
  PIN_MAX_LAT,
  PIN_MS,
  PIN_REDACTED,
  PIN_RING_KM,
  pinCatchAt,
  pinDistanceKm,
  pinPays,
  pinDropOrder,
  pinDropsAt,
  pinRevealTimes,
  pinRingKm,
  pinCaughtKms,
  pinRingRadiusAt,
  stepGlide,
} from './pin.ts'
import type { Round } from './protocol.ts'
import { revealTimes } from './choreography.ts'

test('encodePin and decodePin round-trip across quadrants, poles, and date line', () => {
  const cases = [
    { lat: 16.7666, lon: -3.0026 },
    { lat: -27.1127, lon: -109.3497 },
    { lat: 78.2357, lon: 15.4914 },
    { lat: -90, lon: -180 },
    { lat: 90, lon: 180 },
    { lat: 0, lon: 0 },
  ]
  for (const c of cases) {
    const code = encodePin(c.lat, c.lon)
    assert.ok(Number.isSafeInteger(code))
    assert.ok(code >= 1)
    assert.ok(isValidPin(code))
    const decoded = decodePin(code)!
    assert.ok(Math.abs(decoded.lat - c.lat) <= 0.0001)
    assert.ok(Math.abs(decoded.lon - c.lon) <= 0.0001)
  }
  assert.equal(decodePin(PIN_REDACTED), null)
  assert.equal(isValidPin(PIN_REDACTED), false)
  assert.equal(decodePin(-5), null)
  assert.equal(decodePin(1.5), null)
})

test('pinDistanceKm handles the date line and near-pole coordinates accurately', () => {
  const acrossDateLine = pinDistanceKm({ lat: 0, lon: 179 }, { lat: 0, lon: -179 })
  assert.ok(Math.abs(acrossDateLine - 222.39) < 0.2, `expected ~222.39 km across date line, got ${acrossDateLine}`)

  const nearPole = pinDistanceKm({ lat: 89, lon: 0 }, { lat: 89, lon: 180 })
  assert.ok(Math.abs(nearPole - 222.39) < 0.2, `expected ~222.39 km near pole, got ${nearPole}`)

  const southPole = pinDistanceKm({ lat: -89.5, lon: -90 }, { lat: -89.5, lon: 90 })
  assert.ok(Math.abs(southPole - 111.195) < 0.2, `expected ~111.2 km near south pole, got ${southPole}`)

  assert.equal(pinDistanceKm({ lat: 16.7666, lon: -3.0026 }, { lat: 16.7666, lon: -3.0026 }), 0)

  const antipodal = pinDistanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })
  assert.ok(Math.abs(antipodal - Math.PI * 6371) < 1)
})

test('pinPays covers none, one inside, several inside, nobody inside, ties, and untouched globes', () => {
  const truth = encodePin(16.7666, -3.0026)

  assert.deepEqual(pinPays({}, truth, 200), {})

  const oneInside = pinPays({ ada: encodePin(16.7666, -3.0026) }, truth, 200)
  assert.deepEqual(oneInside, { ada: 500 })

  const several = pinPays({
    ada: encodePin(17.5, -3.0),
    bo: encodePin(12.6, -8.0),
    cy: encodePin(15.0, 2.0),
    di: encodePin(-25.0, 134.0),
  }, truth, 200)
  assert.deepEqual(several, { ada: 500, bo: 250, cy: 250 })
  assert.equal('di' in several, false)

  const noneClose = pinPays({
    ada: encodePin(40.4, -3.7),
    bo: encodePin(-33.9, 151.2),
  }, truth, 200)
  assert.deepEqual(noneClose, { ada: 500 })
  const farDists = [
    pinDistanceKm({ lat: 40.4, lon: -3.7 }, { lat: 16.7666, lon: -3.0026 }),
    pinDistanceKm({ lat: -33.9, lon: 151.2 }, { lat: 16.7666, lon: -3.0026 }),
  ]
  assert.ok(pinRingKm(farDists) > PIN_RING_KM)
  assert.equal(pinRingKm(farDists), Math.min(...farDists))

  const tiedFar = pinPays({
    ada: encodePin(0, 170),
    bo: encodePin(0, -170),
  }, encodePin(0, 180), 200)
  assert.deepEqual(tiedFar, { ada: 250, bo: 250 })

  const tiedThreeFar = pinPays({
    ada: encodePin(0, 160),
    bo: encodePin(0, -160),
    cy: encodePin(20, 180),
  }, encodePin(0, 180), 200)
  assert.deepEqual(tiedThreeFar, { ada: 167, bo: 167, cy: 167 })

  const tiedInside = pinPays({
    ada: encodePin(0, 179),
    bo: encodePin(0, -179),
    cy: encodePin(0, 175),
  }, encodePin(0, 180), 200)
  assert.deepEqual(tiedInside, { ada: 250, bo: 250, cy: 250 })

  const untouchedExcluded = pinPays({
    ada: encodePin(16.8, -3.0),
    bo: PIN_REDACTED,
  }, truth, 200)
  assert.deepEqual(untouchedExcluded, { ada: 500 })
})

test('parsePinAnswer validates coordinates and label', () => {
  const ok = parsePinAnswer(['16.7666, -3.0026', 'Timbuktu, Mali'])
  assert.ok(ok)
  assert.equal(ok.label, 'Timbuktu, Mali')
  assert.equal(ok.lat, 16.7666)
  assert.equal(ok.lon, -3.0026)

  assert.equal(parsePinAnswer(['16.7666, -3.0026']), null)
  assert.equal(parsePinAnswer(['95, 0', 'Too north']), null)
  assert.equal(parsePinAnswer(['0, 190', 'Too east']), null)
  assert.equal(parsePinAnswer(['abc, def', 'Bad']), null)
  assert.equal(parsePinAnswer(['10, 20', '']), null)
})

test('globe drag keeps anchor under the finger, north up, and stops at 85 degrees', () => {
  const start = { lat: 20, lon: 10 }
  const anchor = orthoInverse(0.25, -0.15, start)!
  assert.ok(anchor)

  const moved = dragCenterForAnchor(anchor, -0.1, 0.2, start)
  const projected = orthoForward(anchor, moved)
  assert.ok(Math.abs(projected.x - (-0.1)) < 0.001, `expected x=-0.1, got ${projected.x}`)
  assert.ok(Math.abs(projected.y - 0.2) < 0.001, `expected y=0.2, got ${projected.y}`)

  const polar = dragCenterForAnchor({ lat: 70, lon: 0 }, 0, 0.9, { lat: 80, lon: 0 })
  assert.ok(polar.lat <= PIN_MAX_LAT && polar.lat >= -PIN_MAX_LAT)

  const overPoleStart = { lat: 60, lon: 0 }
  const overPoleAnchor = orthoInverse(0, -0.6, overPoleStart)!
  const nudged = dragCenterForAnchor(overPoleAnchor, 0.002, -0.6, overPoleStart)
  assert.ok(Math.abs(nudged.lat - overPoleStart.lat) < 2, `pole-side touch must not jump lat: ${nudged.lat}`)
  assert.ok(Math.abs(nudged.lon - overPoleStart.lon) < 5, `pole-side touch must not teleport lon: ${nudged.lon}`)
})

test('glideVelocity uses last 90 ms window and stepGlide decays surface speed monotonically with 650 ms tau', () => {
  const samples = [
    { t: 100, lat: 0, lon: 0 },
    { t: 220, lat: 0, lon: 5 },
    { t: 260, lat: 0, lon: 15 },
    { t: 300, lat: 0, lon: 25 },
  ]
  const vel = glideVelocity(samples, 305)
  assert.ok(Math.abs(vel.vEast - (25 - 5) / 85) < 0.001, `expected ~0.235 deg/ms from 90ms window, got ${vel.vEast}`)

  const paused = glideVelocity(samples, 360)
  assert.ok(paused.vEast < vel.vEast, 'holding still before release must damp glide velocity')

  const stale = glideVelocity(samples, 500)
  assert.deepEqual(stale, { vLat: 0, vEast: 0 })

  const afterOneTau = stepGlide({ lat: 0, lon: 0, vLat: 0, vEast: 0.2 }, PIN_GLIDE.tauMs)
  assert.ok(Math.abs(afterOneTau.vEast - 0.2 * Math.exp(-1)) < 0.0001)
  assert.ok(afterOneTau.moving)

  const highLatStart = { lat: 82, lon: 0, vLat: -0.08, vEast: 0.08 }
  const highLatNext = stepGlide(highLatStart, 300)
  assert.ok(Math.hypot(highLatNext.vLat, highLatNext.vEast) < Math.hypot(highLatStart.vLat, highLatStart.vEast))

  const poleStop = stepGlide({ lat: 84, lon: 0, vLat: 0.1, vEast: 0 }, 200)
  assert.equal(poleStop.lat, PIN_MAX_LAT)
  assert.equal(poleStop.vLat, 0)
})

test('reveal timing holds two seconds at world scale and ring catch matches radius', () => {
  const times = pinRevealTimes([570, 920, 4200])
  assert.equal(times.zoomAt - times.holdAt, PIN_MS.hold)
  assert.equal(times.ringKm, PIN_RING_KM)
  const catch570 = pinCatchAt(570, times)!
  assert.ok(catch570 > times.ringAt && catch570 < times.ringEndAt)
  assert.ok(Math.abs(pinRingRadiusAt(catch570, times) - 570) < 2)
  assert.equal(pinCatchAt(4200, times), null)
  assert.equal(formatKm(570.4), '570 km')
  assert.equal(formatKm(1240), '1,240 km')
  assert.equal(geodesicRing({ lat: 16.7666, lon: -3.0026 }, 1000, 32).length, 33)
})

test('pins land one by one, all down before the hold, in an order that ignores distance', () => {
  for (const count of [1, 6, 12, 40]) {
    const drops = pinDropsAt(count)
    assert.equal(drops.length, count)
    assert.equal(drops[0], PIN_MS.flight)
    assert.ok(drops.every((ms, i) => i === 0 || ms > drops[i - 1]!), `${count} pins never land together`)
    assert.ok(drops.at(-1)! <= PIN_MS.flight + PIN_MS.splatter)
    assert.ok(pinRevealTimes(drops.map(() => 500)).holdAt >= drops.at(-1)! + PIN_MS.stick)
  }
  const ids = ['ada', 'bo', 'cy', 'di', 'ed', 'fen']
  const turnOf = (list: string[]) => Object.fromEntries(pinDropOrder(list).map((turn, i) => [list[i], turn]))
  assert.deepEqual([...pinDropOrder(ids)].sort(), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(turnOf(ids), turnOf([...ids].reverse()), 'nearest-first sorting does not change who lands when')
})

test('the lights, phones and points wait for the last pin the ring catches, however many landed', () => {
  for (const pins of [1, 2, 3, 6, 12, 20]) {
    const distances = Array.from({ length: pins }, (_, i) => 500 + i * 100)
    const { lightAt, doneAt } = pinRevealTimes(distances)
    assert.deepEqual(revealTimes({ kind: 'pin', truth: 1, guessed: pins, nearest: 500, caught: pinCaughtKms(distances) } as Round), { lightAt, doneAt })
  }
  for (const distances of [[100, 100, 100, 100], Array(20).fill(100), [100, 100, 950], [980, 990, 1000], [100, 1000.001], [4200, 9000]]) {
    const t = pinRevealTimes(distances)
    assert.ok(t.chimesAt.at(-1)! <= t.ringEndAt && t.ringEndAt < t.lightAt, `${distances}: the winner lights after the last chime`)
    assert.ok(t.holds.every(([from, to]) => !t.chimesAt.some((at) => at > from && at < to)), `${distances}: no chime plays in a hold`)
    assert.equal(distances.filter((km) => pinCatchAt(km, t) !== null).length, t.chimesAt.length)
  }
  const alone = pinRevealTimes([100]), edge = pinRevealTimes([100, 950, 2900])
  assert.ok(alone.doneAt < edge.doneAt, 'the ring does not keep the room once it has caught them all')
  assert.equal(pinRingRadiusAt(alone.ringEndAt, alone), alone.ringKm)
  assert.deepEqual(edge.holds, [[edge.holdAt, edge.truthAt], [pinCatchAt(100, edge), pinCatchAt(950, edge)]], 'the map holds, and the ring hunts in silence')
})
