import test from 'node:test'
import assert from 'node:assert/strict'
import { CORE_CATALOG, createCoreCatalog, PHONE_GAIN } from './catalog.ts'
import { createAudioEngine, gapAfter, LIMITER, limiterTrim, masterGain, restOf, spacedPlan } from './engine.ts'
import { parseTune } from '../css-tune.ts'
import { spokenProgress } from '../../shared/tunables.ts'
import { startCountdownTicks } from './bed.ts'
import { spanOfRecipe } from './spec.ts'
import { isRevealOwnedScoreChange, type RevealOwnership } from './timeline.ts'
import type { Recipe } from '../synth.ts'

class Param {
  value = 1
  log: [string, number, number][] = []
  setValueAtTime(v: number, t: number) { this.log.push(['set', v, t]) }
  linearRampToValueAtTime(v: number, t: number) { this.log.push(['lin', v, t]) }
  exponentialRampToValueAtTime(v: number, t: number) { this.log.push(['exp', v, t]) }
  setTargetAtTime(v: number, t: number) { this.log.push(['target', v, t]) }
  cancelScheduledValues(t: number) { this.log.push(['cancel', 0, t]) }
}

class FakeNode {
  gain = new Param()
  frequency = new Param()
  Q = new Param()
  offset = new Param()
  playbackRate = new Param()
  pan = new Param()
  threshold = new Param()
  knee = new Param()
  ratio = new Param()
  attack = new Param()
  release = new Param()
  type = ''
  buffer: unknown = null
  to: FakeNode[] = []
  connect(to: FakeNode) { this.to.push(to); return to }
  disconnect() { this.to = [] }
  start() {}
  stop() {}
}

class FakeSpace extends FakeNode {}

class FakeContext {
  state = 'running'
  currentTime = 0
  sampleRate = 48000
  destination = new FakeNode()
  nodes: FakeNode[] = []
  resume() { this.state = 'running'; return Promise.resolve() }
  node = () => { const n = new FakeNode(); this.nodes.push(n); return n }
  createGain = this.node
  createOscillator = this.node
  createBiquadFilter = this.node
  createDynamicsCompressor = this.node
  createConstantSource = this.node
  createWaveShaper = this.node
  createStereoPanner = this.node
  createConvolver = () => { const n = new FakeSpace(); this.nodes.push(n); return n }
  createBufferSource = this.node
  createBuffer = (_: number, length: number) => ({
    sampleRate: 48000,
    getChannelData: () => new Float32Array(length),
    copyToChannel: () => {},
  })
}

test('phone engine applies immutable -6.02 dB surface gain on play and openChannel while board uses unity', () => {
  assert.ok(Math.abs(20 * Math.log10(PHONE_GAIN) - -6.0206) < 0.001)
  const catalog = createCoreCatalog()
  const boardCtx = new FakeContext()
  const phoneCtx = new FakeContext()
  const board = createAudioEngine(catalog, { surface: 'board', contextFactory: () => boardCtx as unknown as AudioContext, isCold: () => false })
  const phone = createAudioEngine(catalog, { surface: 'phone', contextFactory: () => phoneCtx as unknown as AudioContext, isCold: () => false })

  const bCh = board.openChannel(0.8, -0.2)
  const pCh = phone.openChannel(0.8, 0.2)
  assert.ok(bCh && pCh)
  assert.equal((bCh.out as unknown as FakeNode).gain.value, 0.8)
  assert.equal((pCh.out as unknown as FakeNode).gain.value, 0.8 * PHONE_GAIN)
  assert.notEqual(bCh.ac, pCh.ac, 'two instances never share an AudioContext')
  const bOut = bCh.out as unknown as FakeNode
  const bPanner = bOut.to[0]
  assert.ok(bPanner && bPanner.to.length > 0)
  bCh.close()
  assert.equal(bOut.to.length, 0)
  assert.equal(bPanner.to.length, 0)

  const simple: Recipe = [{ source: 'sine', freq: 440, attack: 10, sustain: 100, release: 20, level: 1, gain: 0.6 }]
  const bStart = boardCtx.nodes.length
  Object.assign(globalThis, { AudioBufferSourceNode: FakeNode })
  board.playRecipe(simple)
  const pStart = phoneCtx.nodes.length
  phone.playRecipe(simple)
  const bGains = boardCtx.nodes.slice(bStart).map((n) => n.gain.value)
  const pGains = phoneCtx.nodes.slice(pStart).map((n) => n.gain.value)
  assert.ok(!bGains.includes(PHONE_GAIN), 'board surface does not attenuate by PHONE_GAIN')
  assert.ok(pGains.includes(PHONE_GAIN), 'phone surface inserts immutable PHONE_GAIN stage')
  assert.equal(pGains.length, bGains.length + 1, 'phone surface inserts one attenuation stage')

  board.dispose()
  phone.dispose()
})

