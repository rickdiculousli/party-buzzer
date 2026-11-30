import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bandFile, CHARTS, isVoice, type Chart } from '../../client/band/charts.ts'
import { BEDS, flatten, type Bed } from '../../client/music.ts'
import type { Recipe } from '../../client/synth.ts'
import { live, pitchOf, players, score, sheet, slotOf, strudelOf, weights } from './sound.ts'

test('onsets in milliseconds become step weights that keep the timing, with a rest before a late start', () => {
  assert.deepEqual(weights([0, 130, 260, 390, 650], 2800), [13, 13, 13, 26, 215])
  assert.deepEqual(weights([870], 3200), [87, 233])
  assert.deepEqual(weights([0], 1000), [1])
})

const VOICE = Object.entries(CHARTS as Record<string, Chart>).find(([, chart]) => isVoice(chart))

const CUE: Recipe = [
  { source: 'noise', attack: 1, decay: 10, release: 5 },
  { source: 'sawtooth', freq: 261.63, attack: 5, decay: 100, release: 25 },
  { source: 'sawtooth', freq: 349.23, delay: 260, attack: 5, decay: 400, release: 115 },
  { source: 'sawtooth', freq: 440, delay: 267, attack: 5, decay: 400, release: 115 },
  { source: 'sine', freq: 130.81, freqTo: 65.41, delay: 260, attack: 1, decay: 40, release: 20 },
  { source: { file: bandFile('fanfare') }, delay: 260, level: 1, sustain: 300, release: 40 },
]

test('a recipe reads as notes: a layer\'s pitch from its frequency, and its steady tones as a chart', () => {
  assert.deepEqual(CUE.map(pitchOf), ['', 'C4', 'F4', 'A4', 'C3>C2', ''])
  assert.equal(strudelOf(CUE), 'setcpm(60/0.79)\n\nnote("c4@260 [f4,a4]@527")\n  .clip("0.5@260 0.99@527")')
  assert.equal(strudelOf(CUE.slice(0, 1)), null)
  assert.match(sheet(CUE)[5], /^  4 +tone sine +C3>C2 +260 +61 +a1 d40 l0 s0 r20/)
  assert.match(sheet(CUE)[6], /^  5 +file \S+ +\S+ +260 +340/)
})

test('a layer of a voice chart reads its slot as its pitch', { skip: !VOICE && 'charts.ts has no voice chart' }, () => {
  const [name, chart] = VOICE!
  if (!isVoice(chart)) return
  const layer = { source: { file: bandFile(name) }, head: chart.slotMs, level: 1, sustain: 300, release: 40 }
  assert.equal(slotOf(layer), chart.slots[1])
  assert.ok(pitchOf(layer))
})

test('a bed reads as players: each part, what plays it, its slots and its longest note', () => {
  for (const bed of Object.keys(BEDS) as Bed[]) {
    for (const row of players(bed, 1, 2)) assert.match(row, /^    \w+ +[\w-]+ +\d+ notes, longest \d+ ms \| (slots [\w -]+|[A-G][#\w+ >-]*|no pitch)$/)
    assert.match(score(bed, 0, 1)[0], /^    bar 1 \w+ +([A-G]#?\d@\d+ ?)+$/)
  }
})

test('the most voices at once come with when and what is sounding', () => {
  const most = live(flatten('tension', 2, 1, 1))
  assert.equal(Object.values(most.sounding).reduce((a, b) => a + b, 0), most.voices)
  assert.ok(most.voices >= 1 && most.atMs >= 0 && most.nodes >= most.voices)
})
