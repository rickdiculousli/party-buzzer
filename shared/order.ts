import type { PlayerId } from './protocol.ts'

export const ORDER_COUNT = 4

export const ORDER_SEC = 25

export const ORDER_MS = {
  window: ORDER_SEC * 1000,
  lead: 420,
  turn: 420,
  mid: 210,
  pairGap: 140,
  restGap: 420,
  hold: 1050,
  summary: 480,
  settle: 700,
  nobodyAfter: 1140,
  stamp: 260,
}

export type OrderItem = { text: string; fact: string }

export type OrderStamps = [number, number, number, number]

export type Ordering = {
  items: string[]
  facts?: string[]
  steps?: number[][]
}

export function encodeOrder(stamps: readonly number[]): number {
  if (stamps.length !== ORDER_COUNT) return 0
  let out = 0
  let mult = 1
  for (let i = 0; i < ORDER_COUNT; i++) {
    out += stamps[i]! * mult
    mult *= 5
  }
  return out
}

export function decodeOrder(value: number): OrderStamps | null {
  if (!Number.isInteger(value) || value < 1 || value > 624) return null
  const out: number[] = []
  const seen = new Set<number>()
  let n = value
  for (let i = 0; i < ORDER_COUNT; i++) {
    const d = n % 5
    n = Math.floor(n / 5)
    if (d < 0 || d > ORDER_COUNT) return null
    if (d > 0) {
      if (seen.has(d)) return null
      seen.add(d)
    }
    out.push(d)
  }
  if (seen.size === 0) return null
  return out as OrderStamps
}

export function isValidOrder(value: number): boolean {
  return decodeOrder(value) !== null
}

export function emptyStamps(): OrderStamps {
  return [0, 0, 0, 0]
}

export function tapOrder(stamps: readonly number[], index: number): OrderStamps {
  const next = [stamps[0] ?? 0, stamps[1] ?? 0, stamps[2] ?? 0, stamps[3] ?? 0] as OrderStamps
  if (index < 0 || index >= ORDER_COUNT) return next
  if (next[index] !== 0) {
    next[index] = 0
    return next
  }
  for (let rank = 1; rank <= ORDER_COUNT; rank++) {
    if (!next.includes(rank)) {
      next[index] = rank
      break
    }
  }
  return next
}

function hashSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function shuffleOrder(seed: string): [number, number, number, number] {
  const perm = [0, 1, 2, 3]
  let s = hashSeed(seed) || 1
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s >>> 16
  }
  for (let i = perm.length - 1; i > 0; i--) {
    const j = next() % (i + 1)
    ;[perm[i], perm[j]] = [perm[j]!, perm[i]!]
  }
  if (perm[0] === 0 && perm[1] === 1 && perm[2] === 2 && perm[3] === 3) {
    const swap = next() % 3
    ;[perm[swap], perm[swap + 1]] = [perm[swap + 1]!, perm[swap]!]
  }
  return perm as [number, number, number, number]
}

export function prepareOrder(items: readonly OrderItem[], seed: string): {
  items: string[]
  facts: string[]
  truth: number
} {
  const perm = shuffleOrder(seed)
  const shuffledItems = perm.map((trueIdx) => items[trueIdx]!.text)
  const shuffledFacts = perm.map((trueIdx) => items[trueIdx]!.fact)
  const truthStamps = perm.map((trueIdx) => trueIdx + 1)
  return { items: shuffledItems, facts: shuffledFacts, truth: encodeOrder(truthStamps) }
}

export function countRight(answer: number | undefined, truth: number | undefined): number {
  if (answer === undefined || truth === undefined) return 0
  const a = decodeOrder(answer)
  const t = decodeOrder(truth)
  if (!a || !t) return 0
  let right = 0
  for (let i = 0; i < ORDER_COUNT; i++) {
    if (a[i] === t[i]) right += 1
  }
  return right
}

export function orderPayFor(right: number, value: number): number {
  if (right <= 0) return 0
  if (right >= ORDER_COUNT) return value * 2
  return Math.round((right * value) / ORDER_COUNT)
}

export function orderPays(answers: Record<PlayerId, number>, truth: number, value: number): Record<PlayerId, number> {
  const paid: Record<PlayerId, number> = {}
  for (const [id, ans] of Object.entries(answers)) {
    const points = orderPayFor(countRight(ans, truth), value)
    if (points > 0) paid[id] = points
  }
  return paid
}

export function placeCardIndex(truthStamps: readonly number[], place: number): number {
  return truthStamps.indexOf(place + 1)
}

export function playerGotPlace(stamps: readonly number[] | null, truthStamps: readonly number[], place: number): boolean {
  if (!stamps) return false
  const card = placeCardIndex(truthStamps, place)
  return card >= 0 && stamps[card] === place + 1
}

