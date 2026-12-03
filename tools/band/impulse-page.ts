import * as core from '@strudel/core'
import * as mini from '@strudel/mini'
import { transpiler } from '@strudel/transpiler'
import * as webaudio from '@strudel/webaudio'

export type Room = { roomsize: number; roomfade: number; roomlp: number; roomdim: number; amount: number }

function seed(n: number): void {
  let s = n | 0
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

async function roomOf(shared: string): Promise<Room> {
  await core.evalScope(core, mini, webaudio)
  mini.miniAllStrings()
  let failed: Error | null = null
  const repl = core.repl({ defaultOutput: () => {}, getTime: () => 0, transpiler, onEvalError: (e: Error) => { failed = e } })
  const pattern = await repl.evaluate(`${shared}\n\n$: n(0).roomsize(tuneRoom.roomsize).roomfade(tuneRoom.roomfade).roomlp(tuneRoom.roomlp).roomdim(tuneRoom.roomdim).gain(tuneRoom.amount)`, false)
  if (failed) throw failed
  const v = (pattern.queryArc(0, 1)[0] as { value: Record<string, number> }).value
  return { roomsize: v.roomsize, roomfade: v.roomfade, roomlp: v.roomlp, roomdim: v.roomdim, amount: v.gain }
}

function base64(f: Float32Array): string {
  const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}

async function impulse(room: Room, rate: number, n: number): Promise<{ left: string; right: string }> {
  seed(n)
  const ac = new OfflineAudioContext(2, Math.ceil(room.roomsize * 1.5 * rate) + 1, rate) as OfflineAudioContext & { createReverb(d: number, fade: number, lp: number, dim: number): ConvolverNode }
  const reverb = ac.createReverb(room.roomsize, room.roomfade, room.roomlp, room.roomdim)
  while (!reverb.buffer) await new Promise((done) => setTimeout(done, 5))
  const click = ac.createBuffer(1, 1, rate)
  click.getChannelData(0)[0] = room.amount
  const source = ac.createBufferSource()
  source.buffer = click
  source.connect(reverb).connect(ac.destination)
  source.start(0)
  const out = await ac.startRendering()
  return { left: base64(out.getChannelData(0)), right: base64(out.getChannelData(1)) }
}

Object.assign(globalThis, { bandRoom: { roomOf, impulse } })
