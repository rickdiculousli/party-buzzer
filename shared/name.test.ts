import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { guess, hasLonger, indexOf, itemPay, lookupName, nameCleared, nameCount, namePays, norm } from './name.ts'
import { parsePack } from './pack.ts'

const starter = parsePack(readFileSync('packs/name.txt', 'utf8'))
const states = starter.questions[0]!.items!
const africa = starter.questions[1]!.items!
const pixar = starter.questions[2]!.items!

test('starter pack parses cleanly with 50 US states, 54 African countries, and Pixar films', () => {
  assert.deepEqual(starter.errors, [])
  assert.equal(starter.questions.length, 3)
  assert.equal(states.length, 50)
  assert.equal(africa.length, 54)
  assert.ok(pixar.length >= 29)
})

test('word bubble matches mas, refuses ambiguous new, forgives cslif, and allows niger then nigeria', () => {
  const us = indexOf(states)
  assert.equal(guess('mas', us), 'Massachusetts')
  assert.equal(guess('new', us), undefined)
  assert.equal(guess('cslif', us), 'California')
  assert.equal(guess('ma', us), undefined)

  const af = indexOf(africa)
  assert.equal(guess('niger', af), 'Niger')
  assert.equal(hasLonger('niger', af, 'Niger'), true)
  assert.equal(guess('nigeria', af), 'Nigeria')
  assert.equal(hasLonger('nigeria', af, 'Nigeria'), false)
  assert.equal(guess('ivory', af), "Côte d'Ivoire")
  assert.equal(guess('swazi', af), 'Eswatini')
  assert.equal(guess('cape v', af), 'Cabo Verde')

  const px = indexOf(pixar)
  assert.equal(guess('up', px), 'Up')
  assert.equal(guess('toy story', px), 'Toy Story')
  assert.equal(hasLonger('toy story', px, 'Toy Story'), true)
  assert.equal(guess('toy story 2', px), 'Toy Story 2')
  assert.equal(guess('walle', px), 'WALL-E')
})

test('bubble does not leak what is left when other fitting items are already said', () => {
  const us = indexOf(states)
  const claims = [
    { item: 'New Hampshire', by: 'ada' },
    { item: 'New Jersey', by: 'bo' },
    { item: 'New Mexico', by: 'cy' },
  ]
  assert.deepEqual(lookupName('new', us, []), { kind: 'none' })
  assert.deepEqual(lookupName('new', us, claims), { kind: 'none' })
  assert.deepEqual(lookupName('new y', us, claims), { kind: 'offer', item: 'New York', longer: false })
})

test('taken items stop immediately unless a longer item starts with the text', () => {
  const af = indexOf(africa)
  const us = indexOf(states)
  assert.deepEqual(lookupName('cal', us, [{ item: 'California', by: 'cy' }]), { kind: 'taken', item: 'California', by: 'cy' })
  assert.deepEqual(lookupName('niger', af, [{ item: 'Niger', by: 'cy' }], false), { kind: 'offer', item: 'Niger', longer: true })
  assert.deepEqual(lookupName('niger', af, [{ item: 'Niger', by: 'cy' }], true), { kind: 'taken', item: 'Niger', by: 'cy' })
  assert.deepEqual(lookupName('nigeria', af, [{ item: 'Niger', by: 'cy' }], false), { kind: 'offer', item: 'Nigeria', longer: false })
  assert.deepEqual(lookupName('nigeria', af, [{ item: 'Nigeria', by: 'bo' }], false), { kind: 'taken', item: 'Nigeria', by: 'bo' })
})

test('each item pays a quarter of the question value and cleared detects a finished list', () => {
  assert.equal(itemPay(200), 50)
  assert.equal(itemPay(100), 25)
  const claims = [
    { item: 'California', by: 'ada' },
    { item: 'Texas', by: 'ada' },
    { item: 'Maine', by: 'bo' },
  ]
  assert.deepEqual(namePays(claims, 200), { ada: 100, bo: 50 })
  assert.equal(nameCount({ total: 3, claims }, 'ada'), 2)
  assert.equal(nameCleared({ total: 4, claims }), false)
  assert.equal(nameCleared({ total: 3, claims }), true)
  assert.equal(norm('The Incredibles'), 'incredibles')
})
