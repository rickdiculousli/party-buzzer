import { execFileSync } from 'node:child_process'
import { encodeWav } from '../qa/bench/audio.ts'
import type { Pcm } from '../qa/bench/dsp.ts'
import type { Loop } from '../../client/band/groove.ts'

const PAN = /\.pan\((?:"[^"]*"|[^)]*)\)/g

export function alone(text: string, layer: string, dryPan = false): string {
  return text.split(/\n\n/).map((block) => {
    const m = block.match(/^([a-z_]+):/)
    if (!m) return block
    if (m[1] !== layer) return `_${block}`
    return dryPan ? block.replace(PAN, '') : block
  }).join('\n\n')
}

export const codeOf = (text: string, loop: Loop) => alone(text, loop.name, typeof loop.pan === 'number')

export function loopOf(pcm: Pcm, cycleS: number, cycles: number, loop: Loop): Pcm {
  const whole = Math.round(cycleS * cycles * pcm.rate), n = Math.round(cycleS * loop.bars * pcm.rate)
  const fold = (x: Float32Array) => {
    const y = x.slice(0, whole)
    for (let i = whole; i < x.length; i++) y[(i - whole) % whole] += x[i]
    return y.slice(0, n)
  }
  const left = fold(pcm.left), right = fold(pcm.right)
  if (loop.pan !== 'stereo') { const m = left.map((v, i) => (v + right[i]) / 2); return { rate: pcm.rate, left: m, right: m } }
  return { rate: pcm.rate, left, right }
}

export function encodeFlac(p: Pcm, channels: 1 | 2): Buffer {
  return execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-compression_level', '8', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-f', 'flac', 'pipe:1'], { input: encodeWav(p, channels), maxBuffer: 1 << 28 })
}
