import { loudness, phonOf, shortTerm } from '../../loudness-model.ts'
import { startsOf } from './analysis.ts'
import { type Pcm, percentile, round } from './dsp.ts'
import { type Result, type Status } from './rules.ts'

export type Range = { pass: number; warn: number }
export type MomentRules = {
  stepMs: number
  roomPhon: number
  frontPhon: number
  crowd: { voices: number; ms: Range }
  onsets: { windowMs: number; count: Range }
  smear: { fromMs: number; toMs: number; count: Range }
  swell: { minMs: number; risePhon: number; nearPhon: number; payoffMs: number; under: Range; lands: string[] }
  sharp: { acum: Range }
  peak: { phon: Range }
  held: { withinPhon: number }
  run: { gapMs: number; over: Range }
  spread: Range
}

export type Stem = { sound: string; atMs: number; pcm: Pcm; leadMs: number; gain?: number; bed?: true }
type Curve = { phon: Float64Array; from: number }
export type Swell = { sound: string; atMs: number; ms: number; phon: number; payoffPhon: number; underPhon: number }
export type Run = { sound: string; atMs: number; count: number; onePhon: number; phon: number; overPhon: number }
export type Spread = { loudest: string; loudestPhon: number; quietest: string; quietestPhon: number; quietestAtMs: number; apartPhon: number }
export type Moment = {
  peakPhon: number; peakAtMs: number; heldMs: number; acum: number
  crowdMs: number; most: number; mostAtMs: number; mostWho: string[]
  onsets: number; onsetsAtMs: number
  smears: { atMs: number; apartMs: number; who: [string, string] }[]
  swells: Swell[]
  buried: string[]
  runs: Run[]
  spread: Spread | null
  rows: { atMs: number; phon: number; front: string[] }[]
}

function curveOf(p: Pcm, startMs: number, stepMs: number): Curve & { acum: Float64Array } {
  const s = shortTerm(p.left, p.right, p.rate)
  const from = Math.floor((startMs - s.leadMs) / stepMs)
  const n = Math.ceil((s.sone.length * s.hopMs) / stepMs) + 1
  const phon = new Float64Array(n), acum = new Float64Array(n)
  s.sone.forEach((sone, f) => {
    const i = Math.floor((startMs - s.leadMs + f * s.hopMs) / stepMs) - from
    const v = phonOf(sone, p.rate)
    if (v > phon[i]) { phon[i] = v; acum[i] = s.acum[f] }
  })
  return { phon, acum, from }
}

type Laid = { stems: Stem[]; pcm: Pcm }

function mixed(stems: Stem[]): Pcm {
  const rate = stems[0].pcm.rate, from = Math.min(...stems.map((s) => s.atMs - s.leadMs))
  const place = (s: Stem) => Math.round(((s.atMs - s.leadMs - from) / 1000) * rate)
  const n = Math.max(...stems.map((s) => place(s) + s.pcm.left.length))
  const left = new Float32Array(n), right = new Float32Array(n)
  for (const s of stems) for (let i = 0, o = place(s); i < s.pcm.left.length; i++) { left[o + i] += s.pcm.left[i]; right[o + i] += s.pcm.right[i] }
  return { rate, left, right }
}

const nameOf = (s: Stem) => s.sound.replace(/@.*/, '')
const phonOfPcm = (p: Pcm) => loudness(p.left, p.right, p.rate).phon

function groupsOf(stems: Stem[], apart: (a: Stem, b: Stem) => boolean): Laid[] {
  const groups: Stem[][] = []
  for (const s of [...stems].sort((a, b) => a.atMs - b.atMs)) {
    const last = groups.at(-1)
    if (last && !apart(last.at(-1)!, s)) last.push(s)
    else groups.push([s])
  }
  return groups.map((g) => ({ stems: g, pcm: mixed(g) }))
}

