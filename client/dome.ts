export type Face = { lines: string[]; size: number }

const CAP = 0.27
const ACROSS = 1.43
const DOWN = 0.62
const LEADING = 0.96
const LONG = 12
const WORTH_A_LINE = 1.15
export const REFUSE_GAP_MS = 320

type Atom = { text: string; gap: string }

const width = (text: string) => [...text].reduce((n, ch) => n + (ch.codePointAt(0)! > 0x2e7f ? 2 : 1), 0)

function atoms(label: string): Atom[] {
  return label.trim().split(/\s+/).filter(Boolean).flatMap((word) => {
    const chars = [...word]
    const parts = Math.ceil(width(word) / LONG)
    const each = Math.ceil(chars.length / parts)
    return Array.from({ length: parts }, (_, i) => ({ text: chars.slice(i * each, (i + 1) * each).join(''), gap: i ? '' : ' ' }))
  })
}

const join = (line: Atom[]) => line.map((a, i) => (i ? a.gap : '') + a.text).join('')

function split(all: Atom[], count: number): string[] {
  if (count === 1) return [join(all)]
  let best: string[] | undefined
  for (let cut = 1; cut <= all.length - count + 1; cut++) {
    const lines = [join(all.slice(0, cut)) + (all[cut].gap ? '' : '-'), ...split(all.slice(cut), count - 1)]
    if (!best || Math.max(...lines.map(width)) < Math.max(...best.map(width))) best = lines
  }
  return best!
}

export function face(label: string): Face {
  const all = atoms(label)
  let best: Face = { lines: [label.trim()], size: CAP }
  for (let count = 1; count <= Math.min(3, all.length); count++) {
    const lines = split(all, count)
    const size = Math.min(CAP, ACROSS / Math.max(...lines.map(width)), DOWN / (count * LEADING))
    if (count === 1 || size > best.size * WORTH_A_LINE) best = { lines, size }
  }
  return best
}

export function refusable(last: number, now: number): boolean {
  return now - last >= REFUSE_GAP_MS
}
