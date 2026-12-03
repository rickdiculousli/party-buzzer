import * as core from '@strudel/core'
import * as mini from '@strudel/mini'
import * as soundfonts from '@strudel/soundfonts'
import * as tonal from '@strudel/tonal'
import { transpiler } from '@strudel/transpiler'
import * as webaudio from '@strudel/webaudio'

export type Job = {
  code: string
  cycles: number
  tail: number
  rate: number
  seed: number
  maps: { source: string; alias: boolean }[]
}

export type Onset = { cycle: number; at: number; midi: number | null }
export type Output = { left: string; right: string; cps: number; onsets: Onset[]; errors: string[] }

const FONT_TYPOS: [RegExp, string][] = [[/_sf2_fible$/, '_sf2_file'], [/_sf2_fil e$/, '_sf2_file']]

const SEEDED = (seed: number) => `{
  const stream = (seed) => {
    let s = seed | 0
    return () => {
      s = (s + 0x6d2b79f5) | 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  Math.random = stream(${seed | 0})
  if (typeof registerProcessor === 'function') {
    const register = registerProcessor
    let made = 0
    globalThis.registerProcessor = (name, Processor) => register(name, class extends Processor {
      constructor(options) {
        const own = stream(${seed | 0} + 7919 * ++made)
        Math.random = own
        super(options)
        this.ownRandom = own
      }
      process(inputs, outputs, parameters) {
        Math.random = this.ownRandom
        return super.process(inputs, outputs, parameters)
      }
    })
  }
}`

const pending = new Set<Promise<unknown>>()

function track<A extends unknown[], R>(owner: object, name: string): void {
  const real = (owner as Record<string, (...args: A) => R>)[name]
  ;(owner as Record<string, unknown>)[name] = function (this: unknown, ...args: A): R {
    const result = real.apply(this, args)
    if (result instanceof Promise) {
      const done = result.catch(() => {}).finally(() => pending.delete(done))
      pending.add(done)
    }
    return result
  }
}

async function settled(): Promise<void> {
  do {
    await Promise.all(pending)
    await new Promise((r) => setTimeout(r, 0))
  } while (pending.size)
}

function fixSummingOrder(): void {
  const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode | AudioParam, output?: number, input?: number) => AudioNode | void
  const disconnect = AudioNode.prototype.disconnect as (this: AudioNode, ...args: unknown[]) => void
  const heads = new WeakMap<AudioNode, Map<number, GainNode>>()
  const joints = new WeakMap<AudioNode, { to: AudioNode; input: number; joint: GainNode }[]>()
  const headOf = (to: AudioNode, input: number): GainNode => {
    const known = heads.get(to)?.get(input)
    if (known) return known
    const first = new GainNode(to.context)
    connect.call(first, to, 0, input)
    return first
  }
  AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode | AudioParam, output: number = 0, input: number = 0) {
    if (!(to instanceof AudioNode)) return connect.call(this, to, output)
    const joint = headOf(to, input)
    const next = new GainNode(to.context)
    connect.call(next, joint)
    heads.set(to, (heads.get(to) ?? new Map()).set(input, next))
    joints.set(this, [...(joints.get(this) ?? []), { to, input, joint }])
    connect.call(this, joint, output)
    return to
  } as typeof AudioNode.prototype.connect
  AudioNode.prototype.disconnect = function (this: AudioNode, ...args: unknown[]) {
    const [to, output, input] = args as [unknown, number | undefined, number | undefined]
    if (!(to instanceof AudioNode)) return disconnect.apply(this, args)
    const mine = (joints.get(this) ?? []).filter((j) => j.to === to && (input === undefined || j.input === input))
    if (!mine.length) throw new DOMException('the given destination is not connected', 'InvalidAccessError')
    for (const j of mine) {
      try {
        if (output === undefined) disconnect.call(this, j.joint)
        else disconnect.call(this, j.joint, output)
      } catch {}
    }
  } as typeof AudioNode.prototype.disconnect
}

function base64(f: Float32Array): string {
  const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}

function midiOf(value: Record<string, unknown>): number | null {
  if (typeof value.freq === 'number') return core.freqToMidi(value.freq)
  if (typeof value.note === 'number') return value.note
  if (typeof value.note === 'string') return core.noteToMidi(value.note)
  return null
}

