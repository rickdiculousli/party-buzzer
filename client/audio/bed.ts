import { nextTick, tickCue, tickGain } from '../../shared/choreography.ts'
import type { Bed } from '../music.ts'
import type { AudioPort } from './engine.ts'

const COUNTDOWN_AHEAD_MS = 150

export function startCountdownTicks({
  until,
  now,
  audio,
  sound,
  early,
  onStruck,
  onZero,
}: {
  until: number
  now: () => number
  audio: Pick<AudioPort, 'play'>
  sound: boolean
  early: () => boolean
  onStruck: (second: number) => void
  onZero?: () => void
}): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = Infinity
  const arm = () => {
    const second = Math.min(nextTick(until - now()), last - 1)
    if (second < 0) return
    timer = setTimeout(() => {
      const offsetMs = Math.max(0, until - second * 1000 - now())
      const cue = tickCue(second)
      if (sound && cue && !early()) audio.play(cue, { offsetMs, gain: tickGain(second) })
      last = second
      timer = setTimeout(() => {
        onStruck(second)
        if (second === 0) onZero?.()
        arm()
      }, offsetMs)
    }, Math.max(0, until - second * 1000 - now() - COUNTDOWN_AHEAD_MS))
  }
  arm()
  return () => clearTimeout(timer)
}

export type BedSpec =
  | { kind: 'none'; slow?: boolean }
  | { kind: 'groove'; intensity: number }
  | { kind: 'tension'; id: string; untilMs: number; totalMs: number }

export type BedDriver = {
  isCold(): boolean
  startBed(name: Bed, offsetMs?: number, endsInMs?: number): void
  stopBed(slow?: boolean): void
  bedIntensity(x: number, overMs?: number): void
}

export class BedController {
  private driver: BedDriver
  private active: 'none' | 'groove' | 'tension' = 'none'
  private tensionId = ''
  private tensionSpanMs = 0
  private lastSpec: BedSpec = { kind: 'none' }
  private lastNowMs = 0
  private lastPaused = false
  private syncedAt = 0
  private nowClock: () => number

  constructor(driver: BedDriver, nowClock: () => number = () => performance.now()) {
    this.driver = driver
    this.nowClock = nowClock
  }

  sync(spec: BedSpec, { nowMs, paused, clockMs = this.nowClock() }: { nowMs: number; paused: boolean; clockMs?: number }): void {
    this.lastSpec = spec
    this.lastNowMs = nowMs
    this.lastPaused = paused
    this.syncedAt = clockMs

    if (paused) {
      if (this.active !== 'none') {
        this.driver.stopBed(true)
        this.active = 'none'
      }
      return
    }

    if (spec.kind === 'none') {
      this.tensionId = ''
      this.tensionSpanMs = 0
      if (this.active !== 'none') {
        this.driver.stopBed(!!spec.slow)
        this.active = 'none'
      }
      return
    }

    if (this.driver.isCold()) return

    if (spec.kind === 'groove') {
      this.tensionId = ''
      this.tensionSpanMs = 0
      this.driver.bedIntensity(spec.intensity)
      if (this.active !== 'groove') {
        this.driver.startBed('groove')
        this.active = 'groove'
      }
      return
    }

    const left = Math.max(0, spec.untilMs - nowMs)
    const changed = spec.id !== this.tensionId
    if (changed) {
      this.tensionId = spec.id
      this.tensionSpanMs = Math.max(spec.totalMs, left)
    } else {
      this.tensionSpanMs = Math.max(this.tensionSpanMs, left)
    }
    if (this.active !== 'tension' || changed) {
      const progress = this.tensionSpanMs > 0 ? Math.min(1, Math.max(0, 1 - left / this.tensionSpanMs)) : 1
      if (this.active === 'tension') this.driver.stopBed(false)
      this.driver.bedIntensity(progress, 0)
      this.driver.startBed('tension', left % 1000, left)
      this.driver.bedIntensity(1, left)
      this.active = 'tension'
    }
  }

  onUnlock(clockMs = this.nowClock()): void {
    if (this.lastPaused || this.lastSpec.kind === 'none' || this.driver.isCold()) return
    const elapsed = Math.max(0, clockMs - this.syncedAt)
    this.sync(this.lastSpec, { nowMs: this.lastNowMs + elapsed, paused: false, clockMs })
  }

  dispose(): void {
    if (this.active !== 'none') this.driver.stopBed(false)
    this.active = 'none'
    this.tensionId = ''
    this.tensionSpanMs = 0
  }
}
