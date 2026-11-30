import { mulberry32 } from '../shared/random.ts'
import { CHARTS, slotOf, type Slot, type VoiceName } from './band/charts.ts'
import { render, schedule, type Recipe, type Send } from './synth.ts'

export type Bed = 'groove' | 'tension'
export type Part = 'keys' | 'tine' | 'mallet' | 'bass' | 'kick' | 'hat' | 'rim' | 'pulse' | 'tic' | 'riser'
export type Hit = { part: Part; layers: Recipe }
export type Note = Hit & { t: number }

export const BEDS = {
  groove: { bpm: 90, bars: 8, latch: 16, level: 0.191, early: 0 },
  tension: { bpm: 120, bars: 2, latch: 1, level: 0.324, early: 0.012 },
} as const

export const GROOVE = { bass: 0.2, drums: 0.5, full: 0.8 }
export const TENSION = { octave: 0.25, double: 0.75, riser: 0.9, dark: 1200, bright: 3600 }

const SWING = 0.2
const BELL = 0.85
const SOFTEN = 0.15
const SECTION = 0.585
const ROLL = 1
const TIMPANI = 0.3
const AHEAD = 0.15
const GRACE = 0.06
const EVERY_MS = 25
export const FADE = 0.9

export const sixteenthOf = (bed: Bed) => 15 / BEDS[bed].bpm

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
const ON_BEAT = BEDS.tension.early * 1000
const whole = (name: VoiceName, slot: Slot) => ({ ...slotOf(name, slot), attack: 2, level: 1, sustain: CHARTS[name].slotMs - 30, release: 20 })

const keys = (midi: number, gain: number, ms: number, pan: number): Hit => ({ part: 'keys', layers: [
  { ...(ms ? whole('groove-keys', midi) : { ...slotOf('groove-keys', midi), attack: 2, level: 1, sustain: 500, release: 300 }), gain, pan, room: 0.2 },
] })
const tine = (midi: number, gain: number): Hit => ({ part: 'tine', layers: [
  { source: 'sine', freq: hz(midi) * 4, attack: 1, decay: 220, level: 0.0052, release: 40, gain, pan: 0.5, hall: 0.25, fm: { ratio: 3.5, index: 0.8, decay: 120 } },
] })
const mallet = (midi: number, gain: number): Hit => {
  const pan = Math.max(-0.4, Math.min(0.4, (midi - 75) / 22))
  return { part: 'mallet', layers: [
    { ...whole('groove-hook', midi), gain, pan, room: 0.25 },
    { source: 'sine', freq: hz(midi), attack: 2, decay: 360, level: 0.0026, release: 60, gain: gain * BELL, pan, room: 0.25, fm: { ratio: 4, index: 1.1, decay: 55 } },
    { source: 'sine', freq: hz(midi) * 4, attack: 1, decay: 50, level: 0.012, release: 15, gain: gain * BELL * 0.22, pan },
  ] }
}
const bass = (midi: number, gain: number, ms: number): Hit => ({ part: 'bass', layers: [
  { ...slotOf('groove-bass', midi), attack: 2, level: 1, sustain: ms + 160, release: 80, gain },
] })
const kick = (gain: number): Hit => ({ part: 'kick', layers: [
  { ...whole('kit', 'kick'), gain },
] })
const hat = (gain: number, ms: number, pan: number, again: boolean): Hit => ({ part: 'hat', layers: [
  { ...whole('kit', `${ms > 40 ? 'hat-accent' : ms > 27 ? 'hat' : 'hat-ghost'}${again ? '-2' : ''}`), gain, pan, room: 0.1 },
] })
const rim = (gain: number, again: boolean): Hit => ({ part: 'rim', layers: [
  { ...whole('kit', again ? 'rim-2' : 'rim'), gain, pan: -0.3, room: 0.2 },
] })
const pulse = (midi: number, gain: number, cutoff: number, pan = 0, drum = 0): Hit => {
  const hard = Math.log(cutoff / TENSION.dark) / Math.log(TENSION.bright / TENSION.dark)
  const stage = { room: 0.25, filter: { type: 'lowpass' as const, freq: cutoff, q: 1 } }
  return { part: 'pulse', layers: [
    { ...whole('tension-brass', midi), ...stage, gain: pan ? gain : gain * (1 - SOFTEN * hard), pan },
    ...(pan || hard <= 0 ? [] : [{ ...whole('tension-section', midi), ...stage, gain: gain * hard * SECTION }]),
    ...(drum ? [{ ...whole('tension-timpani', midi - 12), delay: ON_BEAT, gain: drum, room: 0.15 }] : []),
  ] }
}
const tic = (gain: number, pan: number): Hit => ({ part: 'tic', layers: [
  { source: 'noise', delay: ON_BEAT, attack: 1, decay: 8.7, level: 0, release: 5, gain, pan, room: 0.12, filter: { type: 'bandpass', freq: 5000, q: 2 } },
] })
const CLIMB = [69, 72, 74, 76, 79, 81]
const riser = (r: number, gain: number, eighth: number): Hit => ({ part: 'riser', layers: [
  { ...whole('tension-brass', CLIMB[Math.min(5, Math.floor(r * 6 + 1e-9))]), gain: gain * (0.4 + 0.6 * r), room: 0.25 },
  { ...whole('tension-roll', `roll-${eighth % 8}`), gain: gain * ROLL * (0.5 + r), pan: 0.15, hall: 0.3 },
] })

