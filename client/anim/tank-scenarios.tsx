import { useEffect, useState } from 'preact/hooks'
import type { MinigameFrame, State, TankCrew } from '../../shared/protocol.ts'
import { COUNT_IN_MS } from '../../shared/wall.ts'
import { HUE_ORDER } from '../../shared/hues.ts'
import { tank as definition } from '../../server/minigames/tank/definition.ts'
import { COLS, ROWS, CELL, TANK_STEP_MS, type Tank, type TankWorld } from '../../server/minigames/tank/types.ts'
import { applyTankInput, createTankWorld } from '../../server/minigames/tank/world.ts'
import { TankBoard } from '../TankBoard.tsx'
import type { Scenario } from './scenarios.tsx'

type Point = { x: number; y: number }
type Seat = { at: Point; hull: number; turret?: Point; score?: number; hp?: number }
type Act = { at: number; run: (world: TankWorld) => void }
type Script = { names: string[][]; seats: Seat[]; walls: [number, number, number, number][]; acts: Act[]; loopMs: number; countMs?: number; playMs?: number; ends?: boolean }

const now = () => performance.now()

const angleTo = (tank: Tank, p: Point) => Math.atan2(p.y - tank.position.y, p.x - tank.position.x)
const aim = (at: number, who: number, p: Point | number): Act => ({
  at, run: (w) => { w.tanks[who].turretTarget = angleTo(w.tanks[who], typeof p === 'number' ? w.tanks[p].position : p) },
})
const steer = (at: number, who: number, p: Point | null, dir: -1 | 0 | 1 = 1): Act => ({
  at, run: (w) => { const t = w.tanks[who]; t.hullTarget = p ? angleTo(t, p) : t.hullTarget; t.drive = dir },
})
const trigger = (at: number, who: number, weapon: 'gun' | 'cannon', down = true): Act => ({
  at, run: (w) => { applyTankInput(w, w.tanks[who].crew.gunner, { kind: 'trigger', weapon, down, at: 0 }) },
})
const cannon = (at: number, who: number, p: Point | number): Act[] => [aim(at - 250, who, p), trigger(at, who, 'cannon')]
const gun = (at: number, who: number, p: Point | number, ms: number): Act[] => [aim(at - 250, who, p), trigger(at, who, 'gun'), trigger(at + ms, who, 'gun', false)]

function cover(walls: Script['walls']): Uint8Array {
  const cells = new Uint8Array(COLS * ROWS)
  for (const [x0, y0, x1, y1] of walls) {
    for (let r = Math.floor(y0 / CELL); r < Math.ceil(y1 / CELL); r++) {
      for (let c = Math.floor(x0 / CELL); c < Math.ceil(x1 / CELL); c++) cells[r * COLS + c] = 1
    }
  }
  return cells
}

function setup(script: Script) {
  const ids = script.names.flat().map((name) => name.toLowerCase())
  const players = [...new Set(ids)].map((id, i) => ({ id, name: id[0].toUpperCase() + id.slice(1), hue: HUE_ORDER[i], connected: true }))
  const crews: TankCrew[] = script.names.map(([driver, gunner = driver], i) => ({ id: `crew-${i}`, driver: driver.toLowerCase(), gunner: gunner.toLowerCase() }))
  const make = () => {
    const world = createTankWorld({ seed: 1, crews, cover: cover(script.walls), config: script.ends ? { ceaseFireMs: script.playMs } : {} })
    world.tanks.forEach((tank, i) => {
      const seat = script.seats[i]
      tank.position = { ...seat.at }
      tank.hull = seat.hull
      tank.score = seat.score ?? 0
      tank.hp = seat.hp ?? tank.hp
      if (seat.turret) tank.turret = angleTo(tank, seat.turret) - seat.hull
    })
    return world
  }
  const state = { grouping: 'solo', teams: [], scores: Object.fromEntries(players.map((p) => [p.id, 0])), players } as unknown as State
  return { crews, make, state }
}

function TankReplay({ lead, script }: { lead: boolean; script: Script }) {
  const [view, setView] = useState<{ state: State; frame: MinigameFrame | null; round: number } | null>(null)
  useEffect(() => {
    setView(null)
    if (lead) return
    const { crews, make, state } = setup(script)
    const countMs = script.countMs ?? 0
    let round = 0
    let t0 = 0
    let world = make()
    let done = new Set<Act>()
    const begin = () => {
      round++
      t0 = now()
      world = make()
      done = new Set()
    }
    begin()
    const timer = setInterval(() => {
      const elapsed = now() - t0
      if (elapsed >= script.loopMs) begin()
      const startsAt = t0 + countMs
      const playing = now() >= startsAt
      const over = script.ends === true && definition.finished!(world)
      while (playing && !over && world.nowMs + TANK_STEP_MS <= now() - startsAt) {
        for (const act of script.acts) {
          if (!done.has(act) && act.at <= world.nowMs) {
            done.add(act)
            act.run(world)
          }
        }
        definition.step(world)
      }
      const matchId = `replay-${round}`
      const session = {
        id: 'tank', matchId, phase: over ? 'results' : playing ? 'playing' : 'countdown', options: { durationSec: 40, seed: 1 }, participants: state.players.map((p) => p.id),
        crews, startsAt, endsAt: startsAt + (script.playMs ?? 60_000), results: over ? definition.results(world) : undefined,
      }
      const frame = { id: 'tank', matchId, tick: world.tick, serverTime: now(), role: 'board', ...definition.boardFrame(world, (ms: number) => startsAt + ms) } as MinigameFrame
      definition.afterFrame?.(world)
      setView({ state: { ...state, minigame: session } as unknown as State, frame, round })
    }, 50)
    return () => clearInterval(timer)
  }, [lead])
  if (!view) return <div class="harness-tank" />
  return (
    <div class="harness-tank">
      <TankBoard key={view.round} state={view.state} frame={view.frame} now={now} touches={[]} join={false} />
    </div>
  )
}

