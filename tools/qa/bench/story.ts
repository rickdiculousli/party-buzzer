import { RECIPES } from '../../../client/cues.ts'
import { POUR_CUES, type ScheduledCue } from '../../../client/board-cues.ts'
import { barOf } from '../../../client/music.ts'
import type { Cue } from '../../../client/sound.ts'
import { renderBedStereo, renderStereo, type Stereo } from '../../loudness.ts'
import { phonOf, shortTerm } from '../../loudness-model.ts'
import { masking, SPEAKERS } from './analysis.ts'
import { chain, db10, db20, fft, highpass4, midiOf, round } from './dsp.ts'
import { type Result, type Status } from './rules.ts'

type Limit = { pass: number; warn: number }
export type StoryRules = {
  quietPhon: number
  home: { windowMs: number; share: Limit; rootDb: Limit }
  landed: { offMs: Limit }
  early: { share: number; rootDb: number }
  loudest: { underPhon: Limit }
  points: { underPhon: Limit; afterMs: number }
  ending: { share: Limit; rootDb: Limit }
  breathMs: Limit
  quietMs: Limit
  rushedMs: Limit
  sameNote: Limit
  buriedDb: number
  peakDb: Limit
}

export type Check = 'home' | 'landed' | 'early' | 'loudest' | 'points' | 'ending' | 'breath' | 'quiet' | 'rushed' | 'same-note' | 'buried' | 'peak'
export type Story = {
  about: string
  cues: ScheduledCue[]
  bed?: [fromMs: number, toMs: number]
  answerAt: number
  doneAt: number
  lands?: Cue
  tuneless?: true
  heard?: Partial<Record<Check, string>>
}

const RATE = 48_000
const STEP_MS = 10
const COUNTDOWN = new Set<Cue>(['tick', 'tick-last', 'time-up'])
const POURS = new Set<Cue>(POUR_CUES)
const HOME = [0, 4, 7]
const TUNED = new Set(['home', 'landed', 'early', 'loudest', 'ending', 'same-note'])
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

const rendered = new Map<string, Stereo>()
function sound(cue: Cue, rate = 1): Stereo {
  const key = `${cue}@${rate}`
  const known = rendered.get(key)
  if (known) return known
  const { left, right } = renderStereo(RECIPES[cue])
  const read = (x: Float32Array) => (rate === 1 ? x : Float32Array.from({ length: Math.floor((x.length - 1) / rate) }, (_, i) => {
    const at = i * rate, k = Math.floor(at)
    return x[k]! + (at - k) * (x[k + 1]! - x[k]!)
  }))
  const made = { left: read(left), right: read(right) }
  rendered.set(key, made)
  return made
}

const beds = new Map<number, Stereo>()
const bedFor = (seconds: number): Stereo => {
  const bars = Math.ceil(seconds / barOf('tension')) + 1
  if (!beds.has(bars)) beds.set(bars, renderBedStereo('tension', 1, bars))
  return beds.get(bars)!
}

type Laid = ScheduledCue & { atMs: number }
type Mix = Stereo & { fromMs: number }

function lay(laid: Laid[], bed: Story['bed'], fromMs: number, toMs: number): Mix {
  const n = Math.ceil(((toMs - fromMs) / 1000) * RATE), left = new Float32Array(n), right = new Float32Array(n)
  const put = (s: Stereo, atMs: number, gain: number, most = Infinity) => {
    const o = Math.round(((atMs - fromMs) / 1000) * RATE)
    for (let i = Math.max(0, -o); i < Math.min(s.left.length, most) && o + i < n; i++) {
      left[o + i]! += s.left[i]! * gain
      right[o + i]! += s.right[i]! * gain
    }
  }
  for (const c of laid) put(sound(c.cue, c.rateScale), c.atMs, c.gain ?? 1)
  if (bed) put(bedFor((bed[1] - bed[0]) / 1000), bed[0], 1, Math.round(((bed[1] - bed[0]) / 1000) * RATE))
  return { left, right, fromMs }
}

const onTv = ({ left, right }: Stereo): Float32Array => chain(left.map((v, i) => (v + right[i]!) / 2), highpass4(RATE, SPEAKERS.tv.from))

