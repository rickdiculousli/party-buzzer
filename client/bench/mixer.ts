export const LIFT = 4
const LEAD = 0.04
const FADE = 0.012
const KEEP = 40

type Layer = { url: string | null; gain: number; node: AudioBufferSourceNode | null; amp: GainNode | null; playing: string | null; turn: number }
export type Sounding = { layer: string; url: string; gain: number; offset: number }

let ctx: AudioContext | null = null
let master: GainNode | null = null
let loop = 1
let origin = 0
let running = false
let note: AudioBufferSourceNode | null = null
const layers = new Map<string, Layer>()
const buffers = new Map<string, Promise<AudioBuffer>>()

function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = LIFT
    master.connect(ctx.destination)
  }
  void ctx.resume()
  return ctx
}

export function load(url: string): Promise<AudioBuffer> {
  let b = buffers.get(url)
  if (!b) {
    const ac = audio()
    b = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} ${url}`)))).then((bytes) => ac.decodeAudioData(bytes))
    b.catch(() => buffers.delete(url))
    buffers.set(url, b)
    const wanted = new Set([...layers.values()].map((l) => l.url))
    for (const old of buffers.keys()) if (buffers.size > KEEP && !wanted.has(old) && old !== url) buffers.delete(old)
  }
  return b
}

export const position = () => (ctx && running ? (((ctx.currentTime - origin) % loop) + loop) % loop : 0)
export const isRunning = () => running

function start(name: string, l: Layer, buf: AudioBuffer, url: string): void {
  const ac = audio(), at = ac.currentTime + LEAD
  const node = ac.createBufferSource(), amp = ac.createGain()
  node.buffer = buf
  node.loop = true
  node.loopEnd = Math.min(loop, buf.duration)
  amp.gain.setValueAtTime(0, at)
  amp.gain.linearRampToValueAtTime(l.gain, at + FADE)
  node.connect(amp).connect(master!)
  node.start(at, (((at - origin) % loop) + loop) % loop)
  release(l)
  l.node = node
  l.amp = amp
  l.playing = url
  layers.set(name, l)
}

function release(l: Layer): void {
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
    release(l)
    return
  }
  if (l.playing === l.url) {
    l.amp!.gain.setTargetAtTime(l.gain, ctx!.currentTime, FADE)
    return
  }
  const url = l.url, turn = ++l.turn
  void load(url).then((buf) => { if (turn === l.turn && running && l.url === url) start(name, l, buf, url) }).catch(() => {})
}

export function setLayer(name: string, url: string | null, gain = 1): void {
  const l = layers.get(name) ?? { url: null, gain: 1, node: null, amp: null, playing: null, turn: 0 }
  l.url = url
  l.gain = gain
  layers.set(name, l)
  sync(name, l)
}

export function play(seconds: number): void {
  const ac = audio()
  stopNote()
  loop = seconds
  if (running) return
  running = true
  origin = ac.currentTime + LEAD
  for (const [name, l] of layers) sync(name, l)
}

export function stop(): void {
  running = false
  for (const l of layers.values()) {
    l.turn++
    release(l)
  }
  stopNote()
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

export function sounding(): Sounding[] {
  return [...layers.entries()].flatMap(([layer, l]) => (l.node && l.playing ? [{ layer, url: l.playing, gain: l.amp!.gain.value, offset: position() }] : []))
}
