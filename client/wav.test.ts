import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeWav, hasVoiceEnergy } from './wav.ts'

test('the header is a well-formed mono 16-bit WAV at the given rate', () => {
  const buf = encodeWav(new Float32Array([0, 0.5, -0.5]), 16000)
  const v = new DataView(buf)
  const str = (off: number, n: number) =>
    String.fromCharCode(...new Uint8Array(buf, off, n))
  assert.equal(str(0, 4), 'RIFF')
  assert.equal(v.getUint32(4, true), 36 + 6)
  assert.equal(str(8, 4), 'WAVE')
  assert.equal(str(12, 4), 'fmt ')
  assert.equal(v.getUint16(20, true), 1, 'PCM')
  assert.equal(v.getUint16(22, true), 1, 'mono')
  assert.equal(v.getUint32(24, true), 16000)
  assert.equal(str(36, 4), 'data')
  assert.equal(v.getUint32(40, true), 6)
  assert.equal(buf.byteLength, 44 + 6)
})

test('samples clamp and scale to 16-bit', () => {
  const buf = encodeWav(new Float32Array([1, -1, 2, -2]), 8000)
  const pcm = new Int16Array(buf, 44)
  assert.deepEqual([...pcm], [32767, -32768, 32767, -32768])
})

test('hasVoiceEnergy ignores pre-roll chatter and silent or click-only holds, while passing sustained speech', () => {
  const rate = 16000
  const preRoll = rate / 2
  const held = rate / 2
  const silent = new Float32Array(preRoll + held)
  for (let i = 0; i < preRoll; i++) silent[i] = 0.25 * Math.sin(i * 0.1)
  assert.equal(hasVoiceEnergy(silent, rate, preRoll), false, 'loud pre-roll alone does not count')

  const clickOnly = new Float32Array(preRoll + held)
  for (let i = 0; i < 80; i++) clickOnly[preRoll + 1000 + i] = 0.5
  assert.equal(hasVoiceEnergy(clickOnly, rate, preRoll), false, 'a single-frame tap click is ignored')

  const quietVoice = new Float32Array(preRoll + held)
  for (let i = 0; i < rate * 0.12; i++) quietVoice[preRoll + 500 + i] = 0.01 * Math.sin(i * 0.15)
  assert.equal(hasVoiceEnergy(quietVoice, rate, preRoll), true, 'quiet sustained speech passes')
})
