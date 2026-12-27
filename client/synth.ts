import { mulberry32 } from '../shared/random.ts'

export type Source =
  | 'sine' | 'square' | 'sawtooth' | 'triangle'
  | 'noise'
  | { file: string }

export type Layer = {
  source: Source
  freq?: number
  freqTo?: number
  glide?: 'lin' | 'exp'

  attack?: number
  decay?: number
  level?: number
  sustain?: number
  release?: number

  gain?: number
  delay?: number
  head?: number

  filter?: { type: BiquadFilterType; freq: number; freqTo?: number; q?: number }

  fm?: { ratio: number; index: number; decay?: number }
  drive?: number
  pan?: number
  room?: number
  hall?: number
}

export type Recipe = Layer[]

export const RANGE = {
  drive: [0, 24],
  pan: [-1, 1],
  room: [0, 1],
  hall: [0, 1],
  ratio: [0.25, 16],
  index: [0, 24],
} as const

export const SPACE = {
  room: { seconds: 0.35, falls: 0.37, pre: 0.006, rise: 0.003, low: 250, bright: 12000, dark: 6000, seed: 0x726f6f6d },
  hall: { seconds: 1.5, falls: 1.75, pre: 0.02, rise: 0.012, low: 180, bright: 5000, dark: 900, seed: 0x68616c6c },
} as const

export type Send = keyof typeof SPACE
export const SENDS = Object.keys(SPACE) as Send[]

export const NOISE = { rate: 48_000, seed: 0x6e6f6973 } as const

export const HEADROOM = 4
const CURVE = 2049

export type Step = { t: number; value: number; curve: 'set' | 'lin' | 'exp' }
export type Voice = {
  source: Source
  start: number
  stop: number
  head?: number
  rate: number
  freq: Step[]
  gain: Step[]
  filter?: { type: BiquadFilterType; q: number; freq: Step[] }
  fm?: { freq: Step[]; depth: Step[]; index?: Step[] }
  drive?: number
  post?: number
  pan?: number
  room?: number
  hall?: number
}

export const GAIN_FLOOR = 1e-4
export const FALL_DB = 60
const FALL = 10 ** (-FALL_DB / 20)

const ms = (v: number | undefined, rate: number) => (v ?? 0) / 1000 / rate

const within = (v: number | undefined, [lo, hi]: readonly [number, number]) =>
  Math.min(hi, Math.max(lo, Number.isFinite(v) ? v! : 0))

const shapers = new Map<number, { curve: Float32Array<ArrayBuffer>; makeup: number }>()

export function shaper(drive: number): { curve: Float32Array<ArrayBuffer>; makeup: number } {
  const known = shapers.get(drive)
  if (known) return known
  const curve = new Float32Array(CURVE)
  for (let i = 0; i < CURVE; i++) curve[i] = Math.tanh(drive * HEADROOM * ((2 * i) / (CURVE - 1) - 1))
  const power = (peak: number) => {
    let sum = 0
    for (let i = 0; i < 64; i++) sum += Math.tanh(drive * peak * Math.sin((Math.PI * (i + 0.5)) / 128)) ** 2
    return sum / 64
  }
  let fading = 0
  for (let i = 0; i < 64; i++) fading += power((i + 0.5) / 64) / (i + 0.5)
  const made = { curve, makeup: (0.125 / (power(1) * fading)) ** 0.25 }
  shapers.set(drive, made)
  return made
}

export function shape(curve: Float32Array, x: number): number {
  const at = 0.5 * (x + 1) * (curve.length - 1)
  if (!(at > 0)) return curve[0]
  if (at >= curve.length - 1) return curve[curve.length - 1]
  const i = Math.floor(at)
  return curve[i] + (at - i) * (curve[i + 1] - curve[i])
}

