import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyze, heard as phonOf, masking, type Metrics, oneLine } from './analysis.ts'
import { bandOf, readAt } from './band.ts'
import { decodeWav, encodeWav, trim } from './audio.ts'
import type { Pcm } from './dsp.ts'
import { type Action, type Layers, cut, open, ROOT } from './engine.ts'
import { type Finding, type Shown, pair, picture, sheet, thumb } from './picture.ts'
import { png } from './png.ts'
import { type OverlapVerdict, judgeOverlap } from './overlaps.ts'
import { type FamilyVerdict, type Rules, type Surface, type Verdict, bandCues, entryFor, judge, judgeFamily, loadRules, playedOf, RULES_PATH, surfaceOf, takeScore } from './rules.ts'

export const TAKES = join(ROOT, '.qa', 'sound', 'takes')
export const LEAD = 0.5
export const PRE = 0.02

export type Program = {
  beds: { bed: string; intensities: number[]; bars: number }[]
  variants?: Record<string, { cue: string; rateScale: number; about?: string }>
  scenes: Record<string, { about: string; seconds: number; actions: Action[] }>
}
export const loadProgram = (): Program => JSON.parse(readFileSync(fileURLToPath(new URL('./program.json', import.meta.url)), 'utf8')) as Program

export type Kind = 'cue' | 'bed' | 'scene'
export type Row = {
  name: string
  kind: Kind
  group: string
  about?: string
  role: string | null
  tier: string | null
  seconds: number
  score: number
  fails: number
  warns: number
}
export type Take = {
  id: string
  number: number
  slug: string
  why: string
  created: string
  commit: string
  ref: string | null
  dirty: boolean
  recipes: string | null
  score: number
  scores: { cues: number | null; beds: number | null; scenes: number | null; families: number | null; overlaps?: number | null }
  notes: string[]
  sounds: Row[]
  families: { id: string; score: number }[]
  overlaps?: { id: string; score: number }[]
}
export type Card = {
  take: string
  score: number
  sounds: Record<string, { kind: Kind; verdict: Verdict; metrics: Metrics }>
  families: FamilyVerdict[]
  overlaps?: OverlapVerdict[]
}

export type Sound = { name: string; kind: Kind; about?: string; pcm: Pcm; metrics: Metrics }

const mean = (v: number[]) => (v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null)

export function list(): Take[] {
  if (!existsSync(TAKES)) return []
  return readdirSync(TAKES).sort().flatMap((dir) => {
    const file = join(TAKES, dir, 'take.json')
    return existsSync(file) ? [JSON.parse(readFileSync(file, 'utf8')) as Take] : []
  })
}

export function find(word: string): Take {
  const all = list()
  const hit = word === 'latest' ? all.at(-1) : all.find((t) => t.id === word) ?? all.find((t) => t.slug === word) ?? all.find((t) => t.number === Number(word))
  if (!hit) throw new Error(`no take ${word}; takes: ${all.map((t) => t.id).join(', ') || 'none'}`)
  return hit
}

export function recipeIn(file: string, read: Layers | Record<string, Layers> | { recipes: Record<string, Layers>; standard: unknown }, key?: string): { recipe: Layers | undefined; cue: string; name: string } {
  const json = !Array.isArray(read) && 'standard' in read ? read.recipes : read as Layers | Record<string, Layers>
  const stem = basename(file, '.json')
  if (Array.isArray(json)) return { recipe: json, cue: stem, name: stem }
  const cue = key ?? Object.keys(json)[0]
  return { recipe: json[cue], cue, name: `${stem}-${cue}` }
}

export const card = (take: Take): Card => JSON.parse(readFileSync(join(TAKES, take.id, 'scorecard.json'), 'utf8')) as Card
export const wavOf = (take: Take, name: string): Pcm => decodeWav(readFileSync(join(TAKES, take.id, 'wav', `${name}.wav`)))

