import type { PlayerId, Round } from './protocol.ts'

export const LINK = { cards: 5, start: 2, maxChars: 64 } as const

export const LINK_TIERS = [2.5, 2, 1.5, 1] as const

export const LINK_MS = {
  turns: [12_000, 7_000, 7_000, 8_000],
  hold4: 1_100,
  fast: 550,
  fast4: 950,
  settle: 600,
}

export const linkTotalMs = (): number => LINK_MS.turns.reduce((sum, n) => sum + n, 0)

export const LINK_REVEAL = {
  linkAt: 160,
  rightAt: 720,
  stepMs: 110,
  wrongStepMs: 70,
  wrongGap: 360,
  doneGap: 480,
}

export type LinkLock = { shown: number; at: number; text?: string }

export type LinkState = {
  cards: string[]
  total: number
  at: number
  nextAt?: number
  fast?: true
  locks: Record<PlayerId, LinkLock>
  hits?: Record<PlayerId, boolean>
  overridden?: Record<PlayerId, true>
  answer?: string
}

export function linkPay(value: number, shown: number): number {
  const index = Math.min(LINK.cards, Math.max(LINK.start, shown)) - LINK.start
  return Math.round(value * LINK_TIERS[index]!)
}

export function openLink(cards: string[], at: number, nextAt?: number): LinkState {
  return {
    cards: cards.slice(0, LINK.cards),
    total: LINK.cards,
    at,
    ...(nextAt !== undefined && { nextAt }),
    locks: {},
  }
}

export function turnLink(link: LinkState, cards: string[], at: number, nextAt?: number, fast?: true): LinkState {
  const next: LinkState = {
    ...link,
    cards: cards.slice(0, LINK.cards),
    at,
    ...(fast || link.fast ? { fast: true as const } : {}),
  }
  if (nextAt !== undefined) next.nextAt = nextAt
  else delete next.nextAt
  return next
}

export function recordLinkLock(r: Round, playerId: PlayerId, raw: string, at: number): Partial<Round> {
  const text = raw.trim().slice(0, LINK.maxChars)
  const link = r.link
  if (!link || !text) return {}
  const shown = Math.min(LINK.cards, Math.max(LINK.start, link.cards.length))
  return {
    answers: { ...r.answers, [playerId]: shown },
    link: {
      ...link,
      locks: { ...link.locks, [playerId]: { shown, at, text } },
    },
  }
}

export function linkHits(link: LinkState, accepted: readonly string[]): Record<PlayerId, boolean> {
  const out: Record<PlayerId, boolean> = {}
  for (const [id, lock] of Object.entries(link.locks)) {
    out[id] = !!lock.text && matchLink(lock.text, accepted)
  }
  return out
}

export function linkPays(link: LinkState, value: number, accepted: readonly string[]): Record<PlayerId, number> {
  const hits = linkHits(link, accepted)
  const out: Record<PlayerId, number> = {}
  for (const [id, lock] of Object.entries(link.locks)) {
    if (hits[id]) out[id] = linkPay(value, lock.shown)
  }
  return out
}

export function settleLinkFacts(link: LinkState, accepted: readonly string[], answer: string): Partial<Round> {
  const hits = linkHits(link, accepted)
  const next: LinkState = { ...link, hits, answer }
  delete next.nextAt
  return { answer, guessed: Object.keys(link.locks).length, link: next }
}

export function redactLink(link: LinkState | undefined, revealed: boolean, viewer: 'host' | 'board' | PlayerId): LinkState | undefined {
  if (!link) return undefined
  if (revealed) {
    if (viewer === 'host' || viewer === 'board') return link
    const mine = link.locks[viewer]
    const hit = link.hits && viewer in link.hits ? { [viewer]: link.hits[viewer]! } : undefined
    const overridden = link.overridden?.[viewer] ? { [viewer]: true as const } : undefined
    return {
      ...link,
      locks: mine ? { [viewer]: mine } : {},
      ...(hit ? { hits: hit } : { hits: undefined }),
      ...(overridden ? { overridden } : { overridden: undefined }),
    }
  }
  if (viewer === 'host' || viewer === 'board') {
    const locks: Record<PlayerId, LinkLock> = {}
    for (const [id, l] of Object.entries(link.locks)) locks[id] = { shown: l.shown, at: l.at }
    return { ...link, locks }
  }
  const mine = link.locks[viewer]
  return { ...link, locks: mine ? { [viewer]: mine } : {} }
}

export type LinkTimes = {
  linkAt: number
  rightAt: number
  stepMs: number
  wrongStepMs: number
  wrongAt: number
  lightAt: number
  doneAt: number
}

export function linkTimes(rightCount: number, wrongCount: number): LinkTimes {
  const { linkAt, rightAt, stepMs, wrongStepMs, wrongGap, doneGap } = LINK_REVEAL
  const rightEnd = rightAt + Math.max(0, rightCount - 1) * stepMs
  const wrongAt = rightCount > 0 ? rightEnd + wrongGap : rightAt
  const doneAt = (wrongCount > 0 ? wrongAt + Math.max(0, wrongCount - 1) * wrongStepMs : rightEnd) + doneGap
  return { linkAt, rightAt, stepMs, wrongStepMs, wrongAt, lightAt: rightAt, doneAt }
}

