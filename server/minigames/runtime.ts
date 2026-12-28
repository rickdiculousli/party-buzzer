import { randomUUID } from 'node:crypto'
import type {
  ActionResult, HostAction, LobbyChange, MinigameFrame, MinigameInputAck, MinigameInputMsg, MinigameLobby,
  MinigameResult, Role, State,
} from '../../shared/protocol.ts'
import { MINIGAME_OPTIONS } from '../../shared/protocol.ts'
import { COUNT_IN_MS } from '../../shared/wall.ts'
import { boolOption, numberOption, type MinigameDefinition, type TouchAudience } from './definition.ts'
import { applyLobby } from './lobby.ts'
import { EXTENSION_GAMES } from '../../shared/extensions.ts'
import { MINIGAMES, unplayable } from './registry.ts'

const LANDING_GRACE_MS = 3_000
const INPUT_GRACE_MS = 250
const FRAME_MS = 50
const MAX_STEPS_PER_PUMP = 8

type RuntimeAction = Extract<HostAction,
  { a: 'prepareMinigame' | 'startMinigame' | 'skipMinigameIntro' | 'cancelMinigame' | 'closeMinigame' }>

type Hooks = {
  now?: () => number
  onState: (cause: string) => void
  onFrame: (boardDue?: boolean) => void
  onAck: (playerId: string, ack: MinigameInputAck) => void
  onComplete: (matchId: string, results: MinigameResult[]) => void
}

type Pending = { playerId: string; seq: number; input: unknown; discrete: boolean }

export class MinigameRuntime {
  private state: State
  private hooks: Hooks
  private world: unknown = null
  private readonly now: () => number
  private lastPump = 0
  private accumulator = 0
  private skippedMs = 0
  private lastFrame = 0
  private lastBoardTick = -1
  private pending: Pending[] = []
  private dispositions = new Map<string, MinigameInputAck>()
  private completed = false
  private published: { key: string | number; phase: string; skippedMs: number } | null = null

  constructor(state: State, hooks: Hooks) {
    this.state = state
    this.hooks = hooks
    this.now = hooks.now ?? Date.now
  }

  private definition(): MinigameDefinition<unknown> | null {
    const id = this.state.minigame?.id
    return id && Object.hasOwn(MINIGAMES, id) ? MINIGAMES[id] : null
  }

