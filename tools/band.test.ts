import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Voice } from '../client/band/charts.ts'
import { check as checkRecords, loadRecords, pinOf, stale } from './band/record.ts'
import { fontSource, loadManifest } from './band/manifest.ts'
import { finish, RATE } from './band/render.ts'
import { check, describe, REFERENCE, sampleMaps } from './band/reference.ts'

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
