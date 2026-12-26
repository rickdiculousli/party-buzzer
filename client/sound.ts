import { filesOf, playsOn, recipeFor, RECIPES, span, STANDARD, type Surface } from './cues.ts'
import { firstStep, playBed, playLoops, rampAt, GROOVE_FILES, type Bed, type Ramp } from './music.ts'
import { impulse, type Layer, onset, render, schedule, SENDS, type Recipe, type Send } from './synth.ts'

export type { Bed }

export type Cue = 'stamp' | 'leader' | 'type' | 'award' | 'penalty'
  | 'join' | 'open' | 'tick' | 'tick-last' | 'time-up' | 'podium' | 'fanfare' | 'climb' | 'score-tick'
  | 'rumble' | 'rockfall' | 'landslide-yelp-1' | 'landslide-yelp-2' | 'landslide-chorus' | 'landslide-split' | 'landslide-slide' | 'landslide-stamp' | 'landslide-scramble' | 'landslide-whoop'
  | 'points-pour-1' | 'points-pour-2' | 'points-pour-3'
  | 'points-pour-light-1' | 'points-pour-light-2' | 'points-pour-light-3' | 'points-pour-heavy-1' | 'points-pour-heavy-2' | 'points-pour-heavy-3'
  | 'scores-open' | 'scores-step-1' | 'scores-step-2' | 'scores-step-3' | 'scores-step-4' | 'scores-step-5' | 'scores-step-6' | 'scores-step-7' | 'scores-step-8' | 'scores-step-9' | 'scores-step-10' | 'scores-step-11' | 'scores-step-12' | 'scores-rise' | 'scores-lift' | 'scores-leader' | 'scores-tie' | 'scores-settle'
  | 'choice-out-1' | 'choice-out-2' | 'choice-out-3' | 'choice-out-4' | 'choice-out-5' | 'choice-lit' | 'choice-won' | 'choice-none'
  | 'closest-guess' | 'closest-truth' | 'closest-won' | 'closest-none'
  | 'order-turn' | 'order-place-1' | 'order-place-2' | 'order-place-3' | 'order-place-4' | 'order-row' | 'order-near' | 'order-lost' | 'order-none'
  | 'link-card-3' | 'link-card-4' | 'link-card-5' | 'link-lands' | 'link-bare' | 'link-none' | 'answer-home'
  | 'name-claim-1' | 'name-claim-2' | 'name-claim-3' | 'name-claim-4' | 'name-claim-5' | 'name-claim-6' | 'name-missed' | 'name-won' | 'name-full'
  | 'duel-lights' | 'duel-versus'
  | 'ink-warm' | 'ink-key' | 'ink-stop' | 'ink-channel' | 'ink-brownout' | 'ink-win'
  | 'poker-final'
  | 'pin-drop' | 'pin-truth' | 'pin-catch-1' | 'pin-catch-2' | 'pin-catch-3'
  | 'phone-open' | 'phone-press' | 'phone-up' | 'phone-award' | 'phone-out' | 'phone-refuse'
  | 'sketch-turn' | 'sketch-yours' | 'sketch-go' | 'sketch-miss' | 'sketch-close' | 'sketch-got'
  | 'sketch-right' | 'sketch-hint' | 'sketch-tick' | 'sketch-all' | 'sketch-timeup' | 'sketch-pass' | 'sketch-over'
  | 'poker-deal' | 'poker-tap' | 'poker-flip' | 'poker-chips' | 'poker-sweep' | 'poker-push' | 'poker-fold' | 'poker-poof' | 'poker-puft' | 'poker-check' | 'poker-allin' | 'poker-drumroll' | 'poker-win' | 'poker-bust' | 'poker-level' | 'poker-tick' | 'poker-auto' | 'poker-nope' | 'poker-detent' | 'poker-react' | 'poker-puck'

export type Mix = { volume: number; music: boolean; muted: boolean }

export const LIMITER = { threshold: -2, knee: 0, ratio: 20, attack: 0, release: 0.1 }
const DUCK: Record<string, number> = { hero: 0.5, event: 0.63 }
const DUCK_DOWN = 0.015
const DUCK_BACK = 0.3
const GLIDE = 0.015
const WARM = 0.2
const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const

