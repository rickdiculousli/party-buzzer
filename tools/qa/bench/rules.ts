import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { lookup, type Metrics, similarity } from './analysis.ts'
import { noteOf, percentile, pitchClass, round } from './dsp.ts'

export type Range = [number | null, number | null]
export type Status = 'pass' | 'warn' | 'fail' | 'skip'

export type Rule = {
  id: string
  metric: string
  what?: string
  pass?: Range
  warn?: Range
  in?: string[]
  warnIn?: string[]
  relativeTo?: 'tier'
  when?: { metric: string; atLeast?: number; atMost?: number }
  unit?: string
  weight?: number
  low?: string
  high?: string
}

export type Entry = { role?: string; tier?: string; over?: string; duckDb?: number }

export type Pair = { call: string; response: string; kind: 'positive' | 'negative' }
export type Family = {
  id: string
  about?: string
  members: string[]
  key?: { tonic: string; scale: string | number[] }
  pairs?: Pair[]
  alike?: [string, string][]
}

export type FamilyRules = {
  key: { cents: number; minTonality: number; floorDb: number; pass: number; warn: number; weight: number }
  contour: { callRise: number; positiveHold: number; negativeFall: number; resolveOn: number[]; weight: number }
  motif: { pass: number; warn: number; weight: number }
  register: { minOct: number; maxOct: number; weight: number }
  distinct: { warnAt: number; failAt: number; weight: number }
  tierStep: { metric: string; pass: Range; warn: Range; weight: number }
}

export type Rules = {
  about?: string
  tiers: Record<string, number>
  credit: { pass: number; warn: number; fail: number }
  take: { sounds: number; families: number }
  scales: Record<string, number[]>
  every: Rule[]
  roles: Record<string, { about?: string; rules: Rule[] }>
  sounds: Record<string, Entry>
  familyRules: FamilyRules
  families: Family[]
}

export const RULES_PATH = fileURLToPath(new URL('./rules.json', import.meta.url))
export const loadRules = (path = RULES_PATH): Rules => JSON.parse(readFileSync(path, 'utf8')) as Rules

export type Result = { id: string; status: Status; value: number | string | null; target: string; weight: number; text: string }
export type Verdict = { role: string | null; tier: string | null; score: number; results: Result[] }

export function entryFor(rules: Rules, name: string): Entry {
  if (rules.sounds[name]) return rules.sounds[name]
  const glob = Object.keys(rules.sounds).find((k) => k.endsWith('*') && name.startsWith(k.slice(0, -1)))
  return glob ? rules.sounds[glob] : {}
}

const inside = (v: number, [lo, hi]: Range) => (lo === null || v >= lo) && (hi === null || v <= hi)
const shift = ([lo, hi]: Range, by: number): Range => [lo === null ? null : lo + by, hi === null ? null : hi + by]
const tidy = (v: number) => String(round(v, Math.abs(v) < 10 ? 2 : 1))

export function describe([lo, hi]: Range, unit = ''): string {
  const u = unit ? ` ${unit}` : ''
  if (lo !== null && hi !== null) return `${tidy(lo)} to ${tidy(hi)}${u}`
  if (lo !== null) return `at least ${tidy(lo)}${u}`
  if (hi !== null) return `at most ${tidy(hi)}${u}`
  return 'anything'
}

const fill = (template: string, value: string, target: string) => template.replaceAll('{value}', value).replaceAll('{target}', target)

export function check(rule: Rule, metrics: unknown, tierDb: number | null): Result {
  const weight = rule.weight ?? 1, unit = rule.unit ?? ''
  const skip = (why: string): Result => ({ id: rule.id, status: 'skip', value: null, target: '', weight, text: `${rule.id}: ${why}` })
  if (rule.when) {
    const gate = lookup(metrics, rule.when.metric)
    if (typeof gate !== 'number' || (rule.when.atLeast !== undefined && gate < rule.when.atLeast) || (rule.when.atMost !== undefined && gate > rule.when.atMost))
      return skip(`not judged (${rule.when.metric} is ${gate ?? 'unmeasured'})`)
  }
  const value = lookup(metrics, rule.metric)
  if (value === undefined || value === null) return skip(`${rule.metric} was not measured`)
  if (rule.in) {
    const v = String(value)
    const status: Status = rule.in.includes(v) ? 'pass' : rule.warnIn?.includes(v) ? 'warn' : 'fail'
    const target = rule.in.join(' or ')
    return { id: rule.id, status, value: v, target, weight, text: `${rule.id}: ${status === 'pass' ? `${v} (wants ${target})` : fill(rule.low ?? `${rule.metric} is {value}; wants {target}`, v, target)}` }
  }
  if (typeof value !== 'number' || !rule.pass) return skip(`${rule.metric} is not a number`)
  if (rule.relativeTo === 'tier' && tierDb === null) return skip('no tier')
  const by = rule.relativeTo === 'tier' ? tierDb! : 0
  const pass = shift(rule.pass, by), warn = rule.warn ? shift(rule.warn, by) : null
  const status: Status = inside(value, pass) ? 'pass' : warn && inside(value, warn) ? 'warn' : 'fail'
  const target = describe(pass, unit), shown = `${tidy(value)}${unit ? ` ${unit}` : ''}`
  const below = pass[0] !== null && value < pass[0]
  const advice = (below ? rule.low : rule.high) ?? `${rule.what ?? rule.metric} is {value}; wants {target}`
  return { id: rule.id, status, value: round(value, 2), target, weight, text: `${rule.id}: ${status === 'pass' ? `${shown} (wants ${target})` : fill(advice, shown, target)}` }
}

