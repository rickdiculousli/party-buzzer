import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CORE_CATALOG } from '../../client/audio/catalog.ts'
import { barOf } from '../../client/music.ts'
import { POUR_CUES, semanticOf, type Cue, type ScheduledCue } from '../../shared/choreography.ts'
import type { WonBy } from '../../shared/protocol.ts'
import {
  MOMENT_RULES,
  RATE,
  SPEAKERS,
  chain,
  db10,
  db20,
  encodeWav,
  highpass4,
  judgeMoment,
  layersOf,
  load,
  masking,
  midiOf,
  mixStems,
  phonOfSone,
  readMoment,
  realFft,
  renderBedStereo,
  renderStereo,
  resample,
  round,
  shortTerm,
  spreadOf,
  startsOf,
  type MomentRules,
  type Pcm,
  type Result,
  type Status,
  type Stem,
  type Stereo,
} from './dsp.ts'

type Limit = { pass: number; warn: number }

export type StoryRules = {
  quietPhon: number
  home: { windowMs: number; share: Limit; rootDb: Limit }
  landed: { offMs: Limit }
  early: { share: number; rootDb: number }
  loudest: { underPhon: Limit }
  jumpPhon: Limit
  points: { underPhon: Limit; afterMs: number }
  ending: { share: Limit; rootDb: Limit }
  breathMs: Limit
  quietMs: Limit
  rushedMs: Limit
  sameNote: Limit
  clearMs: number
  settleMs: number
  hold: { ms: Limit; leastMs: number; ringMs: number; underPhon: Limit; pointsUnderPhon: Limit }
  open: { rootDb: Limit }
  buriedDb: number
  peakDb: Limit
}

export const STORY_RULES: StoryRules = {
  quietPhon: 45,
  home: { windowMs: 600, share: { pass: 0.9, warn: 0.8 }, rootDb: { pass: -6, warn: -10 } },
  landed: { offMs: { pass: 120, warn: 200 } },
  early: { share: 0.8, rootDb: -3 },
  loudest: { underPhon: { pass: 0, warn: -2 } },
  jumpPhon: { pass: 10, warn: 14 },
  points: { underPhon: { pass: 8, warn: 5 }, afterMs: 50 },
  ending: { share: { pass: 0.75, warn: 0.65 }, rootDb: { pass: -6, warn: -10 } },
  breathMs: { pass: 1500, warn: 1800 },
  quietMs: { pass: 700, warn: 1000 },
  rushedMs: { pass: 300, warn: 250 },
  sameNote: { pass: 2, warn: 2 },
  clearMs: 80,
  settleMs: 700,
  hold: {
    leastMs: 1000,
    ms: { pass: 3200, warn: 3500 },
    ringMs: 600,
    underPhon: { pass: -5, warn: -7 },
    pointsUnderPhon: { pass: -2, warn: -4 },
  },
  open: { rootDb: { pass: -6, warn: -3 } },
  buriedDb: -6,
  peakDb: { pass: -2, warn: 0 },
}

export type Check =
  | 'home'
  | 'landed'
  | 'early'
  | 'loudest'
  | 'jump'
  | 'points'
  | 'paid'
  | 'ending'
  | 'breath'
  | 'quiet'
  | 'hold'
  | 'rushed'
  | 'same-note'
  | 'key'
  | 'crowd'
  | 'smear'
  | 'buried'
  | 'peak'
  | 'fits'

export type Story = {
  about: string
  cues: ScheduledCue[]
  bed?: [fromMs: number, toMs: number]
  answerAt: number
  doneAt: number
  lands?: Cue
  tuneless?: true
  wonBy?: WonBy
  played?: number
  holds?: [fromMs: number, toMs: number][]
  counts?: true
  open?: true
}

const STEP_MS = 10
const isCountdown = (cue: Cue) => semanticOf(cue) === 'countdown'
const isPour = (cue: Cue) => semanticOf(cue) === 'points'
const isFall = (cue: Cue) => {
  const s = semanticOf(cue)
  return s === 'loss' || s === 'home-loss'
}
const isLost = (cue: Cue) => isFall(cue) || semanticOf(cue) === 'home-bare'
const isFoleyTier = (cue: Cue) => {
  const spec = CORE_CATALOG.get(cue)?.spec
  return !!spec && 'tier' in spec.level && spec.level.tier === 'foley'
}

const HOME = [0, 4, 7]
const TUNED = new Set(['home', 'landed', 'early', 'loudest', 'jump', 'ending', 'same-note', 'key', 'smear'])
const IN_KEY = [0, 2, 4, 5, 7, 9, 11]
const PITCHED = 0.4
const NOTE_MS = 300
const NOTE_WITHIN_MS = 900
const HEARD_AS_ONE_MS = 40
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

const rendered = new Map<string, Stereo>()
export function renderCue(cue: Cue, rate = 1): Stereo {
  const key = `${cue}@${rate}`
  const known = rendered.get(key)
  if (known) return known
  const entry = CORE_CATALOG.get(cue)
  if (!entry) throw new Error(`unknown cue "${cue}"`)
  const made = resample(renderStereo(entry.recipe), rate)
  rendered.set(key, made)
  return made
}

