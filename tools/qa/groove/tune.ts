export type Layer = {
  source: string | { file: string }
  freq?: number
  freqTo?: number
  glide?: string
  attack?: number
  decay?: number
  level?: number
  sustain?: number
  release?: number
  gain?: number
  delay?: number
  head?: number
  filter?: { type: string; freq: number; q?: number }
  drive?: number
  pan?: number
  room?: number
  hall?: number
}
export type Played = { t: number; part: string; layers: Layer[] }
export type Event = { bar: number; step: number; layers: Layer[] }
export type Pick = { part: string; name: string; voice: string; notes: number[]; control?: 'n'; holdMs: number; chartMs: number; slotGain: number[]; level: number }

export const BPM = 90
export const STEPS = 16
export const SWING = 0.2
export const DRIVE_GAIN = 0.3

export const num = (x: number) => String(Number(x.toPrecision(6)))
export const panOf = (p: number) => (p + 1) / 2
export const midiOf = (hz: number) => Math.round(69 + 12 * Math.log2(hz / 440))
export const held = (l: Layer) => (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0)

export function eventsOf(bars: Played[][], part: string, sixteenthS: number): Event[] {
  return bars.flatMap((notes, bar) => notes.filter((n) => n.part === part).map((n) => ({ bar, step: Math.floor(n.t / sixteenthS + 1e-6), layers: n.layers })))
}

export function barText(tokens: (string | null)[]): string {
  const out: string[] = []
  for (let i = 0; i < tokens.length;) {
    if (tokens[i] !== null) { out.push(tokens[i]!); i++; continue }
    let n = 0
    while (i < tokens.length && tokens[i] === null) { n++; i++ }
    out.push(n === 1 ? '~' : `~@${n}`)
  }
  return `[${out.join(' ')}]`
}

export function barsText(bars: string[]): string {
  if (bars.every((b) => b === bars[0])) return bars[0]
  const runs: string[] = []
  for (let i = 0; i < bars.length;) {
    let n = 1
    while (bars[i + n] === bars[i]) n++
    runs.push(n > 1 ? `${bars[i]}!${n}` : bars[i])
    i += n
  }
  return `<${runs.join(' ')}>`
}

export function grid(events: Event[], bars: number, value: (e: Event) => string): string {
  return barsText(Array.from({ length: bars }, (_, b) => barText(Array.from({ length: STEPS }, (_, s) => {
    const here = [...new Set(events.filter((e) => e.bar === b && e.step === s).map(value))].sort()
    return here.length ? (here.length > 1 ? `[${here.join(',')}]` : here[0]) : null
  }))))
}

export function control(events: Event[], bars: number, value: (e: Event) => number): string {
  const all = new Set(events.map((e) => num(value(e))))
  if (all.size === 1) return [...all][0]
  for (const e of events) if (events.some((x) => x.bar === e.bar && x.step === e.step && num(value(x)) !== num(value(e)))) throw new Error('two notes at one step need different values of a control: split them into lines')
  const positional = [...new Set(events.map((e) => e.step))].every((s) => new Set(events.filter((e) => e.step === s).map((e) => num(value(e)))).size === 1)
  return `"${positional ? grid(events.map((e) => ({ ...e, bar: 0 })), 1, (e) => num(value(e))) : grid(events, bars, (e) => num(value(e)))}"`
}

function splitByPan(events: Event[]): Event[][] {
  const crowded = events.some((e) => events.filter((x) => x.bar === e.bar && x.step === e.step).length > 1)
  if (!crowded) return [events]
  const pans = [...new Set(events.map((e) => e.layers[0].pan ?? 0))].sort((a, b) => a - b)
  return pans.map((p) => events.filter((e) => (e.layers[0].pan ?? 0) === p))
}

const early = (events: Event[]) => {
  const e = new Set(events.map((x) => -(x.layers[0].delay ?? 0)))
  if (e.size !== 1) throw new Error('the part starts its notes at different offsets')
  const ms = [...e][0]
  return ms > 0 ? `.early(ms(${num(ms)}))` : ''
}

export const FLOOR = 1e-3

export function straightened(l: Layer): { decay: number; release: number } {
  const level = Math.max(l.level ?? 0, FLOOR), d = l.decay ?? 0, r = l.release ?? 0
  const fall = (from: number, to: number, ms: number) => (ms * (from * from - to * to)) / (2 * Math.log(from / to))
  const decay = d > 0 && level < 1 ? (fall(1, level, d) - level * level * d) / ((1 + level + level * level) / 3 - level * level) : d
  const release = level > FLOOR ? (3 * fall(level, FLOOR, r)) / (level * level) : Math.min(r, 1)
  return { decay, release }
}

