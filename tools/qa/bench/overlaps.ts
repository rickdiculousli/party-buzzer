import { masking, type Metrics } from './analysis.ts'
import { type Pcm, db20, noteOf, round, truePeak } from './dsp.ts'
import { type Result, type Rules, type Status, entryFor, scoreOf } from './rules.ts'

export type Member = { sound: string; at?: number; on?: string; stopMs?: number; rate?: number }
export type Overlap = { id: string; about?: string; members: Member[]; land?: [string, string][]; inside?: [string, string][] }
export type OverlapRules = {
  clash: { intervals: number[]; minMs: number; passMs: number; warnMs: number; withinDb: number; weight: number; long: { intervals: number[]; ringMs: number } }
  land: { passMs: number; warnMs: number; weight: number }
  inside: { passMs: number; warnMs: number; weight: number }
  peak: { pass: number; warn: number; weight: number }
  heard: { weight: number; beforeMs: number; mainDb: number; warnDb: number }
  bed: { fadeMs: number; aheadMs: number }
}
export type Heard = { pcm: Pcm; metrics: Metrics; leadMs: number; bed?: boolean }
export type OverlapVerdict = { id: string; score: number; results: Result[] }

const BOARD = 'board'

export function atRate(h: Heard, rate: number): Heard {
  if (rate === 1) return h
  const x = h.pcm, n = Math.floor(x.left.length / rate)
  const read = (ch: Float32Array) => Float32Array.from({ length: n }, (_, i) => {
    const t = i * rate, j = Math.floor(t), f = t - j
    return j + 1 < ch.length ? ch[j] * (1 - f) + ch[j + 1] * f : ch[j] ?? 0
  })
  const left = read(x.left), right = x.left === x.right ? left : read(x.right)
  const m = h.metrics, a = m.anatomy, up = 12 * Math.log2(rate)
  const notes = m.melody.notes.map((note) => ({ ...note, ms: note.ms / rate, lengthMs: note.lengthMs / rate, midi: note.midi + up, startMidi: note.startMidi + up, endMidi: note.endMidi + up }))
  const anatomy = { ...a, onsetMs: a.onsetMs / rate, durationMs: a.durationMs / rate, eventsMs: a.eventsMs.map((ms) => ms / rate) }
  return { ...h, pcm: { rate: x.rate, left, right }, leadMs: h.leadMs / rate, metrics: { ...m, anatomy, melody: { ...m.melody, notes } } }
}

type Placed = { name: string; label: string; at: number; on: string; stopMs: number | null; rate: number; heard: Heard }
type Held = { midi: number; from: number; to: number; who: string }

function notesOf(p: Placed, rules: Rules, fade: OverlapRules['bed']): Held[] {
  const lr = rules.familyRules.line
  const steady = p.heard.metrics.melody.notes.filter((n) => n.lengthMs >= lr.minMs && Math.abs(n.endMidi - n.startMidi) < lr.glide)
  const loud = Math.max(...steady.map((n) => n.db))
  return steady.filter((n) => n.db >= loud - rules.overlapRules!.clash.withinDb).flatMap((n) => {
    const from = p.at + n.ms - p.heard.leadMs
    let to = from + n.lengthMs
    if (p.stopMs !== null) {
      if (from > p.stopMs + fade.aheadMs) return []
      to = Math.min(to, p.stopMs + 2 * fade.fadeMs)
    }
    return [{ midi: Math.round(n.midi), from, to, who: p.label }]
  })
}

const spanOf = (p: Placed, fade: OverlapRules['bed']) => {
  const a = p.heard.metrics.anatomy
  const from = p.at + a.onsetMs - p.heard.leadMs
  return { from, to: p.stopMs === null ? from + a.durationMs : Math.min(from + a.durationMs, p.stopMs + 2 * fade.fadeMs) }
}

function placed(p: Placed, fade: OverlapRules['bed'], gain = 1): (i: number, rate: number, channel: 'left' | 'right') => number {
  const x = p.heard.pcm
  return (i, rate, channel) => {
    const ms = (i / rate) * 1000
    const j = Math.round(((ms - p.at + p.heard.leadMs) / 1000) * x.rate)
    if (j < 0 || j >= x[channel].length) return 0
    const fall = p.stopMs !== null && ms > p.stopMs ? Math.exp(-(ms - p.stopMs) / fade.fadeMs) : 1
    return x[channel][j] * gain * fall
  }
}

