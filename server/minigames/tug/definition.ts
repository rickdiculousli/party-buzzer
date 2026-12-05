import type { MinigameDefinition, Clock } from '../definition.ts'
import { START_RULES } from '../../../shared/legality.ts'
import { createTugWorld, pull, splitSides, stepTug, TUG_STEP_MS, tugFinished, tugPresence, tugResults, type TugWorld } from './world.ts'

const shared = (world: TugWorld, clock: Clock) => ({
  sides: world.sides.map((side) => ({ ...side, members: [...side.members] })),
  flag: world.flag,
  effort: [...world.effort],
  endsAt: clock(world.durationMs),
  ...(world.endedAtMs !== undefined ? { winner: world.winner ?? null } : {}),
})

export const tug: MinigameDefinition<TugWorld> = {
  stepMs: TUG_STEP_MS,
  stakes: (options) => (options.value > 0 ? `${options.value} points to each winner` : null),
  create: (_seed, participants, options, _lobby, room = { grouping: 'solo', players: [], teams: [], scores: {} }) => ({
    world: createTugWorld({ participants, room, durationSec: options.durationSec, value: options.value }),
  }),
  sides: (_seed, participants, _options, _lobby, room) => splitSides(participants, room).map((side, i) =>
    ({ id: String(i), name: side.name, color: side.color, members: side.members.map((id) => ({ id })) })),
  startable: START_RULES.tug,
  classify: (input) => (input as { kind?: unknown } | null)?.kind === 'pull' ? 'continuous' : null,
  apply(world, playerId) {
    pull(world, playerId)
    return { status: 'accepted' }
  },
  step: stepTug,
  finished: tugFinished,
  presence: tugPresence,
  tick: (world) => world.tick,
  boardFrame: (world, clock) => ({ ...shared(world, clock), pulls: Object.fromEntries(Object.entries(world.pullers).map(([id, p]) => [id, p.taps])) }),
  playerFrame(world, playerId, clock) {
    const puller = world.pullers[playerId]
    if (!puller) return null
    return { ...shared(world, clock), side: puller.side, pull: Math.round(puller.pull) }
  },
  results: tugResults,
  hostStatus: (world) => [{
    text: world.endedAtMs === undefined
      ? `${world.sides[0].name} v ${world.sides[1].name}`
      : world.winner == null ? 'Tied' : `${world.sides[world.winner].name} wins`,
    role: 'headline',
  }],
  hostRows: (world) => Object.entries(world.pullers).map(([id, puller]) => {
    const idle = world.tick > 0 && world.endedAtMs === undefined && puller.pull === 0
    const won = world.endedAtMs !== undefined && world.winner === puller.side
    const side = world.sides[puller.side]
    return { players: [id], score: Math.round(puller.pull), side: { name: side.name, color: side.color }, ...(idle ? { word: 'not pulling', tone: 'wait' as const } : won ? { word: 'won', tone: 'good' as const } : {}) }
  }),
  hostMeter: (world) => ({ sides: [{ label: world.sides[0].name, color: world.sides[0].color }, { label: world.sides[1].name, color: world.sides[1].color }], lean: world.flag }),
}