const turned = new Map<string, Stereo>()
function playedAt(c: ScheduledCue): Stereo {
  const gain = c.gain ?? 1
  const whole = renderCue(c.cue, c.rateScale)
  const key = `${c.cue}@${c.rateScale ?? 1}@${gain}`
  if (!turned.has(key)) {
    turned.set(
      key,
      gain === 1 ? whole : { left: whole.left.map((v) => v * gain), right: whole.right.map((v) => v * gain) },
    )
  }
  return turned.get(key)!
}

const beds = new Map<number, Stereo>()
const bedFor = (seconds: number): Stereo => {
  const bars = Math.ceil(seconds / barOf('tension')) + 1
  if (!beds.has(bars)) beds.set(bars, renderBedStereo('tension', 1, bars))
  return beds.get(bars)!
}

type Laid = ScheduledCue & { atMs: number }
export type Mix = Stereo & { fromMs: number }

function lay(laid: Laid[], bed: Story['bed'], fromMs: number, toMs: number): Mix {
  const n = Math.ceil(((toMs - fromMs) / 1000) * RATE)
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  const put = (s: Stereo, atMs: number, gain: number, most = Infinity) => {
    const o = Math.round(((atMs - fromMs) / 1000) * RATE)
    for (let i = Math.max(0, -o); i < Math.min(s.left.length, most) && o + i < n; i++) {
      left[o + i]! += s.left[i]! * gain
      right[o + i]! += s.right[i]! * gain
    }
  }
  for (const c of laid) put(renderCue(c.cue, c.rateScale), c.atMs, c.gain ?? 1)
  if (bed) put(bedFor((bed[1] - bed[0]) / 1000), bed[0], 1, Math.round(((bed[1] - bed[0]) / 1000) * RATE))
  return { left, right, fromMs }
}

const lastNotes = new Map<string, number>()
function lastNoteOf(c: ScheduledCue): number {
  const key = `${c.cue}@${c.rateScale ?? 1}`
  const known = lastNotes.get(key)
  if (known !== undefined) return known
  const at = startsOf({ rate: RATE, ...renderCue(c.cue, c.rateScale) }).at(-1) ?? 0
  lastNotes.set(key, at)
  return at
}

export const mixOf = (story: Story, fromMs: number, toMs: number): Mix =>
  lay(
    story.cues.map((c) => ({ ...c, atMs: c.offsetMs ?? 0 })),
    story.bed,
    fromMs,
    toMs,
  )

const spliced = (recorded: Mix | undefined, made: Mix, atMs: number): Mix => {
  if (!recorded) return made
  const at = Math.round(((atMs - made.fromMs) / 1000) * RATE)
  const joinCh = (a: Float32Array, b: Float32Array) => b.map((v, i) => (i < at ? (a[i] ?? 0) : v))
  return { ...made, left: joinCh(recorded.left, made.left), right: joinCh(recorded.right, made.right) }
}

const onTv = ({ left, right }: Stereo): Float32Array =>
  chain(
    left.map((v, i) => (v + right[i]!) / 2),
    highpass4(RATE, SPEAKERS.tv.from),
  )

type Chord = { share: number; rootDb: number; notes: string; top: number; topShare: number; root: number }
const rootOf = (power: number[]) => {
  const stacked = power.map((p, pc) => p + 0.8 * power[(pc + 7) % 12]! + 0.5 * power[(pc + 4) % 12]!)
  return stacked.indexOf(Math.max(...stacked))
}

function chordOf(x: Float32Array, from: number, count: number, lowHz = 125): Chord {
  const size = 1 << 16
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const power = new Array<number>(12).fill(0)
  for (let i = 0; i < Math.min(count, size); i++) {
    re[i] = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count))
  }
  realFft(re, im)
  const best = new Map<number, number>()
  for (let k = Math.ceil((lowHz * size) / RATE); k < (2100 * size) / RATE; k++) {
    const note = midiOf((k * RATE) / size)
    const near = Math.round(note)
    if (Math.abs(note - near) < 0.35) best.set(near, Math.max(best.get(near) ?? 0, re[k]! ** 2 + im[k]! ** 2))
  }
  for (const [note, p] of best) power[note % 12]! += p
  const top = Math.max(...power)
  const sum = power.reduce((a, b) => a + b, 0)
  const order = power.map((p, pc) => ({ pc, db: db10(p / (top || 1)) })).sort((a, b) => b.db - a.db)
  return {
    share: sum ? round(HOME.reduce((s, pc) => s + power[pc]!, 0) / sum) : 0,
    rootDb: round(db10(power[0]! / (top || 1)), 1),
    notes: order
      .filter((o) => o.db > -12)
      .slice(0, 4)
      .map((o) => NAMES[o.pc])
      .join(' '),
    top: order[0]!.pc,
    topShare: sum ? round(top / sum) : 0,
    root: rootOf(power),
  }
}

