export const PATTERNS = {
  open: [40, 40, 40],
  press: [60],
  up: [30, 50, 90],
  award: [30, 50, 30, 50, 90],
  out: [120, 60, 120],
  refuse: [12],
  verdict: [20, 70, 20, 70, 20],
  pick: [30],
  stop: [40],
  loose: [55],
  thud: [90],
  hurt: [50, 40, 50],
} as const satisfies Record<string, readonly number[]>

export type Haptic = keyof typeof PATTERNS

export function pulses(pattern: readonly number[]): number[] {
  const starts: number[] = []
  let at = 0
  pattern.forEach((ms, i) => {
    if (i % 2 === 0) starts.push(at)
    at += ms
  })
  return starts
}

const LATE_MS = 600
let ticker: HTMLLabelElement | null | undefined
let forget: (() => void) | undefined

function switchTicker(): HTMLLabelElement | null {
  if (ticker !== undefined) return ticker
  if (typeof document === 'undefined' || !matchMedia('(pointer: coarse)').matches) return (ticker = null)
  const label = document.createElement('label')
  label.setAttribute('aria-hidden', 'true')
  label.style.display = 'none'
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.setAttribute('switch', '')
  label.append(input)
  document.body.append(label)
  return (ticker = label)
}

export function tick(ms = 10): void {
  if (typeof navigator === 'undefined') return
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(ms)
    return
  }
  if (navigator.userActivation?.isActive === false) return
  switchTicker()?.click()
}

export function haptic(name: Haptic): void {
  if (typeof navigator === 'undefined') return
  const pattern = PATTERNS[name]
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate([...pattern])
    return
  }
  const label = switchTicker()
  if (!label) return
  const tick = () => {
    for (const at of pulses(pattern)) {
      if (at === 0) label.click()
      else setTimeout(() => label.click(), at)
    }
  }
  forget?.()
  if (navigator.userActivation?.isActive !== false) return tick()
  const late = () => {
    forget?.()
    tick()
  }
  const expire = setTimeout(() => forget?.(), LATE_MS)
  forget = () => {
    clearTimeout(expire)
    document.removeEventListener('pointerup', late, true)
    forget = undefined
  }
  document.addEventListener('pointerup', late, true)
}
