import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tickCue, tickGain } from '../client/board-cues.ts'
import { HEARD_ON, RECIPES, filesOf } from '../client/cues.ts'
import { flatten, type Bed } from '../client/music.ts'
import { LIMITER } from '../client/sound.ts'
import { NOISE, SPACE, noiseTable, shaper, type Layer, type Recipe } from '../client/synth.ts'
import { AIR_SLACK, BED_CEILING, BED_LEVELS, GOLDEN, RATE, SLACK, STANDARD, TIERS, TRIM, TRIM_MOST, TWICE_AS_LOUD, drawn, fileAudio, phonOf, rescaled, scaleTo, slackOf, targetOf, truePeak, fingerprint, level, measure, render, renderBedStereo, renderStereo, sustained } from './loudness.ts'
import { live, soundingText } from './qa/sound.ts'

const LEVELS = Object.fromEntries(Object.entries(RECIPES as Record<string, Recipe>).map(([cue, recipe]) => [cue, level(recipe)]))

test('every cue is as loud as its tier to a listener, not only on a meter', () => {
  for (const [cue, { phon }] of Object.entries(LEVELS)) {
    const tier = STANDARD[cue]
    assert.ok(tier, `${cue} has no level in client/cues.ts`)
    assert.ok(Math.abs(phon - targetOf(cue)!) <= slackOf(cue), `${cue} is ${phon.toFixed(1)} phon, its ${typeof tier === 'number' ? 'own level' : `${tier} tier`}${TRIM[cue] ? ' and trim' : ''} put it at ${targetOf(cue)}: npm run loudness -- --apply`)
  }
})

test('the loudest cue is at most twice as loud as one that repeats, and a trim only turns a cue down', () => {
  assert.ok(TIERS.hero > TIERS.event && TIERS.event > TIERS.signal && TIERS.signal > TIERS.foley && TIERS.foley > TIERS.air)
  assert.ok(TIERS.hero - TIERS.foley <= TWICE_AS_LOUD, `hero is ${TIERS.hero - TIERS.foley} phon over foley`)
  for (const [cue, trim] of Object.entries(TRIM)) assert.ok(trim < 0 && trim >= -TRIM_MOST, `${cue} is trimmed by ${trim}`)
})

test('the bench judges by the gate\'s standard: its tier levels and each cue\'s tier are the gate\'s', () => {
  const rules = JSON.parse(readFileSync(new URL('./qa/bench/rules.json', import.meta.url), 'utf8')) as { tiers: Record<string, number>; sounds: Record<string, { tier?: string }> }
  assert.deepEqual(rules.tiers, TIERS)
  for (const [cue, tier] of Object.entries(STANDARD)) assert.equal(rules.sounds[cue]?.tier, typeof tier === 'number' ? undefined : tier, `${cue}'s tier in rules.json`)
  for (const cue of Object.keys(TRIM)) assert.ok(typeof STANDARD[cue] === 'string', `${cue} has a trim and no tier`)
})

test('the bench and the game agree on which surface plays each cue', () => {
  const rules = JSON.parse(readFileSync(new URL('./qa/bench/rules.json', import.meta.url), 'utf8')) as { sounds: Record<string, { on?: string }> }
  for (const cue of Object.keys(RECIPES)) assert.equal(rules.sounds[cue]?.on ?? 'board', HEARD_ON[cue] ?? 'board', `${cue}'s surface in rules.json`)
})

test('no cue alone reaches the limiter: every true peak stays a quarter decibel under its threshold, on every noise draw tried', () => {
  for (const [cue, { peak }] of Object.entries(LEVELS))
    assert.ok(peak <= LIMITER.threshold - 0.25, `${cue} peaks at ${peak.toFixed(2)} dBTP against a ${LIMITER.threshold} dBFS limiter`)
})

test('a card in flight is one low, soft whoosh: noise through a lowpass under 400 Hz, never held, with no bright layer', () => {
  for (const cue of ['poker-deal', 'poker-fold', 'poker-flip', 'poker-puft']) {
    const recipe = (RECIPES as Record<string, Recipe>)[cue]
    assert.equal(recipe.length, 1, `${cue} has ${recipe.length} layers`)
    const [l] = recipe
    assert.equal(l.source, 'noise', cue)
    assert.equal(l.filter?.type, 'lowpass', cue)
    assert.ok(Math.max(l.filter?.freq ?? Infinity, l.filter?.freqTo ?? 0) <= 400, `${cue} opens its lowpass over 400 Hz`)
    assert.ok(!l.sustain && !l.level, `${cue} holds a level`)
    assert.ok(LEVELS[cue].phon <= TIERS.air + AIR_SLACK, `${cue} is ${LEVELS[cue].phon.toFixed(1)} phon, over the air tier`)
  }
})

