import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FLOOR, layoutsOf, periodOf, barText, barsText, control, eventsOf, grid, straightened, synthLayer, synthSound, type Event, type Layer, type Pick } from './groove/tune.ts'
import { loopConvolve } from './groove/room.ts'
import { bandGaps, noteGaps } from './groove/tone.ts'
import { grooveFile } from './bench/serve.ts'

const SIX = 15 / 90
const ev = (bar: number, step: number, layers: Layer[] = [{ source: 'sine', gain: 1 }]): Event => ({ bar, step, layers })

test('a bar is sixteen steps with runs of rests folded, and repeated bars are folded', () => {
  assert.equal(barText(['a', null, null, 'b', ...Array<null>(12).fill(null)]), '[a ~@2 b ~@12]')
  assert.equal(barsText(['[a]', '[a]', '[b]', '[a]']), '<[a]!2 [b] [a]>')
  assert.equal(barsText(['[a]', '[a]']), '[a]')
})

test('a note on a swung sixteenth keeps its step, and simultaneous notes make a chord', () => {
  const played = [[{ t: 3 * SIX + 0.2 * SIX, part: 'p', layers: [] }, { t: 4 * SIX, part: 'p', layers: [] }]]
  assert.deepEqual(eventsOf(played, 'p', SIX).map((e) => e.step), [3, 4])
  assert.equal(grid([ev(0, 0, [{ source: 'sine', freq: 2 }]), ev(0, 0, [{ source: 'sine', freq: 1 }]), ev(0, 5)], 1, (e) => String(e.layers[0].freq ?? 9)), '[[1,2] ~@4 9 ~@10]')
})

test('a control the sequencer sets by step is written for one bar; one it sets by bar is written for every bar', () => {
  const byStep = [ev(0, 0), ev(1, 0), ev(1, 8)]
  assert.equal(control(byStep, 2, (e) => (e.step === 8 ? 0.5 : 1)), '"[1 ~@7 0.5 ~@7]"')
  assert.equal(control(byStep, 2, (e) => (e.bar === 1 && e.step === 0 ? 0.5 : 1)), '"<[1 ~@15] [0.5 ~@7 1 ~@7]>"')
  assert.equal(control(byStep, 2, () => 0.3), '0.3')
  assert.throws(() => control([ev(0, 0), ev(0, 0, [{ source: 'sine', gain: 2 }])], 1, (e) => e.layers[0].gain!), /split them into lines/)
})

test('a driven synth keeps its drive in its sound and takes each note\'s level after it in the score, as the game does', () => {
  const pick: Pick = { part: 'bass', name: 'bass', voice: '', notes: [], slots: [], holdMs: 0, chartMs: 0, slotGain: [], level: 2, volume: 0 }
  const note = (gain: number): Layer => ({ source: 'sawtooth', freq: 110, attack: 6, decay: 160, level: 0.7, sustain: 600, release: 79, gain, drive: 1.5 })
  const events = [ev(0, 0, [note(0.2)]), ev(0, 8, [note(0.1)])]
  assert.match(synthLayer(pick, events, 1, 4), /\.gain\(1\)\.postgain\("\[1 ~@7 0\.5 ~@7\]"\).*\.apply\(bass\)$/)
  const sound = synthSound(pick, events, 1)
  assert.match(sound.voice, /\.distort\("1\.609\d*:1:soft"\)$/)
  assert.equal(sound.level, 2)
})

test('the groove page reads only its own files', () => {
  assert.deepEqual(grooveFile('/game.keys.full.flac'), { path: 'game.keys.full.flac', type: 'audio/flac' })
  assert.deepEqual(grooveFile('/tune.json?x=1'), { path: 'tune.json', type: 'application/json' })
  assert.deepEqual(grooveFile('/strudel.melody_full.flac'), { path: 'strudel.melody_full.flac', type: 'audio/flac' })
  for (const bad of ['/../tones/groove/tones.json', '/levels.json', '/a/b.flac', '/x.wav']) assert.equal(grooveFile(bad), null, bad)
})