export function scoreOf(results: Result[], credit: Rules['credit']): number {
  let got = 0, all = 0
  for (const r of results) if (r.status !== 'skip') { all += r.weight; got += r.weight * credit[r.status] }
  return all > 0 ? round((100 * got) / all, 1) : 100
}

export function judge(rules: Rules, entry: Entry, metrics: Metrics): Verdict {
  const role = entry.role && rules.roles[entry.role] ? entry.role : null
  const tierDb = entry.tier !== undefined && entry.tier in rules.tiers ? rules.tiers[entry.tier] : null
  const results = [...rules.every, ...(role ? rules.roles[role].rules : [])].map((rule) => check(rule, metrics, tierDb))
  return { role, tier: entry.tier ?? null, score: scoreOf(results, rules.credit), results }
}

export function scaleOf(rules: Rules, key: NonNullable<Family['key']>): Set<number> {
  const steps = typeof key.scale === 'string' ? rules.scales[key.scale] : key.scale
  if (!steps) throw new Error(`no scale named ${String(key.scale)}`)
  const tonic = pitchClass(key.tonic)
  return new Set(steps.map((s) => (tonic + s) % 12))
}

function inScale(midi: number, scale: Set<number>, cents: number): boolean {
  const near = Math.round(midi)
  return Math.abs(midi - near) * 100 <= cents && scale.has(((near % 12) + 12) % 12)
}

export function inKey(m: Metrics, scale: Set<number>, cents: number, floorDb: number): { share: number; off: string[] } | null {
  const notes = m.melody.notes
  if (!notes.length) return null
  let good = 0, all = 0
  const off: string[] = []
  const name = (midi: number) => {
    const cents = Math.round((midi - Math.round(midi)) * 100)
    return `${noteOf(440 * 2 ** ((midi - 69) / 12)).note}${cents >= 0 ? '+' : ''}${cents}c`
  }
  const strong = m.spectrum.partials.filter((p) => p.db >= floorDb).map((p) => 69 + 12 * Math.log2(p.hz / 440))
  for (const n of notes) {
    const glide = Math.abs(n.endMidi - n.startMidi)
    if (n.lengthMs < 60 || glide / n.lengthMs > 0.03) continue
    const w = 10 ** (n.db / 10) * n.lengthMs
    all += w
    const held = strong.reduce((best, p) => (Math.abs(p - n.midi) < Math.abs(best - n.midi) ? p : best), n.midi + 99)
    const pitch = glide >= 0.5 ? n.startMidi : Math.abs(held - n.midi) <= 0.8 ? held : n.midi
    if (inScale(pitch, scale, glide >= 0.5 ? Math.max(cents, 50) : cents)) good += w
    else off.push(glide >= 0.5 ? `a glide from ${name(pitch)}` : name(pitch))
  }
  if (all <= 0) return null
  let share = good / all
  if (notes.every((n) => Math.abs(n.endMidi - n.startMidi) < 0.5)) {
    let pg = 0, pa = 0
    for (const p of m.spectrum.partials) {
      if (p.db < floorDb) continue
      const w = 10 ** (p.db / 10)
      pa += w
      if (inScale(69 + 12 * Math.log2(p.hz / 440), scale, cents)) pg += w
      else off.push(`${p.note}${p.cents >= 0 ? '+' : ''}${p.cents}c`)
    }
    if (pa > 0) share = Math.min(share, pg / pa)
  }
  return { share: round(share, 3), off: [...new Set(off)].slice(0, 4) }
}

