import type { Night, NightFact, ScoreKey, State } from './protocol.ts'
import { placed } from './scoring.ts'
import { introductionFor } from './arrival.ts'

type Roster = Pick<State, 'players' | 'teams' | 'grouping' | 'scores'>
type Verdict = Extract<NightFact, { kind: 'verdict' }>
type Standings = Extract<NightFact, { kind: 'standings' }>
type Match = Extract<NightFact, { kind: 'minigame' }>

export type Milestone = {
  kind: 'first-correct' | 'leader' | 'streak' | 'comeback'
  text: string
  key?: ScoreKey
  questionId?: string
  matchId?: string
}

export type RecapCard = { id: string; title: string; name: string; detail?: string }

export function setlistSpent(s: Pick<State, 'setlist'>): boolean {
  const setlist = s.setlist
  return !!setlist && setlist.blocks.length > 0 && setlist.at >= setlist.blocks.length
}

export function labelFor(roster: Pick<Roster, 'players' | 'teams' | 'grouping'>, key: ScoreKey, night?: Night): string {
  if (roster.grouping === 'teams') {
    const team = roster.teams.find((t) => t.id === key)
    if (team) return team.name
  }
  return roster.players.find((p) => p.id === key)?.name ?? rememberedName(night, key) ?? '?'
}

const labelOf = labelFor

function rememberedName(night: Night | undefined, key: ScoreKey): string | undefined {
  if (!night) return undefined
  for (let i = night.facts.length - 1; i >= 0; i--) {
    const f = night.facts[i]!
    if ((f.kind === 'verdict' || f.kind === 'item') && f.playerId === key) return f.name
    if (f.kind === 'minigame') {
      const r = f.results.find((r) => r.playerId === key)
      if (r) return r.name
    }
  }
  return undefined
}

export function nightStart(night: Night | undefined): number | undefined {
  return night?.facts[0]?.at
}