let ctx: AudioContext | null = null
let bus: { sfx: GainNode; music: GainNode; master: GainNode } | null = null
let mix: Mix = { volume: 1, music: true, muted: false }
let hushed = false

export function limiterTrim({ threshold, ratio }: { threshold: number; ratio: number } = LIMITER): number {
  return 10 ** ((0.6 * threshold * (1 - 1 / ratio)) / 20)
}

export function masterGain({ volume, muted }: Mix): number {
  return muted || !(volume > 0) ? 0 : Math.min(1, volume) * limiterTrim()
}

export function duckOf(cue: string): number {
  return DUCK[STANDARD[cue]] ?? 1
}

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

const spaces: Record<string, ConvolverNode> = {}
const impulses: Partial<Record<Send, AudioBuffer>> = {}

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
    const ac = unlock()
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

function wake(): void {
  if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => {})
}

function cold(): boolean {
  const active = navigator.userActivation?.hasBeenActive
  if (!ctx) return active !== true
  if (ctx.state === 'running') return false
  return active === false || document.visibilityState === 'hidden' || (ctx.state as string) === 'interrupted'
}

export function unlock(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext()
    bus = wire(ctx)
    for (const g of GESTURES) document.addEventListener(g, wake, true)
    document.addEventListener('visibilitychange', wake)
    for (const kind of SENDS) sendTo('sfx')(kind)
    for (const file of surface ? filesFor(surface) : []) void primeFile(file)
  }
  wake()
  return ctx
}

