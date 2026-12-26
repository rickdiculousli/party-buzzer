import { Hub } from '../../server/hub.ts'
import { newState } from '../../server/state.ts'
import { stakesOf } from '../../server/minigames/registry.ts'
import type { Conn } from '../../server/hub.ts'
import type { State } from '../../shared/protocol.ts'
import { climbPays, dropRocks, LANDSLIDE_INTRO, LANDSLIDE_MS, nextStatement } from '../../shared/landslide.ts'
import { encodeOrder, orderPays, orderRevealSteps } from '../../shared/order.ts'
import { namePays, type NamedClaim } from '../../shared/name.ts'
import { linkPays, openLink, recordLinkLock, settleLinkFacts, turnLink } from '../../shared/link.ts'
import { encodePin, pinDistanceCodes, pinPays } from '../../shared/pin.ts'
import { closestAwards } from '../../shared/scoring.ts'
import { HUE_ORDER, nextHue } from '../../shared/hues.ts'
import { FINALE_SCHEDULE, scoresLead, scoresStart, scoresStill, type ScoresStep } from '../../shared/wall.ts'
import type { PracticeFeedback } from '../../client/arrival-feedback.ts'
import { recordReaction, type TimedReaction } from '../../client/reactions.ts'
import type { MinigameFrame, MinigameState, PokerFeedEntry, PokerPrivate, PokerSeatView, PokerShared, QuizReactKind, SetlistBlock } from '../../shared/protocol.ts'
import { MINIGAME_OPTIONS } from '../../shared/protocol.ts'
import { MINIGAME_INFO } from '../../client/minigame-info.ts'
import type { ReviewScenario } from '../../client/review/model.ts'
import { bow } from '../../server/minigames/bow/definition.ts'
import { BOW_STEP_MS } from '../../server/minigames/bow/types.ts'
import { releaseBow, setBowAim } from '../../server/minigames/bow/world.ts'
import { bow3d } from '../../server/minigames/bow3d/definition.ts'
import { BOW3D_STEP_MS } from '../../shared/bow3d.ts'
import { releaseBow3d, setBow3dAim } from '../../server/minigames/bow3d/world.ts'
import { tug } from '../../server/minigames/tug/definition.ts'
import { pull, tugFinished } from '../../server/minigames/tug/world.ts'
import { tank } from '../../server/minigames/tank/definition.ts'
import { TANK_STEP_MS, type TankWorld } from '../../server/minigames/tank/types.ts'
import { createTankWorld } from '../../server/minigames/tank/world.ts'
import { carve } from '../../server/minigames/tank/cover.ts'
import { INK_CROWD, INK_LONG_NAMES, INK_PLAYERS, InkGame, inkSession } from './ink.ts'
import { SKETCH_CROWD, SKETCH_PLAYERS, SketchGame, sketchSession } from './sketch.ts'
import { loadExtensions } from '../../server/extensions.ts'

const NOW = 1_800_000_000_000

type Cast = State['players']
export type ReviewKit = {
  NOW: number
  EIGHT: Cast
  LATE: Cast[number]
  base: () => State
  build: (id: string, label: string, state: State, presentation: ReviewScenario['presentation']) => ReviewScenario
  at: (overrides?: Partial<ReviewScenario['presentation']>) => ReviewScenario['presentation']
  withStakes: (session: MinigameState) => MinigameState
  withPhones: (scenario: ReviewScenario, labels: Record<string, string>, frames?: Record<string, MinigameFrame>) => ReviewScenario
}
export type ExtensionReview = (kit: ReviewKit) => ReviewScenario[]

const extensionReviews = await loadExtensions<ExtensionReview>('review.ts')

function project(state: State, role: Conn['role'], playerId?: string): State {
  const hub = new Hub(structuredClone(state))
  return hub.viewFor({ id: `${role}:${playerId ?? 'room'}`, role, playerId, send: () => {} })
}