test('the peak is a true peak: a tone peaking between samples reads its own height, not the samples\'', () => {
  const between = Float32Array.from({ length: 4800 }, (_, i) => Math.sin(Math.PI / 2 * i + Math.PI / 4))
  assert.ok(Math.abs(Math.max(...between) - Math.SQRT1_2) < 1e-6)
  assert.ok(Math.abs(20 * Math.log10(truePeak(between))) < 0.2, `reads ${(20 * Math.log10(truePeak(between))).toFixed(2)} dB`)
})

test('a hero or event cue is the same samples on every play: each of its noise layers has a starting place', () => {
  for (const [cue, recipe] of Object.entries(RECIPES as Record<string, Recipe>))
    if (STANDARD[cue] === 'hero' || STANDARD[cue] === 'event') assert.ok(!drawn(recipe), `${cue} has a noise layer with no head: its peak is a draw`)
})

test('a noise layer with a head reads the engine\'s table from there; without one it starts where the draw says', () => {
  const hiss: Layer = { source: 'noise', attack: 0, decay: 0, level: 1, sustain: 20, release: 0, gain: 1 }
  const table = noiseTable()
  assert.equal(table.length, NOISE.rate)
  assert.equal(RATE, NOISE.rate, 'the model renders at the rate the table is made at')
  const at = render([{ ...hiss, head: 250 }], 1)
  for (const i of [100, 500, 900]) assert.ok(Math.abs(at[i] / table[12000 + i] - 1) < 1e-3, `sample ${i} is not the table's`)
  assert.deepEqual(render([{ ...hiss, head: 250 }], 7), at, 'a headed layer changed with the draw')
  assert.notDeepEqual(render([hiss], 1), render([hiss], 2), 'two draws of a free layer are the same')
  const wrapped = render([{ ...hiss, head: 999 }], 1)
  assert.ok(Math.abs(wrapped[100] / table[(47952 + 100) % 48000] - 1) < 1e-3, 'the table does not loop')
})

test('the level counts a short burst as quieter than a held tone, as the ear does', () => {
  const tone = (ms: number) => Float32Array.from({ length: RATE }, (_, i) => (i < (ms / 1000) * RATE ? 0.1 * Math.sin((2 * Math.PI * 1000 * i) / RATE) : 0))
  const held = measure(tone(800)).lufs
  assert.ok(Math.abs(held - -23) < 0.3, `a held 1 kHz tone at -20 dBFS reads ${held.toFixed(1)}`)
  assert.ok(Math.abs(measure(tone(20)).lufs - held - -7.4) < 0.5, `a 20 ms burst reads ${(measure(tone(20)).lufs - held).toFixed(1)} against the held tone`)
  assert.ok(Math.abs(measure(tone(100)).lufs - held - -2) < 0.3, 'a 100 ms burst reads 2 dB under')
})

test('each bed reaches its level, empty and full, at or under the foley tier, with few voices at once', () => {
  for (const [bed, levels] of Object.entries(BED_LEVELS) as [Bed, number[]][])
    levels.forEach((target, intensity) => {
      const samples = renderBedStereo(bed, intensity, 8)
      const phon = phonOf(samples)
      assert.ok(Math.abs(phon - target) <= SLACK, `${bed} at ${intensity} reaches ${phon.toFixed(1)} phon, its level is ${target}`)
      assert.ok(phon <= BED_CEILING, `${bed} at ${intensity} reaches ${phon.toFixed(1)} phon, over the foley cues that play on it`)
      if (bed === 'groove') return
      const most = live(flatten(bed, 8, intensity))
      assert.ok(most.voices <= 14, `${bed} at ${intensity} sounds ${soundingText(most)}`)
    })
})