const groupOf = (rules: Rules, s: { name: string; kind: Kind }) =>
  s.kind === 'bed' ? 'beds' : s.kind === 'scene' ? 'scenes' : rules.families.find((f) => f.members.includes(s.name))?.id ?? 'other'

const findingsOf = (v: Verdict): Finding[] => v.results.flatMap((r) => (r.status === 'skip' ? [] : [{ status: r.status, text: r.text }]))

export function shownOf(take: string, s: Sound, v: Verdict, commit: string): Shown {
  return {
    name: s.name,
    caption: `take ${take}  |  ${v.role ?? 'no role'}${v.tier ? `, ${v.tier} tier` : ''}  |  commit ${commit.slice(0, 7)}${s.about ? `  |  ${s.about}` : ''}`,
    pcm: s.pcm,
    metrics: s.metrics,
    score: v.score,
    findings: findingsOf(v),
  }
}

export function write(dir: string, meta: Omit<Take, 'score' | 'scores' | 'sounds' | 'families' | 'overlaps'>, sounds: Sound[], rules: Rules, log: (line: string) => void = () => {}): Take {
  for (const sub of ['wav', 'png', 'thumb']) mkdirSync(join(dir, sub), { recursive: true })
  const byName: Record<string, Metrics> = Object.fromEntries(sounds.map((s) => [s.name, s.metrics]))
  for (const s of sounds) {
    const entry = entryFor(rules, s.name)
    const bed = entry.over ? sounds.find((b) => b.name === entry.over) : undefined
    if (bed) s.metrics.masking = { ...masking(s.pcm, bed.pcm, entry.duckDb ?? 0), over: bed.name }
    if (s.metrics.loudness.phon === undefined) Object.assign(s.metrics.loudness, phonOf(s.pcm))
    if (s.kind === 'cue') s.metrics.played = playedOf(rules, entry, s.pcm, s.metrics)
  }
  const place = (s: Sound) => {
    const family = rules.families.findIndex((f) => f.members.includes(s.name))
    return s.kind === 'scene' ? [3, 0] : s.kind === 'bed' ? [2, 0] : family < 0 ? [1, 0] : [0, family * 1000 + rules.families[family].members.indexOf(s.name)]
  }
  sounds = sounds.map((s, i) => ({ s, i, at: place(s) })).sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.i - b.i).map((x) => x.s)
  const engine = join(dir, 'recipes.json')
  const stored = existsSync(engine) ? (JSON.parse(readFileSync(engine, 'utf8')) as { recipes?: Record<string, Layers>; limiter?: { threshold?: number } }) : {}
  const limiter = stored.limiter?.threshold ?? null
  const band = bandCues(stored.recipes ?? {}, loadProgram().variants ?? {})
  const verdicts = new Map(sounds.map((s) => [s.name, judge(rules, { ...entryFor(rules, s.name), band: band.has(s.name) }, s.metrics)]))
  const families = rules.families.map((f) => judgeFamily(rules, f, byName, band)).filter((f) => f.results.some((r) => r.status !== 'skip'))
  const heard = Object.fromEntries(sounds.map((s) => [s.name, { pcm: s.pcm, metrics: s.metrics, leadMs: s.kind === 'cue' ? PRE * 1000 : 0, bed: s.kind === 'bed' }]))
  const overlaps = (rules.overlaps ?? []).map((o) => judgeOverlap(rules, o, heard, limiter)).filter((o) => o.results.some((r) => r.status !== 'skip'))
  for (const o of overlaps) log(`  overlap ${o.id.padEnd(16)} ${String(o.score).padStart(5)}  ${o.results.filter((r) => r.status === 'fail' || r.status === 'warn').map((r) => r.text).join(' | ')}`)
  const rows: Row[] = []
  const thumbs: ReturnType<typeof thumb>[] = []
  for (const s of sounds) {
    const v = verdicts.get(s.name)!
    const shown = shownOf(meta.id, s, v, meta.commit)
    writeFileSync(join(dir, 'wav', `${s.name}.wav`), encodeWav(s.pcm))
    writeFileSync(join(dir, 'png', `${s.name}.png`), png(picture(shown)))
    const small = thumb(shown)
    thumbs.push(small)
    writeFileSync(join(dir, 'thumb', `${s.name}.png`), png(small))
    rows.push({
      name: s.name, kind: s.kind, group: groupOf(rules, s), about: s.about, role: v.role, tier: v.tier, seconds: s.metrics.seconds, score: v.score,
      fails: v.results.filter((r) => r.status === 'fail').length, warns: v.results.filter((r) => r.status === 'warn').length,
    })
    log(`  ${s.name.padEnd(22)} ${String(v.score).padStart(5)}  ${v.results.filter((r) => r.status === 'fail').map((r) => r.id).join(' ')}`)
  }
  const of = (kind: Kind) => mean(rows.filter((r) => r.kind === kind).map((r) => r.score))
  const score = takeScore(rules, rows.map((r) => r.score), [...families, ...overlaps].map((f) => f.score))
  const take: Take = {
    ...meta, score,
    scores: { cues: of('cue'), beds: of('bed'), scenes: of('scene'), families: mean(families.map((f) => f.score)), overlaps: mean(overlaps.map((o) => o.score)) },
    sounds: rows, families: families.map((f) => ({ id: f.id, score: f.score })), overlaps: overlaps.map((o) => ({ id: o.id, score: o.score })),
  }
  const PER = 24
  for (let i = 0; i < thumbs.length; i += PER)
    writeFileSync(join(dir, `sheet-${i / PER + 1}.png`), png(sheet(`take ${meta.id}  score ${score}  (${i + 1} to ${Math.min(thumbs.length, i + PER)} of ${thumbs.length})`, thumbs.slice(i, i + PER))))
  const scorecard: Card = {
    take: meta.id, score,
    sounds: Object.fromEntries(sounds.map((s) => [s.name, { kind: s.kind, verdict: verdicts.get(s.name)!, metrics: s.metrics }])),
    families,
    overlaps,
  }
  writeFileSync(join(dir, 'scorecard.json'), oneLine(JSON.stringify(scorecard, null, 1)))
  writeFileSync(join(dir, 'take.json'), JSON.stringify(take, null, 2))
  copyFileSync(RULES_PATH, join(dir, 'rules.json'))
  return take
}