export function makeReviewScenarios(): ReviewScenario[] {
  const base = () => {
    const state = newState()
    state.players = [
      { id: 'ada', name: 'Ada', hue: 7, connected: true },
      { id: 'bo', name: 'Bo', hue: 9, connected: true },
      { id: 'cy', name: 'Cy', hue: 8, connected: true },
    ]
    state.scores = { ada: 600, bo: 400, cy: 200 }
    return state
  }
  const question = (phase: State['round']['phase'] = 'ARMED') => {
    const state = base()
    state.readingActive = true
    state.reading = {
      pack: 'review.txt', qIndex: 2, qTotal: 10, fragIndex: 1, fragTotal: 3, paused: false,
    }
    state.round = {
      questionId: 'review-question',
      attemptId: `review-${phase.toLowerCase()}`,
      value: 400,
      phase,
      armedAt: NOW - 1_000,
      order: [],
      total: 0,
      lockedOut: [],
      fragments: ['This question has begun'],
      whole: 'This question has begun and still has words left to reveal.',
    }
    return state
  }
  const build = (
    id: string,
    label: string,
    state: State,
    presentation: ReviewScenario['presentation'],
  ): ReviewScenario => ({
    id,
    label,
    board: project(state, 'board'),
    phones: state.players.map((player) => ({
      playerId: player.id,
      label: player.name,
      state: project(state, 'player', player.id),
      pressed: state.round.order.some((entry) => entry.playerId === player.id),
    })),
    presentation,
  })
  const at = (overrides: Partial<ReviewScenario['presentation']> = {}) => ({
    now: NOW, open: false, settled: true, retired: false, ...overrides,
  })

  const welcome = base()
  welcome.scores = { ada: 0, bo: 0, cy: 0 }
  const empty = base()
  empty.players = []
  empty.scores = {}

  const waiting = base()
  const setlistBlocks = [
    { game: 'trivia', options: {}, count: 3 },
    { game: 'quizbowl', options: { powerAfterFragment: 2 }, count: 2 },
  ]
  const setlistTrivia = structuredClone(waiting)
  setlistTrivia.setlist = { blocks: setlistBlocks, at: 0, done: 1 }

  const delay = question()
  delay.round.armedAt = NOW + 200

  const open = question()

  const shownReading = question()
  shownReading.round.kind = 'shown'
  shownReading.round.value = 200
  shownReading.round.fragments = ['What country is home to the city of Timbuktu?']
  shownReading.round.whole = shownReading.round.fragments[0]

  const quizbowlReading = question()
  quizbowlReading.game = {
    id: 'quizbowl',
    options: { powerAfterFragment: 2, powerBonus: 50, neg: 0, bouncebacks: true, itemsEnabled: false },
    moduleState: {},
  }
  quizbowlReading.round.value = 100
  quizbowlReading.round.fragments = [
    'This thing has a version supposedly named for Queen Margherita on a visit to Naples.',
  ]
  quizbowlReading.round.whole = [
    quizbowlReading.round.fragments[0],
    'Chicago and New York still argue over how thick it should be.',
    'Name this dish of baked dough, tomato sauce and cheese, often sold by the slice.',
  ].join(' ')
  const setlistQuizbowl = structuredClone(quizbowlReading)
  setlistQuizbowl.setlist = { blocks: setlistBlocks, at: 1, done: 0 }

  const collecting = question('COLLECTING')
  collecting.round.order = [
    { playerId: 'ada', name: 'Ada', at: NOW - 300, deltaMs: 0 },
    { playerId: 'bo', name: 'Bo', at: NOW - 180, deltaMs: 120 },
  ]
  collecting.round.total = 2

  const answering = question('LOCKED')
  answering.round.order = [{ playerId: 'ada', name: 'Ada', at: NOW - 300, deltaMs: 0 }]
  answering.round.total = 1
  answering.round.judge = { until: NOW + 7_000 }

  const correct = structuredClone(answering)
  delete correct.round.judge
  correct.round.spoken = { name: 'Ada', transcript: 'the Pacific Ocean', hit: true }
  correct.round.award = { name: 'Ada', playerId: 'ada', points: 400 }
  correct.round.answer = 'Pacific Ocean'
  correct.scores.ada += 400
  correct.round.phase = 'IDLE'

  const wrong = structuredClone(answering)
  delete wrong.round.judge
  wrong.round.order = []
  wrong.round.total = 1
  wrong.round.lockedOut = ['ada']
  wrong.round.held = true
  wrong.round.spoken = { name: 'Ada', transcript: 'the Atlantic Ocean', hit: false }
  wrong.round.award = { name: 'Ada', playerId: 'ada', points: -100, penalty: true }
  wrong.round.answer = 'Pacific Ocean'
  wrong.scores.ada -= 100

  const rebound = structuredClone(wrong)
  rebound.round.phase = 'ARMED'
  rebound.round.attemptId = 'review-rebound'
  rebound.round.armedAt = NOW - 100
  delete rebound.round.held

  const asTeams = (state: State) => {
    state.grouping = 'teams'
    state.teams = [{ id: 'red', name: 'Red', color: 'var(--id-2)' }, { id: 'blue', name: 'Blue', color: 'var(--id-3)' }]
    for (const p of state.players) p.teamId = p.id === 'bo' ? 'blue' : 'red'
    state.scores = { red: 600, blue: 400 }
    if (state.round.lockedOut.length) state.round.lockedOut = ['red']
    return state
  }
  const teamsMiss = asTeams(structuredClone(wrong))
  const teamsLockout = asTeams(structuredClone(rebound))

  const newLeader = structuredClone(correct)
  newLeader.round.order = [{ playerId: 'bo', name: 'Bo', at: NOW - 300, deltaMs: 0 }]
  newLeader.round.spoken = { name: 'Bo', transcript: 'the Pacific Ocean', hit: true }
  newLeader.round.award = { name: 'Bo', playerId: 'bo', points: 400 }
  newLeader.scores = { ada: 600, bo: 800, cy: 200 }
  newLeader.night = {
    facts: [
      { kind: 'verdict', at: NOW - 60_000, questionId: 'review-earlier', playerId: 'ada', key: 'ada', name: 'Ada', points: 400, hit: true, source: 'buzz' },
      { kind: 'standings', at: NOW - 60_000, questionId: 'review-earlier', order: [{ key: 'ada', score: 600 }, { key: 'bo', score: 400 }, { key: 'cy', score: 200 }] },
      { kind: 'verdict', at: NOW - 1_000, questionId: 'review-question', playerId: 'bo', key: 'bo', name: 'Bo', points: 400, hit: true, source: 'buzz' },
      { kind: 'standings', at: NOW - 1_000, questionId: 'review-question', order: [{ key: 'bo', score: 800 }, { key: 'ada', score: 600 }, { key: 'cy', score: 200 }] },
    ],
  }

  const deadArmed = base()
  deadArmed.round = {
    questionId: 'review-dead', attemptId: 'review-dead', value: 400, phase: 'IDLE',
    armedAt: NOW - 20_000, order: [], total: 0, lockedOut: [],
  }
  const deadAnswer = 'The Treaty of Westphalia, 1648'
  const deadArmedAnswer = structuredClone(deadArmed)
  deadArmedAnswer.round.answer = deadAnswer
  const deadRead = question('IDLE')
  deadRead.round.whole = 'Which peace ended the Thirty Years War?'
  deadRead.round.fragments = ['Which peace ended', 'the Thirty Years War?']
  const deadReadAnswer = structuredClone(deadRead)
  deadReadAnswer.round.answer = deadAnswer

  const frozen = question()
  frozen.effects = [{ kind: 'frozen', playerId: 'ada', attemptId: frozen.round.attemptId }]

  const faceoff = base()
  faceoff.duel = {
    rule: 'vote',
    pool: [
      { playerId: 'ada', votes: ['cy'], in: false },
      { playerId: 'bo', votes: [], in: false },
    ],
    missed: [],
    seated: ['ada', 'bo'],
  }

  const duel = base()
  duel.duel = {
    rule: 'vote',
    pool: [
      { playerId: 'ada', votes: ['bo', 'cy'], in: false },
      { playerId: 'bo', votes: ['ada'], in: false },
      { playerId: 'cy', votes: [], in: false },
    ],
    missed: [],
  }

  const room = () => {
    const state = base()
    state.players = [
      { id: 'rick', name: 'Rick', hue: 3, connected: true },
      { id: 'ada', name: 'Ada', hue: 7, connected: true },
      { id: 'sam', name: 'Sam', hue: 6, connected: true },
      { id: 'bo', name: 'Bo', hue: 9, connected: true },
      { id: 'cy', name: 'Cy', hue: 8, connected: true },
      { id: 'dee', name: 'Dee', hue: 10, connected: true },
      { id: 'evelyn', name: 'Evelyn', hue: 1, connected: true },
    ]
    state.scores = { rick: 0, ada: 400, sam: 0, bo: 0, cy: 0, dee: 0, evelyn: 0 }
    state.round.value = 400
    return state
  }
  const opening = (rule: string) => {
    const state = room()
    state.duel = { rule, pool: [], missed: [] }
    return state
  }
  const six = room()
  for (const [name, hue] of [['Finn', 5], ['Gus', 2], ['Hana', 4], ['Ivo', 7], ['Jo', 9]] as const) {
    six.players.push({ id: name.toLowerCase(), name, hue, connected: true })
    six.scores[name.toLowerCase()] = 0
  }
  six.duel = {
    rule: 'vote',
    pool: [
      { playerId: 'ada', votes: ['rick', 'bo', 'finn', 'gus'], in: false },
      { playerId: 'sam', votes: ['ada', 'cy', 'hana'], in: false },
      { playerId: 'bo', votes: ['dee', 'ivo'], in: false },
      { playerId: 'cy', votes: ['jo'], in: false },
      { playerId: 'dee', votes: ['evelyn'], in: false },
      { playerId: 'evelyn', votes: ['sam'], in: false },
    ],
    missed: [],
  }
  const volunteering = opening('volunteer-backoff')
  volunteering.duel!.pool = ['rick', 'ada', 'bo'].map((playerId) => ({ playerId, votes: [], in: true }))
  const drawing = opening('volunteer-random')
  drawing.duel!.pool = structuredClone(volunteering.duel!.pool)
  const volunteerIn = opening('volunteer-backoff')
  volunteerIn.duel!.pool = ['rick', 'ada'].map((playerId) => ({ playerId, votes: [], in: true }))
  const seated = room()
  seated.duel = { rule: 'vote', pool: [], missed: [], seated: ['rick', 'ada'] }
  const duelQuestion = (phase: State['round']['phase']) => {
    const state = structuredClone(seated)
    state.round = {
      questionId: 'review-duel', attemptId: `review-duel-${phase.toLowerCase()}`, value: 400, phase,
      armedAt: NOW - 1_000, order: [], total: 0, lockedOut: [], buzzable: ['rick', 'ada'],
    }
    return state
  }
  const duelOpen = duelQuestion('ARMED')
  const duelAnswering = duelQuestion('LOCKED')
  duelAnswering.round.order = [{ playerId: 'ada', name: 'Ada', at: NOW - 300, deltaMs: 0 }]
  duelAnswering.round.total = 1
  const duelMiss = duelQuestion('ARMED')
  duelMiss.duel!.missed = ['ada']
  duelMiss.round.buzzable = ['rick']
  duelMiss.round.lockedOut = ['ada']
  duelMiss.round.attemptId = 'review-duel-rebound'
  duelMiss.round.award = { name: 'Ada', points: -200, penalty: true }
  duelMiss.scores.ada -= 200
  const duelWin = structuredClone(duelMiss)
  duelWin.round.phase = 'IDLE'
  duelWin.round.lockedOut = []
  duelWin.round.order = [{ playerId: 'rick', name: 'Rick', at: NOW - 300, deltaMs: 0 }]
  duelWin.round.award = { name: 'Rick', points: 400 }
  duelWin.round.answer = 'Jupiter'
  duelWin.scores.rick += 400
  const duelBoth = structuredClone(duelMiss)
  duelBoth.duel!.missed = ['ada', 'rick']
  duelBoth.round.buzzable = []
  duelBoth.round.lockedOut = ['ada', 'rick']
  duelBoth.round.award = { name: 'Rick', points: -200, penalty: true }
  duelBoth.scores.rick -= 200
  const duelDead = structuredClone(duelMiss)
  duelDead.round.phase = 'IDLE'
  duelDead.round.lockedOut = []
  const duelAfterDead = opening('vote')
  duelAfterDead.round = { ...structuredClone(duelMiss.round), phase: 'IDLE', lockedOut: [], answer: 'Jupiter' }
  delete duelAfterDead.round.buzzable
  const duelBothAnswer = structuredClone(duelBoth)
  duelBothAnswer.round.answer = 'Jupiter'
  const duelTeams = structuredClone(seated)
  duelTeams.grouping = 'teams'
  duelTeams.teams = [{ id: 'red', name: 'Red', color: 'var(--id-2)' }, { id: 'blue', name: 'Blue', color: 'var(--id-3)' }]
  for (const p of duelTeams.players) p.teamId = ['rick', 'bo', 'cy', 'dee'].includes(p.id) ? 'red' : 'blue'
  duelTeams.scores = { red: 0, blue: 400 }
  const teamsVoting = structuredClone(duelTeams)
  delete teamsVoting.duel!.seated
  teamsVoting.duel!.pool = [
    { playerId: 'bo', votes: ['rick', 'cy'], in: false },
    { playerId: 'rick', votes: ['dee'], in: false },
    { playerId: 'ada', votes: ['sam'], in: false },
  ]
  const two = (scenario: ReviewScenario): ReviewScenario => ({
    ...scenario,
    phones: scenario.phones.filter((phone) => phone.playerId === 'rick' || phone.playerId === 'sam'),
  })

  const spent = base()
  spent.setlist = {
    blocks: [{ game: 'trivia', options: {}, count: 3 }],
    at: 1,
    done: 0,
  }
  const third = base()
  third.setlist = { ...spent.setlist, spentAt: NOW - FINALE_SCHEDULE.build - 500 }
  const second = base()
  second.setlist = { ...spent.setlist, spentAt: NOW - FINALE_SCHEDULE.build - FINALE_SCHEDULE.third - 500 }

  const choiceNext = base()
  choiceNext.players.push({ id: 'di', name: 'Di', hue: nextHue(choiceNext.players.map((p) => p.hue)), connected: true })
  choiceNext.scores.di = 0
  choiceNext.round.played = true
  choiceNext.round.value = 400
  choiceNext.round.nextKind = 'choice'

  const choiceListening = question()
  choiceListening.players.push({ id: 'di', name: 'Di', hue: nextHue(choiceListening.players.map((p) => p.hue)), connected: true })
  choiceListening.scores.di = 0
  choiceListening.round.kind = 'choice'
  choiceListening.round.choiceCount = 4
  choiceListening.round.fragments = ['Which planet has the most known moons?']
  choiceListening.round.whole = 'Which planet has the most known moons?'

  const picking = question()
  picking.players.push({ id: 'di', name: 'Di', hue: nextHue(picking.players.map((p) => p.hue)), connected: true })
  picking.scores.di = 0
  picking.round.kind = 'choice'
  picking.round.choiceCount = 4
  picking.round.fragments = ['Which planet has the most known moons?']
  picking.round.whole = 'Which planet has the most known moons?'
  picking.round.choices = ['Mars', 'Venus', 'Saturn', 'Jupiter']
  picking.round.window = 0
  picking.round.answers = { ada: 2, cy: 2, bo: 3 }
  picking.round.closesAt = NOW + 12_000

  const closing = structuredClone(picking)
  closing.round.closesAt = NOW + 2_400

  const revealed = structuredClone(picking)
  revealed.round.truth = 2
  revealed.round.paid = { ada: 400, cy: 400 }
  revealed.round.phase = 'IDLE'
  revealed.scores = { ada: 1000, bo: 400, cy: 600, di: 0 }

  const revealedOne = structuredClone(picking)
  revealedOne.round.answers = { ada: 2, bo: 3, cy: 0 }
  revealedOne.round.truth = 2
  revealedOne.round.paid = { ada: 400 }
  revealedOne.round.phase = 'IDLE'
  revealedOne.scores = { ada: 1000, bo: 400, cy: 200, di: 0 }

  const revealedSeven = structuredClone(picking)
  for (const [id, name] of [['ed', 'Ed'], ['fen', 'Fen'], ['gus', 'Gus']]) {
    revealedSeven.players.push({ id, name, hue: nextHue(revealedSeven.players.map((p) => p.hue)), connected: true })
  }
  revealedSeven.round.answers = Object.fromEntries(revealedSeven.players.map((p) => [p.id, 2]))
  revealedSeven.round.truth = 2
  revealedSeven.round.paid = Object.fromEntries(revealedSeven.players.map((p) => [p.id, 400]))
  revealedSeven.round.phase = 'IDLE'
  revealedSeven.scores = Object.fromEntries(revealedSeven.players.map((p) => [p.id, (picking.scores[p.id] ?? 0) + 400]))

  const revealedNobody = structuredClone(picking)
  revealedNobody.round.fragments = ['Which of these elements is a noble gas?']
  revealedNobody.round.whole = 'Which of these elements is a noble gas?'
  revealedNobody.round.choices = ['Nitrogen', 'Chlorine', 'Krypton, the hidden one from the right-hand column', 'Oxygen']
  revealedNobody.round.window = 0
  revealedNobody.round.answers = { ada: 0, bo: 0, cy: 1 }
  revealedNobody.round.truth = 2
  revealedNobody.round.paid = {}
  revealedNobody.round.phase = 'IDLE'

  const closestListening = question()
  for (const [id, name] of [['di', 'Di'], ['ed', 'Ed'], ['fen', 'Fen'], ['gus', 'Gus']]) {
    closestListening.players.push({ id, name, hue: nextHue(closestListening.players.map((p) => p.hue)), connected: true })
    closestListening.scores[id] = 0
  }
  closestListening.round.kind = 'closest'
  closestListening.round.fragments = ['How many steps are in the Eiffel Tower to the top?']
  closestListening.round.whole = 'How many steps are in the Eiffel Tower to the top?'

  const guessing = question()
  for (const [id, name] of [['di', 'Di'], ['ed', 'Ed'], ['fen', 'Fen'], ['gus', 'Gus']]) {
    guessing.players.push({ id, name, hue: nextHue(guessing.players.map((p) => p.hue)), connected: true })
    guessing.scores[id] = 0
  }
  guessing.round.kind = 'closest'
  guessing.round.fragments = ['How many steps are in the Eiffel Tower to the top?']
  guessing.round.whole = 'How many steps are in the Eiffel Tower to the top?'
  Object.assign(guessing.round, { window: 0, unit: 'steps', closesAt: NOW + 12_000 })
  guessing.round.answers = { ada: 1700, cy: 1500, bo: 1200, di: 1720 }

  const lined = structuredClone(guessing)
  lined.round.answers = { ada: 1700, cy: 1500, bo: 1200, di: 1720, ed: 1650, fen: 900, gus: 25000 }
  lined.round.truth = 1665
  lined.round.paid = { ed: 200, ada: 100 }
  lined.round.nearest = 15
  lined.round.guessed = 7
  lined.round.phase = 'IDLE'
  lined.scores = { ...lined.scores, ed: 200, ada: 100 }

  const tied = question()
  const CROWD: [string, string, number][] = [
    ['ada', 'Ada', 88], ['bo', 'Bo', 88], ['cy', 'Cy', 88], ['di', 'Di', 52], ['ed', 'Ed', 76], ['fen', 'Fen', 80],
    ['gus', 'Gus', 85], ['hal', 'Hal', 90], ['ivy', 'Ivy', 96], ['jo', 'Jo', 100], ['kit', 'Kit', 120], ['lu', 'Lu', 300],
  ]
  tied.players = CROWD.map(([id, name], i) => ({ id, name, hue: HUE_ORDER[i % HUE_ORDER.length], connected: true }))
  tied.round.kind = 'closest'
  tied.round.fragments = ['How many keys are on a standard piano?']
  tied.round.whole = 'How many keys are on a standard piano?'
  Object.assign(tied.round, { window: 0, unit: 'keys', closesAt: NOW - 1 })
  tied.round.answers = Object.fromEntries(CROWD.map(([id, , g]) => [id, g]))
  tied.round.truth = 88
  tied.round.paid = closestAwards(tied.round.answers, 88, tied.round.value)
  tied.round.nearest = 0
  tied.round.guessed = CROWD.length
  tied.round.phase = 'IDLE'
  tied.scores = Object.fromEntries(CROWD.map(([id]) => [id, tied.round.paid?.[id] ?? 0]))

  const climbListening = question()
  for (const [id, name] of [['di', 'Di'], ['ed', 'Ed'], ['fen', 'Fen']]) {
    climbListening.players.push({ id, name, hue: nextHue(climbListening.players.map((p) => p.hue)), connected: true })
    climbListening.scores[id] = 0
  }
  climbListening.round.kind = 'landslide'
  climbListening.round.fragments = [LANDSLIDE_INTRO]
  climbListening.round.whole = LANDSLIDE_INTRO
  const climbRoom = climbListening.players.map((p) => p.id)

  const climbLooking = structuredClone(climbListening)
  const climbSides = { ada: 0, bo: 1, cy: 0, di: 1, ed: 0, fen: 1 }
  Object.assign(climbLooking.round, { window: 5, answers: climbSides, closesAt: NOW + 6000 })
  climbLooking.round.climb = {
    ...nextStatement(undefined, { text: 'Cleopatra lived closer to the Moon landing than to the building of the Great Pyramid', no: 6, total: 10 }, climbRoom, NOW - 2000),
    ledges: { ada: 5, bo: 3, cy: 4, di: 2, ed: 1, fen: 0 }, from: { ada: 5, bo: 3, cy: 4, di: 2, ed: 1, fen: 0 }, knocks: { bo: 1, di: 1, ed: 2 },
  }

  const climbWarning = structuredClone(climbLooking)
  climbWarning.round.closesAt = NOW + 2600

  const climbCalled = structuredClone(climbLooking)
  climbCalled.round.closesAt = NOW - 3600
  climbCalled.round.climb = dropRocks(climbLooking.round.climb!, climbSides, climbRoom, 0, NOW - 3600)

  const climbOver = structuredClone(climbCalled)
  Object.assign(climbOver.round, { truth: 0, phase: 'IDLE', settledAt: NOW - LANDSLIDE_MS.sweep - 1000 })
  climbOver.round.climb = { ...climbCalled.round.climb!, left: 0, ledges: { ...climbCalled.round.climb!.ledges, cy: 6 }, waves: { ada: 75, cy: 50 } }
  climbOver.round.paid = climbPays(climbOver.round.climb)
  climbOver.scores = { ...climbOver.scores, ...climbOver.round.paid }

  const climbLost = structuredClone(climbOver)
  climbLost.round.climb = { ...climbOver.round.climb, ledges: climbLooking.round.climb!.ledges, waves: {} }
  climbLost.round.paid = climbPays(climbLost.round.climb!)
  climbLost.scores = { ...climbListening.scores, ...climbLost.round.paid }

  const orderItems = ['Sliced bread', 'Nintendo', 'Chocolate chip cookies', 'Betty White']
  const orderFacts = ['1928', '1889', '1938', '1922']
  const orderTruth = encodeOrder([3, 1, 4, 2])
  const orderListening = question()
  for (const [id, name] of [['di', 'Di'], ['ed', 'Ed'], ['fen', 'Fen']]) {
    orderListening.players.push({ id, name, hue: nextHue(orderListening.players.map((p) => p.hue)), connected: true })
    orderListening.scores[id] = 0
  }
  orderListening.round.kind = 'order'
  orderListening.round.value = 200
  orderListening.round.fragments = ['Oldest first']
  orderListening.round.whole = 'Oldest first'

  const orderOrdering = structuredClone(orderListening)
  orderOrdering.round.window = 0
  orderOrdering.round.ordering = { items: orderItems }
  orderOrdering.round.closesAt = NOW + 16_000
  orderOrdering.round.answers = { ada: orderTruth, bo: encodeOrder([3, 2, 4, 1]) }

  const orderAnswersPerfect = {
    ada: orderTruth,
    bo: encodeOrder([3, 2, 4, 1]),
    cy: orderTruth,
    di: encodeOrder([3, 4, 2, 1]),
    ed: encodeOrder([4, 2, 3, 1]),
    fen: encodeOrder([3, 1, 4, 0]),
  }
  const orderRevealTurn1 = structuredClone(orderOrdering)
  orderRevealTurn1.round.answers = orderAnswersPerfect
  orderRevealTurn1.round.truth = orderTruth
  orderRevealTurn1.round.paid = orderPays(orderAnswersPerfect, orderTruth, 200)
  orderRevealTurn1.round.ordering = { items: orderItems, facts: orderFacts, steps: orderRevealSteps(orderTruth, orderAnswersPerfect) }
  orderRevealTurn1.round.settledAt = NOW - 1_100
  orderRevealTurn1.round.phase = 'IDLE'

  const orderRevealPerfect = structuredClone(orderRevealTurn1)
  orderRevealPerfect.round.settledAt = NOW - 10_000
  orderRevealPerfect.scores = Object.fromEntries(orderRevealPerfect.players.map((p) => [p.id, (orderRevealPerfect.scores[p.id] ?? 0) + (orderRevealPerfect.round.paid?.[p.id] ?? 0)]))

  const orderAnswersPartial = {
    ada: encodeOrder([3, 2, 4, 1]),
    bo: encodeOrder([3, 4, 1, 2]),
    cy: encodeOrder([1, 2, 3, 4]),
    di: encodeOrder([0, 1, 0, 2]),
  }
  const orderRevealPartial = structuredClone(orderOrdering)
  orderRevealPartial.round.answers = orderAnswersPartial
  orderRevealPartial.round.truth = orderTruth
  orderRevealPartial.round.paid = orderPays(orderAnswersPartial, orderTruth, 200)
  orderRevealPartial.round.ordering = { items: orderItems, facts: orderFacts, steps: orderRevealSteps(orderTruth, orderAnswersPartial) }
  orderRevealPartial.round.settledAt = NOW - 10_000
  orderRevealPartial.round.phase = 'IDLE'
  orderRevealPartial.scores = Object.fromEntries(orderRevealPartial.players.map((p) => [p.id, (orderRevealPartial.scores[p.id] ?? 0) + (orderRevealPartial.round.paid?.[p.id] ?? 0)]))

  const orderRevealNone = structuredClone(orderOrdering)
  orderRevealNone.round.answers = { ada: encodeOrder([1, 2, 3, 4]), bo: encodeOrder([2, 3, 1, 4]) }
  orderRevealNone.round.truth = orderTruth
  orderRevealNone.round.paid = {}
  orderRevealNone.round.ordering = { items: orderItems, facts: orderFacts, steps: orderRevealSteps(orderTruth, orderRevealNone.round.answers) }
  orderRevealNone.round.settledAt = NOW - 10_000
  orderRevealNone.round.phase = 'IDLE'

  const orderCrowd = structuredClone(orderRevealPerfect)
  for (const [id, name] of [['gus', 'Gus'], ['hana', 'Hana'], ['ivo', 'Maximiliana'], ['jo', 'Jo']]) {
    orderCrowd.players.push({ id, name, hue: nextHue(orderCrowd.players.map((p) => p.hue)), connected: true })
    orderCrowd.scores[id] = 200
  }
  const orderCrowdAnswers = {
    ...orderAnswersPerfect,
    gus: orderTruth,
    hana: encodeOrder([3, 2, 4, 1]),
    ivo: encodeOrder([3, 1, 2, 4]),
    jo: orderTruth,
  }
  orderCrowd.round.answers = orderCrowdAnswers
  orderCrowd.round.paid = orderPays(orderCrowdAnswers, orderTruth, 200)
  orderCrowd.round.ordering = { items: orderItems, facts: orderFacts, steps: orderRevealSteps(orderTruth, orderCrowdAnswers) }

  const nameListening = question()
  nameListening.round.kind = 'name'
  nameListening.round.value = 200
  nameListening.round.choiceCount = 50
  nameListening.round.fragments = ['Name a US state.']
  nameListening.round.whole = 'Name a US state.'

  const usClaimed: NamedClaim[] = [
    { item: 'California', by: 'cy' },
    { item: 'Texas', by: 'ada' },
    { item: 'New York', by: 'bo' },
    { item: 'Florida', by: 'ada' },
    { item: 'Ohio', by: 'cy' },
    { item: 'Maine', by: 'bo' },
    { item: 'Alaska', by: 'ada' },
    { item: 'Hawaii', by: 'cy' },
    { item: 'Oregon', by: 'bo' },
    { item: 'Nevada', by: 'ada' },
    { item: 'Utah', by: 'cy' },
    { item: 'Colorado', by: 'ada' },
    { item: 'Arizona', by: 'bo' },
    { item: 'Georgia', by: 'cy' },
    { item: 'Virginia', by: 'ada' },
    { item: 'Michigan', by: 'bo' },
    { item: 'Illinois', by: 'cy' },
    { item: 'Washington', by: 'ada' },
    { item: 'Montana', by: 'bo' },
    { item: 'Idaho', by: 'cy' },
    { item: 'Vermont', by: 'ada' },
    { item: 'Kansas', by: 'bo' },
  ]
  const nameNaming = structuredClone(nameListening)
  Object.assign(nameNaming.round, {
    window: 0,
    closesAt: NOW + 24_000,
    named: { total: 50, claims: usClaimed },
    answers: { ada: 8, bo: 7, cy: 7 },
  })
  const nameNamingScenario = build('name-naming', 'Not said yet, mid-race with bubble and taken phones', nameNaming, at({ open: true }))
  nameNamingScenario.phones[0]!.namePreview = { text: 'mas', offer: 'Massachusetts' }
  nameNamingScenario.phones[1]!.namePreview = { text: 'cal', taken: { item: 'California', by: 'cy' } }

  const usRest: NamedClaim[] = [
    ...usClaimed,
    { item: 'Massachusetts', by: 'ada' },
    { item: 'Pennsylvania', by: 'bo' },
    { item: 'North Carolina', by: 'cy' },
    { item: 'South Carolina', by: 'ada' },
    { item: 'New Jersey', by: 'bo' },
    { item: 'New Mexico', by: 'cy' },
    { item: 'New Hampshire', by: 'ada' },
    { item: 'Connecticut', by: 'bo' },
    { item: 'Rhode Island', by: 'cy' },
    { item: 'Delaware', by: 'ada' },
    { item: 'Maryland', by: 'bo' },
    { item: 'Minnesota', by: 'cy' },
    { item: 'Wisconsin', by: 'ada' },
    { item: 'Iowa', by: 'bo' },
    { item: 'Missouri', by: 'cy' },
    { item: 'Indiana', by: 'ada' },
    { item: 'Kentucky', by: 'bo' },
    { item: 'Tennessee', by: 'cy' },
    { item: 'Alabama', by: 'ada' },
    { item: 'Louisiana', by: 'bo' },
    { item: 'Oklahoma', by: 'cy' },
    { item: 'Nebraska', by: 'ada' },
  ]
  const usMissed = ['Arkansas', 'Mississippi', 'North Dakota', 'South Dakota', 'West Virginia', 'Wyoming']
  const nameReveal = structuredClone(nameListening)
  Object.assign(nameReveal.round, {
    window: 0,
    phase: 'IDLE' as const,
    truth: usRest.length,
    settledAt: NOW - 5000,
    named: { total: 50, claims: usRest, missed: usMissed },
    paid: namePays(usRest, 200),
  })
  for (const [id, pts] of Object.entries(nameReveal.round.paid!)) nameReveal.scores[id] = (nameReveal.scores[id] ?? 0) + pts

  const nameCrowd = structuredClone(nameListening)
  for (const [id, name] of [['di', 'Di'], ['ed', 'Ed'], ['fen', 'Fen'], ['gus', 'Gus'], ['hal', 'Hal']]) {
    nameCrowd.players.push({ id, name, hue: nextHue(nameCrowd.players.map((p) => p.hue)), connected: true })
    nameCrowd.scores[id] = 200
  }
  const crowdIds = nameCrowd.players.map((p) => p.id)
  const africaItems = [
    'Algeria', 'Angola', 'Benin', 'Botswana', 'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cameroon',
    'Central African Republic', 'Chad', 'Comoros', "Côte d'Ivoire", 'DR Congo',
    'Djibouti', 'Egypt', 'Equatorial Guinea', 'Eritrea', 'Eswatini', 'Ethiopia', 'Gabon', 'Gambia',
    'Ghana', 'Guinea', 'Guinea-Bissau', 'Kenya', 'Lesotho', 'Liberia', 'Libya', 'Madagascar', 'Malawi',
    'Mali', 'Mauritania', 'Mauritius', 'Morocco', 'Mozambique', 'Namibia', 'Niger', 'Nigeria',
    'Republic of the Congo', 'Rwanda', 'São Tomé and Príncipe', 'Senegal', 'Seychelles', 'Sierra Leone',
  ]
  const africaMissed = ['Somalia', 'South Africa', 'South Sudan', 'Sudan', 'Tanzania', 'Togo', 'Tunisia', 'Uganda', 'Zambia', 'Zimbabwe']
  const africaClaims: NamedClaim[] = africaItems.map((item, i) => ({ item, by: crowdIds[i % crowdIds.length]! }))
  nameCrowd.round.fragments = ['Name a country in Africa.']
  nameCrowd.round.whole = 'Name a country in Africa.'
  Object.assign(nameCrowd.round, {
    window: 0,
    phase: 'IDLE' as const,
    truth: africaClaims.length,
    settledAt: NOW - 5000,
    choiceCount: 54,
    named: { total: 54, claims: africaClaims, missed: africaMissed },
    paid: namePays(africaClaims, 200),
  })

  const linkEarly = question()
  for (const [id, name] of [['di', 'Di'], ['ed', 'Ed'], ['fen', 'Fen']]) {
    linkEarly.players.push({ id, name, hue: nextHue(linkEarly.players.map((p) => p.hue)), connected: true })
    linkEarly.scores[id] = 200
  }
  linkEarly.round.kind = 'link'
  linkEarly.round.value = 200
  linkEarly.round.window = 0
  linkEarly.round.closesAt = NOW + 28_000
  linkEarly.round.link = openLink(['Crow', 'Eagles'], NOW - 6000, NOW + 6000)
  Object.assign(linkEarly.round, recordLinkLock(linkEarly.round, 'bo', 'birds', NOW - 2000))

  const linkHold = structuredClone(linkEarly)
  linkHold.round.closesAt = NOW + 16_000
  linkHold.round.link = turnLink(linkHold.round.link!, ['Crow', 'Eagles', 'Swift'], NOW - 6400, NOW + 600)
  Object.assign(linkHold.round, recordLinkLock(linkHold.round, 'di', 'musicians', NOW - 2500))

  const linkReveal = structuredClone(linkHold)
  linkReveal.round.link = turnLink(linkReveal.round.link!, ['Crow', 'Eagles', 'Swift', 'Queen', 'Prince'], NOW - 4000)
  Object.assign(linkReveal.round, recordLinkLock(linkReveal.round, 'cy', 'singers', NOW - 3500))
  Object.assign(linkReveal.round, recordLinkLock(linkReveal.round, 'ed', 'royalty', NOW - 3000))
  const linkAccepted = ['Music acts', 'musicians', 'singers', 'bands', 'artists']
  Object.assign(linkReveal.round, {
    truth: 1,
    phase: 'IDLE',
    settledAt: NOW - 4000,
    paid: linkPays(linkReveal.round.link!, 200, linkAccepted),
    ...settleLinkFacts(linkReveal.round.link!, linkAccepted, 'Music acts'),
  })
  for (const [id, pts] of Object.entries(linkReveal.round.paid ?? {})) linkReveal.scores[id] = (linkReveal.scores[id] ?? 0) + pts

  const linkCrowd = structuredClone(linkReveal)
  for (const [id, name] of [['gus', 'Gus'], ['hal', 'Hal']]) {
    linkCrowd.players.push({ id, name, hue: nextHue(linkCrowd.players.map((p) => p.hue)), connected: true })
    linkCrowd.scores[id] = 0
  }
  linkCrowd.round.link = {
    ...linkReveal.round.link!,
    locks: {
      ada: { shown: 2, at: NOW - 9000, text: 'birds' },
      bo: { shown: 2, at: NOW - 8800, text: 'birds' },
      cy: { shown: 2, at: NOW - 8500, text: 'music acts' },
      di: { shown: 2, at: NOW - 8200, text: 'eagles' },
      ed: { shown: 3, at: NOW - 6000, text: 'singers' },
      fen: { shown: 4, at: NOW - 4500, text: 'bands' },
      gus: { shown: 5, at: NOW - 2000, text: 'royalty' },
      hal: { shown: 5, at: NOW - 1500, text: 'musicians' },
    },
  }
  Object.assign(linkCrowd.round, {
    paid: linkPays(linkCrowd.round.link, 200, linkAccepted),
    ...settleLinkFacts(linkCrowd.round.link, linkAccepted, 'Music acts'),
  })

  const pinTruth = encodePin(16.7666, -3.0026)
  const pinListening = question()
  for (const [id, name] of [['di', 'Di'], ['ed', 'Ed'], ['fen', 'Fen']]) {
    pinListening.players.push({ id, name, hue: nextHue(pinListening.players.map((p) => p.hue)), connected: true })
    pinListening.scores[id] = 0
  }
  pinListening.round.kind = 'pin'
  pinListening.round.value = 200
  pinListening.round.fragments = ['Where is Timbuktu?']
  pinListening.round.whole = 'Where is Timbuktu?'

  const pinPinning = structuredClone(pinListening)
  pinPinning.round.window = 0
  pinPinning.round.closesAt = NOW + 18_000
  pinPinning.round.answers = { ada: encodePin(17.4, -2.5), bo: encodePin(-25.3, 131.0) }

  const pinSkylineSvg = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 420" width="800" height="420"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d2b44"/><stop offset="1" stop-color="#c97d4b"/></linearGradient></defs><rect width="800" height="420" fill="url(#g)"/><path d="M0 320 H800 V420 H0 Z" fill="#13161f"/><path d="M90 320 V220 H130 V320 M160 320 V175 H215 V320 M240 320 V240 H285 V320 M370 320 L392 92 L408 92 L430 320 M382 225 H418 M388 165 H412 M470 320 V195 H525 V320 M555 320 V230 H610 V320 M640 320 V185 H690 V320" fill="#181c28"/></svg>')}`
  const pinImage = structuredClone(pinPinning)
  pinImage.round.fragments = ['Where is this skyline?']
  pinImage.round.whole = 'Where is this skyline?'
  pinImage.round.image = pinSkylineSvg

  const pinAnswers = {
    ada: encodePin(17.4, -2.5),
    bo: encodePin(-25.3, 131.0),
    cy: encodePin(12.6, -8.0),
    di: encodePin(15.2, 1.5),
    ed: encodePin(35.6, -5.8),
  }
  const pinRevealWorld = structuredClone(pinPinning)
  pinRevealWorld.round.answers = pinAnswers
  pinRevealWorld.round.truth = pinTruth
  pinRevealWorld.round.pin = { label: 'Timbuktu, Mali' }
  pinRevealWorld.round.paid = pinPays(pinAnswers, pinTruth, 200)
  pinRevealWorld.round.nearest = Math.min(...Object.values(pinAnswers).map((c) => pinDistanceCodes(c, pinTruth)!))
  pinRevealWorld.round.guessed = Object.keys(pinAnswers).length
  pinRevealWorld.round.settledAt = NOW - 1_200
  pinRevealWorld.round.phase = 'IDLE'

  const pinRevealWinners = structuredClone(pinRevealWorld)
  pinRevealWinners.round.settledAt = NOW - 10_000
  pinRevealWinners.scores = Object.fromEntries(pinRevealWinners.players.map((p) => [p.id, (pinRevealWinners.scores[p.id] ?? 0) + (pinRevealWinners.round.paid?.[p.id] ?? 0)]))

  const pinRevealNone = structuredClone(pinPinning)
  pinRevealNone.round.answers = {}
  pinRevealNone.round.truth = pinTruth
  pinRevealNone.round.pin = { label: 'Timbuktu, Mali' }
  pinRevealNone.round.paid = {}
  pinRevealNone.round.guessed = 0
  pinRevealNone.round.settledAt = NOW - 10_000
  pinRevealNone.round.phase = 'IDLE'

  const pinRevealCrowd = structuredClone(pinRevealWinners)
  for (const [id, name] of [['gus', 'Gus'], ['hana', 'Hana']]) {
    pinRevealCrowd.players.push({ id, name, hue: nextHue(pinRevealCrowd.players.map((p) => p.hue)), connected: true })
    pinRevealCrowd.scores[id] = 200
  }
  const pinCrowdAnswers = {
    ...pinAnswers,
    fen: encodePin(18.1, -6.5),
    gus: encodePin(14.5, -1.2),
    hana: encodePin(48.8, 2.3),
  }
  pinRevealCrowd.round.answers = pinCrowdAnswers
  pinRevealCrowd.round.paid = pinPays(pinCrowdAnswers, pinTruth, 200)
  pinRevealCrowd.round.nearest = Math.min(...Object.values(pinCrowdAnswers).map((c) => pinDistanceCodes(c, pinTruth)!))
  pinRevealCrowd.round.guessed = Object.keys(pinCrowdAnswers).length

  const withStakes = (session: MinigameState): MinigameState => {
    const stakes = stakesOf(session.id, session.options)
    return stakes ? { ...session, stakes } : session
  }
  const inkState = (phase: 'ready' | 'playing', names: Record<string, string> = {}, players = INK_PLAYERS) => {
    const state = base()
    state.players = players.map((player) => ({ ...player, name: names[player.id] ?? player.name }))
    state.scores = Object.fromEntries(players.map((player) => [player.id, 0]))
    state.minigame = withStakes(inkSession(phase, players))
    return state
  }
  const ink = (id: string, label: string, reach: (game: InkGame) => void, names?: Record<string, string>, players = INK_PLAYERS): ReviewScenario => {
    const game = new InkGame(players)
    reach(game)
    const state = inkState('playing', names, players)
    return {
      id, label,
      board: project(state, 'board'),
      boardFrame: game.board(),
      phones: state.players.map((player) => ({
        playerId: player.id,
        label: player.name,
        state: project(state, 'player', player.id),
        pressed: false,
        frame: game.phone(player.id),
      })),
      presentation: at(),
    }
  }

  const inkDiscardFull = ink('ink-discard-full', 'Ink with a full discard column', (game) => {
    game.chooseWord().ask()
    game.stroke(game.writer())
  })
  const SLIPS = [
    'What does it smell like?', 'Where would you find one?', 'What colour is it, mostly?',
    'Would it fit in a shoebox?', 'Who uses it every day?', 'What sound does it make when you drop it?',
    'Is it older than your grandparents?', 'What is it made of?', 'How much would one cost?',
  ]
  ;(inkDiscardFull.boardFrame as Extract<MinigameFrame, { id: 'ink'; role: 'board' }>).discard = { sun: SLIPS.slice(0, 8), moon: SLIPS }
  const inkMissHeld = ink('ink-miss-held', 'Ink wrong letter, held for a second', (game) => {
    game.chooseWord()
    game.clueTurn()
    game.clueTurn()
    game.leavePeek()
    game.vote('guess')
    game.spell(2)
    game.missLetter()
  })
  const heldFrame = inkMissHeld.boardFrame as Extract<MinigameFrame, { id: 'ink'; role: 'board' }>
  heldFrame.miss = { ...heldFrame.miss!, at: NOW - 300 }
  const inkDecided = (scenario: ReviewScenario, missAt?: number) => {
    const frame = scenario.boardFrame as Extract<MinigameFrame, { id: 'ink'; role: 'board' }>
    frame.decided = { ...frame.decided!, at: NOW - 300 }
    if (missAt !== undefined) frame.miss = { ...frame.miss!, at: missAt }
    return scenario
  }

  const sketchState = (session: ReturnType<typeof sketchSession>, players = SKETCH_PLAYERS) => {
    const state = base()
    state.players = structuredClone(players)
    state.scores = Object.fromEntries(players.map((player) => [
      player.id, session.results?.find((result) => result.playerId === player.id)?.points ?? 0,
    ]))
    state.minigame = session
    return state
  }
  const sketch = (id: string, label: string, reach: (game: SketchGame) => void, players = SKETCH_PLAYERS): ReviewScenario => {
    const game = new SketchGame(NOW, players)
    reach(game)
    const state = sketchState(sketchSession('playing', undefined, players), players)
    return {
      id, label,
      board: project(state, 'board'),
      boardFrame: game.board(),
      phones: state.players.map((player) => ({
        playerId: player.id,
        label: player.name,
        state: project(state, 'player', player.id),
        pressed: false,
        frame: game.phone(player.id),
      })),
      presentation: at(),
    }
  }
  const SKETCH_LONG = SKETCH_CROWD.slice(0, 7).map((player, i) => ({ ...player, name: ['Maximiliana', 'Bartholomew', 'Christabella', 'Dimitrios', 'Evangeline', 'Fitzgerald', 'Guinevere'][i] }))
  const SKETCH_MAXI = SKETCH_PLAYERS.map((player) => player.id === 'cy' ? { ...player, name: 'Maximiliana' } : player)
  const sketchResults = sketchState(sketchSession('results', [
    { playerId: 'cy', points: 612, shots: 0 },
    { playerId: 'ada', points: 540, shots: 0 },
    { playerId: 'fay', points: 488, shots: 0 },
    { playerId: 'bo', points: 301, shots: 0 },
    { playerId: 'di', points: 220, shots: 0 },
    { playerId: 'eve', points: 95, shots: 0 },
  ]))

  const EIGHT = ['Ada', 'Bo', 'Cy', 'Di', 'Eve', 'Fay', 'Gus', 'Hana'].map((name, i) => ({ id: name.toLowerCase(), name, hue: HUE_ORDER[i], connected: true }))
  const LATE = { id: 'ivo', name: 'Ivo', hue: HUE_ORDER[8], connected: true }
  const matchState = (id: 'bow' | 'bow3d' | 'tank' | 'tug' | 'poker', phase: 'ready' | 'playing' | 'results') => {
    const state = base()
    state.players = [...structuredClone(EIGHT), ...(phase === 'ready' || id === 'poker' ? [] : [LATE])]
    const results = EIGHT.map((p, i) => ({
      playerId: p.id, shots: 0,
      ...(id === 'poker' ? { points: 0, place: i + 1 } : { points: id === 'tug' ? (i % 2 ? 0 : 100) : i === 7 ? 0 : 900 - i * 110 }),
    }))
    state.scores = Object.fromEntries(state.players.map((p) => [p.id, phase === 'results' ? results.find((r) => r.playerId === p.id)?.points ?? 0 : 0]))
    state.minigame = withStakes({
      id, matchId: `review-${id}`, phase,
      options: { durationSec: id === 'poker' ? 0 : 40, seed: 7, ...Object.fromEntries(MINIGAME_OPTIONS[id].map((o) => [o.key, o.default])) },
      participants: EIGHT.map((p) => p.id),
      lobby: { teams: {}, volunteers: [], ready: [] },
      ...(phase === 'results' ? { results } : {}),
    })
    return state
  }
  const withPhones = (scenario: ReviewScenario, labels: Record<string, string>, frames: Record<string, MinigameFrame> = {}): ReviewScenario => ({
    ...scenario,
    phones: scenario.phones
      .filter((phone) => labels[phone.playerId])
      .map((phone) => ({ ...phone, label: labels[phone.playerId], ...(frames[phone.playerId] ? { frame: frames[phone.playerId] } : {}) })),
  })
  const BOW_SHOTS: [number, string, number, number][] = [
    [0, 'eve', -0.1, 0.75], [10, 'ada', -0.1, 0.85], [20, 'bo', 0.2, 0.8], [30, 'cy', 0, 0.6], [40, 'di', 0.1, 0.85],
    [55, 'fay', 0.1, 0.65], [70, 'gus', -0.1, 0.6], [85, 'hana', 0.05, 0.6], [100, 'eve', 0.25, 0.7], [115, 'di', 0.35, 0.7],
    [130, 'fay', 0.2, 0.2], [145, 'bo', 0.3, 0.65], [160, 'hana', 0.9, 1], [175, 'gus', 0.3, 0.7], [190, 'ada', 0.45, 0.75],
    [205, 'eve', 0.5, 0.7], [220, 'di', -0.25, 0.85], [236, 'bo', 0.2, 0.95], [246, 'gus', -0.1, 0.75],
  ]
  const BOW_SCRIPT_TICKS = 260
  const BOW_TWELVE = [
    ...EIGHT.map((p, i) => i % 3 ? p : { ...p, name: ['Maximiliana', 'Bartholomew-Jones', 'Anastasia Quinn'][i / 3] }),
    ...['Jo', 'Kai', 'Lux', 'Montgomery'].map((name, i) => ({ id: name.toLowerCase(), name, hue: HUE_ORDER[(8 + i) % HUE_ORDER.length], connected: true })),
  ]
  const BOW_DRAWN: [string, number, number][] = [['cy', 0.25, 0.8], ['fay', -0.25, 0.7], ['hana', 0.05, 0.45]]
  const bowPlay = (id: string, label: string, leftMs: number, extra: typeof BOW_SHOTS = [], tie: string[] = [], over?: { cast?: typeof EIGHT; lead?: string; none?: boolean }) => {
    const state = matchState('bow', over ? 'results' : 'playing')
    const session = state.minigame!
    if (over?.cast) { state.players = structuredClone(over.cast); session.participants = over.cast.map((p) => p.id) }
    const { world } = bow.create(session.options.seed, session.participants, session.options, session.lobby!)
    const end = Math.round((session.options.durationSec * 1000 - leftMs) / BOW_STEP_MS)
    while (world.tick < end) {
      for (const [at, playerId, angle, tension] of [...BOW_SHOTS, ...extra]) {
        if (world.tick !== end - BOW_SCRIPT_TICKS + at) continue
        setBowAim(world, playerId, { angle, tension })
        releaseBow(world, playerId)
      }
      bow.step(world)
    }
    if (leftMs > 0) for (const [playerId, angle, tension] of BOW_DRAWN) setBowAim(world, playerId, { angle, tension })
    const top = Math.max(...Object.values(world.players).map((p) => p.score))
    for (const playerId of tie) world.players[playerId].score = top
    if (over?.lead) world.players[over.lead].score = top + 30
    if (over?.none) {
      for (const player of Object.values(world.players)) player.score = 0
      world.arrows = world.arrows.filter((arrow) => arrow.state !== 'lodged-target')
    }
    if (over) {
      session.results = Object.values(world.players).map((p) => ({ playerId: p.id, points: p.score, shots: p.shots })).sort((a, b) => b.points - a.points)
      state.scores = Object.fromEntries(state.players.map((p) => [p.id, session.results!.find((r) => r.playerId === p.id)?.points ?? 0]))
    }
    session.startsAt = NOW - world.nowMs
    session.endsAt = session.startsAt + session.options.durationSec * 1000
    const clock = (ms: number) => session.startsAt! + ms
    const frame = { id: 'bow' as const, matchId: session.matchId, tick: world.tick, serverTime: NOW }
    const phoneFrame = (playerId: string): MinigameFrame => {
      const player = bow.playerFrame(world, playerId, clock)
      return (player ? { ...frame, role: 'player', ...player } : { ...frame, role: 'spectator' }) as MinigameFrame
    }
    return {
      ...(over ? withPhones(build(id, label, state, at()), over.none ? { ada: 'Ada, no hits' } : { [session.results![0].playerId]: 'Winner', [session.results!.at(-1)!.playerId]: 'Fewest points', ivo: 'Ivo, watching' })
        : withPhones(build(id, label, state, at()), { bo: 'Bo, at rest', ivo: 'Ivo, joined late' }, { bo: phoneFrame('bo'), ivo: phoneFrame('ivo') })),
      boardFrame: { ...frame, role: 'board', ...bow.boardFrame(world, clock) } as MinigameFrame,
    }
  }
  const BOW3D_SHOTS: [number, string, number, number, number][] = [
    [0, 'ada', 0.42, 0.56, 0.25],
    [16, 'bo', 0.58, 0.42, 0.58],
    [32, 'cy', 0.5, 0.3, 0.92],
    [48, 'di', 0.35, 0.5, 0.35],
    [64, 'eve', 0.64, 0.34, 0.85],
    [74, 'fay', 0.48, 0.46, 0.6],
    [82, 'gus', 0.3, 0.54, 0.22],
  ]
  const BOW3D_SCRIPT_TICKS = 95
  const bow3dPlay = (id: string, label: string, leftMs: number, resultsMode = false) => {
    const state = matchState('bow3d', resultsMode ? 'results' : 'playing')
    const session = state.minigame!
    const { world } = bow3d.create(session.options.seed, session.participants, session.options, session.lobby!)
    const end = Math.round((session.options.durationSec * 1000 - leftMs) / BOW3D_STEP_MS)
    while (world.tick < end) {
      for (const [atTick, playerId, u, v, charge] of BOW3D_SHOTS) {
        if (world.tick !== end - BOW3D_SCRIPT_TICKS + atTick) continue
        setBow3dAim(world, playerId, u, v, true)
        releaseBow3d(world, playerId, u, v, charge)
      }
      bow3d.step(world)
    }
    if (!resultsMode) {
      setBow3dAim(world, 'cy', 0.36, 0.56, true)
      world.players.cy.charge = 0.24
      setBow3dAim(world, 'fay', 0.52, 0.43, true)
      world.players.fay.charge = 0.58
      setBow3dAim(world, 'hana', 0.68, 0.31, true)
      world.players.hana.charge = 0.94
      world.players.ada.score = 135
      world.players.eve.score = 185
      world.players.bo.score = 90
    } else {
      world.players.eve.score = 260
      world.players.ada.score = 195
      world.players.bo.score = 140
      world.players.cy.score = 90
      session.results = Object.values(world.players).map((p) => ({ playerId: p.id, points: p.score, shots: p.shots })).sort((a, b) => b.points - a.points)
      state.scores = Object.fromEntries(state.players.map((p) => [p.id, session.results!.find((r) => r.playerId === p.id)?.points ?? 0]))
    }
    session.startsAt = NOW - world.nowMs
    session.endsAt = session.startsAt + session.options.durationSec * 1000
    const clock = (ms: number) => session.startsAt! + ms
    const frame = { id: 'bow3d' as const, matchId: session.matchId, tick: world.tick, serverTime: NOW }
    const phoneFrame = (playerId: string): MinigameFrame => {
      const player = bow3d.playerFrame(world, playerId, clock)
      return (player ? { ...frame, role: 'player', ...player } : { ...frame, role: 'spectator' }) as MinigameFrame
    }
    return {
      ...(resultsMode
        ? withPhones(build(id, label, state, at()), { eve: 'Eve, winner', hana: 'Hana, no points', ivo: 'Ivo, watching' })
        : withPhones(build(id, label, state, at()), { bo: 'Bo, aiming pad', ivo: 'Ivo, watching' }, { bo: phoneFrame('bo'), ivo: phoneFrame('ivo') })),
      boardFrame: { ...frame, role: 'board', ...bow3d.boardFrame(world, clock) } as MinigameFrame,
    }
  }
  const TUG_TWELVE = [...EIGHT, ...['Ivo', 'Jun', 'Kai', 'Lux'].map((name, i) => ({ id: name.toLowerCase(), name, hue: HUE_ORDER[(8 + i) % HUE_ORDER.length], connected: true }))]
  const tugPlay = (id: string, label: string, leftMs: number, end: { flag?: number; winner?: 0 | 1 | null; phase?: 'countdown' | 'results'; cast?: typeof EIGHT; phones?: Record<string, string> } = {}) => {
    const state = matchState('tug', end.phase === 'results' ? 'results' : 'playing')
    const session = state.minigame!
    if (end.cast) {
      state.players = structuredClone(end.cast)
      session.participants = end.cast.map((p) => p.id)
    }
    const { world } = tug.create(session.options.seed, session.participants, session.options, session.lobby!, { ...state, scores: {} })
    const elapsed = end.phase === 'countdown' ? 0 : session.options.durationSec * 1000 - Math.max(0, leftMs)
    while (world.nowMs < elapsed) {
      world.sides.forEach((side, s) => side.members.forEach((playerId, i) => { if ((world.tick + i) % (s ? 7 : 6) === 0) pull(world, playerId) }))
      tug.step(world)
    }
    if (end.flag !== undefined) world.flag = end.flag
    if (end.winner !== undefined) Object.assign(world, { winner: end.winner, endedAtMs: world.nowMs })
    if (end.phase === 'countdown') session.phase = 'countdown'
    session.startsAt = end.phase === 'countdown' ? NOW + 2_200 : NOW - world.nowMs + Math.min(0, leftMs)
    session.endsAt = session.startsAt + session.options.durationSec * 1000
    const frame = { id: 'tug' as const, matchId: session.matchId, tick: world.tick, serverTime: NOW }
    const clock = (ms: number) => session.startsAt! + ms
    const phoneFrames = Object.fromEntries(Object.keys(end.phones ?? {}).map((playerId) => {
      const player = tug.playerFrame(world, playerId, clock)
      return [playerId, (player ? { ...frame, role: 'player', ...player } : { ...frame, role: 'spectator' }) as MinigameFrame]
    }))
    return { ...withPhones(build(id, label, state, at()), end.phones ?? {}, phoneFrames), boardFrame: { ...frame, role: 'board', ...tug.boardFrame(world, clock) } as MinigameFrame }
  }
  const TANK_CREWS = [['ada', 'bo'], ['cy', 'di'], ['eve', 'fay'], ['gus', 'hana'], ['ivo', 'ivo']]
    .map(([driver, gunner], i) => ({ id: `crew-${i}`, driver, gunner }))
  const tankWorld = (nowMs: number) => {
    const world = createTankWorld({ seed: 7, crews: TANK_CREWS })
    world.nowMs = nowMs
    world.tick = Math.round(nowMs / TANK_STEP_MS)
    for (const [x, y, r] of [[1215, 535, 45], [350, 200, 40], [775, 255, 30], [900, 650, 50], [1150, 25, 35]]) carve(world.cover, { x, y }, r)
    return world
  }
  const tankFrame = (world: TankWorld, matchId: string) =>
    ({ id: 'tank', matchId, tick: world.tick, serverTime: NOW, role: 'board', ...tank.boardFrame(world, () => NOW) }) as MinigameFrame
  const tankSession = (state: State, phase: 'countdown' | 'playing', leftMs: number) => {
    const session = state.minigame!
    session.participants = [...EIGHT.map((p) => p.id), 'ivo']
    session.crews = TANK_CREWS
    const elapsed = session.options.durationSec * 1000 - leftMs
    session.startsAt = phase === 'countdown' ? NOW + 2_200 : NOW - elapsed
    session.endsAt = session.startsAt + session.options.durationSec * 1000
    return session
  }
  type Gunner = { arm: (tank: TankWorld['tanks'][number], nowMs: number) => void; pressed?: boolean }
  const tankPlay = (id: string, label: string, leftMs: number, gunner?: Gunner) => {
    const state = matchState('tank', 'playing')
    const session = tankSession(state, 'playing', leftMs)
    const world = tankWorld(NOW - session.startsAt!)
    const place: [number, number, number, number, number, number | null][] = [
      [560, 430, 0.15, -0.55, 450, 0.3],
      [1020, 300, 2.6, 0.5, 300, null],
      [1500, 800, -2.4, 0.3, 150, null],
      [1000, 560, 0.9, 1.4, 300, null],
      [240, 760, -0.6, 0.2, 0, -0.9],
    ]
    world.tanks.forEach((t, i) => {
      const [x, y, hull, turret, score, target] = place[i]
      Object.assign(t, { position: { x, y }, hull, turret, score, hullTarget: target })
    })
    world.tanks[1].hp = 25
    world.tanks[2].invulnerableUntilMs = world.nowMs + 1_500
    world.tanks[3].deadUntilMs = world.nowMs + 2_000
    world.tanks[3].hp = 0
    const shot = (n: number, weapon: 'gun' | 'cannon', x: number, y: number) =>
      ({ id: `shot-${n}`, tankId: weapon === 'gun' ? 'crew-4' : 'crew-0', weapon, position: { x, y }, velocity: { x: 0, y: 0 }, bornAtMs: world.nowMs })
    world.projectiles = [shot(1, 'cannon', 790, 360), shot(2, 'cannon', 1240, 420), shot(3, 'gun', 330, 712), shot(4, 'gun', 362, 694), shot(5, 'gun', 394, 676)]
    if (!gunner) return { ...build(id, label, state, at()), phones: [], boardFrame: tankFrame(world, session.matchId) }
    gunner.arm(world.tanks.find((t) => t.crew.gunner === 'bo')!, world.nowMs)
    const clock = (ms: number) => NOW + ms - world.nowMs
    const frame = { id: 'tank', matchId: session.matchId, tick: world.tick, serverTime: NOW, role: 'player', ...tank.playerFrame(world, 'bo', clock) } as MinigameFrame
    const scenario = withPhones(build(id, label, state, at()), { bo: 'Bo, gunner' }, { bo: frame })
    return { ...scenario, phones: scenario.phones.map((phone) => ({ ...phone, pressed: !!gunner.pressed })), boardFrame: tankFrame(world, session.matchId) }
  }
  const tankCount = () => {
    const state = matchState('tank', 'ready')
    state.players.push(structuredClone(LATE))
    state.minigame!.phase = 'countdown'
    const session = tankSession(state, 'countdown', 40_000)
    return { ...build('tank-count', 'Tank count-in at 3', state, at()), phones: [], boardFrame: tankFrame(tankWorld(0), session.matchId) }
  }
  const tankResults = (id: string, label: string, points: number[], phones: Record<string, string>) => {
    const state = matchState('tank', 'results')
    const session = state.minigame!
    session.participants = [...EIGHT.map((p) => p.id), 'ivo']
    session.crews = TANK_CREWS
    session.results = TANK_CREWS
      .flatMap((crew, i) => [...new Set([crew.driver, crew.gunner])].map((playerId) => ({ playerId, points: points[i], shots: 0 })))
      .sort((a, b) => b.points - a.points)
    state.scores = Object.fromEntries(state.players.map((p) => [p.id, session.results!.find((r) => r.playerId === p.id)?.points ?? 0]))
    return { ...withPhones(build(id, label, state, at()), phones), boardFrame: tankFrame(tankWorld(40_000), session.matchId) }
  }
  const tugEnd = (state: State): Record<string, MinigameFrame> => {
    const session = state.minigame!
    const { world } = tug.create(session.options.seed, session.participants, session.options, session.lobby!, { ...state, scores: {} })
    while (!tugFinished(world)) {
      if (world.tick) for (const playerId of world.sides[0].members) pull(world, playerId)
      tug.step(world)
    }
    const clock = (ms: number) => NOW - world.nowMs + ms
    const frame = { id: 'tug' as const, matchId: session.matchId, tick: world.tick, serverTime: NOW }
    return Object.fromEntries(session.participants.map((playerId) => [playerId, { ...frame, role: 'player', ...tug.playerFrame(world, playerId, clock) } as MinigameFrame]))
  }
  const RESULT_PHONES = { ada: 'Ada, winner', hana: 'Hana, no points', ivo: 'Ivo, watching' }
  const matchScenarios = (['bow', 'bow3d', 'tank', 'tug', 'poker'] as const).flatMap((id) => {
    const results = matchState(id, 'results')
    const resultsScenario = build(`${id}-results`, `${MINIGAME_INFO[id].name} results, eight players`, results, at())
    return [
      { ...build(`${id}-ready`, `${MINIGAME_INFO[id].name} ready`, matchState(id, 'ready'), at()), phones: [] },
      ...(id === 'bow3d' ? [
        bow3dPlay('bow3d-play', 'Bow 3D mid-match, eight archers, near/mid/far lanes', 20_400, false),
      ] : []),
      ...(id === 'bow' ? [
        bowPlay('bow-play', 'Bow mid-match, eight archers, three bows drawn', 20_400),
        bowPlay('bow-last5', 'Bow mid-match, five seconds left', 4_400),
        bowPlay('bow-time', 'Bow time up, two archers tied on top, the last arrows landing', -150, [], ['eve', 'di']),
      ] : []),
      ...(id === 'tug' ? [
        tugPlay('tug-play', 'Tug of war mid-match, 26 seconds left, level', 26_000, { flag: 0, phones: { ada: 'Ada, Red', ivo: 'Ivo, watching' } }),
        tugPlay('tug-last5', 'Tug of war, five seconds left', 4_400),
        tugPlay('tug-count', 'Tug of war count-in at 3', 40_000, { phase: 'countdown', phones: { ada: 'Ada, Red' } }),
        tugPlay('tug-ahead', 'Tug of war, Blue ahead halfway to its mark', 18_000, { flag: 0.5 }),
        tugPlay('tug-near', 'Tug of war, the knot nine tenths of the way to Red\'s mark', 12_000, { flag: -0.9 }),
        tugPlay('tug-win', 'Tug of war won at the mark by Red', 9_000, { flag: -1, winner: 0 }),
        tugPlay('tug-win-2', 'Tug of war won at the mark by Red, two a side', 9_000, { flag: -1, winner: 0, cast: EIGHT.slice(0, 4) }),
        tugPlay('tug-win-6', 'Tug of war won at the mark by Red, six a side', 9_000, { flag: -1, winner: 0, cast: TUG_TWELVE }),
        tugPlay('tug-time-win', 'Tug of war time up, Blue ahead at 0.4', 0, { flag: 0.4, winner: 1 }),
        tugPlay('tug-draw', 'Tug of war time up, level', 0, { flag: 0, winner: null }),
        tugPlay('tug-12', 'Tug of war mid-match, twelve players', 20_000, { flag: 0.3, cast: TUG_TWELVE }),
        tugPlay('tug-results-picture', 'Tug of war results after Red won at the mark, the board saw the match', 9_000, { flag: -1, winner: 0, phase: 'results' }),
      ] : []),
      ...(id === 'tank' ? [
        tankPlay('tank-play', 'Tank mid-match, four crews and a solo tank', 26_000),
        tankPlay('tank-last5', 'Tank mid-match, five seconds left', 5_000),
        tankPlay('tank-time', 'Tank time up, two shells still in the air', -150),
        tankPlay('tank-gunner-held', 'Tank gunner holding the gun down, 13 of 20 left', 26_000, { arm: (t) => { t.gunHeld = true; t.gunClip = 13 }, pressed: true }),
        tankPlay('tank-gunner-empty', 'Tank gunner still holding an empty gun as it starts to reload, cannon spent', 26_000, { arm: (t, ms) => { Object.assign(t, { gunHeld: true, gunClip: 0, gunReloadUntilMs: ms + 2_000, cannonClip: 0, cannonReloadUntilMs: ms + 3_900 }) }, pressed: true }),
        tankPlay('tank-gunner-reloading', 'Tank gunner reloading, the gun most of the way back and the cannon a quarter', 26_000, { arm: (t, ms) => { Object.assign(t, { gunClip: 0, gunReloadUntilMs: ms + 600, cannonClip: 0, cannonReloadUntilMs: ms + 3_000 }) } }),
        tankCount(),
        tankResults('tank-results', 'Tank results, five crews', [450, 300, 300, 150, 0], { ada: 'Ada, winner', hana: 'Hana, fourth', ivo: 'Ivo, solo, no points' }),
        tankResults('tank-results-draw', 'Tank results, two crews share first', [450, 450, 300, 150, 0], { ada: 'Ada, sharing first', cy: 'Cy, sharing first' }),
      ] : [
        id === 'poker' ? { ...resultsScenario, phones: [] }
          : id === 'bow' ? bowPlay('bow-results', 'Bow results, eight archers, a clear winner', -150, [], [], { lead: 'eve' })
          : id === 'bow3d' ? bow3dPlay('bow3d-results', 'Bow 3D results, eight archers, clear winner', -150, true)
          : id === 'tug' ? withPhones(resultsScenario, { ada: 'Ada, winning side', bo: 'Bo, losing side', ivo: 'Ivo, watching' }, tugEnd(results))
          : withPhones(resultsScenario, RESULT_PHONES),
      ]),
      ...(id === 'bow' ? [
        bowPlay('bow-results-tie', 'Bow results, two archers level on top', -150, [], ['eve', 'di'], {}),
        bowPlay('bow-results-12', 'Bow results, twelve archers, long names', -150, [], [], { cast: BOW_TWELVE, lead: 'di' }),
        { ...build('bow-results-bare', 'Bow results, loaded after the match with no frame', results, at()), phones: [] },
        bowPlay('bow-results-none', 'Bow results, nobody hit', -150, [], [], { none: true }),
      ] : []),
    ]
  })

  const SIX = EIGHT.slice(0, 6)
  const pokerSeat = (player: string, over: Partial<PokerSeatView> = {}): PokerSeatView =>
    ({ player, stack: 1500, bet: 0, button: false, sb: false, bb: false, folded: false, allIn: false, busted: false, place: null, away: false, cards: null, ...over })
  const pokerHand = (id: string, label: string, seats: Partial<PokerSeatView>[], over: Partial<PokerShared>, feed: Omit<PokerFeedEntry, 'id'>[],
    phones: Record<string, Partial<PokerPrivate>> = {}, players = SIX): ReviewScenario => {
    const state = matchState('poker', 'ready')
    state.players = structuredClone(players)
    state.scores = Object.fromEntries(players.map((p) => [p.id, 0]))
    state.minigame = { ...state.minigame!, phase: 'playing', participants: SIX.map((p) => p.id) }
    const table = SIX.map((p, i) => pokerSeat(p.id, { button: i === 3, sb: i === 4, bb: i === 5, ...seats[i] }))
    const sb = over.sb ?? 10
    const bb = over.bb ?? 20
    const blinds = [{ player: table.find((seat) => seat.sb)!.player, kind: 'blind' as const, amount: sb }, { player: table.find((seat) => seat.bb)!.player, kind: 'blind' as const, amount: bb }]
    const frame: MinigameFrame = {
      id: 'poker', matchId: 'review-poker', role: 'board', tick: 0, serverTime: NOW,
      phase: 'bet', street: 'flop', seats: table,
      board: [], pots: [], actor: null, actBy: null, phaseEnds: null, handNo: 7, sb, bb, nextLevelAt: NOW + 97_000,
      equity: null, runout: false, showdown: null, reactions: [],
      feed: [...blinds, ...feed].map((entry, i) => ({ id: i + 1, ...entry })),
      ...over,
    }
    const scenario = build(id, label, state, at())
    return { ...scenario, boardFrame: frame, phones: scenario.phones.filter((phone) => phone.playerId in phones)
      .map((phone) => ({ ...phone, frame: { ...frame, role: 'player' as const, hole: null, legal: null, canShow: false, place: null, ...phones[phone.playerId] } })) }
  }
  const HAND7 = { bo: ['Ks', '9s'], cy: ['Th', 'Td'], fay: ['Qc', 'Jc'] } as const
  const HAND13 = { bo: ['As', 'Ks'], cy: ['8h', '8d'], fay: ['Qc', 'Jc'] } as const
  const up = (cards: Record<string, readonly [string, string]>, id: string, over: Partial<PokerSeatView> = {}) => ({ cards: [...cards[id]] as [string, string], ...over })
  const hole = (cards: Record<string, readonly [string, string]>, id: string) => ({ hole: [...cards[id]] as [string, string] })
  const FLOP7 = ['Kh', '9d', '4c']
  const RIVER7 = [...FLOP7, '2s', '7h']
  const PRE7: Omit<PokerFeedEntry, 'id'>[] = [{ player: 'ada', kind: 'fold' }, ...['bo', 'cy', 'di', 'eve'].map((player) => ({ player, kind: 'call' as const, amount: 20 })),
    { player: 'fay', kind: 'check' }, { player: 'eve', kind: 'check' }, { player: 'fay', kind: 'check' }, { player: 'bo', kind: 'bet', amount: 120 }]
  const BET_ROUND: Partial<PokerSeatView>[] = [{ folded: true, stack: 1420 }, { bet: 120, stack: 1520 }, { stack: 1490 }, { stack: 1370 }, { stack: 1460 }, { stack: 1520 }]
  const BET_OVER = { handNo: 7, board: FLOP7, pots: [100], actor: 'cy' }
  const FACING = { canCheck: false, call: 120, canRaise: true, canAllIn: true, minTo: 240, maxTo: 1490 }
  const checks = (...players: string[]) => players.map((player) => ({ player, kind: 'check' as const }))
  const END7: Omit<PokerFeedEntry, 'id'>[] = [...PRE7, { player: 'cy', kind: 'call', amount: 120 }, { player: 'di', kind: 'fold' }, { player: 'eve', kind: 'fold' },
    { player: 'fay', kind: 'call', amount: 120 }, ...checks('fay', 'bo', 'cy', 'fay', 'bo', 'cy'), { player: 'bo', kind: 'win', amount: 460, hand: 'Two pair' }]
  const SHOWN: Partial<PokerSeatView>[] = [{ folded: true, stack: 1420 }, up(HAND7, 'bo', { stack: 1980 }), up(HAND7, 'cy', { stack: 1370 }), { folded: true, stack: 1370 }, { folded: true, stack: 1460 }, up(HAND7, 'fay', { stack: 1400 })]
  const TWO_PAIR = { winners: ['bo'], name: 'Two pair', five: ['Ks', '9s', 'Kh', '9d', '7h'], amount: 460 }
  const FLOP13 = ['Ah', 'Kd', '7c']
  const H13 = { handNo: 13, sb: 20, bb: 40 }
  const OUT6 = { busted: true, place: 6, stack: 0, bb: false }
  const SHOVES: Omit<PokerFeedEntry, 'id'>[] = [{ player: 'ada', kind: 'fold' }, { player: 'bo', kind: 'call', amount: 40 }, { player: 'cy', kind: 'call', amount: 40 },
    { player: 'di', kind: 'fold' }, { player: 'eve', kind: 'fold' }, { player: 'fay', kind: 'check' }, { player: 'fay', kind: 'allIn', amount: 610 }, { player: 'bo', kind: 'call', amount: 610 }]
  const TURN13 = { bo: 4 / 42, cy: 34 / 42, fay: 4 / 42 }
  const CALLED = [...SHOVES, { player: 'cy', kind: 'allIn' as const, amount: 260 }]
  const RAN: Partial<PokerSeatView>[] = [{ folded: true, stack: 2030 }, up(HAND13, 'bo', { stack: 1200 }), up(HAND13, 'cy', { stack: 0, allIn: true }), { folded: true, stack: 2210 }, { folded: true, stack: 1940 }, up(HAND13, 'fay', { stack: 0, allIn: true })]
  const HEADS_UP: Partial<PokerSeatView>[] = [{ busted: true, place: 5, stack: 0 }, { stack: 4410, bet: 40, sb: true, button: true }, { stack: 4470, bet: 80, bb: true },
    { busted: true, place: 4, button: false, stack: 0 }, { busted: true, place: 3, sb: false, stack: 0 }, OUT6]
  const H31 = { handNo: 31, street: 'preflop' as const, board: [], pots: [], sb: 40, bb: 80, feed: [
    { id: 1, player: 'eve', kind: 'bust' as const, amount: 3 }, { id: 2, player: 'bo', kind: 'blind' as const, amount: 40 }, { id: 3, player: 'cy', kind: 'blind' as const, amount: 80 }] }
  const pokerScenarios = [
    pokerHand('poker-act', 'Poker, a player to act facing a bet', BET_ROUND, { ...BET_OVER, actBy: NOW + 21_000, nextLevelAt: NOW + 97_000 }, PRE7,
      { cy: { ...hole(HAND7, 'cy'), legal: FACING }, ada: {} }),
    pokerHand('poker-clock', 'Poker, the last five seconds of a clock', BET_ROUND, { ...BET_OVER, actBy: NOW + 3_200, nextLevelAt: NOW + 79_200 }, PRE7,
      { cy: { ...hole(HAND7, 'cy'), legal: FACING } }),
    pokerHand('poker-clock-last', 'Poker, two seconds left on the clock', BET_ROUND, { ...BET_OVER, actBy: NOW + 1_600, nextLevelAt: NOW + 77_600 }, PRE7,
      { cy: { ...hole(HAND7, 'cy'), legal: FACING } }),
    pokerHand('poker-all-in', 'Poker, a shove with a player still to act',
      [{ folded: true, stack: 2030 }, { bet: 610, stack: 1200 }, { stack: 260 }, { folded: true, stack: 2210 }, { folded: true, stack: 1940 }, { bet: 610, stack: 0, allIn: true }],
      { ...H13, board: FLOP13, pots: [140], actor: 'cy', actBy: NOW + 24_000, nextLevelAt: NOW + 431_000 }, SHOVES,
      { bo: hole(HAND13, 'bo'), cy: { ...hole(HAND13, 'cy'), legal: { canCheck: false, call: 260, canRaise: false, canAllIn: true, minTo: 260, maxTo: 260 } } }),
    pokerHand('poker-runout', 'Poker, an all-in runout with a side pot', RAN,
      { ...H13, phase: 'runout', board: FLOP13, runout: true, pots: [920, 700], phaseEnds: NOW + 1_500, nextLevelAt: NOW + 425_000, equity: { bo: 0.741, cy: 0.068, fay: 0.191 } }, CALLED,
      { bo: hole(HAND13, 'bo'), fay: hole(HAND13, 'fay'), ada: {} }),
    pokerHand('poker-runout-turn', 'Poker, the runout\'s turn card puts Cy ahead', RAN,
      { ...H13, phase: 'runout', street: 'turn', board: [...FLOP13, '8s'], runout: true, pots: [920, 700], phaseEnds: NOW + 1_500, nextLevelAt: NOW + 422_500, equity: TURN13 }, CALLED,
      { ada: {} }),
    pokerHand('poker-runout-river', 'Poker, the runout\'s river card lands before the showdown', RAN,
      { ...H13, phase: 'runout', street: 'river', board: [...FLOP13, '8s', '9h'], runout: true, pots: [920, 700], phaseEnds: NOW + 1_500, nextLevelAt: NOW + 420_000, equity: { bo: 0, cy: 1, fay: 0 } }, CALLED,
      { bo: hole(HAND13, 'bo'), ada: {} }),
    pokerHand('poker-showdown', 'Poker, hands turning at a showdown', SHOWN,
      { phase: 'showdown', street: 'river', board: RIVER7, handNo: 7, pots: [460], phaseEnds: NOW + 4_500, nextLevelAt: NOW + 31_000, showdown: [TWO_PAIR] }, END7),
    pokerHand('poker-win', 'Poker, the winner is called', SHOWN,
      { phase: 'showdown', street: 'river', board: RIVER7, handNo: 7, pots: [460], phaseEnds: NOW + 2_400, nextLevelAt: NOW + 28_900, showdown: [TWO_PAIR] }, END7,
      { bo: hole(HAND7, 'bo'), fay: hole(HAND7, 'fay') }),
    pokerHand('poker-split', 'Poker, a split pot is called',
      [{ folded: true, stack: 1950, button: true }, { folded: true, stack: 1740, sb: true }, { cards: ['3d', '2c'], stack: 1130, bb: true }, { folded: true, stack: 2190, button: false }, { cards: ['5c', '4h'], stack: 1990, sb: false }, OUT6],
      { handNo: 15, sb: 20, bb: 40, phase: 'showdown', street: 'river', board: ['Qh', 'Qd', 'Jd', '9s', '6c'], pots: [540], phaseEnds: NOW + 2_400, nextLevelAt: NOW + 301_000,
        showdown: [{ winners: ['cy', 'eve'], name: 'Pair of queens', five: ['Qh', 'Qd', 'Jd', '9s', '6c'], amount: 540 }] },
      [{ player: 'di', kind: 'fold' }, { player: 'eve', kind: 'call', amount: 40 }, { player: 'ada', kind: 'fold' }, { player: 'bo', kind: 'fold' },
        ...checks('cy', 'cy', 'eve', 'cy', 'eve'), { player: 'cy', kind: 'bet', amount: 220 }, { player: 'eve', kind: 'call', amount: 220 },
        { player: 'cy', kind: 'win', amount: 270, hand: 'Pair of queens' }, { player: 'eve', kind: 'win', amount: 270, hand: 'Pair of queens' }]),
    pokerHand('poker-bust', 'Poker, a main and a side pot are called and a bust is stamped before the next deal',
      [{ folded: true, stack: 2030 }, up(HAND13, 'bo', { stack: 1900 }), up(HAND13, 'cy', { stack: 920 }), { folded: true, stack: 2210 }, { folded: true, stack: 1940 }, up(HAND13, 'fay', { stack: 0, allIn: true })],
      { ...H13, phase: 'showdown', street: 'river', board: [...FLOP13, '8s', '9h'], runout: true, pots: [920, 700], phaseEnds: NOW + 600, nextLevelAt: NOW + 414_100,
        showdown: [{ winners: ['cy'], name: 'Three eights', five: ['8h', '8d', '8s', 'Ah', 'Kd'], amount: 920 }, { winners: ['bo'], name: 'Two pair', five: ['As', 'Ks', 'Ah', 'Kd', '9h'], amount: 700 }] },
      [...CALLED, { player: 'cy', kind: 'win', amount: 920, hand: 'Three eights' }, { player: 'bo', kind: 'win', amount: 700, hand: 'Two pair' }],
      { fay: hole(HAND13, 'fay'), cy: hole(HAND13, 'cy') }),
    pokerHand('poker-muck', 'Poker, a hand won by a fold',
      [{ folded: true, stack: 1950 }, { stack: 1910, button: true }, { folded: true, stack: 1000, sb: true }, { folded: true, stack: 2150, button: false, bb: true }, { folded: true, stack: 1990, sb: false }, OUT6],
      { handNo: 16, sb: 20, bb: 40, phase: 'muck', board: ['Qs', '6h', '3d'], pots: [300], phaseEnds: NOW + 2_800, nextLevelAt: NOW + 236_000 },
      [{ player: 'eve', kind: 'fold' }, { player: 'ada', kind: 'fold' }, { player: 'bo', kind: 'raise', amount: 130 }, { player: 'cy', kind: 'call', amount: 130 }, { player: 'di', kind: 'fold' },
        { player: 'cy', kind: 'check' }, { player: 'bo', kind: 'bet', amount: 150 }, { player: 'cy', kind: 'fold' }, { player: 'bo', kind: 'win', amount: 300 }]),
    pokerHand('poker-heads-up', 'Poker, heads-up is called',
      HEADS_UP, { ...H31, phase: 'deal', phaseEnds: NOW + 1_200, nextLevelAt: NOW + 412_000 }, [],
      { eve: { place: 3 }, bo: { hole: ['Td', '8c'] } }),
    pokerHand('poker-heads-up-dealt', 'Poker, the heads-up hand dealt with the small blind to act',
      HEADS_UP, { ...H31, actor: 'bo', actBy: NOW + 30_000, nextLevelAt: NOW + 410_500 }, [],
      { bo: { hole: ['Td', '8c'], legal: { canCheck: false, call: 40, canRaise: true, canAllIn: true, minTo: 160, maxTo: 4450 } } }),
    pokerHand('poker-late-joiner', 'Poker, a player who joined after the match began watches from the rail', BET_ROUND, { ...BET_OVER, actBy: NOW + 21_000, nextLevelAt: NOW + 97_000 }, PRE7,
      { gus: {} }, EIGHT.slice(0, 7)),
    pokerHand('poker-first-hand', 'Poker, the first hand with a free check for the big blind',
      SIX.map(() => ({ bet: 20, stack: 1480 })), { handNo: 1, street: 'preflop', board: [], pots: [], actor: 'fay', actBy: NOW + 26_000, nextLevelAt: NOW + 588_000 },
      ['ada', 'bo', 'cy', 'di', 'eve'].map((player) => ({ player, kind: 'call' as const, amount: 20 })),
      { fay: { hole: ['7d', '6d'], legal: { canCheck: true, call: 0, canRaise: true, canAllIn: true, minTo: 40, maxTo: 1500 } } }),
  ]

  const lobby = (players: State['players'], tested: string[]) => {
    const state = base()
    state.players = players
    state.scores = Object.fromEntries(players.map((player) => [player.id, 0]))
    state.arrival = { kind: 'lobby', id: 'review-lobby', testedPlayerIds: tested }
    return state
  }
  const PULSE_NOW = 5_000
  const pulses = (...received: [string, number][]): PracticeFeedback => ({
    lobbyId: 'review-lobby',
    pulses: Object.fromEntries(received.map(([id, receivedAt], i) => [id, { seq: i + 1, receivedAt }])),
  })
  const KINDS: QuizReactKind[] = ['tooslow', 'ooh', 'noway', 'legend']
  const reacting = (n: number): TimedReaction[] => Array.from({ length: n }, (_, i) => i).reduce<TimedReaction[]>(
    (list, i) => recordReaction(list, { questionId: 'review-question', seq: i + 1, playerId: ['bo', 'cy'][i % 2], kind: KINDS[i % 4] }, 'review-question', PULSE_NOW - 1000 + i * 90),
    [],
  )
  const answeringTwoRows = structuredClone(answering)
  answeringTwoRows.round.order = [
    { playerId: 'ada', name: 'Ada', at: NOW - 300, deltaMs: 0 },
    { playerId: 'bo', name: 'Bo', at: NOW - 240, deltaMs: 60 },
  ]
  answeringTwoRows.round.total = 2
  const answeringCrowd = structuredClone(answering)
  answeringCrowd.players = [
    ...answeringCrowd.players,
    { id: 'di', name: 'Di', hue: HUE_ORDER[3], connected: true },
    { id: 'eve', name: 'Eve', hue: HUE_ORDER[4], connected: true },
    { id: 'fay', name: 'Fay', hue: HUE_ORDER[5], connected: true },
  ]
  answeringCrowd.round.order = [
    { playerId: 'ada', name: 'Ada', at: NOW - 300, deltaMs: 0 },
    { playerId: 'bo', name: 'Bo', at: NOW - 285, deltaMs: 15 },
    { playerId: 'cy', name: 'Cy', at: NOW - 270, deltaMs: 30 },
    { playerId: 'di', name: 'Di', at: NOW - 252, deltaMs: 48 },
    { playerId: 'eve', name: 'Eve', at: NOW - 230, deltaMs: 70 },
    { playerId: 'fay', name: 'Fay', at: NOW - 205, deltaMs: 95 },
  ]
  answeringCrowd.round.total = 6
  const arrivalScenario = (
    id: string, label: string, state: State, extra: Partial<ReviewScenario> = {},
  ): ReviewScenario => ({ ...build(id, label, state, at()), ...extra })
  const crowd = [
    'Ada', 'Bo', 'Cy', 'Di', 'Eve', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jun',
    'Wolfeschlegelsteinhausen', 'Maximiliana Featherstonehaugh',
  ].map((name, i) => ({ id: `p${i}`, name, hue: HUE_ORDER[i % HUE_ORDER.length], connected: true }))
  const introduction = (state: State, game: string) => {
    state.setlist = { blocks: [{ game, options: {}, count: 3 }], at: 0, done: 0 }
    state.arrival = { kind: 'introduction', id: 'review-intro', blockAt: 0, blockKey: '0:trivia' }
    return state
  }
  const introTrivia = introduction(base(), 'trivia')
  const introMinigame = introduction(base(), 'tank')
  const introOverVerdict = introduction(structuredClone(correct), 'trivia')
  const introOverChoice = introduction(structuredClone(revealed), 'trivia')
  const emptyLobby = lobby([], [])
  const emptyLobbyScenario = arrivalScenario('lobby-empty', 'Arrival lobby, nobody joined', emptyLobby, {
    phones: [{
      playerId: 'guest', label: 'Not joined', state: project(emptyLobby, 'player', 'guest'), pressed: false,
    }],
  })
  const disconnectedLobby = lobby(base().players, ['ada'])
  const cut = (scenario: ReviewScenario): ReviewScenario => ({
    ...scenario,
    phones: scenario.phones.map((phone) => ({ ...phone, connected: false, link: 'reconnecting' as const })),
  })
  const disconnectedScenario = cut(arrivalScenario('lobby-disconnected', 'Arrival lobby, phone reconnecting', disconnectedLobby))
  const beat = (
    names: string[], before: number[], gains: number[], game: string, winners: string[] = [],
  ) => {
    const state = base()
    state.players = names.map((name, i) => ({ id: name.toLowerCase(), name, hue: HUE_ORDER[i % HUE_ORDER.length], connected: true }))
    state.scores = Object.fromEntries(state.players.map((p, i) => [p.id, before[i]! + gains[i]!]))
    state.scoresBeat = {
      id: `review-${game}`, at: NOW, game, ...(game !== 'trivia' && { match: true as const }),
      winners: winners.map((name) => ({ key: state.players.find((p) => p.name === name)?.id ?? name.toLowerCase(), name })),
      gains: Object.fromEntries(state.players.flatMap((p, i) => (gains[i] ? [[p.id, gains[i]!]] : []))),
    }
    if (scoresStill(state)) state.scoresBeat.still = true
    return state
  }
  const beatAt = (id: string, label: string, state: State, step: ScoresStep, phones = false): ReviewScenario => {
    const elapsed = step === 'rows' ? scoresLead(state.scoresBeat!) + 300 : scoresStart(state.scoresBeat!, step) + (step === 'call' ? 1500 : 200)
    const scenario = build(id, label, state, at({ now: NOW + elapsed }))
    return phones ? scenario : { ...scenario, phones: [] }
  }
  const SIX_NAMES = ['Rick', 'Ada', 'Bo', 'Cy', 'Nia', 'Zed']
  const tugBeat = beat(SIX_NAMES, [600, 400, 300, 100, 0, 0], [0, 700, 0, 700, 700, 0], 'tug', ['Ada', 'Cy', 'Nia'])
  const TWELVE = ['Ada', 'Bo', 'Cy', 'Di', 'Eve', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jun', 'Kit', 'Maximiliana']
  const crowdBeat = beat(TWELVE, [900, 800, 700, 650, 600, 500, 400, 300, 200, 100, 100, 0], [0, 0, 400, 0, 0, 500, 0, 0, 900, 0, 0, 400], 'trivia')
  const sketchBeat = beat(['Rick', 'Cy', 'Ada', 'Bo', 'Dee', 'Eve'], [320, 600, 500, 200, 400, 100], [423, 414, 403, 403, 339, 337], 'sketch', ['Rick'])
  const tieBeat = beat(['Ada', 'Bo', 'Cy', 'Di'], [800, 500, 300, 100], [0, 300, 200, 0], 'bow', ['Bo'])
  const pokerBeat = beat(['Ada', 'Bo', 'Cy', 'Di'], [900, 500, 200, 0], [0, 0, 0, 0], 'poker', ['Bo'])
  const stateBeat = beat(['Ada', 'Bo', 'Cy', 'Di', 'Eve'], [900, 400, 200, 100, 0], [200, 0, 100, 0, 0], 'trivia')
  const teamBeat = beat(['Ada', 'Bo', 'Cy', 'Di'], [0, 0, 0, 0], [0, 0, 0, 0], 'tug', ['Sun'])
  teamBeat.grouping = 'teams'
  teamBeat.teams = [{ id: 'sun', name: 'Sun', color: 'var(--team-sun)' }, { id: 'moon', name: 'Moon', color: 'var(--team-moon)' }]
  teamBeat.players = teamBeat.players.map((p, i) => ({ ...p, teamId: i % 2 ? 'moon' : 'sun' }))
  teamBeat.scores = { ...teamBeat.scores, sun: 1300, moon: 900 }
  teamBeat.scoresBeat!.gains = { sun: 700 }

  const cast = (names: string[]) => names.map((name, i) => ({ id: name.toLowerCase(), name, hue: HUE_ORDER[i % HUE_ORDER.length], connected: true }))
  const titled = (players: State['players'], blocks: SetlistBlock[], at: number) => {
    const state = base()
    state.players = players
    state.scores = Object.fromEntries(players.map((p, i) => [p.id, i % 3 ? 0 : 200]))
    if (blocks.length) state.setlist = { blocks, at, done: 0 }
    return state
  }
  const ready = (state: State, id: MinigameState['id'], sides: MinigameState['sides'], readied: string[]) => {
    state.minigame = withStakes({
      id, matchId: `review-title-${id}`, phase: 'ready',
      options: { durationSec: id === 'poker' ? 0 : 40, seed: 7, ...Object.fromEntries(MINIGAME_OPTIONS[id].map((o) => [o.key, o.default])), ...(id === 'tug' && { value: 700 }) },
      participants: state.players.map((p) => p.id),
      lobby: { teams: {}, volunteers: [], ready: readied },
      ...(sides && { sides }),
    })
    return state
  }
  const phonesOf = (scenario: ReviewScenario, ...ids: string[]): ReviewScenario => ({ ...scenario, phones: scenario.phones.filter((p) => ids.includes(p.playerId)) })
  const quiz = (count: number, game = 'trivia'): SetlistBlock => ({ game, options: {}, count, value: 400 })
  const match = (game: MinigameState['id'], options: Record<string, number> = {}): SetlistBlock => {
    const stakes = stakesOf(game, options)
    return { game, options, count: 1, ...(stakes && { stakes }) }
  }
  const titleQuiz = titled(base().players, [quiz(3), match('tug', { value: 700 }), match('bow'), quiz(2)], 0)
  const titleEmpty = titled([], [quiz(3), match('tug', { value: 700 }), match('bow'), quiz(2)], 0)
  const CAST_SIX = cast(['Rick', 'Ada', 'Bo', 'Cy', 'Nia', 'Zed'])
  const titleTug = ready(titled(CAST_SIX, [quiz(2), match('tug', { value: 700 }), match('bow'), quiz(1)], 1), 'tug', [
    { id: '0', name: 'Red', color: 'var(--id-2)', members: [{ id: 'rick' }, { id: 'bo' }, { id: 'nia' }] },
    { id: '1', name: 'Blue', color: 'var(--id-3)', members: [{ id: 'ada' }, { id: 'cy' }, { id: 'zed' }] },
  ], ['rick', 'bo', 'ada', 'cy'])
  titleTug.autoplay.on = true
  const titleBow = ready(titled(structuredClone(CAST_SIX), [quiz(2), match('bow'), quiz(1)], 1), 'bow', undefined, ['ada'])
  titleBow.autoplay.on = true
  const CAST_TWELVE = cast(['Ada', 'Bo', 'Cy', 'Di', 'Eve', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jun', 'Maximilianus', 'Lu'])
  const titleTank = ready(titled(structuredClone(CAST_TWELVE), [quiz(2), match('tank'), match('sketch'), quiz(2)], 1), 'tank',
    Array.from({ length: 6 }, (_, i) => ({ id: `crew-${i}`, name: `Crew ${i + 1}`, members: [{ id: CAST_TWELVE[i * 2].id, role: 'driver' }, { id: CAST_TWELVE[i * 2 + 1].id, role: 'gunner' }] })),
    ['ada', 'cy', 'eve', 'gus', 'maximilianus'])
  titleTank.players[3].connected = false
  titleTank.autoplay.on = true
  const titleInk = inkState('ready')
  titleInk.autoplay.on = true
  titleInk.minigame!.lobby = { teams: { ada: 'sun', bo: 'sun', cy: 'moon', di: 'moon' }, volunteers: ['ada'], ready: ['ada', 'cy'] }
  titleInk.minigame!.sides = [
    { id: 'sun', name: 'Sun', color: 'var(--team-sun)', members: [{ id: 'ada' }, { id: 'bo' }] },
    { id: 'moon', name: 'Moon', color: 'var(--team-moon)', members: [{ id: 'cy' }, { id: 'di' }] },
    { id: 'picking', name: 'Picking a team', members: [{ id: 'eve' }, { id: 'fay' }] },
  ]
  const titlePoker = ready(titled(structuredClone(EIGHT), [], 0), 'poker', [
    { id: 'table', name: 'Table', members: ['cy', 'hana', 'ada', 'fay', 'bo', 'gus', 'di', 'eve'].map((id) => ({ id })) },
  ], [])
  const titleSketch = titled(structuredClone(CAST_TWELVE), [
    quiz(2), match('tug'), quiz(2, 'quizbowl'), match('bow'), match('ink'), match('sketch'), match('tank'), match('poker'), quiz(2),
  ], 5)

  return [
    build('welcome', 'Welcome', welcome, at()),
    build('welcome-empty', 'Welcome, nobody joined', empty, at()),
    build('waiting', 'Waiting between questions', waiting, at()),
    build('setlist-trivia', 'Setlist: Trivia, question 2 of 3', setlistTrivia, at()),
    build('delay', 'Arm delay', delay, at()),
    build('open', 'Question open', open, at({ open: true })),
    build('shown-reading', 'Shown question, reading', shownReading, at({ open: true })),
    build('quizbowl-reading', 'Quizbowl-lite, first fragment', quizbowlReading, at({ open: true })),
    build('setlist-quizbowl', 'Setlist: Quizbowl-lite, question 1 of 2', setlistQuizbowl, at({ open: true })),
    build('collecting', 'Collecting buzzes', collecting, at({ open: true })),
    build('leader-answering', 'Leader answering', answering, at()),
    { ...build('answering-reactions', 'Ada answering, a two-row timeline, the room reacting', answeringTwoRows, at()), reactions: reacting(6), practiceNow: PULSE_NOW },
    phonesOf(build('answering-crowd', 'Ada answering, six-player photo finish on the timeline', answeringCrowd, at()), 'ada', 'bo'),
    { ...build('correct-reactions', 'Correct award, nine reactions', correct, at()), reactions: reacting(9), practiceNow: PULSE_NOW },
    build('correct', 'Correct award', correct, at()),
    build('wrong-hold', 'Wrong answer hold', wrong, at({ settled: true })),
    build('rebound', 'Rebound with lockout', rebound, at({ open: true })),
    { ...build('rebound-reactions', 'Rebound with lockout, eight reactions', rebound, at({ open: true })), reactions: reacting(8), practiceNow: PULSE_NOW },
    build('teams-miss', 'Teams, Red misses', teamsMiss, at({ settled: true })),
    build('teams-lockout', 'Teams rebound, Red out', teamsLockout, at({ open: true })),
    build('new-leader', 'Correct award, Bo takes the lead', newLeader, at()),
    build('dead-armed', 'Time up with no buzz, no answer shown', deadArmed, at({ retired: true })),
    build('dead-armed-answer', 'Time up with no buzz, the answer shown', deadArmedAnswer, at({ retired: true })),
    build('dead-read', 'A read question dies, no answer shown', deadRead, at({ retired: true })),
    build('dead-read-answer', 'A read question dies, the answer shown', deadReadAnswer, at({ retired: true })),
    build('frozen', 'Frozen by an item', frozen, at({ open: true })),
    build('duel', 'Duel selection', duel, at()),
    build('faceoff', 'Face-off seated', faceoff, at()),
    two(build('duel-open-vote', 'Duel opens, the room votes, no votes yet', opening('vote'), at())),
    two(build('duel-open-volunteer', 'Duel opens, volunteers, nobody in yet', opening('volunteer-backoff'), at())),
    two(build('duel-open-host', 'Duel opens, the host picks', opening('host-pick'), at())),
    two(build('duel-open-after-dead', 'Duel opens over a question nobody got, no votes yet', duelAfterDead, at({ retired: true }))),
    two(build('duel-six', 'Duel votes, six to choose from', six, at())),
    two(build('duel-volunteer-in', 'Duel volunteers, two in', volunteerIn, at())),
    two(build('duel-volunteers-in', 'Duel volunteers, three in', volunteering, at())),
    two(build('duel-volunteers-drawn', 'Duel volunteers drawn at random, three in', drawing, at())),
    two(build('duel-seated', 'Duel seated, standing by', seated, at())),
    two(build('duel-buzzers-open', 'Duel question, buzzers open', duelOpen, at({ open: true }))),
    two(build('duel-answering', 'Duel question, Ada answering', duelAnswering, at())),
    two(build('duel-miss', 'Duel question, Ada misses', duelMiss, at({ open: true }))),
    two(build('duel-rebound', 'Duel rebound, Rick may buzz', duelMiss, at({ open: true, retired: true }))),
    phonesOf(build('duel-dead-after-miss', 'Duel, Ada misses and time runs out on Rick', duelDead, at({ retired: true })), 'rick', 'ada', 'sam'),
    two(build('duel-win', 'Duel won on the rebound', duelWin, at())),
    two(build('duel-both-missed', 'Duel, both missed', duelBoth, at({ retired: true }))),
    two(build('duel-both-missed-answer', 'Duel, both missed, the answer shown', duelBothAnswer, at({ retired: true }))),
    two(build('duel-teams-voting', 'Teams duel, each side votes', teamsVoting, at())),
    two(build('duel-teams', 'Teams duel seated', duelTeams, at())),
    build('setlist-complete', 'Setlist complete', spent, at()),
    build('finale-third', 'Finale, 3rd called', third, at()),
    build('finale-second', 'Finale, 2nd called', second, at()),
    build('choice-next', 'Next question, multiple choice coming up', choiceNext, at()),
    build('choice-listening', 'Choice question, reading before options appear', choiceListening, at()),
    build('choice-picking', 'Choice question, picking', picking, at({ open: true })),
    (() => {
      const s = build('choice-selected', 'Choice question, option highlighted before Lock in', picking, at({ open: true }))
      return { ...s, phones: s.phones.map((p) => p.playerId === 'di' ? { ...p, selected: 2 } : p) }
    })(),
    build('choice-closing', 'Choice question, last three seconds', closing, at({ open: true })),
    build('choice-reveal', 'Choice question, revealed, two right', revealed, at()),
    build('choice-reveal-one', 'Choice question, revealed, one right', revealedOne, at()),
    build('choice-reveal-seven', 'Choice question, revealed, seven right', revealedSeven, at()),
    build('choice-reveal-nobody', 'Choice question, revealed, nobody right, a long answer', revealedNobody, at()),
    build('choice-reveal-playing', 'Choice question, the reveal still playing', revealedOne, at({ revealing: 'dark' })),
    build('closest-listening', 'Closest question, reading before guessing opens', closestListening, at()),
    build('closest-guessing', 'Closest question, guessing', guessing, at({ open: true })),
    build('closest-reveal', 'Closest question, revealed', lined, at()),
    build('closest-crowd', 'Closest question, a tied crowd', tied, at()),
    build('landslide-listening', 'Landslide, the rule read out', climbListening, at()),
    build('landslide-statement', 'Landslide, a statement up', climbLooking, at({ open: true })),
    build('landslide-warning', 'Landslide, the last three seconds', climbWarning, at({ open: true })),
    build('landslide-called', 'Landslide, the first climber up and two more questions', climbCalled, at({ open: true })),
    build('landslide-over', 'Landslide, swept, with two waves up', climbOver, at()),
    build('landslide-nobody', 'Landslide, nobody up', climbLost, at()),
    build('order-listening', 'In order, prompt read before the four cards drop', orderListening, at()),
    build('order-ordering', 'In order, four shuffled cards up and phones stamping', orderOrdering, at({ open: true })),
    build('order-reveal-turn1', 'In order reveal, first place turned and survivors lit', orderRevealTurn1, at({ revealing: 'dark' })),
    build('order-reveal-perfect', 'In order reveal, perfect winners and partial credit', orderRevealPerfect, at()),
    build('order-reveal-partial', 'In order reveal, nobody perfect, partial credit only', orderRevealPartial, at()),
    build('order-reveal-none', 'In order reveal, nobody scored', orderRevealNone, at()),
    build('order-reveal-crowd', 'In order reveal, ten players including a long name', orderCrowd, at()),
    build('name-listening', 'Not said yet, the category read out', nameListening, at()),
    nameNamingScenario,
    build('name-reveal', 'Not said yet, time up with six missed', nameReveal, at()),
    build('name-crowd', 'Not said yet, eight players on Africa (54 items)', nameCrowd, at()),
    build('link-early', 'Missing link, two cards up and one early lock', linkEarly, at({ open: true })),
    build('link-hold', 'Missing link, three cards up and fourth card holding', linkHold, at({ open: true })),
    build('link-reveal', 'Missing link, revealed with right pay and wrong quotes', linkReveal, at()),
    build('link-crowd', 'Missing link, eight players revealed', linkCrowd, at()),
    build('pin-listening', 'Pin it, question read before globes open', pinListening, at()),
    build('pin-pinning', 'Pin it, globes spinning and two players locked', pinPinning, at({ open: true })),
    build('pin-image', 'Pin it, skyline landmark photo with globe and atlas', pinImage, at({ open: true })),
    build('pin-reveal-world', 'Pin it reveal, pins dropped at world scale during two-second hold', pinRevealWorld, at({ revealing: 'dark' })),
    build('pin-reveal-winners', 'Pin it reveal, zoomed into Mali with ring and winners', pinRevealWinners, at()),
    build('pin-reveal-none', 'Pin it reveal, nobody placed a pin', pinRevealNone, at()),
    build('pin-reveal-crowd', 'Pin it reveal, eight players on the atlas', pinRevealCrowd, at()),
    build('ink-lobby', 'Ink teams forming', inkState('ready'), at()),
    ink('ink-choosing', 'Ink word choice', (game) => {
      game.play('di', { kind: 'pickWord', index: 2, at: 0 })
    }),
    ink('ink-choose-open', 'Ink ask or guess vote, no votes yet', (game) => {
      game.chooseWord()
    }),
    ink('ink-choose', 'Ink ask or guess vote', (game) => {
      game.chooseWord()
      game.vote('ask', [game.guessers()[0]])
    }),
    ink('ink-choose-split', 'Ink ask or guess vote, split', (game) => {
      game.chooseWord()
      game.vote('ask', [game.guessers()[0]]).vote('guess', [game.guessers()[1]])
    }),
    ink('ink-choose-five', 'Ink ask or guess vote, five guessers', (game) => {
      game.chooseWord()
      game.vote('ask', ['bo', 'gus', 'hal']).vote('guess', ['cy'])
    }, undefined, INK_CROWD),
    ink('ink-choose-long-names', 'Ink ask or guess vote, five guessers with long names', (game) => {
      game.chooseWord()
      game.vote('ask', ['bo', 'gus', 'hal']).vote('guess', ['cy'])
    }, { ...INK_LONG_NAMES, gus: 'Christabel', hal: 'Montgomery', ivy: 'Persephone Ottoline' }, INK_CROWD),
    inkDecided(ink('ink-choose-decided', 'Ink ask or guess vote, the deciding vote held', (game) => {
      game.chooseWord().vote('ask')
    })),
    inkDecided(ink('ink-guess-decided-letter', 'Ink guess vote held, the first letter already typed', (game) => {
      game.chooseWord().vote('guess')
      game.spell(1)
    })),
    inkDecided(ink('ink-miss-then-decided', 'Ink vote decided during a miss, held once the miss ends', (game) => {
      game.chooseWord()
      game.clueTurn()
      game.clueTurn()
      game.leavePeek()
      game.vote('guess')
      game.spell(2)
      game.missLetter()
      game.leavePeek()
      game.vote('ask')
    }), NOW - 1_200),
    ink('ink-choose-no-ask', 'Ink vote with one prompt left and the redraw spent: Guess alone', (game) => {
      game.chooseWord().spendHand()
    }),
    ink('ink-choose-redraw', 'Ink vote with one prompt left and the redraw unspent: Guess or Redraw', (game) => {
      game.chooseWord().spendHand(false)
      game.vote('redraw', [game.guessers()[0]])
    }),
    inkDecided(ink('ink-choose-forced', 'Ink split vote, forced: the leading vote held', (game) => {
      game.chooseWord()
      game.vote('ask', [game.guessers()[0]]).vote('guess', [game.guessers()[1]])
      game.play(game.guessers()[1], { kind: 'force', at: 0 })
    })),
    ink('ink-offer', 'Ink prompt offer', (game) => {
      game.chooseWord().vote('ask')
    }),
    ink('ink-offer-one', 'Ink prompt offer, one of two picked', (game) => {
      game.chooseWord().vote('ask')
      game.vote(game.pair(0), [game.guessers()[0]])
    }),
    ink('ink-offer-differ', 'Ink prompt offer, two different pairs', (game) => {
      game.chooseWord().vote('ask')
      game.vote(game.pair(0), [game.guessers()[0]]).vote(game.pair(1), [game.guessers()[1]])
    }),
    ink('ink-offer-five', 'Ink prompt offer, five guessers', (game) => {
      game.chooseWord().vote('ask')
      game.vote(game.pair(0), ['bo', 'hal']).vote(game.pair(1), ['cy'])
    }, undefined, INK_CROWD),
    inkDecided(ink('ink-offer-decided', 'Ink prompt offer, the deciding pick held', (game) => {
      game.chooseWord().vote('ask')
      game.vote(game.pair(0))
    })),
    ink('ink-keep', 'Ink writer keeps a prompt', (game) => {
      game.chooseWord().offer()
    }),
    ink('ink-clue', 'Ink clue in progress', (game) => {
      game.chooseWord().ask()
      game.stroke(game.writer())
    }),
    ink('ink-clue-stopped', 'Ink clue stopped', (game) => {
      game.chooseWord().ask()
      game.stroke(game.writer())
      game.play(game.guessers()[0], { kind: 'stop', at: 0 })
    }),
    ink('ink-guess-blank', 'Ink guess before the first letter', (game) => {
      game.chooseWord()
      game.clueTurn()
      game.clueTurn()
      game.leavePeek()
      game.vote('guess')
    }),
    ink('ink-guess', 'Ink guess in progress', (game) => {
      game.chooseWord()
      game.clueTurn()
      game.clueTurn()
      game.leavePeek()
      game.vote('guess')
      game.spell(2)
    }),
    ink('ink-guess-missed', 'Ink guess missed', (game) => {
      game.chooseWord()
      game.clueTurn()
      game.clueTurn()
      game.leavePeek()
      game.vote('guess')
      game.spell(2)
      game.missLetter()
    }),
    ink('ink-long-names', 'Ink with long names', (game) => {
      game.chooseWord()
      game.clueTurn()
      game.clueTurn()
      game.leavePeek()
      game.vote('guess')
      game.spell(2)
    }, INK_LONG_NAMES),
    build('ink-lobby-long-names', 'Ink teams forming, long names', inkState('ready', INK_LONG_NAMES), at()),
    ink('ink-peek', 'Ink peek pick', (game) => {
      game.chooseWord()
      for (let i = 0; i < 6; i++) game.clueTurn()
    }),
    ink('ink-over', 'Ink word found', (game) => {
      game.chooseWord()
      game.clueTurn()
      game.clueTurn()
      game.leavePeek()
      game.vote('guess')
      game.spell(Infinity)
    }),
    ink('ink-peek-write', 'Ink writer adds a peek letter', (game) => {
      game.chooseWord()
      for (let i = 0; i < 6; i++) game.clueTurn()
      const step = game.view.step
      if (step.at === 'peekPick') game.vote(step.targets[0])
    }),
    ink('ink-over-none', 'Ink pad full, both teams lose', (game) => {
      game.chooseWord()
      for (let i = 0; i < 16; i++) game.clueTurn()
    }),
    inkDiscardFull,
    inkMissHeld,
    build('sketch-lobby', 'Sketch lobby', sketchState(sketchSession('ready')), at()),
    sketch('sketch-choosing', 'Sketch word choice', () => {}),
    sketch('sketch-drawing-empty', 'Sketch drawing, before the first stroke', (game) => {
      game.pick().wait(1)
    }),
    sketch('sketch-drawing-cleared', 'Sketch drawing, the canvas cleared after the first strokes', (game) => {
      game.pick().draw().play(game.drawer, { kind: 'clear' }).wait(5)
    }),
    sketch('sketch-drawing', 'Sketch drawing, guesses flying', (game) => {
      game.pick().wait(3).draw()
      game.misses(4).guess(game.guessers[2], game.word).wait(20)
      game.close(game.guessers[0]).misses(6).guess(game.guessers[4], game.word).wait(24)
    }),
    sketch('sketch-drawing-long', 'Sketch drawing, long names', (game) => {
      game.pick().wait(3).draw()
      game.misses(3).guess(game.guessers[1], game.word).wait(10)
    }, SKETCH_PLAYERS.map((player, i) => ({ ...player, name: ['Alexandrina', 'Bartholomew', 'Clementine', 'Dominique', 'Evangeline', 'Ferdinand'][i] }))),
    sketch('sketch-drawing-late', 'Sketch drawing, the last third of the turn', (game) => {
      game.pick().draw().misses(5).guess(game.guessers[3], game.word).wait(60)
    }),
    sketch('sketch-drawing-last', 'Sketch drawing, three seconds left', (game) => {
      game.pick().draw().misses(5).guess(game.guessers[3], game.word).wait(77)
    }),
    sketch('sketch-reveal-time', 'Sketch time ran out', (game) => {
      game.pick().draw().misses(9).guess(game.guessers[1], game.word).wait(80)
    }),
    sketch('sketch-reveal-all', 'Sketch everyone got it', (game) => {
      game.pick().draw().misses(3)
      for (const [i, id] of game.guessers.entries()) game.wait(2 + i).guess(id, game.word)
    }),
    sketch('sketch-reveal-count', 'Sketch reveal, the points counted and a new leader lit', (game) => {
      game.pick().draw().misses(3)
      for (const [i, id] of game.guessers.entries()) game.wait(2 + i).guess(id, game.word)
      game.wait(4.5)
    }),
    sketch('sketch-reveal-pass', 'Sketch drawer passed', (game) => {
      game.pick().draw().misses(2).play(game.drawer, { kind: 'pass' })
    }),
    sketch('sketch-reveal-none', 'Sketch time ran out, nobody got it', (game) => {
      game.pick().draw().misses(5).wait(80)
    }),
    sketch('sketch-drawing-crowd', 'Sketch drawing, twelve players', (game) => {
      game.pick().wait(3).draw()
      game.misses(6).guess(game.guessers[2], game.word).wait(20)
    }, SKETCH_CROWD),
    sketch('sketch-drawing-crowd-got', 'Sketch drawing, twelve players, ten got it', (game) => {
      game.pick().wait(2).draw().misses(4)
      for (const id of game.guessers.slice(0, 10)) game.wait(1).guess(id, game.word)
      game.misses(3)
    }, SKETCH_CROWD),
    sketch('sketch-reveal-crowd', 'Sketch twelve players, all eleven got it', (game) => {
      game.pick().wait(2).draw().misses(4)
      for (const id of game.guessers) game.wait(1).guess(id, game.word)
    }, SKETCH_CROWD),
    sketch('sketch-drawing-two-left', 'Sketch drawing, four got it and two still guessing', (game) => {
      game.pick().wait(2).draw().misses(5)
      for (const id of game.guessers.slice(0, 4)) game.wait(2).guess(id, game.word)
      game.misses(2)
    }, SKETCH_CROWD.slice(0, 7)),
    sketch('sketch-drawing-long-names', 'Sketch drawing, long names, four got it and two still guessing', (game) => {
      game.pick().wait(2).draw().misses(5)
      for (const id of game.guessers.slice(0, 4)) game.wait(2).guess(id, game.word)
      game.misses(2)
    }, SKETCH_LONG),
    sketch('sketch-choosing-next', 'Sketch twelve players, the next drawer choosing after a turn', (game) => {
      game.pick().wait(2).draw().misses(4)
      for (const id of game.guessers.slice(0, 8)) game.wait(1).guess(id, game.word)
      game.wait(80)
    }, SKETCH_CROWD),
    build('sketch-results', 'Sketch results', sketchResults, at()),
    build('sketch-results-long', 'Sketch results, one winner with an eleven-letter name', sketchState(sketchResults.minigame!, SKETCH_MAXI), at()),
    build('sketch-results-crowd', 'Sketch results, twelve players', sketchState(sketchSession('results',
      SKETCH_CROWD.map((player, i) => ({ playerId: player.id, points: Math.max(0, 640 - i * 57), shots: 0 })), SKETCH_CROWD), SKETCH_CROWD), at()),
    build('sketch-results-tie', 'Sketch results, two long names share the win', sketchState(sketchSession('results',
      SKETCH_LONG.map((player, i) => ({ playerId: player.id, points: [500, 500, 340, 310, 280, 250, 220][i], shots: 0 })), SKETCH_LONG), SKETCH_LONG), at()),
    build('sketch-results-none', 'Sketch results, nobody scored', sketchState(sketchSession('results',
      ['ada', 'bo', 'cy', 'di', 'eve', 'fay'].map((playerId) => ({ playerId, points: 0, shots: 0 })))), at()),
    ...matchScenarios,
    ...pokerScenarios,
    emptyLobbyScenario,
    arrivalScenario('lobby-crowd', 'Arrival lobby, twelve players, long names', lobby(crowd, ['p0', 'p2', 'p3', 'p10', 'p11'])),
    arrivalScenario('lobby-own-pulse', 'Arrival lobby, own accepted pulse', lobby(base().players, ['ada']), {
      practice: pulses(['ada', PULSE_NOW - 150]), practiceNow: PULSE_NOW,
    }),
    arrivalScenario('lobby-simultaneous', 'Arrival lobby, simultaneous pulses', lobby(base().players, ['ada', 'bo', 'cy']), {
      practice: pulses(['ada', PULSE_NOW - 200], ['bo', PULSE_NOW - 120], ['cy', PULSE_NOW - 40]), practiceNow: PULSE_NOW,
    }),
    arrivalScenario('lobby-tested-reconnected', 'Arrival lobby, tested phone back with no pulse', lobby(base().players, ['ada', 'bo']), {
      practice: pulses(), practiceNow: PULSE_NOW,
    }),
    disconnectedScenario,
    cut(build('phone-reconnecting', 'Question open, phones reconnecting', open, at({ open: true }))),
    cut(build('phone-reconnecting-pressed', 'Collecting, phones reconnecting with a press held', collecting, at({ open: true }))),
    arrivalScenario('intro-trivia', 'Introduction, Trivia first block', introTrivia),
    arrivalScenario('intro-minigame', 'Introduction, minigame first block', introMinigame),
    arrivalScenario('intro-over-verdict', 'Introduction over a retained verdict', introOverVerdict),
    arrivalScenario('intro-over-choice', 'Introduction over a retained choice reveal', introOverChoice),
    phonesOf(build('title-quiz-first', 'Title card, a quiz block first, three players', titleQuiz, at()), 'ada'),
    build('title-empty', 'Title card with nobody joined yet', titleEmpty, at()),
    phonesOf(build('title-tug-ready', 'Title card, Tug of war sides, four of six ready', titleTug, at()), 'rick', 'nia'),
    phonesOf(build('title-bow-ready', 'Title card, Bow, one of six ready', titleBow, at()), 'rick'),
    phonesOf(build('title-tank-crews', 'Title card, Tank crews, twelve players', titleTank, at()), 'ada', 'maximilianus'),
    phonesOf(build('title-ink-picking', 'Title card, Phantom Ink with two still picking', titleInk, at()), 'eve', 'ada'),
    phonesOf(build('title-poker', 'Title card, Poker with eight seated', titlePoker, at()), 'cy'),
    phonesOf(build('title-sketch-long', 'Title card, Sketch in a nine-block running order, twelve players', titleSketch, at()), 'maximilianus'),
    beatAt('scores-rows', 'Scores beat after Tug of war, rows', tugBeat, 'rows'),
    beatAt('scores-count', 'Scores beat after Tug of war, count', tugBeat, 'count', true),
    beatAt('scores-climb', 'Scores beat after Tug of war, climb', tugBeat, 'climb'),
    beatAt('scores-leader', 'Scores beat after Tug of war, a new leader called', tugBeat, 'call', true),
    beatAt('scores-twelve', 'Scores beat, twelve players climbing', crowdBeat, 'climb'),
    beatAt('scores-tie', 'Scores beat, a fresh tie at the top', tieBeat, 'call'),
    beatAt('scores-result', 'Scores beat after Poker, no points paid', pokerBeat, 'call', true),
    beatAt('scores-sketch', 'Scores beat after Sketch, every player paid', sketchBeat, 'call', true),
    beatAt('scores-state', 'Scores beat, the leader holds', stateBeat, 'call'),
    beatAt('scores-team', 'Scores beat on a team night', teamBeat, 'call', true),
    ...Object.values(extensionReviews).flatMap((review) => review({ NOW, EIGHT, LATE, base, build, at, withStakes, withPhones })),
  ]
}