const CREWS = [['Ada', 'Bo'], ['Cy', 'Dee'], ['Eli', 'Fay'], ['Gus', 'Hal'], ['Ivo']]

const CANNON: Script = {
  names: CREWS.slice(0, 2), loopMs: 4200,
  walls: [[620, 60, 720, 140], [1250, 250, 1330, 380], [300, 620, 380, 760]],
  seats: [{ at: { x: 110, y: 110 }, hull: 0.5, turret: { x: 1500, y: 860 } }, { at: { x: 1460, y: 140 }, hull: 2.6 }],
  acts: [...cannon(700, 0, { x: 1490, y: 855 })],
}

const WALL: Script = {
  names: CREWS.slice(0, 2), loopMs: 3600,
  walls: [[760, 330, 860, 560], [300, 120, 380, 180], [1250, 700, 1330, 800]],
  seats: [{ at: { x: 330, y: 460 }, hull: 0, turret: { x: 800, y: 440 } }, { at: { x: 1300, y: 440 }, hull: Math.PI }],
  acts: [...cannon(700, 0, { x: 800, y: 440 })],
}

const BURST: Script = {
  names: CREWS.slice(0, 2), loopMs: 4600,
  walls: [[700, 120, 780, 220], [760, 660, 860, 760]],
  seats: [{ at: { x: 360, y: 460 }, hull: 0, turret: { x: 840, y: 300 } }, { at: { x: 840, y: 460 }, hull: Math.PI / 2 }],
  acts: [aim(400, 0, { x: 840, y: 340 }), trigger(700, 0, 'gun'), aim(1150, 0, 1), trigger(2900, 0, 'gun', false)],
}

const KILL: Script = {
  names: CREWS.slice(0, 3), loopMs: 5200,
  walls: [[760, 140, 840, 260], [700, 640, 800, 720]],
  seats: [
    { at: { x: 330, y: 460 }, hull: 0, turret: { x: 1150, y: 460 }, score: 120 },
    { at: { x: 1300, y: 180 }, hull: 2.4, score: 160 },
    { at: { x: 1150, y: 460 }, hull: Math.PI / 2, hp: 30, score: 40 },
  ],
  acts: [...cannon(700, 0, { x: 1150, y: 460 })],
}

const HIT: Script = {
  names: CREWS.slice(0, 3), loopMs: 4200,
  walls: [[760, 140, 840, 260], [700, 640, 800, 720]],
  seats: [
    { at: { x: 330, y: 460 }, hull: 0, turret: { x: 1150, y: 460 }, score: 120 },
    { at: { x: 1300, y: 180 }, hull: 2.4, score: 160 },
    { at: { x: 1150, y: 460 }, hull: Math.PI / 2, score: 40 },
  ],
  acts: [...cannon(700, 0, { x: 1150, y: 460 })],
}

const EDGE: Script = {
  names: CREWS.slice(0, 3), loopMs: 60_000,
  walls: [[620, 300, 720, 420], [1000, 560, 1080, 680]],
  seats: [
    { at: { x: 22, y: 878 }, hull: -0.6, turret: { x: 600, y: 500 }, score: 230 },
    { at: { x: 1578, y: 22 }, hull: 2.5, turret: { x: 900, y: 400 }, score: 150, hp: 55 },
    { at: { x: 820, y: 460 }, hull: 0.3, turret: { x: 300, y: 300 }, score: 80 },
  ],
  acts: [],
}

const TIE: Script = {
  names: CREWS.slice(0, 3), loopMs: 5200,
  walls: [[760, 140, 840, 260], [700, 640, 800, 720]],
  seats: [
    { at: { x: 330, y: 460 }, hull: 0, turret: { x: 1150, y: 460 }, score: 120 },
    { at: { x: 1300, y: 180 }, hull: 2.4, score: 120 },
    { at: { x: 1150, y: 460 }, hull: Math.PI / 2, hp: 30, score: 40 },
  ],
  acts: [...cannon(700, 0, { x: 1150, y: 460 })],
}