export function motif(a: Metrics, b: Metrics, mirrored = false): number | null {
  const ia = a.melody.intervals, ib = mirrored ? b.melody.intervals.map((v) => -v) : b.melody.intervals
  if (!ia.length || !ib.length) return null
  const n = Math.min(ia.length, ib.length)
  let pitch = 0, rhythm = 0
  for (let i = 0; i < n; i++) {
    pitch += Math.max(0, 1 - Math.abs(ia[i] - ib[i]) / 5)
    rhythm += Math.max(0, 1 - Math.abs(Math.log2(Math.max(1, a.melody.ioisMs[i]) / Math.max(1, b.melody.ioisMs[i]))))
  }
  return round(((0.6 * pitch + 0.4 * rhythm) / n) * Math.sqrt(n / Math.max(ia.length, ib.length)), 3)
}

const contourOf = (m: Metrics) => (m.melody.notes.length ? m.melody.contour : round(m.spectrum.centroidMoveOct * 12, 1))
const registerOf = (m: Metrics) => (m.melody.pitchMidi !== null ? m.melody.pitchMidi / 12 : Math.log2(Math.max(20, m.spectrum.centroidHz) / 440) + 69 / 12)

export type FamilyVerdict = { id: string; score: number; results: Result[] }

export function judgeFamily(rules: Rules, family: Family, all: Record<string, Metrics>): FamilyVerdict {
  const fr = rules.familyRules
  const results: Result[] = []
  const members = family.members.filter((name) => all[name])
  const add = (id: string, status: Status, value: number | string | null, target: string, weight: number, text: string) =>
    results.push({ id, status, value, target, weight, text: `${id}: ${text}` })
  const missing = (id: string, names: string[], weight: number) => {
    const gone = names.filter((n) => !all[n])
    if (gone.length) add(id, 'skip', null, '', weight, `${gone.join(', ')} not in this take`)
    return gone.length > 0
  }

  if (family.key) {
    const scale = scaleOf(rules, family.key)
    for (const name of members) {
      const m = all[name]
      if (m.spectrum.tonality < fr.key.minTonality) continue
      const k = inKey(m, scale, fr.key.cents, fr.key.floorDb)
      if (!k) continue
      const status: Status = k.share >= fr.key.pass ? 'pass' : k.share >= fr.key.warn ? 'warn' : 'fail'
      add(`key ${name}`, status, k.share, `at least ${fr.key.pass}`, fr.key.weight,
        status === 'pass' ? `${Math.round(k.share * 100)}% of its pitched energy sits in ${family.key.tonic} ${String(family.key.scale)}`
          : `only ${Math.round(k.share * 100)}% of its pitched energy sits in ${family.key.tonic} ${String(family.key.scale)}; out of key: ${k.off.join(', ') || 'a glide'}`)
    }
  }

  const calls = new Set<string>()
  for (const p of family.pairs ?? []) {
    const tag = `${p.call}>${p.response}`
    if (missing(`pair ${tag}`, [p.call, p.response], fr.contour.weight)) continue
    const call = all[p.call], resp = all[p.response]
    if (!calls.has(p.call)) {
      calls.add(p.call)
      const rise = contourOf(call)
      const last = call.melody.lastMidi
      const open = last !== null && !fr.contour.resolveOn.includes((((Math.round(last) - pitchClass(family.key?.tonic ?? 'C')) % 12) + 12) % 12)
      const ok = rise >= fr.contour.callRise || open
      add(`call ${p.call}`, ok ? 'pass' : 'fail', rise, `rises ${fr.contour.callRise} semitones or ends off the tonic chord`, fr.contour.weight,
        ok ? `asks a question: ${rise >= fr.contour.callRise ? `rises ${rise} semitones` : 'ends unresolved'}`
          : `does not ask: it moves ${rise} semitones and ends resolved; a call rises or ends off the tonic chord`)
    }
    const move = contourOf(resp)
    if (p.kind === 'positive') {
      const last = resp.melody.lastMidi
      const home = last === null || fr.contour.resolveOn.includes((((Math.round(last) - pitchClass(family.key?.tonic ?? 'C')) % 12) + 12) % 12)
      const ok = move >= fr.contour.positiveHold && home
      add(`answer ${tag}`, ok ? 'pass' : move >= fr.contour.positiveHold || home ? 'warn' : 'fail', move, `holds or rises, and ends on the tonic chord`, fr.contour.weight,
        ok ? `resolves: moves ${move} semitones and ends on the tonic chord` : `${move < fr.contour.positiveHold ? `falls ${move} semitones` : `moves ${move} semitones`}${home ? '' : ' and ends off the tonic chord'}; a positive answer resolves upward`)
    } else {
      const fall = Math.min(move, resp.melody.lastGlide)
      const ok = fall <= fr.contour.negativeFall
      add(`answer ${tag}`, ok ? 'pass' : fall <= 0 ? 'warn' : 'fail', fall, `falls at least ${-fr.contour.negativeFall} semitones`, fr.contour.weight,
        ok ? `falls ${fall} semitones` : `moves ${fall} semitones; a negative answer falls`)
    }
    const shared = motif(call, resp, p.kind === 'negative')
    if (shared === null) add(`motif ${tag}`, 'warn', null, `at least ${fr.motif.pass}`, fr.motif.weight, `no shared motif to compare: ${call.melody.intervals.length ? p.response : p.call} is one note or unpitched`)
    else add(`motif ${tag}`, shared >= fr.motif.pass ? 'pass' : shared >= fr.motif.warn ? 'warn' : 'fail', shared, `at least ${fr.motif.pass}`, fr.motif.weight,
      shared >= fr.motif.pass ? `${p.kind === 'negative' ? 'mirrors' : 'shares'} the call's interval and rhythm (${shared})` : `interval and rhythm similarity ${shared}; ${p.kind === 'negative' ? 'a negative answer should mirror the call: its rhythm, its interval turned down' : 'the answer should quote the call'} (at least ${fr.motif.pass})`)
    const apart = round(Math.abs(registerOf(call) - registerOf(resp)), 2)
    const fits = apart >= fr.register.minOct && apart <= fr.register.maxOct
    add(`register ${tag}`, fits ? 'pass' : 'warn', apart, `${fr.register.minOct} to ${fr.register.maxOct} octaves apart`, fr.register.weight,
      fits ? `${apart} octaves apart` : `${apart} octaves apart; call and answer want ${fr.register.minOct} to ${fr.register.maxOct}`)
  }

  const alike = new Set((family.alike ?? []).flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]))
  let clashes = 0
  for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
    const a = members[i], b = members[j]
    if (alike.has(`${a}|${b}`)) continue
    const sim = similarity(all[a].fingerprint, all[b].fingerprint)
    if (sim < fr.distinct.warnAt) continue
    clashes++
    add(`distinct ${a}|${b}`, sim >= fr.distinct.failAt ? 'fail' : 'warn', sim, `under ${fr.distinct.warnAt}`, fr.distinct.weight, `${a} and ${b} are ${Math.round(sim * 100)}% alike in spectrum over time; two cues that mean different things must not be confusable`)
  }
  if (members.length > 1 && !clashes) add('distinct', 'pass', null, `under ${fr.distinct.warnAt}`, fr.distinct.weight, `no two of its ${members.length} cues are confusable`)

  const order = Object.entries(rules.tiers).sort((a, b) => b[1] - a[1]).map(([tier]) => tier)
  const levels = order.map((tier) => {
    const vs = members.filter((name) => entryFor(rules, name).tier === tier).map((name) => lookup(all[name], fr.tierStep.metric)).filter((v): v is number => typeof v === 'number')
    return { tier, level: vs.length ? percentile(vs, 0.5) : null }
  }).filter((t): t is { tier: string; level: number } => t.level !== null)
  for (let i = 1; i < levels.length; i++) {
    const tiersApart = order.indexOf(levels[i].tier) - order.indexOf(levels[i - 1].tier)
    const step = round((levels[i - 1].level - levels[i].level) / tiersApart, 1)
    const status: Status = inside(step, fr.tierStep.pass) ? 'pass' : inside(step, fr.tierStep.warn) ? 'warn' : 'fail'
    add(`step ${levels[i - 1].tier}>${levels[i].tier}`, status, step, describe(fr.tierStep.pass, 'dB'), fr.tierStep.weight,
      `${levels[i - 1].tier} sits ${step} dB over ${levels[i].tier}${tiersApart > 1 ? ' per tier' : ''} (${fr.tierStep.metric}); a tier step wants ${describe(fr.tierStep.pass, 'dB')}`)
  }
  return { id: family.id, score: scoreOf(results, rules.credit), results }
}

export function takeScore(rules: Rules, sounds: number[], families: number[]): number {
  const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)
  const s = mean(sounds), f = mean(families)
  if (s === null) return f ?? 0
  if (f === null) return round(s, 1)
  return round((s * rules.take.sounds + f * rules.take.families) / (rules.take.sounds + rules.take.families), 1)
}

export function metricsOf(rules: Rules, role: string | null): string[] {
  return [...new Set([...rules.every, ...(role && rules.roles[role] ? rules.roles[role].rules : [])].map((r) => r.metric))]
}
