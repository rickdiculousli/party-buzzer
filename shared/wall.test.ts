import test from 'node:test'
import assert from 'node:assert/strict'
import { COUNT_IN_MS, FINALE_SCHEDULE, HANDOVER, countIn, matchCardOf, SCORES_SCHEDULE, countSlotMs, finaleCalled, finalePlace, finaleStep, finaleTiers, groovesAt, heldMoment, lastUp, mine, momentOf, phoneOf, scoresBeforeReveal, scoresLead, scoresLeft, scoresOf, scoresStep, scoresStepAt, stakeHeat, titleCardOf, wallOf, type Local, type Wall } from './wall.ts'
import { revealTimes } from './choreography.ts'
import { choiceTimes } from './choice.ts'
import { closestTimes } from './closest.ts'
import { NAME_MS } from './name.ts'
import { ORDER_MS, orderRevealTimes } from './order.ts'
import type { State } from './protocol.ts'

const LOCAL: Local = { open: false, settled: true, retired: false }

function room(): State {
  return {
    grouping: 'solo',
    readingActive: false,
    players: [
      { id: 'a', name: 'Ada', hue: 1, connected: true },
      { id: 'b', name: 'Bo', hue: 1, connected: true },
    ],
    teams: [],
    scores: { a: 0, b: 0 },
    round: { questionId: '', attemptId: '', value: 200, phase: 'IDLE', armedAt: 0, order: [], total: 0, lockedOut: [] },
    game: { id: 'trivia', options: {}, moduleState: null },
    items: {},
    effects: [],
    games: [],
    duelRules: [],
    setlists: [],
    packs: [],
    packSizes: {},
    packCost: {},
    mirrorFragments: false,
    answerWindowSec: 0,
    choiceSec: 20,
    revealSec: 10,
    autoplay: { on: false, nextSec: 4, buzzSec: 4, reboundSec: 3, introSec: 12 },
    sound: { volume: 1, music: true, muted: false },
  }
}

function oneOf(w: Wall, why: string) {
  const up = [w.hero, w.clue, w.nominations, w.faceoff, w.prompt, w.finale, w.next].filter((x) => x !== null)
  assert.equal(up.length, 1, `${why}: expected one middle-band occupant, got ${up.length} (${w.moment})`)
}

test('a question end to end, one occupant the whole way', () => {
  const s = room()
  const at = (l: Partial<Local> = {}) => {
    const w = wallOf(s, { ...LOCAL, ...l })
    oneOf(w, w.moment)
    return w
  }

  assert.equal(at().moment, 'idle:welcome')
  assert.ok(at().prompt === 'welcome')

  s.round.phase = 'ARMED'
  s.round.armedAt = 1000
  assert.equal(at().moment, 'buzz:arming')
  assert.deepEqual(at().next, { value: 200 }, 'the card holds through the lead')
  assert.equal(at().value, null, 'without the chip repeating it')
  assert.equal(at({ open: true }).moment, 'buzz:open')
  assert.equal(at({ open: true }).prompt, 'buzz')

  s.round.phase = 'COLLECTING'
  assert.equal(at({ open: true }).moment, 'buzz:collecting')
  assert.equal(at({ open: true }).hero, null, 'no leader before the reveal')
  s.round.order = [{ playerId: 'b', name: 'Bo', at: 1100, deltaMs: 0 }]
  s.round.total = 1
  assert.deepEqual(at().hero, { name: 'Bo', tone: 'answering' })

  s.round.phase = 'LOCKED'
  assert.equal(at().moment, 'answer:locked')

  s.round.spoken = { name: 'Bo', transcript: 'rosalind franklin', hit: false }
  s.round.award = { name: 'Bo', points: -300 }
  s.round.held = true
  const typing = at({ settled: false })
  assert.equal(typing.moment, 'answer:judging', 'the transcript is read before the result')
  assert.deepEqual(typing.hero, { name: 'Bo', tone: 'answering' }, 'neutral until its own verdict')
  assert.equal(typing.clue, null, 'and the clue does not flash back underneath it')

  const held = at()
  assert.equal(held.moment, 'verdict:hold')
  assert.deepEqual(held.hero, { name: 'Bo', tone: 'penalised' })
  assert.equal(held.award?.points, -300)
  assert.equal(held.value, 200, 'the stakes stay in the corner through the miss')

  delete s.round.held
  delete s.round.spoken
  s.round.phase = 'ARMED'
  s.round.armedAt = 5000
  assert.deepEqual(at({ retired: true }).hero, { name: 'Bo', tone: 'penalised' })
  s.readingActive = true
  s.reading = {
    pack: 'p', qIndex: 0, qTotal: 3, fragIndex: 1, fragTotal: 4,
    paused: false,
  }
  s.round.whole = 'One. Two. Three.'
  s.round.fragments = ['One.']
  const on = at({ open: true, retired: false })
  assert.equal(on.moment, 'buzz:open')
  assert.equal(on.award, null, 'the stamp does not outlive the voice')
  assert.deepEqual(on.clue, { whole: 'One. Two. Three.', shown: 'One.' })
  assert.equal(on.value, 200, 'what is at stake comes back with it')

  s.round.phase = 'LOCKED'
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 5200, deltaMs: 0 }]
  s.round.spoken = { name: 'Ada', transcript: 'marie curie', hit: true }
  s.round.award = { name: 'Ada', points: 300 }
  s.round.answer = 'Marie Curie'
  s.round.phase = 'IDLE'
  s.round.order = []
  const paid = at()
  assert.equal(paid.moment, 'verdict:award')
  assert.equal(paid.award?.answer, 'Marie Curie')
  assert.deepEqual(paid.hero, { name: 'Ada', tone: 'awarded' }, 'the winner holds the stage')
  assert.equal(paid.clue, null, 'the question behind a correct answer is spent')
})

const RULES: State['duelRules'] = [
  { id: 'vote', name: 'Room votes', entry: 'vote', resolve: 'votes' },
  { id: 'volunteer', name: 'Volunteers', entry: 'volunteer', resolve: 'random' },
  { id: 'host-pick', name: 'Host picks two', entry: 'none', resolve: 'host' },
]

function duelRoom(): State {
  const s = room()
  s.duelRules = RULES
  s.round.value = 400
  s.players.push({ id: 'c', name: 'Cy', hue: 2, connected: true })
  return s
}

const ADA = { id: 'a', name: 'Ada' }
const BO = { id: 'b', name: 'Bo' }

test('a duel opens with an empty pool: the bill is the marquee, its line by how the room enters', () => {
  const s = duelRoom()
  s.duel = { rule: 'vote', pool: [], missed: [] }
  const w = wallOf(s, LOCAL)
  assert.equal(w.moment, 'duel:nominating')
  assert.deepEqual(w.bill, { title: 'Duel', stake: '400 pts', line: 'Vote on your phone: who plays?', marquee: true })
  assert.deepEqual([w.nominations, w.prompt, w.beams, w.light], [null, null, null, 'house'])

  s.duel.rule = 'volunteer'
  assert.equal(wallOf(s, LOCAL).bill?.line, 'Tap I’m in on your phone')
  s.duel.rule = 'host-pick'
  assert.equal(wallOf(s, LOCAL).bill?.line, 'The host picks two')
  s.duel.pool = [{ playerId: 'a', votes: [], in: false }]
  assert.equal(wallOf(s, LOCAL).bill?.marquee, true, 'a vote taken back leaves the pool empty')
})

test('a duel with nominees: the bill is a strip, the nominations take the middle and the wall stands by', () => {
  const s = duelRoom()
  s.duel = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b'], in: false }], missed: [] }
  const w = wallOf(s, LOCAL)
  oneOf(w, 'nominating')
  assert.deepEqual(w.nominations, { grouping: 'solo', line: 'Vote on your phone: who plays?' }, 'how the room picks heads the list')
  assert.deepEqual(w.bill, { title: 'Duel', stake: '400 pts' }, 'the strip keeps the title and the stake')
  assert.equal(w.light, 'standby')
  s.grouping = 'teams'
  assert.equal(wallOf(s, LOCAL).nominations?.grouping, 'teams')
})

test('a duel opened over a finished question goes to nomination on the board and on every phone', () => {
  const PHONE: Local = { open: false, settled: true, retired: true }
  const bystander = {
    frozen: false, barred: false, spectator: false, dead: false,
    won: false, pressed: false, armed: false, open: false, judging: false,
  }
  const nominating = (s: State, why: string) => {
    for (const local of [LOCAL, { ...LOCAL, retired: true }, { ...LOCAL, settled: false }]) {
      const w = wallOf(s, local)
      assert.equal(w.moment, 'duel:nominating', why)
      assert.deepEqual([w.call, w.clue, w.hero, w.award, w.transcript, w.choices, w.closest], [null, null, null, null, null, null, null], `${why}: nothing left of the finished question`)
      assert.deepEqual(w.bill, { title: 'Duel', stake: '400 pts', line: 'Vote on your phone: who plays?', marquee: true }, why)
    }
    const m = momentOf(s, PHONE)
    assert.equal(m, 'duel:nominating', `${why}: the phone`)
    for (const f of [bystander, { ...bystander, barred: true, told: s.round.award }, { ...bystander, spectator: true, dead: true, frozen: true }]) {
      assert.deepEqual(Object.values(phoneOf(m, f)).slice(0, 3), ['Wait', 'The host is picking', 'waiting'], why)
    }
  }

  const s = duelRoom()
  s.duel = { rule: 'vote', pool: [], missed: [] }
  s.round = {
    ...s.round, questionId: 'q', attemptId: 'a2', phase: 'IDLE', armedAt: 1000, answer: 'Jupiter',
    award: { name: 'Ada', points: -400, penalty: true }, spoken: { name: 'Ada', transcript: 'saturn', hit: false },
    whole: 'Which planet is largest?', fragments: ['Which planet', 'is largest?'],
  }
  nominating(s, 'a miss nobody followed')

  s.duel.pool = [{ playerId: 'b', votes: [], in: true }]
  const listed = wallOf(s, { ...LOCAL, retired: true })
  assert.deepEqual(listed.nominations, { grouping: 'solo', line: 'Vote on your phone: who plays?' }, 'the list comes up once someone is in')
  assert.deepEqual(listed.bill, { title: 'Duel', stake: '400 pts' })
  assert.equal(listed.call, null)
  s.duel.pool = []

  delete s.round.award
  delete s.round.spoken
  nominating(s, 'a question nobody pressed')

  s.round.award = { name: 'Ada', points: 400 }
  nominating(s, 'a won question')

  delete s.round.award
  s.round ={ ...s.round, buzzable: ['b'] }
  nominating(s, 'a duel question that died, under a new duel')
  delete s.round.buzzable

  s.round = { ...s.round, kind: 'choice', window: 0, choices: ['Mars', 'Jupiter'], answers: { a: 1 }, truth: 1, paid: { a: 400 } }
  nominating(s, 'a choice question settled')

  s.round = { ...s.round, kind: 'closest', choices: undefined, window: 0, closesAt: 1, answers: { a: 10 }, truth: 12, paid: { a: 400 } }
  nominating(s, 'a closest question settled')
})

test('a seated pair stands under split beams, standby until the buzzers open', () => {
  const s = duelRoom()
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: [] }
  const seated = wallOf(s, LOCAL)
  assert.equal(seated.moment, 'duel:faceoff')
  oneOf(seated, 'seated')
  assert.deepEqual(seated.faceoff, [ADA, BO])
  assert.deepEqual(seated.bill, { title: 'Duel', stake: '400 pts' }, 'the pair stands in the middle, so the bill does not name it again')
  assert.equal(seated.pairLine, 'Only they may buzz', 'who may buzz stands under the pair')
  assert.deepEqual(seated.beams, { left: { id: 'a' }, right: { id: 'b' } })
  assert.equal(seated.light, 'standby')

  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1000, buzzable: ['a', 'b'], closesAt: 9000 }
  assert.equal(wallOf(s, LOCAL).light, 'standby', 'arming')
  const open = wallOf(s, { ...LOCAL, open: true })
  assert.equal(open.moment, 'duel:faceoff')
  assert.equal(open.light, 'open')
  assert.deepEqual(open.beams, seated.beams, 'the split holds')
  assert.equal(open.chip, 'open')
  assert.equal(open.countdown, null, 'the first open keeps no countdown, as before the duel had a bill')
})