const CHORDS = [
  { root: 48, into: 47, tones: [64, 71, 74] },
  { root: 45, into: 43, tones: [60, 67, 71] },
  { root: 50, into: 48, tones: [65, 72, 76] },
  { root: 43, into: 41, tones: [65, 69, 72] },
  { root: 48, into: 47, tones: [64, 71, 74] },
  { root: 45, into: 43, tones: [60, 67, 71] },
  { root: 41, into: 40, tones: [57, 64, 67] },
  { root: 43, into: 41, tones: [65, 69, 72] },
]

const PENTA = [67, 69, 72, 74, 76, 79, 81, 84]
const HOOK = [[0, 4], [3, 5], [6, 6], [8, 5], [11, 4], [14, 3]]
const CELLS = [[0, 3, 6, 10], [2, 6, 8, 11, 14], [0, 4, 7, 10, 12], [3, 6, 8, 14], [0, 2, 6, 11]]

const dice = (seed: number, bar: number, lane: number) => mulberry32(seed + bar * 7919 + lane * 104729)

function line(bar: number, seed: number): number[][] {
  if (bar % 4 === 0) return HOOK
  const r = dice(seed, bar, 1)
  const cell = CELLS[Math.floor(r() * CELLS.length)]
  let at = 2 + Math.floor(r() * 4)
  return cell.map((s) => {
    at = Math.min(PENTA.length - 1, Math.max(0, at + Math.floor(r() * 5) - 2))
    return [s, at]
  })
}

function groove(n: number, i: number, seed: number): Hit[] {
  const bar = Math.floor(n / 16), s = n % 16
  const chord = CHORDS[bar % 8], next = CHORDS[(bar + 1) % 8]
  const r = dice(seed, bar, 2)
  const push = r() < 0.6, extra = r(), ghosts = [r(), r(), r(), r()], fill = Math.floor(r() * 3)
  const full = i >= GROOVE.full, last = bar % 8 === 7
  const out: Hit[] = []

  if (s === 0) {
    chord.tones.forEach((t, k) => out.push(keys(t, 0.094, 1950, 0.4 * (k - 1))))
    out.push(tine(chord.tones[2], 0.1))
  }
  if (s === 10 && full && push) chord.tones.slice(1).forEach((t, k) => out.push(keys(t, 0.058, 0, 0.4 * k)))

  const keep = full ? (bar % 2 ? 2 : 1) : i >= GROOVE.drums ? 2 : 3
  if (full && last && s >= 12) out.push(mallet(PENTA[fill + s - 12], 0.081 + 0.012 * (s - 12)))
  else line(bar, seed).forEach(([at, p], k) => {
    if (at === s && k % keep === 0) out.push(mallet(PENTA[p], at === 0 ? 0.099 : 0.118))
  })

  if (i >= GROOVE.bass) {
    if (s === 0) out.push(bass(chord.root, 0.29, 600))
    if (s === 7) out.push(bass(chord.root, 0.24, 40))
    if (s === 8) out.push(bass(chord.root + (extra < 0.5 ? 7 : 0), 0.32, 200))
    if (s === 14) out.push(bass(next.into, 0.27, 60))
  }

  if (i >= GROOVE.drums) {
    if (s === 0 || s === 8) out.push(kick(0.185))
    if (full && ((s === 10 && extra < 0.5) || (s === 7 && extra >= 0.75) || (last && s === 14))) out.push(kick(0.185))
    if (s % 2 === 0) out.push(hat(s % 4 === 2 ? 0.24 : 0.135, s % 4 === 2 ? 45.6 : 31, s % 4 === 2 ? 0.35 : -0.25, s % 8 >= 4))
    if (s % 4 === 3 && (ghosts[(s - 3) / 4] < (full ? 0.75 : 0.5) || (full && last && s > 8))) out.push(hat(0.09, 23.7, 0.1, s % 8 >= 4))
    if (full && (s === 4 || s === 12)) out.push(rim(0.47, s === 12))
  }
  return out
}

const OSTINATO = [57, 57, 57, 57, 57, 57, 57, 57, 57, 57, 57, 57, 53, 53, 55, 55]

