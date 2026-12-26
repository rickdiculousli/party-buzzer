import { LinkBoard } from '../LinkBoard.tsx'
import type { LinkWall } from '../../shared/wall.ts'
import type { Scenario } from './scenarios.tsx'

const COLORS: Record<string, string> = {
  bo: 'var(--id-2)',
  di: 'var(--id-4)',
  cy: 'var(--id-3)',
  ed: 'var(--id-5)',
}

const colorOf = (id: string) => COLORS[id] ?? 'var(--id-1)'

const BASE: LinkWall = {
  cards: ['Crow', 'Eagles', 'Swift'],
  total: 5,
  at: 0,
  nextAt: 500,
  value: 200,
  tiers: [500, 400, 300, 200],
  entries: [
    { id: 'bo', name: 'Bo', shown: 2, at: 100, pay: 500 },
    { id: 'di', name: 'Di', shown: 3, at: 200, pay: 400 },
  ],
}

const TURN_FOUR: LinkWall = {
  ...BASE,
  cards: ['Crow', 'Eagles', 'Swift', 'Queen'],
  nextAt: 7000,
}

const REVEALED: LinkWall = {
  cards: ['Crow', 'Eagles', 'Swift', 'Queen', 'Prince'],
  total: 5,
  at: 0,
  value: 200,
  tiers: [500, 400, 300, 200],
  answer: 'Music acts',
  settledAt: 0,
  entries: [
    { id: 'bo', name: 'Bo', shown: 2, at: 100, pay: 500, text: 'birds', hit: false },
    { id: 'di', name: 'Di', shown: 3, at: 200, pay: 400, text: 'musicians', hit: true },
    { id: 'cy', name: 'Cy', shown: 4, at: 300, pay: 300, text: 'singers', hit: true },
    { id: 'ed', name: 'Ed', shown: 5, at: 400, pay: 200, text: 'royalty', hit: false },
  ],
}

export const LINK_SCENARIOS: Scenario[] = [
  {
    id: 'link-turn',
    label: 'Missing link: fourth card turns',
    family: 'Quiz',
    note: 'Card 4 holds a beat while three cards are up, then snaps over to break the trap.',
    subject: '.link-board',
    dials: [],
    tune: ['link-card-3', 'link-card-4', 'link-card-5'],
    render: (lead) => (
      <section class="board__wall">
        <LinkBoard wall={lead ? BASE : TURN_FOUR} now={() => 0} still={false} sound={!lead} paused={false} colorOf={colorOf} />
      </section>
    ),
  },
  {
    id: 'link-reveal',
    label: 'Missing link: reveal',
    family: 'Quiz',
    note: 'The link slams above the five cards, right names turn gold with their pay, and wrong names stamp their quoted guesses.',
    subject: '.link-board',
    dials: [],
    tune: ['link-lands', 'link-none'],
    render: (lead) => (
      <section class="board__wall">
        <LinkBoard wall={lead ? TURN_FOUR : REVEALED} now={() => 0} still={false} sound={!lead} paused={false} colorOf={colorOf} />
      </section>
    ),
  },
]
