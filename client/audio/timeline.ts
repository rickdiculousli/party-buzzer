import type { Cue, MomentPlan } from '../../shared/choreography.ts'
import type { Revealing } from '../../shared/wall.ts'
import type { PlayOpts } from './engine.ts'

export const FRESH_GRACE_MS = 80

export type RevealOwnership = {
  holding: Revealing | undefined
  settled: boolean
  awardKey: string
  settledKey: string
}

export function isRevealOwnedScoreChange(prev: RevealOwnership, next: RevealOwnership, scoresUpNow: boolean): boolean {
  return (
    scoresUpNow ||
    (prev.holding !== undefined && next.holding === undefined) ||
    (!prev.settled && next.settled) ||
    (!!next.awardKey && next.awardKey !== prev.awardKey) ||
    (!!next.settledKey && next.settledKey !== prev.settledKey)
  )
}

export type TimelinePlayPort = {
  play(cue: Cue, opts?: PlayOpts): () => void
  isCold(): boolean
}

type TimelineState =
  | { phase: 'idle' }
  | { phase: 'playing'; id: string; plan: MomentPlan; started: number; stops: (() => void)[] }
  | { phase: 'paused'; id: string; plan: MomentPlan; wasPlaying: boolean; roomPaused: boolean; lastNowMs: number; syncedAt: number }

export type TimelineSyncOpts = {
  nowMs: number
  paused: boolean
  clockMs?: number
}

export class TimelinePlayer {
  private port: TimelinePlayPort
  private state: TimelineState = { phase: 'idle' }
  private nowClock: () => number

  constructor(port: TimelinePlayPort, nowClock: () => number = () => performance.now()) {
    this.port = port
    this.nowClock = nowClock
  }

  private halt(): void {
    if (this.state.phase === 'playing') {
      for (const stop of this.state.stops) stop()
    }
  }

  private scheduleCue(plan: MomentPlan, index: number, lagMs: number, graceMs: number): () => void {
    const c = plan.cues[index]!
    const wait = c.offsetMs - lagMs
    const opts: PlayOpts = {
      offsetMs: Math.max(0, wait),
      ...(wait < -graceMs && { intoMs: lagMs - c.offsetMs }),
      ...(c.gain !== undefined && { gain: c.gain }),
      ...(c.rateScale !== undefined && { rateScale: c.rateScale }),
    }
    return this.port.play(c.cue, opts)
  }

  private startPlan(plan: MomentPlan, nowMs: number, graceMs: number): void {
    this.halt()
    const lag = Math.max(0, nowMs - plan.originMs)
    const stops = plan.cues.map((_, i) => this.scheduleCue(plan, i, lag, graceMs))
    this.state = { phase: 'playing', id: plan.id, plan, started: plan.cues.length, stops }
  }

  sync(plan: MomentPlan | null, { nowMs, paused, clockMs = this.nowClock() }: TimelineSyncOpts): void {
    if (!plan) {
      this.halt()
      this.state = { phase: 'idle' }
      return
    }

    if (paused) {
      if (this.state.phase === 'playing' && this.state.id === plan.id) {
        this.halt()
        this.state = { phase: 'paused', id: plan.id, plan, wasPlaying: true, roomPaused: true, lastNowMs: nowMs, syncedAt: clockMs }
        return
      }
      if (this.state.phase === 'paused' && this.state.id === plan.id) {
        this.state = { ...this.state, plan, roomPaused: true, lastNowMs: nowMs, syncedAt: clockMs }
        return
      }
      this.halt()
      this.state = { phase: 'paused', id: plan.id, plan, wasPlaying: false, roomPaused: true, lastNowMs: nowMs, syncedAt: clockMs }
      return
    }

    if (this.port.isCold()) {
      if (this.state.phase === 'playing') this.halt()
      const wasPlaying = this.state.phase === 'paused' && this.state.id === plan.id && this.state.wasPlaying
      this.state = { phase: 'paused', id: plan.id, plan, wasPlaying, roomPaused: false, lastNowMs: nowMs, syncedAt: clockMs }
      return
    }

    if (this.state.phase === 'playing' && this.state.id === plan.id) {
      const lag = Math.max(0, nowMs - plan.originMs)
      for (let i = this.state.started; i < plan.cues.length; i++) {
        this.state.stops.push(this.scheduleCue(plan, i, lag, FRESH_GRACE_MS))
      }
      this.state.plan = plan
      this.state.started = plan.cues.length
      return
    }

    const rejoin = this.state.phase === 'paused' && this.state.id === plan.id && (this.state.wasPlaying || !this.state.roomPaused)
    this.startPlan(plan, nowMs, rejoin ? 0 : FRESH_GRACE_MS)
  }

  onUnlock(clockMs = this.nowClock()): void {
    if (this.port.isCold()) return
    if (this.state.phase !== 'paused' || this.state.roomPaused) return
    const { plan, lastNowMs, syncedAt } = this.state
    const elapsedSinceSync = Math.max(0, clockMs - syncedAt)
    this.startPlan(plan, lastNowMs + elapsedSinceSync, 0)
  }

  dispose(): void {
    this.halt()
    this.state = { phase: 'idle' }
  }
}
