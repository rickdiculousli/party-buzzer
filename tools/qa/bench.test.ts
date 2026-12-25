import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, inflateSync } from 'node:zlib'
import { analyze, implied, levels, loudness, masking, oneLine, repeatsIn, roughness, similarity, stereo, storedStep, tonality, translation, type Metrics } from './bench/analysis.ts'
import { arrivals, bandLayer, cutDb } from './bench/band.ts'
import { decodeWav, encodeWav, trim } from './bench/audio.ts'
import { type Pcm, biquad, lowpass, mono, noteOf, truePeak } from './bench/dsp.ts'
import { picture, thumb } from './bench/picture.ts'
import { canvas, chunksOf, encodePng, png, text } from './bench/png.ts'
import { type Bases, type Rules, bandCues, check, playedOf, describe, entryFor, judge, judgeFamily, lineOf, loadRules, motif, rulesFor, scoreOf, takeScore } from './bench/rules.ts'
import { judgeMoment, readMoment, type Stem } from './bench/moment.ts'
import { atRate, judgeOverlap } from './bench/overlaps.ts'
import { takeFile, toneFile, twins } from './bench/serve.ts'
import { recipeIn } from './bench/takes.ts'
import { BED_LEVELS } from '../loudness.ts'

const RATE = 48_000
const TAU = 2 * Math.PI

function noise(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1
  }
}

const make = (seconds: number, fn: (t: number, i: number) => number) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => fn(i / RATE, i))
const sine = (hz: number, amp: number, seconds = 1) => make(seconds, (t) => amp * Math.sin(TAU * hz * t) * Math.min(1, t / 0.005, (seconds - t) / 0.005))
const near = (actual: number, wanted: number, slack: number, what: string) => assert.ok(Math.abs(actual - wanted) <= slack, `${what}: ${actual}, wanted ${wanted} within ${slack}`)

test('a sine lands in its band, on its note, at its loudness', () => {
  const { metrics: m } = analyze(mono(sine(440, 0.1), RATE))
  near(m.loudness.lufs100, -23.4, 0.4, 'a 440 Hz sine at -20 dBFS, K-weighted')
  near(m.loudness.truePeakDb, -20, 0.1, 'true peak')
  assert.ok(m.spectrum.share.lowMid > 0.99, `low-mid share ${m.spectrum.share.lowMid}`)
  assert.equal(m.spectrum.occupied, 1)
  const top = m.spectrum.partials.find((p) => p.db === 0)!
  assert.equal(top.note, 'A4')
  assert.ok(Math.abs(top.cents) <= 3, `cents ${top.cents}`)
  assert.ok(m.spectrum.tonality > 0.9, `tonality ${m.spectrum.tonality}`)
  assert.equal(m.anatomy.events, 1)
  assert.equal(m.stereo.widthDb, -80)
})

test('loudness follows BS.1770 at 1 kHz and gates the integrated value', () => {
  const tone = loudness(mono(sine(1000, 0.1, 3), RATE))
  near(tone.lufs100, -23.0, 0.15, 'loudest 100 ms')
  near(tone.momentary, -23.0, 0.15, 'momentary')
  near(tone.integrated!, -23.0, 0.15, 'integrated')
  const gapped = new Float32Array(RATE * 6)
  gapped.set(sine(1000, 0.1, 3))
  near(loudness(mono(gapped, RATE)).integrated!, -23.0, 0.3, 'integrated with three silent seconds gated out')
  assert.equal(loudness(mono(sine(1000, 0.1, 0.2), RATE)).integrated, null)
})

test('the perceived estimate counts a short burst as quieter than a held tone at the same level', () => {
  const held = loudness(mono(sine(1000, 0.1, 1), RATE))
  const burst = loudness(mono(sine(1000, 0.1, 0.02), RATE))
  near(held.perceived, held.lufs100, 0.3, 'a held tone')
  near(burst.perceived - held.perceived, -7.9, 1.5, 'a 20 ms burst against the held tone')
  near(burst.exposure - held.exposure, -17.6, 1.5, 'exposure of 20 ms against one second')
})

test('true peak sees between the samples', () => {
  const x = make(0.1, (_, i) => Math.sin((TAU * i) / 4 + Math.PI / 4))
  let sample = 0
  for (const v of x) sample = Math.max(sample, Math.abs(v))
  near(sample, Math.SQRT1_2, 0.001, 'sample peak')
  near(truePeak(x), 1, 0.03, 'true peak')
})

test('a click reads as a transient, noise as noise', () => {
  const click = make(0.2, (_, i) => (i >= 480 && i < 492 ? (i % 2 ? -0.8 : 0.8) : 0))
  const { metrics: m } = analyze(mono(click, RATE))
  assert.ok(m.anatomy.riseMs < 1, `rise ${m.anatomy.riseMs}`)
  assert.ok(m.anatomy.durationMs < 20, `length ${m.anatomy.durationMs}`)
  assert.equal(m.anatomy.events, 1)
  assert.ok(m.spectrum.tonality < 0.3, `tonality ${m.spectrum.tonality}`)
  assert.ok(m.spectrum.share.air > 0.5, `air share ${m.spectrum.share.air}`)
  const r = noise(3)
  assert.ok(tonality(make(0.5, () => 0.3 * r()), RATE) < 0.3)
  assert.ok(tonality(make(0.5, (t) => 0.3 * Math.sin(TAU * 440 * 2 ** (-2 * t / 0.5) * t)), RATE) > 0.6)
})

test('decaying noise gives its T60 and its decay points', () => {
  const r = noise(7)
  const t60 = 0.4
  const { metrics: m } = analyze(mono(make(1, (t) => 0.5 * r() * 10 ** ((-3 * t) / t60)), RATE))
  near(m.anatomy.t60Ms!, 400, 48, 'T60')
  near(m.anatomy.decay20Ms!, 133, 40, '-20 dB point')
  assert.ok(m.anatomy.punchDb > 3, `punch ${m.anatomy.punchDb}`)
})

test('two notes are two events, a rising fifth, and in key', () => {
  const x = new Float32Array(RATE)
  x.set(make(0.25, (t) => 0.3 * Math.sin(TAU * 440 * t) * Math.exp(-t / 0.05)), 2400)
  x.set(make(0.25, (t) => 0.3 * Math.sin(TAU * 659.26 * t) * Math.exp(-t / 0.05)), 2400 + 0.3 * RATE)
  const { metrics: m } = analyze(mono(x, RATE))
  assert.equal(m.anatomy.events, 2)
  near(m.anatomy.eventsMs[1] - m.anatomy.eventsMs[0], 300, 15, 'gap between events')
  assert.deepEqual(m.melody.notes.map((n) => noteOf(440 * 2 ** ((n.midi - 69) / 12)).note), ['A4', 'E5'])
  near(m.melody.intervals[0], 7, 0.2, 'interval')
  near(m.melody.contour, 7, 0.3, 'contour')
})

test('a panned signal gives its width, and out-of-phase channels lose the mono fold-down', () => {
  const s = sine(500, 0.3, 0.5)
  const half = s.map((v) => v / 2), flipped = s.map((v) => -v)
  near(stereo({ rate: RATE, left: s, right: half }).widthDb, 20 * Math.log10(1 / 3), 0.2, 'left at full, right at half')
  assert.equal(stereo(mono(s, RATE)).widthDb, -80)
  const out = stereo({ rate: RATE, left: s, right: flipped })
  near(out.correlation, -1, 0.01, 'correlation')
  assert.ok(out.monoLossDb < -40, `mono loss ${out.monoLossDb}`)
  const a = noise(1), b = noise(2)
  const wide = stereo({ rate: RATE, left: make(1, () => 0.2 * a()), right: make(1, () => 0.2 * b()) })
  near(wide.correlation, 0, 0.05, 'independent noise')
  near(wide.monoLossDb, -3, 0.4, 'mono loss of independent channels')
  near(wide.widthDb, 0, 0.5, 'width of independent channels')
})