export type TakeOptions = { slug: string; why: string; ref?: string; recipes?: string; number?: number; replace?: boolean; only?: string[]; log?: (line: string) => void }

export async function make(o: TakeOptions): Promise<Take> {
  const log = o.log ?? (() => {})
  if (!/^[a-z0-9][a-z0-9-]*$/.test(o.slug)) throw new Error('a take slug is lowercase letters, digits and dashes')
  const taken = list()
  const number = o.number ?? (taken.length ? Math.max(...taken.map((t) => t.number)) + 1 : 0)
  const id = `${String(number).padStart(2, '0')}-${o.slug}`
  const dir = join(TAKES, id)
  const clash = existsSync(TAKES) ? readdirSync(TAKES).filter((d) => d.startsWith(`${String(number).padStart(2, '0')}-`)) : []
  if (clash.length && !o.replace) throw new Error(`take ${clash[0]} exists; pass --replace to render over it`)
  const rules = loadRules(), program = loadProgram()
  const dialled = o.recipes ? (JSON.parse(readFileSync(o.recipes, 'utf8')) as Record<string, Layers>) : undefined
  const session = await open(o.ref)
  const sounds: Sound[] = []
  const notes: string[] = []
  try {
    const engine = await session.describe()
    const wanted = (name: string) => !o.only?.length || o.only.some((w) => name.includes(w))
    const cues = [...new Set([...Object.keys(engine.recipes), ...Object.keys(dialled ?? {})])]
    for (const cue of cues) {
      const entry = entryFor(rules, cue)
      if (!entry.role) notes.push(`${cue} has no role in rules.json`)
      const tier = engine.standard[cue]
      if (tier && tier !== 'exempt' && entry.tier !== tier) notes.push(`${cue} is ${tier} in the engine's STANDARD and ${entry.tier ?? 'untiered'} in rules.json`)
    }
    const variants = Object.entries(program.variants ?? {}).filter(([, v]) => cues.includes(v.cue)).map(([name, v]) => ({ name, ...v }))
    for (const { name, cue, rateScale, about } of [...cues.map((cue) => ({ name: cue, cue, rateScale: 1, about: undefined })), ...variants].filter((s) => wanted(s.name))) {
      const r = await session.render({ actions: [{ at: LEAD, cue, rateScale }], recipes: dialled })
      const pcm = trim(cut(r.pcm, LEAD - PRE))
      const metrics = analyze(pcm, PRE * 1000).metrics
      metrics.band = await bandOf({ ...engine.recipes, ...dialled }[cue], readAt(o.ref ? session.commit : null), rateScale)
      sounds.push({ name, kind: 'cue', about, pcm, metrics })
      log(`rendered ${name}`)
    }
    for (const b of program.beds) for (const intensity of b.intensities) {
      const name = `bed-${b.bed}-${intensity}`
      if (!engine.beds[b.bed]) { notes.push(`this engine has no bed ${b.bed}`); continue }
      if (!wanted(name) && !sounds.some((s) => entryFor(rules, s.name).over === name)) continue
      const seconds = (b.bars * 16 * 15) / engine.beds[b.bed].bpm
      const r = await session.render({ seconds, actions: [{ at: 0, bed: b.bed, intensity }] })
      sounds.push({ name, kind: 'bed', about: `${b.bed} at intensity ${intensity}, ${b.bars} bars`, pcm: r.pcm, metrics: analyze(r.pcm).metrics })
      log(`rendered ${name}`)
    }
    for (const [scene, s] of Object.entries(program.scenes)) {
      const name = `scene-${scene}`
      if (!wanted(name)) continue
      try {
        const r = await session.render({ seconds: s.seconds, actions: s.actions, recipes: dialled })
        const metrics = analyze(r.pcm).metrics
        metrics.mixer = { limiterDb: r.limiterDb }
        sounds.push({ name, kind: 'scene', about: s.about, pcm: r.pcm, metrics })
        log(`rendered ${name}`)
      } catch (err) {
        notes.push(`scene ${scene} did not render: ${(err as Error).message}`)
      }
    }
    if (o.replace) for (const d of clash) rmSync(join(TAKES, d), { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'recipes.json'), JSON.stringify({ recipes: { ...engine.recipes, ...dialled }, standard: engine.standard, beds: engine.beds, limiter: engine.limiter }, null, 1))
    const take = write(dir, {
      id, number, slug: o.slug, why: o.why, created: new Date().toISOString(), commit: session.commit, ref: o.ref ?? null, dirty: session.dirty,
      recipes: o.recipes ?? null, notes,
    }, sounds, rules, log)
    writeFileSync(join(dir, 'why.txt'), `${o.why}\n`)
    return take
  } finally {
    await session.close()
  }
}

