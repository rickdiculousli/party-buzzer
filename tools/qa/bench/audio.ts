import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Pcm } from './dsp.ts'

export function encodeWav(p: Pcm, channels: 1 | 2 = 2): Buffer {
  const frames = p.left.length, block = channels * 2
  const out = Buffer.alloc(44 + frames * block)
  out.write('RIFF', 0, 'ascii')
  out.writeUInt32LE(36 + frames * block, 4)
  out.write('WAVEfmt ', 8, 'ascii')
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(channels, 22)
  out.writeUInt32LE(p.rate, 24)
  out.writeUInt32LE(p.rate * block, 28)
  out.writeUInt16LE(block, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36, 'ascii')
  out.writeUInt32LE(frames * block, 40)
  const put = (v: number, at: number) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), at)
  for (let i = 0; i < frames; i++) {
    put(p.left[i], 44 + i * block)
    if (channels === 2) put(p.right[i], 46 + i * block)
  }
  return out
}

export function decodeWav(buf: Buffer): Pcm {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a RIFF WAVE file')
  let format = 0, channels = 0, rate = 0, bits = 0, data: Buffer | null = null
  for (let at = 12; at + 8 <= buf.length;) {
    const id = buf.toString('ascii', at, at + 4), size = buf.readUInt32LE(at + 4)
    if (id === 'fmt ') {
      format = buf.readUInt16LE(at + 8)
      channels = buf.readUInt16LE(at + 10)
      rate = buf.readUInt32LE(at + 12)
      bits = buf.readUInt16LE(at + 22)
      if (format === 0xfffe) format = buf.readUInt16LE(at + 32)
    } else if (id === 'data') data = buf.subarray(at + 8, Math.min(buf.length, at + 8 + size))
    at += 8 + size + (size & 1)
  }
  if (!data || !channels || !rate) throw new Error('WAVE file has no fmt or data chunk')
  const bytes = bits / 8
  const read: (at: number) => number =
    format === 3 && bits === 32 ? (at) => data.readFloatLE(at)
    : format === 3 && bits === 64 ? (at) => data.readDoubleLE(at)
    : format === 1 && bits === 8 ? (at) => (data.readUInt8(at) - 128) / 128
    : format === 1 && bits === 16 ? (at) => data.readInt16LE(at) / 32768
    : format === 1 && bits === 24 ? (at) => data.readIntLE(at, 3) / 8388608
    : format === 1 && bits === 32 ? (at) => data.readInt32LE(at) / 2147483648
    : (() => { throw new Error(`WAVE format ${format} at ${bits} bits is not read here`) })()
  const frames = Math.floor(data.length / (bytes * channels))
  const left = new Float32Array(frames)
  const right = channels > 1 ? new Float32Array(frames) : left
  for (let i = 0; i < frames; i++) {
    left[i] = read(i * bytes * channels)
    if (channels > 1) right[i] = read(i * bytes * channels + bytes)
  }
  return { rate, left, right }
}

export function decodeWith(ffmpeg: string, path: string, rate = 48_000): Pcm {
  const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', String(rate), 'pipe:1'], { maxBuffer: 1 << 30 })
  const frames = Math.floor(raw.length / 8)
  const left = new Float32Array(frames), right = new Float32Array(frames)
  let same = true
  for (let i = 0; i < frames; i++) {
    left[i] = raw.readFloatLE(i * 8)
    right[i] = raw.readFloatLE(i * 8 + 4)
    if (left[i] !== right[i]) same = false
  }
  return { rate, left, right: same ? left : right }
}

export function load(path: string): Pcm {
  if (/\.wav$/i.test(path)) {
    try {
      return decodeWav(readFileSync(path))
    } catch {}
  }
  return decodeWith('ffmpeg', path)
}

export function loadKept(path: string, dir: string): Pcm {
  if (/\.wav$/i.test(path)) return load(path)
  const rate = 48_000, kept = join(dir, `${createHash('sha256').update(readFileSync(path)).digest('hex')}.f32`)
  try {
    const b = readFileSync(kept), [channels] = new Float32Array(b.buffer, b.byteOffset, 1), all = new Float32Array(b.buffer.slice(b.byteOffset + 4, b.byteOffset + b.length))
    const left = channels === 1 ? all : all.slice(0, all.length / 2)
    return { rate, left, right: channels === 1 ? left : all.slice(all.length / 2) }
  } catch {}
  const pcm = decodeWith('ffmpeg', path, rate), part = `${kept}.${process.pid}`
  mkdirSync(dir, { recursive: true })
  writeFileSync(part, Buffer.concat([Float32Array.of(pcm.left === pcm.right ? 1 : 2), pcm.left, ...(pcm.left === pcm.right ? [] : [pcm.right])].map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength))))
  renameSync(part, kept)
  return pcm
}

export function trim(p: Pcm, floor = 1e-4, padMs = 50): Pcm {
  let last = 0
  for (let i = p.left.length - 1; i >= 0; i--) if (Math.abs(p.left[i]) > floor || Math.abs(p.right[i]) > floor) { last = i; break }
  const end = Math.min(p.left.length, last + Math.round((padMs * p.rate) / 1000))
  const left = p.left.slice(0, end)
  return { rate: p.rate, left, right: p.left === p.right ? left : p.right.slice(0, end) }
}