const RISE = { size: 8192, hopMs: 20, beforeMs: 400, afterMs: 900, under: 16 }
const binsOf = (pcs: number[]) =>
  Array.from({ length: RISE.size / 2 }, (_, k) => k).filter((k) => {
    const hz = (k * RATE) / RISE.size
    const note = midiOf(Math.max(1, hz))
    return hz >= 125 && hz < 1100 && Math.abs(note - Math.round(note)) < 0.35 && pcs.includes(Math.round(note) % 12)
  })
const rootBins = binsOf([0])
const overBins = binsOf([4, 7])

function homeRisesAt(x: Float32Array, fromMs: number, answerAt: number): number {
  const { size, hopMs } = RISE
  const lo = answerAt - RISE.beforeMs
  const power: number[] = []
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let t = lo; t <= answerAt + RISE.afterMs; t += hopMs) {
    const at = Math.round(((t - fromMs) / 1000) * RATE) - size / 2
    for (let i = 0; i < size; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
    realFft(re, im)
    const of = (bins: number[]) => bins.reduce((sum, k) => sum + re[k]! ** 2 + im[k]! ** 2, 0)
    power.push(Math.min(of(rootBins), of(overBins)))
  }
  const top = Math.max(...power)
  const rises = power.flatMap((p, i) => (p >= top / RISE.under && (i === 0 || power[i - 1]! < top / RISE.under) ? [lo + i * hopMs] : []))
  return rises.length
    ? rises.reduce((a, b) => (Math.abs(b - answerAt) < Math.abs(a - answerAt) ? b : a))
    : Infinity
}

type CueNote = Chord & { pitch: number }
const cueNotes = new Map<string, CueNote>()
function cueNoteOf(c: ScheduledCue): CueNote {
  const key = `${c.cue}@${c.rateScale ?? 1}`
  const known = cueNotes.get(key)
  if (known) return known
  const x = onTv(renderCue(c.cue, c.rateScale))
  const span = (NOTE_MS / 1000) * RATE
  const hop = RATE / 20
  const last = Math.max(0, Math.min((NOTE_WITHIN_MS / 1000) * RATE, x.length - span))
  let from = 0
  let top = -1
  for (let at = 0; at <= last; at += hop) {
    const power = x.subarray(at, at + span).reduce((sum, v) => sum + v * v, 0)
    if (power > top * 1.05) [from, top] = [at, power]
  }
  const { left, right } = renderCue(c.cue, c.rateScale)
  const note = {
    ...chordOf(x, from, span),
    pitch: chordOf(
      left.map((v, i) => v + right[i]!),
      from,
      span,
      40,
    ).root,
  }
  cueNotes.set(key, note)
  return note
}

const family = (cue: Cue) => (isPour(cue) ? 'points' : cue.replace(/-\d+$/, ''))

export type Told = {
  home: Chord
  homeAtMs: number
  homePhon: number
  stepPhon: number
  faintPhon: number | null
  clearMs: number | null
  uncounted: number
  startsAtMs: number
  settledMs: number | null
  offKey: string[]
  crowdMs: number
  crowd: string[]
  smears: string[]
  afterPhon: number
  pointsPhon: number | null
  pointsAtMs: number | null
  end: Chord
  endAtMs: number
  breathMs: number
  quiet: { atMs: number; ms: number } | null
  holds: { ms: number; brokenBy: string | null }[]
  rushedMs: number | null
  sameNote: number
  early: { cue: Cue; atMs: number; notes: string }[]
  buried: string[]
  peakDb: number
  levels: { atMs: number; phon: number }[]
}

