import '../arrival-board.css'
import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { FaceOff, Hero } from '../Board.tsx'
import { Countdown } from '../Countdown.tsx'
import { Burst } from '../fx.tsx'
import { rigOf, Stage, useShake, type Rig } from '../Stage.tsx'
import { TitleCard } from '../TitleCard.tsx'
import { NextBill } from '../NextBill.tsx'
import type { MatchLight } from '../minigames.tsx'
import type { State } from '../../shared/protocol.ts'
import { stakeHeat, type Cast, type Light, type TitleCard as Card } from '../../shared/wall.ts'
import type { Dial, Scenario } from './scenarios.tsx'

const ms = (name: string, label: string, max: number): Dial => ({ var: name, label, min: 0, max, step: 10, unit: 'ms' })
const AIM: Dial[] = [ms('--rig-aim-dur', 'Aim', 2000), ms('--rig-wash-dur', 'Colour', 2000)]
const HIT: Dial[] = [
  ms('--rig-flash-dur', 'Flash', 800),
  { var: '--rig-flash-peak', label: 'Flash peak', min: 0, max: 1, step: 0.05, unit: '' },
  ms('--rig-shake-dur', 'Shake', 1000),
  { var: '--rig-shake-amp', label: 'Shake reach', min: 0, max: 4, step: 0.1, unit: 'vh' },
  ms('--rig-plate-dur', 'Plate', 1200),
]
const SWEEP: Dial[] = [
  ms('--rig-sweep-dur', 'Sweep', 20000),
  { var: '--rig-sweep-amp', label: 'Sweep reach', min: 0, max: 30, step: 1, unit: 'deg' },
  ms('--rig-settle-dur', 'Settle', 3000),
]

function Lit({ light, id, beams, flash = '', miss = '', above, mid, below, over, whole }: {
  light: Light
  id?: string
  beams?: Rig['beams']
  flash?: string
  miss?: string
  above?: ComponentChildren
  mid?: ComponentChildren
  below?: ComponentChildren
  over?: ComponentChildren
  whole?: ComponentChildren
}) {
  const wall = useRef<HTMLElement>(null)
  useShake(wall, flash)
  const rig = rigOf({ light, color: id, beams })
  return (
    <main class="board" {...rig} style={{ ...rig.style, height: 'auto', flex: 1, minHeight: 0, gridTemplateColumns: '1fr', '--wall-w': '60vw' }}>
      <Stage flash={flash} miss={miss} />
      <section ref={wall} class="board__wall">
        {over}
        {whole ?? (<>
          <div class="board__above">{above}</div>
          <div class="board__mid">{mid}</div>
          <div class="board__below">{below}</div>
        </>)}
      </section>
    </main>
  )
}

function Clock({ lead }: { lead: boolean }) {
  const until = useMemo(() => performance.now() + 5400, [lead])
  return (
    <Lit
      light="clock"
      over={!lead && <Countdown until={until} now={() => performance.now()} tense onZero={() => {}} />}
      mid={<p class="board__question">Which planet has the shortest day?</p>}
    />
  )
}

const PAIR = { left: { color: 'var(--id-1)' }, right: { color: 'var(--id-5)' } }
const RICK_ADA: [Cast, Cast] = [{ id: 'rick', name: 'Rick' }, { id: 'ada', name: 'Ada' }]
const pairColor = (id: string) => (id === 'rick' ? PAIR.left.color : PAIR.right.color)
const cutting = (left: boolean, right: boolean) => ({ left: { ...PAIR.left, cut: left }, right: { ...PAIR.right, cut: right } })
const ALL_IN: MatchLight = { light: 'open', beams: { left: { color: 'var(--id-1)' }, right: { color: 'var(--id-5)', cut: true } } }

function Cut({ lead, left, right, light = 'open' }: { lead: boolean; left: boolean; right: boolean; light?: Light }) {
  return <Lit light={light} beams={lead ? PAIR : cutting(left, right)} mid={<FaceOff pair={RICK_ADA} colorOf={pairColor} />} />
}

