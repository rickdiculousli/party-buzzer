import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BED_LEVELS } from '../../loudness.ts'
import { heard, lookup, type Metrics, similarity } from './analysis.ts'
import { type Pcm, noteOf, percentile, pitchClass, round } from './dsp.ts'
import type { Overlap, OverlapRules } from './overlaps.ts'
import type { MomentRules } from './moment.ts'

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
  relativeTo?: 'tier' | 'phonTier' | 'bed'
  on?: 'board' | 'phone'
  when?: { metric: string; atLeast?: number; atMost?: number }
  band?: boolean
  needs?: Omit<Rule, 'id' | 'weight' | 'needs'>
  unit?: string
  weight?: number
  low?: string
  high?: string
}

export type Surface = 'board' | 'phone' | 'both'
export type Entry = { role?: string; tier?: string; trim?: number; over?: string; duckDb?: number; centred?: boolean; on?: Surface; band?: boolean; level?: number }

export type Pair = { call: string; response: string; kind: 'positive' | 'negative' | 'mirror' | 'echo' }
export type Family = {
  id: string
  about?: string
  members: string[]
  key?: { tonic: string; scale: string | number[] }
  home?: string
  pairs?: Pair[]
  alike?: [string, string][]
  rough?: string[]
  steps?: boolean
}

export type FamilyRules = {
  key: { cents: number; minHz: number; minTonality: number; floorDb: number; pass: number; warn: number; weight: number }
  line: { minMs: number; glide: number; glideMs: number; withinDb: number; joinMs: number; joinOctaves: number; strikeMs: number }
  contour: { positiveHold: number; negativeFall: number; home: number[]; resolveOn: number[]; weight: number }
  motif: { pass: number; warn: number; weight: number }
  echo: { overDb: number; weight: number }
  link: { weight: number }
  twin: { length: Range; levelPhon: number; floorDb: number; noFloorDb: number; weight: number }
  register: { maxOct: number; weight: number }
  rough: { atLeast: number; warnAtLeast: number; apart: number; weight: number }
  distinct: { warnAt: number; failAt: number; weight: number }
  tierStep: { metric: string; pass: Range; warn: Range; weight: number }
}

export type Rules = {
  about?: string
  tiers: Record<string, number>
  phonTiers: Record<string, number>
  phoneGainDb: number
  credit: { pass: number; warn: number; fail: number }
  take: { sounds: number; families: number }
  scales: Record<string, number[]>
  every: Rule[]
  centred?: Rule[]
  roles: Record<string, { about?: string; rules: Rule[] }>
  sounds: Record<string, Entry>
  familyRules: FamilyRules
  families: Family[]
  overlapRules?: OverlapRules
  momentRules?: MomentRules
  overlaps?: Overlap[]
}

export const RULES_PATH = fileURLToPath(new URL('./rules.json', import.meta.url))
export const loadRules = (path = RULES_PATH): Rules => JSON.parse(readFileSync(path, 'utf8')) as Rules

export type Result = { id: string; status: Status; value: number | string | null; target: string; weight: number; text: string }
export type Verdict = { role: string | null; tier: string | null; score: number; results: Result[] }

const BAND = /^\/sounds\/(show|lobby|poker|sketch|band)\//

export function bandFileOf(l: { source?: unknown }): string | null {
  const file = typeof l.source === 'object' && l.source !== null ? String((l.source as { file?: unknown }).file) : ''
  return BAND.test(file) ? file : null
}

export const bandPlayed = (layers: readonly { source?: unknown }[] = []): boolean => layers.some((l) => bandFileOf(l))

export function bandCues(recipes: Record<string, readonly { source?: unknown }[]>, variants: Record<string, { cue: string }> = {}): Set<string> {
  const cues = Object.keys(recipes).filter((cue) => bandPlayed(recipes[cue]))
  return new Set([...cues, ...Object.entries(variants).filter(([, v]) => cues.includes(v.cue)).map(([name]) => name)])
}

export function bedLevel(name: string): number | undefined {
  const [, bed, at] = name.match(/^bed-(\w+)-([\d.]+)$/) ?? []
  const levels = (BED_LEVELS as Record<string, [number, number]>)[bed]
  return levels ? levels[0] + (levels[1] - levels[0]) * Number(at) : undefined
}

