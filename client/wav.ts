export function encodeWav(samples: Float32Array, rate: number): ArrayBuffer {
  const pcm = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  const buf = new ArrayBuffer(44 + pcm.byteLength)
  const v = new DataView(buf)
  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i))
  }
  str(0, 'RIFF')
  v.setUint32(4, 36 + pcm.byteLength, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, pcm.byteLength, true)
  new Int16Array(buf, 44).set(pcm)
  return buf
}

export const CLIENT_MIN_VOICE_RMS = 0.003

export function hasVoiceEnergy(samples: Float32Array, rate: number, fromIndex = 0): boolean {
  const start = Math.max(0, Math.min(samples.length, fromIndex))
  const len = samples.length - start
  const frame = Math.max(1, Math.floor(rate * 0.02))
  const hop = Math.max(1, Math.floor(rate * 0.01))
  if (len < frame) return false
  const count = 1 + Math.floor((len - frame) / hop)
  const rms = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const off = start + i * hop
    let sum = 0
    for (let j = 0; j < frame; j++) {
      const s = samples[off + j]
      sum += s * s
    }
    rms[i] = Math.sqrt(sum / frame)
  }
  const win = Math.min(5, count)
  if (win < 3) {
    for (let i = 0; i < count; i++) {
      if (rms[i] >= CLIENT_MIN_VOICE_RMS) return true
    }
    return false
  }
  const half = Math.floor(win / 2)
  const slice = new Float32Array(win)
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < win; k++) {
      const idx = Math.max(0, Math.min(count - 1, i - half + k))
      slice[k] = rms[idx]
    }
    slice.sort()
    if (slice[half] >= CLIENT_MIN_VOICE_RMS) return true
  }
  return false
}