test('a curved fall becomes a straight one that carries the same energy, and the hold after it makes up the rest', () => {
  const energy = (from: number, to: number, ms: number, curved: boolean) => {
    let e = 0
    for (let t = 0; t < ms; t += 0.001) { const v = curved ? from * (to / from) ** (t / ms) : from + ((to - from) * t) / ms; e += v * v * 0.001 }
    return e
  }
  const l: Layer = { source: 'sine', decay: 14, level: 0.3, release: 10 }
  const { decay, release } = straightened(l)
  assert.ok(Math.abs(energy(1, 0.3, 14, true) - (energy(1, 0.3, decay, false) + 0.09 * (14 - decay))) < 0.01)
  assert.ok(Math.abs(energy(0.3, FLOOR, 10, true) - energy(0.3, 0, release, false)) < 0.01)
  assert.ok(straightened({ source: 'noise', decay: 9.1, level: 0 }).decay < 9.1 / 3)
})

test('the room is a loop: its tail comes round to the loop\'s start', () => {
  const x = new Float32Array(8), h = new Float32Array([1, 0.5, 0.25])
  x[6] = 1
  assert.deepEqual([...loopConvolve(x, h)].map((v) => Math.round(v * 1000) / 1000 + 0), [0.25, 0, 0, 0, 0, 0, 1, 0.5])
})

test('a copy 2 dB louder sits 2 dB off on every note and in every band', () => {
  const rate = 48000, n = rate * 4, game = new Float32Array(n)
  let seed = 1
  for (const at of [0, 1, 2, 3]) for (let i = 0; i < 4800; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; game[at * rate + i] = (seed / 2 ** 32 - 0.5) * Math.exp(-i / 800) }
  const mine = game.map((v) => v * 10 ** (2 / 20))
  for (const g of noteGaps(game, mine, rate, [0, 1000, 2000, 3000], 4000)) assert.ok(Math.abs(g.gap - 2) < 1e-6)
  for (const b of bandGaps(game, mine, rate)) assert.ok(Math.abs(b.gap - 2) < 1e-6)
})

test('a bigger band\'s extra notes are their own layer when the sizes nest, and each size has its own layer when they do not', () => {
  const at = (step: number, gain = 1): Event => ({ bar: 0, step, layers: [{ source: 'sine', gain }] })
  const nested = layoutsOf('hat', 'shaker', { quiet: [], bass: [], drums: [at(0)], full: [at(0), at(3)] }, 1)
  assert.deepEqual(nested.map((l) => [l.name, l.sizes.join()]), [['shaker', 'drums,full'], ['shaker_full', 'full']])
  const apart = layoutsOf('mallet', 'melody', { quiet: [at(0), at(3)], bass: [at(0), at(3)], drums: [at(0), at(2)], full: [at(0), at(2), at(5)] }, 1)
  assert.deepEqual(apart.map((l) => [l.name, l.sizes.join(), l.events.length]), [['melody_quiet_bass', 'quiet,bass', 2], ['melody_drums', 'drums', 2], ['melody_full', 'full', 3]])
})

test('the steps a layer plays the same every bar become a one-bar loop beside the rest', () => {
  const ev = (bar: number, step: number): Event => ({ bar, step, layers: [{ source: 'noise', gain: 1 }] })
  const events = [0, 1, 2, 3].flatMap((b) => [ev(b, 0), ev(b, 8), ...(b === 2 ? [ev(b, 3)] : [])])
  const layers = layoutsOf('kick', 'beat head', { quiet: [], bass: [], drums: events, full: events }, 4)
  assert.deepEqual(layers.map((l) => [l.name, l.bars, l.events.length]), [['beat_head_beat', 1, 8], ['beat_head', 4, 1]])
  assert.equal(periodOf([0, 1, 2, 3].map((b) => ev(b, b % 2 ? 4 : 0)), 4), 2)
})