export function readStory(
  story: Story,
  recorded?: Mix,
  rules: StoryRules = STORY_RULES,
  mixRules: MomentRules = MOMENT_RULES,
): Told {
  const laid = story.cues.map((c): Laid => ({ ...c, atMs: c.offsetMs ?? 0 })).sort((a, b) => a.atMs - b.atMs)
  const fromMs = recorded?.fromMs ?? Math.min(story.bed?.[0] ?? 0, laid[0]?.atMs ?? 0, 0) - 200
  const toMs = recorded
    ? fromMs + (recorded.left.length / RATE) * 1000
    : Math.max(story.doneAt, ...laid.map((c) => c.atMs + (renderCue(c.cue, c.rateScale).left.length / RATE) * 1000)) + 400
  const mixed = lay(laid, story.bed, fromMs, toMs)
  const whole = recorded ?? mixed
  const tale = laid.filter((c) => !isPour(c.cue))
  const pours = laid.filter((c) => isPour(c.cue))
  const unpaid = pours.length && !story.counts ? spliced(recorded, lay(tale, story.bed, fromMs, toMs), pours[0]!.atMs) : whole
  const phons = (m: Stereo) => {
    const s = shortTerm(m.left, m.right, RATE)
    return (a: number, b: number) => {
      const at = (ms: number) => Math.max(0, Math.round((ms - fromMs + s.leadMs) / s.hopMs))
      return Math.max(0, ...Array.from(s.sone.slice(at(a), Math.max(at(a) + 1, at(b))), (v) => phonOfSone(v, RATE)))
    }
  }
  const loud = phons(whole)
  const told = unpaid === whole ? loud : phons(unpaid)
  const tv = onTv(unpaid)
  const frame = (ms: number) => Math.round(((ms - fromMs) / 1000) * RATE)
  const chord = (ms: number, forMs: number) => chordOf(tv, frame(ms), Math.round((forMs / 1000) * RATE))
  const { answerAt } = story
  const { windowMs } = rules.home

  const leads = tale.filter((c) => !isCountdown(c.cue) && c.atMs >= 0 && c.atMs < answerAt - 50)
  const home = tale.findLast((c) => c.cue === story.lands && c.atMs <= answerAt + 50)
  const steps = leads.filter((c) => c !== home)
  const tops = steps
    .filter((c) => !isFoleyTier(c.cue))
    .map((c) => ({ c, chord: cueNoteOf(c) }))
    .filter(({ chord: n }) => n.topShare >= PITCHED || n.share >= rules.early.share)
  let sameNote = tops.length ? 1 : 0
  let run = 1
  for (let i = 1; i < tops.length; i++) {
    if (tops[i]!.c.atMs - tops[i - 1]!.c.atMs < HEARD_AS_ONE_MS) continue
    run = tops[i]!.chord.pitch === tops[i - 1]!.chord.pitch ? run + 1 : 1
    sameNote = Math.max(sameNote, run)
  }

  const encores = tale
    .filter((c) => c.atMs > answerAt + 50 && !isCountdown(c.cue) && !isFall(c.cue) && !isFoleyTier(c.cue))
    .map((c) => ({ c, chord: cueNoteOf(c) }))
    .filter(({ chord: n }) => n.topShare >= PITCHED || n.share >= rules.early.share)
  const zeroAt = Math.max(...laid.filter((c) => isCountdown(c.cue)).map((c) => c.atMs))
  const firstAt =
    laid.find((c) => c.atMs >= zeroAt && !isCountdown(c.cue) && semanticOf(c.cue) !== 'ambient')?.atMs ?? answerAt

  const lastMs = Math.max(...tale.map((c) => c.atMs), answerAt)
  let endAtMs = toMs - 200
  while (endAtMs > lastMs && told(endAtMs, endAtMs + STEP_MS) < rules.quietPhon) endAtMs -= STEP_MS

  const gaps: { atMs: number; ms: number }[] = []
  const opens = laid.find((c) => c.atMs >= 0 && !isCountdown(c.cue))?.atMs ?? answerAt
  const stop = Math.max(story.doneAt, answerAt)
  let hush = 0
  for (let t = fromMs + 300; t <= stop; t += STEP_MS) {
    if (t < stop && loud(t, t + STEP_MS) < rules.quietPhon) hush += STEP_MS
    else {
      if (hush) gaps.push({ atMs: t - hush, ms: hush })
      hush = 0
    }
  }
  const unheld = (g: { atMs: number; ms: number }) =>
    (story.holds ?? [])
      .reduce(
        (parts, [from, to]) =>
          parts.flatMap(([a, b]): [number, number][] => [
            [a, Math.min(b, from)],
            [Math.max(a, to), b],
          ]).filter(([a, b]) => b > a),
        [[g.atMs, g.atMs + g.ms]] as [number, number][],
      )
      .map(([a, b]) => ({ atMs: a, ms: b - a }))
  const breath = gaps.filter((g) => g.atMs < opens + STEP_MS)
  const later = gaps.filter((g) => g.atMs >= opens + STEP_MS).flatMap(unheld)
  const holds = (story.holds ?? []).map(([from, to]) => {
    const inside = laid.find((c) => c.atMs > from && c.atMs < to - rules.landed.offMs.pass)
    const brokenBy = inside
      ? `${inside.cue} plays in it`
      : loud(from + rules.hold.ringMs, to - rules.landed.offMs.pass) >= rules.quietPhon
        ? 'something still sounds in it'
        : loud(to, to + rules.landed.offMs.warn) < rules.quietPhon
          ? 'nothing lands at the end of it'
          : null
    return { ms: Math.round(to - from), brokenBy }
  })
  const stepOf = (c: Laid) => tale.find((s) => semanticOf(s.cue) === 'step' && Math.abs(s.atMs - c.atMs) < HEARD_AS_ONE_MS)

  const parts = [
    ...tale.filter((c) => !isCountdown(c.cue)).map((c) => ({ name: c.cue as string, atMs: c.atMs, cues: [c] })),
    ...(pours.length ? [{ name: 'the points', atMs: pours[0]!.atMs, cues: pours }] : []),
  ]
  const buried = parts.flatMap(({ name, atMs, cues }) => {
    const lengthMs = Math.max(...cues.map((c) => c.atMs - atMs + (renderCue(c.cue, c.rateScale).left.length / RATE) * 1000))
    const mine = lay(cues, undefined, atMs, atMs + lengthMs)
    const at = frame(atMs)
    const rest = {
      rate: RATE,
      left: mine.left.map((v, i) => (mixed.left[at + i] ?? 0) - v),
      right: mine.right.map((v, i) => (mixed.right[at + i] ?? 0) - v),
    }
    const over = masking({ rate: RATE, left: mine.left, right: mine.right }, rest, 0, true).realDb
    return over < rules.buriedDb ? [`${name} at ${Math.round(atMs)} ms, ${-over} dB under`] : []
  })
  const stems = laid
    .filter((c) => !isCountdown(c.cue))
    .map(
      (c): Stem => ({
        sound: family((story.counts && isPour(c.cue) && stepOf(c)?.cue) || c.cue),
        atMs: c.atMs,
        leadMs: 0,
        pcm: { rate: RATE, ...playedAt(c) },
      }),
    )
  const layers = layersOf(mixRules, stems)

  return {
    home: chord(answerAt, windowMs),
    homeAtMs: homeRisesAt(tv, fromMs, answerAt),
    homePhon: round(told(answerAt - 20, answerAt + 450), 1),
    stepPhon: round(leads.length ? told(leads[0]!.atMs, answerAt - 60) : 0, 1),
    faintPhon: steps.length ? round(Math.min(...steps.map((c) => told(c.atMs, c.atMs + 300))), 1) : null,
    clearMs: pours.length
      ? Math.round(
          Math.min(
            ...tale.filter((c) => c.atMs >= answerAt - 50).map((c) => pours[0]!.atMs - c.atMs - (story.tuneless ? 0 : lastNoteOf(c))),
            Infinity,
          ),
        )
      : null,
    uncounted: pours.filter((c) => !stepOf(c)).length,
    startsAtMs: tale
      .map((c) => c.atMs + (startsOf({ rate: RATE, ...renderCue(c.cue, c.rateScale) })[0] ?? Infinity))
      .reduce((at, ms) => (Math.abs(ms - answerAt) < Math.abs(at - answerAt) ? ms : at), Infinity),
    settledMs: Number.isFinite(zeroAt) ? Math.round(firstAt - zeroAt) : null,
    offKey: [...tops, ...encores].filter(({ chord: n }) => !IN_KEY.includes(n.pitch)).map(({ c, chord: n }) => `${c.cue} (${NAMES[n.pitch]})`),
    crowdMs: layers.crowdMs,
    crowd: layers.most.front,
    smears: layers.smears.filter((s) => !s.who.includes('points')).map((s) => `${s.who.join(' then ')} (${s.apartMs} ms, at ${s.atMs})`),
    afterPhon: round(told(answerAt + windowMs, toMs - 100), 1),
    pointsPhon: pours.length ? round(phons(lay(pours, undefined, fromMs, toMs))(fromMs, toMs), 1) : null,
    pointsAtMs: pours[0]?.atMs ?? null,
    end: chord(Math.max(lastMs, endAtMs - 600), 600),
    endAtMs,
    breathMs: Math.max(0, ...breath.map((g) => g.ms)),
    quiet: later.reduce<{ atMs: number; ms: number } | null>((a, g) => (!a || g.ms > a.ms ? g : a), null),
    holds,
    rushedMs: steps.length ? answerAt - steps.at(-1)!.atMs : null,
    sameNote,
    early: tops
      .filter(({ chord: h }) => h.share >= rules.early.share && h.rootDb >= rules.early.rootDb && /^(?=.*\bC\b)(?=.*\b[EG]\b)/.test(h.notes))
      .map(({ c, chord: h }) => ({ cue: c.cue, atMs: c.atMs, notes: h.notes })),
    buried,
    peakDb: round(
      db20([whole.left, whole.right].reduce((top, x) => x.reduce((a, v) => Math.max(a, Math.abs(v)), top), 0)),
      1,
    ),
    levels: Array.from({ length: Math.ceil((toMs - fromMs) / 100) }, (_, i) => ({
      atMs: fromMs + i * 100,
      phon: round(loud(fromMs + i * 100, fromMs + (i + 1) * 100), 0),
    })),
  }
}

