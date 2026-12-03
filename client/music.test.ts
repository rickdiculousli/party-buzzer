import test from 'node:test'
import assert from 'node:assert/strict'
import { bandFile, CHARTS, isVoice, loopFile, type Chart, type Voice } from './band/charts.ts'
import { LOOPS, ROOM } from './band/groove.ts'
import { bar, barOf, due, firstStep, flatten, rampAt, sixteenth, sixteenthOf, sizeOf, switches, gameTap, BEDS, EARLY, GROOVE, GROOVE_FILES, TENSION, TUNE_ROOM, type Note } from './music.ts'

const of = (notes: Note[], part: string) => notes.filter((n) => n.part === part)
const pitch = (n: Note) => Math.round(69 + 12 * Math.log2(n.layers[0].freq! / 440))

test('the tension is the same every time', () => {
  assert.deepEqual(bar('tension', 5, 0.9), bar('tension', 5, 0.9))
})

test('every note of the tension starts inside its own bar', () => {
  const len = sixteenthOf('tension') * 16
  for (const i of [0, 0.3, 0.6, 1])
    for (let b = 0; b < 16; b++)
      for (const n of bar('tension', b, i)) assert.ok(n.t >= 0 && n.t < len, `bar ${b} has a note at ${n.t}s`)
})

test('the groove comes in as the room fills: chords, ting and melody, then bass, then drums, then the click', () => {
  const sounds = (i: number) => [...new Set(LOOPS.filter((l) => l.sizes.includes(sizeOf(i))).map((l) => l.sound))].sort()
  assert.deepEqual(sounds(0), ['chords', 'melody', 'ting'])
  assert.deepEqual(sounds(GROOVE.bass), ['bass', 'chords', 'melody', 'ting'])
  assert.deepEqual(sounds(GROOVE.drums), ['bass', 'beat head', 'chords', 'melody', 'shaker', 'ting'])
  assert.deepEqual(sounds(GROOVE.full), ['bass', 'beat head', 'chords', 'click', 'melody', 'shaker', 'ting'])
  assert.equal(sizeOf(GROOVE.bass - 0.01), 'quiet')
  assert.equal(sizeOf(1), 'full')
})

test('every loop of the groove lasts a whole number of bars that divides the tune, and its file is a band loop', () => {
  for (const l of LOOPS) {
    assert.ok(BEDS.groove.bars % l.bars === 0, `${l.name} lasts ${l.bars} bars`)
    assert.equal(GROOVE_FILES.filter((f) => f === loopFile('groove', l.name)).length, 1)
  }
})

test('a change of band size switches its layers just before the next bar line, never within a bar', () => {
  const bar = barOf('groove'), on = Object.fromEntries(LOOPS.map((l) => [l.name, l.sizes.includes('quiet')]))
  const level = (t: number) => (t < 2.5 * bar ? 0 : 1)
  const { switches: seen, next } = switches(10, 1, 10 + 4 * bar, (t) => level(t - 10), on)
  assert.equal(next, 5)
  assert.ok(seen.length > 0)
  for (const s of seen) assert.ok(Math.abs(s.at - (10 + 3 * bar - EARLY)) < 1e-9, `${s.layer} switches at ${s.at}`)
  assert.deepEqual(seen.filter((s) => s.on).map((s) => s.layer).sort(), LOOPS.filter((l) => l.sizes.includes('full') && !l.sizes.includes('quiet')).map((l) => l.name).sort())
  assert.deepEqual(seen.filter((s) => !s.on).map((s) => s.layer).sort(), LOOPS.filter((l) => l.sizes.includes('quiet') && !l.sizes.includes('full')).map((l) => l.name).sort())
  assert.deepEqual(switches(10, next, 10 + 8 * bar, () => 1, on).switches, [])
})

