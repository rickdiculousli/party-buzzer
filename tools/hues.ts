import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const SIGNALS = ['tungsten', 'tally', 'brass', 'brass-lit', 'cyan'] as const

export function tokens(css: string): Map<string, string> {
  return new Map([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]))
}

export function ramp(css: string): string[] {
  const all = tokens(css)
  const out: string[] = []
  for (let i = 1; all.has(`id-${i}`); i++) out.push(all.get(`id-${i}`)!)
  return out
}

function linear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function oklab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export function distance(a: string, b: string): number {
  const [x, y] = [oklab(a), oklab(b)]
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

export type Report = {
  hues: string[]
  pairs: { a: number; b: number; d: number }[]
  signals: { hue: number; signal: string; d: number }[]
}

export function report(css: string): Report {
  const all = tokens(css)
  const hues = ramp(css)
  const pairs: Report['pairs'] = []
  for (let a = 0; a < hues.length; a++) {
    for (let b = a + 1; b < hues.length; b++) pairs.push({ a, b, d: distance(hues[a], hues[b]) })
  }
  const signals = hues.flatMap((hex, hue) => SIGNALS.map((signal) => ({ hue, signal, d: distance(hex, all.get(signal)!) })))
  return { hues, pairs: pairs.sort((p, q) => p.d - q.d), signals: signals.sort((p, q) => p.d - q.d) }
}

export function farthestFirst(css: string): number[] {
  const all = tokens(css)
  const hues = ramp(css)
  const placed = SIGNALS.map((s) => all.get(s)!)
  const order: number[] = []
  while (order.length < hues.length) {
    const gap = (i: number) => Math.min(...placed.map((x) => distance(hues[i], x)))
    const left = hues.map((_, i) => i).filter((i) => !order.includes(i))
    const next = left.reduce((best, i) => (gap(i) > gap(best) ? i : best))
    order.push(next)
    placed.push(hues[next])
  }
  return order.map((i) => i + 1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? fileURLToPath(new URL('../client/tokens.css', import.meta.url))
  const css = readFileSync(file, 'utf8')
  const stage = tokens(css).get('stage')!
  const { hues, pairs, signals } = report(css)
  const fixed = (n: number) => n.toFixed(1).padStart(5)
  console.log(`${hues.length} hues from ${file}; distance is OKLab ΔE ×100\n`)
  console.log('hue      hex      nearest hue    nearest signal      on --stage')
  hues.forEach((hex, i) => {
    const hue = pairs.find((p) => p.a === i || p.b === i)
    const other = hue ? (hue.a === i ? hue.b : hue.a) + 1 : 0
    const sig = signals.find((s) => s.hue === i)!
    console.log(`--id-${String(i + 1).padEnd(3)} ${hex}  id-${String(other).padEnd(2)} ${fixed(hue?.d ?? 0)}    ${sig.signal.padEnd(10)}${fixed(sig.d)}    ${contrast(hex, stage).toFixed(1)}:1`)
  })
  console.log(`\nclosest pairs:   ${pairs.slice(0, 5).map((p) => `id-${p.a + 1}/id-${p.b + 1} ${p.d.toFixed(1)}`).join(', ')}`)
  console.log(`closest signals: ${signals.slice(0, 5).map((s) => `id-${s.hue + 1}/${s.signal} ${s.d.toFixed(1)}`).join(', ')}`)
  console.log(`farthest first:  ${farthestFirst(css).join(', ')}`)
}