function repeats(rules: MomentRules, stems: Stem[]): Laid[] {
  const kinds = new Map<string, Stem[]>()
  for (const s of stems) if (!s.bed) kinds.set(nameOf(s), [...(kinds.get(nameOf(s)) ?? []), s])
  return [...kinds.values()].flatMap((all) => groupsOf(all, (a, b) => b.atMs - a.atMs > rules.run.gapMs))
}

export function runsOf(rules: MomentRules, stems: Stem[]): Run[] {
  return repeats(rules, stems).filter((g) => g.stems.length > 1).map(({ stems: g, pcm }): Run => {
    const one = Math.max(...g.map((s) => phonOfPcm({ rate: s.pcm.rate, left: s.pcm.left.map((v) => v / (s.gain ?? 1)), right: s.pcm.right.map((v) => v / (s.gain ?? 1)) })))
    const phon = phonOfPcm(pcm)
    return { sound: nameOf(g[0]), atMs: Math.round(g[0].atMs), count: g.length, onePhon: round(one, 1), phon: round(phon, 1), overPhon: round(phon - one, 1) }
  })
}

export const TOGETHER_MS = 100

export function spreadOf(rules: MomentRules, stems: Stem[]): Spread | null {
  const alone = repeats(rules, stems).map((g) => ({ who: nameOf(g.stems[0]), atMs: g.stems[0].atMs, phon: phonOfPcm(g.pcm) }))
  if (!alone.length) return null
  const beats = groupsOf(stems.filter((s) => !s.bed), (a, b) => b.atMs - a.atMs > TOGETHER_MS)
    .map((g) => ({ who: [...new Set(g.stems.map(nameOf))].join(' with '), atMs: g.stems[0].atMs, phon: phonOfPcm(g.pcm) }))
  const loud = [...alone, ...beats].reduce((a, b) => (b.phon > a.phon ? b : a)), quiet = alone.reduce((a, b) => (b.phon < a.phon ? b : a))
  return { loudest: loud.who, loudestPhon: round(loud.phon, 1), quietest: quiet.who, quietestPhon: round(quiet.phon, 1), quietestAtMs: Math.round(quiet.atMs), apartPhon: round(loud.phon - quiet.phon, 1) }
}

const at = (c: Curve, i: number) => c.phon[i - c.from] ?? 0

type Alone = { curve: ReturnType<typeof curveOf>; eventsMs: number[] }
const alone = new WeakMap<Float32Array, Alone>()
function aloneOf(s: Stem, stepMs: number): Alone {
  const known = alone.get(s.pcm.left)
  if (known) return known
  const made = { curve: curveOf(s.pcm, 0, stepMs), eventsMs: startsOf(s.pcm, s.leadMs) }
  alone.set(s.pcm.left, made)
  return made
}

export function layersOf(rules: MomentRules, stems: Stem[]) {
  const { stepMs } = rules
  const curves = stems.map((s): Curve => {
    const { curve } = aloneOf(s, stepMs)
    return { phon: curve.phon, from: curve.from + Math.round((s.atMs - s.leadMs) / stepMs) }
  })
  const last = Math.max(0, ...curves.map((c) => c.from + c.phon.length))
  const rows: { atMs: number; front: string[] }[] = []
  const front = new Map<Stem, number>()
  for (let i = 0; i < last; i++) {
    const loudest = Math.max(0, ...curves.map((c) => at(c, i)))
    const who = stems.filter((_, k) => at(curves[k], i) >= Math.max(rules.roomPhon, loudest - rules.frontPhon))
    for (const s of who) front.set(s, (front.get(s) ?? 0) + stepMs)
    rows.push({ atMs: i * stepMs, front: [...new Set(who.map((s) => s.sound))] })
  }
  const most = rows.reduce((a, b) => (b.front.length > a.front.length ? b : a), rows[0])
  const heard = stems.filter((s) => front.has(s))
  const starts = heard.filter((s) => !s.bed).flatMap((s) => {
    return aloneOf(s, stepMs).eventsMs.map((ms) => ({ who: s, atMs: s.atMs - s.leadMs + ms }))
  }).filter((e) => {
    const row = rows[Math.min(rows.length - 1, Math.max(0, Math.round(e.atMs / stepMs) + 3))]
    return row.front.includes(e.who.sound)
  }).sort((a, b) => a.atMs - b.atMs)
  const smears = starts.slice(1).flatMap((b, i) => {
    const a = starts[i], apart = b.atMs - a.atMs
    return a.who.sound !== b.who.sound && apart >= rules.smear.fromMs && apart < rules.smear.toMs
      ? [{ atMs: Math.round(a.atMs), apartMs: Math.round(apart), who: [a.who.sound, b.who.sound] as [string, string] }] : []
  })
  return { curves, rows, front, heard, starts, smears, most, crowdMs: rows.filter((r) => r.front.length > rules.crowd.voices).length * stepMs }
}