export function orderRevealSteps(truth: number, answers: Record<PlayerId, number>): number[][] {
  const truthStamps = decodeOrder(truth)
  if (!truthStamps) return [[0, 1, 2, 3]]
  const entries = Object.entries(answers)
    .map(([id, value]) => ({ id, stamps: decodeOrder(value) }))
    .filter((e): e is { id: PlayerId; stamps: OrderStamps } => e.stamps !== null)

  if (entries.length === 0) return [[0, 1, 2, 3]]

  const places = [0, 1, 2, 3]
  const rightCounts = places.map((p) => entries.filter((e) => playerGotPlace(e.stamps, truthStamps, p)).length)
  const hasPerfect = entries.some((e) => places.every((p) => playerGotPlace(e.stamps, truthStamps, p)))

  if (hasPerfect) {
    const sorted = [...places].sort((a, b) => rightCounts[b]! - rightCounts[a]! || a - b)
    return [[sorted[0]!], [sorted[1]!], [sorted[2]!, sorted[3]!]]
  }

  const sorted = [...places].sort((a, b) => rightCounts[a]! - rightCounts[b]! || a - b)
  const steps: number[][] = []
  let alive = entries
  let remaining = sorted

  while (remaining.length > 0) {
    if (remaining.length <= 2) {
      steps.push(remaining)
      break
    }
    const next = remaining[0]!
    steps.push([next])
    remaining = remaining.slice(1)
    alive = alive.filter((e) => playerGotPlace(e.stamps, truthStamps, next))
    if (alive.length === 0) {
      steps.push(remaining.sort((a, b) => a - b))
      break
    }
  }
  return steps
}

export type OrderRevealTimes = {
  turnAt: number[]
  cardAt: [number, number, number, number]
  lightAt: number
  doneAt: number
}

const gapIn = (step: readonly number[]): number => (step.length > 2 ? ORDER_MS.restGap : ORDER_MS.pairGap)

export function orderRevealTimes(steps: readonly (readonly number[])[]): OrderRevealTimes {
  const m = ORDER_MS
  const turnAt: number[] = []
  const cardAt: [number, number, number, number] = [0, 0, 0, 0]
  let t = m.lead
  steps.forEach((step, idx) => {
    turnAt.push(t)
    step.forEach((place, j) => {
      if (place >= 0 && place < ORDER_COUNT) cardAt[place] = t + j * gapIn(step)
    })
    const span = m.turn + Math.max(0, step.length - 1) * gapIn(step)
    t += span + (idx < steps.length - 1 ? m.hold : m.summary)
  })
  const lightAt = t
  return { turnAt, cardAt, lightAt, doneAt: lightAt + m.settle }
}

const SCALE: Record<string, number> = {
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
}

const SHORT_SCALE: Record<string, number> = {
  k: 1e3,
  m: 1e6,
  b: 1e9,
}

export function numericFactKey(fact: string): { value: number; unit: string } | null {
  const cleaned = fact.trim().replace(/−/g, '-')
  const match = cleaned.match(/^(?:(?:about|around|approx\.?|circa)\s+|(?:c\.|~)\s*)?(-)?([$£€¥])?\s*(-?\d[\d,]*(?:\.\d+)?)(?:\s*(thousand|million|billion|bc|bce|ad|ce)\b)?(?:\s*([^\d\s][^\d]*))?$/i)
  if (!match) return null
  if (match[1] && match[3]!.startsWith('-')) return null
  const raw = Number(`${match[1] ?? ''}${match[3]!.replace(/,/g, '')}`)
  if (!Number.isFinite(raw)) return null
  const mod = match[4]?.toLowerCase() ?? ''
  const currency = match[2] ?? ''
  let tail = (match[5] ?? '').trim().toLowerCase().replace(/\.$/, '')
  let value = raw
  if (mod === 'bc' || mod === 'bce') value = -Math.abs(raw)
  else if (mod in SCALE) value = raw * SCALE[mod]!
  else if (!mod && currency && tail in SHORT_SCALE) {
    value = raw * SHORT_SCALE[tail]!
    tail = ''
  }
  const unit = currency ? (tail ? `${currency} ${tail}` : currency) : tail
  return { value, unit }
}

export function orderFactTie(items: readonly OrderItem[]): string | null {
  const seenLabels = new Set<string>()
  const seenFacts = new Set<string>()
  const seenNums: { value: number; unit: string; fact: string }[] = []
  for (const item of items) {
    const labelKey = item.text.trim().toLowerCase()
    const factKey = item.fact.trim().toLowerCase()
    if (seenLabels.has(labelKey)) return `duplicate item "${item.text}"`
    if (seenFacts.has(factKey)) return `tied fact "${item.fact}"`
    seenLabels.add(labelKey)
    seenFacts.add(factKey)
    const num = numericFactKey(item.fact)
    if (num) {
      const hit = seenNums.find((s) => s.unit === num.unit && s.value === num.value)
      if (hit) return `tied numeric facts "${hit.fact}" and "${item.fact}"`
      seenNums.push({ ...num, fact: item.fact })
    }
  }
  return null
}