type Chord = { share: number; rootDb: number; notes: string; top: number }
function chordOf(x: Float32Array, from: number, count: number): Chord {
  const size = 1 << 16, re = new Float64Array(size), im = new Float64Array(size), power = new Array<number>(12).fill(0)
  for (let i = 0; i < Math.min(count, size); i++) re[i] = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count))
  fft(re, im)
  const best = new Map<number, number>()
  for (let k = Math.ceil((130 * size) / RATE); k < (2100 * size) / RATE; k++) {
    const note = midiOf((k * RATE) / size), near = Math.round(note)
    if (Math.abs(note - near) < 0.35) best.set(near, Math.max(best.get(near) ?? 0, re[k]! ** 2 + im[k]! ** 2))
  }
  for (const [note, p] of best) power[note % 12]! += p
  const top = Math.max(...power), sum = power.reduce((a, b) => a + b, 0)
  const order = power.map((p, pc) => ({ pc, db: db10(p / (top || 1)) })).sort((a, b) => b.db - a.db)
  return { share: sum ? round(HOME.reduce((s, pc) => s + power[pc]!, 0) / sum) : 0, rootDb: round(db10(power[0]! / (top || 1)), 1), notes: order.filter((o) => o.db > -12).slice(0, 4).map((o) => NAMES[o.pc]).join(' '), top: order[0]!.pc }
}

const RISE = { size: 8192, hopMs: 20, beforeMs: 400, afterMs: 900 }
const homeBins = Array.from({ length: RISE.size / 2 }, (_, k) => k).filter((k) => {
  const hz = (k * RATE) / RISE.size, note = midiOf(Math.max(1, hz))
  return hz >= 130 && hz < 1100 && Math.abs(note - Math.round(note)) < 0.35 && HOME.includes(Math.round(note) % 12)
})