test('one duellist answering takes the spot, a miss strikes them from the cast, then the rebound returns the pair', () => {
  const s = duelRoom()
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: [] }
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'LOCKED', armedAt: 1000, buzzable: ['a', 'b'], closesAt: 9000 }
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 1200, deltaMs: 0 }]
  const answering = wallOf(s, LOCAL)
  assert.deepEqual(answering.hero, { name: 'Ada', tone: 'answering' })
  assert.equal(answering.light, 'spot')
  assert.equal(answering.beams, null)
  assert.equal(answering.bill?.line, undefined, 'the hero holds the middle, so nobody else may buzz')

  s.duel.missed = ['a']
  s.round = { ...s.round, attemptId: 'a2', phase: 'ARMED', order: [], buzzable: ['b'], lockedOut: ['a'], award: { name: 'Ada', points: -200, penalty: true } }
  const miss = wallOf(s, { ...LOCAL, open: true })
  assert.equal(miss.moment, 'verdict:penalty')
  assert.deepEqual(miss.hero, { name: 'Ada', tone: 'penalised' })
  assert.equal(miss.light, 'red')
  assert.equal(miss.beams, null)
  assert.equal(miss.bill?.cast, undefined, 'the one who missed is the hero, so the bill names nobody')
  assert.equal(miss.bill?.line, undefined)

  const rebound = wallOf(s, { ...LOCAL, open: true, retired: true })
  assert.equal(rebound.moment, 'duel:faceoff', 'the miss leaves once it has had its dwell')
  oneOf(rebound, 'the rebound')
  assert.deepEqual(rebound.faceoff, [{ ...ADA, out: true }, BO])
  assert.equal(rebound.award, null)
  assert.equal(rebound.light, 'open')
  assert.deepEqual(rebound.beams, { left: { id: 'a', cut: true }, right: { id: 'b' } })
  assert.equal(rebound.pairLine, 'Rebound: Bo may buzz', 'under the pair, where the eye already is')
  assert.deepEqual(rebound.out, [], 'the pair marks who is out, so the corner does not')
  assert.equal(rebound.bill?.line, undefined)
  assert.equal(rebound.bill?.cast, undefined)

  const held = wallOf(s, { ...LOCAL, open: true, retired: true, reboundHeld: true })
  assert.deepEqual(held.faceoff, rebound.faceoff, 'the pair is back, the one who missed struck')
  assert.equal(held.light, 'standby', 'the survivor waits at the seated level while the miss clears')
  assert.equal(held.pairLine, null, 'the rebound line arrives with the light')
  assert.equal(held.chip, 'open', 'a press is taken all the while')
  assert.deepEqual(rebound.countdown, { until: 9000, early: false })
  assert.ok(!/steal/i.test(JSON.stringify(rebound)))

  const watching = {
    frozen: false, barred: false, spectator: true, dead: false, pairNames: ['Ada', 'Bo'],
    won: false, pressed: false, armed: true, open: true, judging: false, told: s.round.award,
  }
  const missed = phoneOf(rebound.moment, watching)
  assert.deepEqual([missed.label, missed.sub, missed.tone], ['Ada', 'Missed · −200 · Bo may buzz', 'penalised'], 'a phone outside the duel sees the miss and who may buzz')
  const survivor = { ...watching, spectator: false }
  assert.deepEqual([phoneOf(rebound.moment, { ...survivor, missHeld: true }).label, phoneOf(rebound.moment, { ...survivor, missHeld: true }).sub], ['Ada', 'Missed · −200'], 'the survivor sees the miss first')
  assert.equal(phoneOf(rebound.moment, survivor).label, 'Buzz', 'then the dome opens')
  s.round = { ...s.round, phase: 'LOCKED', order: [{ playerId: 'b', name: 'Bo', at: 1500, deltaMs: 0 }] }
  assert.equal(phoneOf(momentOf(s, { ...LOCAL, retired: true }), watching).sub, 'Duel in progress', 'not once Bo is answering')
  assert.deepEqual([wallOf(s, { ...LOCAL, retired: true }).bill?.line, wallOf(s, { ...LOCAL, retired: true }).pairLine], [undefined, null], 'the survivor answering is the hero, with nobody left to buzz')
  s.round.spoken = { name: 'Bo', transcript: 'jupiter', hit: true }
  assert.equal(wallOf(s, { ...LOCAL, settled: false, retired: true }).bill?.line, undefined, 'judged')
})

test('a duel win stamps the winner with the duel under gold light', () => {
  const s = duelRoom()
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: ['a'] }
  s.round = { ...s.round, questionId: 'q', attemptId: 'a2', phase: 'IDLE', armedAt: 1000, buzzable: ['b'] }
  s.round.order = [{ playerId: 'b', name: 'Bo', at: 1200, deltaMs: 0 }]
  s.round.award = { name: 'Bo', points: 400 }
  const w = wallOf(s, LOCAL)
  assert.equal(w.moment, 'verdict:award')
  assert.deepEqual(w.hero, { name: 'Bo', tone: 'awarded' })
  assert.deepEqual(w.call, { tone: 'won', names: [BO], stamp: '+400 · wins the duel' })
  assert.equal(w.light, 'gold')
  assert.equal(w.beams, null)
  assert.equal(w.bill, null, 'the stamp states the gain, so the corner clears')

  delete s.duel
  delete s.round.buzzable
  assert.equal(wallOf(s, LOCAL).call, null, 'a plain payoff has no call')
})

test('both duellists missing is a call: the Both missed stamp, then the answer under it', () => {
  const s = duelRoom()
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: ['a', 'b'] }
  s.round = { ...s.round, questionId: 'q', attemptId: 'a3', phase: 'ARMED', armedAt: 1000, buzzable: [], lockedOut: ['a', 'b'], award: { name: 'Bo', points: -200, penalty: true } }
  assert.equal(momentOf(s, { ...LOCAL, open: true }), 'verdict:penalty', 'the second miss first')
  const dead = wallOf(s, { ...LOCAL, open: true, retired: true })
  assert.equal(dead.moment, 'duel:dead')
  assert.deepEqual(dead.call, { tone: 'none', names: [], stamp: 'Both missed' })
  assert.deepEqual([dead.prompt, dead.hero, dead.chip, dead.pairLine], [null, null, null, null])
  assert.deepEqual(dead.faceoff, [{ ...ADA, out: true }, { ...BO, out: true }], 'the stamp stands over both names, struck in their slots')
  assert.equal(dead.light, 'standby')
  assert.deepEqual(dead.beams, { left: { id: 'a', cut: true }, right: { id: 'b', cut: true } })

  s.round.answer = 'Jupiter'
  assert.deepEqual(wallOf(s, { ...LOCAL, retired: true }).call, { tone: 'none', headline: { text: 'Jupiter' }, names: [], stamp: 'Both missed' })
  s.round.phase = 'IDLE'
  const timeUp = wallOf(s, { ...LOCAL, retired: true })
  assert.equal(timeUp.moment, 'verdict:unanswered')
  assert.equal(timeUp.call?.stamp, 'Both missed', 'still both missed, not Nobody, once time is up')
  assert.deepEqual(timeUp.faceoff, dead.faceoff)
  assert.deepEqual(timeUp.beams, dead.beams)

  const seatedPhone = {
    frozen: false, barred: true, spectator: false, dead: true,
    won: false, pressed: false, armed: true, open: true, judging: false,
  }
  const seatedDead = phoneOf(dead.moment, seatedPhone)
  assert.deepEqual([seatedDead.label, seatedDead.sub, seatedDead.mood], ['Both missed', 'No winner', 'waiting'], 'a duellist reads both missed, not the lockout or a duel')
  const watchingDead = phoneOf(dead.moment, { ...seatedPhone, barred: false, spectator: true })
  assert.deepEqual([watchingDead.label, watchingDead.sub, watchingDead.mood], ['Both missed', 'No winner', 'waiting'], 'a phone outside the duel reads the result, not the duel')
  assert.equal(phoneOf(timeUp.moment, { ...seatedPhone, answerShown: true }).sub, 'Answer on the board', 'once the answer is shown the phone points to it')
})

test('a duel question that runs out of time is Nobody on every surface, with no one left who may buzz', () => {
  const phone = {
    frozen: false, barred: false, spectator: false, dead: false, pairNames: ['Ada', 'Bo'],
    won: false, pressed: false, armed: false, open: false, judging: false, duel: true,
  }
  const nobody = (s: State, phones: Record<string, typeof phone & { told?: State['round']['award'] }>, why: string) => {
    const w = wallOf(s, { ...LOCAL, retired: true })
    assert.equal(w.moment, 'verdict:unanswered', why)
    assert.equal(w.call?.stamp, 'Time’s up', why)
    assert.equal(w.bill?.line, undefined, `${why}: the stamp is the only call`)
    assert.equal(wallOf(s, LOCAL).bill?.line, undefined, `${why}: also while the miss is still up`)
    const m = momentOf(s, { open: false, settled: true, retired: true })
    for (const [who, f] of Object.entries(phones)) {
      assert.deepEqual(Object.values(phoneOf(m, f)).slice(0, 2), ['Time’s up', 'Watch the board'], `${why}: ${who}`)
    }
    return w
  }

  const s = duelRoom()
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: ['a'] }
  s.round = { ...s.round, questionId: 'q', attemptId: 'a2', phase: 'IDLE', armedAt: 1000, buzzable: ['b'], award: { name: 'Ada', points: -400, penalty: true } }
  const missed = nobody(s, {
    Bo: phone,
    'Ada, who missed': { ...phone, spectator: true },
    'Cy, watching': { ...phone, spectator: true, told: s.round.award },
  }, 'time up after one miss')
  assert.deepEqual(missed.faceoff, [{ ...ADA, out: true }, BO], 'the pair stays in its slots under the stamp')
  assert.deepEqual(missed.beams, { left: { id: 'a', cut: true }, right: { id: 'b', cut: true } }, 'a dead act cuts both beams')
  assert.equal(missed.pairLine, null)

  s.duel.missed = []
  s.round = { ...s.round, attemptId: 'a1', buzzable: ['a', 'b'] }
  delete s.round.award
  const silent = nobody(s, { Ada: phone, Bo: phone, 'Cy, watching': { ...phone, spectator: true } }, 'time up with no press')
  assert.deepEqual(silent.faceoff, [ADA, BO])
})

test('a teams duel casts and lights the players, not the teams', () => {
  const s = duelRoom()
  s.grouping = 'teams'
  s.teams = [{ id: 'red', name: 'Red', color: '#f00' }, { id: 'blue', name: 'Blue', color: '#00f' }]
  s.players[0].teamId = 'red'
  s.players[1].teamId = 'blue'
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: [] }
  const w = wallOf(s, LOCAL)
  assert.deepEqual(w.faceoff, [ADA, BO])
  assert.deepEqual(w.beams, { left: { id: 'a' }, right: { id: 'b' } })
})

test('a won duel question tells every phone who won the duel, not the face-off', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 1, connected: true })
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: [] }
  s.round = { ...s.round, questionId: 'q', attemptId: 'x', phase: 'IDLE', armedAt: 1000, buzzable: ['a', 'b'] }
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 1200, deltaMs: 0 }]
  s.round.award = { name: 'Ada', points: 400 }
  const phone: Local = { open: false, settled: true, retired: true }
  const m = momentOf(s, phone)
  assert.equal(m, 'idle:ready')
  assert.equal(momentOf(s, LOCAL), 'verdict:award', 'the board keeps its payoff')

  const mine = {
    frozen: false, barred: false, spectator: false, dead: false,
    won: false, pressed: false, armed: false, open: false, judging: false, duel: true,
  }
  const won = phoneOf(m, { ...mine, won: true, awardPoints: 400 })
  assert.deepEqual([won.label, won.sub, won.mood], ['Right', '+400 · you win the duel', 'first'])
  const told = { name: 'Ada', points: 400 }
  const lost = phoneOf(m, { ...mine, told })
  assert.deepEqual([lost.label, lost.sub], ['Ada', '+400 · wins the duel'])
  const watched = phoneOf(m, { ...mine, spectator: true, pairNames: ['Ada', 'Bo'], told })
  assert.deepEqual([watched.label, watched.sub], ['Ada', '+400 · wins the duel'])

  delete s.round.award
  s.round.order = []
  s.round.questionId = ''
  assert.equal(momentOf(s, phone), 'duel:faceoff', 'a seated pair waiting for the arm is still a face-off')
})

test('in teams the hero carries its team, and a teammate locked out by another\'s miss is told so', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'x', phase: 'LOCKED', armedAt: 1 }
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 5200, deltaMs: 0 }]
  assert.deepEqual(wallOf(s, LOCAL).hero, { name: 'Ada', tone: 'answering' }, 'solo has no team')
  s.grouping = 'teams'
  s.teams = [{ id: 'red', name: 'Red', color: '#f00' }]
  s.players[0].teamId = 'red'
  assert.deepEqual(wallOf(s, LOCAL).hero, { name: 'Ada', tone: 'answering', team: { id: 'red', name: 'Red' } })

  const mine = {
    frozen: false, barred: true, spectator: false, dead: false,
    won: false, pressed: false, armed: true, open: true, judging: false,
  }
  assert.equal(phoneOf('buzz:open', mine).sub, 'Wrong answer — locked out for this question')
  const team = phoneOf('buzz:open', { ...mine, teamMissed: 'Red' })
  assert.deepEqual([team.label, team.sub], ['Out', 'Your team missed · Red is out for this question'])
})

test('a face-off survives its own rebound narrowing buzzable to one', () => {
  const s = room()
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: ['a'] }
  s.round.phase = 'ARMED'
  s.round.buzzable = ['b']
  s.round.lockedOut = ['a']

  const w = wallOf(s, { ...LOCAL, open: true, retired: true })
  oneOf(w, 'a penalty-free rebound')
  assert.deepEqual(w.faceoff, [{ ...ADA, out: true }, BO])
  assert.equal(w.prompt, null)
})

test('a wrong that cost nothing is still a miss, not a payoff of zero', () => {
  const s = room()
  s.round.phase = 'ARMED'
  s.round.award = { name: 'Ada', points: 0, penalty: true }
  assert.equal(momentOf(s, LOCAL), 'verdict:penalty')
  const w = wallOf(s, LOCAL)
  assert.equal(w.hero?.tone, 'penalised')
  assert.equal(w.award?.points, 0)

  s.round.award = { name: 'Ada', points: 0 }
  assert.equal(momentOf(s, LOCAL), 'verdict:award')
  assert.deepEqual(wallOf(s, LOCAL).hero, { name: 'Ada', tone: 'awarded' })
})

test('a miss nobody follows up shows the answer once the penalty has had its dwell', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'a2', phase: 'IDLE', armedAt: 1000, answer: 'The Pacific Ocean' }
  s.round.award = { name: 'Ada', points: -200, penalty: true }
  assert.equal(momentOf(s, LOCAL), 'verdict:penalty', 'the miss first')
  const dead = wallOf(s, { ...LOCAL, retired: true })
  assert.equal(dead.moment, 'verdict:unanswered')
  assert.deepEqual(dead.call, { tone: 'none', headline: { text: 'The Pacific Ocean' }, names: [], stamp: 'Time’s up' })
  assert.equal(dead.award, null)
  assert.equal(dead.prompt, null, 'never Ready while a dead question is up')
  assert.equal(dead.light, 'standby')
})

test('a question armed without reading dies: the stamp alone, then the answer as its call', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1000 }
  s.round.phase = 'IDLE'
  const before = wallOf(s, { ...LOCAL, retired: true })
  assert.equal(before.moment, 'verdict:unanswered', 'time up with no buzz')
  assert.deepEqual(before.call, { tone: 'none', names: [], stamp: 'Time’s up' })
  assert.deepEqual([before.prompt, before.clue, before.hero, before.next], [null, null, null, null], 'the stamp alone')

  const phone = {
    frozen: false, barred: false, spectator: false, dead: false,
    won: false, pressed: false, armed: false, open: false, judging: false,
  }
  assert.deepEqual([phoneOf(before.moment, phone).label, phoneOf(before.moment, phone).sub], ['Time’s up', 'Watch the board'], 'no answer line before the answer')

  s.round.answer = 'The Treaty of Westphalia, 1648'
  const shown = wallOf(s, { ...LOCAL, retired: true })
  assert.deepEqual(shown.call?.headline, { text: 'The Treaty of Westphalia, 1648' })
  assert.equal(shown.call?.stamp, before.call?.stamp, 'the stamp stays as the answer lands under it')
  assert.equal(shown.prompt, null)
  assert.equal(phoneOf(shown.moment, { ...phone, answerShown: true }).sub, 'Answer on the board')
})