function MatchRig({ lit }: { lit: MatchLight }) {
  return (
    <div class="board board--match" {...rigOf(lit)} style={{ ...rigOf(lit).style, height: 'auto', flex: 1, minHeight: 0 }}>
      <Stage />
      <div style={{ display: 'grid', placeItems: 'center' }}>
        <p class="board__faceoff">
          <span class="board__hero">Rick</span>
          <span class="board__idle">vs</span>
          <span class="board__hero">Ada</span>
        </p>
      </div>
    </div>
  )
}

const SETTLE: Dial[] = [ms('--rig-settle-dur', 'Swing', 3000), ...AIM]
const PANEL = { background: 'var(--panel)', border: '1px solid var(--rule)', borderRadius: 'var(--r-lg)', minWidth: 0, minHeight: 0 }
const WORDS = { margin: 0, font: '700 var(--t-xl) / 1 var(--display)', color: 'var(--chalk)', textTransform: 'uppercase' as const }
const LINE = { margin: 0, font: '600 clamp(1rem, 1.7vw, 2rem) / 1.2 var(--display)', color: 'var(--chalk)' }
const SPOT = (color: string): MatchLight => ({ light: 'spot', color })

function Aimed({ lit, children }: { lit: MatchLight; children: ComponentChildren }) {
  const rig = rigOf(lit)
  return (
    <div class="board board--match" {...rig} style={{ ...rig.style, height: 'auto', flex: 1, minHeight: 0 }}>
      <Stage />
      {children}
    </div>
  )
}

function OnStage({ lit, children }: { lit: MatchLight; children: ComponentChildren }) {
  const rig = rigOf(lit)
  return (
    <div class="board" {...rig} style={{ ...rig.style, height: 'auto', flex: 1, minHeight: 0, gridTemplateColumns: '100%' }}>
      <Stage />
      <div style={{ gridArea: '1 / 1', position: 'relative', display: 'grid' }}>{children}</div>
    </div>
  )
}

const mark = (on: boolean, side = '') => (on ? side : undefined)

const INK = 'color-mix(in oklab, var(--chalk) calc(var(--rig-ink, 1) * 100%), transparent)'
const PLAYERS = { left: { name: 'Rick', id: 'var(--id-3)', count: '7 blocks' }, right: { name: 'Ada', id: 'var(--id-5)', count: '5 blocks' } }

function Stations({ on, title, split = false }: { on: 'left' | 'right' | 'both' | null; title: ComponentChildren; split?: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: 'auto 1fr', gap: '5vh 8vw', padding: '6vh 9vw 9vh' }}>
      <p style={{ ...WORDS, gridColumn: '1 / -1' }}>{title}</p>
      {(['left', 'right'] as const).map((side) => (
        <div key={side} data-rig-target={mark(on === side || on === 'both', split ? side : '')} style={{ ...PANEL, display: 'grid', alignContent: 'center', justifyItems: 'center', gap: '2vh', padding: '3vh 2vw' }}>
          <p style={{ ...WORDS, fontSize: 'var(--t-mega)', color: INK }}>{PLAYERS[side].count}</p>
          <p style={{ ...WORDS, color: PLAYERS[side].id }}>{PLAYERS[side].name}</p>
        </div>
      ))}
    </div>
  )
}

const ALL_IN_TITLE = <>All in · <span style={{ color: PLAYERS.left.id }}>Rick</span> vs <span style={{ color: PLAYERS.right.id }}>Ada</span></>
const DUEL_TITLE = <>Duel · <span style={{ color: PLAYERS.left.id }}>Rick</span> vs <span style={{ color: PLAYERS.right.id }}>Ada</span></>
const BUILD = <>Build it <span style={{ color: 'var(--dim)' }}>· first to ten blocks</span></>

function Swing({ lead }: { lead: boolean }) {
  const [on, setOn] = useState<'left' | 'right'>('left')
  useEffect(() => {
    if (lead) return setOn('left')
    const t = setTimeout(() => setOn('right'), 1000)
    return () => clearTimeout(t)
  }, [lead])
  return <Aimed lit={SPOT(PLAYERS[on].id)}><Stations on={on} title={BUILD} /></Aimed>
}

