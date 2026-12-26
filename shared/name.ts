import type { PlayerId } from './protocol.ts'

export const NAME_MS = { window: 45_000, clearedBeat: 400, revealStep: 28, revealCap: 700, fewWinAt: 400, winAt: 780, nobodyAfter: 1140, landMs: 1700 }
export const NAME_FEW = 3
export const missDelay = (i: number, missed: number): number => (missed > NAME_FEW ? Math.round((i * NAME_MS.revealCap) / (missed - 1)) : i * NAME_MS.revealStep)

export const nameWinAt = (missed: number): number => (missed > NAME_FEW ? NAME_MS.winAt : missed ? NAME_MS.fewWinAt : 0)

export type NameItem = { name: string; aliases: string[] }
export type NameIndex = [string, string][]
export type NamedClaim = { item: string; by: PlayerId }

export type NamedRound = {
  total: number
  claims: NamedClaim[]
  missed?: string[]
}

export type NameHint = {
  questionId: string
  window: number
  seq: number
  match?: string
  longer?: true
  taken?: { item: string; by: PlayerId }
  claimed?: string
}

export type NamePeekMsg = { questionId: string; window: number; seq: number; text: string }

export type NameLookup =
  | { kind: 'none' }
  | { kind: 'offer'; item: string; longer: boolean }
  | { kind: 'taken'; item: string; by: PlayerId }

const ROWS: [string, number][] = [['qwertyuiop', 0], ['asdfghjkl', 0.5], ['zxcvbnm', 1.5]]
const AT: Record<string, [number, number]> = {}
ROWS.forEach(([r, dx], y) => [...r].forEach((c, x) => { AT[c] = [x + dx, y] }))
const close = (a: string, b: string) => !!AT[a] && !!AT[b] && Math.hypot(AT[a][0] - AT[b][0], AT[a][1] - AT[b][1]) < 1.6
const V = 'aeiouy'
const swap = (a: string, b: string) => a === b ? 0 : close(a, b) ? 0.5 : V.includes(a) && V.includes(b) ? 0.7 : 1

export const norm = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '').replace(/^the(?=.{3})/, '')

export function slips(t: string, w: string, whole: boolean): number {
  const d = Array.from({ length: t.length + 1 }, () => new Float64Array(w.length + 1))
  for (let j = 1; j <= w.length; j++) d[0][j] = j
  for (let i = 1; i <= t.length; i++) {
    d[i][0] = i
    for (let j = 1; j <= w.length; j++) {
      const extra = t[i - 1] === t[i - 2] || close(t[i - 1], w[j - 1]) ? 0.5 : 1
      const missed = w[j - 1] === w[j - 2] ? 0.5 : 1
      let c = Math.min(d[i - 1][j] + extra, d[i][j - 1] + missed, d[i - 1][j - 1] + swap(t[i - 1], w[j - 1]))
      if (i > 1 && j > 1 && t[i - 1] === w[j - 2] && t[i - 2] === w[j - 1]) c = Math.min(c, d[i - 2][j - 2] + 0.5)
      d[i][j] = c
    }
  }
  return whole ? d[t.length][w.length] : Math.min(...d[t.length])
}

export const RULES = {
  min: 3,
  slipsFrom: 4,
  budget: (n: number) => (n < 4 ? 0 : n < 6 ? 0.5 : n < 8 ? 1 : n < 11 ? 1.5 : 2),
  margin: 0.5,
}

export function indexOf(items: readonly NameItem[]): NameIndex {
  const out: NameIndex = []
  const seen = new Set<string>()
  const add = (raw: string, canonical: string) => {
    const key = norm(raw)
    if (!key) return
    const sig = `${key}\0${canonical}`
    if (seen.has(sig)) return
    seen.add(sig)
    out.push([key, canonical])
  }
  for (const item of items) {
    add(item.name, item.name)
    for (const alias of item.aliases) add(alias, item.name)
  }
  return out
}

export function guess(text: string, index: NameIndex, whole = false, R = RULES): string | undefined {
  const t = norm(text)
  if (!t) return undefined
  const exact = index.find(([w]) => w === t)
  if (exact) return exact[1]
  if (t.length < R.min) return undefined
  if (!whole) {
    const starts = new Set(index.filter(([w]) => w.startsWith(t)).map(([, i]) => i))
    if (starts.size) return starts.size === 1 ? [...starts][0] : undefined
  }
  if (t.length < R.slipsFrom) return undefined
  const best = new Map<string, number>()
  for (const [w, i] of index) {
    if (t[0] !== w[0] && !(t.length > 4 && (close(t[0], w[0]) || t[0] === w[1]))) continue
    const c = slips(t, w, whole)
    if (c < (best.get(i) ?? 9)) best.set(i, c)
  }
  const [a, b] = [...best].sort((x, y) => x[1] - y[1])
  if (a && a[1] <= R.budget(t.length) && (!b || b[1] - a[1] >= R.margin)) return a[0]
  return undefined
}

export function hasLonger(text: string, index: NameIndex, item: string): boolean {
  const t = norm(text)
  if (!t) return false
  return index.some(([w, i]) => i !== item && w.startsWith(t))
}

export function lookupName(
  text: string,
  index: NameIndex,
  claims: readonly NamedClaim[],
  submitting = false,
): NameLookup {
  const item = guess(text, index, false) ?? (submitting ? guess(text, index, true) : undefined)
  if (!item) return { kind: 'none' }
  const longer = hasLonger(text, index, item)
  const holder = claims.find((c) => c.item === item)
  if (holder && (!longer || submitting)) return { kind: 'taken', item, by: holder.by }
  return { kind: 'offer', item, longer }
}

export const itemPay = (value: number): number => Math.round(value / 4)

export function namePays(claims: readonly NamedClaim[], value: number): Record<PlayerId, number> {
  const each = itemPay(value)
  const out: Record<PlayerId, number> = {}
  for (const c of claims) out[c.by] = (out[c.by] ?? 0) + each
  return out
}

export function nameCount(named: NamedRound | undefined, playerId: PlayerId): number {
  if (!named) return 0
  let n = 0
  for (const c of named.claims) if (c.by === playerId) n += 1
  return n
}

export const nameCleared = (named: NamedRound | undefined): boolean =>
  !!named && named.total > 0 && named.claims.length >= named.total

export function gridCols(total: number): number {
  if (total <= 8) return 2
  if (total <= 18) return 3
  if (total <= 32) return 4
  if (total <= 50) return 5
  return 6
}

export const namePeekAct = (r: { questionId: string; window?: number } | undefined, seq: number, text: string) => ({
  t: 'act' as const,
  act: 'namePeek',
  data: { questionId: r?.questionId ?? '', window: r?.window ?? 0, seq, text } satisfies NamePeekMsg,
})

export const nameSayAct = (r: { questionId: string; window?: number } | undefined, seq: number, text: string) => ({
  t: 'act' as const,
  act: 'answer',
  data: { questionId: r?.questionId ?? '', window: r?.window ?? 0, value: 0, text, seq },
})