const most = (v: number, l: Limit): Status => (v <= l.pass ? 'pass' : v <= l.warn ? 'warn' : 'fail')
const least = (v: number, l: Limit): Status => (v >= l.pass ? 'pass' : v >= l.warn ? 'warn' : 'fail')
const worse = (a: Status, b: Status): Status => (a === 'fail' || b === 'fail' ? 'fail' : a === 'warn' || b === 'warn' ? 'warn' : 'pass')

export function misfit({ wonBy, tuneless, played = 0, cues }: Story): string | null {
  if (!wonBy || tuneless) return null
  const paid = cues.some((c) => isPour(c.cue))
  const lost = cues.find((c) => isLost(c.cue))?.cue
  const fall = cues.find((c) => isFall(c.cue))?.cue
  const stumble = cues.find((c) => semanticOf(c.cue) === 'stumble')?.cue
  const encore = cues.find((c) => semanticOf(c.cue) === 'encore')?.cue
  const homeWins = cues.filter((c) => semanticOf(c.cue) === 'home-won')
  const won = encore ?? homeWins[0]?.cue
  if (!paid && won) return `${won} celebrates and nobody scored`
  if (paid && lost) return `${lost} plays though players scored`
  if (wonBy === 'race') {
    return fall || encore || homeWins.length > 1
      ? `${fall ?? encore ?? homeWins[1]?.cue} plays after a race: the award is the whole win, and an answer nobody got only needs home`
      : null
  }
  if (wonBy === 'contest' && played) {
    const bad = lost ?? stumble
    return bad ? `${bad} says nobody got it, but this is a contest: whoever did best won` : won ? null : 'whoever did best won, and no sound says so'
  }
  return !paid && !fall ? 'nobody scored and nothing says so' : null
}