function Headline({ on }: { on: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '35fr 65fr', gridTemplateRows: 'auto 1fr', gap: '4vh 3vw', padding: '3vh 2vw 5vh' }}>
      <p style={{ ...WORDS, fontSize: 'var(--t-mega)' }}><span style={{ color: 'var(--id-1)' }}>Sun</span> · writing</p>
      <span />
      <span />
      <div data-rig-target={mark(on)} style={{ ...PANEL, display: 'grid', gridTemplateRows: '1fr auto', placeItems: 'center', textAlign: 'center', padding: '4vh 2.5vw' }}>
        <p style={{ ...WORDS, fontSize: 'var(--t-mega)', lineHeight: 1.05 }}>Ada writes.<br />Bo and Cy can<br />press Stop.</p>
        <p style={{ ...LINE, color: 'var(--chalk)' }}>Sun · Ada, Bo, Cy</p>
      </div>
    </div>
  )
}

const GUESSES = [['Bo', 'barn', 'var(--id-1)'], ['Cy', 'is that a very sad horse', 'var(--id-2)'], ['Di', 'pancake', 'var(--id-4)'], ['Eve', 'tent', 'var(--id-6)'], ['Fay', 'church', 'var(--id-7)']]

function Easel({ on }: { on: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '50fr 23fr 22fr', gridTemplateRows: 'auto 1fr', gap: '3vh 1.5vw', padding: '4vh 0 6vh 1.7vw' }}>
      <p style={WORDS}><span style={{ color: 'var(--id-8)' }}>Hana</span> <span style={{ color: 'var(--dim)' }}>draws</span></p>
      <p style={{ ...WORDS, textAlign: 'right' }}>57</p>
      <div data-rig-target={mark(on)} style={{ ...PANEL, background: 'var(--raise)', display: 'grid', placeItems: 'center' }}>
        <svg viewBox="0 0 100 80" style={{ width: '60%', fill: 'none', stroke: 'var(--chalk)', strokeWidth: 1.4 }}>
          <path d="M10 40 L50 10 L90 40 M18 34 V72 H82 V34 M44 72 V54 H56 V72" />
        </svg>
      </div>
      <div style={{ display: 'grid', alignContent: 'space-between', minHeight: 0 }}>
        <p class="eyebrow">Got it · 1 of 11</p>
        <div style={{ display: 'grid', gap: '1.2vh' }}>
          {GUESSES.map(([who, said, id]) => <p key={who} style={LINE}><span style={{ color: id }}>{who}</span> {said}</p>)}
        </div>
      </div>
      <div style={{ ...PANEL, gridColumn: 3, gridRow: '1 / -1', borderRadius: 0, padding: '4vh 1.5vw', display: 'grid', alignContent: 'start', gap: '1.6vh', marginTop: '-4vh', marginBottom: '-6vh' }}>
        <p class="eyebrow">Sketch points</p>
        {['Cy', 'Ada', 'Bo', 'Di', 'Eve', 'Fay', 'Gus', 'Hana'].map((n, i) => (
          <p key={n} style={{ ...LINE, display: 'flex', justifyContent: 'space-between' }}><span>{n}</span><span>{i ? 0 : 98}</span></p>
        ))}
      </div>
    </div>
  )
}

const SEATS = [['Ada', 'var(--id-4)'], ['Bo', 'var(--id-1)'], ['Cy', 'var(--id-2)'], ['Di', 'var(--id-6)'], ['Eve', 'var(--id-7)'], ['Fay', 'var(--id-8)']]

