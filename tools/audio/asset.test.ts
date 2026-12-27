import test from 'node:test'
import assert from 'node:assert/strict'
import { CORE_CATALOG } from '../../client/audio/catalog.ts'
import { LIMITER } from '../../client/audio/engine.ts'
import { CORE_SPECS } from '../../client/audio/kits/index.ts'
import {
  AIR_SLACK_PHON,
  TIERS,
  TRIM_MAX_PHON,
  TWICE_AS_LOUD_PHON,
  slackPhon,
  targetPhon,
} from '../../client/audio/spec.ts'
import { flatten, type Bed } from '../../client/music.ts'
import { NOISE, SPACE, noiseTable, shaper, type Layer, type Recipe } from '../../client/synth.ts'
import { tickCue, tickGain } from '../../shared/choreography.ts'
import {
  BED_CEILING,
  BED_LEVELS,
  DRAWS,
  RATE,
  SLACK,
  decodeWav,
  drawn,
  encodeWav,
  fileAudio,
  implied,
  judgeCrossOverlap,
  masking,
  measure,
  mono,
  phonOf,
  render,
  renderBedStereo,
  renderStereo,
  stereo,
  translation,
  truePeak,
  type OverlapCase,
  type Pcm,
} from './dsp.ts'

const TAU = 2 * Math.PI
const make = (seconds: number, fn: (t: number, i: number) => number) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => fn(i / RATE, i))
const sine = (hz: number, amp: number, seconds = 1) =>
  make(seconds, (t) => amp * Math.sin(TAU * hz * t) * Math.min(1, t / 0.005, (seconds - t) / 0.005))
const near = (actual: number, wanted: number, slack: number, what: string) =>
  assert.ok(Math.abs(actual - wanted) <= slack, `${what}: ${actual}, wanted ${wanted} within ${slack}`)

function cueLevel(recipe: Recipe): { phon: number; peak: number } {
  const takes = (drawn(recipe) ? Array.from({ length: DRAWS }, (_, i) => i + 1) : [1]).map((seed) => renderStereo(recipe, seed))
  const phon = takes.map(phonOf).sort((a, b) => a - b)[takes.length >> 1]!
  return { phon, peak: Math.max(...takes.map((t) => measure(t).peak)) }
}

const CATALOG_LEVELS = new Map(CORE_CATALOG.list().map((entry) => [entry.id, cueLevel(entry.recipe)]))

test('every catalog cue hits its declared tier or own level in phon and stays under the limiter ceiling', () => {
  assert.ok(TIERS.hero > TIERS.event && TIERS.event > TIERS.signal && TIERS.signal > TIERS.foley && TIERS.foley > TIERS.air)
  assert.ok(TIERS.hero - TIERS.foley <= TWICE_AS_LOUD_PHON)
  for (const spec of CORE_SPECS) {
    if ('tier' in spec.level && spec.level.trimPhon !== undefined) {
      assert.ok(spec.level.trimPhon < 0 && spec.level.trimPhon >= -TRIM_MAX_PHON, `${spec.id} trim ${spec.level.trimPhon}`)
    }
    const { phon, peak } = CATALOG_LEVELS.get(spec.id)!
    assert.ok(
      Math.abs(phon - targetPhon(spec)) <= slackPhon(spec),
      `${spec.id} reads ${phon.toFixed(1)} phon, target ${targetPhon(spec)} (±${slackPhon(spec)})`,
    )
    assert.ok(
      peak <= LIMITER.threshold - 0.25,
      `${spec.id} peaks at ${peak.toFixed(2)} dBTP against ${LIMITER.threshold} dBFS limiter`,
    )
  }
})

test('hero and event cues are deterministic across plays and every card-in-flight cue is a low soft whoosh', () => {
  for (const spec of CORE_SPECS) {
    const recipe = CORE_CATALOG.get(spec.id)!.recipe
    if ('tier' in spec.level && (spec.level.tier === 'hero' || spec.level.tier === 'event')) {
      assert.ok(!drawn(recipe), `${spec.id} has an unheaded noise layer`)
    }
  }
  for (const cue of ['poker-deal', 'poker-fold', 'poker-flip', 'poker-puft'] as const) {
    const recipe = CORE_CATALOG.get(cue)!.recipe
    assert.equal(recipe.length, 1, `${cue} has ${recipe.length} layers`)
    const [l] = recipe
    assert.equal(l!.source, 'noise', cue)
    assert.equal(l!.filter?.type, 'lowpass', cue)
    assert.ok(Math.max(l!.filter?.freq ?? Infinity, l!.filter?.freqTo ?? 0) <= 400, `${cue} opens lowpass over 400 Hz`)
    assert.ok(!l!.sustain && !l!.level, `${cue} holds a level`)
    assert.ok(CATALOG_LEVELS.get(cue)!.phon <= TIERS.air + AIR_SLACK_PHON, `${cue} exceeds air tier`)
  }
})