function homeRisesAt(x: Float32Array, fromMs: number, answerAt: number): number {
  const { size, hopMs } = RISE, lo = answerAt - RISE.beforeMs, power: number[] = [], re = new Float64Array(size), im = new Float64Array(size)
  for (let t = lo; t <= answerAt + RISE.afterMs; t += hopMs) {
    const at = Math.round(((t - fromMs) / 1000) * RATE) - size / 2
    for (let i = 0; i < size; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
    im.fill(0)
    fft(re, im)
    power.push(homeBins.reduce((sum, k) => sum + re[k]! ** 2 + im[k]! ** 2, 0))
  }
  const top = Math.max(...power), first = power.findIndex((p) => p >= top / 4)
  return lo + first * hopMs
}

export type Told = {
  home: Chord
  homeAtMs: number
  homePhon: number
  stepPhon: number
  afterPhon: number
  pointsPhon: number | null
  pointsAtMs: number | null
  end: Chord
  endAtMs: number
  breathMs: number
  quiet: { atMs: number; ms: number } | null
  rushedMs: number | null
  sameNote: number
  early: { cue: Cue; atMs: number; notes: string }[]
  buried: string[]
  peakDb: number
  levels: { atMs: number; phon: number }[]
}

export function readStory(rules: StoryRules, story: Story): Told {
  const laid = story.cues.map((c): Laid => ({ ...c, atMs: c.offsetMs ?? 0 })).sort((a, b) => a.atMs - b.atMs)
  const fromMs = Math.min(story.bed?.[0] ?? 0, laid[0]?.atMs ?? 0, 0) - 200
  const toMs = Math.max(story.doneAt, ...laid.map((c) => c.atMs + (sound(c.cue, c.rateScale).left.length / RATE) * 1000)) + 400
  const whole = lay(laid, story.bed, fromMs, toMs)
  const tale = laid.filter((c) => !POURS.has(c.cue)), pours = laid.filter((c) => POURS.has(c.cue))
  const unpaid = pours.length ? lay(tale, story.bed, fromMs, toMs) : whole
  const phons = (m: Stereo) => {
    const s = shortTerm(m.left, m.right, RATE)
    return (a: number, b: number) => {
      const at = (ms: number) => Math.max(0, Math.round((ms - fromMs + s.leadMs) / s.hopMs))
      return Math.max(0, ...Array.from(s.sone.slice(at(a), Math.max(at(a) + 1, at(b))), (v) => phonOf(v, RATE)))
    }
  }
  const loud = phons(whole), told = pours.length ? phons(unpaid) : loud, tv = onTv(unpaid)
  const frame = (ms: number) => Math.round(((ms - fromMs) / 1000) * RATE)
  const chord = (ms: number, forMs: number) => chordOf(tv, frame(ms), Math.round((forMs / 1000) * RATE))
  const { answerAt } = story, { windowMs } = rules.home

  const leads = tale.filter((c) => !COUNTDOWN.has(c.cue) && c.atMs >= 0 && c.atMs < answerAt - 50), steps = leads.filter((c) => c.cue !== story.lands)
  const tops = steps.filter((c, i) => i === 0 || c.atMs - steps[i - 1]!.atMs >= 200).map((c) => ({ c, chord: chordOf(onTv(sound(c.cue, c.rateScale)), 0, 0.3 * RATE) }))
  let sameNote = tops.length ? 1 : 0, run = 1
  for (let i = 1; i < tops.length; i++) {
    run = tops[i]!.chord.top === tops[i - 1]!.chord.top ? run + 1 : 1
    sameNote = Math.max(sameNote, run)
  }

  const lastMs = Math.max(...tale.map((c) => c.atMs), answerAt)
  let endAtMs = toMs - 200
  while (endAtMs > lastMs && told(endAtMs, endAtMs + STEP_MS) < rules.quietPhon) endAtMs -= STEP_MS

  const gaps: { atMs: number; ms: number }[] = []
  const opens = laid.find((c) => c.atMs >= 0 && !COUNTDOWN.has(c.cue))?.atMs ?? answerAt
  const stop = Math.max(story.doneAt, answerAt)
  let hush = 0
  for (let t = fromMs + 300; t <= stop; t += STEP_MS) {
    if (t < stop && loud(t, t + STEP_MS) < rules.quietPhon) hush += STEP_MS
    else {
      if (hush) gaps.push({ atMs: t - hush, ms: hush })
      hush = 0
    }
  }
  const breath = gaps.filter((g) => g.atMs < opens + STEP_MS), later = gaps.filter((g) => g.atMs >= opens + STEP_MS)

  const parts = [...tale.filter((c) => !COUNTDOWN.has(c.cue)).map((c) => ({ name: c.cue as string, atMs: c.atMs, cues: [c] })), ...(pours.length ? [{ name: 'the points', atMs: pours[0]!.atMs, cues: pours }] : [])]
  const buried = parts.flatMap(({ name, atMs, cues }) => {
    const lengthMs = Math.max(...cues.map((c) => c.atMs - atMs + (sound(c.cue, c.rateScale).left.length / RATE) * 1000))
    const mine = lay(cues, undefined, atMs, atMs + lengthMs), at = frame(atMs)
    const rest = { rate: RATE, left: mine.left.map((v, i) => (whole.left[at + i] ?? 0) - v), right: mine.right.map((v, i) => (whole.right[at + i] ?? 0) - v) }
    const over = masking({ rate: RATE, left: mine.left, right: mine.right }, rest, 0, true).bestDb
    return over < rules.buriedDb ? [`${name} at ${Math.round(atMs)} ms, ${-over} dB under`] : []
  })

  return {
    home: chord(answerAt, windowMs),
    homeAtMs: homeRisesAt(tv, fromMs, answerAt),
    homePhon: round(told(answerAt - 20, answerAt + 450), 1),
    stepPhon: round(leads.length ? told(leads[0]!.atMs, answerAt - 60) : 0, 1),
    afterPhon: round(told(answerAt + windowMs, toMs - 100), 1),
    pointsPhon: pours.length ? round(phons(lay(pours, undefined, fromMs, toMs))(fromMs, toMs), 1) : null,
    pointsAtMs: pours[0]?.atMs ?? null,
    end: chord(endAtMs - 600, 600),
    endAtMs,
    breathMs: Math.max(0, ...breath.map((g) => g.ms)),
    quiet: later.reduce<{ atMs: number; ms: number } | null>((a, g) => (!a || g.ms > a.ms ? g : a), null),
    rushedMs: steps.length ? answerAt - steps.at(-1)!.atMs : null,
    sameNote,
    early: tops.filter(({ chord: h }) => h.share >= rules.early.share && h.rootDb >= rules.early.rootDb && h.notes.includes('E')).map(({ c, chord: h }) => ({ cue: c.cue, atMs: c.atMs, notes: h.notes })),
    buried,
    peakDb: round(db20([whole.left, whole.right].reduce((top, x) => x.reduce((a, v) => Math.max(a, Math.abs(v)), top), 0)), 1),
    levels: Array.from({ length: Math.ceil((toMs - fromMs) / 100) }, (_, i) => ({ atMs: fromMs + i * 100, phon: round(loud(fromMs + i * 100, fromMs + (i + 1) * 100), 0) })),
  }
}

const most = (v: number, l: Limit): Status => (v <= l.pass ? 'pass' : v <= l.warn ? 'warn' : 'fail')
const least = (v: number, l: Limit): Status => (v >= l.pass ? 'pass' : v >= l.warn ? 'warn' : 'fail')
const worse = (a: Status, b: Status): Status => (a === 'fail' || b === 'fail' ? 'fail' : a === 'warn' || b === 'warn' ? 'warn' : 'pass')

export function judgeStory(rules: StoryRules, story: Story, t: Told): Result[] {
  const say = (id: Check, status: Status, value: number, target: string, text: string): Result => {
    const why = story.heard?.[id]
    return why && status === 'fail'
      ? { id, status: 'warn', value, target, weight: 1, text: `${id}: ${text} (Rick heard it: ${why})` }
      : { id, status, value, target, weight: 1, text: `${id}: ${text}` }
  }
  const { answerAt } = story, off = t.homeAtMs - answerAt
  const under = round(t.homePhon - Math.max(t.stepPhon, t.afterPhon), 1), points = t.pointsPhon === null ? 99 : round(t.homePhon - t.pointsPhon, 1)
  const all = [
    say('home', worse(least(t.home.share, rules.home.share), least(t.home.rootDb, rules.home.rootDb)), t.home.share, `${rules.home.share.pass}`, `as the answer shows a TV plays ${t.home.notes}: ${Math.round(t.home.share * 100)}% of it is the C chord and its C sits ${-t.home.rootDb} dB under the strongest note`),
    say('landed', most(Math.abs(off), rules.landed.offMs), off, `within ${rules.landed.offMs.pass} ms`, `home sounds ${Math.abs(off)} ms ${off < 0 ? 'before' : 'after'} the answer shows`),
    say('early', t.early.length ? 'fail' : 'pass', t.early.length, '0', t.early.length ? `sounds home before the answer: ${t.early.map((e) => `${e.cue} at ${e.atMs} ms (${e.notes})`).join(', ')}` : 'no step sounds home before the answer'),
    say('loudest', least(under, rules.loudest.underPhon), under, `${rules.loudest.underPhon.pass} phon`, `the answer is ${t.homePhon} phon, the steps before it ${t.stepPhon} and what follows ${t.afterPhon}`),
    say('points', worse(least(points, rules.points.underPhon), (t.pointsAtMs ?? Infinity) >= answerAt + rules.points.afterMs ? 'pass' : 'fail'), points, `${rules.points.underPhon.pass} phon under`, t.pointsPhon === null ? 'nobody is paid' : `the points are ${t.pointsPhon} phon, ${points} under the answer, and start ${t.pointsAtMs! - answerAt} ms after it`),
    say('ending', worse(least(t.end.share, rules.ending.share), least(t.end.rootDb, rules.ending.rootDb)), t.end.share, `${rules.ending.share.pass}`, `the last thing heard, up to ${Math.round(t.endAtMs)} ms, is ${t.end.notes}: ${Math.round(t.end.share * 100)}% of it is the C chord, its C ${-t.end.rootDb} dB under the strongest`),
    say('breath', most(t.breathMs, rules.breathMs), t.breathMs, `${rules.breathMs.pass} ms`, `${t.breathMs} ms of quiet between the countdown and the reveal`),
    say('quiet', most(t.quiet?.ms ?? 0, rules.quietMs), t.quiet?.ms ?? 0, `${rules.quietMs.pass} ms`, t.quiet ? `dead air for ${t.quiet.ms} ms from ${t.quiet.atMs} ms` : 'no dead air inside the reveal'),
    say('rushed', t.rushedMs === null ? 'pass' : least(t.rushedMs, rules.rushedMs), t.rushedMs ?? 0, `${rules.rushedMs.pass} ms`, t.rushedMs === null ? 'nothing leads up to the answer' : `the answer comes ${t.rushedMs} ms after the last step`),
    say('same-note', most(t.sameNote, rules.sameNote), t.sameNote, `${rules.sameNote.pass}`, `${t.sameNote} steps in a row on one note`),
    say('buried', t.buried.length ? 'fail' : 'pass', t.buried.length, '0', t.buried.length ? `never heard under the rest: ${t.buried.join(', ')}` : 'every sound is heard'),
    say('peak', most(t.peakDb, rules.peakDb), t.peakDb, `${rules.peakDb.pass} dBFS`, `the sum peaks at ${t.peakDb} dBFS`),
  ]
  return story.tuneless ? all.filter((r) => !TUNED.has(r.id)) : all
}
