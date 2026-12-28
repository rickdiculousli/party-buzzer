import type { Cue, MomentPlan } from '../../shared/choreography.ts'
import { markGap } from '../css-tune.ts'
import { firstStep, GROOVE_FILES, playBed, playLoops, rampAt, type Bed, type Ramp } from '../music.ts'
import { FALL_DB, impulse, onset, render, schedule, SENDS, type Layer, type Recipe, type Send } from '../synth.ts'
import { BedController, type BedSpec } from './bed.ts'
import { PHONE_GAIN, type AudioCatalog, type Surface } from './catalog.ts'
import { spanOfRecipe } from './spec.ts'
import { TimelinePlayer } from './timeline.ts'

export type { Bed, BedSpec, Surface }
export { PHONE_GAIN }

export type Mix = { volume: number; music: boolean; muted: boolean }

export type PlayOpts = {
  rateScale?: number
  gain?: number
  offsetMs?: number
  intoMs?: number
  recipe?: Recipe
}

export type CueEvent = {
  cue: Cue
  rateScale: number
  offsetMs: number
  gain: number
  intoMs?: number
}

export type AudioPort = {
  play(cue: Cue, opts?: PlayOpts): () => void
  playSpaced(...cues: Cue[]): void
  playSpacedIn(scope: Element | undefined, ...cues: Cue[]): void
  durationMs(cue: Cue): number
  readonly surface: Surface | null
}

export type AudioEngine = AudioPort & {
  unlock(): AudioContext
  onGesture(fn: () => void): () => void
  onUnlock(fn: () => void): () => void
  isCold(): boolean
  setMix(next: Mix): void
  setHushed(on: boolean): void
  prefetch(): void
  primeFile(url: string): Promise<void>
  primed(urls?: string[]): Promise<string[]>
  bufferFor(url: string): AudioBuffer | undefined
  playRecipe(recipe: Recipe, rateScale?: number, offsetMs?: number, gain?: number, intoMs?: number): () => void
  playOnce(recipe: Recipe): () => void
  openChannel(gain: number, pan?: number): { ac: AudioContext; out: GainNode; close: () => void } | null
  startBed(name: Bed, offsetMs?: number, endsInMs?: number): void
  stopBed(slow?: boolean): void
  bedIntensity(x: number, overMs?: number): void
  syncTimeline(plan: MomentPlan | null, opts: { nowMs: number; paused: boolean }): void
  syncBed(spec: BedSpec, opts: { nowMs: number; paused: boolean }): void
  dispose(): void
}

export type EngineOpts = {
  surface: Surface | null
  contextFactory?: () => AudioContext
  onCue?: (event: CueEvent) => void
  isCold?: () => boolean
}

export const LIMITER = { threshold: -2, knee: 0, ratio: 20, attack: 0, release: 0.1 }
const DUCK_DOWN = 0.015
const DUCK_BACK = 0.3
const GLIDE = 0.015
const WARM = 0.2
const STALE_MS = 80
const REJOIN_MS = 20
const FALL = 10 ** (-FALL_DB / 20)
const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const

export const CLEARS: Partial<Record<Cue, number>> = { leader: 300 }

export const gapAfter = (cues: Cue[], stagger: number) => Math.max(stagger, ...cues.map((c) => CLEARS[c] ?? 0))

export function spacedPlan(
  now: number,
  free: number,
  gap: number,
  onsets: number[],
): { offsets: number[]; free: number } {
  const slot = Math.max(now, free)
  return {
    offsets: onsets.map((o) => Math.max(0, Math.round(slot - now - o))),
    free: slot + gap,
  }
}

export function limiterTrim({ threshold, ratio }: { threshold: number; ratio: number } = LIMITER): number {
  return 10 ** ((0.6 * threshold * (1 - 1 / ratio)) / 20)
}

export function masterGain({ volume, muted }: Mix): number {
  return muted || !(volume > 0) ? 0 : Math.min(1, volume) * limiterTrim()
}

function interpParam(from: number, to: number | undefined, frac: number, exp: boolean): number {
  if (to === undefined || frac <= 0) return from
  if (frac >= 1) return to
  return exp && from > 0 && to > 0 ? from * (to / from) ** frac : from + (to - from) * frac
}