test('every catalog file layer round-trips accurately from disk and stereo panning folds cleanly', () => {
  for (const file of new Set(CORE_CATALOG.list().flatMap((e) => e.files))) {
    const pcm = fileAudio(file)
    assert.equal(pcm.rate, RATE)
    const fileMs = (pcm.left.length / RATE) * 1000
    const headMs = Math.min(100, Math.floor(fileMs / 4))
    const ms = Math.min(400, Math.floor(fileMs - headMs))
    const { left, right } = renderStereo([{ source: { file }, level: 1, sustain: ms, release: 0, gain: 1, head: headMs }])
    const from = Math.round((headMs / 1000) * RATE)
    let off = 0
    let energy = 0
    for (let i = 0; i < (ms / 1000) * RATE; i++) {
      off = Math.max(off, Math.abs(left[i]! - pcm.left[from + i]!), Math.abs(right[i]! - pcm.right[from + i]!))
      energy += pcm.left[from + i]! ** 2
    }
    assert.ok(energy > 0, `${file} is silent after ${headMs} ms`)
    assert.ok(off < 1e-6, `${file} differs by ${off}`)
  }
  const fanfare = '/sounds/show/fanfare.flac'
  const pcm = fileAudio(fanfare)
  const hard = renderStereo([{ source: { file: fanfare }, level: 1, sustain: 400, release: 0, gain: 1, pan: -1 }])
  for (const i of [9600, 14400]) {
    assert.ok(Math.abs(hard.left[i]! - (pcm.left[i]! + pcm.right[i]!)) < 1e-6)
    assert.equal(hard.right[i], 0)
  }
})

test('beds hit BED_LEVELS empty and full under BED_CEILING, tension climbs evenly, and countdown ticks grow smoothly', () => {
  for (const [bed, levels] of Object.entries(BED_LEVELS) as [Bed, [number, number]][]) {
    levels.forEach((target, intensity) => {
      const phon = phonOf(renderBedStereo(bed, intensity, 8))
      assert.ok(Math.abs(phon - target) <= SLACK, `${bed}@${intensity} is ${phon.toFixed(1)} phon, target ${target}`)
      assert.ok(phon <= BED_CEILING, `${bed}@${intensity} exceeds BED_CEILING`)
    })
  }
  const [from, to] = BED_LEVELS.tension
  const heard = Array.from({ length: 11 }, (_, k) => phonOf(renderBedStereo('tension', k / 10, 2)))
  heard.forEach((phon, k) => {
    const straight = from + ((to - from) * k) / 10
    assert.ok(Math.abs(phon - straight) <= SLACK, `${k * 10}% tension is ${phon.toFixed(1)} phon, straight ${straight.toFixed(1)}`)
  })
  assert.ok(to - from >= TWICE_AS_LOUD_PHON)
  for (const seconds of [15, 25, 45]) {
    const steps = Array.from({ length: seconds - 1 }, (_, k) => {
      const left = seconds - 1 - k
      const cue = tickCue(left)
      const tick = cue ? CORE_CATALOG.get(cue)!.recipe.map((l) => ({ ...l, gain: (l.gain ?? 1) * tickGain(left) })) : []
      return phonOf(renderStereo([...flatten('tension', 1, k / seconds), ...tick]))
    })
    steps.forEach((phon, k) => {
      assert.ok(k === 0 || phon - steps[k - 1]! <= 4.5, `${seconds - 1 - k}s left of ${seconds}s jumped ${(phon - steps[k - 1]!).toFixed(1)} phon`)
    })
  }
})

