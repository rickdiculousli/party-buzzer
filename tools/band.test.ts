import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Voice } from '../client/band/charts.ts'
import { check as checkRecords, credited, loadRecords, pinOf, stale, type Entry } from './band/record.ts'
import { definitions, usedBy, withShared } from './band/shared.ts'
import { checkRoom, roomLine } from './band/room.ts'
import { fontSource, loadManifest, prune, type Source } from './band/manifest.ts'
import { finish, RATE } from './band/render.ts'
import { readSlots, slotSummary, slotWarnings, tuning } from './band/slots.ts'
import { check, describe, REFERENCE, sampleMaps, writtenNotes } from './band/reference.ts'
import { expand, mappingOf, perSlot, soundOf, soundText, soundsOf, withSound, type Sound } from './band/sounds.ts'

test('every committed band WAV is the render of its chart, its entry in charts.ts and its pinned instruments', () => {
  assert.deepEqual(checkRecords(), [])
})

const MAPS = sampleMaps()

test(`every example in the Strudel reference runs on the pinned Strudel packages, ${MAPS ? 'sample names included' : 'sample names skipped: the sample maps are not in cache/band/instruments/'}`, async () => {
  const report = await check(readFileSync(REFERENCE, 'utf8'), MAPS)
  assert.ok(report.examples > 0)
  assert.deepEqual(report.failures.map((f) => describe(REFERENCE, f)), [])
})

test('a WAV is stale when its chart, its entry, the renderer or an instrument has changed, and when it was never rendered', () => {
  const m = loadManifest()
  const [name, held] = Object.entries(loadRecords())[0]
  assert.equal(stale(name, { [name]: held }, m), null)
  assert.match(stale(name, {}, m)!, /never been rendered/)
  for (const [field, why] of [['chart', /chart changed/], ['params', /charts\.ts changed/], ['renderer', /renderer changed/], ['wav', /not the one its render wrote/]] as const)
    assert.match(stale(name, { [name]: { ...held, [field]: 'other' } }, m)!, why)
  const key = Object.keys(held.instruments)[0]
  assert.equal(pinOf(m, key), held.instruments[key])
  assert.match(stale(name, { [name]: { ...held, instruments: { ...held.instruments, [key]: 'other' } } }, m)!, /instrument file/)
})

test('the credits table lists each source the renders used, in the manifest\'s order, with the WAVs that use it', () => {
  const source = (credit: string): Source => ({ credit, licence: `${credit} licence`, from: '', files: {} })
  const m = { sources: { A: source('a'), B: source('b'), C: source('c') } }
  const used = (...keys: string[]): Entry => ({ chart: '', params: '', renderer: '', wav: '', instruments: Object.fromEntries(keys.map((k) => [k, ''])) })
  const text = '# x\n\n| WAV | Instrument source | Licence as stated |\n| --- | --- | --- |\n| old | row | here |\n\nafter\n'
  assert.equal(credited(text, { y: used('C/1', 'A/2'), x: used('A/1') }, m), '# x\n\n| WAV | Instrument source | Licence as stated |\n| --- | --- | --- |\n| `band/x.wav`, `band/y.wav` | a | a licence |\n| `band/y.wav` | c | c licence |\n\nafter\n')
})

test('a soundfont file names the font it came from', () => {
  assert.equal(fontSource('0560_FluidR3_GM_sf2_file.js'), 'FluidR3_GM')
  assert.equal(fontSource('12835_0_Chaos_sf2_file.js'), 'Chaos')
  assert.equal(fontSource('../secret.js'), null)
})

const VOICE: Voice = { channels: 1, slotMs: 500, slots: [40, 45] }
const slot = (VOICE.slotMs / 1000) * RATE

function voice(edit: (left: Float32Array) => void = () => {}) {
  const left = new Float32Array(2 * slot)
  for (let s = 0; s < 2; s++) for (let i = 0; i < slot / 2; i++) left[s * slot + i] = 0.5 * Math.sin(i / 20)
  edit(left)
  return { left, right: left.slice(), cps: 2, onsets: [{ cycle: 0, at: 0, midi: 40 }, { cycle: 1, at: 0.5, midi: 45 }] }
}

test('a voice render passes when each slot plays its own pitch from its start and is silent by its end', () => {
  const { pcm, problems } = finish(voice(), VOICE)
  assert.deepEqual(problems, [])
  assert.equal(pcm.left, pcm.right)
  assert.equal(pcm.left.at(-1), 0)
})