function synthGainFrac(l: Layer, past: number): number {
  const a = l.attack ?? 0
  const d = l.decay ?? 0
  const s = l.sustain ?? 0
  const r = l.release ?? 0
  const lvl = Math.max(l.level ?? 0, FALL)
  if (a > 0 && past < a) return FALL + (1 - FALL) * (past / a)
  const intoD = past - a
  if (d > 0 && intoD < d) return lvl ** (intoD / d)
  const intoS = intoD - d
  if (intoS < s) return lvl
  const intoR = intoS - s
  if (r > 0 && intoR < r) return lvl * (FALL / lvl) ** (intoR / r)
  return FALL
}

export function restOf(recipe: Recipe, intoMs: number, graceMs = 0): Recipe {
  return recipe.flatMap((l): Recipe => {
    const past = intoMs - (l.delay ?? 0)
    if (past <= graceMs) return [intoMs ? { ...l, delay: Math.max(0, -past) } : l]
    if (typeof l.source === 'object') {
      return (l.sustain ?? 0) > past + REJOIN_MS
        ? [{ ...l, delay: 0, head: (l.head ?? 0) + past, attack: REJOIN_MS, sustain: l.sustain! - past - REJOIN_MS }]
        : []
    }
    const a = l.attack ?? 0
    const d = l.decay ?? 0
    const s = l.sustain ?? 0
    const r = l.release ?? 0
    const total = a + d + s + r
    if (total <= past + REJOIN_MS) return []
    const scale = synthGainFrac(l, past)
    if (scale <= FALL * 1.1) return []
    const rem = total - past
    const frac = past / total
    const remD = Math.max(0, a + d - past)
    const remS = Math.max(0, a + d + s - Math.max(past, a + d))
    const remR = Math.max(0, total - Math.max(past, a + d + s))
    const trim = Math.min(REJOIN_MS, Math.max(0, rem - 1))
    let decay = remD
    let sustain = remS
    let release = remR
    let cut = trim
    const take = (v: number) => {
      const taken = Math.min(v, cut)
      cut -= taken
      return v - taken
    }
    decay = take(decay)
    sustain = take(sustain)
    release = take(release)
    const nextLevel = Math.min(1, Math.max(0, (l.level ?? 0) / scale))
    const nextFreq = l.freq !== undefined ? interpParam(l.freq, l.freqTo, frac, l.glide === 'exp') : undefined
    const nextFilter = l.filter
      ? {
          ...l.filter,
          freq: interpParam(l.filter.freq, l.filter.freqTo, frac, true),
        }
      : undefined
    return [{
      ...l,
      delay: 0,
      attack: trim,
      decay,
      sustain,
      release,
      level: nextLevel,
      gain: (l.gain ?? 1) * scale,
      ...(nextFreq !== undefined && { freq: nextFreq }),
      ...(nextFilter && { filter: nextFilter }),
    }]
  })
}

