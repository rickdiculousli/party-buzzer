import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join, relative } from 'node:path'
import { cached, loadManifest, ROOT } from './manifest.ts'

export const REFERENCE = join(ROOT, '.agents', 'skills', 'strudel-composing', 'references', 'strudel.md')

export type Example = { line: number; code: string }
export type Failure = Example & { problems: string[] }
export type SampleMap = { map: Record<string, unknown>; alias: Record<string, unknown> | null }
export type Report = { examples: number; haps: number; failures: Failure[]; unchecked: Map<string, number> }

const CYCLES = 4
const BAD_LOG = /\bwarn|\berror|deprecat|not found|cannot|can't|failed|invalid|unknown|fall(ing)? back/i
const NOTE = /^[a-gA-G][#bsf]*-?[0-9]*$/
const REST = ['-', '~', '_']

registerHooks({
  resolve(specifier, context, nextResolve) {
    const r = nextResolve(specifier, context)
    return /@kabelsalat\/[a-z]+\/dist\/index\.js$/.test(r.url) ? { ...r, url: r.url.replace(/index\.js$/, 'index.mjs'), format: 'module' } : r
  },
})

export function sampleMaps(): SampleMap[] | null {
  const maps: SampleMap[] = []
  for (const source of Object.values(loadManifest().sources)) {
    if (source.sounds) maps.push({ map: source.sounds, alias: null })
    if (!source.map) continue
    const map = cached(source.map.sha256), alias = source.alias ? cached(source.alias.sha256) : null
    if (!map || (source.alias && !alias)) return null
    maps.push({ map: JSON.parse(map.toString()), alias: alias && JSON.parse(alias.toString()) })
  }
  return maps
}

export function examples(markdown: string): Example[] {
  const lines = markdown.split('\n')
  const found: Example[] = []
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(/^(\s*)(```+|~~~+)\s*strudel\b(.*)$/)
    if (!open) continue
    const [, indent, fence, info] = open
    const body: string[] = []
    let j = i + 1
    for (; j < lines.length && !lines[j].startsWith(indent + fence); j++) body.push(lines[j].slice(indent.length))
    if (/\beach\b/.test(info)) {
      let chunk: Example | undefined
      body.forEach((text, k) => {
        if (!text.trim() || /^\s*\/\//.test(text)) return
        if (chunk && /^(\s|[.)\]}])/.test(text)) chunk.code += '\n' + text
        else found.push((chunk = { line: i + 2 + k, code: text }))
      })
    } else found.push({ line: i + 1, code: body.join('\n') })
    i = j
  }
  return found
}

export type Written = { at: number; midi: number | null }

let queue: Promise<unknown> = Promise.resolve()
const alone = <T>(run: () => Promise<T>): Promise<T> => {
  const next = queue.then(run)
  queue = next.catch(() => {})
  return next
}

export const writtenNotes = (code: string, cycles: number): Promise<Written[]> => alone(() => readNotes(code, cycles))

async function readNotes(code: string, cycles: number): Promise<Written[]> {
  const saved = { log: console.log, warn: console.warn, error: console.error, fetch: globalThis.fetch }
  console.log = console.warn = console.error = () => {}
  globalThis.fetch = async () => { throw new Error('network is disabled while a chart is read') }
  try {
    const core = await import('@strudel/core')
    const mini = await import('@strudel/mini')
    const tonal = await import('@strudel/tonal')
    const webaudio = await import('@strudel/webaudio')
    const { transpiler } = await import('@strudel/transpiler')
    await core.evalScope(core, mini, tonal, webaudio)
    let failed: Error | undefined
    const repl = core.repl({ defaultOutput: () => {}, getTime: () => 0, transpiler, onEvalError: (err: Error) => (failed = err) })
    const pattern = await repl.evaluate(code, false)
    if (failed || !pattern) throw failed ?? new Error('the chart evaluates to no pattern')
    const cps = repl.scheduler.cps as number
    const midi = (v: Record<string, unknown>) => typeof v.freq === 'number' ? core.freqToMidi(v.freq) : typeof v.note === 'number' ? v.note : typeof v.note === 'string' ? core.noteToMidi(v.note) : null
    return (pattern.queryArc(0, cycles, { _cps: cps }) as { whole: { begin: { valueOf(): number } }; value: Record<string, unknown>; hasOnset(): boolean }[])
      .filter((h) => h.hasOnset())
      .map((h) => ({ at: h.whole.begin.valueOf() / cps, midi: typeof h.value === 'object' ? midi(h.value) : null }))
      .sort((a, b) => a.at - b.at)
  } finally {
    Object.assign(console, { log: saved.log, warn: saved.warn, error: saved.error })
    globalThis.fetch = saved.fetch
  }
}

export const check = (markdown: string, samples: SampleMap[] | null): Promise<Report> => alone(() => checked(markdown, samples))

async function checked(markdown: string, samples: SampleMap[] | null): Promise<Report> {
  const saved = { log: console.log, warn: console.warn, error: console.error, fetch: globalThis.fetch }
  let captured: string[] | null = null
  const clean = (a: unknown[]) => a.map(String).join(' ').replace(/^%c/, '').replace(/ background-color: black;.*$/, '')
  console.log = (...a) => void captured?.push(clean(a))
  console.warn = (...a) => void captured?.push('[console.warn] ' + clean(a))
  console.error = () => {}
  globalThis.fetch = async (url) => {
    throw new Error(`network is disabled while the reference is checked (tried ${String(url).slice(0, 80)})`)
  }
  try {
    const core = await import('@strudel/core')
    const mini = await import('@strudel/mini')
    const tonal = await import('@strudel/tonal')
    const webaudio = await import('@strudel/webaudio')
    const { transpiler } = await import('@strudel/transpiler')
    const { default: gm } = await import('@strudel/soundfonts/gm.mjs')
    await core.evalScope(core, mini, tonal, webaudio)
    webaudio.registerSynthSounds()
    webaudio.registerZZFXSounds()
    for (const [name, fonts] of Object.entries(gm)) webaudio.registerSound(name, () => {}, { type: 'soundfont', fonts })
    for (const { map, alias } of samples ?? []) {
      await webaudio.samples(map, map._base || 'file:///')
      if (alias) await webaudio.aliasBank(alias)
    }
    const builtin = new Set(Object.keys(webaudio.soundMap.get()))

    let evalError: Error | undefined
    const repl = core.repl({ defaultOutput: () => {}, getTime: () => 0, transpiler, onEvalError: (err: Error) => (evalError = err) })
    const report: Report = { examples: 0, haps: 0, failures: [], unchecked: new Map() }
    for (const example of examples(markdown)) {
      report.examples++
      const problems: string[] = []
      evalError = undefined
      repl.setCps(0.5)
      captured = []
      let haps: { value: unknown; hasOnset(): boolean }[] = []
      try {
        const pattern = await repl.evaluate(example.code, false)
        if (evalError) throw evalError
        if (!pattern) throw new Error('evaluation returned no pattern')
        haps = pattern.queryArc(0, CYCLES, { _cps: repl.scheduler.cps })
      } catch (err) {
        problems.push(`throws: ${(err as Error).message}`)
      }
      for (const msg of captured) if (!/^\[eval\] (code updated|error)/.test(msg) && BAD_LOG.test(msg)) problems.push(`logs: ${msg.slice(0, 200)}`)
      captured = null
      const onsets = haps.filter((h) => h.hasOnset())
      if (!problems.length && !onsets.length) problems.push(`no haps in the first ${CYCLES} cycles`)
      const sounds = new Set(Object.keys(webaudio.soundMap.get()))
      const seen = new Set<string>()
      const once = (key: string, problem: string) => {
        if (!seen.has(key)) problems.push(problem)
        seen.add(key)
      }
      for (const { value: v } of onsets) {
        if (typeof v !== 'object' || v === null || Array.isArray(v)) {
          once('#plain', `hap value ${JSON.stringify(v)} is not a control object (append .note() or .s())`)
          continue
        }
        const c = v as Record<string, unknown>
        for (const [key, val] of Object.entries(c)) if (Number.isNaN(val)) once(`nan:${key}`, `control ${key} is NaN`)
        if (typeof c.note === 'string' && !NOTE.test(c.note)) once(`note:${c.note}`, `note "${c.note}" is not a note name`)
        if (c.s === undefined || REST.includes(c.s as string)) continue
        if (typeof c.s !== 'string') {
          once('#s', `s is ${JSON.stringify(c.s)}, not a string`)
          continue
        }
        const name = (c.bank ? `${c.bank}_${c.s}` : c.s).toLowerCase()
        if (seen.has(name) || sounds.has(name)) continue
        seen.add(name)
        if (samples || builtin.has(c.s.toLowerCase())) problems.push(`sound "${name}" is not registered`)
        else if (!report.unchecked.has(name)) report.unchecked.set(name, example.line)
      }
      report.haps += onsets.length
      if (problems.length) report.failures.push({ ...example, problems })
    }
    return report
  } finally {
    Object.assign(console, { log: saved.log, warn: saved.warn, error: saved.error })
    globalThis.fetch = saved.fetch
  }
}

export const describe = (file: string, f: Failure) => `${relative(ROOT, file)}:${f.line}: ${f.problems.join('; ')}`

if (import.meta.main) {
  const file = process.argv[2] ?? REFERENCE
  const samples = sampleMaps()
  const report = await check(readFileSync(file, 'utf8'), samples)
  for (const f of report.failures) console.log(`${describe(file, f)}\n${f.code.replace(/^/gm, '  | ')}`)
  if (!samples) console.log('sample names not checked: the sample maps in tools/band/instruments.json are not all in cache/band/instruments/')
  console.log(`${report.examples} examples, ${report.examples - report.failures.length} pass, ${report.failures.length} fail; ${report.haps} haps queried`)
  process.exitCode = report.failures.length ? 1 : 0
}