test('a read question that dies keeps its question on the wall while the answer is its call', () => {
  const s = room()
  s.readingActive = true
  s.round = {
    ...s.round, questionId: 'q', attemptId: 'a1', phase: 'IDLE', armedAt: 1000,
    whole: 'Which peace ended the Thirty Years War?', fragments: ['Which peace ended', 'the Thirty Years War?'],
  }
  const before = wallOf(s, { ...LOCAL, retired: true })
  assert.equal(before.moment, 'verdict:unanswered')
  assert.equal(before.call?.headline, undefined)
  assert.equal(before.call?.stamp, 'Time’s up')
  assert.equal(before.clue?.whole, 'Which peace ended the Thirty Years War?')
  oneOf(before, 'the question with its stamp')

  s.round.answer = 'The Treaty of Westphalia, 1648'
  const shown = wallOf(s, { ...LOCAL, retired: true })
  assert.deepEqual(shown.call, { tone: 'none', headline: { text: 'The Treaty of Westphalia, 1648' }, names: [], stamp: 'Time’s up' })
  assert.ok(shown.clue, 'the question stays, to give way to the call')
  assert.equal(shown.prompt, null)
})

test('idle:welcome ends at the first arm, not at the first buzz', () => {
  const s = room()
  assert.equal(momentOf(s, LOCAL), 'idle:welcome')
  s.round.armedAt = 1000
  s.round.phase = 'IDLE'
  assert.equal(momentOf(s, LOCAL), 'idle:ready')

  const t = room()
  t.scores.a = 200
  assert.equal(momentOf(t, LOCAL), 'idle:ready')
})

test('the welcome wall does not come back between questions while every score is still zero', () => {
  const s = room()
  s.round.played = true
  assert.equal(momentOf(s, LOCAL), 'idle:ready')
  assert.equal(groovesAt(momentOf(s, LOCAL)), false)
  assert.equal(wallOf(s, LOCAL).light, 'standby')
})

test('the phone: a question from second place, and the rebound', () => {
  const mine = {
    frozen: false, barred: false, spectator: false, dead: false,
    won: false, pressed: false, armed: false, open: false, judging: false,
  }
  assert.equal(phoneOf('idle:ready', mine).label, 'Wait')
  assert.equal(phoneOf('buzz:arming', { ...mine, armed: true }).sub, 'Any moment')
  assert.equal(phoneOf('buzz:open', { ...mine, armed: true, open: true }).label, 'Buzz')
  assert.equal(phoneOf('buzz:collecting', { ...mine, armed: true, pressed: true }).label, 'In')

  assert.equal(phoneOf('answer:locked', { ...mine, won: true }).label, 'You’re up')
  assert.equal(phoneOf('answer:locked', { ...mine, won: true, judging: true }).talk, true)
  {
    const barredPhone = phoneOf('answer:locked', {
      ...mine,
      won: true,
      judging: true,
      frozen: true,
    })
    assert.equal(barredPhone.talk, false)
    assert.equal(barredPhone.mood, 'barred')
  }
  assert.equal(phoneOf('answer:locked', { ...mine, deltaMs: 140 }).sub, '+140 ms')
  assert.equal(phoneOf('verdict:hold', mine).sub, 'Reopening in a moment')
  assert.equal(phoneOf('answer:locked', mine).sub, 'Someone else is answering')
  assert.equal(phoneOf('answer:judging', mine).sub, 'Someone else is answering')
  assert.equal(phoneOf('answer:judging', { ...mine, duel: true, rival: 'Ada' }).sub, 'Ada is answering', 'a duellist knows who the other answerer is')
  assert.equal(phoneOf('answer:locked', { ...mine, deltaMs: 0 }).sub, '+0 ms')

  assert.equal(phoneOf('answer:judging', { ...mine, armed: true, open: true }).label, 'Buzz')

  assert.equal(phoneOf('duel:dead', { ...mine, dead: true }).label, 'Both missed')
  assert.equal(phoneOf('duel:nominating', mine).sub, 'The host is picking')
  assert.equal(
    phoneOf('verdict:hold', { ...mine, dead: true }).sub,
    'No winner',
    'not "reopening in a moment" and not waiting for anyone: nothing is going to reopen',
  )
  const watching = phoneOf('duel:faceoff', { ...mine, spectator: true, armed: true, open: true, pairNames: ['Ada', 'Bo'] })
  assert.deepEqual([watching.label, watching.sub, watching.mood], ['Duel', 'Duel in progress', 'waiting'], 'never Open')
  assert.equal(phoneOf('answer:locked', { ...mine, won: true, frozen: true }).label, 'Frozen')
  assert.equal(phoneOf('answer:locked', { ...mine, won: true, barred: true }).label, 'Out')
})

test('the corner clears when a question is called, and keeps the stake through a miss with a rebound to come', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1000, lockedOut: ['a'], award: { name: 'Ada', points: -200, penalty: true } }
  const miss = wallOf(s, { ...LOCAL, open: true })
  assert.equal(miss.moment, 'verdict:penalty')
  assert.equal(miss.value, 200, 'a miss is not a call')
  assert.deepEqual(miss.out, ['Ada'], 'who is out stands under the stake')
  s.grouping = 'teams'
  s.teams = [{ id: 'red', name: 'Red', color: '#f00' }, { id: 'blue', name: 'Blue', color: '#00f' }]
  s.round.lockedOut = ['red', 'blue']
  assert.deepEqual(wallOf(s, { ...LOCAL, open: true, retired: true }).out, ['Red', 'Blue'], 'a team is out by its name')
  s.grouping = 'solo'
  s.teams = []

  s.round = { ...s.round, phase: 'IDLE', lockedOut: [], order: [{ playerId: 'b', name: 'Bo', at: 1200, deltaMs: 0 }], award: { name: 'Bo', points: 200 } }
  const award = wallOf(s, LOCAL)
  assert.equal(award.moment, 'verdict:award')
  assert.equal(award.value, null, 'the stamp states the gain')
  s.round.lockedOut = ['a']
  assert.deepEqual(wallOf(s, LOCAL).out, [], 'who was out leaves the corner with the stake')
  s.round.lockedOut = []

  s.round = { ...s.round, order: [] }
  delete s.round.award
  const dead = wallOf(s, { ...LOCAL, retired: true })
  assert.equal(dead.moment, 'verdict:unanswered')
  assert.equal(dead.value, null, 'no stake beside a dead question')

  const d = duelRoom()
  d.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: ['a'] }
  d.round = { ...d.round, questionId: 'q', attemptId: 'a2', phase: 'ARMED', armedAt: 1000, buzzable: ['b'], lockedOut: ['a'], award: { name: 'Ada', points: -200, penalty: true } }
  assert.deepEqual(wallOf(d, { ...LOCAL, open: true }).bill, { title: 'Duel', stake: '400 pts' }, 'a duel miss keeps the stake')
  assert.deepEqual(wallOf(d, { ...LOCAL, open: true, retired: true }).bill, { title: 'Duel', stake: '400 pts' }, 'and so does its rebound')
  d.duel.missed = ['a', 'b']
  d.round = { ...d.round, buzzable: [], lockedOut: ['a', 'b'], award: { name: 'Bo', points: -200, penalty: true } }
  assert.equal(wallOf(d, { ...LOCAL, open: true, retired: true }).bill, null, 'both missed')
  d.round.phase = 'IDLE'
  assert.equal(wallOf(d, { ...LOCAL, retired: true }).bill, null, 'both missed once time is up')
})

test('a correct answerer sees the actual award before the next question', () => {
  const mine = {
    frozen: false, barred: false, spectator: false, dead: false,
    won: true, pressed: true, armed: false, open: false, judging: false,
    value: 400, awardPoints: 450,
  }
  const right = phoneOf('verdict:award', mine)
  assert.deepEqual([right.label, right.sub, right.mood], ['Right', '+450', 'first'])
  assert.equal(phoneOf('idle:ready', mine).label, 'Right')
  assert.equal(phoneOf('verdict:award', { ...mine, won: false }).label, 'Wait')
  assert.equal(phoneOf('idle:ready', { ...mine, told: { name: 'Ada', points: 450 } }).label, 'Right')
})

test('every other phone feels the verdict, and only while it stands', () => {
  const mine = {
    frozen: false, barred: false, spectator: false, dead: false,
    won: false, pressed: false, armed: false, open: false, judging: false, next: 400,
  }
  const paid = { name: 'Ada', points: 400 }
  const right = phoneOf('idle:ready', { ...mine, told: paid })
  assert.deepEqual(right, { label: 'Ada', sub: '+400 · right', mood: 'verdict', talk: false, tone: 'awarded', react: false })
  assert.equal(phoneOf('idle:ready', mine).sub, 'Next question · 400 points')
  assert.equal(phoneOf('idle:ready', { ...mine, spectator: true, pairNames: ['Ada', 'Bo'], told: paid }).label, 'Ada')
  assert.equal(phoneOf('idle:ready', { ...mine, frozen: true, told: paid }).label, 'Ada')
  assert.equal(phoneOf('idle:finale', { ...mine, place: 2, told: paid }).label, 'Final')
  assert.equal(phoneOf('buzz:arming', { ...mine, armed: true, told: paid }).sub, 'Any moment')

  const miss = { name: 'Ada', points: -200, penalty: true as const }
  const wrong = phoneOf('verdict:hold', { ...mine, told: miss })
  assert.deepEqual(wrong, { label: 'Ada', sub: '−200 · wrong, rebound opening', mood: 'verdict', talk: false, tone: 'penalised', react: false })
  assert.equal(phoneOf('buzz:arming', { ...mine, armed: true, told: miss }).sub, 'Any moment')
  assert.equal(phoneOf('verdict:penalty', { ...mine, armed: true, told: miss }).sub, 'Any moment')
  assert.equal(phoneOf('verdict:penalty', { ...mine, armed: true, open: true, told: miss }).label, 'Buzz')
  assert.equal(phoneOf('answer:locked', { ...mine, told: miss }).label, 'Locked')
  assert.equal(phoneOf('idle:ready', { ...mine, told: miss }).label, 'Wait')
  assert.equal(phoneOf('verdict:hold', { ...mine, barred: true, told: miss }).label, 'Out')
  assert.equal(phoneOf('verdict:hold', { ...mine, spectator: true, pairNames: ['Ada', 'Bo'], told: miss }).label, 'Duel')
  assert.equal(phoneOf('verdict:hold', { ...mine, frozen: true, told: miss }).label, 'Frozen')

  assert.equal(phoneOf('verdict:hold', { ...mine, told: { name: 'Ada', points: 0, penalty: true } }).sub, 'wrong, rebound opening')
  assert.equal(phoneOf('idle:ready', { ...mine, told: { name: 'Ada', points: 0 } }).sub, 'right')
})

test('a penalty comes down when someone takes the question over', () => {
  const s = room()
  s.round.phase = 'ARMED'
  s.round.armedAt = 5000
  s.round.award = { name: 'Bo', points: -300 }
  const rebound = wallOf(s, { open: true, settled: true, retired: false })
  assert.equal(rebound.moment, 'verdict:penalty')
  assert.equal(rebound.award?.points, -300, 'up while nobody has taken it')

  s.round.phase = 'LOCKED'
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 5200, deltaMs: 0 }]
  const taken = wallOf(s, { open: true, settled: true, retired: false })
  assert.equal(taken.moment, 'answer:locked')
  assert.deepEqual(taken.hero, { name: 'Ada', tone: 'answering' })
  assert.equal(taken.award, null, 'and gone the moment Ada is up')
  oneOf(taken, 'the handover')
})

test('a rebound taken inside the penalty dwell shows the new leader, not the miss', () => {
  const s = room()
  s.round.phase = 'ARMED'
  s.round.armedAt = 1000
  s.round.lockedOut = ['a']
  s.round.award = { name: 'Ada', points: -100, penalty: true }
  const dwelling: Local = { ...LOCAL, open: true, retired: false }
  assert.equal(momentOf(s, dwelling), 'verdict:penalty')

  s.round.phase = 'COLLECTING'
  s.round.order = [{ playerId: 'b', name: 'Bo', at: 1400, deltaMs: 400 }]
  assert.equal(momentOf(s, dwelling), 'buzz:collecting')
  const w = wallOf(s, dwelling)
  oneOf(w, 'a rebound taken inside the dwell')
  assert.deepEqual(w.hero, { name: 'Bo', tone: 'answering' })
  assert.equal(w.award, null, 'the last miss is not still stamped over the new name')
})

test('a duel buzz takes the stage from the pair on the same frame as the cue', () => {
  const s = room()
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: [] }
  s.round.buzzable = ['a', 'b']
  s.round.phase = 'ARMED'
  s.round.armedAt = 1000
  const live: Local = { ...LOCAL, open: true }
  assert.deepEqual(wallOf(s, live).faceoff, [ADA, BO])

  s.round.phase = 'COLLECTING'
  assert.equal(momentOf(s, live), 'buzz:collecting')
  assert.deepEqual(wallOf(s, live).faceoff, [ADA, BO], 'still the pair, briefly')

  s.round.order = [{ playerId: 'a', name: 'Ada', at: 1200, deltaMs: 0 }]
  const w = wallOf(s, live)
  oneOf(w, 'a duel buzz')
  assert.deepEqual(w.hero, { name: 'Ada', tone: 'answering' })
  assert.equal(w.faceoff, null)
})