test('a voice render is refused for a wrong pitch, a late note, a slot that bleeds, a silent slot, a wrong tempo and a hot peak', () => {
  const said = (out: ReturnType<typeof voice>, chart: Voice = VOICE) => finish(out, chart).problems.join('\n')
  assert.match(said({ ...voice(), onsets: [{ cycle: 0, at: 0, midi: 41 }, { cycle: 1, at: 0.5, midi: 45 }] }), /slot 0 \(pitch 40\): the chart plays pitch 41/)
  assert.match(said({ ...voice(), onsets: [{ cycle: 0, at: 0, midi: 40 }, { cycle: 1, at: 0.6, midi: 45 }] }), /slot 1 \(pitch 45\): a note starts 100 ms into the cycle/)
  assert.match(said({ ...voice(), onsets: [{ cycle: 0, at: 0, midi: 40 }] }), /slot 1 \(pitch 45\): the chart plays no note/)
  assert.match(said(voice((left) => left.fill(0.2, slot - 100, slot))), /slot 0 \(pitch 40\) still sounds at -14\.0 dBFS/)
  assert.match(said(voice((left) => left.fill(0, slot))), /slot 1 \(pitch 45\) is silent/)
  assert.match(said({ ...voice(), cps: 1 }), /plays a cycle of 1000 ms/)
  assert.match(said(voice((left) => left.fill(0.95, 10, 20))), /true peak .* is above -1 dBFS/)
})

test('a slot with a name instead of a pitch takes any sound, and is still held to its start and its end', () => {
  const kit: Voice = { ...VOICE, slots: ['kick', 45] }
  const hits = { ...voice(), onsets: [{ cycle: 0, at: 0, midi: null }, { cycle: 1, at: 0.5, midi: 45 }] }
  assert.deepEqual(finish(hits, kit).problems, [])
  assert.match(finish(hits, VOICE).problems.join('\n'), /slot 0 \(pitch 40\): the chart plays pitch null/)
  assert.match(finish({ ...hits, onsets: [{ cycle: 0, at: 0.1, midi: null }, hits.onsets[1]] }, kit).problems.join('\n'), /slot 0 \(kick\): a note starts 100 ms into the cycle/)
  assert.match(finish({ ...hits, onsets: [hits.onsets[1]] }, kit).problems.join('\n'), /slot 0 \(kick\): the chart plays no note/)
})

test('a phrase render is refused when it is silent or still sounding where the file ends', () => {
  const quiet = new Float32Array(RATE)
  assert.match(finish({ left: quiet, right: quiet.slice(), cps: 1, onsets: [] }, { channels: 2, cycles: 1, tail: 0 }).problems.join('\n'), /silent/)
  const cut = new Float32Array(RATE).fill(0.3)
  const { pcm, problems } = finish({ left: cut, right: cut.slice(), cps: 1, onsets: [] }, { channels: 2, cycles: 1, tail: 0 })
  assert.match(problems.join('\n'), /still sounds at -10\.5 dBFS where the file ends/)
  assert.notEqual(pcm.left, pcm.right)
  assert.equal(pcm.left.at(-1), 0)
})

const tone = (partials: [hz: number, amp: number][], seconds = 0.5) =>
  Float32Array.from({ length: seconds * RATE }, (_, i) => partials.reduce((sum, [hz, amp]) => sum + amp * Math.sin((2 * Math.PI * hz * i) / RATE), 0))
const hz = (midi: number, cents = 0) => 440 * 2 ** ((midi - 69 + cents / 100) / 12)

test('a slot\'s tuning is read on its partials, in cents off its pitch', () => {
  const sharp = tone([1, 2, 3, 4].map((h) => [h * hz(81, 17), 0.2 / h]))
  assert.ok(Math.abs(tuning(sharp, RATE, 81)! - 17) < 1, `an A5 17 cents sharp reads ${tuning(sharp, RATE, 81)}`)
  const low = tone([1, 2, 3].map((h) => [h * hz(41, -14), 0.2]), 0.9)
  assert.ok(Math.abs(tuning(low, RATE, 41)! + 14) < 1, `an F2 14 cents flat reads ${tuning(low, RATE, 41)}`)
  const drum = tone([[hz(45, 35), 0.3], [hz(45, -16), 0.3], [1.5 * hz(45), 0.1]], 0.9)
  assert.ok(Math.abs(tuning(drum, RATE, 45)! - 9.5) < 2, `twin partials either side of A2 read ${tuning(drum, RATE, 45)}, between them`)
  assert.equal(tuning(new Float32Array(RATE / 2), RATE, 60), null)
})

test('a voice warns for a slot far off its pitch and for pitched slots far apart in level; names are left alone', () => {
  const voice: Voice = { channels: 1, slotMs: 500, slots: [57, 69, 'kick'] }
  const left = new Float32Array(1.5 * RATE)
  left.set(tone([[hz(57), 0.3], [2 * hz(57), 0.1]], 0.4))
  left.set(tone([[hz(69, 22), 0.03]], 0.4), 0.5 * RATE)
  left.set(tone([[90, 0.01]], 0.1), RATE)
  const rows = readSlots({ rate: RATE, left, right: left }, voice)
  assert.deepEqual(rows.map((r) => (r.cents === null ? null : Math.round(r.cents) || 0)), [0, 22, null])
  assert.match(slotWarnings(rows).join('\n'), /slot 1 \(pitch 69\) sounds 22 cents sharp\n.*differ by \d+\.\d dB in level; pitch 69 is the quietest/)
  assert.match(slotSummary(rows), /^3 slots, peaks .* dBFS, pitched slots .* LUFS, tuning 0 to \+22 cents$/)
  assert.deepEqual(slotWarnings(rows.slice(0, 1)), [])
})

