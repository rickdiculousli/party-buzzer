export type TimedSnapshot = {
  simMs: number
}

export type SampledSnapshot<T extends TimedSnapshot> = {
  a: T
  b: T
  alpha: number
  renderSimMs: number
}

export const DEFAULT_INTERP_DELAY_MS = 55
const MAX_BUFFER = 8
const SNAP_GAP_MS = 250
const SLEW_RATE = 0.08

export class SnapshotBuffer<T extends TimedSnapshot> {
  private entries: T[] = []
  private offsetMs: number | null = null
  private readonly delayMs: number

  constructor(delayMs = DEFAULT_INTERP_DELAY_MS) {
    this.delayMs = delayMs
  }

  push(snapshot: T, nowPerfMs: number): void {
    const prev = this.entries[this.entries.length - 1]
    if (prev && snapshot.simMs < prev.simMs) {
      this.entries = [snapshot]
      this.offsetMs = snapshot.simMs - nowPerfMs
      return
    }
    if (prev && snapshot.simMs === prev.simMs) {
      this.entries[this.entries.length - 1] = snapshot
      this.offsetMs = snapshot.simMs - nowPerfMs
      return
    }
    this.entries.push(snapshot)
    if (this.entries.length > MAX_BUFFER) this.entries.shift()
    const measured = snapshot.simMs - nowPerfMs
    if (this.offsetMs === null || Math.abs(measured - this.offsetMs) > SNAP_GAP_MS) {
      this.offsetMs = measured
    } else {
      this.offsetMs += (measured - this.offsetMs) * SLEW_RATE
    }
  }

  latest(): T | null {
    return this.entries.length ? this.entries[this.entries.length - 1] : null
  }

  sample(nowPerfMs: number): SampledSnapshot<T> | null {
    const n = this.entries.length
    if (n === 0) return null
    if (n === 1 || this.offsetMs === null) {
      const only = this.entries[n - 1]
      return { a: only, b: only, alpha: 1, renderSimMs: only.simMs }
    }
    const target = nowPerfMs + this.offsetMs - this.delayMs
    const first = this.entries[0]
    if (target <= first.simMs) {
      return { a: first, b: first, alpha: 0, renderSimMs: first.simMs }
    }
    const last = this.entries[n - 1]
    if (target >= last.simMs) {
      return { a: last, b: last, alpha: 1, renderSimMs: last.simMs }
    }
    for (let i = 0; i < n - 1; i++) {
      const a = this.entries[i]
      const b = this.entries[i + 1]
      if (target >= a.simMs && target <= b.simMs) {
        const span = b.simMs - a.simMs
        const alpha = span > 0 ? (target - a.simMs) / span : 1
        return { a, b, alpha, renderSimMs: target }
      }
    }
    return { a: last, b: last, alpha: 1, renderSimMs: last.simMs }
  }

  reset(): void {
    this.entries = []
    this.offsetMs = null
  }
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
