import { LOOPS, loopFile, type Loop, type Size } from './groove-loops.ts'
import { render, schedule, type Recipe, type Send } from './synth.ts'

export type Bed = 'groove' | 'tension'
export type Sequenced = 'tension'
export type Part = 'pulse' | 'tic' | 'riser'
export type Hit = { part: Part; layers: Recipe }
export type Note = Hit & { t: number }

export const BEDS = {
  groove: { bpm: 90, bars: 16, level: 0.8 },
  tension: { bpm: 120, bars: 2, level: 0.26 },
} as const

export const GROOVE = { bass: 0.2, drums: 0.5, full: 0.8 }
export const TENSION = { octave: 0.2, wide: 0.4, double: 0.6, riser: 0.8, dark: 600, bright: 3600, swellDb: [-7.5, -7.6, -7.7, -7.2, -6.3, -6.2] }

const AHEAD = 0.15
const GRACE = 0.06
const EVERY_MS = 25
const FADE = 0.9
export const SWITCH = 0.01
export const EARLY = 0.01

export const sixteenthOf = (bed: Bed) => 15 / BEDS[bed].bpm
export const barOf = (bed: Bed) => sixteenthOf(bed) * 16

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

const pulse = (midi: number, gain: number, cutoff: number, pan = 0): Hit => ({ part: 'pulse', layers: [
  { source: 'sawtooth', freq: hz(midi), attack: 4, decay: 120, level: 0.25, sustain: 60, release: pan ? 71 : 51.5, gain, pan, room: 0.15, ...(!pan && { drive: 1 }), filter: { type: 'lowpass', freq: cutoff, q: 3 } },
] })
const tic = (gain: number, pan: number): Hit => ({ part: 'tic', layers: [
  { source: 'noise', attack: 1, decay: 8.7, level: 0, release: 5, gain, pan, room: 0.12, filter: { type: 'bandpass', freq: 5000, q: 2 } },
] })
const CLIMB = [69, 72, 74, 76, 79, 81]
const riser = (r: number, gain: number, ms: number): Hit => ({ part: 'riser', layers: [
  { source: 'sine', freq: hz(CLIMB[Math.min(5, Math.floor(r * 6 + 1e-9))]), attack: 20, decay: ms / 2, level: 0.3, sustain: ms / 4, release: 53, gain: gain * (0.4 + 0.6 * r) },
  { source: 'noise', attack: ms / 2, decay: ms / 2, level: 0.0028, release: 20, gain: gain * (0.5 + r), pan: 0.6 * r - 0.3, hall: 0.3, filter: { type: 'bandpass', freq: 500 * 2 ** (3 * r), freqTo: 560 * 2 ** (3 * r), q: 2 } },
] })

const OSTINATO = [57, 57, 57, 57, 57, 57, 57, 57, 57, 57, 57, 57, 53, 53, 55, 55]

const joining = (i: number, at: number) => (i < at ? 0 : Math.min(1, 0.4 + (0.6 * (i - at)) / 0.2))

function swellAt(i: number): number {
  const steps = TENSION.swellDb.length - 1, k = Math.min(steps - 1, Math.floor(i * steps))
  return 10 ** ((TENSION.swellDb[k] + (TENSION.swellDb[k + 1] - TENSION.swellDb[k]) * (i * steps - k)) / 20)
}

function tension(n: number, i: number): Hit[] {
  const s = n % 32
  const out: Hit[] = []
  const swell = swellAt(i)
  const eighth = sixteenthOf('tension') * 2000
  if (s % 2 === 0) {
    const e = s / 2
    const accent = e % 4 === 0 ? 1 : e % 2 === 0 ? 0.8 : 0.62
    const cutoff = TENSION.dark * (TENSION.bright / TENSION.dark) ** i
    out.push(pulse(OSTINATO[e], 0.3 * accent * swell, cutoff))
    const octave = e % 4 === 3 ? joining(i, TENSION.octave) : e % 4 === 1 ? joining(i, TENSION.wide) : 0
    if (octave) out.push(pulse(OSTINATO[e] + 12, 0.16 * octave * swell, cutoff, e % 4 === 1 ? -0.35 : 0.35))
    if (i > TENSION.riser) out.push(riser((i - TENSION.riser) / (1 - TENSION.riser), 0.11 * swell, eighth))
  }
  const tick = s % 8 === 4 ? 1 : s % 4 === 2 ? joining(i, TENSION.double) : 0
  if (tick) out.push(tic(1.3 * tick * swell, s % 8 === 4 ? 0.3 : -0.3))
  return out
}

