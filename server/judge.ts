import { appendFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { matchAnswer } from './match.ts'
import type { Hub, Conn } from './hub.ts'
import type { PlayerId } from '../shared/protocol.ts'

export type Transcribe = (wavPath: string, hints?: string[]) => Promise<string | null>

export type JudgeOpts = {
  transcribe?: Transcribe
  debugDir?: string
  log?: boolean
  onPrime?: () => void
}

export type AnswerResult = { ok: true; hit: boolean; transcript: string } | { ok: false }

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'unknown'
}

export class Judge {
  private hub: Hub
  private transcribe: Transcribe | undefined
  private debugDir: string | undefined
  private log: boolean
  private onPrime: (() => void) | undefined
  private conn: Conn = { id: 'judge', role: 'host', send: () => {} }
  private primed: string[] | undefined
  private windowKey: string | undefined
  private windowUntil: number | undefined
  private submittedFor: string | undefined
  private timer: NodeJS.Timeout | undefined
  private paused = false
  private pausedKey: string | undefined
  private pausedRemainingMs: number | undefined
  private pendingVerdict: { key: string; playerId: PlayerId; name: string; transcript: string; hit: boolean; neg: number; answers: string[] } | undefined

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
    this.pendingVerdict = undefined
    if (!this.windowKey) return
    this.closeWindow()
    this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: undefined })
  }

  pause(): void {
    this.paused = true
    if (this.timer && this.windowKey && this.windowUntil !== undefined) {
      this.pausedRemainingMs = Math.max(0, this.windowUntil - Date.now())
      this.pausedKey = this.windowKey
      clearTimeout(this.timer)
      this.timer = undefined
    }
  }

  resume(): void {
    this.paused = false
    const pending = this.pendingVerdict
    this.pendingVerdict = undefined
    if (pending) {
      if (
        this.hub.state.round.phase === 'LOCKED' &&
        this.hub.state.round.order[0]?.playerId === pending.playerId &&
        `${this.hub.state.round.attemptId}:${pending.playerId}` === pending.key &&
        this.primed === pending.answers
      ) {
        this.hub.send(this.conn, { t: 'act', act: 'spoken', data: { name: pending.name, transcript: pending.transcript, hit: pending.hit } })
        this.hub.dispatch(pending.hit ? { a: 'correct' } : { a: 'wrong', neg: pending.neg })
        return
      }
    }
    if (this.pausedKey && this.pausedKey === this.windowKey && this.pausedRemainingMs !== undefined) {
      const rem = this.pausedRemainingMs
      const key = this.pausedKey
      this.pausedRemainingMs = undefined
      this.pausedKey = undefined
      this.windowUntil = Date.now() + rem
      this.timer = setTimeout(() => this.lapse(key), rem)
      this.timer.unref?.()
      return
    }
    this.pausedRemainingMs = undefined
    this.pausedKey = undefined
    this.onStateChange()
  }

  onStateChange(): void {
    const state = this.hub.state
    const leader = state.round.order[0]
    if (state.round.phase !== 'LOCKED' || !leader || !this.primed || !this.transcribe) {
      if (this.windowKey && state.round.phase !== 'LOCKED') this.closeWindow()
      return
    }
    if (this.paused) return
    const key = `${state.round.attemptId}:${leader.playerId}`
    if (key === this.windowKey || key === this.submittedFor) return
    this.closeWindow()
    this.windowKey = key
    const sec = state.answerWindowSec
    const until = sec > 0 ? Date.now() + sec * 1000 : undefined
    this.windowUntil = until
    this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: until ? { until } : {} })
    if (until) {
      this.timer = setTimeout(() => this.lapse(key), sec * 1000)
      this.timer.unref?.()
    }
  }

  async submit(playerId: PlayerId, body: Buffer, isText: boolean): Promise<AnswerResult> {
    if (this.paused) return { ok: false }
    const state = this.hub.state
    const leader = state.round.order[0]
    if (
      !this.primed ||
      !this.windowKey ||
      state.round.phase !== 'LOCKED' ||
      leader?.playerId !== playerId
    ) {
      return { ok: false }
    }
    const answers = this.primed
    const key = this.windowKey
    this.submittedFor = key
    const name = leader.name
    const neg = state.round.value
    this.closeWindow()
    this.hub.send(this.conn, { t: 'act', act: 'judgeWindow', data: undefined })

    const transcript = isText ? body.toString('utf8').trim() : await this.hear(body, answers)
    if (
      this.hub.state.round.phase !== 'LOCKED' ||
      this.hub.state.round.order[0]?.playerId !== playerId ||
      `${this.hub.state.round.attemptId}:${playerId}` !== key ||
      this.primed !== answers
    ) {
      return { ok: false }
    }
    const hit = !!transcript && matchAnswer(transcript, answers)
    if (!isText && (this.log || this.debugDir)) {
      const saved = !hit && this.hub.state.saveWrongSpoken ? this.saveWrong(body, name, transcript, answers) : undefined
      const tail = saved ? ` [saved ${saved}]` : ''
      console.log(`[stt] ${name}: ${JSON.stringify(transcript)} -> ${hit ? 'hit' : 'miss'} (expected: ${answers.join(' | ')})${tail}`)
    }
    if (this.paused) {
      this.pendingVerdict = { key, playerId, name, transcript, hit, neg, answers }
      return { ok: true, hit, transcript }
    }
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

  private lapse(key: string): void {
    if (this.windowKey !== key) return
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

  private closeWindow(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.windowKey = undefined
    this.windowUntil = undefined
    this.pausedKey = undefined
    this.pausedRemainingMs = undefined
  }
}