function Seats({ on, actor = 2 }: { on: number | null; actor?: number }) {
  return (
    <div style={{ display: 'grid', gridTemplateRows: '1fr auto', padding: '6vh 4vw 10vh', gap: '4vh' }}>
      <p style={WORDS}><span style={{ color: SEATS[actor][1] }}>{SEATS[actor][0]}</span> <span style={{ color: 'var(--dim)' }}>to act · 400 to call</span></p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '1.5vw' }}>
        {SEATS.map(([name, id], i) => (
          <div key={name} data-rig-target={mark(on === i)} style={{ ...PANEL, background: 'var(--raise)', borderLeft: `4px solid ${id}`, padding: '1.2vh 1vw', display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ ...LINE, color: on === i ? 'var(--chalk)' : id }}>{name}</span>
            <span style={{ ...LINE, color: on === i ? 'var(--chalk)' : 'var(--dim)' }}>{2000 - i * 150}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

const CLUE = ['a long', 'sound']

function Notebooks({ left }: { left: boolean }) {
  const book = (side: 'left' | 'right', on: boolean, id: string, team: string, words: string[]) => (
    <div data-rig-target={mark(on, side)} style={{ ...PANEL, display: 'grid', gridTemplateRows: 'repeat(6, 1fr) auto', padding: '2vh 1.5vw' }}>
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <p key={n} style={{ ...WORDS, color: INK, borderBottom: '1px solid var(--rule)', display: 'flex', alignItems: 'end', gap: '1vw', paddingBottom: '0.6vh' }}>
          <span class="readout" style={{ fontSize: 'var(--t-lg)', color: 'var(--dim)' }}>{n + 1}</span>
          {words[n] ?? ''}
        </p>
      ))}
      <p style={{ ...LINE, color: id, marginTop: '1vh' }}>{team}</p>
    </div>
  )
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '17fr 28fr 28fr 17fr', gridTemplateRows: 'auto 1fr', gap: '3vh 2vw', padding: '3vh 1.5vw 2vh' }}>
      <p style={{ ...WORDS, gridColumn: '1 / -1' }}><span style={{ color: 'var(--id-1)' }}>Sun</span> · writing</p>
      <p class="eyebrow" style={{ alignSelf: 'start' }}>Sun discarded</p>
      {book('left', left, 'var(--id-1)', 'Sun · Ada, Bo', CLUE)}
      {book('right', false, 'var(--id-5)', 'Moon · Di, Eve', ['the sea'])}
      <p class="eyebrow" style={{ alignSelf: 'start' }}>Moon discarded</p>
    </div>
  )
}

const ROSTER = [
  { name: 'Ada', id: 'var(--id-4)' },
  { name: 'Bo', id: 'var(--id-1)' },
  { name: 'Cy', id: 'var(--id-2)' },
]

const CREW = ['Ada', 'Bo', 'Cy', 'Nia', 'Rick', 'Zed']
const ROOM = { players: CREW.map((name, i) => ({ id: name.toLowerCase(), name, hue: i + 1, connected: true })), teams: [], grouping: 'solo' } as unknown as State

function tug(ready: number): Card {
  const member = (i: number) => ({ id: CREW[i].toLowerCase(), name: CREW[i], away: false, ready: i < ready })
  return {
    game: 'tug',
    title: 'Tug of War',
    goal: 'Tap faster than the other side to drag the rope over the line',
    phone: 'Tap as fast as you can',
    place: 'next',
    stakes: '300 to each on the winning side',
    running: [{ title: 'Trivia', state: 'done' }, { title: 'Tug of War', state: 'now' }, { title: 'Bow', state: 'ahead' }],
    cast: [
      { name: 'Red', color: 'var(--id-2)', members: [0, 2, 4].map(member) },
      { name: 'Blue', color: 'var(--id-3)', members: [1, 3, 5].map(member) },
    ],
    ready: { count: ready, of: CREW.length },
    waits: 'Starts when everyone is ready',
  }
}