test('a countdown grows by the same amount in every fifth of its time', () => {
  const [from, to] = BED_LEVELS.tension
  const heard = Array.from({ length: 11 }, (_, k) => phonOf(renderBedStereo('tension', k / 10, 2)))
  heard.forEach((phon, k) => {
    const straight = from + ((to - from) * k) / 10
    assert.ok(Math.abs(phon - straight) <= SLACK, `${k * 10}% in it reaches ${phon.toFixed(1)} phon, an even build is at ${straight.toFixed(1)}`)
  })
  assert.ok(to - from >= TWICE_AS_LOUD, 'it ends at least twice as loud as it starts')
})

test('the ticks grow into a countdown: no second of it jumps', () => {
  for (const seconds of [15, 25, 45]) {
    const heard = Array.from({ length: seconds - 1 }, (_, k) => {
      const left = seconds - 1 - k, cue = tickCue(left)
      const tick = cue ? RECIPES[cue].map((l) => ({ ...l, gain: (l.gain ?? 1) * tickGain(left) })) : []
      return phonOf(renderStereo([...flatten('tension', 1, k / seconds), ...tick]))
    })
    heard.forEach((phon, k) => assert.ok(k === 0 || phon - heard[k - 1]! <= 4.5, `${seconds - 1 - k} s left of ${seconds}: up ${(phon - heard[k - 1]!).toFixed(1)} phon in one second`))
  }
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
    assert.ok(lift >= (kind === 'room' ? 0.3 : 0) && lift < 3.5, `the gate reads a full ${kind} send ${lift.toFixed(1)} dB over the dry layer: a room's return lands inside the ear's 100ms, a hall's is spread past it`)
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

test('a file layer at rate 1 under a flat envelope comes back as the file itself, and from its head when it has one', () => {
  for (const name of new Set(Object.values(RECIPES as Record<string, Recipe>).flatMap(filesOf))) {
    const pcm = fileAudio(name)
    assert.equal(pcm.rate, RATE)
    const fileMs = (pcm.left.length / RATE) * 1000, headMs = Math.min(100, Math.floor(fileMs / 4)), ms = Math.min(400, Math.floor(fileMs - headMs))
    const { left, right } = renderStereo([{ source: { file: name }, level: 1, sustain: ms, release: 0, gain: 1, head: headMs }])
    const from = Math.round((headMs / 1000) * RATE)
    let off = 0, energy = 0
    for (let i = 0; i < (ms / 1000) * RATE; i++) {
      off = Math.max(off, Math.abs(left[i] - pcm.left[from + i]), Math.abs(right[i] - pcm.right[from + i]))
      energy += pcm.left[from + i] ** 2
    }
    assert.ok(energy > 0, `${name} is silent after ${headMs} ms`)
    assert.ok(off < 1e-6, `${name} comes back ${off} away from its file`)
  }
})

test('a stereo file layer pans as a stereo source: hard left folds both channels into one, without the lift a mono layer gets', () => {
  const file = '/sounds/show/fanfare.flac', pcm = fileAudio(file)
  const hard = renderStereo([{ source: { file }, level: 1, sustain: 400, release: 0, gain: 1, pan: -1 }])
  for (const i of [9600, 14400]) {
    assert.ok(Math.abs(hard.left[i] - (pcm.left[i] + pcm.right[i])) < 1e-6)
    assert.equal(hard.right[i], 0)
  }
})

test('a cue is put on its tier by its band layers alone: the file layers move and the synthesized ones stay', () => {
  const cue: Recipe = [
    { source: { file: '/sounds/poker/poker-drumroll.wav' }, level: 1, sustain: 200, release: 60, gain: 0.1 },
    { source: 'sine', freq: 660, attack: 2, decay: 200, release: 50, gain: 0.02 },
  ]
  const by = scaleTo(cue, 60, true)!
  const moved: Recipe = [{ ...cue[0], gain: Number((0.1 * by).toPrecision(3)) }, cue[1]]
  assert.ok(Math.abs(level(moved).phon - 60) < 0.1, `reads ${level(moved).phon.toFixed(2)} phon`)
  assert.equal(scaleTo([cue[1]], 60, true), null)
  assert.equal(scaleTo([cue[0], { ...cue[1], gain: 0.9 }], 40, true), null)
  const text = '  "a": [{"source": {"file": "/x.wav"}, "gain": 0.5},{"source": "sine", "gain": 0.25}],\n'
  assert.equal(rescaled(text, 'a', 2, true), text.replace('0.5', '1'))
  assert.equal(rescaled(text, 'a', 2), text.replace('0.5', '1').replace('0.25', '0.5'))
  assert.equal(rescaled(text, 'b', 2), null)
})
