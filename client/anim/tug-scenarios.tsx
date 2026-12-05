import { useEffect, useState } from 'preact/hooks'
import type { MinigameFrame, State } from '../../shared/protocol.ts'
import { HUE_ORDER } from '../../shared/hues.ts'
import { tug as definition } from '../../server/minigames/tug/definition.ts'
import { createTugWorld, pull, TUG_STEP_MS, type TugWorld } from '../../server/minigames/tug/world.ts'
import { TugBoard } from '../TugBoard.tsx'
import { joinShown } from '../minigame-info.ts'
import type { Scenario } from './scenarios.tsx'

type Script = { names: string[]; flag: number; playMs: number; loopMs: number; taps: (world: TugWorld, id: string) => boolean }

const now = () => performance.now()
const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal']

function TugScript({ lead, script }: { lead: boolean; script: Script }) {
  const [view, setView] = useState<{ state: State; frame: MinigameFrame | null; round: number } | null>(null)
  useEffect(() => {
    setView(null)
    if (lead) return
    const players = script.names.map((name, i) => ({ id: name.toLowerCase(), name, hue: HUE_ORDER[i % HUE_ORDER.length], connected: true }))
    const state = { grouping: 'solo', teams: [], scores: Object.fromEntries(players.map((p) => [p.id, 0])), players } as unknown as State
    const ids = players.map((p) => p.id)
    let round = 0
    let t0 = 0
    let world: TugWorld
    const begin = () => {
      round++
      t0 = now()
      world = createTugWorld({ participants: ids, room: state as never, durationSec: script.playMs / 1000, value: 100 })
      world.flag = script.flag
    }
    begin()
    const timer = setInterval(() => {
      if (now() - t0 >= script.loopMs) begin()
      while (!definition.finished!(world) && world.nowMs + TUG_STEP_MS <= now() - t0) {
        for (const id of ids) if (world.tick > 0 && script.taps(world, id)) pull(world, id)
        definition.step(world)
      }
      const over = definition.finished!(world)
      const matchId = `tug-script-${round}`
      const phase = over ? 'results' : 'playing'
      const session = {
        id: 'tug', matchId, phase, options: { durationSec: script.playMs / 1000, value: 100, seed: 1 }, participants: ids,
        startsAt: t0, endsAt: t0 + script.playMs, results: over ? definition.results(world) : undefined,
      }
      const frame = { id: 'tug', matchId, tick: world.tick, serverTime: now(), role: 'board', ...definition.boardFrame(world, (ms: number) => t0 + ms) } as MinigameFrame
      setView({ state: { ...state, minigame: session } as unknown as State, frame, round })
    }, 50)
    return () => clearInterval(timer)
  }, [lead])
  if (!view) return <div class="harness-tug" />
  return (
    <div class="harness-tug">
      <TugBoard key={view.round} state={view.state} frame={view.frame} now={now} touches={[]} join={joinShown('tug', view.state.minigame!.phase)} />
    </div>
  )
}

const every = (ms: number, offset: number) => (world: TugWorld) => (world.nowMs - offset) % ms === 0 && world.nowMs >= offset

const PULL: Script = {
  names: NAMES.slice(0, 4), flag: 0, playMs: 60_000, loopMs: 2000,
  taps: (world, id) => id === world.sides[0].members[0] ? every(1000, 400)(world) : id === world.sides[1].members[0] ? every(1000, 900)(world) : false,
}

const WIN: Script = {
  names: NAMES.slice(0, 6), flag: -0.7, playMs: 60_000, loopMs: 4500,
  taps: (world, id) => world.pullers[id].side === 0 ? every(150, 150)(world) : every(450, 300)(world),
}

const TIME: Script = {
  names: NAMES.slice(0, 6), flag: 0.35, playMs: 2400, loopMs: 5500,
  taps: (world, id) => every(world.pullers[id].side ? 250 : 300, 100)(world),
}

const scene = (id: string, label: string, script: Script, note: string): Scenario => ({
  id, label, note, family: 'Minigames', subject: '.harness-tug', dials: [], tune: ['stamp', 'podium', 'award'],
  render: (lead) => <TugScript lead={lead} script={script} />,
})

export const TUG_SCENARIOS: Scenario[] = [
  scene('tug-pull', 'Tug of war: a pull on the puller', PULL,
    'Two players pull in turn, Red then Blue: the puller\'s plate kicks toward its own edge and settles, and a light runs along the rope from its cord, through its post, to the knot. Loops.'),
  scene('tug-win', 'Tug of war: won at the mark', WIN,
    'Red hauls the knot to its post: the knot stops there, the post glows, the rope takes Red\'s colour, a low wash falls off from Red\'s edge, Red\'s plates kick together and stay lit while Blue\'s dim, every plate shows its pull count, and "Red" over "wins at the mark" lands on the centre line. Loops.'),
  scene('tug-time', 'Tug of war: time runs out', TIME,
    'Blue is ahead when the clock runs out: the knot stays, "Time" stands for a moment, then "Blue" over "wins on time" takes its place, with a low wash from Blue\'s edge and the pull counts on the plates. Loops.'),
]