export function judgeStory(
  story: Story,
  t: Told = readStory(story),
  rules: StoryRules = STORY_RULES,
  mixRules: MomentRules = MOMENT_RULES,
): Result[] {
  const say = (id: Check, status: Status, value: number, target: string, text: string): Result => ({
    id,
    status,
    value,
    target,
    weight: 1,
    text: `${id}: ${text}`,
  })
  const { answerAt } = story
  const off = (story.open ? t.startsAtMs : t.homeAtMs) - answerAt
  const outOfSilence = !!story.holds?.some(([, to]) => Math.abs(to - answerAt) <= rules.landed.offMs.warn)
  const underPhon = outOfSilence ? rules.hold.underPhon : rules.loudest.underPhon
  const pointsUnder = outOfSilence ? rules.hold.pointsUnderPhon : rules.points.underPhon
  const stays = (c: Chord): Status =>
    c.notes.split(' ').every((n) => IN_KEY.includes(NAMES.indexOf(n))) ? most(c.rootDb, rules.open.rootDb) : 'fail'
  const openly = (c: Chord) => `${c.notes}, its C ${-c.rootDb} dB under the strongest: nothing is settled, so it may not rest on C`
  const under = round(t.homePhon - Math.max(t.stepPhon, t.afterPhon), 1)
  const points = t.pointsPhon === null ? 99 : round(t.homePhon - t.pointsPhon, 1)
  const wrong = misfit(story)
  const spoken = story.wonBy === 'race' && story.lands === 'award'
  const all = [
    say('fits', wrong ? 'fail' : 'pass', wrong ? 1 : 0, '0', wrong ?? 'the ending suits how the question is won'),
    story.open
      ? say('home', stays(t.home), t.home.rootDb, `under ${rules.open.rootDb.pass} dB`, `the call sounds ${openly(t.home)}`)
      : say(
          'home',
          worse(least(t.home.share, rules.home.share), least(t.home.rootDb, rules.home.rootDb)),
          t.home.share,
          `${rules.home.share.pass}`,
          `as the answer shows a TV plays ${t.home.notes}: ${Math.round(t.home.share * 100)}% of it is the C chord and its C sits ${-t.home.rootDb} dB under the strongest note`,
        ),
    say(
      'landed',
      most(Math.abs(off), rules.landed.offMs),
      off,
      `within ${rules.landed.offMs.pass} ms`,
      `${story.open ? 'the call' : 'home'} sounds ${Math.abs(off)} ms ${off < 0 ? 'before' : 'after'} the answer shows`,
    ),
    say(
      'early',
      t.early.length ? 'fail' : 'pass',
      t.early.length,
      '0',
      t.early.length ? `sounds home before the answer: ${t.early.map((e) => `${e.cue} at ${e.atMs} ms (${e.notes})`).join(', ')}` : 'no step sounds home before the answer',
    ),
    say(
      'loudest',
      least(under, underPhon),
      under,
      `${underPhon.pass} phon`,
      `${outOfSilence ? 'out of a held silence, ' : ''}the answer is ${t.homePhon} phon, the steps before it ${t.stepPhon} and what follows ${t.afterPhon}`,
    ),
    say(
      'jump',
      t.faintPhon === null ? 'pass' : most(t.homePhon - t.faintPhon, rules.jumpPhon),
      t.faintPhon === null ? 0 : round(t.homePhon - t.faintPhon, 1),
      `within ${rules.jumpPhon.pass} phon`,
      t.faintPhon === null ? 'nothing leads up to the answer' : `the answer is ${round(t.homePhon - t.faintPhon, 1)} phon over the faintest step before it; ten is twice as loud`,
    ),
    say(
      'points',
      t.pointsPhon !== null && t.pointsPhon < rules.quietPhon ? 'fail' : least(points, pointsUnder),
      points,
      pointsUnder.pass < 0 ? `at most ${-pointsUnder.pass} phon over` : `${pointsUnder.pass} phon under`,
      t.pointsPhon === null ? 'nobody is paid' : `the points are ${t.pointsPhon} phon, ${points} under the answer`,
    ),
    story.counts
      ? say(
          'paid',
          t.uncounted ? 'fail' : 'pass',
          t.uncounted,
          '0',
          t.uncounted ? `${t.uncounted} pours have no step of the count to go with` : 'every pour goes with a step of the count, before the call',
        )
      : say(
          'paid',
          t.pointsAtMs === null || (t.pointsAtMs >= t.homeAtMs + rules.points.afterMs && t.clearMs! >= rules.clearMs) ? 'pass' : 'fail',
          t.pointsAtMs === null ? 0 : t.pointsAtMs - t.homeAtMs,
          `${rules.points.afterMs} ms after home, ${rules.clearMs} from any other note`,
          t.pointsAtMs === null ? 'nobody is paid' : `the points start ${Math.round(t.pointsAtMs - t.homeAtMs)} ms after home and ${t.clearMs} from the last note before them`,
        ),
    story.open
      ? say('ending', stays(t.end), t.end.rootDb, `under ${rules.open.rootDb.pass} dB`, `the last thing heard, up to ${Math.round(t.endAtMs)} ms, is ${openly(t.end)}`)
      : say(
          'ending',
          worse(least(t.end.share, rules.ending.share), least(t.end.rootDb, rules.ending.rootDb)),
          t.end.share,
          `${rules.ending.share.pass}`,
          `the last thing heard, up to ${Math.round(t.endAtMs)} ms, is ${t.end.notes}: ${Math.round(t.end.share * 100)}% of it is the C chord, its C ${-t.end.rootDb} dB under the strongest`,
        ),
    spoken
      ? say('breath', 'pass', 0, 'none', 'a player answers aloud, and the verdict follows them')
      : say(
          'breath',
          t.settledMs !== null && t.settledMs < rules.settleMs ? 'fail' : most(t.breathMs, rules.breathMs),
          t.breathMs,
          `${rules.breathMs.pass} ms`,
          `${t.settledMs === null ? 'no countdown leads in' : `the reveal starts ${t.settledMs} ms after the countdown`}, with ${t.breathMs} ms of quiet`,
        ),
    say(
      'quiet',
      most(t.quiet?.ms ?? 0, rules.quietMs),
      t.quiet?.ms ?? 0,
      `${rules.quietMs.pass} ms`,
      t.quiet ? `the longest quiet that is no hold is ${t.quiet.ms} ms, from ${Math.round(t.quiet.atMs)} ms` : 'no quiet inside the reveal but its holds',
    ),
    ...t.holds.map((h) =>
      say(
        'hold',
        h.brokenBy || h.ms < rules.hold.leastMs ? 'fail' : most(h.ms, rules.hold.ms),
        h.ms,
        `${rules.hold.leastMs} to ${rules.hold.ms.pass} ms`,
        h.brokenBy ? `the held silence is broken: ${h.brokenBy}` : `silence is held for ${h.ms} ms, then broken by a sound`,
      ),
    ),
    say(
      'rushed',
      t.rushedMs === null ? 'pass' : least(t.rushedMs, rules.rushedMs),
      t.rushedMs ?? 0,
      `${rules.rushedMs.pass} ms`,
      t.rushedMs === null ? 'nothing leads up to the answer' : `the answer comes ${t.rushedMs} ms after the last step`,
    ),
    say('same-note', most(t.sameNote, rules.sameNote), t.sameNote, `${rules.sameNote.pass}`, `${t.sameNote} steps in a row on one note`),
    say(
      'key',
      t.offKey.length ? 'fail' : 'pass',
      t.offKey.length,
      '0',
      t.offKey.length ? `out of the key of C: ${t.offKey.join(', ')}` : 'every step and encore is in key',
    ),
    say(
      'crowd',
      most(t.crowdMs, mixRules.crowd.ms),
      t.crowdMs,
      `${mixRules.crowd.ms.pass} ms`,
      `more than ${mixRules.crowd.voices} different sounds in front for ${t.crowdMs} ms${t.crowdMs ? `: ${t.crowd.join(', ')}` : ''}`,
    ),
    say(
      'smear',
      most(t.smears.length, mixRules.smear.count),
      t.smears.length,
      `${mixRules.smear.count.pass}`,
      `${t.smears.length} pairs of sounds start too far apart to fuse and too close to follow${t.smears.length ? `: ${t.smears.slice(0, 4).join('; ')}` : ''}`,
    ),
    say(
      'buried',
      t.buried.length ? 'fail' : 'pass',
      t.buried.length,
      '0',
      t.buried.length ? `never heard under the rest: ${t.buried.join(', ')}` : 'every sound is heard',
    ),
    say('peak', most(t.peakDb, rules.peakDb), t.peakDb, `${rules.peakDb.pass} dBFS`, `the sum peaks at ${t.peakDb} dBFS`),
  ]
  return story.tuneless ? all.filter((r) => !TUNED.has(r.id)) : all
}

