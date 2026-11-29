import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { RECIPES } from '../client/cues.ts'
import { flatten, type Bed } from '../client/music.ts'
import { LIMITER } from '../client/sound.ts'
import { SPACE, shaper, type Layer, type Recipe } from '../client/synth.ts'
import { BED_CEILING, BED_LEVELS, GOLDEN, RATE, SLACK, STANDARD, TIERS, fingerprint, level, measure, render, renderBedStereo, renderStereo, sustained } from './loudness.ts'
import { live } from './qa/sound.ts'

test('every cue sits on its loudness tier', () => {
  for (const [cue, recipe] of Object.entries(RECIPES as Record<string, Recipe>)) {
    const tier = STANDARD[cue]
    assert.ok(tier, `${cue} has no tier in client/cues.ts`)
    if (tier === 'exempt') continue
    const { lufs } = level(recipe)
    assert.ok(Math.abs(lufs - TIERS[tier]) <= SLACK, `${cue} is ${lufs.toFixed(1)} LUFS, its ${tier} tier is ${TIERS[tier]}: npm run loudness -- --apply`)
  }
})

test('no cue alone reaches the limiter: every peak stays a decibel and a half under its threshold', () => {
  for (const [cue, recipe] of Object.entries(RECIPES as Record<string, Recipe>)) {
    const peak = Math.max(...[1, 2, 3, 4, 5].map((seed) => measure(renderStereo(recipe, seed)).peak))
    assert.ok(peak <= LIMITER.threshold - 1.5, `${cue} peaks at ${peak.toFixed(1)} dBFS against a ${LIMITER.threshold} dBFS limiter`)
  }
})

test('each bed holds its level, empty and full, under the signal cues, with few voices at once', () => {
  for (const [bed, levels] of Object.entries(BED_LEVELS) as [Bed, number[]][])
    levels.forEach((target, intensity) => {
      const samples = renderBedStereo(bed, intensity, 8)
      const held = sustained(samples)
      assert.ok(Math.abs(held - target) <= SLACK, `${bed} at ${intensity} holds ${held.toFixed(1)} LUFS, its level is ${target}`)
      const { lufs } = measure(samples)
      assert.ok(lufs <= BED_CEILING, `${bed} at ${intensity} reaches ${lufs.toFixed(1)} LUFS, as loud as a signal cue`)
      const { voices } = live(flatten(bed, 8, intensity, 1))
      assert.ok(voices <= 14, `${bed} at ${intensity} sounds ${voices} voices at once`)
    })
})

const HELD_RENDERS = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, { recipe: Recipe; sha: string }>

test('a recipe that uses no drive, pan, send or fm renders the samples it always has, in one channel', () => {
  for (const [cue, { recipe, sha }] of Object.entries(HELD_RENDERS)) {
    const { left, right } = renderStereo(recipe, 1)
    assert.equal(right, left, `${cue} grew a second channel`)
    assert.equal(fingerprint(render(recipe, 1)), sha, `${cue}'s plain layers render differently`)
  }
})

const HELD: Layer = { source: 'sine', freq: 100, attack: 5, decay: 0, level: 1, sustain: 800, release: 80, gain: 0.3 }
const PLUCK: Layer = { source: 'sine', freq: 220, attack: 2, decay: 200, level: 0, release: 40, gain: 0.3 }

function partial(x: Float32Array, hz: number, from: number, to: number): number {
  let re = 0, im = 0
  for (let i = from; i < to; i++) {
    re += x[i] * Math.cos((2 * Math.PI * hz * i) / RATE)
    im += x[i] * Math.sin((2 * Math.PI * hz * i) / RATE)
  }
  return (2 * Math.hypot(re, im)) / (to - from)
}

const db = (ratio: number) => 20 * Math.log10(ratio + 1e-12)
const energy = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0)
const peakOf = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

