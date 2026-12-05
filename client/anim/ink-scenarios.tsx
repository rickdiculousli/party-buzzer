import { useEffect, useState } from 'preact/hooks'
import type { InkPoint, InkRowView, InkShared, MinigameFrame, State } from '../../shared/protocol.ts'
import { InkBoard } from '../InkBoard.tsx'
import type { Scenario } from './scenarios.tsx'

const SWAP_MS = 600
const WORD = 'SNOWMAN'
const PLAYERS = [['ada', 'Ada'], ['bo', 'Bo'], ['cy', 'Cy'], ['di', 'Di'], ['eve', 'Eve'], ['fay', 'Fay']]
const ARCH: InkPoint[] = [[0.12, 0.78], [0.14, 0.4], [0.2, 0.22], [0.28, 0.24], [0.32, 0.45], [0.33, 0.78]]

const room = (): State => ({
  grouping: 'solo', teams: [], scores: {},
  players: PLAYERS.map(([id, name]) => ({ id, name, connected: true })),
  minigame: {
    id: 'ink', matchId: 'anim-ink', phase: 'playing', options: { durationSec: 0, seed: 1 },
    participants: PLAYERS.map(([id]) => id),
    lobby: { teams: { ada: 'sun', bo: 'sun', cy: 'sun', di: 'moon', eve: 'moon', fay: 'moon' }, volunteers: [], ready: [] },
  },
} as unknown as State)

const blank = (): InkRowView => ({ kind: null, strokes: [], strikes: [], ended: false, letters: [] })
const clue = (author: string): InkRowView => ({ ...blank(), kind: 'clue', strokes: [{ points: ARCH, author }], ended: false })
const guess = (letters: string, end: Partial<InkRowView> = {}): InkRowView => ({ ...blank(), kind: 'guess', letters: [...letters], ...end })
const page = (...rows: InkRowView[]) => [...rows, ...Array.from({ length: 8 - rows.length }, blank)]

function frame(view: Pick<InkShared, 'turn' | 'row' | 'step' | 'pad'>): MinigameFrame {
  return {
    id: 'ink', role: 'board', matchId: 'anim-ink', tick: 0, serverTime: 0,
    roster: { sun: { writer: 'ada', guessers: ['bo', 'cy'] }, moon: { writer: 'di', guessers: ['eve', 'fay'] } },
    live: [], discard: { sun: [], moon: [] }, deck: 20, secret: WORD,
    ...view,
  }
}

function InkReplay({ lead, from, to }: { lead: boolean; from: MinigameFrame; to: MinigameFrame }) {
  const [state] = useState(room)
  const [shown, setShown] = useState(from)
  useEffect(() => {
    setShown(from)
    if (lead) return
    const timer = setTimeout(() => setShown(to), SWAP_MS)
    return () => clearTimeout(timer)
  }, [lead])
  return <div class="harness-ink">
    <InkBoard state={state} frame={shown} now={() => performance.now()} touches={[]} join={false} />
  </div>
}

const SUN_WRITING = frame({ turn: 'sun', row: 1, step: { at: 'clue', stopped: true }, pad: { sun: page(clue('ada'), clue('ada')), moon: page(clue('di')) } })
const MOON_VOTING = frame({ turn: 'moon', row: 1, step: { at: 'choose', canRedraw: true }, pad: { sun: page(clue('ada'), { ...clue('ada'), ended: true }), moon: page(clue('di')) } })
const SUN_GUESSING = (letters: string) => frame({ turn: 'sun', row: 1, step: { at: 'guess', holder: 'bo' }, pad: { sun: page(clue('ada'), guess(letters)), moon: page(clue('di')) } })
const MOON_AFTER_MISS = frame({ turn: 'moon', row: 1, step: { at: 'choose', canRedraw: true }, pad: { sun: page(clue('ada'), guess('SNZ', { wrong: true, ended: true })), moon: page(clue('di')) } })
const SUN_WON = frame({ turn: 'sun', row: 1, step: { at: 'over', winner: 'sun' }, pad: { sun: page(clue('ada'), guess(WORD, { won: true, ended: true })), moon: page(clue('di')) } })
const FULL = (step: InkShared['step']) => frame({ turn: 'moon', row: 7, step, pad: { sun: page(...Array.from({ length: 8 }, () => ({ ...clue('ada'), ended: true }))), moon: page(...Array.from({ length: 7 }, () => ({ ...clue('di'), ended: true }))) } })

export const INK_SCENARIOS: Scenario[] = [
  { id: 'ink-turn-cross', family: 'Minigames', label: 'Phantom Ink: the turn crosses', subject: '.ink-board', dials: [],
    note: 'Sun ends a clue; the light crosses to Moon’s set: Sun’s ring fades and its set dims while Moon’s set brightens and takes its ring. The headline and the strip change with it.',
    render: (lead) => <InkReplay lead={lead} from={SUN_WRITING} to={MOON_VOTING} /> },
  { id: 'ink-miss-hold', family: 'Minigames', label: 'Phantom Ink: a wrong letter holds', subject: '.ink-board', dials: [],
    note: 'Bo types a wrong third letter. The server already gives Moon the turn; the board holds Sun for one second: its set takes the tally ring, a flare cools over the hold, the guess row shakes once and the headline reads SUN · MISSED. Then the light crosses to Moon.',
    render: (lead) => <InkReplay lead={lead} from={SUN_GUESSING('SN')} to={MOON_AFTER_MISS} /> },
  { id: 'ink-win', family: 'Minigames', label: 'Phantom Ink: the word is found', subject: '.ink-board', dials: [],
    note: 'Bo types the last letter. A scrim dims the sets, the word spells out in brass a letter at a time, SUN WINS drops under it and the team’s names rise one after another, the writer with the pen.',
    render: (lead) => <InkReplay lead={lead} from={SUN_GUESSING('SNOWMA')} to={SUN_WON} /> },
  { id: 'ink-none', family: 'Minigames', label: 'Phantom Ink: nobody found it', subject: '.ink-board', dials: [],
    note: 'Moon ends the last clue on a full pad. Both sets dim and the word appears at once in chalk under "Nobody found it".',
    render: (lead) => <InkReplay lead={lead} from={FULL({ at: 'clue', stopped: true })} to={FULL({ at: 'over', winner: null })} /> },
]