export function sixteenth(bed: Sequenced, n: number, intensity: number): Note[] {
  const i = Math.min(1, Math.max(0, intensity))
  const level = BEDS[bed].level
  return tension(n, i).map((h) => ({
    t: 0,
    part: h.part,
    layers: h.layers.map((l) => ({ ...l, gain: (l.gain ?? 1) * level })),
  }))
}

export function bar(bed: Sequenced, index: number, intensity: number): Note[] {
  const len = sixteenthOf(bed)
  return Array.from({ length: 16 }, (_, s) =>
    sixteenth(bed, index * 16 + s, intensity).map((n) => ({ ...n, t: n.t + s * len })),
  ).flat()
}

export function flatten(bed: Sequenced, bars: number, intensity: number): Recipe {
  const len = barOf(bed)
  return Array.from({ length: bars }, (_, b) =>
    bar(bed, b, intensity).flatMap((n) =>
      n.layers.map((l) => ({ ...l, delay: (l.delay ?? 0) + (b * len + n.t) * 1000 })),
    ),
  ).flat()
}

export function due(origin: number, len: number, next: number, now: number, ahead = AHEAD, grace = GRACE): { from: number; to: number } {
  const from = Math.max(next, Math.ceil((now - grace - origin) / len))
  return { from, to: Math.max(from, Math.floor((now + ahead - origin) / len) + 1) }
}

export function firstStep(bed: Sequenced, msToEnd: number): number {
  const cycle = BEDS[bed].bars * 16
  const steps = Math.round(Math.max(0, msToEnd) / (sixteenthOf(bed) * 1000))
  return (cycle - (steps % cycle)) % cycle
}

export type Ramp = { from: number; to: number; t0: number; t1: number }

export function rampAt(r: Ramp, t: number): number {
  if (t >= r.t1) return r.to
  return t <= r.t0 ? r.from : r.from + ((r.to - r.from) * (t - r.t0)) / (r.t1 - r.t0)
}

type Faders = { amp: GainNode; tap?: (kind: string) => AudioNode; stop: (fadeSec?: number) => void }

function faders(ac: AudioContext, out: AudioNode, fade: boolean, send?: (kind: string) => AudioNode, level = 1): Faders {
  const amp = ac.createGain()
  amp.gain.value = fade ? 0 : level
  if (fade) amp.gain.setTargetAtTime(level, ac.currentTime, FADE / 3)
  amp.connect(out)
  const sends: Record<string, GainNode> = {}
  const tap = send && ((kind: string) => {
    if (!sends[kind]) {
      const g = ac.createGain()
      g.gain.value = amp.gain.value
      g.gain.setTargetAtTime(level, ac.currentTime, FADE / 3)
      g.connect(send(kind))
      sends[kind] = g
    }
    return sends[kind]
  })
  const stop = (fadeSec = FADE) => {
    for (const g of [amp, ...Object.values(sends)]) {
      g.gain.cancelScheduledValues(ac.currentTime)
      g.gain.setTargetAtTime(0, ac.currentTime, fadeSec / 3)
      setTimeout(() => g.disconnect(), fadeSec * 3000)
    }
  }
  return { amp, tap, stop }
}

export function playBed(
  ac: AudioContext,
  out: AudioNode,
  bed: Sequenced,
  intensity: (t: number) => number,
  origin = ac.currentTime,
  fade = false,
  send?: (kind: string) => AudioNode,
  first = 0,
  buffers?: Map<string, AudioBuffer>,
): (slow?: boolean) => void {
  const len = sixteenthOf(bed)
  const { amp, tap, stop } = faders(ac, out, fade, send)
  let next = 0
  const tick = () => {
    const { from, to } = due(origin, len, next, ac.currentTime)
    for (let n = from; n < to; n++) {
      const t = origin + n * len
      for (const note of sixteenth(bed, n + first, intensity(t))) render(ac, schedule(note.layers), Math.max(t + note.t, ac.currentTime), 1, buffers, amp, tap)
    }
    next = to
  }
  tick()
  const timer = setInterval(tick, EVERY_MS)
  return (slow = false) => {
    clearInterval(timer)
    stop(slow ? 0.45 : FADE)
  }
}