function filled(m: Metrics, pcm: Pcm): Metrics {
  return {
    ...m,
    loudness: m.loudness.heldPhon === undefined ? { ...m.loudness, heldPhon: phonOf(pcm).heldPhon } : m.loudness,
  }
}

export async function rescore(word: string, log: (line: string) => void = () => {}, fresh = false): Promise<Take> {
  const take = find(word), old = card(take)
  const engine = join(TAKES, take.id, 'recipes.json')
  const recipes = existsSync(engine) ? (JSON.parse(readFileSync(engine, 'utf8')) as { recipes: Record<string, Layers> }).recipes : {}
  const variants = loadProgram().variants ?? {}
  const sounds: Sound[] = []
  for (const row of take.sounds) {
    const { masking: _dropped, played: _played, ...kept } = old.sounds[row.name].metrics
    const pcm = wavOf(take, row.name)
    const metrics = fresh ? { ...analyze(pcm, row.kind === 'cue' ? PRE * 1000 : 0).metrics, ...(kept.mixer ? { mixer: kept.mixer } : {}) } : filled(kept, pcm)
    const v = variants[row.name]
    if (row.kind === 'cue' && (fresh || !('band' in kept))) metrics.band = await bandOf(recipes[v?.cue ?? row.name], readAt(take.dirty ? null : take.commit), v?.rateScale ?? 1)
    else if (!fresh) metrics.band = kept.band
    sounds.push({ name: row.name, kind: row.kind, about: row.about, pcm, metrics })
  }
  const { score: _s, scores: _c, sounds: _r, families: _f, overlaps: _o, ...meta } = take
  return write(join(TAKES, take.id), meta, sounds, loadRules(), log)
}

