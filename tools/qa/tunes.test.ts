import test from 'node:test'
import assert from 'node:assert/strict'
import { notesOf, type ChartNote } from './tunes.ts'

const chart = (): ChartNote[] => [
  { at: 0, ms: 100, midi: 67, by: 'gm_trumpet', gain: 0.5 },
  { at: 130, ms: 100, midi: 72, by: 'gm_trumpet', gain: 0.5 },
  { at: 500, ms: 300, midi: 76, by: 'gm_trumpet', gain: 0.5 },
]

test('a recipe reads as notes: an oscillator by its frequency, a noise layer without a pitch, a band layer by the notes its chart wrote', () => {
  const notes = notesOf([
    { source: 'sine', freq: 440, delay: 20, attack: 2, decay: 100, release: 30, gain: 0.2 },
    { source: 'sine', freq: 130.81, freqTo: 65.41, decay: 200 },
    { source: 'noise', delay: 5, decay: 40 },
    { source: { file: '/sounds/band/fanfare.wav' }, delay: 260, sustain: 400, release: 40, gain: 2 },
  ], chart)
  assert.deepEqual(notes.find((n) => n.by === 'sine' && n.at === 20), { at: 20, ms: 132, midi: 69, by: 'sine', gain: 0.2 })
  assert.equal(notes.find((n) => n.to !== undefined)?.to, 36)
  assert.equal(notes.find((n) => n.by === 'noise')?.midi, null)
  assert.deepEqual(notes.filter((n) => n.by === 'gm_trumpet').map((n) => [n.at, n.midi, n.gain]), [[260, 67, 1], [390, 72, 1]], 'the layer ends before the chart\'s third note')
})

test('a faster play rate raises every note and closes up its timing; a slot of a voice is the one note the layer reaches', () => {
  const tone = notesOf([{ source: 'sine', freq: 440, delay: 100, decay: 200 }], chart, 2)[0]
  assert.deepEqual([tone.at, tone.ms, tone.midi], [50, 100, 81])
  const slot = notesOf([{ source: { file: '/sounds/band/voice.wav' }, head: 130, sustain: 60, release: 20 }], chart)
  assert.deepEqual(slot.map((n) => [n.at, n.ms, n.midi]), [[0, 80, 72]])
})

test('a quiet, shorter oscillator layer well above a note that starts with it is that note\'s overtone; a chord tone is not', () => {
  const notes = notesOf([
    { source: 'sine', freq: 523.25, decay: 600, gain: 0.14, fm: { ratio: 4 } },
    { source: 'sine', freq: 2093, decay: 120, gain: 0.04 },
    { source: 'sine', freq: 659.26, decay: 600, gain: 0.05 },
    { source: 'sine', freq: 1046.5, decay: 600, gain: 0.14 },
  ], chart)
  assert.deepEqual(notes.map((n) => [n.midi, n.over ?? false]), [[72, false], [76, false], [84, false], [96, true]])
})
