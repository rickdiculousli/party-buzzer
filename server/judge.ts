import { appendFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { matchAnswer, retryableReason, type RetryReason } from './match.ts'
import type { Hub, Conn } from './hub.ts'
import { MID_ATTEMPT_GRACE_MS, type PlayerId } from '../shared/protocol.ts'

export type Transcribe = (wavPath: string, hints?: string[]) => Promise<string | null>

export type JudgeOpts = {
  transcribe?: Transcribe
  debugDir?: string
  log?: boolean
  onPrime?: () => void
}

export const RETRY_GRACE_FLOOR_MS = 3000
export const MID_ATTEMPT_UPLOAD_SLACK_MS = 600
export const PAUSE_TALKING_FLOOR_MS = 2000

export type AnswerResult =
  | { ok: true; hit: boolean; transcript: string }
  | { ok: true; retry: true; reason: RetryReason; transcript: string; finalTry: boolean }
  | { ok: false }

type WindowPhase =
  | { kind: 'open'; until?: number; talking: boolean; graceTriggered: boolean }
  | { kind: 'midGrace'; dueAt: number; talking: boolean }
  | { kind: 'transcribing'; remainingMs?: number; graceTriggered: boolean }
  | { kind: 'paused'; resume: 'open' | 'midGrace'; remainingMs?: number; graceTriggered: boolean; interruptedHold: boolean }
  | { kind: 'pendingVerdict'; name: string; transcript: string; hit: boolean; neg: number; answers: string[] }

type ActiveWindow = {
  key: string
  playerId: PlayerId
  phase: WindowPhase
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'unknown'
}

function judgePayload(until?: number, opts?: { checking?: boolean; final?: boolean }) {
  return {
    ...(until !== undefined && { until }),
    ...(opts?.checking && { checking: true as const }),
    ...(opts?.final && { final: true as const }),
  }
}

export class Judge {
  private hub: Hub
  private transcribe: Transcribe | undefined
  private debugDir: string | undefined
  private log: boolean
  private onPrime: (() => void) | undefined
  private conn: Conn = { id: 'judge', role: 'host', send: () => {} }
  private primed: string[] | undefined
  private active: ActiveWindow | undefined
  private submittedFor: string | undefined
  private timer: NodeJS.Timeout | undefined
  private paused = false

  constructor(hub: Hub, opts: JudgeOpts = {}) {
    this.hub = hub
    this.transcribe = opts.transcribe
    this.debugDir = opts.debugDir
    this.log = !!opts.log
    this.onPrime = opts.onPrime
  }

  prime(answers: string[]): void {
    this.primed = [...answers]
    this.onPrime?.()
  }

  unprime(): void {
    this.primed = undefined
    if (!this.active) return
    this.closeWindow()
    this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: undefined })
  }

  setTalking(playerId: PlayerId, talking: boolean): void {
    if (this.paused || !this.active || this.active.playerId !== playerId) return
    const { key, phase } = this.active
    if (phase.kind === 'open') {
      phase.talking = talking
      return
    }
    if (phase.kind === 'midGrace') {
      phase.talking = talking
      if (!talking) {
        const left = Math.max(0, phase.dueAt - Date.now())
        const tight = Math.min(left, MID_ATTEMPT_UPLOAD_SLACK_MS)
        phase.dueAt = Date.now() + tight
        this.armTimer(tight, () => this.lapse(key))
      }
    }
  }

  pause(): void {
    this.paused = true
    this.clearTimer()
    if (!this.active) return
    const { phase } = this.active
    if (phase.kind === 'open') {
      const remainingMs = phase.until !== undefined ? Math.max(0, phase.until - Date.now()) : undefined
      this.active.phase = {
        kind: 'paused',
        resume: 'open',
        remainingMs,
        graceTriggered: phase.graceTriggered,
        interruptedHold: phase.talking,
      }
    } else if (phase.kind === 'midGrace') {
      const remainingMs = Math.max(0, phase.dueAt - Date.now())
      this.active.phase = {
        kind: 'paused',
        resume: 'midGrace',
        remainingMs,
        graceTriggered: true,
        interruptedHold: true,
      }
    }
  }

  resume(): void {
    this.paused = false
    if (this.active) {
      const { key, playerId, phase } = this.active
      const state = this.hub.state
      const sameLock =
        state.round.phase === 'LOCKED' &&
        state.round.order[0]?.playerId === playerId &&
        `${state.round.attemptId}:${playerId}` === key
      if (!sameLock) {
        this.closeWindow()
      } else if (phase.kind === 'pendingVerdict') {
        if (this.primed === phase.answers) {
          this.closeWindow()
          this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: undefined })
          this.hub.send(this.conn, {
            t: 'act',
            act: 'spoken',
            data: { name: phase.name, transcript: phase.transcript, hit: phase.hit },
          })
          this.hub.dispatch(phase.hit ? { a: 'correct' } : { a: 'wrong', neg: phase.neg })
          return
        }
        this.closeWindow()
      } else if (phase.kind === 'paused') {
        const capMs = state.answerWindowSec > 0 ? state.answerWindowSec * 1000 : 0
        if (phase.resume === 'midGrace') {
          const graceMs = capMs > 0 ? Math.min(RETRY_GRACE_FLOOR_MS, capMs) : RETRY_GRACE_FLOOR_MS
          const until = Date.now() + graceMs
          this.active.phase = { kind: 'open', until, talking: false, graceTriggered: true }
          this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: judgePayload(until, { final: true }) })
          this.armTimer(graceMs, () => this.onOpenTimeout(key))
          return
        }
        let rem = phase.remainingMs
        if (rem !== undefined && phase.interruptedHold && capMs > 0) {
          rem = Math.max(rem, Math.min(PAUSE_TALKING_FLOOR_MS, capMs))
        }
        const until = rem !== undefined ? Date.now() + rem : undefined
        this.active.phase = { kind: 'open', until, talking: false, graceTriggered: phase.graceTriggered }
        const cur = state.round.judge
        if (cur?.until !== until || !!cur?.checking || !!cur?.final !== phase.graceTriggered) {
          this.hub.send(this.conn, {
            t: 'act',
            act: 'judgeWindow',
            data: judgePayload(until, { final: phase.graceTriggered }),
          })
        }
        if (rem !== undefined) this.armTimer(rem, () => this.onOpenTimeout(key))
        return
      } else if (phase.kind === 'transcribing') {
        return
      }
    }
    this.onStateChange()
  }

  onStateChange(): void {
    const state = this.hub.state
    const leader = state.round.order[0]
    if (state.round.phase !== 'LOCKED' || !leader || !this.primed || !this.transcribe) {
      if (this.active && (state.round.phase !== 'LOCKED' || !leader)) this.closeWindow()
      return
    }
    if (this.paused) return
    const key = `${state.round.attemptId}:${leader.playerId}`
    if (this.active?.key === key || this.submittedFor === key) return
    this.closeWindow()
    const sec = state.answerWindowSec
    const until = sec > 0 ? Date.now() + sec * 1000 : undefined
    this.active = {
      key,
      playerId: leader.playerId,
      phase: { kind: 'open', until, talking: false, graceTriggered: false },
    }
    this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: judgePayload(until) })
    if (until !== undefined) this.armTimer(sec * 1000, () => this.onOpenTimeout(key))
  }

  async submit(playerId: PlayerId, body: Buffer, isText: boolean): Promise<AnswerResult> {
    if (this.paused) return { ok: false }
    const state = this.hub.state
    const leader = state.round.order[0]
    if (
      !this.primed ||
      !this.active ||
      state.round.phase !== 'LOCKED' ||
      leader?.playerId !== playerId ||
      this.active.playerId !== playerId ||
      (this.active.phase.kind !== 'open' && this.active.phase.kind !== 'midGrace')
    ) {
      return { ok: false }
    }
    const answers = this.primed
    const key = this.active.key
    const name = leader.name
    const neg = state.round.value
    const phase = this.active.phase
    const graceTriggered = phase.kind === 'midGrace' || phase.graceTriggered
    const remainingMs =
      phase.kind === 'open' && phase.until !== undefined
        ? Math.max(0, phase.until - Date.now())
        : undefined

    this.clearTimer()
    this.active.phase = { kind: 'transcribing', remainingMs, graceTriggered }
    this.hub.send(this.conn, {
      t: 'act',
      act: 'judgeWindow',
      data: judgePayload(undefined, { checking: true, final: graceTriggered }),
    })

    const transcript = isText ? body.toString('utf8').trim() : await this.hear(body, answers)
    if (
      this.hub.state.round.phase !== 'LOCKED' ||
      this.hub.state.round.order[0]?.playerId !== playerId ||
      `${this.hub.state.round.attemptId}:${playerId}` !== key ||
      this.primed !== answers ||
      this.active?.key !== key ||
      this.active.phase.kind !== 'transcribing'
    ) {
      return { ok: false }
    }

    const hit = !!transcript && matchAnswer(transcript, answers)
    const retryReason = !hit && !graceTriggered ? retryableReason(transcript) : null
    if (retryReason) {
      const floorMs =
        this.hub.state.answerWindowSec > 0
          ? Math.min(RETRY_GRACE_FLOOR_MS, this.hub.state.answerWindowSec * 1000)
          : 0
      const triggeredNow = remainingMs !== undefined && floorMs > 0 && remainingMs < floorMs
      const nextMs = remainingMs !== undefined ? (triggeredNow ? floorMs : remainingMs) : undefined
      if (!isText && (this.log || this.debugDir)) {
        console.log(
          `[stt] ${name}: ${JSON.stringify(transcript)} -> retry (${retryReason}${triggeredNow ? ', final grace' : ''})`,
        )
      }
      if (this.paused) {
        this.active.phase = {
          kind: 'paused',
          resume: 'open',
          remainingMs: nextMs,
          graceTriggered: triggeredNow,
          interruptedHold: false,
        }
        this.hub.send(this.conn, {
          t: 'act',
          act: 'judgeWindow',
          data: judgePayload(undefined, { final: triggeredNow }),
        })
        return { ok: true, retry: true, reason: retryReason, transcript, finalTry: triggeredNow }
      }
      const nextUntil = nextMs !== undefined ? Date.now() + nextMs : undefined
      this.active.phase = {
        kind: 'open',
        until: nextUntil,
        talking: false,
        graceTriggered: triggeredNow,
      }
      this.hub.send(this.conn, {
        t: 'act',
        act: 'judgeWindow',
        data: judgePayload(nextUntil, { final: triggeredNow }),
      })
      if (nextMs !== undefined) this.armTimer(nextMs, () => this.onOpenTimeout(key))
      return { ok: true, retry: true, reason: retryReason, transcript, finalTry: triggeredNow }
    }

    this.submittedFor = key
    if (!isText && (this.log || this.debugDir)) {
      const saved = !hit && this.hub.state.saveWrongSpoken ? this.saveWrong(body, name, transcript, answers) : undefined
      const tail = saved ? ` [saved ${saved}]` : ''
      console.log(`[stt] ${name}: ${JSON.stringify(transcript)} -> ${hit ? 'hit' : 'miss'} (expected: ${answers.join(' | ')})${tail}`)
    }
    if (this.paused) {
      this.active.phase = { kind: 'pendingVerdict', name, transcript, hit, neg, answers }
      this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: undefined })
      return { ok: true, hit, transcript }
    }
    this.closeWindow()
    this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: undefined })
    this.hub.send(this.conn, { t: 'act', act: 'spoken', data: { name, transcript, hit } })
    this.hub.dispatch(hit ? { a: 'correct' } : { a: 'wrong', neg })
    return { ok: true, hit, transcript }
  }

  private async hear(body: Buffer, answers: string[]): Promise<string> {
    const path = join(tmpdir(), `buzzer-answer-${randomUUID()}.wav`)
    try {
      writeFileSync(path, body)
      return (await this.transcribe?.(path, answers)) ?? ''
    } finally {
      rmSync(path, { force: true })
    }
  }

  private saveWrong(body: Buffer, player: string, transcript: string, answers: string[]): string | undefined {
    if (!this.debugDir) return undefined
    try {
      mkdirSync(this.debugDir, { recursive: true })
      const at = new Date().toISOString()
      const stamp = at.replace(/[:.]/g, '-')
      const file = `${stamp}-${slug(player)}-${slug(answers[0] ?? 'answer')}.wav`
      writeFileSync(join(this.debugDir, file), body)
      appendFileSync(
        join(this.debugDir, 'log.jsonl'),
        `${JSON.stringify({ at, player, transcript, answers, file, bytes: body.length })}\n`,
      )
      return file
    } catch (err) {
      console.warn(`[stt] failed to save wrong spoken audio — ${(err as Error).message}`)
      return undefined
    }
  }

  private onOpenTimeout(key: string): void {
    if (this.paused || !this.active || this.active.key !== key || this.active.phase.kind !== 'open') return
    if (this.active.phase.talking) {
      const ms = MID_ATTEMPT_GRACE_MS + MID_ATTEMPT_UPLOAD_SLACK_MS
      this.active.phase = { kind: 'midGrace', dueAt: Date.now() + ms, talking: true }
      this.armTimer(ms, () => this.lapse(key))
      return
    }
    this.lapse(key)
  }

  private lapse(key: string): void {
    if (this.paused || !this.active || this.active.key !== key) return
    if (this.active.phase.kind !== 'open' && this.active.phase.kind !== 'midGrace') return
    const state = this.hub.state
    const leader = state.round.order[0]
    if (state.round.phase !== 'LOCKED' || !leader) return
    const neg = state.round.value
    this.submittedFor = key
    this.closeWindow()
    this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: undefined })
    this.hub.send(this.conn, {
      t: 'act',
      act: 'spoken',
      data: { name: leader.name, transcript: '', hit: false },
    })
    this.hub.dispatch({ a: 'wrong', neg })
  }

  private armTimer(ms: number, fn: () => void): void {
    this.clearTimer()
    this.timer = setTimeout(fn, Math.max(0, ms))
    this.timer.unref?.()
  }

  private clearTimer(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private closeWindow(): void {
    this.clearTimer()
    this.active = undefined
  }
}