test('pruning the manifest drops the pins no rendered chart uses', () => {
  const m = { sources: { font: { licence: '', credit: '', from: '', files: { 'a.js': '1', 'b.js': '2' } } } }
  assert.deepEqual(prune(m, ['font/a.js', 'font/map']), ['font/b.js'])
  assert.deepEqual(m.sources.font.files, { 'a.js': '1' })
})

test('charts read at once each give their own notes and leave the console as it was', async () => {
  const log = console.log, error = console.error
  const [a, b] = await Promise.all([writtenNotes('setcpm(60)\nnote("c4 e4")', 1), writtenNotes('setcpm(60)\nnote("g4 a4 b4")', 1)])
  assert.deepEqual([a.length, b.length], [2, 3])
  assert.ok(console.log === log && console.error === error, 'a chart read left the console silenced')
})

test('a chart depends on the shared definitions it names, and the room on its own definition alone', () => {
  const shared = 'const msAt = (bpm) => (x) => reify(x).mul(bpm / 240000)\n\nconst tuneRoom = { roomsize: 1, roomfade: 0.1, roomlp: 15000, roomdim: 1000, amount: 1 }\n'
  assert.deepEqual([...definitions(shared).keys()], ['msAt', 'tuneRoom'])
  assert.deepEqual(usedBy('const ms = msAt(90)\n$: note("c").room(.2)', shared), [definitions(shared).get('msAt')])
  assert.deepEqual(usedBy('$: note("c")', shared), [])
  assert.match(withShared('$: note("c")', shared), /^const msAt[\s\S]*tuneRoom[\s\S]*\$: note\("c"\)$/)
})

test('a room to hear or keep is five numbers in their ranges, and which room the game plays', () => {
  const room = { roomsize: 2, roomfade: 0.1, roomlp: 12000, roomdim: 800, amount: 1 }
  assert.deepEqual(checkRoom({ room, use: 'tune' }), { room, use: 'tune' })
  assert.deepEqual(checkRoom({ room }), { room, use: 'game' })
  assert.match(String(checkRoom({ room: { ...room, roomsize: 99 } })), /roomsize is a number from/)
  assert.match(String(checkRoom({ room: { ...room, amount: '1' } })), /amount is a number/)
  assert.match(String(checkRoom({ room, use: 'hall' })), /use is game or tune/)
  assert.equal(roomLine(room), 'const tuneRoom = { roomsize: 2, roomfade: 0.1, roomlp: 12000, roomdim: 800, amount: 1 }')
})


test('a sound written into the tune reads back as the same sound', () => {
  const s: Sound = { voice: '.s("cajon").layer(x => x, x => x.s("clave").n(4).velocity(.3)).room(.2)', slots: { 0: { n: 8 }, 1: { n: 9, speed: 0.94 } }, even: { 1: 0.8 }, level: 0.11954, volume: -1.5 }
  const text = soundText('beat head', s)
  assert.match(text, /^const beat_head = sound\(\(x\) => x\.s\("cajon"\)/)
  assert.deepEqual(soundOf(text), { name: 'beat_head', sound: s })
  const tune = `setcpm(1)\n\n${text}\n\nconst ting = sound((x) => x.s("handchimes"), { transpose: -12, level: 1, volume: 0 })\n\nbeat_head: n("0 1").apply(beat_head)`
  assert.deepEqual(Object.keys(soundsOf(tune)), ['beat_head', 'ting'])
  const next = withSound(tune, 'beat head', { voice: '.s("darbuka")', level: 1, volume: 0 })
  assert.equal(soundsOf(next).beat_head.voice, '.s("darbuka")')
  assert.equal(soundsOf(next).ting.transpose, -12)
  assert.throws(() => withSound(tune, 'click', s), /declares no sound click/)
})

test('a control the old sheets set per slot becomes that slot\'s, and the rest of the voice stays', () => {
  assert.deepEqual(expand('.7492 1!7'), ['.7492', '1', '1', '1', '1', '1', '1', '1'])
  const { voice, by } = perSlot('.s("balafon_soft").speed("<.7492 1!7>").release(.1)', 8)
  assert.equal(voice, '.s("balafon_soft").release(.1)')
  assert.deepEqual(by.map((c) => c.speed), [0.7492, 1, 1, 1, 1, 1, 1, 1])
  assert.equal(perSlot('.s("x").lpf("<800 1200>")', 8).voice, '.s("x").lpf("<800 1200>")')
})

test('a pitched instrument shifted by an octave is one transpose, and only the slots that differ are named', () => {
  assert.deepEqual(mappingOf([67, 69, 72], [55, 57, 60], false), { transpose: -12 })
  assert.deepEqual(mappingOf([67, 69, 72], [60, 57, 60], false, [{ speed: 0.7492 }, {}, {}]), { transpose: -12, slots: { 67: { note: 60, speed: 0.7492 } } })
  assert.deepEqual(mappingOf([67, 69], [67, 69], false), {})
  assert.deepEqual(mappingOf(['beat', 'beat-2'], [8, 9], true), { slots: { 0: { n: 8 }, 1: { n: 9 } } })
})
