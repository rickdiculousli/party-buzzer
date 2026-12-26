import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { bandFile, CHARTS, isLoops, loopFile, VOICE_FILES, type Chart } from './band/charts.ts'
import { GROOVE_FILES } from './music.ts'
import { addLayer, clampField, filesOf, getPath, HEARD_ON, playsOn, RECIPES, removeLayer, setPath, span } from './cues.ts'
import { FILES, filesFor } from './sound.ts'
import type { Recipe } from './synth.ts'

const SAMPLE: Record<string, Recipe> = {
  stamp: [{ source: 'noise', decay: 60 }, { source: 'sine', freq: 900, decay: 40 }],
}

test('a path reads one field out of one layer', () => {
  assert.equal(getPath(SAMPLE, 'stamp.1.freq'), 900)
  assert.equal(getPath(SAMPLE, 'stamp.0.decay'), 60)
  assert.equal(getPath(SAMPLE, 'stamp.0.release'), undefined)
  assert.equal(getPath(SAMPLE, 'nope.0.freq'), undefined)
})

test('every shipped recipe is non-empty', () => {
  for (const [cue, r] of Object.entries(RECIPES)) assert.ok(r.length > 0, `${cue} is empty`)
})

test('every file a recipe or a bed voice plays is band audio or a credited clip in client/public', () => {
  assert.ok(FILES.length > 0)
  const credits = readFileSync(new URL('./public/sounds/CREDITS.md', import.meta.url), 'utf8')
  for (const file of FILES) {
    assert.ok(existsSync(new URL(`./public${file}`, import.meta.url)), `${file} is missing`)
    if (file.startsWith('/sounds/band/')) {
      assert.ok(Object.entries(CHARTS as Record<string, Chart>).some(([name, chart]) => (isLoops(chart) ? chart.loops.some((l) => loopFile(name, l.name) === file) : bandFile(name) === file)), `${file} is not band audio: it has no chart in charts.ts`)
    } else {
      const base = file.replace(/^\/sounds\//, '')
      assert.ok(credits.includes(`| \`${base}\` |`), `${file} is not credited in client/public/sounds/CREDITS.md`)
    }
  }
})

const BED_FILES = [...VOICE_FILES, ...GROOVE_FILES]

test('a surface primes the files of the cues it plays: the board the beds too, a phone no bed', () => {
  const recipes = Object.entries(RECIPES as Record<string, Recipe>)
  for (const on of ['board', 'phone'] as const) {
    for (const [cue, recipe] of recipes)
      if (playsOn(cue, on)) for (const file of filesOf(recipe)) assert.ok(filesFor(on).includes(file), `the ${on} plays ${cue} and does not prime ${file}`)
    for (const file of filesFor(on))
      assert.ok(BED_FILES.includes(file) || recipes.some(([cue, recipe]) => playsOn(cue, on) && filesOf(recipe).includes(file)), `the ${on} primes ${file} and plays no cue that uses it`)
  }
  for (const file of BED_FILES) {
    assert.ok(filesFor('board').includes(file), `${file} is a bed voice the board does not prime`)
    assert.ok(!filesFor('phone').includes(file), `${file} is a bed voice a phone would download`)
  }
  for (const cue of Object.keys(HEARD_ON)) assert.ok(cue in RECIPES, `${cue} is heard on a phone and has no recipe`)
})

test('setPath writes one field and leaves the source table alone', () => {
  const out = setPath(SAMPLE, 'stamp.1.freq', 1200)
  assert.equal(out.stamp[1].freq, 1200)
  assert.equal(SAMPLE.stamp[1].freq, 900, 'the source table was mutated')
})

test('setPath can introduce a field the layer omits', () => {
  assert.equal(setPath(SAMPLE, 'stamp.0.sustain', 120).stamp[0].sustain, 120)
})

test('setPath naming nothing real returns the table unchanged', () => {
  assert.equal(setPath(SAMPLE, 'stamp.9.freq', 1), SAMPLE)
  assert.equal(setPath(SAMPLE, 'stamp.0.nope', 1), SAMPLE)
  assert.equal(setPath(SAMPLE, 'junk', 1), SAMPLE)
})

test('span is the longest layer end, delay included', () => {
  assert.equal(span([{ source: 'sine', attack: 10, decay: 90 }]), 100)
  assert.equal(
    span([
      { source: 'sine', attack: 10, decay: 90 },
      { source: 'noise', delay: 200, decay: 50 },
    ]),
    250,
  )
  assert.ok(span([]) > 0, 'an empty cue still needs a divisible axis')
})

test('clamps: nothing negative, level stays in 0..1, head cannot pass the file', () => {
  assert.equal(clampField('attack', -30), 0)
  assert.equal(clampField('sustain', 120.6), 121)
  assert.equal(clampField('level', 1.4), 1)
  assert.equal(clampField('level', -0.2), 0)
  assert.equal(clampField('head', 900, 400), 400)
  assert.equal(clampField('head', 120, 400), 120)
})

test('a new file layer plays whole the moment it is added', () => {
  const out = addLayer([], { file: '/sounds/stamp.wav' }, 216)
  assert.equal(out.length, 1)
  assert.deepEqual(out[0].source, { file: '/sounds/stamp.wav' })
  assert.equal(out[0].level, 1, 'no level means the layer is silent')
  assert.equal(out[0].sustain, 216, 'the envelope must cover the whole file')
})

test('a new oscillator layer is an audible pluck', () => {
  const [l] = addLayer([], 'sine')
  assert.equal(l.source, 'sine')
  assert.ok((l.decay ?? 0) > 0, 'a layer with no segments is silent')
  assert.ok((l.freq ?? 0) > 0)
})

test('addLayer appends without disturbing what was already there', () => {
  const src: Recipe = [{ source: 'noise', decay: 60 }]
  const out = addLayer(src, 'sine')
  assert.equal(out.length, 2)
  assert.deepEqual(out[0], { source: 'noise', decay: 60 })
})

test('removeLayer drops one and copies the rest', () => {
  const src: Recipe = [{ source: 'sine' }, { source: 'noise' }]
  const out = removeLayer(src, 0)
  assert.deepEqual(out, [{ source: 'noise' }])
  assert.equal(src.length, 2, 'the source recipe was mutated')
})

test('fm fields are paths of their own, and writing one makes the fm it belongs to', () => {
  const sine: Record<string, Recipe> = { bell: [{ source: 'sine', freq: 440, decay: 300 }] }
  assert.equal(getPath(sine, 'bell.0.fm.ratio'), undefined)
  const out = setPath(sine, 'bell.0.fm.index', 3)
  assert.deepEqual(out.bell[0].fm, { ratio: 1, index: 3 })
  assert.deepEqual(setPath(out, 'bell.0.fm.decay', 200).bell[0].fm, { ratio: 1, index: 3, decay: 200 })
  assert.equal(getPath(out, 'bell.0.fm.index'), 3)
  assert.equal(setPath(sine, 'bell.0.fm.nope', 1), sine)
  assert.equal(setPath(sine, 'bell.0.filter.freq', 1), sine)
})

test('drive, pan and the sends leave the recipe when dialled back to zero', () => {
  const on = setPath(SAMPLE, 'stamp.0.drive', 4)
  assert.equal(on.stamp[0].drive, 4)
  assert.deepEqual(setPath(on, 'stamp.0.drive', 0), SAMPLE)
  assert.equal(setPath(SAMPLE, 'stamp.1.pan', -0.5).stamp[1].pan, -0.5)
  assert.equal('hall' in setPath(setPath(SAMPLE, 'stamp.1.hall', 0.3), 'stamp.1.hall', 0).stamp[1], false)
  assert.equal(setPath(SAMPLE, 'stamp.0.sustain', 0).stamp[0].sustain, 0, 'an envelope field at zero stays written')
})

test('clamps: the produced fields stay in the range the engine plays', () => {
  assert.equal(clampField('pan', -4), -1)
  assert.equal(clampField('pan', 0.333), 0.33)
  assert.equal(clampField('drive', 90), 24)
  assert.equal(clampField('room', 1.6), 1)
  assert.equal(clampField('hall', -1), 0)
  assert.equal(clampField('fm.ratio', 0), 0.25)
  assert.equal(clampField('fm.index', 99), 24)
  assert.equal(clampField('fm.decay', -5), 0)
})