function tension(n: number, i: number): Hit[] {
  const s = n % 32
  const out: Hit[] = []
  if (s % 2 === 0) {
    const e = s / 2
    const accent = e % 4 === 0 ? 1 : e % 2 === 0 ? 0.8 : 0.62
    const cutoff = TENSION.dark * (TENSION.bright / TENSION.dark) ** i
    const swell = 0.7 + 0.2 * i * i
    out.push(pulse(OSTINATO[e], 0.36 * accent * swell, cutoff, 0, accent === 1 ? TIMPANI * swell : 0))
    if (i >= TENSION.octave && e % 2 === 1) out.push(pulse(OSTINATO[e] + 12, 0.22 * swell, cutoff, e % 4 === 1 ? -0.35 : 0.35))
    if (i > TENSION.riser) out.push(riser((i - TENSION.riser) / (1 - TENSION.riser), 0.125, e))
  }
  if (s % 8 === 4 || (i >= TENSION.double && s % 4 === 2)) out.push(tic(0.9, s % 8 === 4 ? 0.3 : -0.3))
  return out
}

export function sixteenth(bed: Bed, n: number, intensity: number, seed: number): Note[] {
  const i = Math.min(1, Math.max(0, intensity))
  const t = bed === 'groove' && n % 2 ? SWING * sixteenthOf(bed) : 0
  const level = BEDS[bed].level
  return (bed === 'groove' ? groove(n, i, seed) : tension(n, i)).map((h) => ({
    t,
    part: h.part,
    layers: h.layers.map((l) => ({ ...l, gain: (l.gain ?? 1) * level })),
  }))
}

export function bar(bed: Bed, index: number, intensity: number, seed: number): Note[] {
  const len = sixteenthOf(bed)
  return Array.from({ length: 16 }, (_, s) =>
    sixteenth(bed, index * 16 + s, intensity, seed).map((n) => ({ ...n, t: n.t + s * len })),
  ).flat()
}

export function flatten(bed: Bed, bars: number, intensity: number, seed: number): Recipe {
  const len = sixteenthOf(bed) * 16
  return Array.from({ length: bars }, (_, b) =>
    bar(bed, b, intensity, seed).flatMap((n) =>
      n.layers.map((l) => ({ ...l, delay: (l.delay ?? 0) + (b * len + n.t) * 1000 })),
    ),
  ).flat()
}

export function due(origin: number, len: number, next: number, now: number, ahead = AHEAD, grace = GRACE): { from: number; to: number } {
  const from = Math.max(next, Math.ceil((now - grace - origin) / len))
  return { from, to: Math.max(from, Math.floor((now + ahead - origin) / len) + 1) }
}

export function firstStep(bed: Bed, msToEnd: number): number {
  const cycle = BEDS[bed].bars * 16
  const steps = Math.round(Math.max(0, msToEnd) / (sixteenthOf(bed) * 1000))
  return (cycle - (steps % cycle)) % cycle
}

export type Ramp = { from: number; to: number; t0: number; t1: number }

export function rampAt(r: Ramp, t: number): number {
  if (t >= r.t1) return r.to
  return t <= r.t0 ? r.from : r.from + ((r.to - r.from) * (t - r.t0)) / (r.t1 - r.t0)
}

export function playBed(
  ac: AudioContext,
  out: AudioNode,
  bed: Bed,
  intensity: (t: number) => number,
  origin = ac.currentTime,
  fade = false,
  seed = Math.floor(Math.random() * 2 ** 31),
  send?: (kind: Send) => AudioNode,
  first = 0,
  buffers?: Map<string, AudioBuffer>,
): () => void {
  const len = sixteenthOf(bed)
  const { latch, early } = BEDS[bed]
  const amp = ac.createGain()
  if (fade) {
    amp.gain.value = 0
    amp.gain.setTargetAtTime(1, ac.currentTime, FADE / 3)
  }
  amp.connect(out)

  const faders: Partial<Record<Send, GainNode>> = {}
  const tap = send && ((kind: Send) => {
    if (!faders[kind]) {
      const g = ac.createGain()
      g.gain.value = amp.gain.value
      g.gain.setTargetAtTime(1, ac.currentTime, FADE / 3)
      g.connect(send(kind))
      faders[kind] = g
    }
    return faders[kind]
  })

  let next = 0, heard = 0, held = -1
  const tick = () => {
    const { from, to } = due(origin, len, next, ac.currentTime)
    for (let n = from; n < to; n++) {
      const t = origin + n * len
      const step = n + first
      if (Math.floor(step / latch) !== held) {
        held = Math.floor(step / latch)
        heard = intensity(t)
      }
      for (const note of sixteenth(bed, step, heard, seed)) render(ac, schedule(note.layers), Math.max(t + note.t - early, ac.currentTime), 1, buffers, amp, tap)
    }
    next = to
  }
  tick()
  const timer = setInterval(tick, EVERY_MS)

  return () => {
    clearInterval(timer)
    for (const g of [amp, ...Object.values(faders)]) {
      g.gain.cancelScheduledValues(ac.currentTime)
      g.gain.setTargetAtTime(0, ac.currentTime, FADE / 3)
      setTimeout(() => g.disconnect(), FADE * 3000)
    }
  }
}
