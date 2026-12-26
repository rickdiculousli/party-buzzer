import type { PlayerId, Round } from './protocol.ts'
import { RULES, slips } from './name.ts'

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
  linkAt: 700,
  rightAt: 1260,
  nobodyAt: 1840,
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
  value?: number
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

export function settleLinkFacts(link: LinkState, accepted: readonly string[], answer: string, value?: number): Partial<Round> {
  const hits = linkHits(link, accepted)
  const next: LinkState = { ...link, hits, answer, ...(value !== undefined && { value }) }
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
  const { linkAt, stepMs, wrongStepMs, wrongGap, doneGap } = LINK_REVEAL
  const rightAt = rightCount > 0 ? LINK_REVEAL.rightAt : LINK_REVEAL.nobodyAt
  const rightEnd = rightAt + Math.max(0, rightCount - 1) * stepMs
  const wrongAt = rightCount > 0 ? rightEnd + wrongGap : rightAt
  const doneAt = (wrongCount > 0 ? wrongAt + Math.max(0, wrongCount - 1) * wrongStepMs : rightEnd) + doneGap
  return { linkAt, rightAt, stepMs, wrongStepMs, wrongAt, lightAt: rightAt, doneAt }
}

const ARTICLES = new Set(['a', 'an', 'the'])

function singularForms(word: string): string[] {
  if (word.length < 4) return [word]
  if (/[^aeiou]ies$/.test(word)) return [word.slice(0, -3) + 'y', word.slice(0, -1)]
  if (/(?:ch|sh|x|z|ss)es$/.test(word) && word.length >= 5) return [word.slice(0, -2)]
  if (/(?:ses|[^aeiou]oes)$/.test(word) && word.length >= 5) return [word.slice(0, -2), word.slice(0, -1)]
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return [word.slice(0, -1)]
  return [word]
}

function normWords(raw: string): string[] {
  const clean = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  if (!clean) return []
  const words = clean.split(' ')
  return words.length > 1 && ARTICLES.has(words[0]!) ? words.slice(1) : words
}

function wordForms(word: string): string[] {
  const forms = singularForms(word)
  return forms.includes(word) ? forms : [...forms, word]
}

export function linkNormForms(raw: string): string[] {
  const words = normWords(raw)
  if (words.length === 0) return []
  let acc = ['']
  for (const w of words) {
    const forms = singularForms(w)
    const next: string[] = []
    for (const prefix of acc) {
      for (const f of forms) {
        if (next.length < 4) next.push(prefix + f)
      }
    }
    acc = next
  }
  const plain = words.join('')
  if (!acc.includes(plain)) acc.push(plain)
  return [...new Set(acc)]
}

function pairCost(t: string, w: string): number {
  if (t === w) return 0
  if (t.replace(/\D/g, '') !== w.replace(/\D/g, '')) return Infinity
  const minLen = Math.min(t.length, w.length)
  if (minLen < 5) return Infinity
  const budget = RULES.budget(minLen)
  if (Math.abs(t.length - w.length) > Math.ceil(budget)) return Infinity
  if (t[0] !== w[0] && !(slips(t[0]!, w[0]!, true) <= 0.5 || (t[0] === w[1] && t[1] === w[0]))) return Infinity
  const cost = slips(t, w, true)
  return cost <= budget ? cost : Infinity
}

function wordsMatch(typedWord: string, targetWord: string): boolean {
  const tf = wordForms(typedWord)
  const wf = wordForms(targetWord)
  for (const t of tf) {
    for (const w of wf) {
      if (t === w || Number.isFinite(pairCost(t, w))) return true
    }
  }
  return false
}

export function matchLink(typed: string, accepted: readonly string[]): boolean {
  const typedWords = normWords(typed)
  if (typedWords.length === 0) return false
  const typedJoined = linkNormForms(typed)
  for (const variant of accepted) {
    const targetWords = normWords(variant)
    if (targetWords.length === 0) continue
    if (typedWords.length === targetWords.length) {
      if (typedWords.every((tw, i) => wordsMatch(tw, targetWords[i]!))) return true
      continue
    }
    const targetJoined = linkNormForms(variant)
    if (typedJoined.some((t) => targetJoined.includes(t))) return true
  }
  return false
}