test('drive adds the odd harmonics of a tanh and no even ones; a clean layer has neither', () => {
  const drive = 4
  const theory = (n: number) => {
    let sum = 0
    for (let i = 0; i < 4096; i++) {
      const a = (2 * Math.PI * (i + 0.5)) / 4096
      sum += Math.tanh(drive * Math.sin(a)) * Math.sin(n * a)
    }
    return sum / 2048
  }
  const clean = render([HELD]), bent = render([{ ...HELD, drive }])
  const of = (x: Float32Array, n: number) => partial(x, 100 * n, 9600, 28800)
  for (const n of [3, 5, 7])
    assert.ok(Math.abs(db(of(bent, n) / of(bent, 1)) - db(theory(n) / theory(1))) < 0.2, `harmonic ${n} is ${db(of(bent, n) / of(bent, 1)).toFixed(1)} dB under the fundamental, a tanh puts it at ${db(theory(n) / theory(1)).toFixed(1)}`)
  assert.ok(db(theory(3) / theory(1)) > -12, 'the third harmonic of a driven tone is loud enough to carry a sub on a small speaker')
  for (const n of [2, 4]) assert.ok(db(of(bent, n) / of(bent, 1)) < -80, `even harmonic ${n} is present`)
  for (const n of [2, 3, 5]) assert.ok(db(of(clean, n) / of(clean, 1)) < -80, `the clean layer has harmonic ${n}`)
})

test('drive keeps a tone within 2.2 dB up to drive 4 and 4 dB at any drive, held or decaying, and never raises its peak', () => {
  for (const base of [HELD, PLUCK]) {
    const clean = render([base])
    for (const drive of [0.25, 1, 2, 4, 8, 24]) {
      const bent = render([{ ...base, drive }])
      const moved = 10 * Math.log10(energy(bent) / energy(clean))
      assert.ok(Math.abs(moved) <= (drive <= 4 ? 2.2 : 4), `drive ${drive} moves a ${base.freq} Hz layer ${moved.toFixed(2)} dB`)
      assert.ok(peakOf(bent) <= peakOf(clean), `drive ${drive} raises the peak`)
    }
  }
  const held = energy(render([{ ...HELD, drive: 6 }])) / energy(render([HELD]))
  const fading = energy(render([{ ...PLUCK, drive: 6 }])) / energy(render([PLUCK]))
  assert.ok(Math.abs(10 * Math.log10(held * fading)) < 0.3, 'the makeup sits midway between a held tone and a decaying one')
})

test('drive does not depend on gain: a layer twice as loud is the same wave doubled', () => {
  const a = render([{ ...PLUCK, drive: 5, gain: 0.2 }]), b = render([{ ...PLUCK, drive: 5, gain: 0.4 }])
  assert.ok(a.every((v, i) => Math.abs(v * 2 - b[i]) < 1e-6))
  assert.ok(Math.abs(shaper(1e-3).makeup * 1e-3 - 1) < 1e-3, 'a vanishing drive is a clean layer')
})

test('pan follows the equal-power law, holds the gate level wherever it sits, and its absence is one channel', () => {
  const centre = renderStereo([PLUCK])
  assert.equal(centre.right, centre.left)
  const zero = renderStereo([{ ...PLUCK, pan: 0 }])
  assert.equal(zero.right, zero.left, 'a pan of zero is no pan')
  for (const pan of [-1, -0.5, 0.25, 1]) {
    const { left, right } = renderStereo([{ ...PLUCK, pan }])
    const angle = ((pan + 1) * Math.PI) / 4
    assert.ok(Math.abs(Math.sqrt(energy(left) / energy(centre.left)) - Math.SQRT2 * Math.cos(angle)) < 1e-4, `left at pan ${pan}`)
    assert.ok(Math.abs(Math.sqrt(energy(right) / energy(centre.left)) - Math.SQRT2 * Math.sin(angle)) < 1e-4, `right at pan ${pan}`)
    assert.ok(Math.abs(measure({ left, right }).lufs - measure(centre).lufs) < 0.01, `the gate reads pan ${pan} as a different level`)
  }
  const hard = renderStereo([{ ...PLUCK, pan: -1 }])
  assert.ok(Math.abs(measure(hard).peak - measure(centre).peak - 3.01) < 0.01, 'a hard pan peaks 3 dB higher in its channel, and the gate sees it')
  assert.ok(measure(render([{ ...PLUCK, pan: -1 }])).lufs < measure(hard).lufs - 2.9, 'the mono fold-down under-reads a panned layer, which is why the gate measures both channels')
})

function decayTime(x: Float32Array, from: number): number {
  const back = new Float64Array(x.length - from)
  let sum = 0
  for (let i = x.length - 1; i >= from; i--) back[i - from] = sum += x[i] * x[i]
  const at = (level: number) => back.findIndex((v) => 10 * Math.log10(v / back[0]) <= level)
  return ((at(-35) - at(-5)) / RATE) * 2
}