export function sizeOf(intensity: number): Size {
  return intensity >= GROOVE.full ? 'full' : intensity >= GROOVE.drums ? 'drums' : intensity >= GROOVE.bass ? 'bass' : 'quiet'
}

export const GROOVE_FILES = LOOPS.map((l) => loopFile(l.name))

export const gameTap = (loop: Loop) => (loop.send ? loop.send.amount * (typeof loop.pan === 'number' ? Math.SQRT1_2 : 1) : 0)

export type Switch = { at: number; layer: string; on: boolean }

export function switches(origin: number, from: number, until: number, intensity: (t: number) => number, on: Record<string, boolean>): { switches: Switch[]; next: number } {
  const bar = barOf('groove'), out: Switch[] = []
  let b = from
  for (; origin + b * bar - EARLY - SWITCH <= until; b++) {
    const size = sizeOf(intensity(origin + b * bar))
    for (const loop of LOOPS) {
      const want = loop.sizes.includes(size)
      if (want !== on[loop.name]) out.push({ at: origin + b * bar - EARLY, layer: loop.name, on: (on[loop.name] = want) })
    }
  }
  return { switches: out, next: b }
}

export function playLoops(
  ac: AudioContext,
  out: AudioNode,
  intensity: (t: number) => number,
  origin = ac.currentTime,
  fade = false,
  buffers: Map<string, AudioBuffer> = new Map(),
  send?: (kind: string) => AudioNode,
): (slow?: boolean) => void {
  const { amp, tap, stop } = faders(ac, out, fade, send, BEDS.groove.level)
  const first = sizeOf(intensity(origin))
  const on: Record<string, boolean> = {}
  const layers = LOOPS.map((loop) => {
    const gate = ac.createGain()
    on[loop.name] = loop.sizes.includes(first)
    gate.gain.value = on[loop.name] ? 1 : 0
    let heard: AudioNode = gate
    if (typeof loop.pan === 'number') {
      const pan = ac.createStereoPanner()
      pan.pan.value = loop.pan * 2 - 1
      heard = gate.connect(pan)
    }
    heard.connect(amp)
    if (loop.send && tap) {
      const s = ac.createGain()
      s.channelCount = 1
      s.channelCountMode = 'explicit'
      s.gain.value = gameTap(loop)
      gate.connect(s).connect(tap(loop.send.kind))
    }
    return { loop, url: loopFile(loop.name), gate, source: null as AudioBufferSourceNode | null }
  })
  let next = 1
  const tick = () => {
    for (const l of layers) {
      const buf = l.source ? null : buffers.get(l.url)
      if (!buf) continue
      const at = Math.max(origin, ac.currentTime + EARLY)
      l.source = ac.createBufferSource()
      l.source.buffer = buf
      l.source.loop = true
      l.source.connect(l.gate)
      l.source.start(at, (at - origin) % buf.duration)
    }
    const planned = switches(origin, next, ac.currentTime + AHEAD, intensity, on)
    next = planned.next
    for (const s of planned.switches) {
      const g = layers.find((l) => l.loop.name === s.layer)!.gate.gain
      g.setValueAtTime(s.on ? 0 : 1, Math.max(ac.currentTime, s.at - SWITCH))
      g.linearRampToValueAtTime(s.on ? 1 : 0, Math.max(ac.currentTime, s.at))
    }
  }
  tick()
  const timer = setInterval(tick, EVERY_MS)
  return (slow = false) => {
    clearInterval(timer)
    if (slow) {
      const t0 = ac.currentTime
      for (const l of layers) {
        if (!l.source) continue
        l.source.playbackRate.cancelScheduledValues(t0)
        l.source.playbackRate.setValueAtTime(1, t0)
        l.source.playbackRate.exponentialRampToValueAtTime(0.45, t0 + 0.48)
      }
      stop(0.52)
      setTimeout(() => {
        for (const l of layers) {
          try {
            l.source?.stop()
          } catch {}
          l.gate.disconnect()
        }
      }, 750)
      return
    }
    stop()
    setTimeout(() => {
      for (const l of layers) {
        try {
          l.source?.stop()
        } catch {}
        l.gate.disconnect()
      }
    }, FADE * 3000)
  }
}