const VOLLEY: Script = {
  names: CREWS, loopMs: 13_200, countMs: COUNT_IN_MS, playMs: 9000,
  walls: [[420, 200, 500, 330], [760, 380, 860, 520], [1120, 600, 1200, 720], [1100, 150, 1240, 210], [360, 640, 480, 700]],
  seats: [
    { at: { x: 150, y: 150 }, hull: 0.5, score: 0 },
    { at: { x: 1450, y: 760 }, hull: -2.6, score: 0 },
    { at: { x: 1450, y: 150 }, hull: 2.6, score: 0 },
    { at: { x: 150, y: 760 }, hull: -0.5, score: 0 },
    { at: { x: 800, y: 780 }, hull: -Math.PI / 2, score: 0 },
  ],
  acts: [
    steer(0, 0, { x: 560, y: 420 }), steer(0, 1, { x: 1000, y: 560 }), steer(0, 3, { x: 300, y: 500 }), steer(200, 4, { x: 800, y: 640 }),
    steer(1100, 4, null, 0), steer(1500, 0, null, 0), steer(1500, 1, null, 0), steer(1500, 3, null, 0),
    ...gun(700, 2, 1, 900),
    ...cannon(1800, 1, 0),
    ...cannon(2500, 0, 1),
    ...gun(2900, 3, 4, 1500),
    ...cannon(4700, 2, 4),
    ...gun(5300, 1, 2, 1200),
    ...cannon(6500, 3, 0),
    ...cannon(7300, 0, 3),
  ],
}

const TIME: Script = {
  names: CREWS.slice(0, 3), loopMs: 8000, playMs: 2600, ends: true,
  walls: [[1000, 560, 1080, 680], [700, 120, 780, 220]],
  seats: [
    { at: { x: 160, y: 420 }, hull: 0, turret: { x: 1400, y: 300 }, score: 150 },
    { at: { x: 560, y: 780 }, hull: -0.4, turret: { x: 1040, y: 620 }, score: 120 },
    { at: { x: 1400, y: 300 }, hull: 2.4, hp: 30, score: 90 },
  ],
  acts: [steer(0, 1, { x: 900, y: 700 }), ...cannon(2150, 0, 2), ...cannon(2450, 1, { x: 1560, y: 830 })],
}

const board = (id: string, label: string, script: Script, note: string): Scenario => ({
  id, label, note, family: 'Tank', subject: '.harness-tank', dials: [],
  render: (lead) => <TankReplay lead={lead} script={script} />,
})

export const TANK_SCENARIOS: Scenario[] = [
  board('tank-cannon', 'Tank: a cannon shot', CANNON,
    'Ada and Bo fire the cannon across the table: a warm flash at the barrel, the shell with its fading tail, and where it bursts on open sand a core flash, a pool of warm light, sparks and a scorch that fades. Loops.'),
  board('tank-miss', 'Tank: a shell into a wall', WALL,
    'A shell into a sandbag wall: a small puff, a short pale core, a few sand-coloured sparks and a small scorch with no pool of light, and the wall\'s missing cells as the mark. Loops.'),
  board('tank-hit', 'Tank: a cannon hit that does not kill', HIT,
    'Ada and Bo hit Eli and Fay\'s tank: the burst, the arc its base ring loses flashing white-hot, a small "+30" at the target in their colour, and their plate taking it at once with no fill. Loops.'),
  board('tank-burst', 'Tank: a machine-gun clip', BURST,
    'A full clip, the first rounds wide and the rest into a tank that survives: pale tracers, one steady glow at the muzzle, a small spark per hit and the arc each round takes off the gauge flashing white-hot. Loops.'),
  board('tank-kill', 'Tank: a kill takes the lead', KILL,
    'Ada and Bo, second, destroy Eli and Fay\'s tank with a shell: sparks and a ring at the wreck, "+80" above it (the hit\'s 30 and the kill\'s 50), then a soft line of light in their colour to their plate, which holds its score until the line lands, then squashes, fills with their colour for a moment and settles to the dark face with the leader\'s brass edge, and the brass ring moves to their tank. Loops.'),
  board('tank-tie', 'Tank: a kill breaks a tie', TIE,
    'Ada and Bo level with Cy and Dee on top, both plates lit; Ada and Bo destroy Eli and Fay\'s tank: Cy and Dee\'s plate stays lit until the line lands, and Ada and Bo\'s takes the shot\'s whole "+80" as it lands and leads alone. Loops.'),
  board('tank-edge', 'Tank: tanks in the corners', EDGE,
    'A still: the leader parked in the bottom-left corner and a damaged tank in the top-right, both base rings and the leader\'s brass ring on sand inside the rim. The aim dashes of the middle tank stop at the wall.'),
  board('tank-volley', 'Tank: a whole match', VOLLEY,
    'Five tanks: the count-in from 3 under a low lamp, then play with cannon, machine guns and a kill, the last five seconds and the clock out. Loops.'),
  board('tank-time', 'Tank: time with shells in the air', TIME,
    'The clock runs out with two shells in the air: "Time" stands where the count stood under a low lamp, the aim and steering marks go while the tanks roll on, the shells land (one a kill whose line still runs) and the ending follows. Loops.'),
]