test('a payoff keeps the winner on the stage, in a duel and out of one', () => {
  const s = room()
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: [] }
  s.round.buzzable = ['a', 'b']
  s.round.phase = 'IDLE'
  s.round.armedAt = 1000
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 1200, deltaMs: 0 }]
  s.round.award = { name: 'Ada', points: 200 }

  const w = wallOf(s, LOCAL)
  assert.equal(momentOf(s, LOCAL), 'verdict:award')
  oneOf(w, 'a duel payoff')
  assert.deepEqual(w.hero, { name: 'Ada', tone: 'awarded' }, 'not back to the pair')
  assert.equal(w.faceoff, null)
  assert.equal(w.award?.points, 200)

  delete s.duel
  delete s.round.buzzable
  const solo = wallOf(s, LOCAL)
  oneOf(solo, 'a solo payoff')
  assert.deepEqual(solo.hero, { name: 'Ada', tone: 'awarded' })

  s.round.fragments = ['A clue.']
  assert.equal(wallOf(s, LOCAL).clue, null)
  assert.deepEqual(wallOf(s, LOCAL).hero, { name: 'Ada', tone: 'awarded' })
  s.round.award = { name: 'Ada', points: 0, penalty: true }
  assert.equal(wallOf(s, LOCAL).hero?.tone, 'penalised', 'a miss keeps it too, and says why')
})

test('the box picking the question back up ends the penalty, dwell or no dwell', () => {
  const s = room()
  s.autoplay = { on: true, nextSec: 4, buzzSec: 4, reboundSec: 3, introSec: 12 }
  s.readingActive = true
  s.reading = {
    pack: 'p', qIndex: 0, qTotal: 3, fragIndex: 1, fragTotal: 4,
    paused: false,
  }
  s.round = {
    ...s.round,
    phase: 'LOCKED',
    armedAt: 4000,
    held: true,
    award: { name: 'Bo', points: -100, penalty: true },
    whole: 'One. Two. Three.',
    fragments: ['One.'],
  }

  const held = wallOf(s, LOCAL)
  oneOf(held, 'held')
  assert.equal(held.moment, 'verdict:hold')
  assert.deepEqual(held.hero, { name: 'Bo', tone: 'penalised' })

  delete s.round.held
  s.round.phase = 'ARMED'
  s.round.armedAt = 7000
  const back = wallOf(s, { ...LOCAL, open: true, retired: false })
  oneOf(back, 'handed back')
  assert.equal(back.moment, 'buzz:open', 'the stamp does not outlive the voice')
  assert.equal(back.award, null)
  assert.deepEqual(back.clue, { whole: 'One. Two. Three.', shown: 'One.' })
})

test('a payoff keeps the stage while the box has a clue up', () => {
  const s = room()
  s.readingActive = true
  s.reading = {
    pack: 'p', qIndex: 0, qTotal: 3, fragIndex: 3, fragTotal: 4,
    paused: false,
  }
  s.round = {
    ...s.round,
    phase: 'IDLE',
    armedAt: 4000,
    award: { name: 'Ada', points: 200 },
    answer: 'Marie Curie',
    whole: 'One. Two. Three.',
    fragments: ['One.', 'Two.', 'Three.'],
  }

  const paid = wallOf(s, LOCAL)
  oneOf(paid, 'paid')
  assert.equal(paid.moment, 'verdict:award')
  assert.deepEqual(paid.hero, { name: 'Ada', tone: 'awarded' }, 'the winner, not the spent question')
  assert.equal(paid.clue, null)
  assert.equal(paid.award?.answer, 'Marie Curie')
})

test('a spent setlist is the finale, with every tied leader named', () => {
  const s = room()
  s.scores = { a: 400, b: 400 }
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 1 }], at: 1, done: 0 }
  const w = wallOf(s, LOCAL)
  oneOf(w, 'finale')
  assert.equal(w.moment, 'idle:finale')
  assert.deepEqual(w.finale, [{ place: 1, names: ['Ada', 'Bo'], score: 400 }])
})

test('the podium: distinct places 1 to 3, a tie for 2nd leaves no 3rd, one and two players, teams', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 1, connected: true }, { id: 'd', name: 'Dee', hue: 1, connected: true })
  s.scores = { a: 400, b: 200, c: 200, d: 100 }
  assert.deepEqual(finaleTiers(s), [
    { place: 1, names: ['Ada'], score: 400 },
    { place: 2, names: ['Bo', 'Cy'], score: 200 },
  ])
  s.scores = { a: 400, b: 300, c: 200, d: 100 }
  assert.deepEqual(finaleTiers(s).map((t) => [t.place, t.names]), [[1, ['Ada']], [2, ['Bo']], [3, ['Cy']]])
  s.scores = { a: 0, b: 0, c: 0, d: 0 }
  assert.deepEqual(finaleTiers(s), [{ place: 1, names: ['Ada', 'Bo', 'Cy', 'Dee'], score: 0 }])
  const two = room()
  two.scores = { a: 100, b: 50 }
  assert.deepEqual(finaleTiers(two).map((t) => t.place), [1, 2])
  const one = room()
  one.players = [one.players[0]]
  one.scores = { a: 0 }
  assert.deepEqual(finaleTiers(one), [{ place: 1, names: ['Ada'], score: 0 }])
  const teams = room()
  teams.grouping = 'teams'
  teams.teams = [{ id: 't1', name: 'Reds', color: '#f00' }, { id: 't2', name: 'Blues', color: '#00f' }]
  teams.scores = { t1: 100, t2: 300, a: 900 }
  assert.deepEqual(finaleTiers(teams).map((t) => [t.place, t.names]), [[1, ['Blues']], [2, ['Reds']]], 'by team, not by member')
  const empty = room()
  empty.players = []
  empty.scores = {}
  assert.deepEqual(finaleTiers(empty), [])
})

test('finaleStep walks build, 3rd, 2nd, 1st at the schedule, skipping places the podium lacks', () => {
  const { build, third, second } = FINALE_SCHEDULE
  const three = [{ place: 1 }, { place: 2 }, { place: 3 }] as const
  assert.deepEqual(finaleStep(three, 0), { step: 'build', until: build })
  assert.deepEqual(finaleStep(three, build - 1), { step: 'build', until: build })
  assert.deepEqual(finaleStep(three, build), { step: 3, until: build + third })
  assert.deepEqual(finaleStep(three, build + third - 1).step, 3)
  assert.deepEqual(finaleStep(three, build + third), { step: 2, until: build + third + second })
  assert.deepEqual(finaleStep(three, build + third + second), { step: 1, until: Infinity })
  const tied = [{ place: 1 }, { place: 2 }]
  assert.deepEqual(finaleStep(tied, build), { step: 2, until: build + second })
  assert.equal(finaleStep(tied, build + second).step, 1)
  assert.deepEqual(finaleStep([{ place: 1 }], build), { step: 1, until: Infinity })
  assert.equal(finaleStep(three, Infinity).step, 1)
})

test('a new leader is called on the rail for its question, not the next one, and not at the finale', () => {
  const s = room()
  s.round.questionId = 'q1'
  s.scores = { a: 200, b: 0 }
  s.night = {
    facts: [
      { kind: 'standings', at: 1, order: [{ key: 'a', score: 0 }, { key: 'b', score: 0 }] },
      { kind: 'standings', at: 2, questionId: 'q1', order: [{ key: 'b', score: 0 }, { key: 'a', score: 0 }] },
      { kind: 'standings', at: 3, questionId: 'q1', order: [{ key: 'a', score: 200 }, { key: 'b', score: 0 }] },
    ],
  }
  assert.deepEqual([wallOf(s, LOCAL).newTop, wallOf(s, LOCAL).milestone], ['a', null], 'the rail calls it; the stage keeps no leader line')
  s.night.facts.push({ kind: 'verdict', at: 3, questionId: 'q1', playerId: 'a', key: 'a', name: 'Ada', points: 200, hit: true, source: 'buzz' })
  assert.deepEqual([wallOf(s, LOCAL).newTop, wallOf(s, LOCAL).milestone], ['a', 'First correct: Ada'], 'other milestones keep the stage')
  s.round.questionId = 'q2'
  assert.deepEqual([wallOf(s, LOCAL).newTop, wallOf(s, LOCAL).milestone], [null, null])
  s.round.questionId = ''
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 1 }], at: 1, done: 0 }
  assert.equal(wallOf(s, LOCAL).moment, 'idle:finale')
  assert.deepEqual([wallOf(s, LOCAL).newTop, wallOf(s, LOCAL).milestone], [null, null])
})

test('when the lead changes hands twice in one question, the rail calls the last new leader', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 1, connected: true })
  s.round.questionId = 'q1'
  s.scores = { a: 100, b: 250, c: 300 }
  s.night = {
    facts: [
      { kind: 'standings', at: 1, order: [{ key: 'a', score: 300 }, { key: 'b', score: 250 }, { key: 'c', score: 100 }] },
      { kind: 'standings', at: 2, questionId: 'q1', order: [{ key: 'b', score: 250 }, { key: 'a', score: 100 }, { key: 'c', score: 100 }] },
      { kind: 'standings', at: 3, questionId: 'q1', order: [{ key: 'c', score: 300 }, { key: 'b', score: 250 }, { key: 'a', score: 100 }] },
    ],
  }
  assert.equal(wallOf(s, LOCAL).newTop, 'c')
})

test('a leader call waits for a closest reveal to finish playing', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q1', attemptId: 'a1', phase: 'IDLE', kind: 'closest', window: 0, closesAt: 1, truth: 10, answers: { a: 9 }, paid: { a: 200 } }
  s.scores = { a: 200, b: 0 }
  s.night = {
    facts: [
      { kind: 'standings', at: 1, order: [{ key: 'b', score: 0 }, { key: 'a', score: 0 }] },
      { kind: 'standings', at: 2, questionId: 'q1', order: [{ key: 'a', score: 200 }, { key: 'b', score: 0 }] },
    ],
  }
  assert.equal(wallOf(s, { ...LOCAL, revealing: 'dark' }).newTop, null)
  assert.equal(wallOf(s, LOCAL).newTop, 'a')
})

test('a state without a night has no milestone', () => {
  const s = room()
  s.round.questionId = 'q1'
  assert.equal(s.night, undefined)
  assert.equal(wallOf(s, LOCAL).milestone, null)
})

test('a payoff on the last question outranks the finale', () => {
  const s = room()
  s.scores = { a: 400, b: 0 }
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 1 }], at: 1, done: 0 }
  s.round.award = { name: 'Ada', points: 400 }
  s.round.armedAt = 1
  assert.equal(momentOf(s, LOCAL), 'verdict:award')
})

test('a phone has a place at the finale that agrees with the wall, also when nobody scored', () => {
  const s = room()
  s.players = [{ id: 'a', name: 'Ada', hue: 1, connected: true }, { id: 'b', name: 'Bo', hue: 2, connected: true }, { id: 'c', name: 'Cy', hue: 3, connected: true }]
  s.scores = {}
  assert.deepEqual(['a', 'b', 'c'].map((k) => finalePlace(s, k)), [1, 1, 1], 'the wall calls everyone first on a night of zeros')
  assert.deepEqual(finaleTiers(s).map((t) => [t.place, t.names]), [[1, ['Ada', 'Bo', 'Cy']]])
  assert.equal(finaleCalled(finaleStep(finaleTiers(s), FINALE_SCHEDULE.build).step, finalePlace(s, 'a')!), true)
  s.scores = { a: 300, b: 300 }
  assert.deepEqual(['a', 'b', 'c'].map((k) => finalePlace(s, k)), [1, 1, 3])
  assert.equal(finalePlace(s, 'stranger'), undefined, 'a phone that is not in the room has no place')
})

test('the finale tells each phone where it finished, once the wall has called its place', () => {
  const mine = { frozen: false, barred: false, spectator: false, dead: false, won: false, pressed: false, armed: false, open: false, judging: false, called: true }
  assert.equal(phoneOf('idle:finale', { ...mine, place: 1 }).label, 'Winner')
  const second = phoneOf('idle:finale', { ...mine, place: 2 })
  assert.equal(second.label, 'Final')
  assert.equal(second.sub, '2nd place')
  assert.equal(phoneOf('idle:finale', { ...mine, place: 11 }).sub, '11th place')
  const held = phoneOf('idle:finale', { ...mine, place: 1, called: false })
  assert.deepEqual([held.label, held.sub, held.mood], ['Final', 'Watch the board', 'waiting'], 'no place before its turn, not even the winner')
})

test('finaleCalled: each podium place at its own step, everyone else with the winner', () => {
  assert.equal(finaleCalled('build', 1), false)
  assert.deepEqual([3, 2, 1].map((s) => finaleCalled(s as 3 | 2 | 1, 3)), [true, true, true])
  assert.deepEqual([3, 2, 1].map((s) => finaleCalled(s as 3 | 2 | 1, 2)), [false, true, true])
  assert.deepEqual([3, 2, 1].map((s) => finaleCalled(s as 3 | 2 | 1, 1)), [false, false, true])
  assert.deepEqual([3, 2, 1].map((s) => finaleCalled(s as 3 | 2 | 1, 4)), [false, false, true])
  assert.equal(finaleCalled(finaleStep([{ place: 1 }, { place: 2 }], FINALE_SCHEDULE.build).step, 2), true)
})

test('the stakes chip stays up while an answer is typed and judged', () => {
  const s = room()
  s.readingActive = true
  s.round.armedAt = 1
  s.round.spoken = { name: 'Ada', transcript: 'the Atlantic', hit: false }
  assert.equal(wallOf(s, { ...LOCAL, settled: false }).moment, 'answer:judging')
  assert.equal(wallOf(s, { ...LOCAL, settled: false }).value, 200)
  s.round.held = true
  s.round.award = { name: 'Ada', points: -100, penalty: true }
  assert.equal(wallOf(s, LOCAL).value, 200)
})

test('between questions the stage names the next one and what it is worth', () => {
  const s = room()
  assert.equal(wallOf(s, LOCAL).moment, 'idle:welcome')
  assert.equal(wallOf(s, LOCAL).next, null)
  assert.equal(wallOf(s, LOCAL).prompt, 'welcome', 'the sign, not a dim Ready')
  s.scores = { a: 200, b: 0 }
  const ready = wallOf(s, LOCAL)
  oneOf(ready, 'ready')
  assert.equal(ready.moment, 'idle:ready')
  assert.deepEqual(ready.next, { value: 200 })
  assert.equal(ready.value, null, 'the card says it; no chip as well')
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 1 }], at: 1, done: 0 }
  assert.equal(wallOf(s, LOCAL).next, null)
})