export function impulse(kind: Send, rate: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const { seconds, falls, pre, rise, low, bright, dark, seed } = SPACE[kind]
  const from = Math.round(pre * rate)
  const length = from + Math.round(seconds * rate)
  const pole = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / rate)
  const lows = pole(low)
  const side = (n: number) => {
    const random = mulberry32(seed + n)
    const out = new Float32Array(length)
    let soft = 0, kept = 0, floor = 0, power = 0, highs = 0, fall = 0
    for (let i = from; i < length; i++) {
      const t = (i - from) / rate
      if ((i - from) % 64 === 0) {
        highs = pole(bright * (dark / bright) ** (t / seconds))
        fall = 10 ** ((-3 * t) / falls)
      }
      const x = (random() * 2 - 1) * fall * Math.min(1, t / rise)
      power += x * x
      soft += highs * (x - soft)
      kept += highs * (soft - kept)
      floor += lows * (kept - floor)
      out[i] = kept - floor
    }
    const unit = 1 / Math.sqrt(power)
    for (let i = from; i < length; i++) out[i] *= unit
    return out
  }
  return [side(0), side(1)]
}

export function schedule(recipe: Recipe, rate = 1): Voice[] {
  const r = Math.max(0.05, rate)
  return recipe.map((l) => {
    const start = ms(l.delay, r)
    const attack = ms(l.attack, r)
    const decay = ms(l.decay, r)
    const sustain = ms(l.sustain, r)
    const release = ms(l.release, r)
    const stop = start + ms((l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0), r)

    const drive = within(l.drive, RANGE.drive)
    const loud = Math.max(l.gain ?? 1, GAIN_FLOOR)
    const peak = drive ? 1 / HEADROOM : loud
    const floor = peak * FALL
    const level = Math.max(peak * (l.level ?? 0), floor)

    const gain: Step[] = [{ t: start, value: attack > 0 ? floor : peak, curve: 'set' }]
    const at = (t: number, value: number, curve: Step['curve']) => gain.push({ t, value, curve })
    if (attack > 0) at(start + attack, peak, 'lin')
    at(start + attack + decay, level, decay > 0 ? 'exp' : 'set')
    at(start + attack + decay + sustain, level, 'set')
    at(stop, floor, 'exp')

    const freq: Step[] = []
    if (l.freq !== undefined) {
      const exp = l.freqTo !== undefined && l.glide === 'exp'
      freq.push({ t: start, value: exp ? Math.max(l.freq * r, GAIN_FLOOR) : l.freq * r, curve: 'set' })
      if (l.freqTo !== undefined)
        freq.push({ t: stop, value: l.freqTo * r, curve: exp ? 'exp' : 'lin' })
    }

    const f = l.filter
    const filter = f && {
      type: f.type,
      q: f.q ?? 1,
      freq: [
        { t: start, value: Math.max(f.freq * r, GAIN_FLOOR), curve: 'set' as const },
        ...(f.freqTo === undefined
          ? []
          : [{ t: stop, value: f.freqTo * r, curve: 'exp' as const }]),
      ],
    }

    const index = l.source === 'sine' && l.fm ? within(l.fm.index, RANGE.index) : 0
    const ratio = within(l.fm?.ratio, RANGE.ratio)
    const carrier = freq.length ? freq : [{ t: start, value: 440, curve: 'set' as const }]
    const fm = index
      ? {
          freq: carrier.map((s) => ({ ...s, value: s.value * ratio })),
          depth: carrier.map((s) => ({ ...s, value: s.value * ratio * index })),
          ...(l.fm!.decay! > 0 && {
            index: [
              { t: start, value: 1, curve: 'set' as const },
              { t: start + ms(l.fm!.decay, r), value: GAIN_FLOOR, curve: 'exp' as const },
            ],
          }),
        }
      : undefined

    const pan = within(l.pan, RANGE.pan)
    const room = within(l.room, RANGE.room)
    const hall = within(l.hall, RANGE.hall)

    return {
      source: l.source, start, stop,
      head: l.head === undefined ? (l.source === 'noise' ? undefined : 0) : l.head / 1000,
      rate: r, freq, gain, filter,
      ...(fm && { fm }),
      ...(drive && { drive, post: loud * shaper(drive).makeup }),
      ...(pan && { pan }),
      ...(room && { room }),
      ...(hall && { hall }),
    }
  })
}

export function onset(r: Recipe): number {
  return r.length ? Math.min(...r.map((l) => (l.delay ?? 0) + (l.attack ?? 0))) : 0
}

let table: Float32Array<ArrayBuffer> | null = null