export const STAGE_SCENARIOS: Scenario[] = [
  {
    id: 'stage-split',
    family: 'Stage',
    label: 'Two beams, one per player',
    note: 'Standing by with the beams turned away. Two players are seated: each beam swings onto its own half of the wall at spot strength, the left in the first player’s colour and the right in the second’s, while the key and floor stay on the standby light.',
    subject: '.board',
    dials: AIM,
    render: (lead) => (
      <Lit light="standby" beams={lead ? undefined : PAIR} mid={<FaceOff pair={RICK_ADA} colorOf={pairColor} />} />
    ),
  },
  {
    id: 'stage-cut-left',
    family: 'Stage',
    label: 'The left beam is cut',
    note: 'The buzzers are open under split beams. The left player is out: their beam snaps to almost nothing and splays away, their fixture goes dark, and the right beam does not move.',
    subject: '.board',
    dials: AIM,
    render: (lead) => <Cut lead={lead} left right={false} />,
  },
  {
    id: 'stage-cut-right',
    family: 'Stage',
    label: 'The right beam is cut',
    note: 'The mirror of the left cut: the right beam snaps out and splays away, the left holds.',
    subject: '.board',
    dials: AIM,
    render: (lead) => <Cut lead={lead} left={false} right />,
  },
  {
    id: 'stage-cut-both',
    family: 'Stage',
    label: 'Both beams are cut',
    note: 'Standing by under split beams, then both players are out: both beams snap out and splay away, and the key and floor keep the standby light.',
    subject: '.board',
    dials: AIM,
    render: (lead) => <Cut lead={lead} left right light="standby" />,
  },
  {
    id: 'stage-match-split',
    family: 'Stage',
    label: 'Split beams in a minigame',
    note: 'A minigame names its light as a MatchLight with a colour and a cut per beam, the way an all-in between two poker players would: open, the left beam in its player’s colour, the right player’s beam cut. The same rig rules hold inside the minigame wrapper.',
    subject: '.board',
    dials: AIM,
    render: (lead) => <MatchRig lit={lead ? { ...ALL_IN, beams: PAIR } : ALL_IN} />,
  },
  {
    id: 'stage-takeover',
    family: 'Stage',
    label: 'The buzz-in takeover',
    note: 'The buzzers are open under the tally wash. A leader lands: a white-hot flash, the beams snap onto the name in the leader’s colour, the wall shakes, sparks fly and the plate wipes out under the name.',
    subject: '.board',
    dials: [...HIT, ...AIM],
    sound: 'leader',
    render: (lead) => (
      <Lit
        light={lead ? 'open' : 'spot'}
        id="var(--id-3)"
        flash={lead ? '' : 'attempt'}
        mid={lead ? <p class="board__prompt">Buzz</p> : <Hero name="Evelyn" tone="answering" color="var(--id-3)" />}
      />
    ),
  },
  {
    id: 'stage-award',
    family: 'Stage',
    label: 'The award light',
    note: 'The leader has the spot. The host scores it: the light goes gold, stars come off the stamp and confetti goes up from the wall’s lower corners.',
    subject: '.board',
    dials: [...AIM, ms('--fx-burst-dur', 'Burst', 3000)],
    sound: 'award',
    render: (lead) => (
      <Lit
        light={lead ? 'spot' : 'gold'}
        id="var(--id-3)"
        above={!lead && <p class="board__award fx-anchor">+400<Burst kind="stars" from={['left', 'bottom', 'right']} /></p>}
        mid={<Hero name="Evelyn" tone={lead ? 'answering' : 'awarded'} color="var(--id-3)" />}
        over={!lead && (
          <span class="board__cannons board__cannons--award" aria-hidden="true">
            <Burst kind="confetti" count={22} from="left" angle={-62} spread={30} />
            <Burst kind="confetti" count={22} from="right" angle={-118} spread={30} />
          </span>
        )}
      />
    ),
  },
  {
    id: 'stage-penalty',
    family: 'Stage',
    label: 'The penalty light',
    note: 'A miss: a tally hit across the wall, the name shakes hard, the plate goes out and the beams cut away wide.',
    subject: '.board',
    dials: [
      ms('--rig-miss-dur', 'Hit', 1000),
      { var: '--rig-miss-peak', label: 'Hit peak', min: 0, max: 1, step: 0.05, unit: '' },
      { var: '--hero-shake-amp', label: 'Name shake', min: 0, max: 0.3, step: 0.01, unit: 'em' },
      ...AIM,
    ],
    sound: 'penalty',
    render: (lead) => (
      <Lit
        light={lead ? 'spot' : 'red'}
        id="var(--id-3)"
        miss={lead ? '' : 'miss'}
        above={!lead && <p class="board__award fx-anchor is-neg">−200<Burst kind="dust" from={['left', 'bottom', 'right']} /></p>}
        mid={<Hero name="Evelyn" tone={lead ? 'answering' : 'penalised'} color="var(--id-3)" />}
      />
    ),
  },
  {
    id: 'stage-house',
    family: 'Stage',
    label: 'The house light and the sign',
    note: 'Nobody has armed yet. The sign flickers on, the beams sweep slowly, each on its own period.',
    subject: '.board',
    dials: SWEEP,
    render: (lead) => (
      <Lit
        light={lead ? 'standby' : 'house'}
        mid={!lead && <p class="board__sign fx-neon">Party Buzzer</p>}
        below={!lead && <p class="board__lead fx-rise">Scan to join · your phone is the buzzer</p>}
      />
    ),
  },
  {
    id: 'stage-settle',
    family: 'Stage',
    label: 'A sweep settles onto a name',
    note: 'The house beams are mid-sweep when a leader lands. The sweep eases out while the aim snaps in, so the beams finish exactly on the name wherever the sweep was.',
    subject: '.board',
    dials: [...SWEEP, ...AIM],
    render: (lead) => (
      <Lit
        light={lead ? 'house' : 'spot'}
        id="var(--id-6)"
        mid={lead ? <p class="board__sign">Party Buzzer</p> : <Hero name="Dee" tone="answering" color="var(--id-6)" />}
      />
    ),
  },
  {
    id: 'stage-open',
    family: 'Stage',
    label: 'The open light breathes',
    note: 'Standing by, then open: the wash goes tally, the prompt glows and the key and floor breathe slowly until somebody buzzes.',
    subject: '.board',
    dials: [
      ms('--rig-breathe-dur', 'Breath', 8000),
      { var: '--rig-breathe-low', label: 'Breath low', min: 0, max: 1, step: 0.05, unit: '' },
      ...AIM,
    ],
    sound: 'open',
    render: (lead) => (
      <Lit light={lead ? 'standby' : 'open'} mid={lead ? <div class="harness__ghost" /> : <p class="board__prompt">Buzz</p>} />
    ),
  },
  {
    id: 'stage-countdown',
    family: 'Stage',
    label: 'The last five seconds',
    note: 'A choice countdown with 5.4 seconds left. The numeral comes forward each second with one heartbeat, turns tally for 3, 2, 1, and the cyan rail drains across the top edge. The clock is live, so watch it here; the filmstrip can only seek the rail.',
    subject: '.board',
    dials: [
      ms('--count-beat-dur', 'Beat', 1000),
      { var: '--count-beat-amp', label: 'Beat size', min: 1, max: 1.3, step: 0.01, unit: '' },
    ],
    render: (lead) => <Clock lead={lead} />,
  },
  {
    id: 'stage-join',
    family: 'Stage',
    label: 'A player joins',
    note: 'Two players are in the lobby. A third arrives: the card drops in and sparkles in the player’s colour.',
    subject: '.arrival-board__player',
    dials: [ms('--fx-drop-dur', 'Drop', 1200), { var: '--fx-drop-amp', label: 'Drop height', min: 0, max: 4, step: 0.1, unit: 'em' }, ms('--fx-burst-dur', 'Sparkle', 3000)],
    sound: 'join',
    render: (lead) => (
      <Lit
        light="house"
        mid={
          <div class="arrival-board" style={{ width: 'min(90%, 64rem)' }}>
            <h2 class="arrival-board__title">Test buzzer</h2>
            <ul class="arrival-board__roster">
              {ROSTER.slice(0, lead ? 2 : 3).map((p, i) => (
                <li key={p.name} class={`arrival-board__player fx-anchor${i === 2 ? ' fx-drop' : ''}`} style={{ '--id': p.id }}>
                  {i === 2 && <Burst kind="sparkle" tint={p.id} />}
                  <span class="arrival-board__name">{p.name}</span>
                  <span class="chip">Not yet</span>
                </li>
              ))}
            </ul>
          </div>
        }
      />
    ),
  },
  {
    id: 'stage-aim-left',
    family: 'Stage',
    label: 'The light lands on the left station',
    note: 'A minigame marks its object with data-rig-target. Standing by, then the left player is up: both beams swing onto the left station and end on it, the pool settles under it and its face takes the light; the right station stays unlit.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={lead ? { light: 'standby' } : SPOT('var(--id-3)')}><Stations on={lead ? null : 'left'} title={BUILD} /></Aimed>,
  },
  {
    id: 'stage-aim-right',
    family: 'Stage',
    label: 'The light lands on the right station',
    note: 'The mirror: standing by, then the right player is up and the light lands on the right station.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={lead ? { light: 'standby' } : SPOT('var(--id-5)')}><Stations on={lead ? null : 'right'} title={BUILD} /></Aimed>,
  },
  {
    id: 'stage-aim-swing',
    family: 'Stage',
    label: 'The light swings from one station to the other',
    note: 'The light lands on Rick’s station in his colour; a second and a half in, the mark and the colour move to Ada’s. The left face goes out as the light leaves, the beams and the pool cross at low strength and turn her colour, and her face lights with a short overshoot as they land, then holds.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Swing lead={lead} />,
  },
  {
    id: 'stage-aim-large',
    family: 'Stage',
    label: 'The light lands on a drawing board',
    note: 'A drawing board half the wall wide with the guesses beside it. The beams end on the board, the pool stays inside it and its face takes the light; the guesses sit on quiet ground.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={lead ? { light: 'standby' } : SPOT('var(--id-8)')}><Easel on={!lead} /></Aimed>,
  },
  {
    id: 'stage-aim-small',
    family: 'Stage',
    label: 'The light lands on a seat plate',
    note: 'A row of seat plates; the player to act is marked. The beams end on the plate and the pool is wider than the plate, so it still reads as a pool.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={lead ? { light: 'standby' } : SPOT('var(--id-2)')}><Seats on={lead ? null : 2} /></Aimed>,
  },
  {
    id: 'stage-aim-small-edge',
    family: 'Stage',
    label: 'The light lands on an edge seat',
    note: 'The player to act sits at the end of the row: both beams lean to the edge plate, and where they pass the pot they are faint.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={lead ? { light: 'standby' } : SPOT('var(--id-8)')}><Seats on={lead ? null : 5} actor={5} /></Aimed>,
  },
  {
    id: 'stage-aim-split',
    family: 'Stage',
    label: 'Split beams, one on each side',
    note: 'An all-in between two players, both named in the headline. Under split beams each side marks its own station: each beam ends on its own, each face takes its own player’s colour, and with two objects lit there is no shared pool behind the gap.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={{ light: 'standby', beams: lead ? undefined : { left: { color: PLAYERS.left.id }, right: { color: PLAYERS.right.id } } }}><Stations on={lead ? null : 'both'} split title={ALL_IN_TITLE} /></Aimed>,
  },
  {
    id: 'stage-aim-stage-split',
    family: 'Stage',
    label: 'Split beams on the quiz board, both sides marked',
    note: 'Outside a minigame, a duel marks both names: each beam ends on its own side and the wall carries no shared pool, so the gap between the names stays dark.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <OnStage lit={{ light: 'open', beams: { left: { color: PLAYERS.left.id }, right: { color: PLAYERS.right.id } } }}><Stations on={lead ? null : 'both'} split title={DUEL_TITLE} /></OnStage>,
  },
  {
    id: 'stage-aim-stage-split-one',
    family: 'Stage',
    label: 'Split beams on the quiz board, one side marked',
    note: 'Outside a minigame, the duel’s rebound leaves only Rick marked: the pool sits under his name, his beam ends on it, and Ada’s beam goes out.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <OnStage lit={{ light: 'open', beams: { left: { color: PLAYERS.left.id }, right: { color: PLAYERS.right.id } } }}><Stations on={lead ? 'both' : 'left'} split title={DUEL_TITLE} /></OnStage>,
  },
  {
    id: 'stage-aim-split-one',
    family: 'Stage',
    label: 'Split beams, one side marked',
    note: 'Only the writing team marks its notebook: the left beam ends on it, its face is lit and the pool under it takes its colour; the right beam goes out and the right notebook stays unlit.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={{ light: 'standby', beams: lead ? undefined : { left: { color: 'var(--id-1)' }, right: { color: 'var(--id-5)' } } }}><Notebooks left={!lead} /></Aimed>,
  },
  {
    id: 'stage-aim-headline',
    family: 'Stage',
    label: 'The light lands below a headline',
    note: 'A headline block top left and the marked panel lower right, carrying the instruction. The shafts rise in strength toward the panel, so they pass behind the headline faintly and are strongest where they meet the panel.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={lead ? { light: 'standby' } : SPOT('var(--id-1)')}><Headline on={!lead} /></Aimed>,
  },
  {
    id: 'stage-aim-none',
    family: 'Stage',
    label: 'A minigame that marks nothing',
    note: 'The drawing board under the spot with nothing marked: the rig keeps its centre aim, with the faint shafts every minigame gets.',
    subject: '.board',
    dials: SETTLE,
    render: (lead) => <Aimed lit={lead ? { light: 'standby' } : SPOT('var(--id-8)')}><Easel on={false} /></Aimed>,
  },
  {
    id: 'title-entrance',
    family: 'Stage',
    label: 'A block’s title card comes up',
    note: 'The next block is Tug of War. The running order and eyebrow settle, the name lands letter by letter, then the cast rises side by side and the Ready count follows.',
    subject: '.title-card',
    dials: [ms('--title-name-at', 'Name lands', 1500), ms('--title-cast-at', 'Cast rises', 2000), ms('--title-cast-step', 'Cast step', 200)],
    render: (lead) => <Lit light="house" whole={lead ? <div class="harness__ghost" /> : <TitleCard state={ROOM} card={tug(0)} live={false} />} />,
  },
  {
    id: 'title-ready',
    family: 'Stage',
    label: 'A Ready light lands',
    note: 'Three of six are ready on the Tug title card. Nia presses Ready: her plate fills in her colour with a pop, its lamp goes hot, one stamp sounds and the count turns to 4.',
    subject: '.title-card__body',
    dials: [ms('--fx-pop-dur', 'Pop', 1200)],
    sound: 'stamp',
    render: (lead) => <Lit light="house" whole={<TitleCard state={ROOM} card={tug(lead ? 3 : 4)} live={false} still />} />,
  },
  {
    id: 'next-bill-base',
    family: 'Stage',
    label: 'Next question — baseline (200)',
    note: 'Baseline stakes in a 200–500 pack: the needle settles calmly low on the left and the numeral stays warm tungsten with no wave.',
    subject: '.board',
    dials: [ms('--next-dial-delay', 'Dial delay', 600)],
    render: (lead) => <Lit light="standby" mid={lead ? <div class="harness__ghost" /> : <NextBill next={{ value: 200, heat: stakeHeat(200, { min: 200, max: 500 })! }} />} />,
  },
  {
    id: 'next-bill-high',
    family: 'Stage',
    label: 'Next question — tricky (400)',
    note: 'High stakes in a 200–500 pack: the needle kicks past center with a damped spring while a feathered white-hot crest washes the numeral from tungsten to hot amber.',
    subject: '.board',
    dials: [ms('--next-dial-delay', 'Dial delay', 600), ms('--next-wave-delay', 'Wave delay', 800), ms('--next-wave-dur', 'Wave', 900)],
    render: (lead) => <Lit light="standby" mid={lead ? <div class="harness__ghost" /> : <NextBill next={{ value: 400, kind: 'Multiple choice', heat: stakeHeat(400, { min: 200, max: 500 })! }} />} />,
  },
  {
    id: 'next-bill-peak',
    family: 'Stage',
    label: 'Next question — peak (500)',
    note: 'Peak stakes in a 200–500 pack: the needle whips into the ember-red zone on a continuous damped spring while a feathered white-hot wave washes 500 POINTS into ember-red.',
    subject: '.board',
    dials: [ms('--next-dial-delay', 'Dial delay', 600), ms('--next-wave-delay', 'Wave delay', 800), ms('--next-wave-dur', 'Wave', 900)],
    render: (lead) => <Lit light="standby" mid={lead ? <div class="harness__ghost" /> : <NextBill next={{ value: 500, kind: 'Multiple choice', heat: stakeHeat(500, { min: 200, max: 500 })! }} />} />,
  },
  {
    id: 'next-bill-last',
    family: 'Stage',
    label: 'Last question — peak (500)',
    note: 'Final question with peak stakes: the label gets the tada flourish while the dial and wave run undisturbed.',
    subject: '.board',
    dials: [ms('--next-dial-delay', 'Dial delay', 600), ms('--next-wave-delay', 'Wave delay', 800), ms('--next-wave-dur', 'Wave', 900)],
    render: (lead) => <Lit light="standby" mid={lead ? <div class="harness__ghost" /> : <NextBill next={{ value: 500, kind: 'Multiple choice', heat: stakeHeat(500, { min: 200, max: 500 })! }} last />} />,
  },
]
