import test from 'node:test'
import assert from 'node:assert/strict'
import { REFUSE_GAP_MS, face, refusable } from './dome.ts'

const LABELS = [
  'Buzz', 'Wait', 'In', 'Out', 'Locked', 'You’re up', 'Test buzzer', 'Buzzer tested', 'Frozen', 'Duel', 'Nobody',
  'Listen', 'Pick', 'Right', 'Wrong', 'No pick', 'No guess', 'Time’s up', 'Nearest', 'Second', 'Exact', '1,234,567 off',
  'Final', 'Winner', 'Hold to answer', 'Let go to send', 'Let go to cancel', 'Hold a little longer', 'Say it out loud',
  'Join the game', 'Play as Wolfeschlegelsteinhausen', 'Ada', 'Maximiliana Featherstonehaugh', 'Wolfeschlegelsteinhausen',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '東京特許許可局の長い名前',
]

test('a short call fills the dome on one line at the cap', () => {
  assert.deepEqual(face('Buzz'), { lines: ['Buzz'], size: 0.27 })
  assert.deepEqual(face('  In '), { lines: ['In'], size: 0.27 })
})

test('two words stack when stacking buys a bigger face', () => {
  assert.deepEqual(face('You’re up').lines, ['You’re', 'up'])
  assert.deepEqual(face('No pick').lines, ['No', 'pick'])
  assert.deepEqual(face('Hold to answer').lines, ['Hold to', 'answer'])
  assert.deepEqual(face('Hold a little longer').lines, ['Hold a', 'little', 'longer'])
})

test('a name with no space is cut evenly instead of shrinking to nothing', () => {
  const f = face('Wolfeschlegelsteinhausen')
  assert.deepEqual(f.lines, ['Wolfeschlege-', 'lsteinhausen'])
  assert.ok(f.size > 0.1)
})

test('every label fits the dome: no line wider than the chord, no stack taller than the cap', () => {
  for (const label of LABELS) {
    const f = face(label)
    const widest = Math.max(...f.lines.map((l) => [...l].reduce((n, ch) => n + (ch.codePointAt(0)! > 0x2e7f ? 2 : 1), 0)))
    assert.ok(f.lines.length <= 3, `${label} takes ${f.lines.length} lines`)
    assert.ok(f.size > 0 && f.size <= 0.27, `${label} is sized ${f.size}`)
    assert.ok(f.size * widest <= 1.43 + 1e-9, `${label} is ${f.size * widest} domes wide`)
    assert.ok(f.size * f.lines.length * 0.9 <= 0.62 + 1e-9, `${label} is too tall`)
    assert.equal(f.lines.map((line) => line.replace(/-$/, '')).join('').replace(/\s/g, ''), label.replace(/\s/g, ''), `${label} lost letters`)
  }
})

test('refusals are spaced so mashing a closed buzzer does not machine-gun', () => {
  assert.equal(refusable(-Infinity, 0), true)
  assert.equal(refusable(1000, 1000 + REFUSE_GAP_MS - 1), false)
  assert.equal(refusable(1000, 1000 + REFUSE_GAP_MS), true)
})