  host(action: RuntimeAction): ActionResult {
    if (action.a === 'prepareMinigame') {
      if (this.state.round.phase !== 'IDLE' || this.state.minigame?.phase === 'playing' || this.state.minigame?.phase === 'countdown') {
        return { status: 'refused', reason: 'not-idle' }
      }
      if (!Object.hasOwn(MINIGAMES, action.id)) return { status: 'refused', reason: 'unknown-mode' }
      const refusal = MINIGAMES[action.id].prepare?.()
      if (refusal) return { status: 'refused', reason: refusal }
      const options = {
        durationSec: 40,
        ...Object.fromEntries((MINIGAME_OPTIONS[action.id] ?? []).map((spec) => [
          spec.key,
          spec.kind === 'bool' ? boolOption(action.options[spec.key], spec.default) : numberOption(action.options[spec.key], spec.default, spec.min, spec.max),
        ])),
        seed: numberOption(action.options.seed, Math.floor(this.now()), 0, 2_147_483_647),
      }
      this.resetTransient()
      const stakes = MINIGAMES[action.id].stakes?.(options)
      this.state.minigame = {
        id: action.id, matchId: randomUUID(), phase: 'ready', options, participants: [],
        lobby: { teams: {}, volunteers: [], ready: [] },
        ...(stakes ? { stakes } : {}),
      }
      this.refreshSides()
      return { status: 'applied' }
    }

    const session = this.state.minigame
    const definition = this.definition()
    if (!session || !definition) return { status: 'unchanged' }

    if (action.a === 'startMinigame') {
      if (session.phase !== 'ready') return { status: 'unchanged' }
      const participants = this.connected()
      if (participants.length === 0) return { status: 'refused', reason: 'no-players' }
      const lobby: MinigameLobby = session.lobby ?? { teams: {}, volunteers: [], ready: [] }
      const startRefusal = definition.prepare?.() ?? definition.startable?.(lobby, participants)
      if (startRefusal) return { status: 'refused', reason: startRefusal }
      const startsAt = this.now() + (definition.countInMs ?? COUNT_IN_MS)
      session.matchId = randomUUID()
      session.phase = 'countdown'
      session.participants = participants
      lobby.ready = []
      session.startsAt = startsAt
      session.endsAt = definition.untimed ? undefined : startsAt + session.options.durationSec * 1_000
      delete session.results
      delete session.endedAt
      delete session.sides
      const resumed = session.checkpoint && definition.resume ? definition.resume(session.checkpoint.data, session.options) : null
      const created = resumed ?? definition.create(session.options.seed, participants, session.options, lobby, this.state)
      if (resumed) session.participants = resumed.participants
      this.world = created.world
      if ('crews' in created && created.crews) session.crews = created.crews
      else delete session.crews
      if (definition.canSkip?.(this.world)) session.canSkip = true
      else delete session.canSkip
      this.lastPump = startsAt
      this.lastFrame = 0
      this.lastBoardTick = -1
      this.skippedMs = 0
      this.completed = false
      return { status: 'applied' }
    }

    if (action.a === 'skipMinigameIntro') {
      if ((session.phase !== 'countdown' && session.phase !== 'playing') || !this.world) return { status: 'unchanged' }
      const skipped = definition.skip?.(this.world) === true
      if (!skipped) return { status: 'unchanged' }
      if (definition.canSkip?.(this.world)) session.canSkip = true
      else delete session.canSkip
      this.published = null
      return { status: 'applied' }
    }

    if (action.a === 'cancelMinigame') {
      if (session.phase === 'ready') return { status: 'unchanged' }
      this.resetTransient()
      this.state.minigame = {
        ...session, matchId: randomUUID(), phase: 'ready', participants: [],
        options: { ...session.options, seed: (session.options.seed + 1) % 2_147_483_647 },
        startsAt: undefined, endsAt: undefined, endedAt: undefined, results: undefined, crews: undefined, status: undefined, canSkip: undefined,
      }
      return { status: 'applied' }
    }

    this.resetTransient()
    delete this.state.minigame
    return { status: 'applied' }
  }

  input(playerId: string, msg: MinigameInputMsg): void {
    const session = this.state.minigame
    const key = `${playerId}:${msg.seq}`
    const prior = this.dispositions.get(key)
    if (prior) {
      this.hooks.onAck(playerId, prior)
      return
    }
    const kind = this.definition()?.classify(msg.input) ?? null
    const refuse = (reason: NonNullable<MinigameInputAck['reason']>) => {
      if (kind !== 'discrete') return
      const ack: MinigameInputAck = { matchId: msg.matchId, seq: msg.seq, status: 'refused', reason }
      this.dispositions.set(key, ack)
      this.hooks.onAck(playerId, ack)
    }
    if (!session || msg.matchId !== session.matchId || !this.world) return refuse('stale-match')
    if (this.state.pausedAt !== undefined) return refuse('not-playing')
    if (!session.participants.includes(playerId)) return refuse('not-participant')
    if (!Number.isSafeInteger(msg.seq) || msg.seq < 0) return refuse('invalid')
    if (!kind) return
    if (kind === 'continuous') {
      this.pending.push({ playerId, seq: msg.seq, input: msg.input, discrete: false })
      return
    }

    const arrival = this.now()
    const at = (msg.input as { at: number }).at
    if (session.phase !== 'playing') return refuse('not-playing')
    if (!this.definition()?.untimed && (arrival > (session.endsAt ?? 0) + INPUT_GRACE_MS || Math.min(arrival, Math.max(session.startsAt ?? 0, at)) > (session.endsAt ?? 0))) {
      return refuse('not-playing')
    }
    if (this.pending.some((item) => item.discrete && item.playerId === playerId && item.seq === msg.seq)) return
    this.pending.push({ playerId, seq: msg.seq, input: msg.input, discrete: true })
  }

