import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from './bow/world.ts'
import { bow } from './bow/definition.ts'
import { bow3d } from './bow3d/definition.ts'
import { tank } from './tank/definition.ts'
import { tug } from './tug/definition.ts'
import { poker } from './poker/definition.ts'
import { makeSketch } from './sketch/definition.ts'
import { makeInk } from './ink/definition.ts'
import { CARDS } from './ink/fixtures.ts'
import type { HostStatusLine } from '../../shared/protocol.ts'

const clock = (ms: number) => 1_000 + ms
const lobby = () => ({ teams: {}, volunteers: [], ready: [] })
const headline = (lines: HostStatusLine[]) => {
  const heads = lines.filter((line) => line.role === 'headline')
  assert.equal(heads.length, 1, 'one headline')
  const words = [heads[0].players?.join(' & '), heads[0].text].filter(Boolean).join(' ')
  assert.ok(words.length <= 48, `${words} fits the desk`)
  return heads[0]
}

test('tug: the two sides, unmoved by the flag, then the winner', () => {
  const { world } = tug.create(1, ['a', 'b'], { durationSec: 30, value: 100 }, lobby())
  const playing = tug.hostStatus!(world, clock)
  assert.equal(headline(playing).text, `${world.sides[0].name} v ${world.sides[1].name}`)
  world.flag = 0.4
  assert.deepEqual(tug.hostStatus!(world, clock), playing, 'a moving flag sends no new status')
  world.winner = 1
  world.endedAtMs = 12_000
  assert.equal(headline(tug.hostStatus!(world, clock)).text, `${world.sides[1].name} wins`)
})

test('bow: who is ahead and on what, or level', () => {
  const { world } = bow.create(1, ['a', 'b'], { reloadMs: 100 }, lobby())
  assert.equal(headline(bow.hostStatus!(world, clock)).text, 'No hits yet')
  world.players.b.score = 3
  assert.deepEqual(headline(bow.hostStatus!(world, clock)), { text: 'ahead · 3 points', players: ['b'], role: 'headline' })
  world.players.a.score = 3
  assert.deepEqual(headline(bow.hostStatus!(world, clock)), { text: 'Tied at 3 points', role: 'headline' })
})

test('bow3d: who is ahead and on what, or level', () => {
  const { world } = bow3d.create(1, ['a', 'b'], { durationSec: 40, reloadMs: 400 }, lobby())
  assert.equal(headline(bow3d.hostStatus!(world, clock)).text, 'No hits yet')
  world.players.b.score = 75
  assert.deepEqual(headline(bow3d.hostStatus!(world, clock)), { text: 'ahead · 75 points', players: ['b'], role: 'headline' })
  world.players.a.score = 75
  assert.deepEqual(headline(bow3d.hostStatus!(world, clock)), { text: 'Tied at 75 points', role: 'headline' })
})

test('tank: which crew is ahead and the score', () => {
  const { world } = tank.create(1, ['a', 'b', 'c', 'd'], { durationSec: 40 }, lobby())
  assert.equal(headline(tank.hostStatus!(world, clock)).text, 'Tied at 0')
  world.tanks[1].score = 2
  const head = headline(tank.hostStatus!(world, clock))
  assert.equal(head.text, 'ahead 2–0')
  assert.deepEqual(head.players, [...new Set([world.tanks[1].crew.driver, world.tanks[1].crew.gunner])])
})

test('sketch: who is drawing and which turn, with the turn clock', () => {
  const sketch = makeSketch(() => ['banana', 'cherry', 'dragon', 'eggplant', 'fennel', 'grapes'], mulberry32(1))
  assert.equal(sketch.prepare!(), null)
  const { world } = sketch.create(0, ['a', 'b'], { drawSec: 30, drawers: 0 }, lobby())
  const lines = sketch.hostStatus!(world, clock)
  const head = headline(lines)
  assert.equal(head.text, 'choosing a word')
  assert.ok(lines.some((line) => line.text === 'Turn 1 of 2' && !line.role), 'the turn is a line of its own, so the headline stays short')
  assert.equal(head.players?.length, 1)
  world.step = 'drawing'
  assert.ok(sketch.hostStatus!(world, clock).some((line) => line.role === 'clock' && line.until !== undefined))
})

test('ink: whose turn it is and what the side is doing', () => {
  const ink = makeInk(() => CARDS, mulberry32(5))
  assert.equal(ink.prepare?.(), null)
  const teams = { sw: 'sun', s1: 'sun', mw: 'moon', m1: 'moon' } as const
  const { world } = ink.create(1, ['m1', 'mw', 's1', 'sw'], {}, { teams: { ...teams }, volunteers: ['sw', 'mw'], ready: [] })
  assert.equal(headline(ink.hostStatus!(world, clock)).text, 'Writers choosing their cards')
  world.step = { at: 'choose' }
  world.votes = [{ player: world.roster[world.turn].guessers[0], choice: 'ask', seq: 1 }]
  assert.match(headline(ink.hostStatus!(world, clock)).text, /'s turn · ask or guess · 1 of 1 voted$/, 'the desk names what the vote is on, as the board does')
  world.step = { at: 'offer' }
  assert.match(headline(ink.hostStatus!(world, clock)).text, /'s turn · picking prompts · /)
  world.step = { at: 'guess', holder: null }
  assert.equal(headline(ink.hostStatus!(world, clock)).text, `${world.turn === 'sun' ? 'Sun' : 'Moon'}'s turn · guessing`)
  world.step = { at: 'over', winner: 'moon' }
  assert.equal(headline(ink.hostStatus!(world, clock)).text, 'Moon won')
})

test('poker: whose turn and the pot, with the blinds as a timed line and no clock the desk waits on', () => {
  const { world } = poker.create(1, ['a', 'b', 'c'], { stack: 1500, bigBlind: 20, levelMin: 10, shotSec: 30 }, lobby())
  const lines = poker.hostStatus!(world, clock)
  const head = headline(lines)
  assert.match(head.text, /pot \d+$/)
  assert.equal(lines.filter((line) => line.role === 'clock').length, 0)
  assert.equal(lines.filter((line) => line.text.startsWith('Blinds ') && line.until !== undefined).length, 1)
  assert.ok(lines.some((line) => line.text.startsWith('Hand ')), 'the hand line stays')
})
