import { label, mappingOf, num, perSlot, soundText, type Sound } from '../../band/sounds.ts'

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
export { label, num }
export type Played = { t: number; part: string; layers: Layer[] }
export type Event = { bar: number; step: number; layers: Layer[] }
export type Pick = { part: string; name: string; voice: string; notes: number[]; control?: 'n'; slots: (number | string)[]; holdMs: number; chartMs: number; slotGain: number[]; level: number; volume: number }

export const BPM = 90
export const STEPS = 16
export const SWING = 0.2
export const DRIVE_GAIN = 0.3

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
  const drive = l.drive ? `.distort("${num(Math.log(l.drive / DRIVE_GAIN))}:1:soft")` : ''
  return `.s("${source}")${glide}${env}${filter}${drive}`
}

export function bandLayer(pick: Pick, events: Event[], bars: number, orbit: number, top = Math.max(...events.map((e) => e.layers[0].gain ?? 1))): string {
  const slot = (e: Event) => Math.round((e.layers[0].head ?? 0) / pick.chartMs)
  const pans = events.some((e) => e.layers[0].pan !== undefined) ? `.pan(${control(events, bars, (e) => panOf(e.layers[0].pan ?? 0))})` : ''
  return `${pick.control === 'n' ? 'n' : 'note'}("${grid(events, bars, (e) => String(pick.control === 'n' ? slot(e) : pick.slots[slot(e)]))}")`
    + `.gain(${control(events, bars, (e) => (e.layers[0].gain ?? 1) / top)})${pans}.duration(ms(${num(pick.holdMs)}))`
    + `.orbit(${orbit}).swingBy(${SWING}, 8)${early(events)}.apply(${label(pick.name)})`
}

export function bandSound(pick: Pick): Sound {
  const { voice, by } = perSlot(pick.voice, pick.slots.length)
  const even = Object.fromEntries(pick.slots.flatMap((s, i) => (pick.slotGain[i] === 1 ? [] : [[pick.control === 'n' ? String(i) : String(s), pick.slotGain[i]]])))
  return { voice, ...mappingOf(pick.slots, pick.notes, pick.control === 'n', by), ...(Object.keys(even).length ? { even } : {}), level: pick.level, volume: pick.volume }
}

export function synthLayer(pick: Pick, events: Event[], bars: number, orbit: number, top = Math.max(...events.map((e) => e.layers[0].gain ?? 1))): string {
  const first = events[0].layers
  const rel = (e: Event) => (e.layers[0].gain ?? 1) / top
  const tail = `.orbit(${orbit}).swingBy(${SWING}, 8).apply(${label(pick.name)})`
  const pans = (lines: number) => lines === 1 && events.some((e) => e.layers[0].pan !== undefined) ? `.pan(${control(events, bars, (e) => panOf(e.layers[0].pan ?? 0))})` : ''
  if (first.length === 1) {
    const lines = splitByPan(events)
    const line = (evs: Event[]) => `note("${grid(evs, bars, (e) => String(midiOf(e.layers[0].freq ?? 440)))}")${lines.length > 1 ? `.pan(${num(panOf(evs[0].layers[0].pan ?? 0))})` : ''}`
    const notes = lines.length > 1 ? `stack(\n  ${lines.map(line).join(',\n  ')},\n)` : line(lines[0])
    const level = first[0].drive ? `.gain(1).postgain(${control(events, bars, rel)})` : `.gain(${control(events, bars, rel)})`
    return `${notes}${pans(lines.length)}${level}.duration(ms(${control(events, bars, (e) => held(e.layers[0]))}))${tail}`
  }
  return `s("${grid(events, bars, () => pick.name.replace(/\W+/g, '-'))}").gain(${control(events, bars, rel)})${pans(1)}${tail}`
}

export function synthSound(pick: Pick, events: Event[], bars: number): Sound {
  const first = events[0].layers
  if (first.length === 1) return { voice: synthChain(first[0]), level: pick.level, volume: pick.volume }
  const length = (k: number) => control(events, bars, (e) => held(e.layers[k]))
  const samePan = first.every((l) => l.pan === first[0].pan)
  const subs = first.map((l, k) => `x => x${synthChain(l)}.velocity(${num((l.gain ?? 1) / (first[0].gain ?? 1))})${l.pan !== undefined && !samePan ? `.pan(${num(panOf(l.pan))})` : ''}.duration(ms(${length(k)}))${l.delay ? `.late(ms(${num(l.delay)}))` : ''}`)
  return { voice: `.layer(${subs.join(', ')})`, level: pick.level, volume: pick.volume }
}


