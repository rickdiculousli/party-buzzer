import test from 'node:test'
import assert from 'node:assert/strict'
import { inkChoices } from './ink.ts'

test('a team is offered Ask only with two prompts in hand and Redraw only once a match', () => {
  assert.deepEqual(inkChoices(7, false), ['ask', 'guess', 'redraw'])
  assert.deepEqual(inkChoices(2, true), ['ask', 'guess'])
  assert.deepEqual(inkChoices(1, false), ['guess', 'redraw'])
  assert.deepEqual(inkChoices(0, true), ['guess'])
})