export function onGesture(fn: () => void): () => void {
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

export function hush(on: boolean): void {
  hushed = on
  if (ctx && bus) bus.master.gain.setTargetAtTime(on ? 0 : masterGain(mix), ctx.currentTime, GLIDE)
}

export function setMix(next: Mix): void {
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

export function prime(...cues: Cue[]): void {
  for (const c of cues)
    for (const l of recipeFor(c) ?? []) {
      if (typeof l.source === 'object') void primeFile(l.source.file)
      for (const kind of SENDS) if (l[kind]) sendTo('sfx')(kind)
    }
}

export const FILES = [...new Set([...Object.values(RECIPES as Record<string, Recipe>).flatMap(filesOf), ...GROOVE_FILES])]

export function filesFor(on: Surface): string[] {
  const cues = Object.entries(RECIPES as Record<string, Recipe>).filter(([cue]) => playsOn(cue, on))
  return [...new Set([...cues.flatMap(([, recipe]) => filesOf(recipe)), ...(on === 'board' ? GROOVE_FILES : [])])]
}

let surface: Surface | null = 'board'
export function setSurface(next: Surface | null): void {
  surface = next
}

const files = new Map<string, AudioBuffer>()
const raw = new Map<string, Promise<ArrayBuffer>>()
const loading = new Map<string, Promise<void>>()

export function prefetchAudio(on: Surface): void {
  for (const url of filesFor(on)) {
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

export function primeFile(url: string): Promise<void> {
  const known = loading.get(url)
  if (known) return known
  const bytes = raw.get(url)
    ? raw.get(url)!.then((b) => (b.byteLength > 0 ? b.slice(0) : fetch(url).then((r) => r.arrayBuffer())))
    : fetch(url).then((r) => r.arrayBuffer())
  const load = bytes
    .then((b) => unlock().decodeAudioData(b))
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

export function primed(urls: string[] = surface ? filesFor(surface) : []): Promise<string[]> {
  return Promise.all(urls.map(primeFile)).then(() => urls.filter((url) => !files.has(url)))
}

export function bufferFor(url: string): AudioBuffer | undefined {
  return files.get(url)
}

export const TUNE = {
  '--mark-stagger': 100,
  '--type-chunk': 120,
  '--verdict-hold': 500,
  '--penalty-dwell': 2200,
  '--dead-answer-at': 800,
} as const

export type Tunable = keyof typeof TUNE

export function tune(name: Tunable, scope?: Element): number {
  return parseTune(
    getComputedStyle(scope ?? document.documentElement).getPropertyValue(name),
    TUNE[name],
  )
}

export function parseTune(raw: string, fallback: number): number {
  const v = raw.trim()
  const n = parseFloat(v)
  if (!Number.isFinite(n)) return fallback
  return /[^m]s$/.test(v) ? n * 1000 : n
}

export type PlayOpts = {
  rateScale?: number
  gain?: number
  offsetMs?: number
  intoMs?: number
  recipe?: Recipe
}

const STALE_MS = 80
const REJOIN_MS = 20
export const restOf = (recipe: Recipe, intoMs: number, graceMs = 0): Recipe =>
  recipe.flatMap((l) => {
    const past = intoMs - (l.delay ?? 0)
    if (past <= graceMs) return [intoMs ? { ...l, delay: Math.max(0, -past) } : l]
    return typeof l.source === 'object' && (l.sustain ?? 0) > past + REJOIN_MS ? [{ ...l, delay: 0, head: (l.head ?? 0) + past, attack: REJOIN_MS, sustain: l.sustain! - past - REJOIN_MS }] : []
  })

export function playRecipe(recipe: Recipe, rateScale = 1, offsetMs = 0, gain = 1, intoMs?: number): () => void {
  const ac = unlock(), rate = Math.max(0.05, rateScale), t0 = ac.currentTime + Math.max(0, offsetMs) / 1000
  const start = (layers: Recipe) => {
    const lateMs = Math.max(0, (ac.currentTime - t0) * 1000)
    return render(ac, schedule(restOf(layers, ((intoMs ?? 0) + lateMs) * rate, intoMs ? 0 : STALE_MS * rate), rate), Math.max(ac.currentTime, t0), surfaceGain * gain, files, bus!.sfx, sendTo('sfx'))
  }
  const loads = (l: Layer) => typeof l.source === 'object' && !files.has(l.source.file)
  const waiting = recipe.filter(loads), stops = [start(recipe.filter((l) => !loads(l)))]
  let stopped = false
  if (waiting.length) void Promise.all(filesOf(waiting).map(primeFile)).then(() => {
    const lateMs = (ac.currentTime - t0) * 1000 * rate
    if (!stopped) stops.push(start(intoMs === undefined ? waiting.filter((l) => lateMs - (l.delay ?? 0) < STALE_MS * rate) : waiting))
  })
  return () => {
    stopped = true
    for (const stop of stops) stop()
  }
}

let surfaceGain = 1
export function setSurfaceGain(gain: number): void {
  surfaceGain = gain
}

let dialled: Record<string, Recipe> | null = null
export function setDialled(recipes: Record<string, Recipe> | null): void {
  dialled = recipes
}

let ducked = 0
let deep = 1

function duck(depth: number, from: number, to: number): void {
  const gain = bus!.music.gain
  deep = from < ducked ? Math.min(deep, depth) : depth
  ducked = Math.max(ducked, to)
  gain.cancelScheduledValues(from)
  gain.setTargetAtTime(deep, from, DUCK_DOWN)
  gain.setTargetAtTime(1, ducked, DUCK_BACK)
}

export function play(cue: Cue, { rateScale = 1, offsetMs = 0, gain = 1, intoMs, recipe }: PlayOpts = {}): () => void {
  const r = recipe ?? dialled?.[cue] ?? recipeFor(cue)
  if (!r || cold() || (intoMs && intoMs * rateScale >= span(r))) return () => {}
  const stop = playRecipe(r, rateScale, offsetMs, gain, intoMs)
  globalThis.dispatchEvent?.(new CustomEvent('cue', { detail: { cue, rateScale, offsetMs, gain, ...(intoMs && { intoMs }) } }))
  const depth = duckOf(cue)
  if (depth === 1) return stop
  const from = unlock().currentTime + Math.max(0, offsetMs) / 1000
  duck(depth, from, from + span(r) / 1000 / Math.max(0.05, rateScale))
  return stop
}

export function playOnce(recipe: Recipe): () => void {
  return cold() ? () => {} : playRecipe(recipe)
}

export function openChannel(gain: number, pan = 0): { ac: AudioContext; out: GainNode } | null {
  if (cold()) return null
  const ac = unlock()
  const out = ac.createGain()
  const panner = ac.createStereoPanner()
  out.gain.value = gain * surfaceGain
  panner.pan.value = pan
  out.connect(panner).connect(bus!.sfx)
  return { ac, out }
}

export function markGap(scope?: Element): number {
  return tune('--mark-stagger', scope)
}

let nextFree = 0

export const CLEARS: Partial<Record<Cue, number>> = { leader: 300 }

export const gapAfter = (cues: Cue[], stagger: number) => Math.max(stagger, ...cues.map((c) => CLEARS[c] ?? 0))

export function spacedPlan(
  now: number,
  free: number,
  gap: number,
  onsets: number[],
): { free: number; offsets: number[] } {
  const heard = Math.max(now, free)
  return {
    free: heard + gap,
    offsets: onsets.map((o) => Math.max(0, heard - o - now)),
  }
}

export function playSpaced(cue: Cue | Cue[], scope?: Element): void {
  if (cold()) return
  const ac = unlock()
  const cues = [cue].flat()
  const now = ac.currentTime * 1000
  const plan = spacedPlan(
    now,
    nextFree * 1000,
    gapAfter(cues, markGap(scope)),
    cues.map((c) => onset(recipeFor(c) ?? [])),
  )
  nextFree = plan.free / 1000
  cues.forEach((c, i) => play(c, { offsetMs: plan.offsets[i] }))
}

let wanted: Bed | null = null
let ends: number | null = null
let bed: { name: Bed; stop: (slow?: boolean) => void } | null = null
let intensity: Ramp = { from: 0, to: 0, t0: 0, t1: 0 }

function halt(slow = false): void {
  bed?.stop(slow)
  bed = null
}

export function startBed(name: Bed, offsetMs = 0, endsInMs?: number): void {
  wanted = name
  ends = endsInMs === undefined ? null : performance.now() + endsInMs
  if (!mix.music || bed?.name === name) return
  const fade = !!bed
  halt()
  const ac = unlock()
  for (const file of GROOVE_FILES) void primeFile(file)
  const origin = ac.currentTime + Math.max(0, offsetMs) / 1000
  if (name === 'groove') {
    bed = { name, stop: playLoops(ac, bus!.music, () => intensity.to, origin, fade, files, sendTo('music')) }
    return
  }
  const first = endsInMs === undefined ? 0 : firstStep(name, endsInMs - Math.max(0, offsetMs))
  bed = { name, stop: playBed(ac, bus!.music, name, (t) => rampAt(intensity, t), origin, fade, sendTo('music'), first, files) }
}

export function stopBed(slow = false): void {
  wanted = null
  ends = null
  halt(slow)
}

export function timeStopCue(entering: boolean): void {
  const ch = openChannel(entering ? 0.065 : 0.045)
  if (!ch) return
  const { ac, out } = ch
  const t0 = ac.currentTime
  const dur = entering ? 0.44 : 0.24
  const osc = ac.createOscillator()
  const lp = ac.createBiquadFilter()
  const env = ac.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(entering ? 215 : 132, t0)
  osc.frequency.exponentialRampToValueAtTime(entering ? 104 : 215, t0 + dur)
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(entering ? 420 : 180, t0)
  lp.frequency.exponentialRampToValueAtTime(entering ? 140 : 460, t0 + dur)
  env.gain.setValueAtTime(0.0001, t0)
  env.gain.exponentialRampToValueAtTime(1, t0 + 0.03)
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(lp).connect(env).connect(out)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
  osc.onended = () => {
    osc.disconnect()
    lp.disconnect()
    env.disconnect()
    out.disconnect()
  }
}

export function bedIntensity(x: number, overMs = 500): void {
  const now = ctx?.currentTime ?? 0
  const to = Math.min(1, Math.max(0, x)) || 0
  intensity = { from: wanted ? rampAt(intensity, now) : to, to, t0: now, t1: now + Math.max(0, overMs) / 1000 }
}
