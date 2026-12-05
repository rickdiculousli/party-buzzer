import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { distance, farthestFirst, report } from './hues.ts'
import { HUE_ORDER } from '../shared/hues.ts'

const css = readFileSync(new URL('../client/tokens.css', import.meta.url), 'utf8')

test('the identity ramp has at least ten hues, apart from each other and from every signal colour', () => {
  const { hues, pairs, signals } = report(css)
  assert.ok(hues.length >= 10, `${hues.length} hues`)
  assert.ok(pairs[0].d >= 9, `id-${pairs[0].a + 1} and id-${pairs[0].b + 1} are ${pairs[0].d.toFixed(1)} apart`)
  assert.ok(signals[0].d >= 5, `id-${signals[0].hue + 1} is ${signals[0].d.toFixed(1)} from ${signals[0].signal}`)
})

test('OKLab distance is zero for a colour against itself and grows with the gap', () => {
  assert.equal(distance('#4dd8e6', '#4dd8e6'), 0)
  assert.ok(distance('#000000', '#ffffff') > 99)
  assert.ok(distance('#ff0000', '#ff1000') < distance('#ff0000', '#00ff00'))
})

test('the server hands out hues farthest-first, and only hues the ramp defines', () => {
  assert.deepEqual(HUE_ORDER, farthestFirst(css))
})
