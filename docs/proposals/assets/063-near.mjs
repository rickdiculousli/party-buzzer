const ROWS = [['qwertyuiop', 0], ['asdfghjkl', .5], ['zxcvbnm', 1.5]]
const AT = {}
ROWS.forEach(([r, dx], y) => [...r].forEach((c, x) => (AT[c] = [x + dx, y])))
const close = (a, b) => AT[a] && AT[b] && Math.hypot(AT[a][0] - AT[b][0], AT[a][1] - AT[b][1]) < 1.6
const V = 'aeiouy'
const swap = (a, b) => a === b ? 0 : close(a, b) ? .5 : V.includes(a) && V.includes(b) ? .7 : 1
export const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '').replace(/^the(?=.{3})/, '')
export function slips(t, w, whole) {
  const d = Array.from({ length: t.length + 1 }, () => new Float64Array(w.length + 1))
  for (let j = 1; j <= w.length; j++) d[0][j] = j
  for (let i = 1; i <= t.length; i++) {
    d[i][0] = i
    for (let j = 1; j <= w.length; j++) {
      const extra = t[i - 1] === t[i - 2] || close(t[i - 1], w[j - 1]) ? .5 : 1
      const missed = w[j - 1] === w[j - 2] ? .5 : 1
      let c = Math.min(d[i - 1][j] + extra, d[i][j - 1] + missed, d[i - 1][j - 1] + swap(t[i - 1], w[j - 1]))
      if (i > 1 && j > 1 && t[i - 1] === w[j - 2] && t[i - 2] === w[j - 1]) c = Math.min(c, d[i - 2][j - 2] + .5)
      d[i][j] = c
    }
  }
  return whole ? d[t.length][w.length] : Math.min(...d[t.length])
}
export const RULES = { min: 3, slipsFrom: 4, budget: (n) => n < 4 ? 0 : n < 6 ? .5 : n < 8 ? 1 : n < 11 ? 1.5 : 2, margin: .5 }
export function indexOf(list, alt = {}) {
  return [...list.map((i) => [norm(i), i]), ...Object.entries(alt).filter(([, i]) => list.includes(i))]
}
export function guess(text, index, whole = false, R = RULES) {
  const t = norm(text)
  const exact = index.find(([w]) => w === t)
  if (exact) return exact[1]
  if (t.length < R.min) return
  if (!whole) {
    const starts = new Set(index.filter(([w]) => w.startsWith(t)).map(([, i]) => i))
    if (starts.size) return starts.size === 1 ? [...starts][0] : undefined
  }
  if (t.length < R.slipsFrom) return
  const best = new Map()
  for (const [w, i] of index) {
    if (t[0] !== w[0] && !(t.length > 4 && (close(t[0], w[0]) || t[0] === w[1]))) continue
    const c = slips(t, w, whole)
    if (c < (best.get(i) ?? 9)) best.set(i, c)
  }
  const [a, b] = [...best].sort((x, y) => x[1] - y[1])
  if (a && a[1] <= R.budget(t.length) && (!b || b[1] - a[1] >= R.margin)) return a[0]
}