test('small speakers drop a bare sub and keep one whose harmonics sit above the cutoff', () => {
  const bare = translation(mono(sine(60, 0.5), RATE))
  assert.ok(bare.phone.lostDb < -30, `phone ${bare.phone.lostDb}`)
  assert.equal(bare.laptop.weight, 'lost')
  assert.equal(bare.tv.weight, 'lost')
  const rich = make(1, (t) => 0.4 * Math.sin(TAU * 60 * t) + 0.2 * Math.sin(TAU * 180 * t) + 0.2 * Math.sin(TAU * 240 * t) + 0.2 * Math.sin(TAU * 300 * t))
  near(implied(rich, RATE, 170)!, -1.25, 0.5, 'harmonics above 170 Hz against the 60 Hz fundamental')
  assert.equal(translation(mono(rich, RATE)).laptop.weight, 'implied')
  assert.equal(translation(mono(sine(1000, 0.3), RATE)).phone.weight, 'none')
  assert.equal(translation(mono(sine(150, 0.3), RATE)).tv.weight, 'kept')
  const tones = (...hz: number[]) => make(1, (t) => hz.reduce((sum, f, i) => sum + (i ? 0.2 : 0.4) * Math.sin(TAU * f * t), 0))
  assert.ok(implied(tones(62, 261.63, 392, 523.25), RATE, 170)! < -30, 'a chord over a sub it is no harmonic of implies no bass')
  assert.ok(implied(tones(60, 180, 300), RATE, 170)! > -12, 'odd harmonics alone imply their fundamental')
  assert.ok(implied(tones(60, 300, 600), RATE, 170)! < -30, 'a harmonic and its octave imply a fifth harmonic, not the fundamental')
})

test('masking is the margin of a cue over its bed, band by band', () => {
  const cue = mono(sine(1000, 0.1), RATE)
  const quiet = masking(cue, mono(sine(1100, 0.01), RATE))
  near(quiet.marginDb.mid, 20, 1, 'a cue 20 dB over the bed in its band')
  assert.equal(quiet.audibleBands, 1)
  const loud = masking(cue, mono(sine(1100, 0.3), RATE))
  assert.ok(loud.worstDb < -8, `worst ${loud.worstDb}`)
  near(masking(cue, mono(sine(1100, 0.3), RATE), -6).marginDb.mid - loud.marginDb.mid, 6, 0.01, 'a ducked bed')
  const trace = masking(mono(make(1, (t) => 0.1 * Math.sin(TAU * 1000 * t) + 0.005 * Math.sin(TAU * 40 * t)), RATE), mono(sine(1100, 0.3), RATE))
  assert.ok(trace.marginDb.sub > 6, `a sub the bed leaves clear: ${trace.marginDb.sub}`)
  assert.equal(trace.realBands, 1)
  assert.equal(trace.audibleBands, 0, 'a band holding under a twentieth of the cue is not what makes it audible')
})

const shapeOf = (left: Float32Array, right = left) => analyze({ rate: RATE, left, right }).metrics.shape
const fading = (t60: number) => (t: number) => 10 ** ((-3 * t) / t60)
const lead = (x: Float32Array, seconds = 0.02) => { const out = new Float32Array(x.length + Math.round(seconds * RATE)); out.set(x, out.length - x.length); return out }

test('telemetry is level over time in whole dB, a step no coarser than a sound needs', () => {
  near(10 * Math.log10(levels(sine(1000, 0.5, 0.5), RATE)[25]), -9.03, 0.05, 'a held sine at half scale')
  const click = levels(make(0.3, (_, i) => (i === 4800 ? 1 : 0)), RATE)
  near(10 * Math.log10(click[11] / click[14]), 26, 3, 'an impulse falls at the smoother\'s 87 dB per 100 ms')
  const { telemetry: t } = analyze(mono(lead(make(0.5, (s) => 0.5 * Math.sin(TAU * 1000 * s) * fading(0.6)(s)), 0.1), RATE)).metrics
  assert.equal(t.stepMs, 10)
  assert.equal(t.db.length, 60)
  assert.equal(t.db[0], -90)
  near(t.db[12], -11, 1, 'level 20 ms into the tone')
  near(t.db[12] - t.db[22], 10, 1, 'a T60 of 600 ms loses 10 dB in 100 ms')
  near(t.bands.mid[22], t.db[22], 1, 'a 1 kHz tone is all in the mid band')
  assert.ok(t.bands.sub[22] < -60, `sub ${t.bands.sub[22]}`)
  assert.deepEqual([2.9, 8, 21.3].map(storedStep), [10, 40, 80])
  const card = { name: 'x [1, 2]', db: [-1, -2.5, 3e-7], range: [null, 4], bands: { sub: [], mid: [-90, 0] } }
  const stored = oneLine(JSON.stringify(card, null, 1))
  assert.deepEqual(JSON.parse(stored), card)
  assert.ok(stored.includes('"db": [-1,-2.5,3e-7]') && stored.includes('"mid": [-90,0]'), stored)
})

test('a decaying burst falls evenly; a held block with a gated end holds, then steps', () => {
  const r = noise(11)
  const burst = shapeOf(lead(make(0.7, (t) => 0.5 * r() * fading(0.6)(t))))
  near(burst.decay.earlyDbPer100!, 10, 2, 'early slope of a T60 of 600 ms')
  near(burst.decay.lateDbPer100!, 10, 2, 'late slope')
  near(burst.decay.ratio!, 1, 0.3, 'late over early')
  near(burst.decay.to20Ms!, 200, 30, 'time to fall 20 dB')
  near(burst.within6Ms, 70, 35, 'within 6 dB')
  assert.ok(Math.abs(burst.cliff.overDb) < 4, `no step: ${burst.cliff.overDb}`)
  const block = shapeOf(lead(make(0.6, (t) => 0.5 * r() * Math.min(1, Math.max(0, (0.42 - t) / 0.02)))))
  near(block.within3Ms, 405, 25, 'a 400 ms block stays within 3 dB')
  near(block.within6Ms, 410, 25, 'and within 6 dB')
  assert.ok(block.decay.ratio! > 6, `late over early ${block.decay.ratio}`)
  assert.ok(block.decay.earlyDbPer100! < 3 && block.decay.lateDbPer100! > 20, `slopes ${block.decay.earlyDbPer100}, ${block.decay.lateDbPer100}`)
  near(block.cliff.atMs, 420, 20, 'where the gate begins')
  assert.ok(block.cliff.overDb > 12 && block.cliff.fromDb > -3, `a step of ${block.cliff.db} dB, ${block.cliff.overDb} over, from ${block.cliff.fromDb}`)
  assert.ok(block.bands.alike! > 0.9, `a block's bands end together: ${block.bands.alike}`)
  const layered = shapeOf(lead(make(0.8, (t) => 0.3 * (Math.sin(TAU * 100 * t) * fading(0.9)(t) + Math.sin(TAU * 1000 * t) * fading(0.3)(t) + Math.sin(TAU * 4000 * t) * fading(0.1)(t)))))
  near(layered.bands.downMs.presence!, 55, 20, 'the high layer is 20 dB down first')
  near(layered.bands.downMs.mid!, 120, 25, 'the middle one next')
  near(layered.bands.downMs.bass!, 320, 45, 'the low one last')
  assert.equal(layered.bands.downMs.air, null)
  assert.ok(layered.bands.alike! < 0.5, `three layers that end in turn: ${layered.bands.alike}`)
  assert.ok(layered.underDb > -4 && layered.underDb < -1, `the low layer is part of the strike's top 10 dB: ${layered.underDb}`)
  const bare = shapeOf(lead(sine(1000, 0.3, 0.3)))
  assert.equal(bare.bands.alike, null, 'one band has no other to be like')
  assert.ok(bare.underDb < -40, `a 1 kHz tone has no lows under it: ${bare.underDb}`)
})

