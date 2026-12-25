import { phonOf, shortTerm } from '../../loudness-model.ts'
import { analyze } from './analysis.ts'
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
  swell: { minMs: number; risePhon: number; nearPhon: number; payoffMs: number; under: Range }
  sharp: { acum: Range }
  peak: { phon: Range }
  held: { withinPhon: number }
}

export type Stem = { sound: string; atMs: number; pcm: Pcm; leadMs: number; bed?: true }
type Curve = { phon: Float64Array; from: number }
export type Swell = { sound: string; atMs: number; ms: number; phon: number; payoffPhon: number; underPhon: number }
export type Moment = {
  peakPhon: number; peakAtMs: number; heldMs: number; acum: number
  crowdMs: number; most: number; mostAtMs: number; mostWho: string[]
  onsets: number; onsetsAtMs: number
  smears: { atMs: number; apartMs: number; who: [string, string] }[]
  swells: Swell[]
  buried: string[]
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

const at = (c: Curve, i: number) => c.phon[i - c.from] ?? 0

export function readMoment(rules: MomentRules, stems: Stem[], whole: Pcm, wholeAtMs = 0): Moment {
  const { stepMs } = rules
  const total = curveOf(whole, wholeAtMs, stepMs)
  const curves = stems.map((s) => curveOf(s.pcm, s.atMs - s.leadMs, stepMs))
  const last = total.from + total.phon.length
  const rows: Moment['rows'] = []
  const front = new Map<Stem, number>()
  for (let i = 0; i < last; i++) {
    const loudest = Math.max(0, ...curves.map((c) => at(c, i)))
    const who = stems.filter((_, k) => at(curves[k], i) >= Math.max(rules.roomPhon, loudest - rules.frontPhon))
    for (const s of who) front.set(s, (front.get(s) ?? 0) + stepMs)
    rows.push({ atMs: i * stepMs, phon: round(at(total, i), 1), front: [...new Set(who.map((s) => s.sound))] })
  }
  const peak = rows.reduce((a, b) => (b.phon > a.phon ? b : a), rows[0])
  const most = rows.reduce((a, b) => (b.front.length > a.front.length ? b : a), rows[0])
  const heard = stems.filter((s) => front.has(s))
  const starts = heard.filter((s) => !s.bed).flatMap((s) => {
    const a = analyze(s.pcm, s.leadMs).metrics.anatomy
    return (a.eventsMs.length ? a.eventsMs : [a.onsetMs]).map((ms) => ({ who: s, atMs: s.atMs - s.leadMs + ms }))
  }).filter((e) => {
    const row = rows[Math.min(rows.length - 1, Math.max(0, Math.round(e.atMs / stepMs) + 3))]
    return row.front.includes(e.who.sound)
  }).sort((a, b) => a.atMs - b.atMs)
  let onsets = 0, onsetsAtMs = 0
  for (const a of starts) {
    const near = starts.filter((b) => b.atMs >= a.atMs && b.atMs < a.atMs + rules.onsets.windowMs)
    const n = near.filter((b, i) => i === 0 || b.who.sound !== near[i - 1].who.sound).length
    if (n > onsets) { onsets = n; onsetsAtMs = Math.round(a.atMs) }
  }
  const smears = starts.slice(1).flatMap((b, i) => {
    const a = starts[i], apart = b.atMs - a.atMs
    return a.who.sound !== b.who.sound && apart >= rules.smear.fromMs && apart < rules.smear.toMs
      ? [{ atMs: Math.round(a.atMs), apartMs: Math.round(apart), who: [a.who.sound, b.who.sound] as [string, string] }] : []
  })
  const swells = heard.flatMap((s): Swell[] => {
    if (s.bed) return []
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
    crowdMs: rows.filter((r) => r.front.length > rules.crowd.voices).length * stepMs,
    most: most.front.length, mostAtMs: most.atMs, mostWho: most.front,
    onsets, onsetsAtMs, smears, swells,
    buried: stems.filter((s) => !front.has(s)).map((s) => `${s.sound}@${Math.round(s.atMs)}`),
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
    say('buried', m.buried.length ? 'warn' : 'pass', m.buried.length, '0', m.buried.length ? `never in front, so cut it, move it or give it a band of its own: ${m.buried.join(', ')}` : 'every sound is in front at some point'),
  ]
}