export function entryFor(rules: Rules, name: string): Entry {
  const level = bedLevel(name)
  if (rules.sounds[name]) return rules.sounds[name]
  const glob = Object.keys(rules.sounds).find((k) => k.endsWith('*') && name.startsWith(k.slice(0, -1)))
  const entry = glob ? rules.sounds[glob] : {}
  return level === undefined ? entry : { ...entry, level }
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

const WORSE: Status[] = ['skip', 'pass', 'warn', 'fail']

export type Bases = { tier: number | null; phonTier: number | null; bed?: number | null }

export function check(rule: Rule, metrics: unknown, bases: Bases): Result {
  const own = verdictOf(rule, metrics, bases)
  if (!rule.needs || own.status === 'skip') return own
  const also = verdictOf({ ...rule.needs, id: rule.id, weight: rule.weight }, metrics, bases)
  return WORSE.indexOf(also.status) > WORSE.indexOf(own.status) ? also : own
}

function verdictOf(rule: Rule, metrics: unknown, bases: Bases): Result {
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
  const base = rule.relativeTo ? bases[rule.relativeTo] ?? null : 0
  if (base === null) return skip(rule.relativeTo === 'bed' ? 'no level for this bed' : 'no tier')
  const pass = shift(rule.pass, base), warn = rule.warn ? shift(rule.warn, base) : null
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

export type Played = { gainDb: number; perceived: number; phon: number }

export const surfaceOf = (entry: Entry): Surface => entry.on ?? 'board'
export const playsOn = (entry: Entry, device: 'board' | 'phone') => surfaceOf(entry) === device || surfaceOf(entry) === 'both'
const gainOf = (rules: Rules, entry: Entry) => (surfaceOf(entry) === 'phone' ? rules.phoneGainDb : 0)

export function playedOf(rules: Rules, entry: Entry, pcm: Pcm, m: Metrics): Played {
  const gainDb = gainOf(rules, entry)
  return { gainDb, perceived: round(m.loudness.perceived + gainDb, 2), phon: gainDb === 0 ? m.loudness.phon : heard(pcm, gainDb).phon }
}

export function judged(rules: Rules, metrics: Metrics, entry: Entry = {}): Metrics {
  const heard = lineOf(metrics, rules.familyRules.line)
  const line = { notes: heard.midi.length, contour: heard.midi.length > 1 ? round(heard.midi.at(-1)! - heard.midi[0], 1) : metrics.melody.contour }
  const span = { bodyMs: Math.max(0, metrics.anatomy.bodyEndMs - metrics.anatomy.onsetMs) }
  const gainDb = gainOf(rules, entry)
  const played = metrics.played?.gainDb === gainDb ? metrics.played
    : gainDb === 0 ? { gainDb, perceived: metrics.loudness.perceived, phon: metrics.loudness.phon } : undefined
  return { ...metrics, line, span, played } as Metrics
}

const forBand = (rule: { band?: boolean }, entry: Entry) => rule.band === undefined || rule.band === !!entry.band

export function rulesFor(rules: Rules, entry: Entry, role: string | null): Rule[] {
  const own = role ? rules.roles[role].rules : []
  const all = [...rules.every.filter((rule) => !own.some((o) => o.id === rule.id)), ...own]
    .filter((rule) => (!rule.on || playsOn(entry, rule.on)) && forBand(rule, entry))
    .map((rule) => (rule.needs && !forBand(rule.needs, entry) ? { ...rule, needs: undefined } : rule))
  if (!entry.centred) return all
  const instead = rules.centred ?? []
  return [...all.filter((rule) => !instead.some((c) => c.metric === rule.metric)), ...instead]
}

export function judge(rules: Rules, entry: Entry, metrics: Metrics): Verdict {
  const role = entry.role && rules.roles[entry.role] ? entry.role : null
  const tier = entry.tier !== undefined && entry.tier in rules.tiers ? entry.tier : null
  const bases: Bases = { tier: tier === null ? null : rules.tiers[tier] + (entry.trim ?? 0), phonTier: tier === null ? null : rules.phonTiers?.[tier] ?? null, bed: entry.level ?? null }
  const read = judged(rules, metrics, entry)
  const results = rulesFor(rules, entry, role).map((rule) => check(rule, read, bases))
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

export function inKey(m: Metrics, scale: Set<number>, cents: number, floorDb: number, minHz = 0): { share: number; off: string[] } | null {
  const lowest = 69 + 12 * Math.log2(Math.max(minHz, 1) / 440)
  const notes = m.melody.notes.filter((n) => n.midi >= lowest)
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
      if (p.db < floorDb || p.hz < minHz) continue
      const w = 10 ** (p.db / 10)
      pa += w
      if (inScale(69 + 12 * Math.log2(p.hz / 440), scale, cents)) pg += w
      else off.push(`${p.note}${p.cents >= 0 ? '+' : ''}${p.cents}c`)
    }
    if (pa > 0) share = Math.min(share, pg / pa)
  }
  return { share: round(share, 3), off: [...new Set(off)].slice(0, 4) }
}

export type Line = { midi: number[]; ms: number[] }

export function lineOf(m: Metrics, lr: FamilyRules['line']): Line {
  const struck = (ms: number, since: number) => m.anatomy.eventsMs.some((e) => e > since + lr.strikeMs && Math.abs(e - ms) <= lr.strikeMs)
  const whole: Metrics['melody']['notes'] = []
  let joined = false
  for (const n of m.melody.notes) {
    const last = whole.at(-1)
    const octaves = last ? Math.round((n.midi - last.midi) / 12) : 0
    const same = last !== undefined && Math.abs(octaves) <= lr.joinOctaves && Math.abs(n.midi - last.midi - octaves * 12) < lr.glide
    if (!last || !same || n.ms - (last.ms + last.lengthMs) > lr.joinMs || struck(n.ms, last.ms)) {
      whole.push(n)
      joined = false
      continue
    }
    const from = joined ? last.startMidi : last.midi
    const lengthMs = n.ms + n.lengthMs - last.ms
    whole[whole.length - 1] = n.db > last.db
      ? { ...n, ms: last.ms, lengthMs, startMidi: from + octaves * 12, endMidi: n.midi }
      : { ...last, lengthMs, startMidi: from, endMidi: n.midi - octaves * 12 }
    joined = true
  }
  const steady = whole.filter((n) => n.lengthMs >= lr.minMs && (Math.abs(n.endMidi - n.startMidi) < lr.glide || n.lengthMs >= lr.glideMs))
  const loud = Math.max(...steady.map((n) => n.db))
  const heard = steady.filter((n) => n.db >= loud - lr.withinDb)
  return { midi: heard.map((n) => n.midi), ms: heard.map((n) => n.ms) }
}

const steps = (l: Line) => l.midi.slice(1).map((v, i) => v - l.midi[i])
const gaps = (l: Line) => l.ms.slice(1).map((v, i) => v - l.ms[i])

export function motif(a: Line, b: Line, mirrored = false): number | null {
  const ia = steps(a), ib = mirrored ? steps(b).map((v) => -v) : steps(b)
  if (!ia.length || !ib.length) return null
  const [short, long, gs, gl] = ia.length <= ib.length ? [ia, ib, gaps(a), gaps(b)] : [ib, ia, gaps(b), gaps(a)]
  let best = 0
  for (let at = 0; at + short.length <= long.length; at++) {
    let pitch = 0, rhythm = 0
    for (let i = 0; i < short.length; i++) {
      pitch += Math.max(0, 1 - Math.abs(short[i] - long[at + i]) / 4)
      rhythm += Math.max(0, 1 - Math.abs(Math.log2(Math.max(1, gs[i]) / Math.max(1, gl[at + i]))))
    }
    best = Math.max(best, (0.6 * pitch + 0.4 * rhythm) / short.length)
  }
  return round(best, 3)
}

const contourOf = (m: Metrics, l: Line) => (l.midi.length > 1 ? round(l.midi.at(-1)! - l.midi[0], 1) : m.melody.notes.length ? m.melody.contour : round(m.spectrum.centroidMoveOct * 12, 1))
const registerOf = (m: Metrics) => (m.melody.pitchMidi !== null ? m.melody.pitchMidi / 12 : Math.log2(Math.max(20, m.spectrum.centroidHz) / 440) + 69 / 12)

export const roughnessOf = (m: Metrics): number | null | undefined => m.roughness?.value

export type FamilyVerdict = { id: string; score: number; results: Result[] }

const untracked = (p: Pair, band: ReadonlySet<string>) => {
  const played = [p.call, p.response].filter((name) => band.has(name))
  return `not judged: ${played.join(' and ')} ${played.length > 1 ? 'are' : 'is'} band audio, and the line tracker follows a recording's strongest partial, not the note it plays`
}

export function judgeFamily(rules: Rules, family: Family, all: Record<string, Metrics>, band: ReadonlySet<string> = new Set()): FamilyVerdict {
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
      if (family.rough?.includes(name)) continue
      const k = inKey(m, scale, fr.key.cents, fr.key.floorDb, fr.key.minHz)
      if (!k) continue
      const status: Status = k.share >= fr.key.pass ? 'pass' : k.share >= fr.key.warn ? 'warn' : 'fail'
      add(`key ${name}`, status, k.share, `at least ${fr.key.pass}`, fr.key.weight,
        status === 'pass' ? `${Math.round(k.share * 100)}% of its pitched energy sits in ${family.key.tonic} ${String(family.key.scale)}`
          : `only ${Math.round(k.share * 100)}% of its pitched energy sits in ${family.key.tonic} ${String(family.key.scale)}; out of key: ${k.off.join(', ') || 'a glide'}`)
    }
  }

  const tonic = pitchClass(family.home ?? family.key?.tonic ?? 'C')
  const degree = (midi: number) => (((Math.round(midi) - tonic) % 12) + 12) % 12
  const named = [...new Set([...members, ...(family.pairs ?? []).flatMap((p) => [p.call, p.response])])].filter((name) => all[name])
  const lines = Object.fromEntries(named.map((name) => [name, lineOf(all[name], fr.line)]))
  const endOf = (name: string) => lines[name].midi.at(-1) ?? all[name].melody.lastMidi
  const startOf = (name: string) => lines[name].midi[0] ?? all[name].melody.firstMidi
  const calls = new Set<string>()
  for (const p of family.pairs ?? []) {
    const tag = `${p.call}>${p.response}`
    if (missing(`pair ${tag}`, [p.call, p.response], fr.contour.weight)) continue
    const call = all[p.call], resp = all[p.response]
    const tracked = !band.has(p.call) && !band.has(p.response)
    const shared = motif(lines[p.call], lines[p.response], p.kind === 'negative' || p.kind === 'mirror')
    const quote = (wants: string) => {
      if (!tracked) return add(`motif ${tag}`, 'skip', null, '', fr.motif.weight, untracked(p, band))
      if (shared === null) return add(`motif ${tag}`, 'skip', null, `at least ${fr.motif.pass}`, fr.motif.weight, `no motif to compare: ${lines[p.call].midi.length > 1 ? p.response : p.call} holds fewer than two notes`)
      add(`motif ${tag}`, shared >= fr.motif.pass ? 'pass' : shared >= fr.motif.warn ? 'warn' : 'fail', shared, `at least ${fr.motif.pass}`, fr.motif.weight,
        shared >= fr.motif.pass ? `${p.kind === 'positive' ? 'shares' : 'mirrors'} the ${p.kind === 'mirror' ? "other's" : "call's"} interval and rhythm (${shared})` : `interval and rhythm similarity ${shared}; ${wants} (at least ${fr.motif.pass})`)
    }
    if (p.kind === 'echo') {
      const [a, b] = [lines[p.call].midi, lines[p.response].midi]
      if (!tracked || (a.length > 1 && b.length > 1)) quote('an echo plays the same motif')
      else if (a.length && b.length) {
        const same = b.length === 1 ? a.some((v) => degree(v) === degree(b[0])) : b.some((v) => degree(v) === degree(a[0]))
        add(`motif ${tag}`, same ? 'pass' : 'fail', null, `shares the note`, fr.motif.weight,
          same ? `its note is one of the other's` : `its note is not one of the other's; an echo plays the same notes`)
      } else add(`motif ${tag}`, 'skip', null, `shares the note`, fr.motif.weight, `no steady note to compare`)
      const over = round(resp.loudness.perceived - call.loudness.perceived, 1)
      const tierOf = (name: string) => rules.tiers[entryFor(rules, name).tier ?? ''] ?? null
      const [ct, rt] = [tierOf(p.call), tierOf(p.response)]
      const above = ct !== null && rt !== null && rt > ct
      const small = over <= fr.echo.overDb && !above
      add(`echo ${tag}`, small ? 'pass' : 'warn', over, `at most ${fr.echo.overDb} dB over it, in no higher a tier`, fr.echo.weight,
        small ? `smaller than what it quotes (${over} dB against it)` : `${above ? 'in a higher tier than' : `${over} dB louder than`} what it quotes; an echo is smaller`)
      continue
    }
    if (p.kind === 'mirror') {
      quote('a mirrored pair keeps the rhythm and turns the interval over')
      const body = (m: Metrics) => Math.max(0, m.anatomy.bodyEndMs - m.anatomy.onsetMs)
      const length = round(body(resp) / Math.max(1, body(call)), 2)
      const over = (name: string) => all[name].loudness.phon - (rules.phonTiers[entryFor(rules, name).tier ?? ''] ?? 0)
      const level = round(over(p.response) - over(p.call), 1)
      const ok = inside(length, fr.twin.length) && Math.abs(level) <= fr.twin.levelPhon
      add(`twin ${tag}`, ok ? 'pass' : 'warn', length, `${describe(fr.twin.length, 'x')} as long, within ${fr.twin.levelPhon} phon`, fr.twin.weight,
        ok ? `the same weight: ${length} times as long, ${level} phon apart against their tiers as heard` : `${length} times as long and ${level} phon apart against their tiers as heard; a mirrored pair differs in direction, not in length or loudness`)
      const under = (name: string) => all[name].shape?.underDb
      const [a, b] = [under(p.call), under(p.response)]
      if (typeof a === 'number' && typeof b === 'number') {
        const has = (v: number) => v >= fr.twin.floorDb, lacks = (v: number) => v < fr.twin.noFloorDb
        const odd = has(a) && lacks(b) ? [p.call, p.response] : has(b) && lacks(a) ? [p.response, p.call] : null
        add(`floor ${tag}`, odd ? 'warn' : 'pass', round(a - b, 1), `both or neither at ${fr.twin.floorDb} dB or more below 250 Hz`, fr.twin.weight,
          odd ? `${odd[0]} lands its last strike on a floor (${under(odd[0])} dB below 250 Hz) that ${odd[1]} lacks (${under(odd[1])} dB); a mirrored pair carries the same weight under it`
            : `the same floor under their last strikes (${a} and ${b} dB below 250 Hz)`)
      }
      continue
    }
    if (!calls.has(p.call) && !band.has(p.call)) {
      calls.add(p.call)
      const last = endOf(p.call)
      const open = last !== null && !fr.contour.home.includes(degree(last))
      add(`call ${p.call}`, last === null ? 'skip' : open ? 'pass' : 'fail', last === null ? null : degree(last), `ends off the tonic`, fr.contour.weight,
        last === null ? `no pitch to end on` : open ? `asks a question: ends ${degree(last)} semitones above the tonic`
          : `does not ask: it ends on the tonic; a call ends off it, however it moves`)
    }
    if (!tracked) {
      add(`answer ${tag}`, 'skip', null, '', fr.contour.weight, untracked(p, band))
      continue
    }
    const move = contourOf(resp, lines[p.response])
    if (p.kind === 'positive') {
      const last = endOf(p.response)
      const home = last === null || fr.contour.resolveOn.includes(degree(last))
      const ok = move >= fr.contour.positiveHold && home
      add(`answer ${tag}`, ok ? 'pass' : move >= fr.contour.positiveHold || home ? 'warn' : 'fail', move, `holds or rises, and ends on the tonic or its third`, fr.contour.weight,
        ok ? `resolves: moves ${move} semitones and ends at home` : `${move < fr.contour.positiveHold ? `falls ${move} semitones` : `moves ${move} semitones`}${home ? '' : ' and ends off the tonic and its third'}; a positive answer resolves upward`)
      const asked = endOf(p.call)
      const picks = asked !== null && lines[p.response].midi.some((v) => degree(v) === degree(asked))
      add(`link ${tag}`, picks ? 'pass' : 'warn', null, `holds the call's last note`, fr.link.weight,
        picks ? `picks up the note the call ended on` : `never touches the note the call ended on; an answer starts from or arrives at it`)
    } else {
      const fall = Math.min(move, resp.melody.lastGlide)
      const last = endOf(p.response)
      const away = last === null || !fr.contour.home.includes(degree(last))
      const ok = fall <= fr.contour.negativeFall && away
      add(`answer ${tag}`, ok ? 'pass' : fall <= 0 && away ? 'warn' : 'fail', fall, `falls at least ${-fr.contour.negativeFall} semitones and lands off the tonic`, fr.contour.weight,
        ok ? `falls ${fall} semitones and lands off home` : `${fall <= 0 ? `falls ${fall} semitones` : `moves ${fall} semitones`}${away ? '' : ' onto the tonic'}; a negative answer falls and lands away from home`)
    }
    quote(p.kind === 'negative' ? 'a negative answer should mirror the call: its rhythm, its interval turned down' : 'the answer should quote the call')
    const from = endOf(p.call), to = startOf(p.response)
    const apart = round(from !== null && to !== null ? Math.abs(to - from) / 12 : Math.abs(registerOf(call) - registerOf(resp)), 2)
    const fits = apart <= fr.register.maxOct
    add(`register ${tag}`, fits ? 'pass' : 'warn', apart, `within ${fr.register.maxOct} octaves`, fr.register.weight,
      fits ? `the answer starts ${apart} octaves from where the call ended` : `the answer starts ${apart} octaves from where the call ended; past ${fr.register.maxOct} they stop reading as one phrase`)
  }

  const bad = (family.rough ?? []).filter((name) => all[name] && !band.has(name))
  if (bad.length) {
    const rr = fr.rough
    const unmeasured = members.filter((name) => !band.has(name) && roughnessOf(all[name]) === undefined)
    if (unmeasured.length) add('rough', 'skip', null, '', rr.weight, `roughness not measured for ${unmeasured.join(', ')}; reanalyse the take`)
    else {
      const read = (name: string) => roughnessOf(all[name]) ?? null
      for (const name of bad) {
        const v = read(name)
        const status: Status = v === null ? 'skip' : v >= rr.atLeast ? 'pass' : v >= rr.warnAtLeast ? 'warn' : 'fail'
        add(`rough ${name}`, status, v, `at least ${rr.atLeast}`, rr.weight,
          v === null ? 'no steady pitched stretch to judge' : status === 'pass' ? `rough, as bad news is (${v}, ${all[name].roughness.worst})` : `roughness ${v}: bad news beats (two tones about 20 Hz apart); wants ${rr.atLeast}`)
      }
      const heard = bad.map(read).filter((v): v is number => v !== null)
      const clean = members.filter((name) => !bad.includes(name) && !band.has(name) && read(name) !== null)
      if (heard.length && clean.length) {
        const least = Math.min(...heard)
        const roughest = clean.reduce((a, b) => (read(b)! > read(a)! ? b : a))
        const most = read(roughest)!
        const status: Status = most * rr.apart <= least ? 'pass' : most < least ? 'warn' : 'fail'
        add('rough', status, most, `under ${round(least / rr.apart, 4)}`, rr.weight,
          status === 'pass' ? `only the bad news is rough: ${bad.join(', ')} at least ${least}, the roughest other cue ${roughest} ${most}`
            : `${roughest} reads ${most} (${all[roughest].roughness.worst}) against the bad news's ${least}; only bad news is rough, by ${rr.apart} times`)
      }
    }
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
    const vs = members.filter((name) => entryFor(rules, name).tier === tier).map((name) => [lookup(all[name], fr.tierStep.metric), entryFor(rules, name).trim ?? 0] as const)
      .flatMap(([v, trim]) => (typeof v === 'number' ? [v - trim] : []))
    return { tier, level: vs.length ? percentile(vs, 0.5) : null }
  }).filter((t): t is { tier: string; level: number } => t.level !== null)
  for (let i = 1; family.steps !== false && i < levels.length; i++) {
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

export function rulesOf(rules: Rules, role: string | null): Omit<Rule, 'id'>[] {
  return [...rules.every, ...(role && rules.roles[role] ? rules.roles[role].rules : [])].flatMap((r) => (r.needs ? [r, r.needs] : [r]))
}

export const metricsOf = (rules: Rules, role: string | null): string[] => [...new Set(rulesOf(rules, role).map((r) => r.metric))]
