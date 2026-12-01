import { fft, pow2 } from '../bench/dsp.ts'

export function loopConvolve(x: Float32Array, h: Float32Array): Float32Array {
  const n = pow2(x.length + h.length)
  const xr = new Float64Array(n), xi = new Float64Array(n), hr = new Float64Array(n), hi = new Float64Array(n)
  xr.set(x)
  hr.set(h)
  fft(xr, xi)
  fft(hr, hi)
  for (let k = 0; k < n; k++) {
    const re = xr[k] * hr[k] - xi[k] * hi[k], im = xr[k] * hi[k] + xi[k] * hr[k]
    xr[k] = re
    xi[k] = -im
  }
  fft(xr, xi)
  const y = new Float32Array(x.length)
  for (let i = 0; i < x.length + h.length - 1; i++) y[i % x.length] += xr[i] / n
  return y
}
