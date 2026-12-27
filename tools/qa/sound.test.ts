import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatten } from '../../client/music.ts'
import type { Recipe } from '../../client/synth.ts'
import { live, pitchOf, players, score, sheet } from './sound.ts'

const CUE: Recipe = [
  { source: 'noise', attack: 1, decay: 10, release: 5 },
  { source: 'sawtooth', freq: 261.63, attack: 5, decay: 100, release: 25 },
  { source: 'sawtooth', freq: 349.23, delay: 260, attack: 5, decay: 400, release: 115 },
  { source: 'sawtooth', freq: 440, delay: 267, attack: 5, decay: 400, release: 115 },
  { source: 'sine', freq: 130.81, freqTo: 65.41, delay: 260, attack: 1, decay: 40, release: 20 },
  { source: { file: '/sounds/show/fanfare.flac' }, delay: 260, level: 1, sustain: 300, release: 40 },
]

test('a recipe reads as notes: a layer\'s pitch from its frequency', () => {
  assert.deepEqual(CUE.map(pitchOf), ['', 'C4', 'F4', 'A4', 'C3>C2', ''])
  assert.match(sheet(CUE)[5], /^  4 +tone sine +C3>C2 +260 +61 +a1 d40 l0 s0 r20/)
  assert.match(sheet(CUE)[6], /^  5 +file \S+ +\S+ +260 +340/)
})

test('a bed reads as players: each part, what plays it, its pitches and its longest note', () => {
  for (const bed of ['tension'] as const) {
    for (const row of players(bed, 1, 2)) assert.match(row, /^    \w+ +[\w-]+ +\d+ notes, longest \d+ ms \| ([A-G][#\w+ >-]*|no pitch)$/)
    assert.match(score(bed, 0, 1)[0], /^    bar 1 \w+ +([A-G]#?\d@\d+ ?)+$/)
  }
})

test('the most voices at once come with when and what is sounding', () => {
  const most = live(flatten('tension', 2, 1))
  assert.equal(Object.values(most.sounding).reduce((a, b) => a + b, 0), most.voices)
  assert.ok(most.voices >= 1 && most.atMs >= 0 && most.nodes >= most.voices)
})