test('a waiting phone reads the next question and its value', () => {
  const mine = { frozen: false, barred: false, spectator: false, dead: false, won: false, pressed: false, armed: false, open: false, judging: false }
  assert.equal(phoneOf('idle:ready', { ...mine, next: 300 }).sub, 'Next question · 300 points')
  assert.equal(phoneOf('idle:welcome', { ...mine, next: 300 }).sub, 'Waiting for host')
})

test('the next-question card holds the stage while the reader waits to arm', () => {
  const s = room()
  s.scores = { a: 200, b: 0 }
  s.readingActive = true
  const w = wallOf(s, LOCAL)
  oneOf(w, 'reader between questions')
  assert.deepEqual(w.next, { value: 200 })
})

test('the last question is the final block on its final count', () => {
  const s = room()
  assert.ok(!lastUp(s), 'no setlist, no last question')
  const block = { game: 'trivia', options: {}, count: 2 }
  s.setlist = { blocks: [block, block], at: 0, done: 1 }
  assert.ok(!lastUp(s), 'the last of an earlier block')
  s.setlist = { blocks: [block, block], at: 1, done: 0 }
  assert.ok(!lastUp(s))
  s.setlist.done = 1
  assert.ok(lastUp(s))
  s.setlist = { blocks: [block, block], at: 2, done: 0 }
  assert.ok(!lastUp(s), 'a spent setlist has none left')
})

function choiceRoom(): State {
  const s = room()
  s.round = {
    ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1, kind: 'choice',
    fragments: ['Which planet has the most moons?'], whole: 'Which planet has the most moons?',
  }
  s.readingActive = true
  return s
}

test('a choice question: listening, picking, reveal, with the clue in the middle throughout', () => {
  const s = choiceRoom()
  s.round.choiceCount = 3
  assert.equal(momentOf(s, LOCAL), 'choice:listening')
  let w = wallOf(s, LOCAL)
  assert.equal(w.choices, null)
  assert.deepEqual(w.bill, { title: 'Multiple choice', stake: '200 pts' })
  assert.deepEqual(w.waiting, { kind: 'choice', count: 3 })
  assert.equal(w.clue?.shown, 'Which planet has the most moons?')
  assert.equal(w.hero, null)

  s.round.choices = ['Mars', 'Saturn']

  s.round.window = 0
  s.round.answers = { b: 1 }
  assert.equal(momentOf(s, LOCAL), 'choice:picking')
  w = wallOf(s, LOCAL)
  assert.deepEqual(w.bill, { title: 'Multiple choice', stake: '200 pts' })
  assert.equal(w.waiting, null)
  assert.deepEqual(w.choices, {
    options: ['Mars', 'Saturn'], points: 200, closesAt: undefined,
    pickers: [{ id: 'b', picked: true }, { id: 'a', picked: false }],
  })
  assert.ok(w.clue)

  s.round.answers = { a: 1, b: 0 }
  s.round.truth = 1
  s.round.phase = 'IDLE'
  assert.equal(momentOf(s, LOCAL), 'choice:reveal')
  w = wallOf(s, LOCAL)
  assert.equal(w.choices?.correct, 1)
  assert.deepEqual(w.call?.names, [{ id: 'a', name: 'Ada' }])
  assert.equal(w.award, null)
  assert.equal(w.hero, null)
  assert.ok(w.clue)
  assert.equal(w.bill, null, 'the bill clears once the call has landed')
  assert.equal(w.value, null, 'the corner clears once the call has landed')
  assert.deepEqual(wallOf(s, { ...LOCAL, revealing: 'dark' }).bill, { title: 'Multiple choice', stake: '200 pts' }, 'the bill holds while the reveal plays')
  assert.equal(wallOf(s, { ...LOCAL, revealing: 'dark' }).value, 200, 'the stake holds while the reveal plays')
})

test('the phone during a choice question', () => {
  const base = { frozen: false, barred: false, spectator: false, dead: false, won: false, pressed: false, armed: true, open: true, judging: false }
  assert.equal(phoneOf('choice:listening', base).label, 'Listen')
  assert.equal(phoneOf('choice:picking', base).label, 'Pick')
  assert.equal(phoneOf('choice:picking', { ...base, answer: 1, choices: ['Mars', 'Saturn'] }).sub, 'Your pick · Saturn')
  const right = phoneOf('choice:reveal', { ...base, armed: false, answer: 1, truth: 1, choices: ['Mars', 'Saturn'], value: 200 })
  assert.deepEqual([right.label, right.sub, right.mood], ['Right', '+200', 'first'])
  const wrong = phoneOf('choice:reveal', { ...base, armed: false, answer: 0, truth: 1, choices: ['Mars', 'Saturn'], value: 200 })
  assert.deepEqual([wrong.label, wrong.sub], ['Wrong', 'It was Saturn'])
  assert.equal(phoneOf('choice:reveal', { ...base, armed: false, truth: 1, choices: ['Mars', 'Saturn'] }).label, 'No pick')
})

test('a closest question: listening, guessing with no numbers up, then the line at the reveal', () => {
  const s = room()
  s.players.push({ id: 'c', name: 'Cy', hue: 1, connected: true })
  s.round = {
    ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1, kind: 'closest',
    fragments: ['How many steps?'], whole: 'How many steps?',
  }
  s.readingActive = true
  assert.equal(momentOf(s, LOCAL), 'closest:listening')
  let w = wallOf(s, LOCAL)
  assert.equal(w.closest, null)
  assert.deepEqual(w.bill, { title: 'Closest guess', stake: '200 pts' })
  assert.deepEqual(w.waiting, { kind: 'closest' })

  Object.assign(s.round, { window: 0, unit: 'steps', closesAt: 99 })
  s.round.answers = { b: 1200 }
  assert.equal(momentOf(s, LOCAL), 'closest:guessing')
  w = wallOf(s, LOCAL)
  assert.deepEqual(w.bill, { title: 'Closest guess', stake: '200 pts' })
  assert.equal(w.waiting, null)
  assert.deepEqual(w.closest, {
    unit: 'steps', points: 200, closesAt: 99,
    guessers: [{ id: 'b', guessed: true }, { id: 'a', guessed: false }, { id: 'c', guessed: false }],
  })
  assert.equal(JSON.stringify(w.closest).includes('1200'), false, 'no number on the wall while the room guesses')
  assert.ok(w.clue)
  assert.equal(w.hero, null)

  s.round.answers = { b: 1200, a: 1700, c: 1500 }
  s.round.truth = 1665
  s.round.paid = { a: 200 }
  s.round.phase = 'IDLE'
  assert.equal(momentOf(s, LOCAL), 'closest:reveal')
  w = wallOf(s, LOCAL)
  const c = w.closest!
  assert.equal(c.truth?.text, '1,665')
  assert.deepEqual(c.marks?.map((m) => [m.name, m.text, m.paid, m.place]), [
    ['Bo', '1,200', 0, undefined], ['Cy', '1,500', 0, undefined], ['Ada', '1,700', 200, 1],
  ])
  const at = c.marks!.map((m) => m.at)
  assert.ok(at[0] < at[1] && at[1] < c.truth!.at && c.truth!.at < at[2], 'low to high along the line')
  assert.deepEqual(c.winners, [{ name: 'Ada', paid: 200, off: 35 }])
  assert.equal(w.award, null)
  assert.equal(w.bill, null, 'the bill clears once the stamp has landed')
  assert.equal(w.value, null, 'the corner clears once the stamp has landed')
  assert.deepEqual(wallOf(s, { ...LOCAL, revealing: 'dark' }).bill, { title: 'Closest guess', stake: '200 pts' }, 'the bill holds while the line plays')
  assert.equal(wallOf(s, { ...LOCAL, revealing: 'dark' }).value, 200, 'the stake holds while the line plays')
})

test('a landslide: the statement with its place, how many are left once someone is up, then who made it', () => {
  const s = room()
  s.night = { facts: [{ kind: 'verdict', at: 1, questionId: 'q', playerId: 'a', key: 'a', name: 'Ada', points: 135, hit: true, source: 'landslide' }] }
  s.round = { ...s.round, questionId: 'q', attemptId: 't', phase: 'ARMED', armedAt: 1, kind: 'landslide' }
  const listening = wallOf(s, LOCAL)
  assert.equal(listening.moment, 'landslide:listening')
  assert.deepEqual(listening.landslide!.climbers.map((c) => c.side), [0, 1], 'the room starts split between the sides')
  const at = (no: number, left: number | undefined, ledges: Record<string, number>, truth?: number, from = ledges, was?: number) => {
    s.round.answers = { a: 0, b: 1 }
    s.round.climb = { text: `Statement ${no}`, no, total: 10, at: 1000, ledges, from, knocks: {}, waves: ledges.a === 6 ? { a: 75 } : {}, ...(left !== undefined && { left }), ...(truth !== undefined && was !== undefined && { leftBefore: was }), ...(truth !== undefined && { truth }) }
    return wallOf(s, LOCAL)
  }
  const first = at(1, undefined, { a: 0, b: 0 })
  assert.deepEqual([first.moment, first.value, first.landslide!.tag, first.landslide!.statement], ['landslide:climbing', null, 'No. 1', 'Statement 1'])
  const a6 = { a: 6, b: 3 }
  const left = [first, at(6, 2, a6, 0, { a: 5, b: 3 }), at(7, 2, a6), at(7, 1, a6, 0, a6, 2), at(8, 1, a6), at(8, 0, a6, 0, a6, 1)].map((w) => [w.landslide!.leftBefore, w.landslide!.left])
  assert.deepEqual(left, [[undefined, 0], [0, 2], [undefined, 2], [2, 1], [undefined, 1], [1, 0]])
  Object.assign(s.round, { truth: 0, settledAt: 9000, phase: 'IDLE' })
  const over = wallOf(s, LOCAL)
  assert.deepEqual([over.moment, over.landslide!.result, over.landslide!.swept, over.milestone], ['landslide:reveal', 'Ada +75', true, null])
  assert.equal(at(10, 0, { a: 2, b: 1 }, 0).landslide!.result, 'Nobody reached the summit')
})

test('nextKind names multiple choice or closest guess on the next-question card and phone', () => {
  const s = room()
  s.round.played = true
  s.round.nextKind = 'choice'
  assert.equal(wallOf(s, LOCAL).next?.kind, 'Multiple choice')
  s.round.nextKind = 'closest'
  assert.equal(wallOf(s, LOCAL).next?.kind, 'Closest guess')
  s.round.nextKind = 'shown'
  assert.equal(wallOf(s, LOCAL).next?.kind, undefined)
  const base = { frozen: false, barred: false, spectator: false, dead: false, won: false, pressed: false, armed: false, open: false, judging: false, next: 300 }
  assert.equal(phoneOf('idle:ready', { ...base, nextKind: 'choice' }).sub, 'Next\u00a0question · Multiple\u00a0choice · 300\u00a0points')
  assert.equal(phoneOf('idle:ready', { ...base, nextKind: 'closest', last: true }).sub, 'Last\u00a0question · Closest\u00a0guess · 300\u00a0points')
})

test('stakeHeat scales point values only when a varied pack range is loaded', () => {
  assert.equal(stakeHeat(200), null)
  assert.equal(stakeHeat(200, { min: 200, max: 200 }), null)
  const range = { min: 200, max: 500 }
  assert.equal(stakeHeat(200, range)?.band, 'base')
  assert.equal(stakeHeat(300, range)?.band, 'mid')
  assert.equal(stakeHeat(400, range)?.band, 'high')
  assert.equal(stakeHeat(500, range)?.band, 'peak')
  assert.ok((stakeHeat(200, range)?.at ?? 0) > 0 && (stakeHeat(500, range)?.at ?? 1) < 1)

  const s = room()
  s.round.played = true
  s.round.value = 500
  assert.equal(wallOf(s, LOCAL).next?.heat, undefined, 'no dial in direct play without a pack range')
  s.reading = { pack: 'flat.txt', qIndex: 0, qTotal: 4, fragIndex: 0, fragTotal: 1, paused: false }
  assert.equal(wallOf(s, LOCAL).next?.heat, undefined, 'no dial on a flat-value pack')
  s.reading = { ...s.reading, pack: 'party.txt', valueRange: range }
  assert.deepEqual(wallOf(s, LOCAL).next, { value: 500, heat: stakeHeat(500, range)! })
})

test('a closest reveal ranks by distance, not by points', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'IDLE', kind: 'closest', window: 0, closesAt: 1, truth: 10 }
  s.round.answers = { a: 11, b: 9, c: 11, d: 13 }
  s.round.paid = { a: 67, b: 67, c: 67, d: 100 }
  const marks = wallOf(s, LOCAL).closest!.marks!
  assert.deepEqual(Object.fromEntries(marks.map((m) => [m.id, m.place])), { a: 1, b: 1, c: 1, d: 2 })
})

test('the phone during a closest question', () => {
  const base = { frozen: false, barred: false, spectator: false, dead: false, won: false, pressed: false, armed: true, open: true, judging: false }
  assert.equal(phoneOf('closest:listening', base).label, 'Listen')
  assert.equal(phoneOf('closest:guessing', base).label, 'Guess')
  assert.equal(phoneOf('closest:guessing', { ...base, closed: true }).label, 'Time’s up')
  assert.equal(phoneOf('closest:guessing', { ...base, answer: 1700, unit: 'steps' }).sub, 'Your guess · 1,700 steps')
  const done = { ...base, armed: false, unit: 'steps', truth: 1665, nearest: 35 }
  const won = phoneOf('closest:reveal', { ...done, answer: 1700, paid: 200 })
  assert.deepEqual([won.label, won.sub, won.mood], ['Nearest', '+200 · 35 off', 'first'])
  const second = phoneOf('closest:reveal', { ...done, answer: 1500, paid: 100 })
  assert.deepEqual([second.label, second.sub, second.mood], ['Second', '+100 · 165 off', 'placed'])
  assert.equal(phoneOf('closest:reveal', { ...done, unit: undefined, plain: true, truth: 1989, answer: 1980 }).sub, 'It was 1989')
  assert.equal(phoneOf('closest:reveal', { ...done, nearest: 0, answer: 1665, paid: 400 }).label, 'Exact')
  const lost = phoneOf('closest:reveal', { ...done, answer: 1200 })
  assert.deepEqual([lost.label, lost.sub, lost.mood], ['465 off', 'It was 1,665 steps', 'waiting'])
  assert.equal(phoneOf('closest:reveal', done).label, 'No guess')
})

