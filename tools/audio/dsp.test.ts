import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../shared/random.ts'
import { MODEL, RATE, fft, iso226, loudness, realFft, shortTerm } from './dsp.ts'

const random = mulberry32(7)
const rand = (n: number) => Float64Array.from({ length: n }, () => random() * 2 - 1)
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a}, not ${b}`)

function slowDft(re: Float64Array, im: Float64Array, k: number): [number, number] {
  let r = 0
  let i = 0
  for (let t = 0; t < re.length; t++) {
    const a = (-2 * Math.PI * ((k * t) % re.length)) / re.length
    r += re[t]! * Math.cos(a) - im[t]! * Math.sin(a)
    i += re[t]! * Math.sin(a) + im[t]! * Math.cos(a)
  }
  return [r, i]
}

for (const n of [1, 2, 4, 8, 16, 32, 512, 1024]) {
  test(`an fft of ${n} is the transform by its definition, and its inverse undoes it`, () => {
    const re = rand(n)
    const im = rand(n)
    const fr = re.slice()
    const fi = im.slice()
    fft(fr, fi)
    for (let k = 0; k < n; k++) {
      const [r, i] = slowDft(re, im, k)
      near(fr[k]!, r, `real ${k}`)
      near(fi[k]!, i, `imaginary ${k}`)
    }
    fft(fr, fi, true)
    for (let t = 0; t < n; t++) {
      near(fr[t]!, re[t]!, `sample ${t}`)
      near(fi[t]!, im[t]!, `imaginary sample ${t}`)
    }
  })
}

test('a real fft gives the first half of the whole one', () => {
  for (const n of [2, 4, 8, 256, 2048]) {
    const re = rand(n)
    const im = new Float64Array(n)
    const hr = re.slice()
    const hi = rand(n)
    fft(re, im)
    realFft(hr, hi)
    for (let k = 0; k <= n / 2; k++) {
      near(hr[k]!, re[k]!, `real ${k} of ${n}`)
      near(hi[k]!, im[k]!, `imaginary ${k} of ${n}`)
    }
  }
})

test('an fft that is not a power of two is refused', () => {
  assert.throws(() => fft(new Float64Array(12), new Float64Array(12)), /power of two/)
})

function tone(hz: number[], spl: number, ms: number, rampMs = 5): Float32Array {
  const n = Math.round((ms / 1000) * RATE)
  const pad = RATE / 10
  const r = Math.round((rampMs / 1000) * RATE)
  const amp = 10 ** ((spl - MODEL.fullScaleSpl) / 20) / Math.sqrt(hz.length)
  const x = new Float32Array(n + 2 * pad)
  for (let i = 0; i < n; i++) {
    const g = i < r ? 0.5 - 0.5 * Math.cos((Math.PI * i) / r) : i > n - r ? 0.5 - 0.5 * Math.cos((Math.PI * (n - i)) / r) : 1
    let v = 0
    for (const f of hz) v += Math.sin((2 * Math.PI * f * i) / RATE)
    x[pad + i] = amp * g * v
  }
  return x
}

function noise(spl: number, pink: boolean): Float32Array {
  let seed = 7
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return (seed + 0.5) / 2 ** 32
  }
  const n = RATE
  const raw = new Float64Array(n)
  const b = new Float64Array(7)
  for (let i = 0; i < n; i++) {
    const w = Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
    if (!pink) {
      raw[i] = w
      continue
    }
    b[0] = 0.99886 * b[0]! + w * 0.0555179
    b[1] = 0.99332 * b[1]! + w * 0.0750759
    b[2] = 0.969 * b[2]! + w * 0.153852
    b[3] = 0.8665 * b[3]! + w * 0.3104856
    b[4] = 0.55 * b[4]! + w * 0.5329522
    b[5] = -0.7616 * b[5]! - w * 0.016898
    raw[i] = b[0]! + b[1]! + b[2]! + b[3]! + b[4]! + b[5]! + b[6]! + w * 0.5362
    b[6] = w * 0.115926
  }
  const power = raw.reduce((sum, v) => sum + v * v, 0) / n
  const g = 10 ** ((spl - MODEL.fullScaleSpl) / 20) / Math.SQRT2 / Math.sqrt(power)
  return Float32Array.from(raw, (v, i) => v * g * Math.min(1, i / 480, (n - i) / 480))
}

const phon = (x: Float32Array) => loudness(x, x, RATE).phon
const sone = (x: Float32Array) => loudness(x, x, RATE).sone

function matching(make: (spl: number) => Float32Array, target: number): number {
  let lo = 0
  let hi = 120
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (phon(make(mid)) < target) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

test('a 1 kHz tone at 40 dB SPL is 40 phon and 1 sone, and its loudness doubles for every 10 dB above', () => {
  assert.ok(Math.abs(phon(tone([1000], 40, 500)) - 40) < 0.3)
  assert.ok(Math.abs(sone(tone([1000], 40, 500)) - 1) < 0.03)
  for (const spl of [40, 50, 60, 70]) {
    const ratio = sone(tone([1000], spl + 10, 500)) / sone(tone([1000], spl, 500))
    assert.ok(ratio > 1.9 && ratio < 2.25, `${spl} to ${spl + 10} dB multiplies loudness by ${ratio}`)
  }
})

test('tones at 100 Hz and at 3 to 4 kHz on an ISO 226 equal-loudness contour read that contour within 2.5 phon', () => {
  for (const hz of [100, 3150, 4000]) {
    for (const level of [30, 50, 70, 90]) {
      const got = phon(tone([hz], iso226(hz, level), 400))
      assert.ok(Math.abs(got - level) <= 2.5, `${hz} Hz at ${iso226(hz, level).toFixed(1)} dB SPL reads ${got} phon against ISO 226's ${level}`)
    }
  }
})