async function register(job: Job): Promise<void> {
  await core.evalScope(core, mini, tonal, webaudio, soundfonts)
  mini.miniAllStrings()
  webaudio.registerSynthSounds()
  webaudio.registerZZFXSounds()
  soundfonts.setSoundfontUrl(`${location.origin}/font`)
  soundfonts.registerSoundfonts()
  for (const sound of Object.values(webaudio.soundMap.get()) as { data: { fonts?: string[] } }[]) {
    const fonts = sound.data.fonts
    if (!fonts) continue
    for (const [typo, fixed] of FONT_TYPOS) fonts.forEach((f, i) => { fonts[i] = f.replace(typo, fixed) })
    while (fonts.includes('')) fonts.splice(fonts.indexOf(''), 1)
  }
  for (const { source, alias } of job.maps) {
    const map = await fetch(`/map/${source}.json`).then((r) => r.json())
    await webaudio.samples(map, `${location.origin}/sample/${source}/`)
    if (alias) await webaudio.aliasBank(`/map/${source}.alias.json`)
  }
}

export async function render(job: Job): Promise<Output> {
  new Function(SEEDED(job.seed))()
  track(window, 'fetch')
  track(BaseAudioContext.prototype, 'decodeAudioData')
  let undecoded: (e: Error) => void = () => {}
  const stuck = new Promise<never>((_, reject) => { undecoded = reject })
  const decode = BaseAudioContext.prototype.decodeAudioData
  BaseAudioContext.prototype.decodeAudioData = function (this: BaseAudioContext, ...args: Parameters<typeof decode>) {
    const result = decode.apply(this, args)
    result.catch((e: Error) => undecoded(e))
    return result
  }
  track(OfflineAudioContext.prototype, 'startRendering')
  fixSummingOrder()
  webaudio.setAudioContext(new OfflineAudioContext(2, 1, job.rate))
  await register(job)

  let failed: Error | null = null
  const repl = core.repl({ defaultOutput: () => {}, getTime: () => 0, transpiler, onEvalError: (e: Error) => { failed = e } })
  const pattern = await repl.evaluate(job.code, false)
  if (failed) throw failed
  const cps = repl.scheduler.cps as number
  if (!(cps > 0)) throw new Error(`the chart sets a tempo of ${cps} cycles a second`)

  const ac = new OfflineAudioContext(2, Math.ceil((job.cycles / cps + job.tail) * job.rate), job.rate)
  webaudio.setAudioContext(ac)
  webaudio.setSuperdoughAudioController(null)
  await ac.audioWorklet.addModule(`data:text/javascript,${encodeURIComponent(SEEDED(job.seed))}`)
  await webaudio.initAudio({})

  const haps = (pattern.queryArc(0, job.cycles, { _cps: cps }) as any[])
    .filter((hap) => hap.hasOnset())
    .sort((a, b) => a.whole.begin.valueOf() - b.whole.begin.valueOf())
  const onsets: Onset[] = []
  const errors = new Set<string>()
  for (const hap of haps) {
    hap.ensureObjectValue()
    const begin = hap.whole.begin.valueOf() as number
    onsets.push({ cycle: Math.floor(begin + 1e-9), at: begin / cps, midi: midiOf(hap.value) })
    try {
      await Promise.race([webaudio.superdough(hap.value, begin / cps, hap.duration / cps, cps, begin), stuck])
    } catch (err) {
      const said = (err as Error).message, what = `${hap.value.s ?? 'the sound'}${onsets.at(-1)!.midi === null ? '' : ` at MIDI note ${Math.round(onsets.at(-1)!.midi!)}`}`
      errors.add(/^no soundfont zone found/.test(said) ? `${what} has no recording` : (err as Error).name === 'EncodingError' ? `${what} has a recording that does not decode` : said)
    }
  }
  await settled()
  if (errors.size) return { left: '', right: '', cps, onsets, errors: [...errors] }
  const out = await ac.startRendering()
  return { left: base64(out.getChannelData(0)), right: base64(out.getChannelData(1)), cps, onsets, errors: [] }
}

Object.assign(globalThis, { band: { render } })
