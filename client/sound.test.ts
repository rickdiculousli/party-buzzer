import test from 'node:test'
import assert from 'node:assert/strict'
import { gapAfter, parseTune, spacedPlan } from './sound.ts'

test('a time survives the unit the minifier chose', () => {
  assert.equal(parseTune('1000ms', 0), 1000)
  assert.equal(parseTune('1s', 0), 1000)
  assert.equal(parseTune('0.9s', 0), 900)
  assert.equal(parseTune('240ms', 0), 240)
  assert.equal(parseTune('0s', 9), 0)
})

test('unitless dials pass straight through', () => {
  assert.equal(parseTune('0.7', 1), 0.7)
  assert.equal(parseTune('.7', 1), 0.7)
  assert.equal(parseTune('3', 1), 3)
})

test('an unset property falls back rather than becoming NaN', () => {
  assert.equal(parseTune('', 0.5), 0.5)
  assert.equal(parseTune('   ', 0.5), 0.5)
})

test('a sample cue with no onset is scheduled exactly on its slot', () => {
  const p = spacedPlan(1000, 0, 100, [0])
  assert.deepEqual(p.offsets, [0])
  assert.equal(p.free, 1100)
})

test('a cue with an onset starts earlier than its slot by exactly that much', () => {
  const p = spacedPlan(1000, 1300, 100, [120])
  assert.deepEqual(p.offsets, [180])
  assert.equal(p.free, 1400)
})

test('cues in one moment share the slot and are each pulled back by their own onset', () => {
  const p = spacedPlan(1000, 1300, 100, [0, 120])
  assert.deepEqual(p.offsets, [300, 180])
  assert.equal(p.free, 1400, 'one moment costs one gap, not one per cue')
})

test('an onset longer than the lead clamps to now rather than to the past', () => {
  const p = spacedPlan(1000, 1000, 100, [120])
  assert.deepEqual(p.offsets, [0])
})

test('the first stamp after the slam waits until the slam has cleared; later stamps keep the stagger', () => {
  let free = 0
  const heard: number[] = []
  for (const cue of ['leader', 'stamp', 'stamp'] as const) {
    const p = spacedPlan(1000, free, gapAfter([cue], 100), [0])
    heard.push(1000 + p.offsets[0])
    free = p.free
  }
  assert.deepEqual(heard, [1000, 1300, 1400])
  assert.equal(gapAfter(['stamp'], 140), 140)
  assert.equal(gapAfter(['leader'], 400), 400)
})

test('a moment arriving into a quiet room does not wait', () => {
  const p = spacedPlan(5000, 1000, 100, [0])
  assert.deepEqual(p.offsets, [0])
  assert.equal(p.free, 5100)
})

import { bedIntensity, duckOf, limiterTrim, masterGain, onGesture, play, playRecipe, playSpaced, restOf, setMix, startBed, stopBed, unlock, LIMITER } from './sound.ts'

test('the master gain is the volume, zero when muted, and never above full', () => {
  const trim = limiterTrim()
  assert.equal(masterGain({ volume: 0.5, music: true, muted: false }), 0.5 * trim)
  assert.equal(masterGain({ volume: 1, music: false, muted: false }), trim)
  assert.equal(masterGain({ volume: 0.8, music: true, muted: true }), 0)
  assert.equal(masterGain({ volume: 3, music: true, muted: false }), trim)
  assert.equal(masterGain({ volume: -1, music: true, muted: false }), 0)
  assert.equal(masterGain({ volume: NaN, music: true, muted: false }), 0)
})

test('the trim cancels the makeup gain a compressor adds for its threshold and ratio', () => {
  const full = LIMITER.threshold * (1 - 1 / LIMITER.ratio)
  assert.ok(Math.abs(20 * Math.log10(limiterTrim()) - 0.6 * full) < 1e-9)
  assert.equal(limiterTrim({ threshold: 0, ratio: 20 }), 1)
  assert.ok(limiterTrim() < 1 && limiterTrim() > 0.85)
})

