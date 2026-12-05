import type { State } from './protocol.ts'

export function room(): State {
  return {
    grouping: 'solo',
    readingActive: false,
    players: [
      { id: 'a', name: 'Ada', hue: 1, connected: true },
      { id: 'b', name: 'Bo', hue: 2, connected: false },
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