test('noise sums across critical bands: white and pink noise at 60 dB SPL read 10 to 20 phon over a 1 kHz tone at 60 dB SPL', () => {
  const ref = phon(tone([1000], 60, 1000))
  for (const pink of [false, true]) {
    const over = phon(noise(60, pink)) - ref
    assert.ok(over >= 10 && over <= 20, `${pink ? 'pink' : 'white'} noise reads ${over} phon over the tone`)
  }
})

test('two tones more than a critical band apart are louder than the same two inside one band', () => {
  for (const spl of [50, 70]) {
    const inside = phon(tone([960, 1040], spl, 500))
    const apart = phon(tone([600, 1600], spl, 500))
    assert.ok(Math.abs(inside - phon(tone([1000], spl, 500))) < 1.5, `two tones in one band read ${inside}`)
    assert.ok(apart - inside >= 3, `apart ${apart} against inside ${inside}`)
  }
})

test('a 5 ms burst needs about 18 dB more than a 200 ms tone to sound as loud at 60 dB SPL, and less near threshold', () => {
  const extra = (spl: number) => matching((at) => tone([1000], at, 5, 1), phon(tone([1000], spl, 200, 1))) - spl
  const at60 = extra(60)
  const at30 = extra(30)
  assert.ok(at60 >= 16.5 && at60 <= 20.5, `5 ms needs ${at60} dB more at 60 dB SPL`)
  assert.ok(at30 < at60, `near threshold it needs ${at30}, under ${at60}`)
  const fifty = matching((at) => tone([1000], at, 50, 1), phon(tone([1000], 60, 200, 1))) - 60
  assert.ok(fifty >= 3 && fifty <= 7, `50 ms needs ${fifty} dB more`)
})

test('a stereo pair reads as its channels averaged in power, and silence reads nothing', () => {
  const x = tone([1000], 60, 300)
  const quiet = new Float32Array(x.length)
  const both = loudness(x, x, RATE).sone
  const one = loudness(x, quiet, RATE).sone
  assert.ok(Math.abs(one - loudness(tone([1000], 60 - 3.01, 300), tone([1000], 60 - 3.01, 300), RATE).sone) < 0.05 * both)
  assert.equal(loudness(quiet, quiet, RATE).sone, 0)
})

test('sharpness reads near 1 acum at 1 kHz and rises with the centre frequency', () => {
  const read = (hz: number) => {
    const x = Float32Array.from({ length: 24000 }, (_, i) => 0.063 * Math.sin((2 * Math.PI * hz * i) / 48000))
    const { sone: s, acum } = shortTerm(x, x, 48000)
    return acum[s.length >> 1]!
  }
  const [low, one, high] = [250, 1000, 6000].map(read)
  assert.ok(Math.abs(one! - 1) < 0.15, `1 kHz reads ${one}`)
  assert.ok(low! < 0.6 && high! > 2, `250 Hz ${low}, 6 kHz ${high}`)
})