test('a scoreless mode starts blank, never calls Buzz, and holds a miss until the next buzz', () => {
  const s = room()
  s.games = [{ id: 'buzzer', name: 'Pure buzzer', options: [], scoreless: true }]
  s.game.id = 'buzzer'
  const open: Local = { open: true, settled: true, retired: true }
  const blank = (w: Wall) =>
    [w.hero, w.clue, w.prompt, w.next, w.award, w.value].every((x) => x === null)
  assert.ok(blank(wallOf(s, open)), 'idle')
  s.round = { ...s.round, questionId: 'q', attemptId: 'x', phase: 'ARMED', armedAt: 1 }
  assert.ok(blank(wallOf(s, open)), 'armed')
  s.round.award = { name: 'Ada', points: 0, penalty: true }
  const w = wallOf(s, open)
  assert.equal(w.moment, 'verdict:penalty')
  assert.deepEqual(w.hero, { name: 'Ada', tone: 'penalised' })
  assert.equal(w.award?.scoreless, true, 'stamped as a verdict, not a 0')
  s.round.phase = 'COLLECTING'
  s.round.order = [{ playerId: 'b', name: 'Bo', at: 2, deltaMs: 0 }]
  assert.deepEqual(wallOf(s, open).hero, { name: 'Bo', tone: 'answering' })
})

test('the hero is tungsten-open while answering and brass only once awarded', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'x', phase: 'LOCKED', armedAt: 1 }
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 5200, deltaMs: 0 }]
  assert.deepEqual(wallOf(s, LOCAL).hero, { name: 'Ada', tone: 'answering' }, 'a buzz, judge open')

  s.round.award = { name: 'Ada', points: 300 }
  s.round.phase = 'IDLE'
  s.round.order = []
  const w = wallOf(s, LOCAL)
  assert.equal(w.moment, 'verdict:award')
  assert.deepEqual(w.hero, { name: 'Ada', tone: 'awarded' }, 'same name, new tone')
})

test('the reaction row shows while locked out behind the leader or with a verdict up, never for the answerer or under an arrival', () => {
  const mine = {
    frozen: false, barred: false, spectator: false, dead: false,
    won: false, pressed: false, armed: false, open: false, judging: false,
  }
  assert.equal(phoneOf('idle:ready', mine).react, false)
  assert.equal(phoneOf('buzz:open', { ...mine, armed: true, open: true }).react, false)
  assert.equal(phoneOf('answer:locked', { ...mine, locked: true }).react, true)
  assert.equal(phoneOf('answer:locked', { ...mine, locked: true, won: true }).react, false, 'the answerer has no row')
  assert.equal(phoneOf('verdict:hold', { ...mine, locked: true, scored: true }).react, true)
  assert.equal(phoneOf('idle:ready', { ...mine, won: true, scored: true, awardPoints: 400 }).react, true)
  assert.equal(phoneOf('verdict:award', { ...mine, scored: true, told: { name: 'Ada', points: 400 } }).mood, 'verdict', 'the flag composes with the verdict mood')
  assert.equal(phoneOf('verdict:award', { ...mine, scored: true, told: { name: 'Ada', points: 400 } }).react, true)
  assert.equal(phoneOf('arrival:lobby', { ...mine, locked: true, scored: true }).react, false)
})

test('the light follows the moment: house, standby, open, spot, then gold or red', () => {
  const s = room()
  const light = (l: Partial<Local> = {}) => wallOf(s, { ...LOCAL, ...l }).light

  assert.equal(light(), 'house', 'nobody has played yet')
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1000 }
  assert.equal(light(), 'standby', 'armed and not yet open')
  assert.equal(light({ open: true }), 'open')

  s.round.phase = 'COLLECTING'
  assert.equal(light({ open: true }), 'open', 'pressed, and nobody shown yet')
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 1100, deltaMs: 0 }]
  assert.equal(light({ open: true }), 'spot')
  s.round.phase = 'LOCKED'
  assert.equal(light(), 'spot')

  s.round.award = { name: 'Ada', points: 200 }
  s.round.phase = 'IDLE'
  assert.equal(light(), 'gold')
  s.round.award = { name: 'Ada', points: -200, penalty: true }
  assert.equal(light(), 'red')

  delete s.round.award
  s.round.order = []
  assert.equal(light(), 'standby', 'nobody answered')

  s.arrival = { kind: 'lobby', id: 'l', testedPlayerIds: [] }
  assert.equal(light(), 'house')
})

test('a choice question lights the clock, then gold only when someone was right', () => {
  const s = room()
  const light = () => wallOf(s, LOCAL).light
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1000, kind: 'choice' }
  assert.equal(light(), 'standby', 'listening')
  s.round.choices = ['Mercury', 'Jupiter']
  s.round.window = 0
  assert.equal(light(), 'clock')
  s.round.answers = { a: 0 }
  s.round.truth = 1
  assert.equal(light(), 'standby', 'nobody right')
  s.round.answers = { a: 1 }
  assert.equal(light(), 'gold')
})

test('a closest reveal keeps the lights down until it has played, then gold for a winner', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'IDLE', kind: 'closest', window: 0, closesAt: 1, truth: 10, answers: { a: 9 }, paid: { a: 200 } }
  assert.equal(wallOf(s, { ...LOCAL, revealing: 'dark' }).light, 'standby', 'the line is still playing')
  assert.equal(wallOf(s, LOCAL).light, 'gold')
  s.round.answers = {}
  s.round.paid = {}
  assert.equal(wallOf(s, LOCAL).light, 'standby', 'nobody guessed')
})

test('a countdown is up for picking, guessing and a timed buzz window, and knows when everyone is in', () => {
  const s = room()
  const up = (l: Partial<Local> = {}) => wallOf(s, { ...LOCAL, ...l }).countdown
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1, closesAt: 9000 }
  assert.equal(up(), null, 'arming')
  assert.deepEqual(up({ open: true }), { until: 9000, early: false }, 'an autoplay buzz window')

  s.round.kind = 'choice'
  assert.equal(up({ open: true }), null, 'listening')
  s.round.choices = ['Mercury', 'Jupiter']
  s.round.window = 0
  s.round.answers = { a: 0 }
  assert.deepEqual(up(), { until: 9000, early: false })
  s.round.answers = { a: 0, b: 1 }
  assert.deepEqual(up(), { until: 9000, early: true })
  s.round.truth = 1
  assert.equal(up(), null, 'revealed')

  s.round = { ...s.round, kind: 'closest', choices: undefined, truth: undefined, window: 0, closesAt: 7000, answers: { a: 3 } }
  assert.deepEqual(up(), { until: 7000, early: false })
  s.round.answers = { a: 3, b: 4 }
  assert.deepEqual(up(), { until: 7000, early: true })
})

test('the groove plays while the room arrives and never between questions', () => {
  assert.deepEqual(
    (['idle:welcome', 'arrival:lobby', 'arrival:introduction'] as const).map(groovesAt),
    [true, true, true],
  )
  assert.deepEqual(
    (['idle:ready', 'buzz:arming', 'buzz:open', 'verdict:award', 'duel:nominating', 'idle:finale'] as const).map(groovesAt),
    [false, false, false, false, false, false],
  )
})

test('a spent setlist puts the show light up', () => {
  const s = room()
  s.scores = { a: 200, b: 0 }
  s.setlist = { blocks: [{ game: 'trivia', options: {}, count: 1 }], at: 1, done: 0, spentAt: 5 }
  assert.equal(wallOf(s, LOCAL).light, 'show')
})

test('the takeover belongs to the attempt a leader buzzed in, never to a rebound that nobody has taken', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1000 }
  assert.equal(wallOf(s, { ...LOCAL, open: true }).takeover, null, 'open, nobody up')

  s.round.phase = 'LOCKED'
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 1100, deltaMs: 0 }]
  assert.equal(wallOf(s, LOCAL).takeover, 'a1')
  s.round.spoken = { name: 'Ada', transcript: 'the Atlantic Ocean', hit: false }
  assert.equal(wallOf(s, { ...LOCAL, settled: false }).takeover, 'a1', 'the same attempt while the line types')

  s.round = { ...s.round, attemptId: 'a2', phase: 'ARMED', order: [], lockedOut: ['a'], award: { name: 'Ada', points: -200, penalty: true } }
  const typing = wallOf(s, { ...LOCAL, settled: false })
  assert.deepEqual(typing.hero, { name: 'Ada', tone: 'answering' }, 'the miss waits for the sentence')
  assert.equal(typing.takeover, null, 'and the rebound has not been taken')
  assert.equal(wallOf(s, LOCAL).takeover, null, 'nor once the miss is up')

  s.round.phase = 'COLLECTING'
  s.round.order = [{ playerId: 'b', name: 'Bo', at: 1400, deltaMs: 0 }]
  assert.equal(wallOf(s, { ...LOCAL, open: true }).takeover, 'a2')
})

test('a rebound that keeps its miss on the wall still opens once the miss has had its dwell', () => {
  const s = room()
  s.games = [{ id: 'trivia', name: 'Trivia', options: [], scoreless: true }]
  s.round = { ...s.round, questionId: 'q', attemptId: 'a2', phase: 'ARMED', armedAt: 1000, closesAt: 9000, lockedOut: ['a'], award: { name: 'Ada', points: 0, penalty: true } }
  const dwelling = wallOf(s, { ...LOCAL, open: true })
  assert.equal(dwelling.moment, 'verdict:penalty')
  assert.equal(dwelling.light, 'red')
  assert.equal(dwelling.countdown, null)

  const after = wallOf(s, { ...LOCAL, open: true, retired: true })
  assert.equal(after.moment, 'verdict:penalty', 'a scoreless mode keeps the miss up')
  assert.equal(after.light, 'open')
  assert.deepEqual(after.countdown, { until: 9000, early: false })
})

test('the Open chip is lit only while a buzz is possible, and Standing by only for a buzz question', () => {
  const s = room()
  const chip = (l: Partial<Local> = {}) => wallOf(s, { ...LOCAL, ...l }).chip
  assert.equal(chip(), null, 'idle')
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'ARMED', armedAt: 1000, closesAt: 9000 }
  assert.equal(chip(), 'standby')
  assert.equal(chip({ open: true }), 'open')
  assert.equal(chip({ open: true, closed: true }), null, 'the countdown has run out')
  s.round.phase = 'COLLECTING'
  assert.equal(chip({ open: true }), 'open', 'presses are still counted')
  s.round.phase = 'LOCKED'
  assert.equal(chip({ open: true }), null)

  s.round = { ...s.round, phase: 'ARMED', closesAt: undefined, buzzable: [], award: { name: 'Bo', points: -100, penalty: true } }
  s.duel = { rule: 'vote', pool: [], seated: ['a', 'b'], missed: ['a', 'b'] }
  assert.equal(chip({ open: true }), null, 'both duellists have missed')
  assert.equal(chip({ open: true, retired: true }), null)

  delete s.duel
  delete s.round.buzzable
  delete s.round.award
  s.round.kind = 'choice'
  assert.equal(chip(), null, 'a choice question has no buzz')
  assert.equal(chip({ open: true }), null)
  s.round.kind = 'closest'
  assert.equal(chip({ open: true }), null)
})

test('a timed buzz window keeps its countdown through the beat between the first press and the leader showing', () => {
  const s = room()
  s.round = { ...s.round, questionId: 'q', attemptId: 'a1', phase: 'COLLECTING', armedAt: 1000, closesAt: 9000 }
  assert.deepEqual(wallOf(s, { ...LOCAL, open: true }).countdown, { until: 9000, early: false })
  s.round.order = [{ playerId: 'a', name: 'Ada', at: 1100, deltaMs: 0 }]
  assert.equal(wallOf(s, { ...LOCAL, open: true }).countdown, null)
})

const PLANETS = ['Mercury', 'Jupiter', 'Saturn', 'Neptune']

function revealed(picks: Record<string, number>, players: [string, string][] = [['a', 'Ada'], ['b', 'Bo']]): State {
  const s = choiceRoom()
  s.players = players.map(([id, name], i) => ({ id, name, hue: i, connected: true }))
  s.scores = Object.fromEntries(players.map(([id]) => [id, 0]))
  const paid = Object.fromEntries(Object.entries(picks).filter(([, p]) => p === 1).map(([id]) => [id, 400]))
  s.round = { ...s.round, phase: 'IDLE', value: 400, choices: PLANETS, window: 0, answers: picks, truth: 1, paid }
  return s
}

test('a choice reveal calls the right option, who had it and who fell for what', () => {
  const s = revealed({ s: 0, b: 0, a: 1, c: 3 }, [['r', 'Rick'], ['a', 'Ada'], ['s', 'Sam'], ['b', 'Bo'], ['c', 'Cy'], ['d', 'Dee'], ['e', 'Evelyn']])
  const call = wallOf(s, LOCAL).call
  assert.deepEqual(call, {
    tone: 'won',
    headline: { text: 'Jupiter', tag: 'B' },
    names: [{ id: 'a', name: 'Ada' }],
    stamp: '+400',
    rest: ['Mercury: Sam, Bo', 'Neptune: Cy', 'No pick: Rick, Dee, Evelyn'],
  })
  assert.ok(!call?.rest?.some((r) => r.startsWith('C ')), 'an option nobody picked is left out')
})

test('seven right are all named, in pick order, for +400 each', () => {
  const seven: [string, string][] = ['Rick', 'Ada', 'Sam', 'Bo', 'Cy', 'Dee', 'Evelyn'].map((n) => [n.toLowerCase(), n])
  const s = revealed(Object.fromEntries(seven.map(([id]) => [id, 1])), seven)
  const call = wallOf(s, LOCAL).call!
  assert.deepEqual(call.names.map((n) => n.name), ['Rick', 'Ada', 'Sam', 'Bo', 'Cy', 'Dee', 'Evelyn'])
  assert.equal(call.stamp, '+400 each')
  assert.equal(call.rest, undefined, 'nobody fell for anything')
})

test('nobody right lands the right option in tungsten with the Nobody got it stamp and still lists who fell for what', () => {
  const s = revealed({ a: 0, b: 3 })
  const call = wallOf(s, LOCAL).call!
  assert.equal(call.tone, 'none')
  assert.deepEqual(call.headline, { text: 'Jupiter', tag: 'B' })
  assert.deepEqual(call.names, [])
  assert.equal(call.stamp, 'No winners')
  assert.deepEqual(call.rest, ['Mercury: Ada', 'Neptune: Bo'])
  assert.equal(wallOf(s, LOCAL).light, 'standby')
})