test('cold engine drops cue playback cleanly without touching AudioContext', () => {
  let created = 0
  const events: unknown[] = []
  const engine = createAudioEngine(createCoreCatalog(), {
    surface: 'board',
    contextFactory: () => { created++; return new FakeContext() as unknown as AudioContext },
    onCue: (e) => events.push(e),
    isCold: () => true,
  })
  engine.play('tick')
  engine.play('time-up')
  assert.equal(created, 0)
  assert.equal(events.length, 0)
  assert.equal(engine.openChannel(1), null)
  engine.dispose()
})

test('restOf rejoins multi-layer synth recipes with remaining envelope and interpolated glide', () => {
  const synth: Recipe = [
    { source: 'sine', freq: 200, freqTo: 400, attack: 10, decay: 100, sustain: 500, release: 200, level: 0.5, gain: 0.4 },
    { source: 'triangle', freq: 800, delay: 400, attack: 10, sustain: 300, release: 100, level: 1, gain: 0.3 },
    { source: 'sine', freq: 120, attack: 5, sustain: 50, release: 20, level: 1, gain: 0.2 },
  ]
  const joined = restOf(synth, 200)
  assert.equal(joined.length, 2, 'finished 75 ms layer is omitted; active + future layers remain')
  assert.equal(joined[0]!.delay, 0)
  assert.equal(joined[0]!.attack, 20)
  assert.ok((joined[0]!.freq ?? 0) > 200 && (joined[0]!.freq ?? 0) < 400, 'glide frequency interpolated at rejoin')
  assert.ok((joined[0]!.gain ?? 0) < 0.4 && (joined[0]!.gain ?? 0) > 0.15, 'gain scaled by envelope at 200 ms')
  assert.equal(joined[1]!.delay, 200, 'future layer shifts delay by rejoin offset')
})

test('durationMs reports exact recipe span across core cues', () => {
  const engine = createAudioEngine(createCoreCatalog(), { surface: 'board', isCold: () => true })
  assert.equal(engine.durationMs('poker-deal'), spanOfRecipe(CORE_CATALOG.get('poker-deal')!.recipe))
  assert.equal(engine.durationMs('award'), spanOfRecipe(CORE_CATALOG.get('award')!.recipe))
  engine.dispose()
})

test('spokenProgress advances chunk by chunk, freezes while paused, and settles after hold', () => {
  assert.deepEqual(spokenProgress(0, 3, 180, 620), { shown: 0, settled: false, nextAtMs: 180 })
  assert.deepEqual(spokenProgress(180, 3, 180, 620), { shown: 1, settled: false, nextAtMs: 360 })
  assert.deepEqual(spokenProgress(540, 3, 180, 620), { shown: 3, settled: false, nextAtMs: 1160 })
  assert.deepEqual(spokenProgress(1159, 3, 180, 620), { shown: 3, settled: false, nextAtMs: 1160 })
  assert.deepEqual(spokenProgress(1160, 3, 180, 620), { shown: 3, settled: true, nextAtMs: Infinity })
})

test('Countdown fires onZero and struck numeral even while AudioEngine is cold', async () => {
  const cues: unknown[] = []
  const engine = createAudioEngine(createCoreCatalog(), {
    surface: 'board',
    onCue: (e) => cues.push(e),
    isCold: () => true,
  })
  const struck: number[] = []
  let zeros = 0
  const t0 = Date.now()
  const stop = startCountdownTicks({
    until: t0 + 40,
    now: () => Date.now(),
    audio: engine,
    sound: true,
    early: () => false,
    onStruck: (sec) => struck.push(sec),
    onZero: () => { zeros++ },
  })
  await new Promise((done) => setTimeout(done, 90))
  stop()
  engine.dispose()
  assert.equal(zeros, 1)
  assert.deepEqual(struck, [0])
  assert.equal(cues.length, 0, 'cold engine emits no cues while room clock still reaches zero')
})

test('isRevealOwnedScoreChange suppresses useFlip pour during reveals/scores and allows out-of-band setScore and countLink', () => {
  const idle: RevealOwnership = { holding: undefined, settled: true, awardKey: '', settledKey: '' }
  assert.equal(isRevealOwnedScoreChange(idle, idle, false), false, 'manual setScore between questions falls through to useFlip pour')
  assert.equal(isRevealOwnedScoreChange(idle, idle, true), true, 'ScoresBeat owns its pours')
  assert.equal(isRevealOwnedScoreChange({ ...idle, holding: 'lit' }, idle, false), true, 'reveal end owns its pours')
  assert.equal(isRevealOwnedScoreChange({ ...idle, settled: false }, idle, false), true, 'spoken verdict settling owns its pour')
  assert.equal(isRevealOwnedScoreChange(idle, { ...idle, awardKey: 'q1:a1' }, false), true, 'new buzz award owns its pour')
  const afterLink: RevealOwnership = { holding: undefined, settled: true, awardKey: '', settledKey: 'q2:5000' }
  assert.equal(isRevealOwnedScoreChange(idle, afterLink, false), true, 'initial link settle owns its pours')
  assert.equal(isRevealOwnedScoreChange(afterLink, afterLink, false), false, 'post-reveal countLink falls through to useFlip pour')
})