export function readMoment(rules: MomentRules, stems: Stem[], whole: Pcm, wholeAtMs = 0): Moment {
  const { stepMs } = rules
  const total = curveOf(whole, wholeAtMs, stepMs)
  const { curves, front, heard, starts, smears, most, crowdMs, rows: fronts } = layersOf(rules, stems)
  const rows: Moment['rows'] = Array.from({ length: Math.max(0, total.from + total.phon.length) }, (_, i) => ({ atMs: i * stepMs, phon: round(at(total, i), 1), front: fronts[i]?.front ?? [] }))
  const peak = rows.reduce((a, b) => (b.phon > a.phon ? b : a), rows[0])
  let onsets = 0, onsetsAtMs = 0
  for (const a of starts) {
    const near = starts.filter((b) => b.atMs >= a.atMs && b.atMs < a.atMs + rules.onsets.windowMs)
    const n = near.filter((b, i) => i === 0 || b.who.sound !== near[i - 1].who.sound).length
    if (n > onsets) { onsets = n; onsetsAtMs = Math.round(a.atMs) }
  }
  const swells = heard.flatMap((s): Swell[] => {
    if (s.bed || rules.swell.lands.includes(s.sound)) return []
    const c = curves[stems.indexOf(s)]
    let top = 0
    c.phon.forEach((v, i) => { if (v > c.phon[top]) top = i })
    const near = c.phon.findIndex((v) => v >= c.phon[top] - rules.swell.nearPhon)
    let foot = near
    while (foot > 0 && c.phon[foot - 1] >= c.phon[top] - rules.swell.risePhon) foot--
    const ms = (near - foot) * stepMs
    if (ms < rules.swell.minMs) return []
    const start = c.from + near, end = c.from + c.phon.findLastIndex((v) => v >= c.phon[top] - rules.swell.nearPhon) + Math.round(rules.swell.payoffMs / stepMs)
    let payoff = 0
    for (let i = start; i <= end; i++) for (let k = 0; k < stems.length; k++) if (stems[k] !== s) payoff = Math.max(payoff, at(curves[k], i))
    const loudest = curves.every((o) => o === c || o.phon.every((v) => v <= c.phon[top]))
    if (loudest && payoff < rules.roomPhon) return []
    return [{ sound: s.sound, atMs: (c.from + foot) * stepMs, ms, phon: round(c.phon[top], 1), payoffPhon: round(payoff, 1), underPhon: round(payoff - c.phon[top], 1) }]
  })
  const loud = Array.from(total.acum).filter((_, i) => total.phon[i] >= Math.max(rules.roomPhon, peak.phon - rules.frontPhon))
  return {
    peakPhon: peak.phon, peakAtMs: peak.atMs,
    heldMs: rows.filter((r) => r.phon >= peak.phon - rules.held.withinPhon).length * stepMs,
    acum: round(loud.length ? percentile(loud, 0.95) : 0, 2),
    crowdMs,
    most: most.front.length, mostAtMs: most.atMs, mostWho: most.front,
    onsets, onsetsAtMs, smears, swells,
    buried: stems.filter((s) => !front.has(s)).map((s) => `${s.sound}@${Math.round(s.atMs)}`),
    runs: runsOf(rules, stems),
    spread: spreadOf(rules, stems),
    rows,
  }
}