test('a note that dies evenly and then snaps off 25 dB down reads a step under the top 20 dB; a long release does not', () => {
  const note = (snapAt: number | null) => shapeOf(lead(make(1.4, (t) => 0.5 * Math.sin(TAU * 440 * t) * 10 ** (-60 * t / 20) * Math.min(1, t / 0.003) * (snapAt === null || t < snapAt ? 1 : 10 ** (-80 * (t - snapAt) / 0.06 / 20)))))
  const snapped = note(0.42), released = note(null)
  assert.ok(snapped.cliff.overDb < 4, `the top 20 dB fall evenly: ${snapped.cliff.overDb}`)
  assert.ok(snapped.late!.overDb > 13 && snapped.late!.fromDb < -20, `the snap: ${snapped.late!.db} dB, ${snapped.late!.overDb} over, from ${snapped.late!.fromDb}`)
  assert.ok(Math.abs(released.late!.overDb) < 3, `an even fall to 40 dB down: ${released.late!.overDb}`)
  const atEnd = shapeOf(lead(make(0.42, (t) => 0.5 * Math.sin(TAU * 440 * t) * 10 ** (-60 * t / 20) * Math.min(1, t / 0.003) * (t < 0.36 ? 1 : 10 ** (-80 * (t - 0.36) / 0.06 / 20)))))
  assert.ok(atEnd.late!.overDb > 13, `a snap in the file's last 100 ms, read against the silence after it: ${atEnd.late?.overDb}`)
})

test('a head over a held body: the body reading shows the hold the peak hides', () => {
  const x = new Float32Array(RATE)
  x.set(make(0.4, (t) => Math.sin(TAU * 1000 * t) * (t < 0.012 ? 0.9 : 0.25) * Math.min(1, t / 0.001, (0.4 - t) / 0.01)), 2400)
  const s = analyze(mono(x, RATE)).metrics.shape
  assert.ok(s.body !== null, 'a head stands over the body')
  near(s.body!.db, -9, 2, 'the body under the head, the head blurred by the 10 ms series')
  assert.ok(s.body!.within6Ms > 300, `held ${s.body!.within6Ms}`)
  assert.ok(s.body!.ratio! > 5, `the body holds, then drops: ${s.body!.ratio}`)
  const even = analyze(mono(make(1, (t) => (t < 0.05 ? 0 : 0.5 * Math.sin(TAU * 500 * t) * Math.exp(-(t - 0.05) / 0.15))), RATE)).metrics.shape
  assert.equal(even.body, null, 'an even decay has no head over a body')
})

test('a tail is told by what it is made of: a bare tone, or noise with width', () => {
  const r = noise(5), a = noise(6), b = noise(7)
  const hit = () => make(0.6, (t) => 0.5 * r() * fading(0.12)(t))
  const toned = shapeOf(lead(hit().map((v, i) => v + 0.012 * Math.sin((TAU * 440 * i) / RATE) * fading(1.2)(i / RATE))))
  assert.ok(toned.tail.tonality! > 0.9, `a sine release reads tonal: ${toned.tail.tonality}`)
  assert.equal(toned.tail.widthDb, -80)
  assert.ok(toned.tail.lengthMs > 150, `tail of ${toned.tail.lengthMs} ms`)
  const room = (side: () => number) => lead(hit().map((v, i) => v + 0.012 * side() * fading(1.2)(i / RATE)))
  const roomy = shapeOf(room(a), room(b))
  assert.ok(roomy.tail.tonality! < 0.4, `a noise tail: ${roomy.tail.tonality}`)
  assert.ok(roomy.tail.widthDb! > -10, `two channels of their own noise are wide: ${roomy.tail.widthDb}`)
  assert.ok(roomy.tail.flatness! > toned.tail.flatness!)
  assert.equal(shapeOf(lead(make(0.2, (t) => 0.5 * Math.sin(TAU * 1000 * t) * Math.min(1, t / 0.005)))).tail.fromMs, null, 'a sound that never falls has no tail')
})

test('two strikes give a dip between them and a decay each; the last one is the sound\'s fall', () => {
  const strikes = (gap: number, second = 0.3) => {
    const x = new Float32Array(RATE)
    x.set(make(0.4, (t) => 0.3 * Math.sin(TAU * 440 * t) * Math.exp(-t / 0.05)), 2400)
    x.set(make(0.4, (t) => second * Math.sin(TAU * 659.26 * t) * Math.exp(-t / 0.05)).map((v, i) => v + x[2400 + gap * RATE + i]), 2400 + gap * RATE)
    return shapeOf(x)
  }
  const apart = strikes(0.3)
  assert.equal(apart.events.peakDb.length, 2)
  near(apart.eventMs, 350, 15, 'the last strike')
  near(apart.events.dipDb[0], 45, 8, 'a note left to ring 300 ms at 17 dB per 100 ms')
  near(apart.dipDb!, apart.events.dipDb[0], 0.01, 'the median of one dip')
  for (const fall of apart.events.fallDbPer100) near(fall, 17.4, 2.5, 'each strike falls at its own rate')
  near(apart.decay.earlyDbPer100!, 17.4, 2.5, 'the fall is the last strike\'s')
  near(apart.decay.ratio!, 1, 0.2, 'an even decay')
  near(strikes(0.1).events.dipDb[0], 12, 4, 'a second strike 100 ms on, before the first has gone')
  near(strikes(0.3, 0.02).eventMs, 50, 15, 'a strike 12 dB or more under the loudest is not the last')
})

test('one recording struck again and again reads as a machine; strikes that vary do not', () => {
  const r = noise(9)
  const hit = Float32Array.from({ length: 0.2 * RATE }, (_, i) => r() * Math.exp(-i / (0.03 * RATE)))
  const roll = (decays: number[]) => {
    const x = new Float32Array(RATE * 1.5)
    decays.forEach((d, k) => { for (let i = 0; i < hit.length; i++) x[k * 0.25 * RATE + i + 2400] += hit[i] * Math.exp(-i / (d * RATE)) * 0.3 })
    return x
  }
  const at = [50, 300, 550, 800, 1050]
  assert.equal(repeatsIn(roll([1, 1, 1, 1, 1]), RATE, at).strikes, 5)
  assert.ok(repeatsIn(roll([1, 0.02, 0.2, 0.01, 0.08]), RATE, at).strikes <= 2, 'strikes that ring differently')
  assert.equal(repeatsIn(roll([1, 1, 1, 1, 1]), RATE, at.map((ms, i) => ms + i * 400)).strikes, 1, 'the same strike, but not at a fast rate')
  const bells = (sub: number) => {
    const x = new Float32Array(RATE * 1.5)
    ;[1, 0.02, 0.2, 0.01, 0.08].forEach((d, k) => { for (let i = 0; i < hit.length; i++) x[k * 0.25 * RATE + i + 2400] += 0.3 * Math.sin((TAU * 3000 * i) / RATE) * Math.exp(-i / (d * RATE)) + sub * Math.sin((TAU * 40 * i) / RATE) * Math.exp(-i / (0.05 * RATE)) })
    return x
  }
  assert.equal(repeatsIn(bells(0), RATE, at).strikes, 1, 'a band that holds almost none of the sound is not read')
  assert.equal(repeatsIn(bells(0.3), RATE, at).strikes, 5, 'one sub struck again under bells that vary')
})

