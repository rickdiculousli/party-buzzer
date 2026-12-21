import { BOW3D_LANES, BOW3D_STEP_MS, encodeBow3dBinary, matchIdHash16 } from '../../../shared/bow3d.ts'
import type { Bow3dInput } from '../../../shared/protocol.ts'
import type { Clock, MinigameDefinition } from '../definition.ts'
import type { Bow3dWorld } from './types.ts'
import { bow3dResults, createBow3dWorld, releaseBow3d, setBow3dAim, setBow3dPresence, snapshotBow3d, stepBow3d } from './world.ts'

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

export const bow3d: MinigameDefinition<Bow3dWorld> = {
  stepMs: BOW3D_STEP_MS,
  boardFrameEveryTicks: 2,
  stakes: () => `${BOW3D_LANES[0].points.outer} to ${BOW3D_LANES[2].points.bull} points a hit`,
  create: (seed, participants, options) => ({
    world: createBow3dWorld({
      seed,
      playerIds: participants,
      config: { reloadMs: options.reloadMs, ceaseFireMs: options.durationSec * 1_000 },
    }),
  }),
  classify(input) {
    const i = input as { kind?: unknown; u?: unknown; v?: unknown; holding?: unknown; charge?: unknown; at?: unknown } | null
    if (i?.kind === 'aim') return finite(i.u) && finite(i.v) && typeof i.holding === 'boolean' ? 'continuous' : null
    if (i?.kind === 'release') return finite(i.u) && finite(i.v) && finite(i.at) && (i.charge === undefined || finite(i.charge)) ? 'discrete' : null
    return null
  },
  apply(world, playerId, input: Bow3dInput) {
    if (input.kind === 'aim') {
      setBow3dAim(world, playerId, input.u, input.v, input.holding)
      return { status: 'accepted' }
    }
    const result = releaseBow3d(world, playerId, input.u, input.v, input.charge)
    if (result.status === 'accepted') return { status: 'accepted' }
    return { status: 'refused', reason: result.reason }
  },
  step: stepBow3d,
  presence: setBow3dPresence,
  tick: (world) => world.tick,
  boardBinaryFrame: (world, _clock, matchId) => encodeBow3dBinary(snapshotBow3d(world, matchIdHash16(matchId))),
  boardFrame: (world) => ({ snapshot: snapshotBow3d(world, 0) }),
  playerFrame(world, playerId, clock: Clock) {
    if (!Object.hasOwn(world.players, playerId)) return null
    const p = world.players[playerId]
    return {
      player: {
        id: p.id,
        score: p.score,
        hits: p.hits,
        misses: p.misses,
        shots: p.shots,
        reloadUntilMs: clock(p.reloadUntilMs),
      },
    }
  },
  results: bow3dResults,
  finished: (world) => world.nowMs >= world.config.ceaseFireMs && !world.arrows.some((a) => a.state === 0),
  hostStatus(world) {
    const [best, next] = Object.values(world.players).sort((a, b) => b.score - a.score)
    if (!best?.score) return [{ text: 'No hits yet', role: 'headline' }]
    if (best.score === next?.score) return [{ text: `Tied at ${best.score} points`, role: 'headline' }]
    return [{ text: `ahead · ${best.score} points`, players: [best.id], role: 'headline' }]
  },
  hostUnit: 'points',
  hostRows: (world) => Object.values(world.players).map((p) => ({
    players: [p.id],
    score: p.score,
    ...(p.shots === 0 ? { word: 'no shot yet', tone: 'wait' as const } : {}),
  })),
}
