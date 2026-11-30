import test from 'node:test'
import assert from 'node:assert/strict'
import { schedule, onset, impulse, shape, shaper, FALL_DB, GAIN_FLOOR, HEADROOM, RANGE, SPACE, type Recipe } from './synth.ts'

const FULL: Recipe = [
  { source: 'sine', freq: 400, attack: 20, decay: 80, level: 0.5, sustain: 100, release: 40 },
]

test('an envelope ends at the sum of its segments', () => {
  const [v] = schedule(FULL)
  assert.equal(v.stop, 0.24)
  assert.equal(v.gain.at(-1)!.t, 0.24)
})

test('a layer delay pushes its whole envelope later', () => {
  const [v] = schedule([{ ...FULL[0], delay: 60 }])
  assert.equal(v.start, 0.06)
  assert.equal(v.stop, 0.3)
})

test('rate compresses time and lifts pitch together', () => {
  const [slow] = schedule(FULL, 1)
  const [fast] = schedule(FULL, 2)
  assert.equal(fast.stop, slow.stop / 2)
  assert.equal(fast.freq[0].value, slow.freq[0].value * 2)
})

test('a glide reaches its target at the end of the layer', () => {
  const [v] = schedule([{ source: 'sine', freq: 400, freqTo: 100, glide: 'exp', decay: 200 }])
  const last = v.freq.at(-1)!
  assert.equal(last.value, 100)
  assert.equal(last.t, 0.2)
  assert.equal(last.curve, 'exp')
})

test('onset is the earliest attack peak, not the first layer', () => {
  const r: Recipe = [
    { source: 'sine', delay: 100, attack: 10, decay: 50 },
    { source: 'noise', delay: 0, attack: 30, decay: 50 },
  ]
  assert.equal(onset(r), 30)
  assert.equal(onset([]), 0)
})

test('a bare layer is a plucked tone with nothing after the decay', () => {
  const [v] = schedule([{ source: 'sine', freq: 440, decay: 200 }])
  assert.equal(v.start, 0)
  assert.equal(v.stop, 0.2)
  assert.ok(v.gain.every((s) => s.t <= 0.2))
})

test('a zero-length envelope never stops before it starts', () => {
  const [v] = schedule([{ source: 'sine', freq: 440 }])
  assert.ok(v.stop >= v.start)
  assert.ok(v.gain.every((s) => s.t >= v.start))
})

test('no exponential step targets zero', () => {
  const r: Recipe = [
    { source: 'sine', freq: 400, attack: 5, decay: 100, level: 0, sustain: 0, release: 50 },
  ]
  for (const v of schedule(r))
    for (const s of [...v.gain, ...v.freq])
      if (s.curve === 'exp') assert.ok(s.value > 0, `exp step at ${s.t} targets ${s.value}`)
})

test('a layer falls the same number of decibels whatever its gain, to its floor under its own peak', () => {
  const fall = (gain: number, level = 0) => {
    const [v] = schedule([{ source: 'sine', freq: 400, attack: 5, decay: 100, level, sustain: 20, release: 80, gain }])
    const peak = Math.max(...v.gain.map((s) => s.value))
    return v.gain.map((s) => Math.round(20 * Math.log10(s.value / peak) * 1e6) / 1e6)
  }
  assert.deepEqual(fall(0.02), fall(0.6))
  assert.deepEqual(fall(0.03, 0.2), fall(0.9, 0.2))
  assert.equal(fall(0.3).at(-1), -FALL_DB)
  assert.equal(fall(0.3, 0.2)[2], Math.round(20 * Math.log10(0.2) * 1e6) / 1e6)
})

test('a filter sweep is scheduled alongside the envelope', () => {
  const [v] = schedule([
    { source: 'noise', decay: 100, filter: { type: 'bandpass', freq: 2000, freqTo: 400, q: 8 } },
  ])
  assert.equal(v.filter!.q, 8)
  assert.equal(v.filter!.freq[0].value, 2000)
  assert.equal(v.filter!.freq.at(-1)!.value, 400)
})

test('a layer with no drive, pan, send or fm schedules the voice it always did', () => {
  const [v] = schedule([{ ...FULL[0], filter: { type: 'lowpass', freq: 900 } }])
  assert.deepEqual(Object.keys(v), ['source', 'start', 'stop', 'head', 'rate', 'freq', 'gain', 'filter'])
  const [zero] = schedule([{ ...FULL[0], drive: 0, pan: 0, room: 0, hall: 0, fm: { ratio: 2, index: 0 } }])
  assert.deepEqual(zero, schedule(FULL)[0], 'a field at zero is a field left out')
})