export function noiseTable(): Float32Array<ArrayBuffer> {
  if (table) return table
  const random = mulberry32(NOISE.seed)
  table = new Float32Array(NOISE.rate)
  for (let i = 0; i < table.length; i++) table[i] = random() * 2 - 1
  return table
}

const noiseBuffers = new WeakMap<AudioContext, AudioBuffer>()

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  let buf = noiseBuffers.get(ctx)
  if (!buf) {
    buf = ctx.createBuffer(1, NOISE.rate, NOISE.rate)
    buf.copyToChannel(noiseTable(), 0)
    noiseBuffers.set(ctx, buf)
  }
  return buf
}

function apply(param: AudioParam, steps: Step[], t0: number): void {
  if (steps[0]?.curve === 'set') param.value = steps[0].value
  for (const s of steps) {
    const t = t0 + s.t
    if (s.curve === 'set') param.setValueAtTime(s.value, t)
    else if (s.curve === 'lin') param.linearRampToValueAtTime(s.value, t)
    else param.exponentialRampToValueAtTime(s.value > 0 ? s.value : GAIN_FLOOR, t)
  }
}

export function render(
  ctx: AudioContext,
  voices: Voice[],
  t0: number,
  gain: number,
  buffers?: Map<string, AudioBuffer>,
  to: AudioNode = ctx.destination,
  send?: (kind: Send) => AudioNode,
): () => void {
  const started: (OscillatorNode | AudioBufferSourceNode)[] = []
  for (const v of voices) {
    let node: OscillatorNode | AudioBufferSourceNode
    let stereo = false
    if (typeof v.source === 'object') {
      const buf = buffers?.get(v.source.file)
      if (!buf) continue
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.playbackRate.value = v.rate
      stereo = buf.numberOfChannels > 1
      node = src
    } else if (v.source === 'noise') {
      const src = ctx.createBufferSource()
      src.buffer = noiseBuffer(ctx)
      src.loop = true
      node = src
    } else {
      const osc = ctx.createOscillator()
      osc.type = v.source
      apply(osc.frequency, v.freq, t0)
      node = osc
      if (v.fm) {
        const mod = ctx.createOscillator()
        apply(mod.frequency, v.fm.freq, t0)
        const depth = ctx.createGain()
        apply(depth.gain, v.fm.depth, t0)
        let swing: AudioNode = mod.connect(depth)
        if (v.fm.index) {
          const fall = ctx.createGain()
          apply(fall.gain, v.fm.index, t0)
          swing = swing.connect(fall)
        }
        swing.connect(osc.frequency)
        mod.start(t0 + v.start)
        mod.stop(t0 + v.stop)
        started.push(mod)
      }
    }

    const amp = ctx.createGain()
    apply(amp.gain, v.gain, t0)

    let tail: AudioNode = amp
    if (v.filter) {
      const biq = ctx.createBiquadFilter()
      biq.type = v.filter.type
      biq.Q.value = v.filter.q
      apply(biq.frequency, v.filter.freq, t0)
      amp.connect(biq)
      tail = biq
    }

    if (v.drive) {
      const bend = ctx.createWaveShaper()
      bend.curve = shaper(v.drive).curve
      tail = tail.connect(bend)
    }

    const panner = v.pan === undefined ? undefined : ctx.createStereoPanner?.()
    const wide = panner && !stereo ? Math.SQRT2 : 1
    const level = gain * (v.post ?? 1) * wide
    if (level !== 1) {
      const out = ctx.createGain()
      out.gain.value = level
      tail = tail.connect(out)
    }
    node.connect(amp)
    for (const kind of SENDS) {
      const amount = v[kind]
      const space = amount && send?.(kind)
      if (!space) continue
      const tap = ctx.createGain()
      tap.gain.value = amount / wide
      tail.connect(tap).connect(space)
    }
    if (panner) {
      panner.pan.value = v.pan!
      tail = tail.connect(panner)
    }
    tail.connect(to)

    if (!(node instanceof AudioBufferSourceNode)) node.start(t0 + v.start)
    else node.start(t0 + v.start, v.head ?? Math.random())
    node.stop(t0 + v.stop)
    started.push(node)
  }

  return () => {
    for (const node of started) {
      try {
        node.stop()
      } catch {}
    }
  }
}