export type Level = { name: string; tier: string; on: Surface; phon: number; target: number; offPhon: number; gainDb: number; peakAfterDb: number }

export function levels(word: string): { take: Take; rows: Level[] } {
  const take = find(word), rules = loadRules(), c = card(take)
  const rows: Level[] = []
  for (const row of take.sounds) {
    const entry = entryFor(rules, row.name)
    const target = entry.tier === undefined ? undefined : rules.phonTiers[entry.tier]
    if (row.kind !== 'cue' || target === undefined) continue
    const pcm = wavOf(take, row.name)
    const at = (gainDb: number) => phonOf(pcm, gainDb).phon
    const phon = at(0)
    let [g0, p0] = [0, phon], g1 = target - phon, p1 = at(g1)
    for (let i = 0; i < 4 && Math.abs(p1 - target) > 0.05; i++) {
      const slope = Math.abs(p1 - p0) > 1e-6 ? (p1 - p0) / (g1 - g0) : 1
      ;[g0, p0] = [g1, p1]
      g1 += (target - p1) / slope
      p1 = at(g1)
    }
    rows.push({
      name: row.name, tier: entry.tier!, on: surfaceOf(entry), phon, target, offPhon: Math.round((phon - target) * 10) / 10,
      gainDb: Math.round(g1 * 10) / 10, peakAfterDb: Math.round((c.sounds[row.name].metrics.loudness.truePeakDb + g1) * 10) / 10,
    })
  }
  writeFileSync(join(TAKES, take.id, 'level.json'), JSON.stringify(rows, null, 1))
  return { take, rows }
}

const DELTAS: [label: string, path: (m: Metrics) => number | null][] = [
  ['LUFS', (m) => m.loudness.lufs100],
  ['felt', (m) => m.loudness.perceived],
  ['phon', (m) => m.loudness.phon ?? null],
  ['held', (m) => m.loudness.heldPhon ?? null],
  ['dBTP', (m) => m.loudness.truePeakDb],
  ['<120Hz', (m) => m.spectrum.weightDb],
  ['sub', (m) => m.spectrum.db.sub],
  ['bands', (m) => m.spectrum.occupied],
  ['punch', (m) => m.anatomy.punchDb],
  ['T60', (m) => m.anatomy.t60Ms],
  ['in6dB', (m) => m.shape?.within6Ms ?? null],
  ['late/early', (m) => m.shape?.decay.ratio ?? null],
  ['rough%', (m) => (typeof m.roughness?.value === 'number' ? m.roughness.value * 100 : null)],
  ['width', (m) => m.stereo.widthDb],
  ['phone', (m) => m.translation.phone.lostDb],
]

export const BED_MOVE_PHON = 3