test('a send returns a tail of its stated decay time, apart in the two channels, and the gate counts it', () => {
  const burst: Layer = { source: 'noise', attack: 1, decay: 20, level: 0, release: 5, gain: 0.3, filter: { type: 'bandpass', freq: 1500, q: 0.7 } }
  for (const kind of ['room', 'hall'] as const) {
    const dry = renderStereo([burst])
    const wet = renderStereo([{ ...burst, [kind]: 1 }])
    const end = dry.left.length
    assert.ok(wet.left.length >= end + SPACE[kind].seconds * RATE, `the ${kind} tail is cut short`)
    const tails = [wet.left, wet.right].map((side) => side.subarray(end))
    for (const tail of tails) {
      const seconds = decayTime(tail, 0)
      assert.ok(Math.abs(seconds / SPACE[kind].seconds - 1) < 0.15, `the ${kind} decays 60 dB in ${seconds.toFixed(2)}s, stated ${SPACE[kind].seconds}`)
    }
    const alike = tails[0].reduce((sum, v, i) => sum + v * tails[1][i], 0) / Math.sqrt(energy(tails[0]) * energy(tails[1]))
    assert.ok(Math.abs(alike) < 0.1, `the ${kind} is the same in both channels (correlation ${alike.toFixed(2)})`)
    const back = (energy(wet.left) + energy(wet.right)) / 2 / energy(dry.left) - 1
    assert.ok(back > 0.4 && back < 1.2, `a full ${kind} send returns ${back.toFixed(2)} of the layer's energy, where about as much again is meant`)
    const lift = measure(wet).lufs - measure(dry).lufs
    assert.ok(lift > 0.5 && lift < 3.5, `the gate reads a full ${kind} send ${lift.toFixed(1)} dB over the dry layer`)
    const half = (energy(renderStereo([{ ...burst, [kind]: 0.5 }]).left.subarray(end)) / energy(tails[0]))
    assert.ok(Math.abs(half - 0.25) < 0.01, `half a ${kind} send is not a quarter of the energy`)
  }
  assert.equal(render([{ ...burst, room: 0 }]).length, render([burst]).length, 'a send of zero is no send')
})

function bessel(n: number, x: number): number {
  let sum = 0
  for (let i = 0; i < 2048; i++) {
    const a = (Math.PI * (i + 0.5)) / 2048
    sum += Math.cos(n * a - x * Math.sin(a))
  }
  return sum / 2048
}

test('fm puts sidebands a modulator apart at the Bessel amplitudes, and its decay leaves the bare carrier', () => {
  const tone: Layer = { source: 'sine', freq: 3000, attack: 5, decay: 0, level: 1, sustain: 800, release: 50, gain: 1 }
  const steady = render([{ ...tone, fm: { ratio: 0.25, index: 1.5 } }])
  for (const n of [0, 1, 2])
    for (const hz of n ? [3000 - 750 * n, 3000 + 750 * n] : [3000]) {
      const got = partial(steady, hz, 9600, 28800), want = Math.abs(bessel(n, 1.5))
      assert.ok(Math.abs(got / want - 1) < 0.02, `the partial at ${hz} Hz is ${got.toFixed(4)}, theory says ${want.toFixed(4)}`)
    }
  assert.ok(partial(steady, 3375, 9600, 28800) < 1e-3, 'energy between the sidebands')
  const fading = render([{ ...tone, fm: { ratio: 0.25, index: 1.5, decay: 100 } }])
  assert.ok(partial(fading, 3750, 480, 1440) > 0.1, 'the sidebands are there at the strike')
  assert.ok(db(partial(fading, 3750, 9600, 28800) / partial(fading, 3000, 9600, 28800)) < -60, 'the sidebands outlive the index')
})

test('fm is for a sine carrier: on any other source the layer renders as if it had none', () => {
  for (const source of ['sawtooth', 'square', 'triangle', 'noise'] as const) {
    const plain: Layer = { source, freq: 220, attack: 2, decay: 100, level: 0, release: 20, gain: 0.3 }
    assert.deepEqual(render([{ ...plain, fm: { ratio: 2, index: 5, decay: 80 } }], 3), render([plain], 3), source)
  }
  assert.deepEqual(render([{ ...PLUCK, fm: { ratio: 2, index: 0 } }]), render([PLUCK]), 'an index of zero is no fm')
})