test('only hero and event cues duck the music, heroes deeper', () => {
  assert.ok(duckOf('leader') < duckOf('time-up'))
  assert.ok(duckOf('leader') >= 0.5 && duckOf('time-up') <= 0.71, 'a duck is 3 to 6 dB')
  for (const cue of ['stamp', 'tick', 'join', 'open', 'poker-puft', 'nope']) assert.equal(duckOf(cue), 1)
})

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
  gain = new Param(); frequency = new Param(); Q = new Param(); offset = new Param(); playbackRate = new Param(); pan = new Param()
  threshold = new Param(); knee = new Param(); ratio = new Param(); attack = new Param(); release = new Param()
  to: FakeNode[] = []
  started = 0
  connect(to: FakeNode) { this.to.push(to); return to }
  disconnect() { this.to = [] }
  start() { this.started++ }
  stop() {}
}
class FakeSource extends FakeNode {}
class FakeSpace extends FakeNode {}
class FakeContext {
  static made: FakeContext[] = []
  state = 'suspended'
  currentTime = 0
  sampleRate = 48000
  destination = new FakeNode()
  nodes: FakeNode[] = []
  resumed = 0
  constructor() { FakeContext.made.push(this) }
  resume() { this.resumed++; this.state = 'running'; return Promise.resolve() }
  node = () => { const n = new FakeNode(); this.nodes.push(n); return n }
  createGain = this.node
  createOscillator = this.node
  createBiquadFilter = this.node
  createDynamicsCompressor = this.node
  createConstantSource = this.node
  createWaveShaper = this.node
  createStereoPanner = this.node
  createConvolver = () => { const n = new FakeSpace(); this.nodes.push(n); return n }
  createBufferSource = () => { const n = new FakeSource(); this.nodes.push(n); return n }
  createBuffer = (_: number, length: number) => ({ sampleRate: 48000, getChannelData: () => new Float32Array(length), copyToChannel: () => {} })
}
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
Object.assign(globalThis, { AudioContext: FakeContext, AudioBufferSourceNode: FakeSource, document: page })
const graph = () => {
  const ac = FakeContext.made[0]
  const [limiter, master, sfx, music] = ac.nodes
  return { ac, limiter, master, sfx, music }
}
const last = (p: Param, kind: string) => p.log.filter((e) => e[0] === kind).at(-1)!

test('a cue asked for before the first gesture is dropped, not queued for it', () => {
  const activation = { hasBeenActive: false }
  Object.defineProperty(globalThis, 'navigator', { value: { userActivation: activation }, configurable: true })
  play('leader')
  playSpaced('stamp')
  assert.equal(FakeContext.made.length, 0, 'a context was made to queue a cue nobody can hear yet')
  activation.hasBeenActive = true
})

test('a gesture callback runs once, after the context exists, and its cleanup unhooks it', () => {
  let ran = 0
  const off = onGesture(() => { ran++ })
  onGesture(() => { ran += 10 })()
  assert.equal(FakeContext.made.length, 0, 'a context was made before any gesture')
  page.dispatchEvent(new Event('keydown'))
  page.dispatchEvent(new Event('pointerdown'))
  page.dispatchEvent(new Event('touchend'))
  assert.equal(ran, 1)
  assert.equal(FakeContext.made.length, 1)
  off()
})

test('one context for the page: unlock resumes it and never replaces it, on a gesture or a return to view', () => {
  const { ac } = graph()
  assert.equal(unlock(), ac as unknown as AudioContext)
  for (const state of ['suspended', 'interrupted']) {
    ac.state = state
    const before = ac.resumed
    page.dispatchEvent(new Event('visibilitychange'))
    assert.equal(ac.resumed, before + 1, `a ${state} context was not resumed on return`)
    ac.state = state
    page.dispatchEvent(new Event('touchend'))
    assert.equal(ac.resumed, before + 2, `a ${state} context was not resumed by a later gesture`)
  }
  assert.equal(FakeContext.made.length, 1)
})

test('the graph is cues and beds into two buses, a limiter, then the master', () => {
  const { ac, limiter, master, sfx, music } = graph()
  assert.deepEqual(sfx.to, [limiter])
  assert.deepEqual(music.to, [limiter])
  assert.deepEqual(limiter.to, [master])
  assert.deepEqual(master.to, [ac.destination])
  assert.equal(limiter.threshold.value, LIMITER.threshold)
  const before = ac.nodes.length
  play('tick')
  const made = ac.nodes.slice(before)
  assert.ok(made.length > 0)
  assert.ok(made.every((n) => !n.to.includes(ac.destination)), 'a cue voice bypassed the buses')
  assert.ok(made.some((n) => n.to.includes(sfx)))
})

test('setMix glides the master and never jumps it', () => {
  const { ac, master } = graph()
  ac.currentTime = 2
  setMix({ volume: 0.25, music: true, muted: false })
  assert.deepEqual(last(master.gain, 'target'), ['target', 0.25 * limiterTrim(), 2])
  setMix({ volume: 0.25, music: true, muted: true })
  assert.deepEqual(last(master.gain, 'target'), ['target', 0, 2])
  assert.equal(master.gain.log.filter((e) => e[0] === 'set').length, 0)
  setMix({ volume: 1, music: true, muted: false })
})

