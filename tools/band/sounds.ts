export type Controls = Record<string, number>
export type Sound = { voice: string; slots?: Record<string, Controls>; transpose?: number; even?: Record<string, number>; level: number; volume: number }

export const num = (x: number) => String(Number(x.toPrecision(6)))
export const label = (name: string) => name.replace(/\W+/g, '_')

const objectText = (o: Record<string, number | Controls>): string =>
  `{ ${Object.entries(o).map(([k, v]) => `${k}: ${typeof v === 'number' ? num(v) : objectText(v)}`).join(', ')} }`

export function soundText(name: string, s: Sound): string {
  const opts: Record<string, number | Controls | Record<string, Controls>> = {}
  if (s.slots && Object.keys(s.slots).length) opts.slots = s.slots
  if (s.transpose) opts.transpose = s.transpose
  if (s.even && Object.keys(s.even).length) opts.even = s.even
  opts.level = s.level
  opts.volume = s.volume
  return `const ${label(name)} = sound((x) => x${s.voice}, ${objectText(opts as Record<string, number | Controls>)})`
}

function split(text: string): string[] {
  const out: string[] = []
  let depth = 0, quote = '', from = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) { if (c === quote && text[i - 1] !== '\\') quote = ''; continue }
    if (c === '"' || c === "'" || c === '`') quote = c
    else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
    else if (c === ',' && depth === 0) { out.push(text.slice(from, i).trim()); from = i + 1 }
  }
  out.push(text.slice(from).trim())
  return out
}

const DECLARED = /^const ([A-Za-z_]\w*) = sound\(([\s\S]*)\)\s*$/

export function soundOf(block: string): { name: string; sound: Sound } | null {
  const m = block.trim().match(DECLARED)
  if (!m) return null
  const [fn, opts] = split(m[2])
  const voice = fn?.match(/^\(x\) => x([\s\S]*)$/)?.[1]
  if (voice === undefined || !opts) throw new Error(`the sound ${m[1]} is not declared as sound((x) => x<voice>, { ... })`)
  const o = JSON.parse(opts.replace(/([{,]\s*)([A-Za-z0-9_.-]+)\s*:/g, '$1"$2":')) as Partial<Sound>
  if (typeof o.level !== 'number' || typeof o.volume !== 'number') throw new Error(`the sound ${m[1]} has no level or volume`)
  return { name: m[1], sound: { voice, ...(o.slots ? { slots: o.slots } : {}), ...(o.transpose ? { transpose: o.transpose } : {}), ...(o.even ? { even: o.even } : {}), level: o.level, volume: o.volume } }
}

export const blocksOf = (text: string) => text.split(/\n\s*\n/)

export function soundsOf(text: string): Record<string, Sound> {
  return Object.fromEntries(blocksOf(text).flatMap((b) => { const s = soundOf(b); return s ? [[s.name, s.sound]] : [] }))
}

export function withSound(text: string, name: string, s: Sound): string {
  let found = false
  const out = blocksOf(text).map((b) => { const d = soundOf(b); if (d?.name !== label(name)) return b; found = true; return soundText(name, s) })
  if (!found) throw new Error(`the tune declares no sound ${label(name)}`)
  return out.join('\n\n')
}

export function expand(mini: string): string[] {
  return mini.trim().split(/\s+/).flatMap((t) => { const m = t.match(/^(.*)!(\d+)$/); return m ? Array<string>(Number(m[2])).fill(m[1]) : [t] })
}

export function perSlot(voice: string, count: number): { voice: string; by: Controls[] } {
  const by: Controls[] = Array.from({ length: count }, () => ({}))
  let rest = voice
  for (const m of voice.matchAll(/\.([a-z]+)\("<([^">]+)>"\)/g)) {
    const values = expand(m[2])
    if (values.length !== count || values.some((v) => !Number.isFinite(Number(v)))) continue
    values.forEach((v, i) => { by[i][m[1]] = Number(v) })
    rest = rest.replace(m[0], '')
  }
  return { voice: rest, by }
}

export function mappingOf(slots: (number | string)[], notes: number[], hits: boolean, by: Controls[] = []): Pick<Sound, 'slots' | 'transpose'> {
  if (hits) return { slots: Object.fromEntries(slots.map((_, i) => [String(i), { n: notes[i], ...by[i] }])) }
  const diffs = slots.map((s, i) => notes[i] - (s as number))
  const counts = new Map<number, number>()
  for (const d of diffs) counts.set(d, (counts.get(d) ?? 0) + 1)
  const transpose = [...counts].sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]))[0]?.[0] ?? 0
  const odd = Object.fromEntries(slots.flatMap((s, i) => {
    const c: Controls = { ...(diffs[i] !== transpose ? { note: notes[i] } : {}), ...by[i] }
    return Object.keys(c).length ? [[String(s), c]] : []
  }))
  return { ...(Object.keys(odd).length ? { slots: odd } : {}), ...(transpose ? { transpose } : {}) }
}