const ROWS: [string, number][] = [['qwertyuiop', 0], ['asdfghjkl', 0.5], ['zxcvbnm', 1.5]]
const KEY_AT: Record<string, [number, number]> = {}
ROWS.forEach(([row, dx], y) => {
  ;[...row].forEach((c, x) => {
    KEY_AT[c] = [x + dx, y]
  })
})

const closeKey = (a: string, b: string): boolean =>
  !!KEY_AT[a] && !!KEY_AT[b] && Math.hypot(KEY_AT[a][0] - KEY_AT[b][0], KEY_AT[a][1] - KEY_AT[b][1]) < 1.6

const VOWELS = 'aeiouy'
const ARTICLES = new Set(['a', 'an', 'the'])

const swapCost = (a: string, b: string): number =>
  a === b ? 0 : closeKey(a, b) ? 0.5 : VOWELS.includes(a) && VOWELS.includes(b) ? 0.7 : 1

function singularForms(word: string): string[] {
  if (word.length < 4) return [word]
  if (/[^aeiou]ies$/.test(word)) return [word.slice(0, -3) + 'y', word.slice(0, -1)]
  if (/(?:ch|sh|x|z|ss)es$/.test(word) && word.length >= 5) return [word.slice(0, -2)]
  if (/[^aeiou]oes$/.test(word) && word.length >= 5) return [word.slice(0, -2), word.slice(0, -1)]
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return [word.slice(0, -1)]
  return [word]
}

export function linkNormForms(raw: string): string[] {
  const clean = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  if (!clean) return []
  const words = clean.split(' ')
  const trimmed = words.length > 1 && ARTICLES.has(words[0]!) ? words.slice(1) : words
  let acc = ['']
  for (const w of trimmed) {
    const forms = singularForms(w)
    const next: string[] = []
    for (const prefix of acc) {
      for (const f of forms) {
        if (next.length < 4) next.push(prefix + f)
      }
    }
    acc = next
  }
  const plain = trimmed.join('')
  if (!acc.includes(plain)) acc.push(plain)
  return [...new Set(acc)]
}

function slipDistance(t: string, w: string): number {
  const d = Array.from({ length: t.length + 1 }, () => new Float64Array(w.length + 1))
  for (let j = 1; j <= w.length; j++) d[0]![j] = j
  for (let i = 1; i <= t.length; i++) {
    d[i]![0] = i
    for (let j = 1; j <= w.length; j++) {
      const ti = t[i - 1]!
      const wj = w[j - 1]!
      const extra = ti === t[i - 2] || closeKey(ti, wj) ? 0.5 : 1
      const missed = wj === w[j - 2] ? 0.5 : 1
      let c = Math.min(d[i - 1]![j]! + extra, d[i]![j - 1]! + missed, d[i - 1]![j - 1]! + swapCost(ti, wj))
      if (i > 1 && j > 1 && ti === w[j - 2] && t[i - 2] === wj) {
        c = Math.min(c, d[i - 2]![j - 2]! + 0.5)
      }
      d[i]![j] = c
    }
  }
  return d[t.length]![w.length]!
}

function pairCost(t: string, w: string): number {
  if (t === w) return 0
  const minLen = Math.min(t.length, w.length)
  if (minLen < 5) return Infinity
  const budget = minLen < 8 ? 1 : minLen < 11 ? 1.5 : 2
  if (Math.abs(t.length - w.length) > Math.ceil(budget)) return Infinity
  if (t[0] !== w[0] && !(closeKey(t[0]!, w[0]!) || (t[0] === w[1] && t[1] === w[0]))) return Infinity
  const cost = slipDistance(t, w)
  return cost <= budget ? cost : Infinity
}

function bestVariantCost(typedForms: string[], variants: readonly string[]): number {
  let best = Infinity
  for (const variant of variants) {
    const targetForms = linkNormForms(variant)
    for (const t of typedForms) {
      for (const w of targetForms) {
        if (t === w) return 0
        const cost = pairCost(t, w)
        if (cost < best) best = cost
      }
    }
  }
  return best
}

export function pickTypedMatch<T>(typed: string, candidates: readonly { id: T; variants: readonly string[] }[]): T | null {
  const typedForms = linkNormForms(typed)
  if (typedForms.length === 0) return null
  const scored: { id: T; cost: number }[] = []
  for (const c of candidates) {
    const cost = bestVariantCost(typedForms, c.variants)
    if (cost === 0) return c.id
    if (Number.isFinite(cost)) scored.push({ id: c.id, cost })
  }
  if (scored.length === 0) return null
  scored.sort((a, b) => a.cost - b.cost)
  if (scored.length > 1 && Math.abs(scored[1]!.cost - scored[0]!.cost) < 1e-9) return null
  return scored[0]!.id
}

export function matchLink(typed: string, accepted: readonly string[]): boolean {
  const typedForms = linkNormForms(typed)
  if (typedForms.length === 0) return false
  return Number.isFinite(bestVariantCost(typedForms, accepted))
}