function mix(group: Placed[], fade: OverlapRules['bed'], gains: Map<Placed, number>, fromMs = 0, toMs?: number): Pcm {
  const rate = group[0].heard.pcm.rate
  const end = toMs ?? Math.max(...group.map((p) => p.at - p.heard.leadMs + (p.heard.pcm.left.length / p.heard.pcm.rate) * 1000))
  const start = Math.round((fromMs / 1000) * rate), n = Math.max(1, Math.round((end / 1000) * rate) - start)
  const left = new Float32Array(n), right = new Float32Array(n)
  for (const p of group) {
    const at = placed(p, fade, gains.get(p) ?? 1)
    for (let i = 0; i < n; i++) { left[i] += at(start + i, rate, 'left'); right[i] += at(start + i, rate, 'right') }
  }
  return { rate, left, right }
}

export function judgeOverlap(rules: Rules, overlap: Overlap, all: Record<string, Heard>, limiterDb: number | null = null): OverlapVerdict {
  const or = rules.overlapRules!
  const results: Result[] = []
  const add = (id: string, status: Status, value: number | string | null, target: string, weight: number, text: string) =>
    results.push({ id, status, value, target, weight, text: `${id}: ${text}` })
  const gone = [...new Set(overlap.members.filter((m) => !all[m.sound]).map((m) => m.sound))]
  if (gone.length) {
    add('overlap', 'skip', null, '', 1, `${gone.join(', ')} not in this take`)
    return { id: overlap.id, score: scoreOf(results, rules.credit), results }
  }
  const members: Placed[] = overlap.members.map((m) => {
    const rate = m.rate ?? 1, name = rate === 1 ? m.sound : `${m.sound}x${rate}`
    return {
      name: m.sound, at: m.at ?? 0, on: m.on ?? BOARD, stopMs: m.stopMs ?? null, rate, heard: atRate(all[m.sound], rate),
      label: overlap.members.filter((o) => o.sound === m.sound).length > 1 ? `${name}@${m.at ?? 0}` : name,
    }
  }).map((p, i, list) => (list.findIndex((q) => q.label === p.label) < i ? { ...p, label: `${p.label}#${i}` } : p))

  const cr = or.clash
  const held = members.map((p) => notesOf(p, rules, or.bed))
  let longest = 0, total = 0, worst = ''
  for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) for (const a of held[i]) for (const b of held[j]) {
    const both = Math.min(a.to, b.to) - Math.max(a.from, b.from)
    const step = Math.abs(a.midi - b.midi) % 12
    const ringing = a.to - a.from >= cr.long.ringMs && b.to - b.from >= cr.long.ringMs
    if (both < cr.minMs || !(cr.intervals.includes(step) || (ringing && cr.long.intervals.includes(step)))) continue
    total += both
    if (both > longest) {
      longest = both
      const name = (midi: number) => noteOf(440 * 2 ** ((midi - 69) / 12)).note
      worst = `${a.who}'s ${name(a.midi)} against ${b.who}'s ${name(b.midi)} for ${Math.round(both)} ms from ${Math.round(Math.max(a.from, b.from))} ms`
    }
  }
  const pitched = held.filter((h) => h.length).length
  if (pitched < 2) add('clash', 'skip', null, '', cr.weight, 'fewer than two members hold steady notes')
  else {
    const status: Status = longest < cr.passMs ? 'pass' : longest < cr.warnMs ? 'warn' : 'fail'
    add('clash', status, round(longest, 0), `under ${cr.passMs} ms`, cr.weight,
      status === 'pass' ? 'no semitone, tritone or major seventh between notes that sound together, and no whole tone between two that ring'
        : `${worst}${total > longest + 1 ? ` (${Math.round(total)} ms of clashes in all)` : ''}; notes that sound together keep off a semitone, a tritone and a major seventh, and two that ring ${cr.long.ringMs} ms or more off a whole tone`)
  }

  for (const [a, b] of overlap.land ?? []) {
    const pa = members.find((p) => p.name === a), pb = members.find((p) => p.name === b)
    if (!pa || !pb) { add(`land ${a}>${b}`, 'skip', null, '', or.land.weight, `${!pa ? a : b} is not a member`); continue }
    const when = (p: Placed, ms: number) => p.at + ms - p.heard.leadMs
    const first = when(pa, pa.heard.metrics.anatomy.eventsMs[0] ?? pa.heard.metrics.anatomy.onsetMs)
    const near = pb.heard.metrics.anatomy.eventsMs.map((ms) => when(pb, ms)).reduce((best, t) => (Math.abs(t - first) < Math.abs(best - first) ? t : best), Infinity)
    const off = round(first - near, 0)
    const status: Status = Math.abs(off) <= or.land.passMs ? 'pass' : Math.abs(off) <= or.land.warnMs ? 'warn' : 'fail'
    add(`land ${a}>${b}`, status, off, `within ${or.land.passMs} ms`, or.land.weight,
      status === 'pass' ? `${a}'s first note lands on ${b}'s, ${Math.abs(off)} ms apart` : `${a}'s first note lands ${Math.abs(off)} ms ${off > 0 ? 'after' : 'before'} ${b}'s nearest note; they should strike together (within ${or.land.passMs} ms)`)
  }

  for (const [a, b] of overlap.inside ?? []) {
    const ia = members.findIndex((p) => p.name === a), ib = members.findIndex((p) => p.name === b)
    if (ia < 0 || ib < 0) { add(`inside ${a}>${b}`, 'skip', null, '', or.inside.weight, `${ia < 0 ? a : b} is not a member`); continue }
    const first = (i: number) => held[i].reduce((min, n) => Math.min(min, n.from), Infinity)
    const fa = first(ia), fb = first(ib)
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) { add(`inside ${a}>${b}`, 'skip', null, '', or.inside.weight, 'one of them holds no steady note'); continue }
    const early = round(fb - fa, 0)
    const status: Status = early <= or.inside.passMs ? 'pass' : early <= or.inside.warnMs ? 'warn' : 'fail'
    add(`inside ${a}>${b}`, status, early, `not before ${b}'s first note`, or.inside.weight,
      status === 'pass' ? `${a}'s first note sounds inside ${b}, ${Math.max(0, -early)} ms after its first` : `${a}'s first note sounds ${early} ms before ${b}'s first; a cue that lands inside another waits for it`)
  }

  for (const device of [...new Set(members.map((p) => p.on))]) {
    const group = members.filter((p) => p.on === device)
    if (group.length < 2) continue
    const gains = new Map(group.map((p) => {
      const ducks = group.map((q) => entryFor(rules, q.name)).filter((e) => e.over === p.name && e.duckDb !== undefined).map((e) => e.duckDb!)
      return [p, ducks.length ? 10 ** (Math.min(...ducks) / 20) : 1] as const
    }))
    const together = mix(group, or.bed, gains)
    const peak = round(db20(Math.max(truePeak(together.left), truePeak(together.right))), 1)
    const where = device === BOARD ? '' : ` on the ${device}`
    const status: Status = peak <= or.peak.pass ? 'pass' : peak <= or.peak.warn ? 'warn' : 'fail'
    const render = limiterDb !== null && peak > limiterDb ? `; over the limiter's ${limiterDb} dB threshold, so it needs an engine render (a scene) to say what the room hears` : ''
    add(`peak${where ? ` ${device}` : ''}`, status, peak, `at most ${or.peak.pass} dBTP`, or.peak.weight,
      `${status === 'pass' ? `together they peak at ${peak} dBTP${where}` : `together they peak at ${peak} dBTP${where}, into the limiter; wants ${or.peak.pass} or under`} (the stored audio summed, before the limiter${render})`)
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const x = group[i], y = group[j]
      if (x.name === y.name) continue
      const sx = spanOf(x, or.bed), sy = spanOf(y, or.bed)
      if (Math.min(sx.to, sy.to) <= Math.max(sx.from, sy.from)) continue
      if (x.heard.bed && y.heard.bed) continue
      const [quiet, loud] = y.heard.bed || (!x.heard.bed && x.heard.metrics.loudness.perceived <= y.heard.metrics.loudness.perceived) ? [x, y] : [y, x]
      const span = spanOf(quiet, or.bed), from = span.from - or.heard.beforeMs
      const own = mix([quiet], or.bed, gains, from, span.to), other = mix([loud], or.bed, gains, from, span.to)
      const m = masking(own, other, 0, true, or.heard.beforeMs)
      const hr = or.heard
      const status: Status = m.mainDb >= hr.mainDb && m.audibleBands >= 1 ? 'pass' : m.mainDb >= hr.warnDb ? 'warn' : 'fail'
      add(`heard ${quiet.label}`, status, m.mainDb, `its main band within ${-hr.mainDb} dB and one band clear by 6 dB`, or.heard.weight,
        status === 'pass' ? `${quiet.label}'s main band (${m.main}) sits ${m.mainDb} dB against ${loud.label}, its ${hr.beforeMs} ms before counted, and ${m.audibleBands} of the ${m.realBands} bands that carry it clear by 6 dB`
          : `${quiet.label}'s main band (${m.main}) sits ${m.mainDb} dB against ${loud.label} and its hit just before; ${m.audibleBands} of the ${m.realBands} bands that carry it clear by 6 dB (${Object.entries(m.marginDb).map(([k, v]) => `${k} ${v}`).join(', ')})`)
    }
  }
  return { id: overlap.id, score: scoreOf(results, rules.credit), results }
}