const least = (value: number, r: Range): Status => (value <= r.pass ? 'pass' : value <= r.warn ? 'warn' : 'fail')

export function judgeMoment(rules: MomentRules, m: Moment): Result[] {
  const say = (id: string, status: Status, value: number, target: string, text: string): Result => ({ id, status, value, target, weight: 1, text: `${id}: ${text}` })
  return [
    say('peak', least(m.peakPhon, rules.peak.phon), m.peakPhon, `${rules.peak.phon.pass} phon`, `loudest at ${m.peakAtMs} ms, ${m.peakPhon} phon; wants ${rules.peak.phon.pass} or under`),
    say('sharp', least(m.acum, rules.sharp.acum), m.acum, `${rules.sharp.acum.pass} acum`, `its loud part reads ${m.acum} acum; wants ${rules.sharp.acum.pass} or under`),
    say('crowd', least(m.crowdMs, rules.crowd.ms), m.crowdMs, `${rules.crowd.ms.pass} ms`, `more than ${rules.crowd.voices} different sounds in front for ${m.crowdMs} ms; most at ${m.mostAtMs} ms: ${m.mostWho.join(', ') || 'none'}`),
    say('onsets', least(m.onsets, rules.onsets.count), m.onsets, `${rules.onsets.count.pass}`, `${m.onsets} starts by a different sound within ${rules.onsets.windowMs} ms from ${m.onsetsAtMs} ms; wants ${rules.onsets.count.pass} or fewer`),
    say('smear', least(m.smears.length, rules.smear.count), m.smears.length, `${rules.smear.count.pass}`, `${m.smears.length} pairs start ${rules.smear.fromMs} to ${rules.smear.toMs} ms apart, too far to fuse and too close to follow${m.smears.length ? `: ${m.smears.slice(0, 4).map((s) => `${s.who.join(' then ')} (${s.apartMs} ms, at ${s.atMs})`).join('; ')}` : ''}`),
    ...m.swells.map((s) => say(`swell ${s.sound}`, s.underPhon >= rules.swell.under.pass ? 'pass' as const : s.underPhon >= rules.swell.under.warn ? 'warn' as const : 'fail' as const, s.underPhon, `${rules.swell.under.pass} phon under`,
      s.underPhon > 0 ? `builds for ${s.ms} ms to ${s.phon} phon, ${s.underPhon} under what it leads to (${s.payoffPhon}); wants ${rules.swell.under.pass} or more, half as loud`
        : `builds for ${s.ms} ms to ${s.phon} phon and nothing louder follows within ${rules.swell.payoffMs} ms: its payoff came before it peaked, or never comes`)),
    ...m.runs.map((r) => say(`run ${r.sound}`, least(r.overPhon, rules.run.over), r.overPhon, `${rules.run.over.pass} phon over one`, `${r.count} together from ${r.atMs} ms are ${r.phon} phon, ${r.overPhon} over one of them (${r.onePhon}); wants ${rules.run.over.pass} or less, so a run is as loud as one sound`)),
    ...(m.spread ? [say('spread', least(m.spread.apartPhon, rules.spread), m.spread.apartPhon, `${rules.spread.pass} phon`, `its loudest beat, ${m.spread.loudest} (${m.spread.loudestPhon} phon), is ${m.spread.apartPhon} over its quietest, ${m.spread.quietest} at ${m.spread.quietestAtMs} ms (${m.spread.quietestPhon}); wants ${rules.spread.pass} or less; ten is twice as loud`)] : []),
    say('buried', m.buried.length ? 'warn' : 'pass', m.buried.length, '0', m.buried.length ? `never in front, so cut it, move it or give it a band of its own: ${m.buried.join(', ')}` : 'every sound is in front at some point'),
  ]
}