export function compare(a: string, b: string, only: string[] = [], log: (line: string) => void = console.log): string {
  const ta = find(a), tb = find(b), ca = card(ta), cb = card(tb)
  const out = join(ROOT, '.qa', 'sound', 'compare', `${ta.id}__${tb.id}`)
  mkdirSync(out, { recursive: true })
  const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}`
  log(`${ta.id} (${ta.score}) -> ${tb.id} (${tb.score}): ${signed(tb.score - ta.score)}`)
  log(`${'sound'.padEnd(22)} ${'score'.padStart(13)}  ${DELTAS.map(([label]) => label.padStart(10)).join(' ')}  rules that changed`)
  for (const row of tb.sounds) {
    if (only.length && !only.some((w) => row.name.includes(w))) continue
    const x = ca.sounds[row.name], y = cb.sounds[row.name]
    if (!x) { log(`${row.name.padEnd(22)} new in ${tb.id}: ${y.verdict.score}`); continue }
    if (row.kind === 'bed') for (const [take, z] of [[ta, x], [tb, y]] as const) if (z.metrics.loudness.heldPhon === undefined) z.metrics.loudness.heldPhon = phonOf(wavOf(take, row.name)).heldPhon
    const deltas = DELTAS.map(([, path]) => {
      const p = path(x.metrics), q = path(y.metrics)
      return (p === null || q === null ? '-' : Math.abs(q - p) < 0.05 ? '.' : signed(q - p)).padStart(10)
    })
    const was = new Map(x.verdict.results.map((r) => [r.id, r.status]))
    const changed = y.verdict.results.filter((r) => was.get(r.id) !== r.status).map((r) => `${r.id} ${was.get(r.id) ?? 'new'}>${r.status}`)
    log(`${row.name.padEnd(22)} ${`${x.verdict.score}>${y.verdict.score}`.padStart(13)}  ${deltas.join(' ')}  ${changed.join(', ')}`)
    const [hx, hy] = [x.metrics.loudness.heldPhon, y.metrics.loudness.heldPhon]
    if (row.kind === 'bed' && typeof hx === 'number' && typeof hy === 'number' && Math.abs(hy - hx) > BED_MOVE_PHON)
      log(`    WARN ${row.name} is ${signed(hy - hx)} phon as heard (held ${hx} to ${hy}) at ${signed((y.metrics.loudness.integrated ?? 0) - (x.metrics.loudness.integrated ?? 0))} LUFS; its level is set in LUFS, which does not hear the change`)
    const show = (take: Take, c: Card): Shown => shownOf(take.id, { name: row.name, kind: row.kind, about: row.about, pcm: wavOf(take, row.name), metrics: c.sounds[row.name].metrics }, c.sounds[row.name].verdict, take.commit)
    writeFileSync(join(out, `${row.name}.png`), png(pair(show(ta, ca), show(tb, cb))))
  }
  for (const row of ta.sounds) if (!cb.sounds[row.name] && (!only.length || only.some((w) => row.name.includes(w)))) log(`${row.name.padEnd(22)} gone from ${tb.id}`)
  for (const [kind, now, was] of [['family', cb.families, ca.families], ['overlap', cb.overlaps ?? [], ca.overlaps ?? []]] as const) for (const f of now) {
    const before = was.find((x) => x.id === f.id)
    const had = new Map(before?.results.map((r) => [r.id, r.status]))
    const changed = before ? f.results.filter((r) => had.get(r.id) !== r.status).map((r) => `${r.id} ${had.get(r.id) ?? 'new'}>${r.status}`) : []
    log(`${kind} ${f.id.padEnd(18)} ${before ? `${before.score}>` : ''}${f.score}  ${changed.join(', ')}`)
    if (kind === 'overlap') for (const r of f.results) if (r.status === 'fail' || r.status === 'warn') log(`    ${r.status.toUpperCase().padEnd(4)} ${r.text}`)
  }
  return out
}