export type MomentAction = {
  at: number
  cue?: Cue
  as?: Cue
  file?: string
  rateScale?: number
  gain?: number
  gainDb?: number
  cutAt?: number
}

const POUR_SET = new Set<string>(POUR_CUES)

export function evaluateMoment(actions: readonly MomentAction[]): { stems: Stem[]; whole: Pcm; results: Result[]; rows: { atMs: number; phon: number; front: string[] }[] } {
  const stems: Stem[] = actions.map((a) => {
    const gain = (a.gain ?? 1) * (a.gainDb !== undefined ? 10 ** (a.gainDb / 20) : 1)
    const raw: Pcm = a.file
      ? load(a.file)
      : { rate: RATE, ...renderCue(a.cue!, a.rateScale ?? 1) }
    const scaled: Pcm = gain === 1 ? raw : { rate: raw.rate, left: raw.left.map((v) => v * gain), right: raw.right.map((v) => v * gain) }
    const cutLen = a.cutAt !== undefined ? Math.max(0, Math.round((a.cutAt - a.at) * scaled.rate)) : scaled.left.length
    const pcm: Pcm =
      cutLen < scaled.left.length
        ? { rate: scaled.rate, left: scaled.left.subarray(0, cutLen), right: scaled.right.subarray(0, cutLen) }
        : scaled
    const label = a.as ?? a.cue ?? (a.file ? basename(a.file).replace(/\.[^.]+$/, '') : 'clip')
    return { sound: label, atMs: a.at * 1000, leadMs: 0, gain, pcm }
  })
  const endMs = Math.max(100, ...stems.map((s) => s.atMs + (s.pcm.left.length / s.pcm.rate) * 1000))
  const whole = mixStems(
    stems.map((s) => ({ pcm: s.pcm, atMs: s.atMs })),
    0,
    endMs,
    RATE,
  )
  const m = readMoment(MOMENT_RULES, stems, whole)
  const nonPour = stems.filter((s) => !POUR_SET.has(s.sound))
  const adjusted = { ...m, spread: spreadOf(MOMENT_RULES, nonPour) }
  return { stems, whole, results: judgeMoment(MOMENT_RULES, adjusted), rows: adjusted.rows }
}