test('a band layer is read against its chart: when its notes arrive, how far behind their head, and whether its gate cuts it', async () => {
  const swell = (t: number) => Math.min(1, t / 0.05)
  const x = make(1, (t) => 0.2 * Math.sin(TAU * 261.63 * t) * (t < 0.5 ? Math.exp(-t / 0.1) : swell(t - 0.5) * Math.exp(-(t - 0.5) / 0.15)))
  const pcm = mono(x, RATE)
  const [first, second] = arrivals(pcm, [0, 500])
  assert.ok(first <= 5, `a note struck at once arrives in ${first} ms`)
  near(second, 20, 8, 'a note that swells 50 ms reaches 6 dB under its peak')
  assert.ok(cutDb(pcm, 520) > -10, 'a gate that closes on a loud note cuts it')
  assert.ok(cutDb(pcm, 950) < -20, 'one that closes as the note dies does not')
  const read = (path: string) => (path.endsWith('.wav') ? Buffer.from(encodeWav(pcm)) : Buffer.from('setcpm(60)\nnote("c4 c4").s("piano")'))
  const layer = await bandLayer({ source: { file: '/sounds/band/test.wav' }, sustain: 900 }, [{ source: 'sine', attack: 1, delay: 500 }], read)
  assert.ok(layer, 'a phrase chart is read')
  near(layer.arriveMs!, 20, 8, 'its latest note')
  near(layer.behindMs!, 20, 8, 'the swelling note against the synthesized head that starts with it')
  const flam = await bandLayer({ source: { file: '/sounds/band/test.wav' }, sustain: 900 }, [{ source: 'sine', attack: 1, delay: 479 }], read)
  near(flam!.behindMs!, 20, 8, 'a note its chart writes 20 ms after the head is read from where it is written')
})

test('band audio skips the rules for sounding like an instrument and is judged on how it is played', () => {
  const rules: Rules = { ...RULES, every: [], roles: { sting: { rules: [
    { id: 'pitched', band: false, metric: 'spectrum.tonality', pass: [0.7, null] },
    { id: 'cut', band: true, metric: 'band.cutDb', pass: [null, -40] },
    { id: 'tail', metric: 'anatomy.t60Ms', pass: [0, null], needs: { band: false, metric: 'shape.tail.tonality', pass: [null, 0.5] } },
  ] } } }
  const ids = (band: boolean) => rulesFor(rules, { role: 'sting', band }, 'sting').map((r) => `${r.id}${r.needs ? '+' : ''}`)
  assert.deepEqual(ids(false), ['pitched', 'tail+'])
  assert.deepEqual(ids(true), ['cut', 'tail'])
  const recipes = { bell: [{ source: 'sine' }], horn: [{ source: 'sine' }, { source: { file: '/sounds/band/horn.wav' } }], other: [{ source: { file: '/sounds/other.wav' } }] }
  assert.deepEqual([...bandCues(recipes, { 'horn-2nd': { cue: 'horn' }, 'bell-2nd': { cue: 'bell' } })], ['horn', 'horn-2nd'])
  const [empty, full] = BED_LEVELS.groove
  near(entryFor(loadRules(), 'bed-groove-0.5').level!, (empty + full) / 2, 1e-9, 'a bed is levelled against its own level at its intensity')
  const holds = loadRules().roles.bed.rules.find((r) => r.id === 'holds')!
  assert.equal(check(holds, { loudness: { integrated: empty - 1 } }, { tier: null, phonTier: null, bed: empty }).status, 'pass')
  assert.equal(check(holds, { loudness: { integrated: empty - 6 } }, { tier: null, phonTier: null, bed: empty }).status, 'fail')
})

test('the fingerprint tells a low thud from a high tick and matches a sound with itself', () => {
  const thud = analyze(mono(make(0.4, (t) => 0.5 * Math.sin(TAU * 80 * t) * Math.exp(-t / 0.06)), RATE)).metrics
  const tick = analyze(mono(make(0.4, (t) => 0.5 * Math.sin(TAU * 3000 * t) * Math.exp(-t / 0.004)), RATE)).metrics
  assert.equal(similarity(thud.fingerprint, thud.fingerprint), 1)
  assert.ok(similarity(thud.fingerprint, tick.fingerprint) < 0.5)
})

test('a WAV survives the round trip and trim cuts trailing silence', () => {
  const left = sine(440, 0.5, 0.1), right = sine(660, 0.25, 0.1)
  const back = decodeWav(encodeWav({ rate: RATE, left, right }))
  assert.equal(back.rate, RATE)
  assert.equal(back.left.length, left.length)
  near(back.left[1000], left[1000], 1 / 32000, 'left sample')
  near(back.right[1000], right[1000], 1 / 32000, 'right sample')
  const padded = new Float32Array(RATE)
  padded.set(left)
  near(trim(mono(padded, RATE)).left.length, left.length + 0.05 * RATE, 300, 'trimmed length')
})