test('a hero cue dips the music bus and lets it back after the cue', () => {
  const { ac, music } = graph()
  ac.currentTime = 10
  play('leader')
  const [down, back] = music.gain.log.filter((e) => e[0] === 'target').slice(-2)
  assert.deepEqual(down, ['target', duckOf('leader'), 10])
  assert.equal(back[1], 1)
  assert.ok(back[2] > 10.5 && back[2] < 11.2, `the music comes back at ${back[2]}`)
  const before = music.gain.log.length
  play('stamp')
  assert.equal(music.gain.log.length, before, 'a foley cue ducked the music')
})

test('a bed starts once, follows the music switch, and stops doing work when it is off', () => {
  const { ac, music } = graph()
  const beds = () => ac.nodes.filter((n) => n.to.includes(music) && !(n instanceof FakeSpace))
  const before = beds().length
  bedIntensity(1)
  startBed('groove')
  startBed('groove')
  assert.equal(beds().length, before + 1, 'the same bed was started twice')
  setMix({ volume: 1, music: false, muted: false })
  const quiet = ac.nodes.length
  ac.currentTime += 5
  return new Promise<void>((done) => setTimeout(() => {
    assert.equal(ac.nodes.length, quiet, 'the scheduler kept working with music off')
    setMix({ volume: 1, music: true, muted: false })
    assert.equal(beds().length, before + 2, 'the wanted bed did not come back with the music')
    startBed('tension')
    assert.equal(beds().length, before + 3)
    stopBed()
    setMix({ volume: 1, music: true, muted: false })
    assert.equal(beds().length, before + 3, 'a stopped bed came back')
    done()
  }, 60))
})

test('a sound joined partway plays what is left of it', () => {
  const whole = [{ source: { file: 'a' }, level: 1, sustain: 2000, release: 10, gain: 0.2 }]
  assert.deepEqual(restOf(whole, 600), [{ ...whole[0], delay: 0, head: 600, attack: 20, sustain: 1380 }])
  assert.deepEqual(restOf(whole, 1990), [])
  const later = [{ ...whole[0]!, delay: 260 }]
  assert.deepEqual(restOf(later, 0), later)
  assert.deepEqual(restOf(later, 100), [{ ...later[0], delay: 160 }], 'a part still to come keeps its place')
  assert.deepEqual(restOf(later, 860), [{ ...later[0], delay: 0, head: 600, attack: 20, sustain: 1380 }])
  assert.deepEqual(restOf(later, 300, 80), [{ ...later[0], delay: 0 }], 'a part just due still gets its attack')
})

test('a cue whose file is still loading waits for it, and joins late only when it may', async () => {
  const ac = unlock() as unknown as FakeContext & { decodeAudioData?: unknown }
  const real = globalThis.fetch
  let arrive = () => {}
  globalThis.fetch = (() => new Promise((done) => { arrive = () => done({ arrayBuffer: async () => new ArrayBuffer(8) }) })) as never
  ac.decodeAudioData = async () => ({ numberOfChannels: 2 })
  const sources = () => ac.nodes.filter((n) => n instanceof FakeSource).length
  const loads = async (file: string, lateS: number, offsetMs: number, intoMs?: number, delay = 0) => {
    const before = sources()
    playRecipe([{ source: { file }, level: 1, sustain: 2000, release: 10, delay }], 1, offsetMs, 1, intoMs)
    assert.equal(sources(), before)
    ac.currentTime += lateS
    arrive()
    await new Promise((done) => setTimeout(done, 5))
    return sources() - before
  }
  assert.equal(await loads('/on-time', 0.3, 1000), 1)
  assert.equal(await loads('/too-late', 0.3, 0), 0, 'a tap 300 ms late is worse than none')
  assert.equal(await loads('/bell', 0.2, 0, undefined, 260), 1, 'a bell due after its thud is not late yet')
  assert.equal(await loads('/joined', 0.3, 0, 0), 1, 'a reveal joins its home chord partway')
  const oscillators = ac.nodes.length
  playRecipe([{ source: { file: '/slow' }, level: 1, sustain: 2000, release: 10 }, { source: 'sine', freq: 100, level: 1, sustain: 50 }])
  assert.ok(ac.nodes.slice(oscillators).some((n) => n.started), 'a buzz sounds at once without the part still loading')
  arrive()
  globalThis.fetch = real
})
