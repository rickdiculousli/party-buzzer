export const LIFT = 4
const LEAD = 0.04
const FADE = 0.012
const KEEP = 32
const FETCHES = 4

export type Send = { space: string; gain: number; post: boolean }
export type Placing = { pan?: number; send?: Send }
type Layer = { url: string | null; gain: number; node: AudioBufferSourceNode | null; amp: GainNode | null; playing: string | null; turn: number; faded: number; placing: Placing; out: AudioNode | null; tap: GainNode | null }

let ctx: AudioContext | null = null
let master: GainNode | null = null
let loop = 1
let origin = 0
let running = false
let note: AudioBufferSourceNode | null = null
let queue: string[] = []
let fetching = 0
const layers = new Map<string, Layer>()
const spaces = new Map<string, { input: GainNode; reverb: ConvolverNode | null }>()
const bytes = new Map<string, Promise<ArrayBuffer>>()
const decoded = new Map<string, Promise<AudioBuffer>>()
const listeners = new Set<() => void>()

const changed = () => { for (const fn of listeners) fn() }

export function listen(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = LIFT
    master.connect(ctx.destination)
  }
  return ctx
}

function fetchBytes(url: string): Promise<ArrayBuffer> {
  let b = bytes.get(url)
  if (!b) {
    b = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} ${url}`))))
    b.catch(() => bytes.delete(url))
    bytes.set(url, b)
  }
  return b
}

export function load(url: string): Promise<AudioBuffer> {
  let d = decoded.get(url)
  if (d) {
    decoded.delete(url)
    decoded.set(url, d)
    return d
  }
  const ac = audio()
  d = fetchBytes(url).then((b) => ac.decodeAudioData(b.slice(0)))
  d.catch(() => decoded.delete(url))
  decoded.set(url, d)
  const keep = new Set([...layers.values()].flatMap((l) => [l.url, l.playing]))
  for (const old of decoded.keys()) {
    if (decoded.size <= KEEP) break
    if (!keep.has(old) && old !== url) decoded.delete(old)
  }
  return d
}

function pump(): void {
  while (fetching < FETCHES && queue.length) {
    const url = queue.shift()!
    if (bytes.has(url)) continue
    fetching++
    void fetchBytes(url).catch(() => {}).finally(() => { fetching--; pump() })
  }
}

export function ahead(fetchFirst: string[], decodeNow: string[]): void {
  queue = [...new Set(fetchFirst)].filter((u) => !bytes.has(u))
  pump()
  for (const u of decodeNow.slice(0, KEEP - 8)) void load(u).catch(() => {})
}

export const position = () => (ctx && running ? (((ctx.currentTime - origin) % loop) + loop) % loop : 0)
export const isRunning = () => running
export const layerOf = (name: string) => ({ wanted: layers.get(name)?.url ?? null, playing: layers.get(name)?.playing ?? null })

function start(name: string, l: Layer, buf: AudioBuffer, url: string): void {
  const ac = audio(), at = ac.currentTime + LEAD
  const node = ac.createBufferSource(), amp = ac.createGain()
  node.buffer = buf
  node.loop = true
  node.loopEnd = Math.min(loop, buf.duration)
  amp.gain.value = 0
  amp.gain.setValueAtTime(0, at)
  amp.gain.linearRampToValueAtTime(l.gain, at + FADE)
  l.faded = at + FADE
  let out: AudioNode = node.connect(amp)
  if (l.placing.pan !== undefined) {
    const pan = ac.createStereoPanner()
    pan.pan.value = l.placing.pan * 2 - 1
    out = amp.connect(pan)
  }
  out.connect(master!)
  node.start(at, (((at - origin) % loop) + loop) % loop % node.loopEnd)
  release(l)
  l.node = node
  l.amp = amp
  l.out = out
  wire(l)
  l.playing = url
  layers.set(name, l)
  changed()
}

function spaceOf(name: string): GainNode {
  let s = spaces.get(name)
  if (!s) {
    s = { input: audio().createGain(), reverb: null }
    spaces.set(name, s)
  }
  return s.input
}

function wire(l: Layer): void {
  l.tap?.disconnect()
  l.tap = null
  const send = l.placing.send
  if (!send || !l.amp || !l.out) return
  const tap = audio().createGain()
  tap.gain.value = send.gain
  if (!send.post) {
    tap.channelCount = 1
    tap.channelCountMode = 'explicit'
  }
  ;(send.post ? l.out : l.amp).connect(tap).connect(spaceOf(send.space))
  l.tap = tap
}

export function setSpace(name: string, buffer: AudioBuffer | null): void {
  const ac = audio(), input = spaceOf(name), s = spaces.get(name)!, old = s.reverb
  s.reverb = null
  if (buffer) {
    const reverb = ac.createConvolver()
    reverb.normalize = false
    reverb.buffer = buffer
    input.connect(reverb).connect(master!)
    s.reverb = reverb
  }
  if (old) {
    input.disconnect(old)
    setTimeout(() => old.disconnect(), 8000)
  }
}

export function bufferOf(sides: Float32Array[], rate: number): AudioBuffer {
  const b = audio().createBuffer(sides.length, sides[0].length, rate)
  sides.forEach((x, c) => b.copyToChannel(x as Float32Array<ArrayBuffer>, c))
  return b
}

export const decode = (bytes: ArrayBuffer) => audio().decodeAudioData(bytes)
export const sampleRate = () => audio().sampleRate

function release(l: Layer): void {
  l.tap?.disconnect()
  l.tap = null
  if (!l.node || !l.amp || !ctx) return
  const at = ctx.currentTime + LEAD
  l.amp.gain.cancelScheduledValues(at)
  l.amp.gain.setValueAtTime(l.amp.gain.value, at)
  l.amp.gain.linearRampToValueAtTime(0, at + FADE)
  l.node.stop(at + FADE + 0.01)
  l.node = null
  l.amp = null
  l.playing = null
}

function sync(name: string, l: Layer): void {
  if (!running || !l.url) {
    if (l.playing) { release(l); changed() }
    return
  }
  if (l.playing === l.url) {
    l.amp!.gain.setTargetAtTime(l.gain, Math.max(ctx!.currentTime, l.faded), FADE)
    return
  }
  const url = l.url, turn = ++l.turn
  void load(url).then((buf) => { if (turn === l.turn && running && l.url === url) start(name, l, buf, url) }).catch(() => {})
}

export function setLayer(name: string, url: string | null, gain = 1, placing: Placing = {}): void {
  const l = layers.get(name) ?? { url: null, gain: 1, node: null, amp: null, playing: null, turn: 0, faded: 0, placing: {}, out: null, tap: null }
  const moved = l.url !== url, resent = JSON.stringify(l.placing.send) !== JSON.stringify(placing.send)
  l.url = url
  l.gain = gain
  l.placing = placing
  layers.set(name, l)
  if (resent && l.playing === l.url) wire(l)
  sync(name, l)
  if (moved) changed()
}

export function play(seconds: number): void {
  const ac = audio()
  void ac.resume()
  stopNote()
  loop = seconds
  if (running) return
  running = true
  origin = ac.currentTime + LEAD
  for (const [name, l] of layers) sync(name, l)
  changed()
}

export function stop(): void {
  running = false
  for (const l of layers.values()) {
    l.turn++
    release(l)
  }
  stopNote()
  changed()
}

export function reset(): void {
  stop()
  layers.clear()
}

function stopNote(): void {
  try {
    note?.stop()
  } catch {}
  note = null
}

export function playNote(url: string, from: number, length: number, gain: number, done: () => void): void {
  stop()
  const ac = audio()
  void ac.resume()
  void load(url).then((buf) => {
    if (running) return
    stopNote()
    const node = ac.createBufferSource(), amp = ac.createGain()
    node.buffer = buf
    amp.gain.value = gain
    node.connect(amp).connect(master!)
    node.onended = () => { if (note === node) { note = null; done() } }
    node.start(ac.currentTime + 0.01, from, length)
    note = node
  }).catch(done)
}
