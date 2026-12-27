import { TUNE, type Tunable } from '../shared/tunables.ts'

export { TUNE, type Tunable }

export function parseTune(raw: string, fallback: number): number {
  const v = raw.trim()
  const n = parseFloat(v)
  if (!Number.isFinite(n)) return fallback
  return /[^m]s$/.test(v) ? n * 1000 : n
}

export function tune(name: Tunable, scope?: Element): number {
  return parseTune(
    getComputedStyle(scope ?? document.documentElement).getPropertyValue(name),
    TUNE[name],
  )
}

export function markGap(scope?: Element): number {
  return tune('--mark-stagger', scope)
}

export function readTunables(scope?: Element): Record<Tunable, number> {
  if (typeof getComputedStyle !== 'function' || typeof document === 'undefined') return { ...TUNE }
  const style = getComputedStyle(scope ?? document.documentElement)
  return {
    '--mark-stagger': parseTune(style.getPropertyValue('--mark-stagger'), TUNE['--mark-stagger']),
    '--type-chunk': parseTune(style.getPropertyValue('--type-chunk'), TUNE['--type-chunk']),
    '--verdict-hold': parseTune(style.getPropertyValue('--verdict-hold'), TUNE['--verdict-hold']),
    '--penalty-dwell': parseTune(style.getPropertyValue('--penalty-dwell'), TUNE['--penalty-dwell']),
    '--dead-answer-at': parseTune(style.getPropertyValue('--dead-answer-at'), TUNE['--dead-answer-at']),
  }
}
