import type { BowInput } from '../../../shared/protocol.ts'
import { type Clock, type MinigameDefinition } from '../definition.ts'
import { BOW_FIELD, BOW_STEP_MS, type BowPlayer, type BowWorld } from './types.ts'
import { BOW_HIT, bowResults, createBowWorld, releaseBow, sampleBowTrajectory, setBowAim, stepBow } from './world.ts'

const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n)

const round = (n: number, scale: number) => Math.round(n * scale) / scale

const projectPlayer = (player: BowPlayer, clock: Clock) => ({
  id: player.id, origin: { ...player.origin }, aim: { angle: round(player.aim.angle, 1000), tension: round(player.aim.tension, 1000) }, score: player.score,
  reloadUntilMs: clock(player.reloadUntilMs),
})

export const bow: MinigameDefinition<BowWorld> = {
  stepMs: BOW_STEP_MS,
  stakes: () => `${BOW_HIT.outer} to ${BOW_HIT.bull} points a hit`,
  create: (seed, participants, options) => ({
    world: createBowWorld({ seed, playerIds: participants, config: { reloadMs: options.reloadMs } }),
  }),
  classify(input) {
    const i = input as { kind?: unknown; angle?: unknown; tension?: unknown; at?: unknown } | null
    if (i?.kind === 'aim') return finite(i.angle) && finite(i.tension) ? 'continuous' : null
    if (i?.kind === 'release') return finite(i.at) ? 'discrete' : null
    return null
  },
  apply(world, playerId, input: BowInput) {
    if (input.kind === 'aim') {
      setBowAim(world, playerId, { angle: input.angle, tension: input.tension })
      return { status: 'accepted' }
    }
    const result = releaseBow(world, playerId)
    if (result.status === 'accepted') return { status: 'accepted' }
    return { status: 'refused', reason: result.reason === 'unknown-player' ? 'not-participant' : result.reason }
  },
  step: stepBow,
  tick: (world) => world.tick,
  boardFrame: (world, clock) => ({
    field: BOW_FIELD,
    targets: world.targets.map((target) => ({ id: target.id, center: { x: round(target.center.x, 10), y: round(target.center.y, 10) }, radius: round(target.radius, 10) })),
    players: Object.values(world.players).map((player) => ({
      ...projectPlayer(player, clock),
      ...(player.aim.tension > 0 ? { arc: sampleBowTrajectory(world, player.id, 12, 2).map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })) } : {}),
    })),
    arrows: world.arrows.map((arrow) => ({
      id: arrow.id, playerId: arrow.playerId, position: { x: round(arrow.position.x, 10), y: round(arrow.position.y, 10) }, angle: round(arrow.angle, 1000),
      state: arrow.state, tailKick: round(arrow.tailKick, 100), knocks: arrow.knocks,
      ...(arrow.state === 'lodged-target' ? { hit: { target: arrow.targetId!, points: arrow.points! } } : {}),
    })),
  }),
  playerFrame(world, playerId, clock) {
    if (!Object.hasOwn(world.players, playerId)) return null
    const player = world.players[playerId]
    return { player: { ...projectPlayer(player, clock), hits: player.hits, misses: player.misses } }
  },
  results: bowResults,
  hostStatus(world) {
    const [best, next] = Object.values(world.players).sort((a, b) => b.score - a.score)
    if (!best?.score) return [{ text: 'No hits yet', role: 'headline' }]
    if (best.score === next?.score) return [{ text: `Tied at ${best.score} points`, role: 'headline' }]
    return [{ text: `ahead · ${best.score} points`, players: [best.id], role: 'headline' }]
  },
  hostUnit: 'points',
  hostRows: (world) => Object.values(world.players).map((player) =>
    ({ players: [player.id], score: player.score, ...(player.shots === 0 ? { word: 'no shot yet', tone: 'wait' as const } : {}) })),
}
