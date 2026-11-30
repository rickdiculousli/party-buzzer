import test from 'node:test'
import assert from 'node:assert/strict'
import { bandFile, CHARTS, type Chart, type Voice } from './band/charts.ts'
import { bar, due, firstStep, flatten, rampAt, sixteenth, sixteenthOf, GROOVE, TENSION, type Bed, type Note } from './music.ts'

const parts = (notes: Note[]) => [...new Set(notes.map((n) => n.part))].sort()
const of = (notes: Note[], part: string) => notes.filter((n) => n.part === part)
const voiceOf = (file: string) => Object.entries(CHARTS as Record<string, Chart>).find(([name]) => bandFile(name) === file)![1] as Voice
const pitch = (n: Note) => {
  const { source, freq, head } = n.layers[0]
  if (typeof source !== 'object') return Math.round(69 + 12 * Math.log2(freq! / 440))
  const voice = voiceOf(source.file)
  return voice.slots[head! / voice.slotMs]
}

test('a bed is the same every time for one seed, and differs between seeds', () => {
  for (const bed of ['groove', 'tension'] as Bed[])
    assert.deepEqual(bar(bed, 5, 0.9, 42), bar(bed, 5, 0.9, 42))
  assert.notDeepEqual(
    [1, 2, 3].map((b) => bar('groove', b, 1, 42)),
    [1, 2, 3].map((b) => bar('groove', b, 1, 43)),
  )
})

test('every note starts inside its own bar', () => {
  for (const bed of ['groove', 'tension'] as Bed[]) {
    const len = sixteenthOf(bed) * 16
    for (const i of [0, 0.3, 0.6, 1])
      for (let b = 0; b < 16; b++)
        for (const n of bar(bed, b, i, 7)) assert.ok(n.t >= 0 && n.t < len, `${bed} bar ${b} has a note at ${n.t}s`)
  }
})

test('the groove keeps its chords and hook each pass but never repeats the whole loop', () => {
  for (const b of [0, 3, 7]) assert.deepEqual(of(bar('groove', b, 1, 9), 'keys').map(pitch).sort(), of(bar('groove', b + 8, 1, 9), 'keys').map(pitch).sort())
  assert.deepEqual(of(bar('groove', 0, 1, 9), 'mallet'), of(bar('groove', 8, 1, 9), 'mallet'))
  const pass = (from: number) => Array.from({ length: 8 }, (_, b) => of(bar('groove', from + b, 1, 9), 'mallet'))
  assert.notDeepEqual(pass(0), pass(8))
})

test('the groove fills in as the room does: mallet and keys, then bass, then drums, then the full pattern', () => {
  const at = (i: number) => parts(Array.from({ length: 8 }, (_, b) => bar('groove', b, i, 3)).flat())
  assert.deepEqual(at(0), ['keys', 'mallet', 'tine'])
  assert.deepEqual(at(GROOVE.bass), ['bass', 'keys', 'mallet', 'tine'])
  assert.deepEqual(at(GROOVE.drums), ['bass', 'hat', 'keys', 'kick', 'mallet', 'tine'])
  assert.deepEqual(at(GROOVE.full), ['bass', 'hat', 'keys', 'kick', 'mallet', 'rim', 'tine'])
  const count = (i: number) => Array.from({ length: 8 }, (_, b) => bar('groove', b, i, 3)).flat().length
  assert.ok(count(0) < count(0.3) && count(0.3) < count(0.6) && count(0.6) < count(1))
})

test('tension tightens with intensity: brighter, an octave, double-time ticks, then a riser', () => {
  const cutoff = (i: number) => of(bar('tension', 0, i, 1), 'pulse')[0].layers[0].filter!.freq
  assert.equal(cutoff(0), TENSION.dark)
  assert.ok(Math.abs(cutoff(1) - TENSION.bright) < 1e-6)
  for (let i = 0.1; i <= 1; i += 0.1) assert.ok(cutoff(i) > cutoff(i - 0.1))

  const octave = (i: number) => of(bar('tension', 0, i, 1), 'pulse').some((n) => pitch(n) > 67)
  assert.equal(octave(TENSION.octave - 0.01), false)
  assert.equal(octave(TENSION.octave), true)

  const tics = (i: number) => of(bar('tension', 0, i, 1), 'tic').length
  assert.equal(tics(0), 2)
  assert.equal(tics(TENSION.double - 0.01), 2)
  assert.equal(tics(TENSION.double), 6)
  const climb = [0.5, 1, 2, 3, 4, 5].map((k) => pitch(of(bar('tension', 0, TENSION.riser + ((1 - TENSION.riser) * k) / 6, 1), 'riser')[0]))
  assert.deepEqual(climb, [69, 72, 74, 76, 79, 81], 'the riser skips or repeats a step of its scale')

  const riser = (i: number) => of(bar('tension', 0, i, 1), 'riser').length
  assert.equal(riser(TENSION.riser), 0)
  assert.ok(riser(0.95) > 0)
  const gain = (i: number) => of(bar('tension', 0, i, 1), 'riser')[0].layers[0].gain!
  assert.ok(gain(1) > gain(0.95))
})