test('a choice question picking has no call yet', () => {
  const s = revealed({ a: 1 })
  s.round.truth = undefined
  s.round.phase = 'ARMED'
  assert.equal(wallOf(s, LOCAL).call, null)
})

test('the reveal hold keeps the milestone, the gold light and the phone verdict until the reveal has played', () => {
  const s = revealed({ a: 1, b: 0 })
  s.scores = { a: 400, b: 0 }
  s.night = {
    facts: [
      { kind: 'standings', at: 1, order: [{ key: 'b', score: 0 }, { key: 'a', score: 0 }] },
      { kind: 'standings', at: 2, questionId: 'q', order: [{ key: 'a', score: 400 }, { key: 'b', score: 0 }] },
    ],
  }
  const dark = wallOf(s, { ...LOCAL, revealing: 'dark' })
  assert.equal(dark.light, 'standby', 'the light waits for the headline to land')
  assert.equal(dark.newTop, null)
  assert.ok(dark.call, 'the call is there to play')
  const lit = wallOf(s, { ...LOCAL, revealing: 'lit' })
  assert.equal(lit.light, 'gold', 'gold arrives on the landing')
  assert.equal(lit.newTop, null, 'the leader call waits for the names')
  assert.equal(wallOf(s, LOCAL).newTop, 'a')
  assert.deepEqual(scoresBeforeReveal(s), { a: 0, b: 0 }, 'the standings hold the old scores')

  const teams = revealed({ a: 1, b: 1, c: 0 }, [['a', 'Ada'], ['b', 'Bo'], ['c', 'Cy']])
  teams.grouping = 'teams'
  teams.teams = [{ id: 'red', name: 'Red', color: '#f00' }, { id: 'blue', name: 'Blue', color: '#00f' }]
  teams.players[0].teamId = 'red'
  teams.players[1].teamId = 'red'
  teams.players[2].teamId = 'blue'
  teams.scores = { red: 1000, blue: 300 }
  assert.deepEqual(scoresBeforeReveal(teams), { red: 200, blue: 300 }, 'in teams each right pick comes off its team’s score, two teammates twice')

  assert.equal(heldMoment('choice:reveal', 'dark'), 'choice:picking')
  assert.equal(heldMoment('choice:reveal', 'lit'), 'choice:picking')
  assert.equal(heldMoment('choice:reveal'), 'choice:reveal')
  assert.equal(heldMoment('closest:reveal', 'dark'), 'closest:guessing')
  const base = { frozen: false, barred: false, spectator: false, dead: false, won: false, pressed: false, armed: false, open: false, judging: false, choices: PLANETS, truth: 1, value: 400, closed: true }
  assert.deepEqual(Object.values(phoneOf(heldMoment('choice:reveal', 'lit'), { ...base, answer: 1 })).slice(0, 2), ['Locked', 'Your pick · Jupiter'], 'a right pick is not told yet')
  assert.deepEqual(Object.values(phoneOf(heldMoment('choice:reveal', 'dark'), base)).slice(0, 3), ['Time’s up', 'Watch the board', 'waiting'])
  assert.equal(phoneOf(heldMoment('choice:reveal'), { ...base, answer: 1 }).label, 'Right')
})

test('the reveal hold runs to the schedule of the question on the wall', () => {
  const s = revealed({ a: 1, b: 0 })
  assert.deepEqual(revealTimes(s.round), { lightAt: choiceTimes(3, 1).lightAt, doneAt: choiceTimes(3, 1).doneAt })
  s.round.paid = Object.fromEntries('abcdefg'.split('').map((id) => [id, 200]))
  assert.equal(revealTimes(s.round)?.doneAt, choiceTimes(3, 7).doneAt, 'a phone counts the room’s right picks, not its own')
  s.round.truth = undefined
  assert.equal(revealTimes(s.round), null)
  s.round = { ...s.round, kind: 'closest', window: 0, closesAt: 1, truth: 10, guessed: 4 }
  assert.deepEqual(revealTimes(s.round), { lightAt: closestTimes(4).doneAt, doneAt: closestTimes(4).doneAt })
  const steps = [[0], [1, 2, 3]], none = orderRevealTimes(steps)
  s.round = { ...s.round, kind: 'order', truth: 1, ordering: { items: [], steps }, paid: { a: 0 } }
  assert.ok(revealTimes(s.round)!.doneAt > none.lightAt + ORDER_MS.nobodyAfter, 'phones wait for the No points stamp')
  s.round.paid = { a: 100 }
  assert.equal(revealTimes(s.round)!.doneAt, none.doneAt)
  s.round = { ...s.round, kind: 'name', ordering: undefined, named: { total: 1, claims: [{ i: 0, by: 'a', at: 0 }] } as never }
  assert.deepEqual(revealTimes(s.round), { lightAt: 0, doneAt: NAME_MS.landMs }, 'a wall named in full lights at once and pays after it lands')
})

test('the scores before a closest question paid', () => {
  const s = room()
  s.grouping = 'teams'
  s.players[0].teamId = 'red'
  s.scores = { red: 300, b: 100 }
  s.round = { ...s.round, kind: 'closest', paid: { a: 200, b: 100 } }
  assert.deepEqual(scoresBeforeReveal(s), { red: 100, b: 0 })
})

test('a phone holding a choice reveal takes back what the room was paid, not only its own pick', () => {
  const s = revealed({ a: 1, b: 1 })
  s.scores = { a: 400, b: 400 }
  s.round.answers = { b: 1 }
  assert.deepEqual(scoresBeforeReveal(s), { a: 0, b: 0 })
})

function night(at: number, done = 0): State {
  const s = room()
  s.scores = { a: 600, b: 400 }
  s.setlist = {
    blocks: [
      { game: 'trivia', options: {}, count: 2, value: 400 },
      { game: 'tug', options: {}, count: 1 },
      { game: 'bow', options: {}, count: 1 },
      { game: 'trivia', options: {}, count: 1 },
    ],
    at,
    done,
  }
  return s
}

test('a block that has not begun shows its title card, with a host driving', () => {
  const waiting = { frozen: false, barred: false, spectator: false, dead: false, won: false, pressed: false, armed: false, open: false, judging: false }
  const cases = [
    { at: 1, why: 'quiz to minigame', game: 'tug', waits: 'Waiting for the host to open the match' },
    { at: 2, why: 'minigame to minigame', game: 'bow', waits: 'Waiting for the host to open the match' },
    { at: 3, why: 'minigame to quiz', game: 'trivia', waits: 'Waiting for the host' },
  ]
  for (const c of cases) {
    const s = night(c.at)
    const w = wallOf(s, LOCAL)
    assert.equal(w.moment, 'block:title', c.why)
    assert.equal(w.title?.game, c.game, c.why)
    assert.equal(w.title?.place, 'next', c.why)
    assert.equal(w.title?.waits, c.waits, c.why)
    assert.equal(w.light, 'house', c.why)
    assert.equal(w.next, null, `${c.why}: no next-question card under it`)
    assert.equal(w.value, null, c.why)
    assert.ok(groovesAt(w.moment), c.why)
    assert.deepEqual(phoneOf(w.moment, { ...waiting, waits: w.title!.waits }), { label: 'Wait', sub: c.waits, mood: 'waiting', talk: false, react: false }, c.why)
  }

  const first = night(0)
  first.scores = { a: 0, b: 0 }
  const w = wallOf(first, LOCAL)
  assert.equal(w.moment, 'block:title', 'the first block after its introduction is dismissed, before the first arm')
  assert.deepEqual(w.title, {
    game: 'trivia', title: 'Trivia', goal: 'Answer questions to earn points', phone: 'Buzz to answer. If choices appear, pick one.',
    place: 'first', stakes: '2 questions · 400 points',
    running: [
      { title: 'Trivia', state: 'now' }, { title: 'Tug of war', state: 'ahead' }, { title: 'Bow', state: 'ahead' }, { title: 'Trivia', state: 'ahead' },
    ],
    cast: [{ members: [{ id: 'a', name: 'Ada', away: false, ready: false }, { id: 'b', name: 'Bo', away: false, ready: false }] }],
    ready: null,
    waits: 'Waiting for the host',
  })
  assert.equal(w.call, null, 'not the welcome sign')
})

test('the title card gives way to play and is absent without a block to open', () => {
  const armed = night(3)
  armed.round.phase = 'ARMED'
  armed.round.armedAt = 1000
  assert.equal(momentOf(armed, LOCAL), 'buzz:arming')

  const typed = night(3)
  typed.typed = 'Which river'
  assert.equal(momentOf(typed, LOCAL), 'idle:ready', 'a typed clue wins over the card')
  assert.equal(wallOf(typed, LOCAL).clue?.shown, 'Which river')

  const reading = night(3)
  reading.readingActive = true
  assert.notEqual(momentOf(reading, LOCAL), 'block:title', 'a read clue wins over the card')

  const begun = night(0, 1)
  assert.equal(momentOf(begun, LOCAL), 'idle:ready', 'a quiz block past its first question has begun')

  const spent = night(4)
  assert.equal(momentOf(spent, LOCAL), 'idle:finale')
  assert.equal(titleCardOf(spent), null)

  const plain = room()
  assert.equal(momentOf(plain, LOCAL), 'idle:welcome', 'a night with no setlist')
  assert.equal(titleCardOf(plain), null)
  assert.equal(wallOf(plain, LOCAL).title, null)
})

test('the title card says what it waits for, and never the host while the night runs itself', () => {
  const intro = (at: number, autoplay: boolean) => {
    const s = night(at)
    s.autoplay.on = autoplay
    s.arrival = { kind: 'introduction', id: 'i', blockAt: at, blockKey: `${at}:x` }
    return s
  }
  assert.equal(wallOf(intro(1, true), LOCAL).title?.waits, 'Starting in a moment', 'a later block under autoplay')
  assert.equal(wallOf(intro(0, true), LOCAL).title?.waits, 'Waiting for the host', 'the first block waits for the host')
  assert.equal(wallOf(intro(1, false), LOCAL).title?.waits, 'Waiting for the host')
  assert.equal(wallOf(intro(1, false), LOCAL).moment, 'arrival:introduction')
  assert.equal(wallOf(intro(1, false), LOCAL).title?.place, 'next')

  const auto = night(1)
  auto.autoplay.on = true
  assert.equal(titleCardOf(auto)?.waits, 'Waiting for the host to open the match', 'the box opens a match only as it ends an introduction, so a block at rest waits for the host')
  auto.setlist!.blocks[1] = { game: 'poker', options: {}, count: 1 }
  assert.equal(titleCardOf(auto)?.waits, 'Waiting for the host to open the match', 'poker waits for the host under autoplay too')

  const ready = night(1)
  ready.autoplay.on = true
  ready.minigame = match('tug')
  assert.deepEqual([titleCardOf(ready)?.game, titleCardOf(ready)?.waits], ['tug', 'Waiting for the host to start'], 'the host opened the block\'s match by hand, so the box does not start it')
  ready.autoMatch = 'm'
  assert.equal(titleCardOf(ready)?.waits, 'Starts when everyone is ready', 'the box opened it')
  ready.autoplay.on = false
  assert.equal(titleCardOf(ready)?.waits, 'Waiting for the host to start')
  ready.autoplay.on = true
  ready.autoMatch = 'older'
  ready.minigame = match('bow')
  assert.deepEqual([titleCardOf(ready)?.game, titleCardOf(ready)?.place, titleCardOf(ready)?.waits], ['bow', 'only', 'Waiting for the host to start'], 'a match opened by hand is not the block, so the night does not start it')
})

function match(id: NonNullable<State['minigame']>['id'], ready: string[] = []): State['minigame'] {
  return { id, matchId: 'm', phase: 'ready', options: { durationSec: 30, seed: 1, value: 300 }, participants: [], lobby: { teams: {}, volunteers: [], ready }, ...(id === 'tug' && { stakes: '300 points to each winner' }) }
}

test('a match waiting on Ready shows the title card on every surface, with or without a setlist', () => {
  const s = night(1)
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: false })
  s.minigame = match('tug', ['a', 'c'])
  s.round.questionId = 'old'
  s.round.kind = 'choice'
  assert.equal(momentOf(s, LOCAL), 'block:title', 'a ready match outranks whatever the round last showed')
  const w = wallOf(s, LOCAL)
  assert.equal(w.light, 'house')
  assert.deepEqual([w.title?.game, w.title?.place, w.title?.stakes], ['tug', 'next', '300 points to each winner'])
  assert.equal(w.title?.ready, null, 'with a host driving, phones have no Ready and the card counts none')
  s.autoplay.on = true
  assert.deepEqual(titleCardOf(s)?.ready, { count: 1, of: 2 }, 'only connected players count, and only their Ready')
  assert.deepEqual(w.title?.running?.map((r) => r.state), ['done', 'now', 'ahead', 'ahead'])

  const plain = room()
  plain.minigame = match('tug')
  const card = titleCardOf(plain)!
  assert.deepEqual([card.place, card.running, card.waits, card.ready], ['only', null, 'Waiting for the host to start', null])
  assert.equal(momentOf(plain, LOCAL), 'block:title')

  plain.minigame!.phase = 'playing'
  assert.equal(titleCardOf(plain), null, 'the card gives way once the match starts')
  assert.notEqual(momentOf(plain, LOCAL), 'block:title')
})

test('poker collects no Ready and waits for the host to start', () => {
  const s = night(1)
  s.autoplay.on = true
  s.setlist!.blocks[1] = { game: 'poker', options: {}, count: 1 }
  s.minigame = match('poker', ['a'])
  const card = titleCardOf(s)!
  assert.equal(card.ready, null)
  assert.equal(card.stakes, null, 'poker pays the night nothing')
  assert.equal(card.waits, 'Waiting for the host to start')
})