test('syncBed starting groove before AudioContext exists never spawns a duplicate orphaned bed', () => {
  const ctx = new FakeContext()
  const engine = createAudioEngine(createCoreCatalog(), {
    surface: 'board',
    contextFactory: () => ctx as unknown as AudioContext,
    isCold: () => false,
  })
  engine.syncBed({ kind: 'groove', intensity: 0.5 }, { nowMs: 1000, paused: false })
  const musicBus = ctx.nodes[3]!
  const grooveFaders = ctx.nodes.filter((n) => n.to.includes(musicBus) && !(n instanceof FakeSpace))
  assert.equal(grooveFaders.length, 1, 'exactly one bed fader connects to music bus')
  engine.syncBed({ kind: 'none' }, { nowMs: 2000, paused: false })
  assert.ok(grooveFaders[0]!.gain.log.some((e) => e[0] === 'target' && e[1] === 0), 'the single bed fader stops on none')
  engine.dispose()
})

test('parseTune survives CSS minifier units, unitless dials, and unset properties', () => {
  assert.equal(parseTune('1000ms', 0), 1000)
  assert.equal(parseTune('1s', 0), 1000)
  assert.equal(parseTune('0.9s', 0), 900)
  assert.equal(parseTune('240ms', 0), 240)
  assert.equal(parseTune('0s', 9), 0)
  assert.equal(parseTune('0.7', 1), 0.7)
  assert.equal(parseTune('.7', 1), 0.7)
  assert.equal(parseTune('3', 1), 3)
  assert.equal(parseTune('', 0.5), 0.5)
  assert.equal(parseTune('   ', 0.5), 0.5)
})

test('spacedPlan and gapAfter schedule onsets cleanly and hold stamps behind leader slam', () => {
  assert.deepEqual(spacedPlan(1000, 0, 100, [0]), { offsets: [0], free: 1100 })
  assert.deepEqual(spacedPlan(1000, 1300, 100, [120]), { offsets: [180], free: 1400 })
  assert.deepEqual(spacedPlan(1000, 1300, 100, [0, 120]), { offsets: [300, 180], free: 1400 })
  assert.deepEqual(spacedPlan(1000, 1000, 100, [120]).offsets, [0])
  assert.deepEqual(spacedPlan(5000, 1000, 100, [0]), { offsets: [0], free: 5100 })
  let free = 0
  const heard: number[] = []
  for (const cue of ['leader', 'stamp', 'stamp'] as const) {
    const p = spacedPlan(1000, free, gapAfter([cue], 100), [0])
    heard.push(1000 + p.offsets[0]!)
    free = p.free
  }
  assert.deepEqual(heard, [1000, 1300, 1400])
  assert.equal(gapAfter(['stamp'], 140), 140)
  assert.equal(gapAfter(['leader'], 400), 400)
})

test('masterGain and limiterTrim bound volume and cancel compressor makeup gain', () => {
  const trim = limiterTrim()
  assert.equal(masterGain({ volume: 0.5, music: true, muted: false }), 0.5 * trim)
  assert.equal(masterGain({ volume: 1, music: false, muted: false }), trim)
  assert.equal(masterGain({ volume: 0.8, music: true, muted: true }), 0)
  assert.equal(masterGain({ volume: 3, music: true, muted: false }), trim)
  assert.equal(masterGain({ volume: -1, music: true, muted: false }), 0)
  assert.equal(masterGain({ volume: NaN, music: true, muted: false }), 0)
  const full = LIMITER.threshold * (1 - 1 / LIMITER.ratio)
  assert.ok(Math.abs(20 * Math.log10(trim) - 0.6 * full) < 1e-9)
  assert.equal(limiterTrim({ threshold: 0, ratio: 20 }), 1)
  assert.ok(trim < 1 && trim > 0.85)
})

