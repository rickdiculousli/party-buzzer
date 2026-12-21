export type Verdict = 'correct' | 'wrong' | 'nobody'
export type PoolKey = Verdict | 'cutoff'
export type Line = { text: string; sincere: boolean }
export type Pools = Record<Verdict, Line[]> & { cutoff?: Line[] }

export function parsePools(text: string): { pools: Pools; plain: Pools } {
  const pools: Pools = { correct: [], wrong: [], nobody: [], cutoff: [] }
  const plain: Pools = { correct: [], wrong: [], nobody: [] }
  let at: Line[] | undefined
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('#')) {
      const name = line.slice(1).trim().toLowerCase()
      const [set, key] = name.startsWith('plain ') ? [plain, name.slice(6).trim()] : [pools, name]
      at = Object.hasOwn(set, key) ? set[key as PoolKey] : undefined
      continue
    }
    if (!line || !at) continue
    const sincere = /^[★*]\s*/.test(line)
    at.push({ text: line.replace(/^[★*]\s*/, ''), sincere })
  }
  return { pools, plain }
}

const CHANCE = 1 / 2
const SINCERE_WEIGHT = 0.25

export class Picker {
  private lastLine: Partial<Record<PoolKey, number>> = {}
  private turn: Partial<Record<PoolKey, number>> = {}
  private rand: () => number
  constructor(rand: () => number = Math.random) {
    this.rand = rand
  }

  pick(v: PoolKey, quips: Line[], plain: Line[] = [], chance = CHANCE): Line | undefined {
    if (quips.length && this.rand() < chance) {
      const open = quips.map((_, i) => i).filter((i) => quips.length === 1 || i !== this.lastLine[v])
      const weight = (i: number) => (quips[i].sincere ? SINCERE_WEIGHT : 1)
      let r = this.rand() * open.reduce((n, i) => n + weight(i), 0)
      const i = open.find((j) => (r -= weight(j)) < 0) ?? open[open.length - 1]
      this.lastLine[v] = i
      return quips[i]
    }
    if (!plain.length) return undefined
    const t = this.turn[v] ?? 0
    this.turn[v] = t + 1
    return plain[t % plain.length]
  }
}
