type Plan = { swaps: Uint32Array; turns: Float64Array[]; cos: Float64Array; sin: Float64Array; re: Float64Array; im: Float64Array }
const plans = new Map<number, Plan>()

function planFor(n: number): Plan {
  const known = plans.get(n)
  if (known) return known
  if (n < 1 || n & (n - 1)) throw new Error(`an fft needs a power of two, not ${n}`)
  const swaps: number[] = []
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) swaps.push(i, j)
  }
  const turns: Float64Array[] = []
  for (let quarter = Math.log2(n) % 2 ? 2 : 4; quarter < n; quarter *= 4) {
    const t = new Float64Array(6 * quarter)
    for (let k = 0; k < quarter; k++) for (let p = 1; p <= 3; p++) {
      const a = (-2 * Math.PI * k * p) / (4 * quarter)
      t[6 * k + 2 * p - 2] = Math.cos(a)
      t[6 * k + 2 * p - 1] = Math.sin(a)
    }
    turns.push(t)
  }
  const cos = new Float64Array(n), sin = new Float64Array(n)
  for (let k = 0; k < n; k++) { cos[k] = Math.cos((-Math.PI * k) / n); sin[k] = Math.sin((-Math.PI * k) / n) }
  const plan = { swaps: Uint32Array.from(swaps), turns, cos, sin, re: new Float64Array(n), im: new Float64Array(n) }
  plans.set(n, plan)
  return plan
}

function transform({ swaps, turns }: Plan, re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let s = 0; s < swaps.length; s += 2) {
    const i = swaps[s], j = swaps[s + 1], r = re[i], m = im[i]
    re[i] = re[j]; re[j] = r
    im[i] = im[j]; im[j] = m
  }
  if (Math.log2(n) % 2) for (let a = 0; a < n; a += 2) {
    const r = re[a + 1], m = im[a + 1]
    re[a + 1] = re[a] - r; im[a + 1] = im[a] - m
    re[a] += r; im[a] += m
  }
  else for (let a = 0; a + 3 < n; a += 4) {
    const pr = re[a] + re[a + 1], pi = im[a] + im[a + 1], qr = re[a] - re[a + 1], qi = im[a] - im[a + 1]
    const sr = re[a + 2] + re[a + 3], si = im[a + 2] + im[a + 3], dr = re[a + 2] - re[a + 3], di = im[a + 2] - im[a + 3]
    re[a] = pr + sr; im[a] = pi + si
    re[a + 1] = qr + di; im[a + 1] = qi - dr
    re[a + 2] = pr - sr; im[a + 2] = pi - si
    re[a + 3] = qr - di; im[a + 3] = qi + dr
  }
  for (const t of turns) {
    const quarter = t.length / 6
    for (let i = 0; i < n; i += 4 * quarter) for (let k = 0, w = 0; k < quarter; k++, w += 6) {
      const a = i + k, b = a + quarter, c = b + quarter, d = c + quarter
      const br = re[b] * t[w + 2] - im[b] * t[w + 3], bi = re[b] * t[w + 3] + im[b] * t[w + 2]
      const cr = re[c] * t[w] - im[c] * t[w + 1], ci = re[c] * t[w + 1] + im[c] * t[w]
      const er = re[d] * t[w + 4] - im[d] * t[w + 5], ei = re[d] * t[w + 5] + im[d] * t[w + 4]
      const pr = re[a] + br, pi = im[a] + bi, qr = re[a] - br, qi = im[a] - bi
      const sr = cr + er, si = ci + ei, dr = cr - er, di = ci - ei
      re[a] = pr + sr; im[a] = pi + si
      re[b] = qr + di; im[b] = qi - dr
      re[c] = pr - sr; im[c] = pi - si
      re[d] = qr - di; im[d] = qi + dr
    }
  }
}

export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length, plan = planFor(n)
  if (!inverse) return transform(plan, re, im)
  transform(plan, im, re)
  for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n }
}

export function realFft(re: Float64Array, im: Float64Array, upTo = re.length >> 1): void {
  const half = re.length >> 1, plan = planFor(half), { cos, sin, re: zr, im: zi } = plan
  for (let i = 0; i < half; i++) { zr[i] = re[2 * i]; zi[i] = re[2 * i + 1] }
  transform(plan, zr, zi)
  re[0] = zr[0] + zi[0]; im[0] = 0
  if (upTo === half) { re[half] = zr[0] - zi[0]; im[half] = 0 }
  for (let k = 1, end = Math.min(half, upTo + 1); k < end; k++) {
    const m = half - k
    const er = (zr[k] + zr[m]) / 2, ei = (zi[k] - zi[m]) / 2, or = (zi[k] + zi[m]) / 2, oi = (zr[m] - zr[k]) / 2
    re[k] = er + or * cos[k] - oi * sin[k]
    im[k] = ei + or * sin[k] + oi * cos[k]
  }
}