test('tension tightens with intensity: brighter, an octave, double-time ticks, then a riser', () => {
  const cutoff = (i: number) => of(bar('tension', 0, i), 'pulse')[0].layers[0].filter!.freq
  assert.equal(cutoff(0), TENSION.dark)
  assert.ok(Math.abs(cutoff(1) - TENSION.bright) < 1e-6)
  for (let i = 0.1; i <= 1; i += 0.1) assert.ok(cutoff(i) > cutoff(i - 0.1))

  const octave = (i: number) => of(bar('tension', 0, i), 'pulse').some((n) => pitch(n) > 67)
  assert.equal(octave(TENSION.octave - 0.01), false)
  assert.equal(octave(TENSION.octave), true)

  const tics = (i: number) => of(bar('tension', 0, i), 'tic').length
  assert.equal(tics(0), 2)
  assert.equal(tics(TENSION.double - 0.01), 2)
  assert.equal(tics(TENSION.double), 6)
  const climb = [0.5, 1, 2, 3, 4, 5].map((k) => pitch(of(bar('tension', 0, TENSION.riser + ((1 - TENSION.riser) * k) / 6), 'riser')[0]))
  assert.deepEqual(climb, [69, 72, 74, 76, 79, 81], 'the riser skips or repeats a step of its scale')

  const riser = (i: number) => of(bar('tension', 0, i), 'riser').length
  assert.equal(riser(TENSION.riser), 0)
  assert.ok(riser(0.95) > 0)
  const gain = (i: number) => of(bar('tension', 0, i), 'riser')[0].layers[0].gain!
  assert.ok(gain(1) > gain(0.95))
})

test('tension loops every two bars at any intensity', () => {
  for (const i of [0, 0.5, 0.8, 1])
    for (const b of [0, 1]) assert.deepEqual(bar('tension', b, i), bar('tension', b + 2, i))
})

test('every pitched note of the tension is in C major', () => {
  const scale = new Set([0, 2, 4, 5, 7, 9, 11])
  for (let b = 0; b < 16; b++)
    for (const n of bar('tension', b, 0.85)) {
      if (['tic', 'riser'].includes(n.part)) continue
      assert.ok(scale.has(pitch(n) % 12), `bar ${b} ${n.part} plays midi ${pitch(n)}`)
    }
})

test('an intensity outside 0 to 1 is clamped, not extrapolated', () => {
  assert.deepEqual(sixteenth('tension', 0, 7), sixteenth('tension', 0, 1))
  assert.deepEqual(sixteenth('tension', 0, -3), sixteenth('tension', 0, 0))
})

test('flatten lays bars end to end as one recipe', () => {
  const len = sixteenthOf('tension') * 16 * 1000
  const two = flatten('tension', 2, 0.5)
  assert.equal(two.length, [0, 1].flatMap((b) => bar('tension', b, 0.5)).flatMap((n) => n.layers).length)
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
  const pulse = (step: number) => Math.round(sixteenth('tension', step, 0).find((n) => n.part === 'pulse')!.layers[0].freq!)
  for (const seconds of [3, 5, 8, 10, 12, 15, 20, 30]) {
    const zero = firstStep('tension', seconds * 1000) + seconds * 8
    assert.deepEqual([8, 6, 4, 2].map((back) => pulse(zero - back)), [175, 175, 196, 196], `${seconds} s`)
    assert.equal(pulse(zero), 220, `${seconds} s lands on A`)
  }
})

const VOICES = Object.entries(CHARTS as Record<string, Chart>).filter(([, chart]) => isVoice(chart))
const voiceOf = (file: string) => VOICES.find(([name]) => bandFile(name) === file)![1] as Voice

test('a tension note played from a band voice reads one whole slot: it has a slot, and it ends before the next starts', { skip: !VOICES.length && 'charts.ts has no voice chart' }, () => {
  let heard = 0
  for (const bed of ['tension'] as const)
    for (let b = 0; b < 16; b++)
        for (const n of bar(bed, b, 1))
          for (const l of n.layers) {
            if (typeof l.source !== 'object') continue
            heard++
            const voice = voiceOf(l.source.file)
            assert.ok(voice.slots[l.head! / voice.slotMs] !== undefined, `${bed} ${n.part}, bar ${b}: no slot at ${l.head} ms`)
            const length = (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0)
            assert.ok(length <= voice.slotMs, `${bed} ${n.part}, bar ${b}: sounds for ${length} ms, past its ${voice.slotMs} ms slot`)
          }
  assert.ok(heard > 0)
})

test('the game\'s room is fed from the centred note, and the tune\'s room is fetched only when the game plays it', () => {
  const panned = LOOPS.find((l) => typeof l.pan === 'number' && l.send)!, wide = LOOPS.find((l) => l.pan === 'stereo' && l.send)!
  assert.ok(Math.abs(gameTap(panned) - panned.send!.amount * Math.SQRT1_2) < 1e-12)
  assert.equal(gameTap(wide), wide.send!.amount)
  assert.equal(gameTap({ ...wide, send: null }), 0)
  assert.equal(GROOVE_FILES.includes(TUNE_ROOM), ROOM === 'tune')
})