export const SIZES = ['quiet', 'bass', 'drums', 'full'] as const
export type Size = (typeof SIZES)[number]
export type Layout = { name: string; part: string; sizes: Size[]; bars: number; events: Event[] }
export type Send = { kind: 'room' | 'hall'; amount: number }
export type Loop = { name: string; sound: string; sizes: Size[]; bars: number; pan: number | null | 'stereo'; send: Send | null }

const noteKey = (e: Event) => `${e.step}|${JSON.stringify(e.layers)}`
const placed = (e: Event) => `${e.bar}|${noteKey(e)}`
const inBar = (events: Event[], b: number, step?: number) => events.filter((e) => e.bar === b && (step === undefined || e.step === step)).map(noteKey).sort().join(';')

export function periodOf(events: Event[], bars: number): number {
  return [1, 2, 4, 8].find((p) => bars % p === 0 && Array.from({ length: bars }, (_, b) => inBar(events, b) === inBar(events, b % p)).every(Boolean)) ?? bars
}

export function layoutsOf(part: string, name: string, bySize: Record<Size, Event[]>, bars: number): Layout[] {
  const sets = SIZES.map((s) => new Set(bySize[s].map(placed)))
  const playing = SIZES.filter((_, i) => sets[i].size)
  const nested = SIZES.every((_, i) => i === 0 || [...sets[i - 1]].every((k) => sets[i].has(k)))
  const all = new Map(SIZES.flatMap((s) => bySize[s].map((e) => [placed(e), e] as const)))
  const groups = new Map<string, { sizes: Size[]; events: Event[] }>()
  const add = (sizes: Size[], e: Event) => { const g = groups.get(sizes.join('+')) ?? { sizes, events: [] }; g.events.push(e); groups.set(sizes.join('+'), g) }
  if (nested) for (const [k, e] of all) add(SIZES.filter((_, i) => sets[i].has(k)), e)
  else for (const [k, e] of all) for (const s of new Set(SIZES.flatMap((size, i) => (sets[i].has(k) ? [[...sets[i]].sort().join()] : [])))) add(SIZES.filter((_, i) => [...sets[i]].sort().join() === s), e)
  return [...groups.values()].flatMap(({ sizes, events }) => {
    const base = label(name) + (sizes.join() === playing.join() ? '' : `_${sizes.join('_')}`)
    const beat = new Set(Array.from({ length: STEPS }, (_, s) => s).filter((s) => inBar(events, 0, s) && Array.from({ length: bars }, (_, b) => inBar(events, b, s) === inBar(events, 0, s)).every(Boolean)))
    const kept = events.filter((e) => beat.has(e.step)), rest = events.filter((e) => !beat.has(e.step))
    const parts = kept.length && rest.length ? [{ name: `${base}_beat`, events: kept }, { name: base, events: rest }] : [{ name: base, events }]
    return parts.map((x) => ({ ...x, part, sizes, bars: periodOf(x.events, bars) }))
  })
}

export function loopOf(layout: Layout, sound: string): Loop {
  const layers = layout.events.flatMap((e) => e.layers)
  const pans = new Set(layers.map((l) => (l.pan === undefined ? null : panOf(l.pan))))
  const pan = pans.size > 1 ? 'stereo' : [...pans][0]
  const kind = layers[0].room ? 'room' : layers[0].hall ? 'hall' : null
  if (kind && !layers.every((l) => l[kind] === layers[0][kind])) throw new Error(`${layout.name} sends its notes to the ${kind} at different amounts`)
  const amount = kind ? layers[0][kind]! : 0
  return { name: layout.name, sound, sizes: layout.sizes, bars: layout.bars, pan, send: kind ? { kind, amount } : null }
}

export function tuneText(picks: Pick[], layouts: Layout[], bars: number, synth: (part: string) => boolean, tops: Record<string, number>, full: (part: string) => Event[]): string {
  const sounds = picks.map((pick) => soundText(pick.name, synth(pick.part) ? synthSound(pick, full(pick.part), bars) : bandSound(pick)))
  const layers = layouts.map((l, i) => {
    const pick = picks.find((p) => p.part === l.part)!
    return `${l.name}: ${synth(l.part) ? synthLayer(pick, l.events, bars, i + 1, tops[l.part]) : bandLayer(pick, l.events, bars, i + 1, tops[l.part])}`
  })
  return `setcpm(${BPM} / 4)\nconst ms = msAt(${BPM})\n\n${sounds.join('\n\n')}\n\n${layers.join('\n\n')}\n`
}