async function runCli(): Promise<void> {
  const { MOMENTS, STORIES } = await import('./stories.ts')
  const argv = process.argv.slice(2)
  const cmd = argv[0] ?? 'story'
  const showRows = argv.includes('--rows')
  const targets = argv.slice(1).filter((a) => !a.startsWith('--'))

  if (cmd === 'list') {
    console.log('stories:')
    for (const [kind, ends] of Object.entries(STORIES)) {
      if (kind === 'reveal') continue
      console.log(`  ${kind}: ${Object.keys(ends).join(', ')}`)
    }
    console.log(`moments:\n  ${Object.keys(MOMENTS).join(', ')}`)
    return
  }

  if (cmd === 'moment') {
    const target = targets[0]
    if (!target) {
      console.error('usage: node tools/audio/story.ts moment <name|file.json> [--rows]')
      process.exit(1)
    }
    let actions: MomentAction[]
    let label = target
    if (existsSync(target)) {
      const parsed = JSON.parse(readFileSync(target, 'utf8')) as {
        about?: string
        actions?: MomentAction[]
        cues?: { at: number; cue: Cue; rateScale?: number; offsetMs?: number; gain?: number }[]
      }
      label = parsed.about ?? target
      actions = parsed.actions ?? (parsed.cues ?? []).map((c) => ({ at: c.at + (c.offsetMs ?? 0) / 1000, cue: c.cue, rateScale: c.rateScale, gain: c.gain }))
    } else if (MOMENTS[target]) {
      label = `${target}: ${MOMENTS[target]!.about}`
      actions = MOMENTS[target]!.actions
    } else {
      console.error(`unknown moment "${target}"; available: ${Object.keys(MOMENTS).join(', ')}`)
      process.exit(1)
    }
    const { whole, results, rows } = evaluateMoment(actions)
    const outDir = resolve(fileURLToPath(new URL('../..', import.meta.url)), '.qa/audio/moment')
    mkdirSync(outDir, { recursive: true })
    const slug = target.replace(/[^a-z0-9_-]+/gi, '-')
    writeFileSync(join(outDir, `${slug}.wav`), encodeWav(whole))
    const fails = results.filter((r) => r.status === 'fail')
    console.log(`${fails.length ? 'FAIL' : 'PASS'} ${label}`)
    for (const r of showRows ? results : results.filter((x) => x.status !== 'pass')) {
      console.log(`    ${r.status.toUpperCase().padEnd(4)} ${r.text}`)
    }
    if (showRows) {
      let prev = ''
      for (const row of rows) {
        const key = row.front.join(',')
        if (key !== prev) {
          console.log(`    ${String(row.atMs).padStart(5)} ms  ${String(row.phon).padStart(4)} phon  ${key || '-'}`)
          prev = key
        }
      }
    }
    if (fails.length) process.exit(1)
    return
  }

  let failed = 0
  for (const [kind, ends] of Object.entries(STORIES)) {
    if (kind === 'reveal') continue
    for (const [end, story] of Object.entries(ends)) {
      const full = `${kind}-${end}`
      if (targets.length && !targets.some((t) => t === kind || t === full)) continue
      const told = readStory(story)
      const results = judgeStory(story, told)
      const bad = results.filter((r) => r.status !== 'pass')
      const fails = bad.some((r) => r.status === 'fail')
      if (fails) failed++
      console.log(`${fails ? 'FAIL' : bad.length ? 'WARN' : 'PASS'} ${full}: ${story.about}`)
      for (const r of showRows ? results : bad) {
        console.log(`    ${r.status.toUpperCase().padEnd(4)} ${r.text}`)
      }
    }
  }
  if (failed) process.exit(1)
}

if (import.meta.main) await runCli()