  pump(): void {
    if (this.state.pausedAt !== undefined) return
    const session = this.state.minigame
    const definition = this.definition()
    if (!session || !definition || !this.world || !session.startsAt) return
    if (!definition.untimed && !session.endsAt) return
    const now = this.now()
    if (session.phase === 'countdown') {
      if (now < session.startsAt) {
        if (now - this.lastFrame >= FRAME_MS) {
          this.lastFrame = now
          this.broadcast(definition)
        }
        return
      }
      session.phase = 'playing'
      this.lastPump = session.startsAt
      this.hooks.onState('minigame:playing')
    }
    if (session.phase !== 'playing') return

    definition.presence?.(this.world, this.state.players.filter((player) => player.connected).map((player) => player.id))
    const until = definition.untimed ? now : Math.min(now, session.endsAt! + LANDING_GRACE_MS)
    this.accumulator += Math.max(0, until - this.lastPump)
    this.lastPump = until
    let steps = 0
    while (this.accumulator + 1e-9 >= definition.stepMs && steps < MAX_STEPS_PER_PUMP) {
      for (const item of this.pending.splice(0)) {
        const outcome = definition.apply(this.world, item.playerId, item.input)
        if (!item.discrete) continue
        const ack: MinigameInputAck = outcome.status === 'accepted'
          ? { matchId: session.matchId, seq: item.seq, status: 'accepted' }
          : { matchId: session.matchId, seq: item.seq, status: 'refused', reason: outcome.reason }
        this.dispositions.set(`${item.playerId}:${item.seq}`, ack)
        this.hooks.onAck(item.playerId, ack)
      }
      definition.step(this.world)
      this.accumulator -= definition.stepMs
      steps++
    }
    if (steps === MAX_STEPS_PER_PUMP && this.accumulator >= definition.stepMs) {
      const remainder = this.accumulator % definition.stepMs
      this.skippedMs += this.accumulator - remainder
      this.accumulator = remainder
    }
    const canSkip = definition.canSkip?.(this.world) === true
    if (canSkip !== (session.canSkip === true)) {
      if (canSkip) session.canSkip = true
      else delete session.canSkip
      this.hooks.onState('minigame:skip')
    }
    const over = definition.finished?.(this.world) === true || (!definition.untimed && now >= session.endsAt! + LANDING_GRACE_MS)
    this.broadcast(definition, over)
    if (!this.completed && over) {
      this.completed = true
      this.hooks.onComplete(session.matchId, definition.results(this.world))
    }
  }

  frameFor(role: Role, playerId?: string): MinigameFrame | null {
    const session = this.state.minigame
    const definition = this.definition()
    const world = this.world
    if (!session || !definition || !world) return null
    const base = { id: session.id, matchId: session.matchId, tick: definition.tick(world), serverTime: this.now() }
    const clock = this.clock(session)
    if (role === 'board') return { ...base, role: 'board', ...definition.boardFrame(world, clock) } as MinigameFrame
    if (role === 'host') {
      const meter = definition.hostMeter?.(world)
      return { ...base, role: 'host', rows: definition.hostRows?.(world, clock) ?? [], ...(meter && { meter }), ...(definition.hostUnit && { unit: definition.hostUnit }) }
    }
    const player = playerId ? definition.playerFrame(world, playerId, clock) : null
    if (!player) return { ...base, role: 'spectator' } as MinigameFrame
    return { ...base, role: 'player', ...player } as MinigameFrame
  }

  boardBinaryFrame(): Uint8Array | null {
    const session = this.state.minigame
    const definition = this.definition()
    const world = this.world
    if (!session || !definition?.boardBinaryFrame || !world) return null
    return definition.boardBinaryFrame(world, this.clock(session), session.matchId, this.now())
  }

  boardBinaryTo(playerId?: string): boolean {
    return !!playerId && !!this.world && this.definition()?.boardBinaryTo?.(this.world, playerId) === true
  }

  finish(matchId: string, results: MinigameResult[]): boolean {
    const session = this.state.minigame
    if (!session || session.matchId !== matchId || session.phase !== 'playing') return false
    session.phase = 'results'
    session.endedAt = this.now()
    session.results = results
    delete session.checkpoint
    delete session.status
    delete session.canSkip
    this.resetTransient(false)
    return true
  }