test('tension loops every two bars at any intensity', () => {
  for (const i of [0, 0.5, 0.8, 1])
    for (const b of [0, 1]) assert.deepEqual(bar('tension', b, i, 1), bar('tension', b + 2, i, 5))
})

test('every pitched note of both beds is in C major', () => {
  const scale = new Set([0, 2, 4, 5, 7, 9, 11])
  for (const bed of ['groove', 'tension'] as Bed[])
    for (let b = 0; b < 16; b++)
      for (const n of bar(bed, b, 0.85, 11)) {
        if (['kick', 'hat', 'rim', 'tic', 'riser'].includes(n.part)) continue
        assert.ok(scale.has(pitch(n) % 12), `${bed} bar ${b} ${n.part} plays midi ${pitch(n)}`)
      }
})

test('an intensity outside 0 to 1 is clamped, not extrapolated', () => {
  assert.deepEqual(sixteenth('tension', 0, 7, 1), sixteenth('tension', 0, 1, 1))
  assert.deepEqual(sixteenth('groove', 0, -3, 1), sixteenth('groove', 0, 0, 1))
})

test('flatten lays bars end to end as one recipe', () => {
  const len = sixteenthOf('tension') * 16 * 1000
  const two = flatten('tension', 2, 0.5, 1)
  assert.equal(two.length, bar('tension', 0, 0.5, 1).length + bar('tension', 1, 0.5, 1).length)
  assert.ok(two.every((l) => l.delay! >= 0 && l.delay! < 2 * len))
  assert.ok(two.some((l) => l.delay! >= len))
})

test('the lookahead schedules each sixteenth once and in order', () => {
  const len = 0.125
  let next = 0
  const seen: number[] = []
  for (let now = 0; now < 2; now += 0.025) {
    const { from, to } = due(0.05, len, next, now)
    for (let n = from; n < to; n++) seen.push(n)
    next = to
  }
  assert.deepEqual(seen, seen.map((_, k) => k))
  assert.ok(seen.length >= 15)
})

test('after a stalled timer the lookahead skips what is past instead of bursting', () => {
  const len = 0.125
  const start = due(0, len, 0, 0)
  const late = due(0, len, start.to, 5)
  assert.ok(late.from * len >= 5 - 0.06, 'a sixteenth long past was scheduled')
  assert.ok(late.to - late.from <= 2, `${late.to - late.from} sixteenths in one tick`)
  assert.deepEqual(due(0, len, late.to, 5), { from: late.to, to: late.to })
})

test('a sixteenth a few milliseconds late still plays, so a short stall cannot drop a bar line', () => {
  const len = 1 / 6
  assert.equal(due(0, len, 32, 32 * len + 0.02).from, 32)
  assert.equal(due(0, len, 32, 32 * len + 0.1).from, 33)
})

test('intensity ramps in a straight line and lands exactly on its target', () => {
  const r = { from: 0.4, to: 0.5, t0: 10, t1: 12 }
  assert.equal(rampAt(r, 9), 0.4)
  assert.equal(rampAt(r, 10), 0.4)
  assert.ok(Math.abs(rampAt(r, 11) - 0.45) < 1e-12)
  assert.equal(rampAt(r, 12), 0.5)
  assert.equal(rampAt(r, 99), 0.5)
  assert.equal(rampAt({ from: 0, to: 1, t0: 5, t1: 5 }, 5), 1)
})

test('a countdown bed starts on the step that ends its pattern at zero, so the last second is always F F G G', () => {
  assert.equal(firstStep('tension', 15_000), 8)
  assert.equal(firstStep('tension', 8_000), 0)
  assert.equal(firstStep('tension', 10_000), 16)
  assert.equal(firstStep('tension', 1_000), 24)
  assert.equal(firstStep('tension', -40), 0, 'a countdown already over')
  const pulse = (step: number) => Math.round(sixteenth('tension', step, 0, 1).find((n) => n.part === 'pulse')!.layers[0].freq!)
  for (const seconds of [3, 5, 8, 10, 12, 15, 20, 30]) {
    const zero = firstStep('tension', seconds * 1000) + seconds * 8
    assert.deepEqual([8, 6, 4, 2].map((back) => pulse(zero - back)), [175, 175, 196, 196], `${seconds} s`)
    assert.equal(pulse(zero), 220, `${seconds} s lands on A`)
  }
})

test('a bed note played from a band voice reads one whole slot, whatever the seed: its pitch has one, and it ends before the next starts', () => {
  let heard = 0
  for (const bed of ['groove', 'tension'] as const)
    for (let seed = 1; seed <= 40; seed++)
      for (let b = 0; b < 16; b++)
        for (const n of bar(bed, b, 1, seed))
          for (const l of n.layers) {
            if (typeof l.source !== 'object') continue
            heard++
            const voice = voiceOf(l.source.file)
            assert.ok(voice.slots[l.head! / voice.slotMs] !== undefined, `${bed} ${n.part}, seed ${seed} bar ${b}: no slot at ${l.head} ms`)
            const length = (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0)
            assert.ok(length <= voice.slotMs, `${bed} ${n.part}, seed ${seed} bar ${b}: sounds for ${length} ms, past its ${voice.slotMs} ms slot`)
          }
  assert.ok(heard > 0)
})