test('DSP invariants: truePeak, drive, pan, reverb sends, FM sidebands, WAV round-trip, stereo, translation, masking', () => {
  const between = Float32Array.from({ length: 4800 }, (_, i) => Math.sin((Math.PI / 2) * i + Math.PI / 4))
  near(Math.max(...between), Math.SQRT1_2, 1e-6, 'sample peak')
  assert.ok(Math.abs(20 * Math.log10(truePeak(between))) < 0.2)

  const hiss: Layer = { source: 'noise', attack: 0, decay: 0, level: 1, sustain: 20, release: 0, gain: 1 }
  const table = noiseTable()
  assert.equal(table.length, NOISE.rate)
  const at = render([{ ...hiss, head: 250 }], 1)
  near(at[100]! / table[12100]!, 1, 1e-3, 'headed noise reads noiseTable')
  assert.deepEqual(render([{ ...hiss, head: 250 }], 7), at)
  assert.notDeepEqual(render([hiss], 1), render([hiss], 2))

  const pluck: Layer = { source: 'sine', freq: 220, attack: 2, decay: 200, level: 0, release: 40, gain: 0.3 }
  const energy = (x: Float32Array) => x.reduce((s, v) => s + v * v, 0)
  const centre = renderStereo([pluck])
  assert.equal(centre.right, centre.left)
  for (const pan of [-1, -0.5, 0.25, 1]) {
    const panned = renderStereo([{ ...pluck, pan }])
    near(measure(panned).lufs, measure(centre).lufs, 0.02, `pan ${pan} LUFS`)
  }
  assert.ok(Math.abs(shaper(1e-3).makeup * 1e-3 - 1) < 1e-3)

  const burst: Layer = { source: 'noise', attack: 1, decay: 20, level: 0, release: 5, gain: 0.3, filter: { type: 'bandpass', freq: 1500, q: 0.7 } }
  for (const kind of ['room', 'hall'] as const) {
    const dry = renderStereo([burst])
    const wet = renderStereo([{ ...burst, [kind]: 1 }])
    assert.ok(wet.left.length >= dry.left.length + SPACE[kind].seconds * RATE)
    assert.ok(energy(wet.left) > energy(dry.left))
  }

  const left = sine(440, 0.5, 0.1)
  const right = sine(660, 0.25, 0.1)
  const back = decodeWav(encodeWav({ rate: RATE, left, right }))
  assert.equal(back.rate, RATE)
  near(back.left[1000]!, left[1000]!, 1 / 32000, 'wav left')
  near(back.right[1000]!, right[1000]!, 1 / 32000, 'wav right')

  const s = sine(500, 0.3, 0.5)
  assert.ok(stereo({ rate: RATE, left: s, right: s.map((v) => -v) }).monoLossDb < -40)
  assert.equal(translation(mono(sine(60, 0.5), RATE)).laptop.weight, 'lost')
  const rich = make(1, (t) => 0.4 * Math.sin(TAU * 60 * t) + 0.2 * Math.sin(TAU * 180 * t) + 0.2 * Math.sin(TAU * 240 * t) + 0.2 * Math.sin(TAU * 300 * t))
  assert.ok((implied(rich, RATE, 170) ?? -99) > -12)
  assert.equal(translation(mono(rich, RATE)).laptop.weight, 'implied')

  const cue = mono(sine(1000, 0.1), RATE)
  near(masking(cue, mono(sine(1100, 0.01), RATE)).marginDb.mid, 20, 1, 'masking margin')
})

const OVERLAPS: OverlapCase[] = [
  { id: 'open+phone-open', members: [{ sound: 'open' }, { sound: 'phone-open', on: 'phone' }] },
  { id: 'leader>phone-up', members: [{ sound: 'leader' }, { sound: 'phone-up', at: 1000, on: 'phone' }] },
  { id: 'penalty+phone-out', members: [{ sound: 'penalty' }, { sound: 'phone-out', at: 260, on: 'phone' }] },
  { id: 'award+phone-award', members: [{ sound: 'award' }, { sound: 'phone-award', at: 260, on: 'phone' }] },
  { id: 'award+climb', members: [{ sound: 'award' }, { sound: 'climb', at: 500 }], inside: [['climb', 'award']] },
  { id: 'leader+stamp', members: [{ sound: 'leader' }, { sound: 'stamp', at: 300 }, { sound: 'stamp', at: 400 }] },
  { id: 'time-up+leader', members: [{ sound: 'time-up' }, { sound: 'leader', at: 170 }] },
  { id: 'tug-win', members: [{ sound: 'stamp', rate: 1.335 }, { sound: 'podium', at: 115 }, { sound: 'award', at: 800 }] },
  { id: 'finale', members: [{ sound: 'podium' }, { sound: 'podium', rate: 1.122, at: 2500 }, { sound: 'fanfare', at: 5000 }] },
  { id: 'sketch-turn+sketch-yours', members: [{ sound: 'sketch-turn' }, { sound: 'sketch-yours', on: 'phone' }], land: [['sketch-yours', 'sketch-turn']] },
  { id: 'sketch-last-guess', members: [{ sound: 'sketch-got' }, { sound: 'sketch-all', at: 110 }, { sound: 'sketch-right', on: 'phone' }], land: [['sketch-right', 'sketch-got']] },
  { id: 'poker-pot', members: [{ sound: 'poker-win' }, { sound: 'poker-sweep' }, { sound: 'poker-push', at: 650 }] },
  { id: 'poker-next-hand', members: [{ sound: 'poker-bust' }, { sound: 'poker-puck' }, { sound: 'poker-level', at: 700 }] },
  { id: 'poker-street', members: [{ sound: 'poker-sweep' }, { sound: 'poker-deal' }, { sound: 'poker-chips', at: 560 }, { sound: 'poker-flip', at: 910 }] },
  { id: 'poker-allin', members: [{ sound: 'poker-allin' }, { sound: 'poker-chips', at: 700 }] },
  { id: 'poker-final', members: [{ sound: 'poker-bust' }, { sound: 'poker-final', at: 300 }] },
]

test('cross-surface and concurrent cue pairs stay clash-free and under limiter ceiling', () => {
  const rendered = new Map<string, Pcm>()
  const resolve = (sound: string): Pcm => {
    const known = rendered.get(sound)
    if (known) return known
    const pcm: Pcm = { rate: RATE, ...renderStereo(CORE_CATALOG.get(sound)!.recipe) }
    rendered.set(sound, pcm)
    return pcm
  }
  for (const overlap of OVERLAPS) {
    const fails = judgeCrossOverlap(overlap, resolve).filter((r) => r.status === 'fail')
    assert.deepEqual(
      fails.map((f) => f.text),
      [],
      overlap.id,
    )
  }
})