function synthChain(l: Layer): string {
  const source = l.source === 'noise' ? 'white' : String(l.source)
  const { decay, release } = straightened(l)
  const env = `.attack(${num((l.attack ?? 0) / 1000)}).decay(${num(decay / 1000)}).sustain(${num(l.level ?? 0)}).release(${num(release / 1000)})`
  const f = l.filter
  const filter = !f ? '' : f.type === 'lowpass' ? `.lpf(${num(f.freq)}).lpq(${num(f.q ?? 1)})` : f.type === 'highpass' ? `.hpf(${num(f.freq)}).hpq(${num(f.q ?? 1)})` : `.bpf(${num(f.freq)}).bpq(${num(f.q ?? 1)})`
  const glide = l.freqTo !== undefined && l.freq !== undefined ? `.freq(${num(l.freqTo)}).penv(${num(12 * Math.log2(l.freq / l.freqTo))}).pattack(0).pdecay(${num((held(l) + (l.release ?? 0)) / 1000)}).psustain(0)` : ''
  const drive = l.drive ? `.gain(1).distort("${num(Math.log(l.drive / DRIVE_GAIN))}:1:soft")` : ''
  return `.s("${source}")${glide}${env}${filter}${drive}`
}

export function bandLayer(pick: Pick, events: Event[], bars: number, orbit: number): string {
  const slot = (e: Event) => Math.round((e.layers[0].head ?? 0) / pick.chartMs)
  const top = Math.max(...events.map((e) => e.layers[0].gain ?? 1))
  const perSlot = [...pick.voice.matchAll(/\.([a-z]+)\("<([^">]+)>"\)/g)].filter((m) => m[2].trim().split(/\s+/).length === pick.slotGain.length)
  let voice = pick.voice
  for (const m of perSlot) voice = voice.replace(m[0], '')
  const slotted = perSlot.map((m) => { const vals = m[2].trim().split(/\s+/).map(Number); return `.${m[1]}(${control(events, bars, (e) => vals[slot(e)])})` }).join('')
  const pans = events.some((e) => e.layers[0].pan !== undefined) ? `.pan(${control(events, bars, (e) => panOf(e.layers[0].pan ?? 0))})` : ''
  return `${pick.control === 'n' ? 'n' : 'note'}("${grid(events, bars, (e) => String(pick.notes[slot(e)]))}")${voice}${slotted}`
    + `.gain(${control(events, bars, (e) => ((e.layers[0].gain ?? 1) / top) * pick.slotGain[slot(e)])})${pans}.duration(ms(${num(pick.holdMs)}))`
    + `.orbit(${orbit}).postgain(${num(pick.level)}).swingBy(${SWING}, 8)${early(events)}`
}

export function synthLayer(pick: Pick, events: Event[], bars: number, orbit: number): string {
  const first = events[0].layers
  const top = Math.max(...events.map((e) => e.layers[0].gain ?? 1))
  const rel = (e: Event) => (e.layers[0].gain ?? 1) / top
  const length = (k: number) => control(events, bars, (e) => held(e.layers[k]))
  const tail = `.orbit(${orbit}).swingBy(${SWING}, 8)`
  if (first.length === 1) {
    const lines = splitByPan(events)
    const line = (evs: Event[]) => `note("${grid(evs, bars, (e) => String(midiOf(e.layers[0].freq ?? 440)))}")${lines.length > 1 ? `.pan(${num(panOf(evs[0].layers[0].pan ?? 0))})` : ''}`
    const notes = lines.length > 1 ? `stack(\n  ${lines.map(line).join(',\n  ')},\n)` : line(lines[0])
    const pans = lines.length === 1 && events.some((e) => e.layers[0].pan !== undefined) ? `.pan(${control(events, bars, (e) => panOf(e.layers[0].pan ?? 0))})` : ''
    const level = first[0].drive ? `.postgain(${control(events, bars, (e) => rel(e) * pick.level)})` : `.gain(${control(events, bars, rel)}).postgain(${num(pick.level)})`
    return `${notes}${synthChain(first[0])}${pans}${level}.duration(ms(${length(0)}))${tail}`
  }
  const subs = first.map((l, k) => `x => x${synthChain(l)}.velocity(${num((l.gain ?? 1) / (first[0].gain ?? 1))})${l.pan !== undefined ? `.pan(${num(panOf(l.pan))})` : ''}.duration(ms(${length(k)}))${l.delay ? `.late(ms(${num(l.delay)}))` : ''}`)
  return `s("${grid(events, bars, () => pick.name.replace(/\W+/g, '-'))}").gain(${control(events, bars, rel)})\n  .layer(\n    ${subs.join(',\n    ')},\n  ).postgain(${num(pick.level)})${tail}`
}

export const label = (name: string) => name.replace(/\W+/g, '_')

export function tuneText(picks: Pick[], eventsByPart: Record<string, Event[]>, bars: number, synth: (part: string) => boolean): string {
  const layers = picks.map((p, i) => `${label(p.name)}: ${synth(p.part) ? synthLayer(p, eventsByPart[p.part], bars, i + 1) : bandLayer(p, eventsByPart[p.part], bars, i + 1)}`)
  return `setcpm(${BPM} / 4)\nconst ms = (x) => reify(x).mul(${BPM} / 240000)\n\n${layers.join('\n\n')}\n`
}
