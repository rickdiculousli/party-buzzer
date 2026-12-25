import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { matchAnswer } from './match.ts'
import { parsePack } from '../shared/pack.ts'

test('an exact answer matches, any variant does', () => {
  assert.ok(matchAnswer('Vermont', ['Vermont']))
  assert.ok(matchAnswer('VT', ['Vermont', 'VT', 'the Green Mountain State']))
  assert.ok(matchAnswer('green mountain state', ['Vermont', 'VT', 'the Green Mountain State']))
})

test('case, punctuation and articles are ignored', () => {
  assert.ok(matchAnswer('THE Green-Mountain State!', ['the Green Mountain State']))
})

test('ordinary STT mangling within one or two edits still matches', () => {
  assert.ok(matchAnswer('vermant', ['Vermont']))
  assert.ok(matchAnswer('the green mountin state', ['the Green Mountain State']))
  assert.ok(matchAnswer('pair us', ['Paris']))
})

test('extra spoken words are ignored', () => {
  assert.ok(matchAnswer('uh, the green mountain state?', ['the Green Mountain State']))
})

test('a different answer is rejected', () => {
  assert.equal(matchAnswer('New Hampshire', ['Vermont']), false)
  assert.equal(matchAnswer('their mound', ['Vermont']), false)
  assert.equal(matchAnswer('green mountain', ['the Green Mountain State']), false)
})

test('split a-/an- words and phonetic mispronunciations of rare words match', () => {
  for (const heard of [
    'aglet',
    'eaglet',
    'ee glet',
    'eglet',
    'eglit',
    'a glut',
    'a glit',
    'in a glut',
    'I glit',
    'an e-glet',
    'iglet',
    "Oh wait, I noticed one from Fitness Verb. It's a knee glit, right?",
    'a naglet',
  ]) {
    assert.ok(matchAnswer(heard, ['Aglet', 'aglets']), `expected ${heard} to match Aglet`)
  }
  assert.ok(matchAnswer('tiddle', ['Tittle', 'tittles']))
  assert.ok(matchAnswer('tital', ['Tittle']))
  assert.ok(matchAnswer('faro', ['Pharaoh']))
  assert.ok(matchAnswer('feenix', ['Phoenix']))
  assert.ok(matchAnswer('eyeful tower', ['Eiffel Tower']))
  assert.ok(matchAnswer('carry okey', ['Karaoke']))
  assert.ok(matchAnswer('roobik', ['Rubik']))
  assert.ok(matchAnswer('apitome', ['Epitome']))
  assert.ok(matchAnswer('hyperbol', ['Hyperbole']))
  assert.ok(matchAnswer('hyper bowl', ['Hyperbole']))
  assert.ok(matchAnswer('kwin oh ah', ['Quinoa']))
  for (const heard of ['Ari', 'Arie', 'Aurree', 'auri']) {
    assert.ok(matchAnswer(heard, ['Awry']), `expected ${heard} to match Awry`)
  }
  for (const heard of ['nokie', 'no key', 'Knock key', 'nyoki', 'Gannochi', 'Ganoki', 'Genochi']) {
    assert.ok(matchAnswer(heard, ['Gnocchi']), `expected ${heard} to match Gnocchi`)
  }
  assert.ok(matchAnswer('tuh sunami', ['Tsunami']))
  assert.ok(matchAnswer('puh terodactyl', ['Pterodactyl']))
  assert.ok(matchAnswer("Taylor's whipped.", ['Taylor Swift', 'Swift']))
  assert.ok(matchAnswer('uh, Taylors whipped', ['Taylor Swift', 'Swift']))
})

test('phonetic fuzzing still rejects close wrong words and short-word collisions', () => {
  for (const wrong of [
    'eagle',
    'eagles',
    'eyelet',
    'eyelid',
    'agate',
    'outlet',
    'amulet',
    'goblet',
    'omelet',
    'anklet',
    'a glove',
    'a needle',
    'a new eagle',
    'magnet',
    'gasket',
    'apple',
  ]) {
    assert.equal(matchAnswer(wrong, ['Aglet', 'aglets']), false, `expected ${wrong} to miss Aglet`)
  }
  assert.equal(matchAnswer('little', ['Tittle']), false)
  assert.equal(matchAnswer('block', ['Black']), false)
  assert.equal(matchAnswer('cold', ['Gold']), false)
  assert.equal(matchAnswer('cars', ['Mars']), false)
  assert.equal(matchAnswer('pure', ['Peru']), false)
  assert.equal(matchAnswer('coat', ['Cat']), false)
  assert.equal(matchAnswer('knocking', ['Gnocchi']), false)
  assert.equal(matchAnswer('sorry', ['Awry']), false)
  assert.equal(matchAnswer('what are you doing', ['Awry']), false)
  assert.equal(matchAnswer('I really thought I knew this area of trivia', ['Awry']), false)
  assert.equal(matchAnswer('paper bowl', ['Hyperbole']), false)
  assert.equal(matchAnswer('salami', ['Tsunami']), false)
  assert.equal(matchAnswer('tactile', ['Pterodactyl']), false)
  assert.equal(matchAnswer('Taylor Smith', ['Taylor Swift', 'Swift']), false)
  assert.equal(matchAnswer('East Virginia', ['West Virginia']), false)
  assert.equal(matchAnswer('Michael Jackson', ['Michael Jordan']), false)
  assert.equal(matchAnswer('Apollo 13', ['Apollo 11']), false)
})

test('an empty transcript never matches', () => {
  assert.equal(matchAnswer('', ['Vermont']), false)
  assert.equal(matchAnswer('the a an', ['Vermont']), false)
})

test('walk-read-quizbowl: the pack takes the answers the walkthrough speaks, and refuses the miss', () => {
  const { questions, errors } = parsePack(
    readFileSync(join(import.meta.dirname, '..', 'packs', 'walk-c.txt'), 'utf8'),
  )
  assert.deepEqual(errors, [])
  assert.equal(questions.length, 3)
  assert.ok(questions[1].fragments.length >= 4)

  assert.ok(matchAnswer('the Pacific Ocean', questions[0].answers))
  assert.ok(matchAnswer('Marie Curie', questions[1].answers))
  assert.ok(!matchAnswer('Rosalind Franklin', questions[1].answers))
})

test('walk-read-trivia: the pack takes the answers the walkthrough speaks, and refuses the miss', () => {
  const { questions, errors } = parsePack(
    readFileSync(join(import.meta.dirname, '..', 'packs', 'walk-trivia.txt'), 'utf8'),
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(questions.map((q) => q.kind), ['shown', 'shown', 'choice', 'closest', 'shown'])
  assert.equal(questions[2].correct, 2)
  assert.equal(questions[3].truth, 1665)

  assert.ok(matchAnswer('Mars', questions[0].answers))
  assert.ok(matchAnswer('Albert Einstein', questions[1].answers))
  assert.ok(!matchAnswer('Isaac Newton', questions[1].answers))
})