export function ordinal(n: number): string {
  const tail = n % 100
  if (tail >= 11 && tail <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

const join = (labels: string[]) => [...new Set(labels)].join(' & ')

export const few = (labels: string[]) =>
  labels.length <= 2 ? labels.join(' & ') : `${labels.slice(0, 2).join(', ')} & ${labels.length > 3 ? `${labels.length - 2} more` : labels[2]}`

const verdicts = (night: Night): Verdict[] =>
  night.facts.filter((f): f is Verdict => f.kind === 'verdict')

function uniqueTop(f: Standings): ScoreKey | null {
  const [a, b] = placed(f.order)
  return a?.place !== undefined && (!b || b.score !== a.score) ? a.key : null
}

type Run = { key: ScoreKey; length: number; questionId: string; at: number }

function runSteps(night: Night): Run[] {
  const questions = new Map<string, { hits: Map<ScoreKey, number> }>()
  const keys = new Set<ScoreKey>()
  night.facts.forEach((f, i) => {
    if (f.kind !== 'verdict') return
    keys.add(f.key)
    let q = questions.get(f.questionId)
    if (!q) questions.set(f.questionId, (q = { hits: new Map() }))
    if (f.hit && !q.hits.has(f.key)) q.hits.set(f.key, i)
  })
  const run = new Map<ScoreKey, number>()
  const steps: Run[] = []
  for (const [questionId, q] of questions) {
    for (const key of keys) {
      const at = q.hits.get(key)
      if (at === undefined) {
        run.set(key, 0)
        continue
      }
      const length = (run.get(key) ?? 0) + 1
      run.set(key, length)
      steps.push({ key, length, questionId, at })
    }
  }
  return steps.sort((a, b) => a.at - b.at)
}

type Comeback = { key: ScoreKey; worst: number; now: number; best: number; at: number; fact: Standings }

const rankOf = (order: Standings['order'], i: number): number =>
  order.filter((o) => o.score > order[i]!.score).length

function comebacks(night: Night): Comeback[] {
  const out: Comeback[] = []
  const worst = new Map<ScoreKey, number>()
  const done = new Set<ScoreKey>()
  night.facts.forEach((f, at) => {
    if (f.kind !== 'standings') return
    const n = f.order.length
    const podium = Math.min(3, Math.floor(n / 2))
    f.order.forEach(({ key }, i) => {
      const now = rankOf(f.order, i)
      const was = worst.get(key)
      if (n >= 4 && now < podium && was !== undefined && was >= Math.ceil(n / 2) && !done.has(key)) {
        done.add(key)
        out.push({ key, worst: was, now, best: now, at, fact: f })
      }
    })
    f.order.forEach(({ key }, i) => worst.set(key, Math.max(worst.get(key) ?? 0, rankOf(f.order, i))))
    for (const c of out) {
      const i = f.order.findIndex((o) => o.key === c.key)
      if (i >= 0) c.best = Math.min(c.best, rankOf(f.order, i))
    }
  })
  return out
}

function ranked(night: Night, roster: Roster): { at: number; m: Milestone }[] {
  const out: { at: number; m: Milestone }[] = []
  const labelFor = (r: Roster, key: ScoreKey) => labelOf(r, key, night)
  const firstHit = night.facts.findIndex((f) => f.kind === 'verdict' && f.hit)
  if (firstHit >= 0) {
    const f = night.facts[firstHit] as Verdict
    out.push({ at: firstHit, m: { kind: 'first-correct', text: `First correct: ${labelFor(roster, f.key)}`, questionId: f.questionId } })
  }
  let previous: Standings | undefined
  let leader: ScoreKey | null = null
  night.facts.forEach((f, at) => {
    if (f.kind !== 'standings') return
    const top = uniqueTop(f)
    if (!previous) leader = top
    else if (top !== null && top !== leader) {
      out.push({ at, m: { kind: 'leader', text: `New leader: ${labelFor(roster, top)}`, key: top, questionId: f.questionId, matchId: f.matchId } })
      leader = top
    }
    previous = f
  })
  for (const r of runSteps(night)) {
    if (r.length % 3 !== 0) continue
    const words = ({ 3: 'Three', 6: 'Six', 9: 'Nine' } as Record<number, string>)[r.length]
    const text = words ? `${words} in a row: ${labelFor(roster, r.key)}` : `${r.length} in a row: ${labelFor(roster, r.key)}`
    out.push({ at: r.at, m: { kind: 'streak', text, questionId: r.questionId } })
  }
  for (const c of comebacks(night)) {
    const text = `Comeback: ${labelFor(roster, c.key)}, ${ordinal(c.worst + 1)} to ${ordinal(c.now + 1)}`
    out.push({ at: c.at, m: { kind: 'comeback', text, questionId: c.fact.questionId, matchId: c.fact.matchId } })
  }
  return out.sort((a, b) => a.at - b.at)
}

export function milestones(night: Night, roster: Roster): Milestone[] {
  return ranked(night, roster).map((r) => r.m)
}

const RANK: Record<Milestone['kind'], number> = { 'first-correct': 4, leader: 3, comeback: 2, streak: 1 }

export function milestonesAt(night: Night, roster: Roster, at: { questionId?: string; matchId?: string }): Milestone[] {
  return milestones(night, roster)
    .filter((m) => (at.questionId !== undefined && m.questionId === at.questionId) || (at.matchId !== undefined && m.matchId === at.matchId))
    .sort((a, b) => RANK[b.kind] - RANK[a.kind])
}

export function milestoneFor(night: Night, roster: Roster, at: { questionId?: string; matchId?: string }): string | null {
  return milestonesAt(night, roster, at)[0]?.text ?? null
}

function currentOrder(roster: Roster): { key: ScoreKey; score: number }[] {
  const keys = roster.grouping === 'teams' ? roster.teams.map((t) => t.id) : roster.players.map((p) => p.id)
  return keys.map((key) => ({ key, score: roster.scores[key] ?? 0 })).sort((a, b) => b.score - a.score)
}

function bestKeys<T>(items: [ScoreKey, T][], value: (t: T) => number, low: boolean): { keys: ScoreKey[]; value: number } | null {
  let best: number | null = null
  for (const [, t] of items) {
    const v = value(t)
    if (best === null || (low ? v < best : v > best)) best = v
  }
  if (best === null) return null
  return { keys: items.filter(([, t]) => value(t) === best).map(([k]) => k), value: best }
}

export function recapCards(night: Night, roster: Roster): RecapCard[] {
  const cards: RecapCard[] = []
  const label = (key: ScoreKey) => labelOf(roster, key, night)
  const names = (keys: ScoreKey[]) => join(keys.map(label))

  const timed = verdicts(night).filter((v) => v.source === 'buzz' && v.reactionMs !== undefined)
  const fastest = bestKeys(timed.map((v) => [v.key, v] as [ScoreKey, Verdict]), (v) => v.reactionMs!, true)
  if (fastest) {
    const lead = timed.find((v) => v.reactionMs === fastest.value)!
    cards.push({
      id: 'fastest',
      title: 'Fastest buzz',
      name: names(timed.filter((v) => v.reactionMs === fastest.value).map((v) => v.key)),
      detail: lead.marginMs === undefined ? `${fastest.value} ms` : `${fastest.value} ms · ${lead.marginMs} ms ahead`,
    })
  }

  const peak = new Map<ScoreKey, number>()
  for (const r of runSteps(night)) peak.set(r.key, Math.max(peak.get(r.key) ?? 0, r.length))
  const longest = bestKeys([...peak], (n) => n, false)
  if (longest && longest.value >= 2) {
    cards.push({ id: 'streak', title: 'Longest streak', name: names(longest.keys), detail: `${longest.value} in a row` })
  }

  const firstBuzz = new Map<string, ScoreKey>()
  for (const v of verdicts(night)) if (v.source === 'buzz' && !firstBuzz.has(v.questionId)) firstBuzz.set(v.questionId, v.key)
  const counts = new Map<ScoreKey, number>()
  for (const key of firstBuzz.values()) counts.set(key, (counts.get(key) ?? 0) + 1)
  const most = bestKeys([...counts], (n) => n, false)
  if (most && most.value >= 2) {
    cards.push({ id: 'first-buzzes', title: 'Most first buzzes', name: names(most.keys), detail: `first to buzz ${most.value} times` })
  }

  for (const c of comebacks(night)) {
    cards.push({ id: `comeback-${c.key}`, title: 'Comeback', name: label(c.key), detail: `${ordinal(c.worst + 1)} to ${ordinal(c.best + 1)}` })
  }

  for (const f of night.facts) {
    if (f.kind !== 'minigame') continue
    const top = matchTop(f, label)
    if (!top) continue
    const first = top.teams.get(top.keys[0]!)!
    cards.push({
      id: `minigame-${f.matchId}`,
      title: introductionFor(f.id).title,
      name: join(top.keys.map((k) => top.teams.get(k)!.name)),
      detail: top.placed ? `${ordinal(first.place!)} place` : `${first.points} points`,
    })
  }

  const order = currentOrder(roster)
  if (order.length >= 2 && order[0]!.score !== 0) {
    const [a, b] = order as [typeof order[0], typeof order[0]]
    const at = (score: number) => few(order.filter((o) => o.score === score).map((o) => label(o.key)))
    cards.push(a.score === b.score
      ? { id: 'closest', title: 'Closest finish', name: at(a.score), detail: `tied at ${a.score}` }
      : { id: 'closest', title: 'Closest finish', name: `${label(a.key)} over ${at(b.score)}`, detail: `by ${a.score - b.score} points` })
  }
  return cards
}

function matchTop(f: Match, label: (key: ScoreKey) => string) {
  const teams = new Map<ScoreKey, { name: string; points: number; place?: number }>()
  for (const r of f.results) {
    const t = teams.get(r.key) ?? { name: label(r.key) === '?' ? r.name : label(r.key), points: 0 }
    t.points += r.points
    if (r.place !== undefined) t.place = Math.min(t.place ?? r.place, r.place)
    teams.set(r.key, t)
  }
  const groups = [...teams]
  const placed = groups.filter(([, t]) => t.place !== undefined)
  const winners = placed.length > 0
    ? bestKeys(placed, (t) => t.place!, true)
    : bestKeys(groups, (t) => t.points, false)
  if (!winners || (placed.length === 0 && winners.value <= 0)) return null
  return { keys: winners.keys, teams, placed: placed.length > 0 }
}

export type BlockEnd = { block: number } | { matchId: string; block?: number }

const lastMatch = (night: Night | undefined, matchId: string) =>
  night?.facts.findLast((f): f is Match => f.kind === 'minigame' && f.matchId === matchId)

export function blockGains(night: Night | undefined, end: BlockEnd): Record<ScoreKey, number> {
  const sums: Record<ScoreKey, number> = {}
  const add = (key: ScoreKey, points: number) => { sums[key] = (sums[key] ?? 0) + points }
  if ('matchId' in end) {
    for (const r of lastMatch(night, end.matchId)?.results ?? []) add(r.key, r.points)
  } else {
    for (const f of [...night?.facts ?? []].reverse()) {
      if (f.kind !== 'verdict' && f.kind !== 'minigame') continue
      if (f.block !== end.block) break
      if (f.kind === 'verdict') add(f.key, f.points)
    }
  }
  return Object.fromEntries(Object.entries(sums).filter(([, n]) => n !== 0))
}

export function matchWinners(night: Night | undefined, roster: Roster, matchId: string): { key: ScoreKey; name: string }[] {
  const f = lastMatch(night, matchId)
  const top = f && matchTop(f, (key) => labelOf(roster, key, night))
  return top ? top.keys.map((key) => ({ key, name: top.teams.get(key)!.name })) : []
}

export function nightKeepsake(state: State, date: string) {
  return {
    version: 1 as const,
    date,
    grouping: state.grouping,
    players: state.players.map((p) => ({ id: p.id, name: p.name, teamId: p.teamId })),
    teams: state.teams,
    standings: placed(currentOrder(state)).map((s) => ({ ...s, label: labelFor(state, s.key, state.night) })),
    cards: recapCards(state.night ?? { facts: [] }, state),
    facts: state.night?.facts ?? [],
  }
}
