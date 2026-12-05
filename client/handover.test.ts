import test from 'node:test'
import assert from 'node:assert/strict'
import { HANDOVER, scoresLead } from '../shared/wall.ts'
import { handoverAt, handoverPlan } from './handover.ts'

test('a title card hands the wall to a match: the card narrows to its name, the world rises under the whole name, and the name leaves last, in under 0.8 s', () => {
  assert.deepEqual(handoverAt('open', 0, false), { out: 'narrow', in: 'under' })
  const end = HANDOVER.narrow + HANDOVER.cross
  assert.deepEqual(handoverAt('open', HANDOVER.narrow - 1, false), { out: 'narrow', in: 'under' }, 'the match, and its countdown numeral, stay dark while the stage is lit')
  assert.deepEqual(handoverAt('open', HANDOVER.narrow, false), { out: 'held', in: 'up' }, 'the world comes up under the name, with no black wall between them')
  assert.deepEqual(handoverAt('open', end - HANDOVER.leave - 1, false), { out: 'held', in: 'up' }, 'the name is whole until its short fade')
  assert.deepEqual(handoverAt('open', end - HANDOVER.leave, false), { out: 'down', in: 'up' })
  assert.deepEqual(handoverAt('open', end - 1, false), { out: 'down', in: 'up' })
  assert.deepEqual(handoverAt('open', end, false), { out: null, in: 'on' })
  assert.ok(end < 800)
})

test('a match hands the wall back: its world dims, the stage rises under its headline, and the headline has gone when the first row is due', () => {
  assert.deepEqual(handoverAt('close', 0, false), { out: 'dim', in: 'under' })
  const risen = HANDOVER.dim + HANDOVER.rise
  assert.deepEqual(handoverAt('close', HANDOVER.dim, false), { out: 'held', in: 'up' })
  assert.deepEqual(handoverAt('close', risen - HANDOVER.drop, false), { out: 'down', in: 'up' })
  assert.deepEqual(handoverAt('close', risen, false), { out: null, in: 'on' }, 'a name is never replaced in place by another player\'s row')
  assert.equal(scoresLead({ game: 'tug' }), risen, 'the rows of the scores beat wait exactly as long as the stage takes to rise')
})

test('a phone crosses both boundaries as one short dissolve: the next page is whole under the old one as it fades', () => {
  for (const kind of ['open', 'close'] as const) {
    assert.deepEqual(handoverAt(kind, 0, true), { out: 'down', in: 'on' })
    assert.deepEqual(handoverAt(kind, HANDOVER.phone / 2, true), { out: 'down', in: 'on' })
    assert.deepEqual(handoverAt(kind, HANDOVER.phone, true), { out: null, in: 'on' })
  }
})

test('every plan ends when its outgoing layer has gone, with the incoming one already up', () => {
  for (const kind of ['open', 'close'] as const) {
    for (const phone of [false, true]) {
      const plan = handoverPlan(kind, phone)
      assert.equal(plan.end, Math.max(plan.out.until, plan.in.until))
      assert.ok(plan.out.until > plan.out.from && plan.in.until >= plan.in.from && plan.dim <= plan.out.from)
    }
  }
})