test('drive takes the layer gain out of the envelope and puts it after the shaper', () => {
  const [v] = schedule([{ ...FULL[0], gain: 0.4, drive: 3 }])
  assert.equal(Math.max(...v.gain.map((s) => s.value)), 1 / HEADROOM)
  assert.equal(v.post, 0.4 * shaper(3).makeup)
  assert.equal(schedule([{ ...FULL[0], gain: 0.4, drive: 99 }])[0].drive, RANGE.drive[1])
})

test('the shaper curve is an odd tanh through zero that clamps past its ends', () => {
  const { curve } = shaper(2)
  assert.equal(shape(curve, 0), 0)
  for (const x of [0.01, 0.1, 0.25]) {
    assert.ok(Math.abs(shape(curve, x) - Math.tanh(2 * HEADROOM * x)) < 1e-4)
    assert.ok(Math.abs(shape(curve, -x) + shape(curve, x)) < 1e-9)
  }
  assert.equal(shape(curve, 5), curve.at(-1))
  assert.equal(shape(curve, -5), curve[0])
})

test('pan and sends are clamped to their range', () => {
  const [v] = schedule([{ ...FULL[0], pan: -3, room: 2, hall: 0.25 }])
  assert.deepEqual([v.pan, v.room, v.hall], [-1, 1, 0.25])
})

test('an fm modulator follows the carrier glide at its ratio, and its index decays with the rate', () => {
  const [v] = schedule([{ source: 'sine', freq: 400, freqTo: 100, glide: 'exp', decay: 200, fm: { ratio: 3, index: 2, decay: 80 } }], 2)
  assert.deepEqual(v.fm!.freq.map((s) => s.value), v.freq.map((s) => s.value * 3))
  assert.deepEqual(v.fm!.depth.map((s) => s.value), v.freq.map((s) => s.value * 6))
  assert.deepEqual(v.fm!.freq.map((s) => [s.t, s.curve]), v.freq.map((s) => [s.t, s.curve]))
  assert.deepEqual(v.fm!.index, [{ t: 0, value: 1, curve: 'set' }, { t: 0.04, value: GAIN_FLOOR, curve: 'exp' }])
  assert.equal(schedule([{ source: 'sine', freq: 400, decay: 200, fm: { ratio: 3, index: 2 } }])[0].fm!.index, undefined)
})

test('fm is dropped from any carrier that is not a sine', () => {
  for (const source of ['square', 'sawtooth', 'triangle', 'noise', { file: '/sounds/x.wav' }] as const)
    assert.equal(schedule([{ source, freq: 400, decay: 200, fm: { ratio: 3, index: 2 } }])[0].fm, undefined, JSON.stringify(source))
})

test('an impulse is seeded, silent through its pre-delay, apart in its two channels and as long as its space', () => {
  for (const kind of ['room', 'hall'] as const) {
    const [left, right] = impulse(kind, 48000)
    assert.deepEqual(impulse(kind, 48000)[0], left, 'two calls differ')
    assert.equal(left.length, Math.round(SPACE[kind].pre * 48000) + Math.round(SPACE[kind].seconds * 48000))
    assert.ok(left.subarray(0, Math.round(SPACE[kind].pre * 48000)).every((v) => v === 0))
    assert.notDeepEqual(left, right)
    const energy = left.reduce((sum, v) => sum + v * v, 0)
    assert.ok(energy > 0.05 && energy < 1, `${kind} carries ${energy.toFixed(2)} of a full-band input`)
    assert.ok(Math.abs(impulse(kind, 44100)[0].reduce((sum, v) => sum + v * v, 0) / energy - 1) < 0.1, 'the level depends on the sample rate')
  }
})

test('a layer with no attack starts at its peak and one with no decay steps to its level: no ramp has zero length', () => {
  const [flat] = schedule([{ source: { file: '/sounds/x.wav' }, level: 1, sustain: 500, release: 40, gain: 0.8 }])
  assert.deepEqual(flat.gain.slice(0, 2), [{ t: 0, value: 0.8, curve: 'set' }, { t: 0, value: 0.8, curve: 'set' }])
  const [stepped] = schedule([{ source: 'sine', freq: 400, attack: 5, level: 0.5, sustain: 100, release: 40 }])
  assert.deepEqual(stepped.gain.slice(1, 3), [{ t: 0.005, value: 1, curve: 'lin' }, { t: 0.005, value: 0.5, curve: 'set' }])
  for (const v of [flat, stepped]) v.gain.forEach((s, i) => assert.ok(s.curve === 'set' || s.t > v.gain[i - 1].t, `a ${s.curve} ramp of no length at ${s.t}`))
})

