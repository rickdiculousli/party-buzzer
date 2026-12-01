import { test } from 'node:test'
import assert from 'node:assert/strict'
import { barText, barsText, control, eventsOf, grid, synthLayer, type Event, type Layer, type Pick } from './groove/tune.ts'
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

test('a driven synth keeps its drive fixed and takes each note\'s level after it, as the game does', () => {
  const pick: Pick = { part: 'bass', name: 'bass', voice: '', notes: [], holdMs: 0, chartMs: 0, slotGain: [], level: 2 }
  const note = (gain: number): Layer => ({ source: 'sawtooth', freq: 110, attack: 6, decay: 160, level: 0.7, sustain: 600, release: 79, gain, drive: 1.5 })
  const text = synthLayer(pick, [ev(0, 0, [note(0.2)]), ev(0, 8, [note(0.1)])], 1, 4)
  assert.match(text, /\.gain\(1\)\.distort\("1\.609\d*:1:soft"\)/)
  assert.match(text, /\.postgain\("\[2 ~@7 1 ~@7\]"\)/)
})

test('the groove page reads only its own files', () => {
  assert.deepEqual(grooveFile('/game.keys.full.flac'), { path: 'game.keys.full.flac', type: 'audio/flac' })
  assert.deepEqual(grooveFile('/tune.json?x=1'), { path: 'tune.json', type: 'application/json' })
  for (const bad of ['/../tones/groove/tones.json', '/levels.json', '/a/b.flac', '/x.wav']) assert.equal(grooveFile(bad), null, bad)
})