test('the cast groups by the match sides, else by team, else everyone in join order', () => {
  assert.deepEqual(titleCardOf(night(1))?.cast.map((g) => g.members.map((m) => m.id)), [['a', 'b']])

  const teams = night(1)
  teams.grouping = 'teams'
  teams.teams = [{ id: 't1', name: 'Owls', color: 'gold' }, { id: 't2', name: 'Bats', color: 'red' }]
  teams.players = [
    { id: 'a', name: 'Ada', hue: 1, connected: true, teamId: 't2' },
    { id: 'b', name: 'Bo', hue: 2, connected: true },
    { id: 'c', name: 'Cy', hue: 3, connected: false, teamId: 't2' },
  ]
  assert.deepEqual(titleCardOf(teams)?.cast, [
    { name: 'Bats', color: 'red', members: [{ id: 'a', name: 'Ada', away: false, ready: false }, { id: 'c', name: 'Cy', away: true, ready: false }] },
    { members: [{ id: 'b', name: 'Bo', away: false, ready: false }] },
  ], 'an empty team is left out; a player with no team stands apart')

  const sided = night(1)
  sided.minigame = match('tank', ['b'])
  sided.minigame!.sides = [{ id: 'crew-0', name: 'Crew 1', members: [{ id: 'b', role: 'driver' }, { id: 'a', role: 'gunner' }] }]
  assert.deepEqual(titleCardOf(sided)?.cast, [{
    name: 'Crew 1',
    members: [{ id: 'b', name: 'Bo', away: false, ready: true, role: 'driver' }, { id: 'a', name: 'Ada', away: false, ready: false, role: 'gunner' }],
  }])
  sided.minigame!.sides = [{ id: '0', name: 'Red', color: 'var(--id-2)', members: [{ id: 'a' }] }, { id: '1', name: 'Blue', color: 'var(--id-3)', members: [{ id: 'b' }] }]
  assert.deepEqual(titleCardOf(sided)?.cast.map((g) => [g.name, g.color, g.members.map((m) => m.name)]), [['Red', 'var(--id-2)', ['Ada']], ['Blue', 'var(--id-3)', ['Bo']]])
})

test('the stakes line is the one the block or the waiting match carries', () => {
  assert.equal(titleCardOf(night(3))?.stakes, '1 question')
  const s = night(1)
  s.setlist!.blocks[1] = { game: 'tug', options: { value: 0 }, count: 1 }
  assert.equal(titleCardOf(s)?.stakes, null, 'a match that pays nothing has no stakes line')
  s.setlist!.blocks[1] = { game: 'bow', options: {}, count: 1, stakes: '10 to 30 points a hit' }
  assert.equal(titleCardOf(s)?.stakes, '10 to 30 points a hit')
  s.minigame = { ...match('bow')!, stakes: 'from the match' }
  assert.equal(titleCardOf(s)?.stakes, 'from the match', 'a waiting match states its own')
})

function beaten(scores: Record<string, number>, gains: Record<string, number>, winners: { key: string; name: string }[] = []): State {
  const s = night(1)
  s.players.push({ id: 'c', name: 'Cy', hue: 3, connected: true }, { id: 'd', name: 'Dee', hue: 4, connected: true })
  s.scores = scores
  s.scoresBeat = { id: 'beat', at: 10_000, game: 'trivia', gains, winners }
  return s
}

test('a scores beat stands in front of a duel that opens with the next block only while its clock runs', () => {
  const s = room()
  s.duel = { rule: 'vote', pool: [{ playerId: 'a', votes: ['b'], in: true }], missed: [] }
  s.scoresBeat = { id: 'beat', at: 10_000, game: 'trivia', gains: { a: 100 }, winners: [] }
  const at = (now: number | undefined) => momentOf(s, { ...LOCAL, scoresStep: scoresStepAt(s.scoresBeat, now) })
  assert.equal(at(10_000), 'block:scores')
  assert.equal(at(10_000 + scoresLeft(s.scoresBeat, 10_000) - 1), 'block:scores')
  assert.equal(at(10_000 + scoresLeft(s.scoresBeat, 10_000)), 'duel:nominating')
  assert.equal(at(undefined), 'duel:nominating', 'a reader with no clock never holds the beat up')
})

test('the scores beat runs rows, count, climb and call, or rows and call when the block paid nothing', () => {
  const { rows, climb, call } = SCORES_SCHEDULE
  const count = SCORES_SCHEDULE.count + countSlotMs(1)
  const paid = { gains: { a: 100 } }
  assert.deepEqual(scoresStep(paid, 0), { step: 'rows', until: rows })
  assert.deepEqual(scoresStep(paid, rows), { step: 'count', until: rows + count })
  assert.deepEqual(scoresStep(paid, rows + count), { step: 'climb', until: rows + count + climb })
  assert.deepEqual(scoresStep(paid, rows + count + climb), { step: 'call', until: rows + count + climb + call })
  assert.deepEqual(scoresStep(paid, rows + count + climb + call), { step: 'over', until: Infinity })
  assert.deepEqual(scoresStep({ gains: {} }, rows), { step: 'call', until: rows + call })
  assert.equal(scoresStep({ gains: {} }, rows + call).step, 'over')
  const beat = { id: 'b', at: 1_000, game: 'tug', gains: { a: 1 }, winners: [], match: true as const }
  const lead = HANDOVER.dim + HANDOVER.rise
  assert.equal(scoresLead(beat), lead, 'after a match the rows wait for the game to hand the wall back')
  assert.equal(scoresLead({ ...beat, match: undefined }), 0, 'a minigame block closed by Next had no match to hand the wall back')
  assert.deepEqual(scoresStep(beat, rows + lead - 1), { step: 'rows', until: rows + lead })
  assert.equal(scoresLeft(beat, 1_000), lead + rows + count + climb + call)
  assert.equal(scoresLeft(beat, 2_000), lead + rows + count + climb + call - 1_000)
  assert.equal(scoresLeft(beat, 99_000), 0)
  assert.equal(scoresLeft(undefined, 0), 0)
})

test('the scores beat comes before the next introduction and title card, and yields to play, a match, a lobby and its own end', () => {
  const s = beaten({ a: 600, b: 400, c: 0, d: 0 }, { a: 200 })
  assert.equal(momentOf(s, LOCAL), 'block:scores', 'before the title card')
  s.arrival = { kind: 'introduction', id: 'i', blockAt: 1, blockKey: '1:tug' }
  assert.equal(momentOf(s, LOCAL), 'block:scores', 'before a blocking introduction')
  assert.equal(momentOf(s, { ...LOCAL, scoresStep: 'call' }), 'block:scores')
  assert.equal(momentOf(s, { ...LOCAL, scoresStep: 'over' }), 'arrival:introduction', 'the card takes the wall when the beat ends')
  delete s.arrival
  s.round.phase = 'ARMED'
  s.round.armedAt = 1
  assert.equal(momentOf(s, LOCAL), 'buzz:arming', 'an armed round')
  s.round.phase = 'IDLE'
  s.minigame = match('tug')
  assert.equal(momentOf(s, LOCAL), 'block:title', 'an open match')
  delete s.minigame
  s.arrival = { kind: 'lobby', id: 'l', testedPlayerIds: [] }
  assert.equal(momentOf(s, LOCAL), 'arrival:lobby')
  delete s.arrival
  s.typed = 'Which river'
  assert.notEqual(momentOf(s, LOCAL), 'block:scores', 'a typed clue')
})

test('the scores wall carries before, after, shared places and moves, and lights gold only on a new leader or a tie at the call', () => {
  const s = beaten({ a: 500, b: 600, c: 600, d: 0 }, { b: 400, c: 400 })
  const w = wallOf(s, LOCAL)
  assert.equal(w.moment, 'block:scores')
  assert.equal(w.light, 'show')
  assert.equal(w.title, null)
  assert.equal(w.call, null, 'nothing in the middle until the look is drawn')
  const scores = w.scores!
  assert.equal(scores.title, 'After Trivia')
  assert.deepEqual(scores.rows.map((r) => [r.key, r.before, r.after, r.gain, r.placeBefore, r.placeAfter, r.moved]), [
    ['a', 500, 500, 0, 1, 3, -2],
    ['b', 200, 600, 400, 2, 1, 1],
    ['c', 200, 600, 400, 2, 1, 1],
    ['d', 0, 0, 0, 4, 4, 0],
  ])
  assert.deepEqual(scores.call, { kind: 'tie', names: ['Bo', 'Cy'], keys: ['b', 'c'], fresh: true })
  assert.equal(wallOf(s, { ...LOCAL, scoresStep: 'count' }).light, 'show')
  assert.equal(wallOf(s, { ...LOCAL, scoresStep: 'call' }).light, 'gold')
  const plain = beaten({ a: 900, b: 300, c: 0, d: 0 }, { a: 300 })
  assert.equal(wallOf(plain, { ...LOCAL, scoresStep: 'call' }).light, 'show', 'a plain state line keeps the show light')
})

test('the call is a new leader, else a tie at the top, else the biggest climb, else the plain state', () => {
  const call = (scores: Record<string, number>, gains: Record<string, number>, winners: { key: string; name: string }[] = []) => scoresOf(beaten(scores, gains, winners))!.call
  assert.deepEqual(call({ a: 100, b: 0, c: 0, d: 0 }, { a: 100 }), { kind: 'leader', names: ['Ada'], keys: ['a'] }, 'the first points of the night')
  assert.deepEqual(call({ a: 300, b: 500, c: 0, d: 0 }, { b: 400 }), { kind: 'leader', names: ['Bo'], keys: ['b'] })
  assert.deepEqual(call({ a: 500, b: 500, c: 0, d: 0 }, { b: 100 }), { kind: 'tie', names: ['Ada', 'Bo'], keys: ['a', 'b'], fresh: true })
  assert.deepEqual(call({ a: 500, b: 500, c: 300, d: 0 }, { c: 300 }), { kind: 'tie', names: ['Ada', 'Bo'], keys: ['a', 'b'], fresh: false }, 'a still-tied top')
  assert.deepEqual(call({ a: 900, b: 500, c: 400, d: 700 }, { d: 400 }), { kind: 'climb', name: 'Dee', keys: ['d'], to: 2 }, 'from 4th to 2nd')
  const five = beaten({ a: 1000, b: 900, c: 800, d: 950, e: 920 }, { d: 850, e: 870 })
  five.players.push({ id: 'e', name: 'Eve', hue: 5, connected: true })
  assert.deepEqual(scoresOf(five)!.call, { kind: 'climb', name: 'Dee', keys: ['d'], to: 2 }, 'a tie for the biggest climb goes to the higher finisher')
  assert.deepEqual(call({ a: 900, b: 500, c: 300, d: 0 }, { b: 100 }), { kind: 'state', text: 'Ada leads by 400' })
  assert.deepEqual(call({ a: 0, b: 0, c: 0, d: 0 }, { a: 100, b: -100 }), { kind: 'state', text: 'All level' })
  assert.deepEqual(call({ a: 0, b: -100, c: -200, d: -200 }, { b: -100 }), { kind: 'state', text: 'Still at zero' }, 'a top at zero is no leader')
  assert.deepEqual(call({ a: 100, b: -100, c: 0, d: 0 }, { a: 100 }), { kind: 'leader', names: ['Ada'], keys: ['a'] }, 'the first leader above zero after a board at or below zero')
  assert.deepEqual(call({ a: 900, b: 500, c: 300, d: 0 }, {}, [{ key: 'b', name: 'Bo' }]), { kind: 'result', winners: ['Bo'], keys: ['b'] }, 'no gains: the result, standings unchanged')
  const twins = beaten({ a: 900, b: 500, c: 300, d: 0 }, {}, [{ key: 'b', name: 'Bo' }])
  twins.players[2]!.name = 'Bo'
  assert.deepEqual(scoresOf(twins)!.call, { kind: 'result', winners: ['Bo'], keys: ['b'] }, 'a second player of the same name is not a winner')
  assert.ok(scoresOf(beaten({ a: 9, b: 0, c: 0, d: 0 }, {}, [{ key: 'b', name: 'Bo' }]))!.rows.every((r) => r.gain === 0 && r.moved === 0))
})

test('a phone reads its own gain, place, move and gap from the scores wall', () => {
  const scores = scoresOf(beaten({ a: 900, b: 500, c: 500, d: 100 }, { b: 300, d: 100 }))!
  assert.deepEqual(mine(scores, 'a'), { gain: 0, place: 1, moved: 0, gap: 'Leading by 400' })
  assert.deepEqual(mine(scores, 'b'), { gain: 300, place: 2, moved: 1, gap: 'Level with Cy' })
  assert.deepEqual(mine(scores, 'd'), { gain: 100, place: 4, moved: 0, gap: '400 behind Cy' }, 'the nearest score above')
  assert.equal(mine(scores, 'zz'), null)
  const waiting = { frozen: false, barred: false, spectator: false, dead: false, won: false, pressed: false, armed: false, open: false, judging: false }
  assert.deepEqual(phoneOf('block:scores', { ...waiting, gain: 300 }), { label: 'Scores', sub: '+300', mood: 'waiting', talk: false, react: false })
  assert.equal(phoneOf('block:scores', { ...waiting, gain: 0 }).sub, 'No points this block')
})


test('the count-in numerals wait for the opening, then run 3, 2, 1 to the start', () => {
  const startsAt = 10_000
  const opened = startsAt - COUNT_IN_MS + HANDOVER.narrow + HANDOVER.cross
  assert.equal(countIn(startsAt, startsAt - COUNT_IN_MS), 0)
  assert.equal(countIn(startsAt, opened - 1), 0)
  assert.equal(countIn(startsAt, opened), 3)
  const seen = []
  for (let t = opened; t < startsAt; t += 10) if (seen.at(-1) !== countIn(startsAt, t)) seen.push(countIn(startsAt, t))
  assert.deepEqual(seen, [3, 2, 1])
  assert.equal(countIn(startsAt, startsAt), 0)
  assert.equal(countIn(undefined, 0), 0)
})

test('a match phone reads the same block and game as the title card it follows', () => {
  const room = night(1)
  room.minigame = match('tug')
  const title = titleCardOf(room)!
  assert.equal(matchCardOf(room), null, 'the title card is up')
  room.minigame = { ...room.minigame!, phase: 'playing' }
  const card = matchCardOf(room)!
  assert.deepEqual([card.game, card.title, card.place, card.running], [title.game, title.title, title.place, title.running])
  room.minigame = { ...match('bow')!, phase: 'countdown' }
  assert.deepEqual([matchCardOf(room)?.game, matchCardOf(room)?.place], ['bow', 'only'], 'a match opened by hand is not the block')
})