  refreshSides(): void {
    const session = this.state.minigame
    const sides = this.definition()?.sides
    if (!session || session.phase !== 'ready' || !sides) return
    session.sides = sides(session.options.seed, this.connected(), session.options, session.lobby ?? { teams: {}, volunteers: [], ready: [] }, this.state)
  }

  private connected(): string[] {
    return this.state.players.filter((player) => player.connected).map((player) => player.id).sort()
  }

  lobby(playerId: string, change: LobbyChange): boolean {
    const session = this.state.minigame
    if (!session?.lobby || session.phase !== 'ready') return false
    if (!this.state.players.some((player) => player.id === playerId)) return false
    return applyLobby(session.lobby, playerId, change, EXTENSION_GAMES[session.id]?.stations)
  }

  touch(playerId: string, msg: { matchId: string; target: string; x: number; y: number }): TouchAudience | null {
    const session = this.state.minigame
    const definition = this.definition()
    if (!session || !definition?.touchAudience || !this.world) return null
    if (session.phase !== 'playing' || msg.matchId !== session.matchId) return null
    if (typeof msg.target !== 'string' || msg.target.length > 40) return null
    const inside = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 1
    if (!inside(msg.x) || !inside(msg.y)) return null
    return definition.touchAudience(this.world, playerId, msg.target)
  }

  stop(): void { this.resetTransient() }

  resume(deltaMs: number): void {
    const session = this.state.minigame
    const definition = this.definition()
    if (!session || !definition || deltaMs <= 0) return
    if (session.phase === 'countdown' && session.startsAt !== undefined) {
      session.startsAt += deltaMs
      if (session.endsAt !== undefined) session.endsAt += deltaMs
      this.lastPump = session.startsAt
      this.published = null
      if (this.world) this.broadcast(definition)
      return
    }
    if (session.phase === 'playing') {
      this.skippedMs += deltaMs
      if (session.endsAt !== undefined) session.endsAt += deltaMs
      this.lastPump = this.now()
      this.published = null
      if (this.world) this.broadcast(definition)
    }
  }

  checkPacks(): boolean {
    const found = unplayable()
    if (JSON.stringify(found) === JSON.stringify(this.state.unplayable ?? {})) return false
    if (Object.keys(found).length) this.state.unplayable = found
    else delete this.state.unplayable
    return true
  }

  private saveProgress(definition: MinigameDefinition<unknown>): void {
    const session = this.state.minigame!
    const saved = definition.checkpoint?.(this.world)
    if (saved && saved.version !== session.checkpoint?.version) {
      session.checkpoint = saved
      this.hooks.onState('minigame:checkpoint')
    }
    if (!definition.hostStatus) return
    const status = definition.hostStatus(this.world, this.clock(session))
    if (JSON.stringify(status) !== JSON.stringify(session.status)) {
      session.status = status
      this.hooks.onState('minigame:status')
    }
  }

  private clock(session: NonNullable<State['minigame']>) {
    return (worldMs: number) => session.startsAt! + this.skippedMs + worldMs
  }

  private broadcast(definition: MinigameDefinition<unknown>, over = false): void {
    const key = definition.frameKey?.(this.world)
    if (key !== undefined) {
      const phase = this.state.minigame!.phase
      if (this.published?.key === key && this.published.phase === phase && this.published.skippedMs === this.skippedMs) return
      this.published = { key, phase, skippedMs: this.skippedMs }
    }
    if (this.state.minigame!.phase === 'playing') this.saveProgress(definition)
    const tick = definition.tick(this.world)
    const every = definition.boardFrameEveryTicks ?? 1
    const boardDue = every <= 1 || this.state.minigame!.phase !== 'playing' || this.lastBoardTick < 0 || tick - this.lastBoardTick >= every || over
    if (boardDue) this.lastBoardTick = tick
    this.hooks.onFrame(boardDue)
    if (boardDue) definition.afterFrame?.(this.world)
  }

  private resetTransient(clearCompleted = true): void {
    this.world = null
    this.pending = []
    this.dispositions.clear()
    this.accumulator = 0
    this.published = null
    this.lastBoardTick = -1
    this.skippedMs = 0
    if (clearCompleted) this.completed = false
  }
}