test('only hero and event cues duck the music bus, heroes deeper, and setMix glides master', () => {
  const catalog = createCoreCatalog()
  const leaderDuck = catalog.get('leader')!.duck
  const timeUpDuck = catalog.get('time-up')!.duck
  assert.ok(leaderDuck < timeUpDuck)
  assert.ok(leaderDuck >= 0.5 && timeUpDuck <= 0.71)
  for (const cue of ['stamp', 'tick', 'join', 'open', 'poker-puft', 'nope']) {
    assert.equal(catalog.get(cue)?.duck ?? 1, 1)
  }
  const ctx = new FakeContext()
  const engine = createAudioEngine(catalog, {
    surface: 'board',
    contextFactory: () => ctx as unknown as AudioContext,
    isCold: () => false,
  })
  engine.unlock()
  const [limiter, master, sfx, music] = ctx.nodes
  assert.deepEqual(sfx!.to, [limiter])
  assert.deepEqual(music!.to, [limiter])
  assert.deepEqual(limiter!.to, [master])
  assert.deepEqual(master!.to, [ctx.destination])

  ctx.currentTime = 2
  engine.setMix({ volume: 0.25, music: true, muted: false })
  assert.deepEqual(master!.gain.log.filter((e) => e[0] === 'target').at(-1), ['target', 0.25 * limiterTrim(), 2])
  engine.setMix({ volume: 0.25, music: true, muted: true })
  assert.deepEqual(master!.gain.log.filter((e) => e[0] === 'target').at(-1), ['target', 0, 2])
  assert.equal(master!.gain.log.filter((e) => e[0] === 'set').length, 0)
  engine.setMix({ volume: 1, music: true, muted: false })

  ctx.currentTime = 10
  const prevFetch = globalThis.fetch
  globalThis.fetch = (() => new Promise(() => {})) as never
  try {
    engine.play('leader')
    const [down, back] = music!.gain.log.filter((e) => e[0] === 'target').slice(-2)
    assert.deepEqual(down, ['target', leaderDuck, 10])
    assert.equal(back![1], 1)
    assert.ok(back![2] > 10.5 && back![2] < 11.5)
    const before = music!.gain.log.length
    engine.play('stamp')
    assert.equal(music!.gain.log.length, before)
  } finally {
    globalThis.fetch = prevFetch
    engine.dispose()
  }
})

test('restOf joins file layers partway and slow-loading files honor late-join policy', async () => {
  const whole: Recipe = [{ source: { file: 'a' }, level: 1, sustain: 2000, release: 10, gain: 0.2 }]
  assert.deepEqual(restOf(whole, 600), [{ ...whole[0], delay: 0, head: 600, attack: 20, sustain: 1380 }])
  assert.deepEqual(restOf(whole, 1990), [])
  const later: Recipe = [{ ...whole[0]!, delay: 260 }]
  assert.deepEqual(restOf(later, 0), later)
  assert.deepEqual(restOf(later, 100), [{ ...later[0], delay: 160 }])
  assert.deepEqual(restOf(later, 860), [{ ...later[0], delay: 0, head: 600, attack: 20, sustain: 1380 }])
  assert.deepEqual(restOf(later, 300, 80), [{ ...later[0], delay: 0 }])

  class FakeSource extends FakeNode {}
  const prevSource = globalThis.AudioBufferSourceNode
  const prevFetch = globalThis.fetch
  const ctx = new FakeContext() as FakeContext & { decodeAudioData?: () => Promise<unknown> }
  ctx.createBufferSource = () => {
    const n = new FakeSource()
    ctx.nodes.push(n)
    return n
  }
  ctx.decodeAudioData = async () => ({ numberOfChannels: 2 })
  Object.assign(globalThis, { AudioBufferSourceNode: FakeSource })
  let arrive = () => {}
  globalThis.fetch = (() => new Promise((done) => { arrive = () => done({ arrayBuffer: async () => new ArrayBuffer(8) }) })) as never

  const engine = createAudioEngine(createCoreCatalog(), {
    surface: 'board',
    contextFactory: () => ctx as unknown as AudioContext,
    isCold: () => false,
  })
  const sources = () => ctx.nodes.filter((n) => n instanceof FakeSource).length
  const loads = async (file: string, lateS: number, offsetMs: number, intoMs?: number, delay = 0) => {
    const before = sources()
    engine.playRecipe([{ source: { file }, level: 1, sustain: 2000, release: 10, delay }], 1, offsetMs, 1, intoMs)
    assert.equal(sources(), before)
    ctx.currentTime += lateS
    arrive()
    await new Promise((done) => setTimeout(done, 5))
    return sources() - before
  }
  try {
    assert.equal(await loads('/on-time', 0.3, 1000), 1)
    assert.equal(await loads('/too-late', 0.3, 0), 0)
    assert.equal(await loads('/bell', 0.2, 0, undefined, 260), 1)
    assert.equal(await loads('/joined', 0.3, 0, 0), 1)
  } finally {
    engine.dispose()
    globalThis.fetch = prevFetch
    Object.assign(globalThis, { AudioBufferSourceNode: prevSource })
  }
})
