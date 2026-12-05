import { useEffect, useMemo, useState } from 'preact/hooks'
import type { InkPoint, InkRowView, InkShared, MinigameFrame, State } from '../../shared/protocol.ts'
import { InkBoard } from '../InkBoard.tsx'
import { NowCard, VotePips, VoteRow } from '../InkParts.tsx'
import type { Scenario } from './scenarios.tsx'

const SWAP_MS = 600
const WORD = 'SNOWMAN'
const PLAYERS = [['ada', 'Ada'], ['bo', 'Bo'], ['cy', 'Cy'], ['di', 'Di'], ['eve', 'Eve'], ['fay', 'Fay']]
const ARCH: InkPoint[] = [[0.12, 0.78], [0.14, 0.4], [0.2, 0.22], [0.28, 0.24], [0.32, 0.45], [0.33, 0.78]]

const room = (): State => ({
  grouping: 'solo', teams: [], scores: {},
  players: PLAYERS.map(([id, name], i) => ({ id, name, hue: i + 1, connected: true })),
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

function frame(view: Pick<InkShared, 'turn' | 'row' | 'step' | 'pad'> & Partial<Pick<InkShared, 'ballot'>>): MinigameFrame {
  return {
    id: 'ink', role: 'board', matchId: 'anim-ink', tick: 0, serverTime: 0,
    roster: { sun: { writer: 'ada', guessers: ['bo', 'cy'] }, moon: { writer: 'di', guessers: ['eve', 'fay'] } },
    live: [], discard: { sun: [], moon: [] }, deck: 20, secret: WORD, miss: null, ballot: null, decided: null,
    ...view,
  }
}

function InkReplay({ lead, from, to, miss }: { lead: boolean; from: MinigameFrame; to: MinigameFrame | MinigameFrame[]; miss?: boolean }) {
  const [state] = useState(room)
  const [shown, setShown] = useState(from)
  useEffect(() => {
    setShown(from)
    if (lead) return
    const stamp = (next: MinigameFrame) => {
      const at = performance.now()
      if (miss) return { ...next, miss: { team: 'sun', row: 1, holder: 'bo', at } } as MinigameFrame
      return 'decided' in next && next.decided ? { ...next, decided: { ...next.decided, at } } : next
    }
    const timers = [to].flat().map((next, i) => setTimeout(() => setShown(stamp(next)), SWAP_MS * (i + 1)))
    return () => timers.forEach(clearTimeout)
  }, [lead])
  return <div class="harness-ink">
    <InkBoard state={state} frame={shown} now={() => performance.now()} touches={[]} join={false} />
  </div>
}

const SUN_WRITING = frame({ turn: 'sun', row: 1, step: { at: 'clue', stopped: true }, pad: { sun: page(clue('ada'), clue('ada')), moon: page(clue('di')) } })
const NO_VOTES = { votes: [], leading: null }
const MOON_VOTING = frame({ turn: 'moon', row: 1, step: { at: 'choose', options: ['ask', 'guess', 'redraw'] }, ballot: NO_VOTES, pad: { sun: page(clue('ada'), { ...clue('ada'), ended: true }), moon: page(clue('di')) } })
const MOON_VOTED = { ...MOON_VOTING, ballot: { votes: [{ player: 'eve', choice: 'ask' }], leading: 'ask' } } as MinigameFrame
const MOON_DECIDED = { ...MOON_VOTING, step: { at: 'offer' }, ballot: { picked: [], same: true }, decided: { step: { at: 'choose', options: ['ask', 'guess', 'redraw'] }, ballot: { votes: [{ player: 'eve', choice: 'ask' }, { player: 'fay', choice: 'ask' }], leading: 'ask' }, at: 0 } } as MinigameFrame
const SUN_GUESSING = (letters: string) => frame({ turn: 'sun', row: 1, step: { at: 'guess', holder: 'bo' }, pad: { sun: page(clue('ada'), guess(letters)), moon: page(clue('di')) } })
const MOON_AFTER_MISS = frame({ turn: 'moon', row: 1, step: { at: 'choose', options: ['ask', 'guess', 'redraw'] }, ballot: NO_VOTES, pad: { sun: page(clue('ada'), guess('SNZ', { wrong: true, ended: true })), moon: page(clue('di')) } })
const SUN_KEEPING = frame({ turn: 'sun', row: 1, step: { at: 'keep' }, pad: { sun: page(clue('ada')), moon: page(clue('di')) } })
const SUN_WRITING_LIVE = { ...frame({ turn: 'sun', row: 1, step: { at: 'clue', stopped: false }, pad: { sun: page(clue('ada')), moon: page(clue('di')) } }), live: [{ player: 'ada', team: 'sun', row: 1, points: ARCH.slice(0, 4) }] } as MinigameFrame
const PEEK_PAD = { sun: page(clue('ada'), clue('ada'), clue('ada')), moon: page(clue('di'), clue('di'), clue('di')) }
const SUN_PEEK_PICK = frame({ turn: 'sun', row: 3, step: { at: 'peekPick', targets: ['sun:0', 'sun:1', 'sun:2', 'moon:0', 'moon:1', 'moon:2'] }, pad: PEEK_PAD })
const SUN_PEEK_WRITE = { ...frame({ turn: 'sun', row: 3, step: { at: 'peekWrite', team: 'moon', row: 1, from: 1 }, pad: PEEK_PAD }), live: [{ player: 'di', team: 'moon', row: 1, points: [[0.42, 0.3], [0.42, 0.78], [0.5, 0.78]] }] } as MinigameFrame
const SUN_WON = frame({ turn: 'sun', row: 1, step: { at: 'over', winner: 'sun' }, pad: { sun: page(clue('ada'), guess(WORD, { won: true, ended: true })), moon: page(clue('di')) } })
const FULL = (step: InkShared['step']) => frame({ turn: 'moon', row: 7, step, pad: { sun: page(...Array.from({ length: 8 }, () => ({ ...clue('ada'), ended: true }))), moon: page(...Array.from({ length: 7 }, () => ({ ...clue('di'), ended: true }))) } })

const ROOM = { grouping: 'solo', teams: [], players: [] } as unknown as State
const CHOICES = [['ask', 'Ask', 'Ivy writes a clue'], ['guess', 'Guess', 'Spell the secret word']] as const

function InkTurn({ lead }: { lead: boolean }) {
  const at = useMemo(() => performance.now(), [lead])
  const votes = lead ? [] : [{ player: 'bo', choice: 'ask' }, { player: 'cy', choice: 'guess' }]
  const touches = lead ? [] : [{ playerId: 'cy', name: 'Cy', target: 'vote:guess', x: 0.4, y: 0.5, at }]
  return <main class="ink-phone ink-phone--sun" style={{ height: '35rem', width: '22.5rem', margin: '3rem auto 0', minHeight: 0 }}>
    <NowCard mine={!lead} text={lead ? 'Moon is voting: ask or guess.' : 'Vote: Ask for a clue, or Guess the word.'}>
      <span class="chip ink-team-chip ink-team-chip--sun">Sun · Guesser</span>
    </NowCard>
    <div class="ink-vote">
      {CHOICES.map(([choice, title, note]) => (
        <VoteRow key={choice} state={ROOM} self="bo" target={`vote:${choice}`} touches={touches} onTouch={() => {}}
          selected={!lead && choice === 'ask'} onPress={() => {}}
          pips={<VotePips state={ROOM} votes={votes} choice={(c) => c === choice} />}>
          <span class="ink-vote-row__title">{title}</span>
          <span class="ink-vote-row__note">{note}</span>
        </VoteRow>
      ))}
    </div>
  </main>
}


export const INK_SCENARIOS: Scenario[] = [
  { id: 'ink-turn-cross', family: 'Minigames', label: 'Phantom Ink: the turn crosses', subject: '.ink-board', dials: [],
    note: 'Sun ends a clue; the light crosses to Moon’s set: Sun’s ring fades and its set dims while Moon’s set brightens and takes its ring. The monitor closes and Moon’s ballot tunes in in its place, ASK, GUESS and REDRAW in full chalk, and the line under the head reads “Eve and Fay vote: ask Di for a clue, guess the word, or redraw the hand.”; the call stays stacked at its left and reads MOON / ASK OR GUESS, in the same fade as the rings.',
    render: (lead) => <InkReplay lead={lead} from={SUN_WRITING} to={MOON_VOTING} /> },
  { id: 'ink-miss-hold', family: 'Minigames', label: 'Phantom Ink: a wrong letter holds', subject: '.ink-board', dials: [],
    note: 'Bo types a wrong third letter. The server already gives Moon the turn; the board holds Sun for one second: its set takes the tally ring, a flare cools over the hold, the monitor shows the guess with the wrong letter struck in red, takes a tally bezel and a flare that cools over the hold, its signal shakes once, and the call reads SUN / MISSED. Then the monitor closes, the light crosses to Moon and Moon’s ballot opens where the monitor stood.',
    render: (lead) => <InkReplay lead={lead} miss from={SUN_GUESSING('SN')} to={MOON_AFTER_MISS} /> },
  { id: 'ink-vote-lands', family: 'Minigames', label: 'Phantom Ink: a vote lands and decides', subject: '.ink-ballot', dials: [],
    note: 'Moon votes ask or guess. The ballot stands in the monitor’s place in Moon’s bezel: ASK, GUESS and REDRAW in full chalk, evenly spaced. Eve votes Ask: her name pops in under ASK in her colour, ASK takes a rule in Moon’s colour while GUESS and REDRAW step down to 60%, and the line under the head reads “Waiting for Fay.”. Fay votes Ask and decides it: her name pops in beside Eve’s, the line under the head goes blank and the ballot holds for 0.6 s with ASK the one bright word. Then the call becomes MOON / PICKING PROMPTS and the ballot tunes in again with a plate for each guesser. No word moves while a name lands.',
    render: (lead) => <InkReplay lead={lead} from={MOON_VOTING} to={[MOON_VOTED, MOON_DECIDED]} /> },
  { id: 'ink-row-live', family: 'Minigames', label: 'Phantom Ink: a row goes live', subject: '.ink-board', dials: [],
    note: 'Ada keeps a prompt and starts writing. The centred call steps left and stacks as SUN / WRITING while the monitor tunes in at the top centre, a CRT line opening with a slip, showing row 2 at twice its size with the pen’s beam; row 2 on Sun’s set takes a quiet orange marker.',
    render: (lead) => <InkReplay lead={lead} from={SUN_KEEPING} to={SUN_WRITING_LIVE} /> },
  { id: 'ink-peek', family: 'Minigames', label: 'Phantom Ink: a peek', subject: '.ink-board', dials: [],
    note: 'Sun picks a clue to peek: both sets are undimmed and the six open clues are the brightest rows, the rest dimmed. Sun picks Moon’s row 2: the monitor tunes in with that row, Di’s new letter going down in Moon’s colour, and the call reads SUN / ADDING A LETTER.',
    render: (lead) => <InkReplay lead={lead} from={SUN_PEEK_PICK} to={SUN_PEEK_WRITE} /> },
  { id: 'ink-win', family: 'Minigames', label: 'Phantom Ink: the word is found', subject: '.ink-board', dials: [],
    note: 'Bo types the last letter. A scrim dims the sets, the word spells out in brass a letter at a time, SUN WINS drops under it and the team’s names rise one after another, the writer with the pen.',
    render: (lead) => <InkReplay lead={lead} from={SUN_GUESSING('SNOWMA')} to={SUN_WON} /> },
  { id: 'ink-none', family: 'Minigames', label: 'Phantom Ink: nobody found it', subject: '.ink-board', dials: [],
    note: 'Moon ends the last clue on a full pad. Both sets dim and the word appears at once in chalk under "Nobody found it".',
    render: (lead) => <InkReplay lead={lead} from={FULL({ at: 'clue', stopped: true })} to={FULL({ at: 'over', winner: null })} /> },
  {
    id: 'ink-phone-turn',
    family: 'Phone',
    label: 'Ink: your team’s turn',
    note: 'Waiting while Moon votes, then Sun’s turn: the now card lights in the team colour and carries the outlined Your move tag; Bo’s vote fills Ask with a check, and Cy’s touch on Guess shows as a name in the row’s right gutter and fades, never over the label.',
    subject: '.ink-vote',
    dials: [],
    render: (lead) => <InkTurn lead={lead} />,
  },
]