export function createAudioEngine(catalog: AudioCatalog, opts: EngineOpts): AudioEngine {
  const surface = opts.surface
  const surfaceGain = surface === 'phone' ? PHONE_GAIN : 1
  const contextFactory = opts.contextFactory ?? (() => new AudioContext())
  const onCue = opts.onCue

  let ctx: AudioContext | null = null
  let bus: { sfx: GainNode; music: GainNode; master: GainNode } | null = null
  let mix: Mix = { volume: 1, music: true, muted: false }
  let hushed = false
  let ducked = 0
  let deep = 1
  let nextFree = 0
  let listenersWired = false

  const spaces: Record<string, ConvolverNode> = {}
  const impulses: Partial<Record<Send, AudioBuffer>> = {}
  const files = new Map<string, AudioBuffer>()
  const raw = new Map<string, Promise<ArrayBuffer>>()
  const loading = new Map<string, Promise<void>>()
  const unlockSubs = new Set<() => void>()

  let wanted: Bed | null = null
  let ends: number | null = null
  let bed: { name: Bed; stop: (slow?: boolean) => void } | null = null
  let intensity: Ramp = { from: 0, to: 0, t0: 0, t1: 0 }

  function wire(ac: AudioContext): NonNullable<typeof bus> {
    const limiter = ac.createDynamicsCompressor()
    limiter.threshold.value = LIMITER.threshold
    limiter.knee.value = LIMITER.knee
    limiter.ratio.value = LIMITER.ratio
    limiter.attack.value = LIMITER.attack
    limiter.release.value = LIMITER.release
    const master = ac.createGain()
    master.gain.value = hushed ? 0 : masterGain(mix)
    limiter.connect(master).connect(ac.destination)
    const sfx = ac.createGain()
    const music = ac.createGain()
    for (const b of [sfx, music]) {
      b.channelCount = 2
      b.channelCountMode = 'explicit'
    }
    sfx.connect(limiter)
    music.connect(limiter)
    const warm = ac.createConstantSource?.()
    if (warm) {
      warm.offset.value = 1e-4
      warm.connect(limiter)
      warm.start()
      warm.stop(ac.currentTime + WARM)
    }
    return { sfx, music, master }
  }

  function generated(kind: Send, ac: AudioContext): AudioBuffer {
    if (!impulses[kind]) {
      const sides = impulse(kind, ac.sampleRate)
      const buf = ac.createBuffer(2, sides[0].length, ac.sampleRate)
      sides.forEach((side, c) => buf.copyToChannel(side, c))
      impulses[kind] = buf
    }
    return impulses[kind]
  }

  function sendTo(name: 'sfx' | 'music'): (kind: string) => AudioNode {
    return (kind) => {
      const ac = ensureContext()
      const key = `${name}:${kind}`
      if (!spaces[key]) {
        const space = ac.createConvolver()
        space.normalize = false
        space.buffer = generated(kind as Send, ac)
        space.connect(bus![name])
        spaces[key] = space
      }
      return spaces[key]
    }
  }

  let notified = false
  function notifyUnlock(): void {
    if (isCold()) return
    for (const fn of [...unlockSubs]) fn()
  }

  function wake(): void {
    if (!ctx) return
    if (ctx.state !== 'running') {
      void ctx.resume().then(() => {
        if (ctx?.state === 'running') {
          notified = true
          notifyUnlock()
        }
      }).catch(() => {})
    }
  }

  function isCold(): boolean {
    if (opts.isCold) return opts.isCold()
    const active = typeof navigator !== 'undefined' ? navigator.userActivation?.hasBeenActive : true
    if (!ctx) return active !== true
    if (ctx.state === 'running') return false
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    return active === false || hidden || (ctx.state as string) === 'interrupted'
  }

  function primeFile(url: string): Promise<void> {
    const known = loading.get(url)
    if (known) return known
    const bytes = raw.get(url)
      ? raw.get(url)!.then((b) => (b.byteLength > 0 ? b.slice(0) : fetch(url).then((r) => r.arrayBuffer())))
      : fetch(url).then((r) => r.arrayBuffer())
    const load = bytes
      .then((b) => ensureContext().decodeAudioData(b))
      .then((buf) => {
        files.set(url, buf)
        raw.delete(url)
      })
      .catch((err) => {
        loading.delete(url)
        console.warn(`band audio ${url} did not load`, err)
      })
    loading.set(url, load)
    return load
  }

  function ensureContext(): AudioContext {
    if (!ctx) {
      ctx = contextFactory()
      bus = wire(ctx)
      if (typeof document !== 'undefined' && !listenersWired) {
        listenersWired = true
        for (const g of GESTURES) document.addEventListener(g, wake, true)
        document.addEventListener('visibilitychange', wake)
      }
      for (const kind of SENDS) sendTo('sfx')(kind)
      if (typeof location !== 'undefined') {
        for (const file of surface ? catalog.filesFor(surface) : []) void primeFile(file)
      }
    }
    return ctx
  }

  function unlock(): AudioContext {
    const ac = ensureContext()
    if (ac.state === 'running') {
      if (!notified) {
        notified = true
        notifyUnlock()
      }
    } else {
      wake()
    }
    return ac
  }

  function onGesture(fn: () => void): () => void {
    if (typeof document === 'undefined') return () => {}
    const off = () => {
      for (const g of GESTURES) document.removeEventListener(g, go, true)
    }
    const go = () => {
      off()
      unlock()
      fn()
    }
    for (const g of GESTURES) document.addEventListener(g, go, true)
    return off
  }

  function onUnlock(fn: () => void): () => void {
    unlockSubs.add(fn)
    return () => { unlockSubs.delete(fn) }
  }

  function halt(slow = false): void {
    bed?.stop(slow)
    bed = null
  }

  function startBed(name: Bed, offsetMs = 0, endsInMs?: number): void {
    wanted = name
    ends = endsInMs === undefined ? null : performance.now() + endsInMs
    if (!mix.music || bed?.name === name) return
    const ac = ensureContext()
    wake()
    const fade = !!bed
    halt()
    if (typeof location !== 'undefined') for (const file of GROOVE_FILES) void primeFile(file)
    const origin = ac.currentTime + Math.max(0, offsetMs) / 1000
    if (name === 'groove') {
      bed = { name, stop: playLoops(ac, bus!.music, () => intensity.to, origin, fade, files, sendTo('music')) }
      return
    }
    const first = endsInMs === undefined ? 0 : firstStep(name, endsInMs - Math.max(0, offsetMs))
    bed = { name, stop: playBed(ac, bus!.music, name, (t) => rampAt(intensity, t), origin, fade, sendTo('music'), first, files) }
  }

  function stopBed(slow = false): void {
    wanted = null
    ends = null
    halt(slow)
  }

  function bedIntensity(x: number, overMs = 500): void {
    const now = ctx?.currentTime ?? 0
    const to = Math.min(1, Math.max(0, x)) || 0
    intensity = { from: wanted ? rampAt(intensity, now) : to, to, t0: now, t1: now + Math.max(0, overMs) / 1000 }
  }

  function setHushed(on: boolean): void {
    hushed = on
    if (ctx && bus) bus.master.gain.setTargetAtTime(on ? 0 : masterGain(mix), ctx.currentTime, GLIDE)
  }

  function setMix(next: Mix): void {
    mix = { ...next }
    if (ctx && bus) {
      bus.master.gain.cancelScheduledValues(ctx.currentTime)
      bus.master.gain.setTargetAtTime(hushed ? 0 : masterGain(mix), ctx.currentTime, GLIDE)
    }
    if (!mix.music) halt()
    else if (wanted) {
      const left = ends === null ? undefined : Math.max(0, ends - performance.now())
      startBed(wanted, left === undefined ? 0 : left % 1000, left)
    }
  }

  function prefetch(): void {
    if (!surface) return
    for (const url of catalog.filesFor(surface)) {
      if (files.has(url) || raw.has(url)) continue
      const req = fetch(url)
        .then((r) => r.arrayBuffer())
        .catch(() => {
          raw.delete(url)
          return new ArrayBuffer(0)
        })
      raw.set(url, req)
    }
  }

  function primed(urls: string[] = surface ? catalog.filesFor(surface) : []): Promise<string[]> {
    return Promise.all(urls.map(primeFile)).then(() => urls.filter((url) => !files.has(url)))
  }

  function playRecipe(recipe: Recipe, rateScale = 1, offsetMs = 0, gain = 1, intoMs?: number): () => void {
    const ac = ensureContext()
    wake()
    const rate = Math.max(0.05, rateScale)
    const t0 = ac.currentTime + Math.max(0, offsetMs) / 1000
    const start = (layers: Recipe) => {
      const lateMs = Math.max(0, (ac.currentTime - t0) * 1000)
      return render(
        ac,
        schedule(restOf(layers, ((intoMs ?? 0) + lateMs) * rate, intoMs ? 0 : STALE_MS * rate), rate),
        Math.max(ac.currentTime, t0),
        surfaceGain * gain,
        files,
        bus!.sfx,
        sendTo('sfx'),
      )
    }
    const loads = (l: Layer) => typeof l.source === 'object' && !files.has(l.source.file)
    const waiting = recipe.filter(loads)
    const stops = [start(recipe.filter((l) => !loads(l)))]
    let stopped = false
    if (waiting.length) {
      const waitingFiles = waiting.flatMap((l) => (typeof l.source === 'object' ? [l.source.file] : []))
      void Promise.all(waitingFiles.map(primeFile)).then(() => {
        const lateMs = (ac.currentTime - t0) * 1000 * rate
        if (!stopped) {
          stops.push(start(intoMs === undefined ? waiting.filter((l) => lateMs - (l.delay ?? 0) < STALE_MS * rate) : waiting))
        }
      })
    }
    return () => {
      stopped = true
      for (const stop of stops) stop()
    }
  }

  function duck(depth: number, from: number, to: number): void {
    const gain = bus!.music.gain
    deep = from < ducked ? Math.min(deep, depth) : depth
    ducked = Math.max(ducked, to)
    gain.cancelScheduledValues(from)
    gain.setTargetAtTime(deep, from, DUCK_DOWN)
    gain.setTargetAtTime(1, ducked, DUCK_BACK)
  }

  function play(cue: Cue, { rateScale = 1, offsetMs = 0, gain = 1, intoMs, recipe }: PlayOpts = {}): () => void {
    const entry = catalog.get(cue)
    const r = recipe ?? entry?.recipe
    const dur = recipe ? spanOfRecipe(recipe) : (entry?.durationMs ?? 0)
    if (!r || isCold() || (intoMs && intoMs * rateScale >= dur)) return () => {}
    const stop = playRecipe(r, rateScale, offsetMs, gain, intoMs)
    onCue?.({ cue, rateScale, offsetMs, gain, ...(intoMs && { intoMs }) })
    const depth = entry?.duck ?? 1
    if (depth === 1) return stop
    const from = ensureContext().currentTime + Math.max(0, offsetMs) / 1000
    duck(depth, from, from + dur / 1000 / Math.max(0.05, rateScale))
    return stop
  }

  function playSpacedIn(scope: Element | undefined, ...cues: Cue[]): void {
    if (isCold() || cues.length === 0) return
    const now = ensureContext().currentTime * 1000
    const plan = spacedPlan(
      now,
      nextFree * 1000,
      gapAfter(cues, markGap(scope)),
      cues.map((c) => catalog.get(c)?.onsetMs ?? onset(catalog.get(c)?.recipe ?? [])),
    )
    nextFree = plan.free / 1000
    cues.forEach((c, i) => play(c, { offsetMs: plan.offsets[i] }))
  }

  function playSpaced(...cues: Cue[]): void {
    playSpacedIn(undefined, ...cues)
  }

  const durationMs = (cue: Cue): number => catalog.get(cue)?.durationMs ?? 0

  function playOnce(recipe: Recipe): () => void {
    return isCold() ? () => {} : playRecipe(recipe)
  }

  function openChannel(gain: number, pan = 0): { ac: AudioContext; out: GainNode; close: () => void } | null {
    if (isCold()) return null
    const ac = ensureContext()
    wake()
    const out = ac.createGain()
    const panner = ac.createStereoPanner()
    out.gain.value = gain * surfaceGain
    panner.pan.value = pan
    out.connect(panner).connect(bus!.sfx)
    const close = () => {
      out.disconnect()
      panner.disconnect()
    }
    return { ac, out, close }
  }

  const timeline = new TimelinePlayer({ play, isCold })
  const beds = new BedController({ isCold, startBed, stopBed, bedIntensity })

  const unsubUnlock = onUnlock(() => {
    timeline.onUnlock()
    beds.onUnlock()
  })

  function dispose(): void {
    unsubUnlock()
    timeline.dispose()
    beds.dispose()
    halt(false)
    if (typeof document !== 'undefined' && listenersWired) {
      listenersWired = false
      for (const g of GESTURES) document.removeEventListener(g, wake, true)
      document.removeEventListener('visibilitychange', wake)
    }
    unlockSubs.clear()
  }

  return {
    surface,
    play,
    playSpaced,
    playSpacedIn,
    durationMs,
    unlock,
    onGesture,
    onUnlock,
    isCold,
    setMix,
    setHushed,
    prefetch,
    primeFile,
    primed,
    bufferFor: (url) => files.get(url),
    playRecipe,
    playOnce,
    openChannel,
    startBed,
    stopBed,
    bedIntensity,
    syncTimeline: (plan, syncOpts) => timeline.sync(plan, syncOpts),
    syncBed: (spec, syncOpts) => beds.sync(spec, syncOpts),
    dispose,
  }
}

export const dispatchCueEvent = (detail: CueEvent): void => {
  globalThis.dispatchEvent?.(new CustomEvent('cue', { detail }))
}