test('the PNG writer emits a valid signature, chunks and checksums', () => {
  const c = canvas(40, 20, [1, 2, 3])
  text(c, 2, 2, 'Ag', [255, 255, 255], 2)
  const file = png(c)
  assert.deepEqual([...file.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const chunks = chunksOf(file)
  assert.deepEqual(chunks.map((k) => k.type), ['IHDR', 'IDAT', 'IEND'])
  for (const k of chunks) assert.equal(k.crc, crc32(Buffer.concat([Buffer.from(k.type, 'ascii'), k.data])), `${k.type} crc`)
  assert.equal(chunks[0].data.readUInt32BE(0), 40)
  assert.equal(chunks[0].data.readUInt32BE(4), 20)
  assert.deepEqual([...chunks[0].data.subarray(8)], [8, 2, 0, 0, 0])
  const raw = inflateSync(chunks[1].data)
  assert.equal(raw.length, 20 * (40 * 3 + 1))
  assert.deepEqual([...raw.subarray(0, 4)], [0, 1, 2, 3])
  assert.ok(raw.includes(255), 'the text drew')
  assert.throws(() => encodePng(2, 2, new Uint8Array(5)))
})

test('a picture and a thumb draw from a sound', () => {
  const pcm = mono(sine(440, 0.3, 0.3), RATE)
  const shown = { name: 'test', caption: 'a test', pcm, metrics: analyze(pcm).metrics, score: 50, findings: [{ status: 'fail' as const, text: 'weight: none' }] }
  const big = picture(shown)
  assert.equal(big.w, 1500)
  assert.ok(new Set(big.rgb).size > 40, 'the picture has a range of colour')
  assert.equal(thumb(shown).w, 372)
})

const fixture = (over: Record<string, unknown> = {}): Metrics => {
  const base = analyze(mono(sine(440, 0.1, 0.3), RATE)).metrics
  return { ...base, ...over } as Metrics
}

const bases = (tier: number | null): Bases => ({ tier, phonTier: null })

const RULES: Rules = {
  tiers: { hero: -14, signal: -26 },
  phonTiers: { hero: 80, signal: 64 },
  phoneGainDb: -6,
  credit: { pass: 1, warn: 0.5, fail: 0 },
  take: { sounds: 0.75, families: 0.25 },
  scales: { major: [0, 2, 4, 5, 7, 9, 11] },
  every: [{ id: 'level', metric: 'loudness.lufs100', relativeTo: 'tier', pass: [-1.5, 1.5], warn: [-3, 3], unit: 'LUFS', weight: 2, low: 'quiet: {value}; wants {target}' }],
  roles: {
    impact: { rules: [
      { id: 'weight', metric: 'spectrum.weightDb', pass: [-12, null], warn: [-18, null], unit: 'dB', low: 'no weight: {value} below 120 Hz; an impact wants {target}' },
      { id: 'small', metric: 'translation.laptop.weight', in: ['kept', 'implied'], warnIn: ['none'] },
      { id: 'tonal-only', metric: 'anatomy.t60Ms', pass: [100, null], when: { metric: 'spectrum.tonality', atMost: 0.2 } },
    ] },
  },
  sounds: { 'bed-*': { role: 'bed' }, hit: { role: 'impact', tier: 'hero' } },
  familyRules: {
    key: { cents: 35, minHz: 70, minTonality: 0.5, floorDb: -20, pass: 0.85, warn: 0.65, weight: 2 },
    line: { minMs: 50, glide: 0.5, glideMs: 60, withinDb: 15, joinMs: 60, joinOctaves: 1, strikeMs: 30 },
    contour: { positiveHold: -0.5, negativeFall: -1, home: [0], resolveOn: [0, 4], weight: 2 },
    motif: { pass: 0.6, warn: 0.4, weight: 2 },
    echo: { overDb: 1, weight: 2 },
    link: { weight: 1 },
    twin: { length: [0.6, 1.6], levelPhon: 2.5, floorDb: -43, noFloorDb: -53, weight: 1 },
    register: { maxOct: 1.5, weight: 1 },
    rough: { atLeast: 0.026, warnAtLeast: 0.0135, apart: 2, weight: 1 },
    distinct: { warnAt: 0.9, failAt: 0.96, weight: 2 },
    tierStep: { metric: 'loudness.perceived', pass: [4, 8], warn: [2.5, 10], weight: 1 },
  },
  families: [],
}

test('a rule yields pass, warn or fail with its value, target and advice', () => {
  const rule = RULES.roles.impact.rules[0]
  const at = (weightDb: number) => check(rule, { spectrum: { weightDb } }, bases(null))
  assert.equal(at(-10).status, 'pass')
  assert.equal(at(-15).status, 'warn')
  const fail = at(-38)
  assert.equal(fail.status, 'fail')
  assert.equal(fail.value, -38)
  assert.equal(fail.target, 'at least -12 dB')
  assert.equal(fail.text, 'weight: no weight: -38 dB below 120 Hz; an impact wants at least -12 dB')
  assert.equal(check(rule, { spectrum: {} }, bases(null)).status, 'skip')
  assert.equal(describe([250, 2500], 'ms'), '250 to 2500 ms')
})

test('a tier rule moves with the tier, and a gated or string rule judges as written', () => {
  const level = RULES.every[0]
  assert.equal(check(level, { loudness: { lufs100: -14.5 } }, bases(-14)).status, 'pass')
  assert.equal(check(level, { loudness: { lufs100: -14.5 } }, bases(-26)).status, 'fail')
  assert.equal(check(level, { loudness: { lufs100: -28 } }, bases(-26)).text, 'level: quiet: -28 LUFS; wants -27.5 to -24.5 LUFS')
  assert.equal(check(level, { loudness: { lufs100: -14.5 } }, bases(null)).status, 'skip')
  const small = RULES.roles.impact.rules[1], gated = RULES.roles.impact.rules[2]
  assert.equal(check(small, { translation: { laptop: { weight: 'implied' } } }, bases(null)).status, 'pass')
  assert.equal(check(small, { translation: { laptop: { weight: 'none' } } }, bases(null)).status, 'warn')
  assert.equal(check(small, { translation: { laptop: { weight: 'lost' } } }, bases(null)).status, 'fail')
  assert.equal(check(gated, { anatomy: { t60Ms: 10 }, spectrum: { tonality: 0.9 } }, bases(null)).status, 'skip')
  assert.equal(check(gated, { anatomy: { t60Ms: 10 }, spectrum: { tonality: 0.1 } }, bases(null)).status, 'fail')
  const tail = { id: 'tail', metric: 'anatomy.t60Ms', pass: [280, 1900] as [number, number], needs: { metric: 'shape.tail.tonality', pass: [null, 0.86] as [null, number], warn: [null, 0.97] as [null, number], high: 'a bare tone: {value}' } }
  const rung = (t60Ms: number, tonality: number | null) => check(tail, { anatomy: { t60Ms }, shape: { tail: { tonality } } }, bases(null))
  assert.equal(rung(400, 0.3).status, 'pass')
  assert.deepEqual([rung(400, 0.93).status, rung(400, 0.93).text], ['warn', 'tail: a bare tone: 0.93'])
  assert.equal(rung(400, 0.99).status, 'fail')
  assert.equal(rung(100, 0.93).status, 'fail', 'a rule keeps the worse of its own verdict and its need')
  assert.equal(rung(400, null).status, 'pass', 'an unmeasured need does not judge')
})

test('a sound is scored by weight over the rules that applied', () => {
  const m = fixture()
  const v = judge(RULES, { role: 'impact', tier: 'hero' }, m)
  assert.equal(v.role, 'impact')
  assert.deepEqual(v.results.map((r) => r.status), ['fail', 'fail', 'warn', 'skip'])
  assert.equal(v.score, 12.5)
  assert.equal(judge(RULES, {}, m).results.every((r) => r.status === 'skip'), true)
  assert.equal(scoreOf([], RULES.credit), 100)
  assert.equal(takeScore(RULES, [80, 60], [40]), 62.5)
})

test('a family is judged on key, call and answer, motif, register, distinctness and tier steps', () => {
  const tune = (notes: [hz: number, at: number][], amp = 0.3) => {
    const x = new Float32Array(RATE)
    for (const [hz, at] of notes) x.set(make(0.2, (t) => amp * Math.sin(TAU * hz * t) * Math.exp(-t / 0.05)), Math.round(at * RATE) + 2400)
    return analyze(mono(x, RATE)).metrics
  }
  const heard = (m: Metrics) => lineOf(m, RULES.familyRules.line)
  const fourth = tune([[392, 0], [523.25, 0.2]]), fourthUp = tune([[784, 0], [1046.5, 0.2]], 0.1), fourthDown = tune([[523.25, 0], [392, 0.2]]), fifth = tune([[392, 0], [587.33, 0.2]])
  near(motif(heard(fourth), heard(fourthUp))!, 1, 0.05, 'the same motif an octave up')
  assert.ok(motif(heard(fourth), heard(fourthDown))! < 0.5, 'the motif inverted')
  near(motif(heard(fourth), heard(fourthDown), true)!, 1, 0.05, 'the motif inverted, read as a mirror')
  near(motif(heard(fourth), heard(fifth))!, 0.7, 0.03, 'a fifth for a fourth: two semitones out of four, the rhythm kept')
  const drummed = new Float32Array(RATE)
  drummed.set(make(0.12, (t) => 0.5 * Math.sin(TAU * 60 * (Math.exp(-t / 0.04) * 6 + t)) * Math.exp(-t / 0.03)), 2400)
  for (const [hz, at] of [[784, 0.25], [1046.5, 0.45]]) drummed.set(make(0.2, (t) => 0.3 * Math.sin(TAU * hz * t) * Math.exp(-t / 0.05)), Math.round(at * RATE) + 2400)
  const thudded = heard(analyze(mono(drummed, RATE)).metrics)
  assert.deepEqual(thudded.midi.map(Math.round), [79, 84], 'a drum that drops in pitch before the notes is no part of the phrase')

  const call = tune([[523.25, 0], [783.99, 0.2]]), home = fourthUp, down = tune([[659.26, 0], [440, 0.2]]), onto = tune([[783.99, 0], [523.25, 0.2]]), sour = tune([[415.3, 0], [554.37, 0.2]])
  const far = tune([[196, 0], [261.63, 0.2]])
  const family = {
    id: 'q', members: ['call', 'home', 'down', 'onto', 'sour', 'far', 'fourth'], key: { tonic: 'C', scale: 'major' },
    pairs: [
      { call: 'call', response: 'home', kind: 'positive' as const }, { call: 'call', response: 'down', kind: 'negative' as const },
      { call: 'call', response: 'onto', kind: 'negative' as const },
      { call: 'home', response: 'down', kind: 'mirror' as const },
      { call: 'call', response: 'far', kind: 'positive' as const },
      { call: 'fourth', response: 'call', kind: 'positive' as const },
    ],
  }
  const rules = { ...RULES, sounds: { call: { tier: 'hero' }, home: { tier: 'signal' }, down: { tier: 'hero' }, sour: { tier: 'hero' } } }
  const sounds = { call, home, down, onto, sour, far, fourth }
  const verdict = judgeFamily(rules, family, sounds)
  const status = (id: string) => verdict.results.find((r) => r.id === id)?.status
  assert.equal(status('key call'), 'pass')
  assert.equal(status('key sour'), 'fail')
  assert.equal(status('call call'), 'pass', 'C up to G ends off the tonic')
  assert.equal(status('call fourth'), 'fail', 'G up to C rises and still ends at home: it does not ask')
  assert.equal(status('answer call>home'), 'pass')
  assert.equal(status('answer fourth>call'), 'warn', 'an answer that ends on the fifth has not resolved')
  assert.equal(status('motif call>home'), 'pass')
  assert.equal(status('answer call>down'), 'pass')
  assert.equal(status('answer call>onto'), 'fail', 'a fall onto the tonic is not bad news')
  assert.equal(status('motif call>down'), 'pass')
  assert.equal(status('register call>home'), 'pass')
  assert.equal(status('register call>far'), 'warn', 'the answer starts two octaves under the note the call ended on')
  assert.equal(status('link call>home'), 'pass')
  assert.equal(status('motif home>down'), 'pass')
  assert.equal(status('twin home>down'), 'warn')
  const recorded = judgeFamily(rules, family, sounds, new Set(['down'])).results
  const was = (id: string) => recorded.find((r) => r.id === id)?.status
  assert.deepEqual([was('answer call>down'), was('motif call>down'), was('motif home>down'), was('call call')], ['skip', undefined, 'skip', 'pass'], 'a band answer is not read off the line tracker; its call still is')
  assert.equal(was('twin home>down'), 'warn', 'a mirrored pair is still weighed as heard')
  const floor = (m: Metrics, underDb: number) => ({ ...m, shape: { ...m.shape, underDb } })
  assert.equal(judgeFamily(rules, family, { ...sounds, home: floor(home, -20), down: floor(down, -12) }).results.find((r) => r.id === 'floor home>down')?.status, 'pass', 'both land on a floor')
  assert.equal(judgeFamily(rules, family, { ...sounds, home: floor(home, -60), down: floor(down, -12) }).results.find((r) => r.id === 'floor home>down')?.status, 'warn', 'one lands on a floor the other lacks')
  assert.equal(status('call home'), undefined)
  assert.ok(verdict.results.some((r) => r.id.startsWith('step hero>signal')), 'the tier step is judged')
  assert.ok(verdict.score > 0 && verdict.score < 100)
  assert.ok(!judgeFamily(rules, { ...family, steps: false }, sounds).results.some((r) => r.id.startsWith('step')), 'a family can leave its tier steps unjudged')
  const at = (m: Metrics, perceived: number) => ({ ...m, loudness: { ...m.loudness, perceived } })
  const trimmed = { ...RULES, sounds: { call: { tier: 'hero', trim: 5.5 }, home: { tier: 'signal' } } }
  const step = judgeFamily(trimmed, { id: 's', members: ['call', 'home'] }, { call: at(call, -14.5), home: at(home, -26) }).results.find((r) => r.id === 'step hero>signal')
  assert.deepEqual([step?.value, step?.status], [6, 'pass'], 'a trim moves a cue off its tier on purpose and does not count in the step')
  const twins = judgeFamily(rules, { id: 't', members: ['call', 'again'] }, { call, again: call })
  assert.equal(twins.results.find((r) => r.id === 'distinct call|again')?.status, 'fail')

  const single = tune([[783.99, 0]]), stray = tune([[739.99, 0]])
  const loud = (m: Metrics, db: number) => ({ ...m, loudness: { ...m.loudness, perceived: m.loudness.perceived + db } })
  const echoes = (more: Record<string, Metrics>, pairs: [string, string][]) => {
    const v = judgeFamily({ ...rules, sounds: { ...rules.sounds, quiet: { tier: 'signal' } } }, { id: 'e', members: Object.keys(more), pairs: pairs.map(([c, r]) => ({ call: c, response: r, kind: 'echo' as const })) }, { call, home, ...more })
    return (id: string) => v.results.find((r) => r.id === id)?.status
  }
  const echo = echoes({ quiet: loud(call, -3), single, stray, home }, [['call', 'quiet'], ['call', 'single'], ['call', 'stray'], ['home', 'call']])
  assert.equal(echo('motif call>quiet'), 'pass', 'the same motif, quieter, from a family member that is not the quoted cue')
  assert.equal(echo('echo call>quiet'), 'pass')
  assert.equal(echo('motif call>single'), 'pass', "one note that is one of the call's")
  assert.equal(echo('motif call>stray'), 'fail', "one note that is none of the call's")
  assert.equal(echo('echo home>call'), 'warn', 'a hero cannot echo a signal')
  assert.equal(echoes({ quiet: loud(call, 3) }, [['call', 'quiet']])('echo call>quiet'), 'warn', 'louder than what it quotes')
})

test('the line joins a note the tracker flips an octave, never a thud and a stab octaves apart', () => {
  const withNotes = (notes: [ms: number, lengthMs: number, midi: number][]) => {
    const m = fixture()
    return { ...m, anatomy: { ...m.anatomy, eventsMs: [0] }, melody: { ...m.melody, notes: notes.map(([ms, lengthMs, midi]) => ({ ms, lengthMs, midi, startMidi: midi, endMidi: midi, db: -20 })) } } as Metrics
  }
  const line = (m: Metrics) => lineOf(m, RULES.familyRules.line).midi
  assert.deepEqual(line(withNotes([[0, 80, 64], [85, 120, 76]])), [64], 'an octave flip inside one note')
  assert.deepEqual(line(withNotes([[0, 60, 48], [65, 300, 84]])), [48, 84], 'three octaves apart: two notes')
  const glide = (lengthMs: number) => {
    const m = withNotes([[0, lengthMs, 52], [280, 120, 79]])
    return { ...m, melody: { ...m.melody, notes: m.melody.notes.map((n, i) => (i ? n : { ...n, startMidi: 55, endMidi: 47 })) } } as Metrics
  }
  assert.deepEqual(line(glide(40)), [79], 'a 40 ms drop is a drum, no part of the phrase')
  assert.deepEqual(line(glide(125)), [52, 79], 'a 125 ms dive as loud as the bells is heard as part of it')
})

test('roughness is beating partials by the Plomp and Levelt curve; noise and clicks have none', () => {
  const tones = (hz: number[], seconds = 0.6) => make(seconds, (t) => hz.reduce((sum, f) => sum + 0.1 * Math.sin(TAU * f * t), 0) * Math.min(1, t / 0.01, (seconds - t) / 0.01))
  const of = (x: Float32Array) => roughness(x, RATE).value
  const single = of(tones([440])), octave = of(tones([440, 880])), fifth = of(tones([440, 660])), tone = of(tones([440, 494])), beating = of(tones([440, 455]))
  assert.equal(single, 0)
  assert.ok(octave! < 0.002 && fifth! < 0.01, `an octave ${octave}, a fifth ${fifth}`)
  assert.ok(beating! > tone! && tone! > 10 * fifth!, `15 Hz apart ${beating}, a tone ${tone}, a fifth ${fifth}`)
  assert.ok(beating! >= 0.05, `two equal tones 15 Hz apart beat: ${beating}`)
  assert.ok(of(tones([440, 452], 0.25))! > 0.03, 'partials 12 Hz apart are told apart in a quarter second')
  const quiet = make(0.6, (t) => 0.1 * Math.sin(TAU * 440 * t) + 0.01 * Math.sin(TAU * 455 * t))
  assert.ok(of(quiet)! < beating! / 4, 'a faint partner beats shallowly')
  const r = noise(5)
  assert.equal(of(make(0.6, () => 0.3 * r())), null, 'noise has no steady partials')
  assert.equal(of(make(0.2, (_, i) => (i >= 480 && i < 492 ? (i % 2 ? -0.8 : 0.8) : 0))), null, 'a click has none')
  const glide = of(make(0.4, (t) => 0.3 * Math.sin(TAU * 400 * 2 ** (3 * t) * t)))
  assert.ok(glide === null || glide < 0.01, `a fast glide ${glide}`)
})

test('only bad news is rough: the family rule reads each member\'s roughness', () => {
  const at = (value: number | null) => ({ ...fixture(), roughness: { value, steadyMs: 200, worst: 'A4+0c against A4+60c' } }) as Metrics
  const family = { id: 'r', members: ['wrong', 'right', 'swish'], rough: ['wrong'] }
  const results = (sounds: Record<string, Metrics>) => judgeFamily(RULES, family, sounds).results
  const status = (sounds: Record<string, Metrics>, id: string) => results(sounds).find((r) => r.id === id)?.status
  assert.equal(status({ wrong: at(0.05), right: at(0.004), swish: at(null) }, 'rough'), 'pass')
  assert.equal(status({ wrong: at(0.05), right: at(0.004) }, 'rough wrong'), 'pass')
  assert.equal(status({ wrong: at(0.05), right: at(0.03) }, 'rough'), 'warn', 'cleaner, but not by half')
  assert.equal(status({ wrong: at(0.05), right: at(0.06) }, 'rough'), 'fail')
  assert.equal(status({ wrong: at(0.01), right: at(0.001) }, 'rough wrong'), 'fail', 'bad news that does not beat')
  assert.equal(status({ wrong: { ...at(0.05), roughness: undefined } as unknown as Metrics, right: at(0.001) }, 'rough'), 'skip', 'a stored take from before the metric')
  assert.equal(results({ right: at(0.06) }).some((r) => r.id.startsWith('rough')), false, 'no bad news in the take, no judgement')
  const played = judgeFamily(RULES, family, { wrong: at(0.01), right: at(0.06) }, new Set(['wrong'])).results
  assert.equal(played.some((r) => r.id.startsWith('rough')), false, 'a recording is not judged for how it beats')
})

test('a cue centred by design skips the width rules and fails if it is wide', () => {
  const width = { id: 'width', metric: 'stereo.widthDb', pass: [-24, null] as [number, null] }
  const rules: Rules = { ...RULES, centred: [{ id: 'centred', metric: 'stereo.widthDb', pass: [null, -24], warn: [null, -20] }], roles: { sting: { rules: [width] } } }
  const ids = (centred: boolean, widthDb: number) => judge(rules, { role: 'sting', centred }, fixture({ stereo: { ...fixture().stereo, widthDb } })).results.map((r) => `${r.id} ${r.status}`)
  assert.ok(ids(false, -80).includes('width fail'))
  assert.ok(!ids(true, -80).some((r) => r.startsWith('width')))
  assert.ok(ids(true, -80).includes('centred pass'))
  assert.ok(ids(true, -10).includes('centred fail'))
})

test('sounds that play together are judged for clashes, landing together, peak and audibility', () => {
  const note = (hz: number, amp = 0.2, at = 0.02) => {
    const x = new Float32Array(Math.round(0.6 * RATE))
    x.set(make(0.4, (t) => amp * Math.sin(TAU * hz * t) * Math.min(1, t / 0.003) * Math.exp(-t / 0.3)), Math.round(at * RATE))
    const pcm = mono(x, RATE)
    return { pcm, metrics: analyze(pcm, 20).metrics, leadMs: 20 }
  }
  const rules = { ...RULES, overlapRules: loadRules().overlapRules }
  const pair = (b: string, at = 0, on?: string) => ({ id: 'x', members: [{ sound: 'a' }, { sound: b, at, on }], land: [[b, 'a']] as [string, string][] })
  const sounds = { a: note(440), semitone: note(466.16), fifth: note(659.26), tone: note(493.88), loud: note(659.26, 0.9), faint: note(659.26, 0.002) }
  const status = (o: ReturnType<typeof pair>, id: string) => judgeOverlap(rules, o, sounds).results.find((r) => r.id === id)?.status
  assert.equal(status(pair('semitone'), 'clash'), 'fail')
  assert.equal(status(pair('fifth'), 'clash'), 'pass')
  assert.equal(status(pair('fifth', 500), 'clash'), 'pass', 'notes that do not sound together cannot clash')
  assert.equal(status(pair('fifth'), 'land fifth>a'), 'pass')
  assert.equal(status(pair('fifth', 40), 'land fifth>a'), 'fail', 'one note 40 ms late')
  assert.equal(status(pair('loud'), 'peak'), 'fail', 'two loud notes together reach the limiter')
  assert.equal(status(pair('fifth'), 'peak'), 'pass')
  assert.equal(status(pair('faint'), 'heard faint'), 'fail', 'a note 40 dB under the other is buried')
  assert.equal(status(pair('loud', 0, 'phone'), 'peak'), undefined, 'a phone and the board do not mix electrically')
  assert.equal(status(pair('faint', 0, 'phone'), 'heard faint'), undefined)
  assert.equal(judgeOverlap(rules, pair('gone'), sounds).results[0].status, 'skip')
  assert.equal(status(pair('tone'), 'clash'), 'fail', 'a whole tone between two notes that ring')
  const clipped = { ...sounds.tone, metrics: { ...sounds.tone.metrics, melody: { ...sounds.tone.metrics.melody, notes: sounds.tone.metrics.melody.notes.map((n) => ({ ...n, lengthMs: 150 })) } } }
  assert.equal(judgeOverlap(rules, pair('tone'), { ...sounds, tone: clipped }).results.find((r) => r.id === 'clash')?.status, 'pass', 'a whole tone that does not ring is a passing step')
  const rated = (rate: number) => judgeOverlap(rules, { id: 'r', members: [{ sound: 'a' }, { sound: 'a', at: 0, rate }] }, sounds).results.find((r) => r.id === 'clash')?.status
  assert.equal(rated(1.1225), 'fail', 'A4 at rate 1.1225 is B4, a tone above')
  assert.equal(rated(1.4983), 'pass', 'at 1.4983 it is a fifth above')
  const rateHeard = atRate(sounds.a, 2)
  near(rateHeard.metrics.melody.notes[0].midi - sounds.a.metrics.melody.notes[0].midi, 12, 0.01, 'an octave up')
  near(rateHeard.pcm.left.length, sounds.a.pcm.left.length / 2, 1, 'in half the time')
  const order = (inside: [string, string]) => judgeOverlap(rules, { id: 'o', members: [{ sound: 'a' }, { sound: 'fifth', at: 100 }], inside: [inside] }, sounds).results.find((r) => r.id.startsWith('inside'))?.status
  assert.equal(order(['fifth', 'a']), 'pass', 'it enters after the other has begun')
  assert.equal(order(['a', 'fifth']), 'fail', 'its note sounds 100 ms before the one it lands inside')
})

test('a rule names the device it judges for: a phone speaker only for what a phone plays, and a phone cue at the phone\'s gain', () => {
  const rules: Rules = { ...RULES, every: [{ id: 'level', metric: 'played.perceived', relativeTo: 'tier', pass: [-1.5, 1.5] }], roles: { sting: { rules: [{ id: 'phone', on: 'phone', metric: 'translation.phone.lostDb', pass: [-3, null] }, { id: 'tv', on: 'board', metric: 'translation.tv.lostDb', pass: [-3, null] }] } } }
  const ids = (on?: 'board' | 'phone' | 'both') => judge(rules, { role: 'sting', on }, fixture()).results.map((r) => r.id)
  assert.deepEqual(ids(), ['level', 'tv'])
  assert.deepEqual(ids('phone'), ['level', 'phone'])
  assert.deepEqual(ids('both'), ['level', 'phone', 'tv'])
  const m = fixture(), at = m.loudness.perceived
  const played = playedOf(rules, { on: 'phone' }, mono(sine(440, 0.1, 0.3), RATE), m)
  near(played.perceived - at, -6, 0.01, 'the phone plays it 6 dB down')
  assert.ok(played.phon < m.loudness.phon - 4, `and it is heard quieter: ${played.phon} against ${m.loudness.phon}`)
  assert.equal(judge(rules, { tier: 'signal', on: 'phone' }, { ...m, played }).results[0].value, played.perceived)
})

test('rules.json is whole: every role, tier and family member it names exists', () => {
  const rules = loadRules()
  for (const [name, entry] of Object.entries(rules.sounds)) {
    if (entry.role) assert.ok(rules.roles[entry.role], `${name} has role ${entry.role}`)
    if (entry.tier) assert.ok(entry.tier in rules.tiers, `${name} has tier ${entry.tier}`)
  }
  for (const f of rules.families) {
    for (const m of f.members) assert.ok(rules.sounds[m], `family ${f.id} names ${m}`)
    for (const p of f.pairs ?? []) assert.ok((p.kind === 'echo' ? !!rules.sounds[p.call] : f.members.includes(p.call)) && f.members.includes(p.response), `family ${f.id} pairs ${p.call} and ${p.response}`)
    if (f.key && typeof f.key.scale === 'string') assert.ok(rules.scales[f.key.scale], `family ${f.id} scale`)
  }
  for (const o of rules.overlaps ?? []) {
    for (const m of o.members) assert.ok(entryFor(rules, m.sound).role, `overlap ${o.id} names ${m.sound}`)
    for (const [a, b] of o.land ?? []) assert.ok(o.members.some((m) => m.sound === a) && o.members.some((m) => m.sound === b), `overlap ${o.id} lands ${a} on ${b}`)
  }
  for (const rule of [...rules.every, ...(rules.centred ?? []), ...Object.values(rules.roles).flatMap((r) => r.rules)]) assert.ok(rule.pass || rule.in, `rule ${rule.id} has a target`)
})

test('the audition server only serves files inside a take', () => {
  assert.deepEqual(takeFile('/00-baseline/wav/leader.wav'), { take: '00-baseline', path: 'wav/leader.wav', type: 'audio/wav' })
  assert.equal(takeFile('/00-baseline/thumb/bed-groove-0.5.png?x=1')?.type, 'image/png')
  assert.equal(takeFile('/00-baseline/sheet-2.png')?.path, 'sheet-2.png')
  assert.equal(takeFile('/00-baseline/take.json')?.type, 'application/json')
  for (const bad of ['/../takes/00-baseline/take.json', '/00-baseline/wav/../../x.wav', '/00-baseline/wav/..%2f..%2fx.wav', '/00-baseline/wav/a..wav', '/00-baseline/notes.txt', '/00-baseline/wav/x.mp3'])
    assert.equal(takeFile(bad), null, bad)
})

test('the tone page only serves a set\'s recordings and its tones.json', () => {
  assert.deepEqual(toneFile('/01-groove-melody/mallet.marimba.1.wav'), { set: '01-groove-melody', path: 'mallet.marimba.1.wav', type: 'audio/wav' })
  assert.equal(toneFile('/01-groove-melody/tones.json?x=1')?.type, 'application/json')
  assert.equal(toneFile('/groove/band.keys.full.flac')?.type, 'audio/flac')
  for (const bad of ['/../takes/00-baseline/take.json', '/01-a/../02-b/x.wav', '/01-a/..%2fx.wav', '/01-a/a..wav', '/01-a/sub/x.wav', '/01-a/notes.txt', '/01-a/x.mp3', '/01-a/other.json', '/01-a/', '/x.wav'])
    assert.equal(toneFile(bad), null, bad)
})

test('a sound is the same in two takes when its recordings match to 60 dB, and not when its ending moved', () => {
  const dir = mkdtempSync(join(tmpdir(), 'twins-'))
  const tone = (ring: number, level = 0.5): Pcm => {
    const left = Float32Array.from({ length: RATE / 2 }, (_, i) => level * Math.sin((TAU * 440 * i) / RATE) * Math.exp(-i / (ring * RATE)))
    return { rate: RATE, left, right: left }
  }
  const put = (take: string, name: string, p: Pcm) => {
    mkdirSync(join(dir, take, 'wav'), { recursive: true })
    writeFileSync(join(dir, take, 'wav', `${name}.wav`), encodeWav(p))
  }
  for (const [name, now] of [['same', tone(0.1)], ['near', tone(0.1, 0.5002)], ['tail', tone(0.12)]] as const) {
    put('01-a', name, tone(0.1))
    put('02-b', name, now)
  }
  put('02-b', 'new', tone(0.1))
  try {
    assert.deepEqual(twins(dir, '01-a', '02-b').sort(), ['near', 'same'])
    assert.deepEqual(twins(dir, '../01-a', '02-b'), [])
    assert.deepEqual(twins(dir, '03-none', '02-b'), [])
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a role\'s rule with the id of a shared rule is read in its place', () => {
  const rules = loadRules()
  const peaks = (role: string) => rulesFor(rules, {}, role).filter((r) => r.id === 'peak')
  assert.deepEqual(peaks('scene').map((r) => r.pass), [rules.roles.scene.rules.find((r) => r.id === 'peak')!.pass])
  assert.deepEqual(peaks('chime').map((r) => r.pass), [rules.every.find((r) => r.id === 'peak')!.pass])
})

test('a recipe file\'s look is named for the file and the recipe, and judged as the cue it names', () => {
  const layers = [{ source: 'sine' }]
  assert.deepEqual(recipeIn('cache/try/a.json', { leader: layers, other: layers }, 'other'), { recipe: layers, cue: 'other', name: 'a-other' })
  assert.equal(recipeIn('cache/try/b.json', { leader: layers }).name, 'b-leader', 'two files with one key do not share a name')
  assert.deepEqual(recipeIn('x/leader.json', layers), { recipe: layers, cue: 'leader', name: 'leader' })
  assert.equal(recipeIn('t/recipes.json', { recipes: { podium: layers }, standard: {} }, 'podium').cue, 'podium')
})

const momentRules = loadRules().momentRules!
const summed = (stems: Stem[], seconds: number): Pcm => {
  const x = new Float32Array(seconds * RATE)
  for (const s of stems) s.pcm.left.forEach((v, i) => { x[Math.round((s.atMs / 1000) * RATE) + i] += v })
  return mono(x, RATE)
}
const moment = (stems: Stem[], seconds: number) => {
  const m = readMoment(momentRules, stems, summed(stems, seconds))
  return { m, status: Object.fromEntries(judgeMoment(momentRules, m).map((r) => [r.id, r.status])) }
}
const stem = (sound: string, atMs: number, x: Float32Array): Stem => ({ sound, atMs, pcm: mono(x, RATE), leadMs: 0 })

test('a moment counts different sounds in front together, and a run of one sound as one', () => {
  const tones = [300, 700, 1500, 3000].map((hz, i) => stem(`t${hz}`, 200 + i * 60, sine(hz, 0.1, 0.6)))
  const mess = moment(tones, 2)
  assert.equal(mess.m.most, 4)
  assert.equal(mess.status.crowd, 'fail')
  assert.equal(mess.m.smears.length, 3)
  const run = moment(Array.from({ length: 6 }, (_, i) => stem('flap', 200 + i * 60, sine(700, 0.1, 0.2))), 2)
  assert.equal(run.m.most, 1)
  assert.deepEqual([run.status.crowd, run.status.onsets, run.status.smear], ['pass', 'pass', 'pass'])
})

test('a build-up wants a payoff twice as loud, and one that ends its moment is the payoff', () => {
  const swell = (amp: number) => stem('swell', 200, make(1.5, (t) => amp * (t / 1.5) ** 3 * Math.sin(TAU * 500 * t)))
  const hit = stem('hit', 1700, sine(500, 0.2, 0.4))
  assert.equal(moment([swell(0.03), hit], 3).status['swell swell'], 'pass')
  assert.equal(moment([swell(0.15), hit], 3).status['swell swell'], 'fail')
  assert.equal(moment([swell(0.4), hit], 3).status['swell swell'], 'fail')
  assert.equal(moment([swell(0.4)], 3).status['swell swell'], undefined)
})

test('a sound far under another is reported as one nobody hears', () => {
  const { m } = moment([stem('loud', 200, sine(1000, 0.3, 1)), stem('faint', 500, sine(1200, 0.002, 0.2))], 2)
  assert.deepEqual(m.buried, ['faint@500'])
})
