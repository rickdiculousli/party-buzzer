import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../shared/random.ts'
import { fft, realFft } from './fft.ts'

const random = mulberry32(7)
const noise = (n: number) => Float64Array.from({ length: n }, () => random() * 2 - 1)
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a}, not ${b}`)

function slow(re: Float64Array, im: Float64Array, k: number): [number, number] {
  let r = 0, i = 0
  for (let t = 0; t < re.length; t++) {
    const a = (-2 * Math.PI * ((k * t) % re.length)) / re.length
    r += re[t] * Math.cos(a) - im[t] * Math.sin(a)
    i += re[t] * Math.sin(a) + im[t] * Math.cos(a)
  }
  return [r, i]
}

for (const n of [1, 2, 4, 8, 16, 32, 512, 1024]) test(`an fft of ${n} is the transform by its definition, and its inverse undoes it`, () => {
  const re = noise(n), im = noise(n), fr = re.slice(), fi = im.slice()
  fft(fr, fi)
  for (let k = 0; k < n; k++) {
    const [r, i] = slow(re, im, k)
    near(fr[k], r, `real ${k}`)
    near(fi[k], i, `imaginary ${k}`)
  }
  fft(fr, fi, true)
  for (let t = 0; t < n; t++) { near(fr[t], re[t], `sample ${t}`); near(fi[t], im[t], `imaginary sample ${t}`) }
})

test('a real fft gives the first half of the whole one', () => {
  for (const n of [2, 4, 8, 256, 2048]) {
    const re = noise(n), im = new Float64Array(n), hr = re.slice(), hi = noise(n)
    fft(re, im)
    realFft(hr, hi)
    for (let k = 0; k <= n / 2; k++) { near(hr[k], re[k], `real ${k} of ${n}`); near(hi[k], im[k], `imaginary ${k} of ${n}`) }
  }
})

test('an fft that is not a power of two is refused', () => {
  assert.throws(() => fft(new Float64Array(12), new Float64Array(12)), /power of two/)
})
