import type { Pcm } from '../qa/bench/dsp.ts'

export function encodeFloatWav(p: Pcm, channels: 1 | 2 = 2): Buffer {
  const frames = p.left.length, block = channels * 4
  const out = Buffer.alloc(44 + frames * block)
  out.write('RIFF', 0, 'ascii')
  out.writeUInt32LE(36 + frames * block, 4)
  out.write('WAVEfmt ', 8, 'ascii')
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(3, 20)
  out.writeUInt16LE(channels, 22)
  out.writeUInt32LE(p.rate, 24)
  out.writeUInt32LE(p.rate * block, 28)
  out.writeUInt16LE(block, 32)
  out.writeUInt16LE(32, 34)
  out.write('data', 36, 'ascii')
  out.writeUInt32LE(frames * block, 40)
  for (let i = 0; i < frames; i++) {
    out.writeFloatLE(p.left[i], 44 + i * block)
    if (channels === 2) out.writeFloatLE(p.right[i], 48 + i * block)
  }
  return out
}
