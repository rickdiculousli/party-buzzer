import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { bandFile, isVoice, type Slot, type Voice } from '../../client/band/charts.ts'
import { scratch } from '../band/manifest.ts'
import { chartOf } from '../band/record.ts'
import { withShared } from '../band/shared.ts'
import { open as openBand } from '../band/render.ts'
import { readSlots, slotPcm, slotSummary, slotWarnings, tuning } from '../band/slots.ts'
import { analyze, BANDS, lookup, type Metrics, series, type Series, type Shape, storedStep, TELEMETRY_FLOOR } from './bench/analysis.ts'
import { encodeWav, load, trim } from './bench/audio.ts'
import { arrivals, type Band, bandOf, readAt } from './bench/band.ts'
import { type Pcm, db10, mid, midiOf, noteOf, percentile } from './bench/dsp.ts'
import { cut, open, ROOT } from './bench/engine.ts'
import { judgeMoment, readMoment, type Stem } from './bench/moment.ts'
import { type MomentScript, MOMENTS } from './bench/moments.ts'
import { picture } from './bench/picture.ts'
import { png } from './bench/png.ts'
import { type Entry, type Verdict, bandPlayed, entryFor, judge, judged, lineOf, loadRules, metricsOf, playedOf, rulesOf } from './bench/rules.ts'
import { card, compare, find, LEAD, levels, list, loadProgram, make, PRE, recipeIn, rescore, shownOf, TAKES, wavOf } from './bench/takes.ts'

const USAGE = `sound bench: render through the real engine, measure, picture, judge, and keep takes.

  take <slug> --why "<rationale>" [--at <git-ref>] [--recipes <file.json>] [--only <word,word>] [--number <n>] [--replace]
      render every cue, each bed and every scene into .qa/sound/takes/<nn>-<slug>/, then its tune sheet (tune.json)
  ledger                          list the takes with their scores
  compare <take> <take> [--only <word,word>]
      metric and score deltas per sound; side-by-sides into .qa/sound/compare/
  compare <take> <take> --trace <sound> [--bands] [--step <ms>]
      one sound's level over time in both takes, side by side
  trace <take> <sound> [--bands] [--step <ms>] [--from <ms>] [--to <ms>]
      one sound's level over time as a table, with its shape figures
  trace <target> [--bands] [--step <ms>] [--from <ms>] [--to <ms>]
      the same for any target of look: a WAV, a chart, a cue, a bed
  card <take> [--only <word,word>]
      a take's sounds as one row of values each, with the rules that warn or fail,
      and the family and overlap findings that name them
  rescore <take>                  judge a take's stored metrics against today's rules.json and redraw it
  reanalyse <take>                measure a take's stored WAVs again with today's analysis, then judge and redraw it
  look <target> ... [--brief] [--partials] [--slots [<ms>]] [--as <chart>] [--role <role>] [--tier <tier>] [--at <git-ref>] [--rate <x>] [--bars <n>] [--out <dir>] [--json]
      one sound: metrics, verdict, a WAV and a picture. A target is an audio file,
      cue:<name>, recipe:<file.json>[#<name>], bed:<bed>@<intensity>, scene:<name>
      or a chart file (<file>.strudel) [--cycles <n>] [--tail <seconds>] [--mono], rendered by tools/band.
      Several targets, or --brief, give one row each, charts in one browser.
      A voice chart, or --slots, gives one row per slot with its sounding pitch and the ms it takes to come within 6 dB of its level;
      --as <chart> reads and judges every chart file as that entry of charts.ts.
  calibrate [<dir>] [--role <role>] [--metric <path,path>]
      measure a folder of reference sounds (roles in its index.json) and print each rule metric's spread per role,
      and the spread of any other metric named
  moment <name | scene:<name> | file.json> ... [--rows] [--out <dir>]
      sounds that play close together, judged as one: how many compete in front, starts too close to follow,
      build-ups too loud for what they lead to, sharpness, how long it stays loud, sounds nobody hears.
      A name is a worst case in bench/moments.ts, read from the game's own schedule; a file is
      {"about", "actions": [{"at": <s>, "cue" | "file": "<audio file>", "rateScale", "offsetMs", "gainDb", "cutAt": <s>}]}
      or a playtest's report.json, whose cues are what a live game fired
  scenes                          list the scenes and beds a take renders
  level <take>                    each tiered cue's loudness in phon against its tier's target,
      and the gain in dB that would put it there; into <take>/level.json

A take is named by its id (00-baseline), its slug, its number, or "latest".`

const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const has = (name: string) => args.includes(`--${name}`)
const VALUED = new Set(['as', 'why', 'at', 'recipes', 'only', 'number', 'role', 'tier', 'rate', 'bars', 'out', 'metric', 'step', 'trace', 'cycles', 'tail', 'from', 'to'])
const slotsMs = Number(flag('slots'))
const words = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1]?.startsWith('--') && VALUED.has(args[i - 1].slice(2))) && !(args[i - 1] === '--slots' && Number.isFinite(slotsMs)))
const only = flag('only')?.split(',').filter(Boolean)

function shapeLines(s: Shape): string[] {
  const d = s.decay, c = s.cliff, t = s.tail
  const perBand = (of: Shape['bands']['peakMs']) => BANDS.map((b) => `${b.name} ${of[b.name] ?? '-'}`).join(' ')
  return [
    `  shape      last strike at ${s.eventMs} ms, level peak at ${s.peakMs} | within 3 dB of it for ${s.within3Ms} ms, within 6 dB for ${s.within6Ms} | ${d.ratio === null ? 'never falls 20 dB' : `falls 10 dB in ${d.first10Ms} ms (${d.earlyDbPer100} dB per 100 ms), the next 10 in ${d.next10Ms} ms (${d.lateDbPer100}): ${d.ratio} times as fast`} | steepest 100 ms of the fall ${c.db} dB, at ${c.atMs} ms from ${c.fromDb} dB, ${c.overDb} dB more than the 100 ms before`,
    `  bands      peak at ${perBand(s.bands.peakMs)} ms | 20 dB down at ${perBand(s.bands.downMs)} ms | alike ${s.bands.alike ?? '-'}`,
    ...(s.body ? [`  body       the head stands ${-s.body.db} dB over its body, which stays within 6 dB of its own level until ${s.body.within6Ms} ms after the peak | ${s.body.ratio === null ? 'never falls 20 dB under it' : `from the body, the second 10 dB falls ${s.body.ratio} times as fast as the first`} | steepest 100 ms ${s.body.cliffDb} dB`] : []),
    `  tail       ${t.fromMs === null ? 'none between 30 and 50 dB under the peak' : `${t.lengthMs} ms from ${t.fromMs} ms: tonality ${t.tonality}, flatness ${t.flatness}, width ${t.widthDb} dB`} | lows under the last strike ${s.underDb} dB`,
    ...(s.events.peakDb.length > 1 ? [`  strikes    peaks ${s.events.peakDb.join(', ')} dB | dips between ${s.events.dipDb.join(', ')} dB (median ${s.dipDb}) | each falls ${s.events.fallDbPer100.join(', ')} dB per 100 ms`] : []),
  ]
}

type Traced = { id: string; pcm: Pcm; series: Series; shape: Shape }

function tracedOf(id: string, pcm: Pcm): Traced {
  const step = Math.max(5, Number(flag('step') ?? storedStep(pcm.left.length / pcm.rate)))
  return { id, pcm, series: series(mid(pcm), pcm.rate, step), shape: analyze(pcm).metrics.shape }
}

function traced(word: string, sound: string): Traced {
  const take = find(word)
  if (!take.sounds.some((row) => row.name === sound)) throw new Error(`take ${take.id} has no sound ${sound}; it has ${take.sounds.map((row) => row.name).join(', ')}`)
  return tracedOf(take.id, wavOf(take, sound))
}

const dbOf = (power: number | undefined) => (power === undefined ? null : Math.max(TELEMETRY_FLOOR, db10(power)))
const cell = (v: number | null, places = 1) => (v === null ? '-' : v.toFixed(places))

function report(name: string, m: Metrics, bed = false): string[] {
  const l = m.loudness, a = m.anatomy, s = m.spectrum, t = m.translation
  const pct = (v: number) => `${Math.round(v * 100)}%`
  return [
    `${name}: ${m.seconds} s${m.silent ? ' (silent)' : ''}`,
    `  loudness   loudest 100 ms ${l.lufs100} LUFS | momentary ${l.momentary} | integrated ${l.integrated ?? '-'} | perceived ${l.perceived} | ${l.phon} phon (${l.sone} sone, at ${l.phonAtMs} ms)${bed && l.heldPhon != null ? `, held ${l.heldPhon} phon (the median moment)` : ''}${m.played && m.played.gainDb !== 0 ? `, ${m.played.phon} phon as the phone plays it (${m.played.gainDb} dB)` : ''} | exposure ${l.exposure} | peak ${l.peakDb} dBFS, true ${l.truePeakDb} dBTP | crest ${l.crestDb} dB`,
    `  anatomy    onset ${a.onsetMs} ms (pre-roll ${a.preRollMs}) | rise ${a.riseMs} ms, peak at ${a.toPeakMs} | punch ${a.punchDb} dB, head crest ${a.transientCrestDb} | first 15 ms above 2 kHz ${pct(a.headHfShare)} (burst ${a.burstDb} dB) | body ${a.bodyMs} ms | tail ${a.tailMs} ms: -20 dB at ${a.decay20Ms ?? '-'}, -40 at ${a.decay40Ms ?? '-'}, T60 ${a.t60Ms ?? '-'} | length ${a.durationMs} ms`,
    `  events     ${a.events}: ${a.eventsMs.slice(0, 40).join(', ')} ms`,
    `  spectrum   sub ${pct(s.share.sub)} bass ${pct(s.share.bass)} low-mid ${pct(s.share.lowMid)} mid ${pct(s.share.mid)} presence ${pct(s.share.presence)} air ${pct(s.share.air)} | ${s.occupied} of 6 occupied | below 120 Hz ${s.weightDb} dB | tilt ${s.tiltDbPerOct} dB/oct | centroid ${s.centroidHz} Hz, ${s.centroidStartHz} to ${s.centroidEndHz} (${s.centroidMoveOct} oct) | harsh ${s.harshDb} dB | mud ${s.mudDb} dB`,
    `  tone       tonality ${s.tonality}, flatness ${s.flatness} | fundamental ${s.fundamentalHz ?? '-'} Hz, harmonic ${pct(s.harmonicShare)}, inharmonicity ${s.inharmonicity} | partials ${s.partials.map((p) => `${p.note}${p.cents >= 0 ? '+' : ''}${p.cents}c ${p.db}dB`).join(', ')}`,
    `  roughness  ${m.roughness?.value ?? '-'}${m.roughness?.value === null || !m.roughness ? ' (no steady pitched stretch)' : ` over ${m.roughness.steadyMs} ms of steady partials; the roughest pair ${m.roughness.worst}`}`,
    `  melody     ${m.melody.notes.map((n) => `${Math.round(n.midi * 10) / 10}@${n.ms}ms`).join(' ') || 'no notes'} | contour ${m.melody.contour} semitones, last glide ${m.melody.lastGlide}`,
    `  stereo     width ${m.stereo.widthDb} dB (side against mid) | correlation ${m.stereo.correlation} | mono fold-down ${m.stereo.monoLossDb} dB | balance ${m.stereo.balanceDb} dB`,
    `  speakers   ${(['phone', 'laptop', 'tv'] as const).map((k) => `${k} ${t[k].lostDb} dB, weight ${t[k].weight}${t[k].impliedDb === null ? '' : ` (harmonics ${t[k].impliedDb} dB)`}`).join(' | ')}`,
    ...shapeLines(m.shape),
    ...(m.band ? [`  band       ${m.band.layers.map((b) => `${b.chart}: its notes reach their level ${b.arriveMs ?? '-'} ms after the chart writes them at worst (${b.notes?.map(([at, late]) => `${at}:+${late}`).join(' ') ?? 'per note after npm run bench -- reanalyse'}), ${b.behindMs ?? '-'} ms behind the head they start with | ${b.cutDb} dB against its peak where its gate closes or its file ends | ${b.repeat.strikes} identical strikes in a row`).join(' || ')}`] : []),
    ...(m.masking ? [`  over bed   ${m.masking.over}: ${Object.entries(m.masking.marginDb).map(([k, v]) => `${k} ${v}`).join(' ')} dB | ${m.masking.audibleBands} of the ${m.masking.realBands} bands that carry it clear the bed by 6 dB | main band ${m.masking.worstDb} dB`] : []),
    ...(m.mixer ? [`  mixer      limiter ${m.mixer.limiterDb ?? '-'} dB`] : []),
  ]
}

const nameOf = (midi: number) => noteOf(440 * 2 ** ((midi - 69) / 12)).note

function brief(name: string, m: Metrics, verdict?: Verdict, heard = true): string {
  const l = m.loudness, a = m.anatomy, s = m.spectrum
  const n = (x: number | null | undefined) => x ?? '-'
  const line = heard ? lineOf(m, loadRules().familyRules.line) : { midi: [], ms: [] }
  const bed = verdict?.role === 'bed'
  return [
    `${name.padEnd(18)}${verdict?.role ? ` score ${verdict.score}` : ''} perc ${l.perceived} phon ${l.phon}${bed && l.heldPhon != null ? ` held ${l.heldPhon}` : ''} peak ${l.truePeakDb}${l.integrated === null ? '' : ` integrated ${l.integrated}`}`,
    ...(m.band ? [`beat ${n(m.band.arriveMs)} behind ${n(m.band.behindMs)} cut ${m.band.cutDb} repeat ${m.band.repeat.strikes}`] : []),
    BANDS.map((b) => `${b.name.slice(0, 3)} ${Math.round(s.share[b.name] * 100)}`).join(' '),
    `cen ${s.centroidHz} ton ${s.tonality} rough ${n(m.roughness?.value)} mud ${s.mudDb} harsh ${s.harshDb} weight ${s.weightDb} width ${m.stereo.widthDb}`,
    `tv ${m.translation.tv.lostDb} phone ${m.translation.phone.lostDb}`,
    `rise ${a.riseMs} punch ${a.punchDb} body ${a.bodyMs} t60 ${n(a.t60Ms)} len ${a.durationMs}`,
    ...(heard ? [`in6 ${m.shape.within6Ms} falls ${n(m.shape.decay.earlyDbPer100)} then ${n(m.shape.decay.lateDbPer100)} cliff ${m.shape.cliff.overDb} late ${n(m.shape.late?.overDb)} under ${m.shape.underDb}`] : []),
    `events ${a.eventsMs.slice(0, 12).join(' ')}${a.eventsMs.length > 12 ? ` (+${a.eventsMs.length - 12})` : ''}`,
    ...(line.midi.length ? [`line ${line.midi.slice(0, 12).map((midi, i) => `${nameOf(Math.round(midi))}@${line.ms[i]}`).join(' ')}`] : []),
    ...(m.masking ? [`over ${m.masking.over} ${m.masking.audibleBands}/${m.masking.realBands} bands clear, main ${m.masking.worstDb}`] : []),
    ...(m.mixer ? [`limiter ${n(m.mixer.limiterDb)}`] : []),
  ].join(' | ')
}

const partialsLine = (m: Metrics) => `    partials ${m.spectrum.partials.map((p) => `${p.note}${p.cents >= 0 ? '+' : ''}${p.cents}c ${p.db}dB`).join(', ')}`
const findings = (verdict: { results: Verdict['results'] }) => verdict.results.filter((r) => r.status === 'warn' || r.status === 'fail').map((r) => `    ${r.status.toUpperCase().padEnd(4)} ${r.text}`)

type Sessions = { band(): ReturnType<typeof openBand>; engine(): ReturnType<typeof open>; close(): Promise<void> }

function sessions(): Sessions {
  let band: ReturnType<typeof openBand> | undefined, engine: ReturnType<typeof open> | undefined
  return {
    band: () => (band ??= (scratch(), openBand())),
    engine: () => (engine ??= open(flag('at'))),
    async close() {
      for (const s of [band, engine]) await s?.then((x) => x.close(), () => {})
    },
  }
}

type Target = { name: string; pcm: Pcm; triggerMs: number; entry: Entry; limiterDb?: number | null; voice?: Voice; cycleMs?: number; band?: Band }

const voiceOf = (name: string): Voice | undefined => {
  const chart = chartOf(name)
  return chart && isVoice(chart) ? chart : undefined
}

async function target(word: string, s: Sessions): Promise<Target> {
  const rules = loadRules()
  const [kind, ...restParts] = word.split(':')
  const rest = restParts.join(':')
  const chartPath = kind === 'strudel' && rest ? rest : word.endsWith('.strudel') ? word : null
  if (chartPath) {
    if (!existsSync(chartPath)) throw new Error(`no chart ${chartPath}`)
    const name = basename(chartPath, extname(chartPath))
    const like = flag('as') ?? name
    if (flag('as') && !chartOf(like)) throw new Error(`no chart ${like} in charts.ts to read ${chartPath} as`)
    const chart = flag('cycles') || flag('tail') || has('mono') || !chartOf(like)
      ? { channels: has('mono') ? 1 as const : 2 as const, cycles: Number(flag('cycles') ?? 1), tail: Number(flag('tail') ?? 0.5) }
      : chartOf(like)!
    const r = await (await s.band()).render(withShared(readFileSync(chartPath, 'utf8')), chart)
    const voice = isVoice(chart) ? chart : undefined
    for (const problem of r.problems) console.log(`  npm run band would refuse this render: ${problem}`)
    const rendered = (path: string) => (path.endsWith('.wav') ? encodeWav(r.pcm) : readFileSync(chartPath))
    const band = voice ? undefined : await bandOf([{ source: { file: bandFile(like) }, sustain: (r.pcm.left.length / r.pcm.rate) * 1000 }], rendered)
    return { name, pcm: r.pcm, triggerMs: 0, entry: { ...entryFor(rules, like), band: true }, voice, cycleMs: 1000 / r.cps, band }
  }
  if (!rest || existsSync(word)) {
    if (!existsSync(word)) throw new Error(`no file ${word}`)
    const name = basename(word, extname(word))
    return { name, pcm: load(word), triggerMs: 0, entry: {}, voice: voiceOf(name) }
  }
  const session = await s.engine()
  const rateScale = Number(flag('rate') ?? 1)
  if (kind === 'cue') {
    const r = await session.render({ actions: [{ at: LEAD, cue: rest, rateScale }] })
    const recipe = (await session.describe()).recipes[rest]
    const band = await bandOf(recipe, readAt(flag('at') ? session.commit : null), rateScale)
    return { name: rest, pcm: trim(cut(r.pcm, LEAD - PRE)), triggerMs: PRE * 1000, entry: { ...entryFor(rules, rest), band: bandPlayed(recipe) }, band }
  }
  if (kind === 'recipe') {
    const [file, key] = rest.split('#')
    const { recipe, cue, name } = recipeIn(file, JSON.parse(readFileSync(file, 'utf8')), key)
    if (!recipe) throw new Error(`${file} has no recipe ${key}`)
    const entry = entryFor(rules, cue)
    if (!(entry.role ?? flag('role')) || !(entry.tier ?? flag('tier')))
      console.error(`${cue} is not a cue in rules.json, so it is judged with no role or tier: give them with --role <${Object.keys(rules.roles).join('|')}> --tier <${Object.keys(rules.tiers).join('|')}>`)
    const r = await session.render({ actions: [{ at: LEAD, recipe, rateScale }] })
    return { name, pcm: trim(cut(r.pcm, LEAD - PRE)), triggerMs: PRE * 1000, entry: { ...entry, band: bandPlayed(recipe) }, band: await bandOf(recipe, readAt(), rateScale) }
  }
  if (kind === 'bed') {
    const [bed, level = '1'] = rest.split('@')
    const engine = await session.describe()
    if (!engine.beds[bed]) throw new Error(`no bed ${bed}; beds: ${Object.keys(engine.beds).join(', ')}`)
    const bars = Number(flag('bars') ?? 4)
    const r = await session.render({ seconds: (bars * 240) / engine.beds[bed].bpm, actions: [{ at: 0, bed, intensity: Number(level) }] })
    return { name: `bed-${bed}-${Number(level)}`, pcm: r.pcm, triggerMs: 0, entry: entryFor(rules, `bed-${bed}-${Number(level)}`) }
  }
  if (kind === 'scene') {
    const scene = loadProgram().scenes[rest]
    if (!scene) throw new Error(`no scene ${rest}; scenes: ${Object.keys(loadProgram().scenes).join(', ')}`)
    const r = await session.render({ seconds: scene.seconds, actions: scene.actions })
    return { name: `scene-${rest}`, pcm: r.pcm, triggerMs: 0, entry: entryFor(rules, `scene-${rest}`), limiterDb: r.limiterDb }
  }
  throw new Error(`cannot read target ${word}`)
}

function momentOf(word: string): MomentScript {
  const program = loadProgram()
  if (word.startsWith('scene:') && program.scenes[word.slice(6)]) return program.scenes[word.slice(6)]
  if (MOMENTS[word]) return MOMENTS[word]
  if (!existsSync(word)) throw new Error(`no moment ${word}; moments: ${[...Object.keys(MOMENTS), ...Object.keys(program.scenes).map((s) => `scene:${s}`)].join(', ')}`)
  const read = JSON.parse(readFileSync(word, 'utf8')) as Partial<MomentScript> & { cues?: MomentScript['actions'] }
  const actions = read.actions ?? read.cues
  if (!actions?.length) throw new Error(`${word} holds no actions or cues`)
  const from = Math.min(...actions.map((a) => a.at))
  return { about: read.about ?? word, actions: read.actions ? actions : actions.map((a) => ({ ...a, at: a.at - from + LEAD })) }
}

async function renderMoment({ actions }: MomentScript, s: Sessions): Promise<{ stems: Stem[]; whole: Pcm; limiterDb: number | null }> {
  const played = new Map<string, Pcm>(), stems: Stem[] = []
  for (const a of actions) {
    if (!a.cue && !a.file) continue
    const rateScale = a.rateScale ?? 1, cutAt = a.cutAt === undefined ? undefined : LEAD + a.cutAt - a.at - (a.offsetMs ?? 0) / 1000, key = `${a.file ?? a.cue}x${rateScale}x${cutAt ?? ''}`
    if (!played.has(key)) played.set(key, a.file ? load(a.file) : trim(cut((await (await s.engine()).render({ actions: [{ at: LEAD, cue: a.cue, rateScale, cutAt }] })).pcm, LEAD - PRE)))
    const pcm = played.get(key)!, gain = 10 ** ((a.gainDb ?? 0) / 20)
    const scaled = gain === 1 ? pcm : { rate: pcm.rate, left: pcm.left.map((v) => v * gain), right: pcm.right.map((v) => v * gain) }
    stems.push({ sound: a.file ? basename(a.file, extname(a.file)) : a.cue!, atMs: a.at * 1000 + (a.offsetMs ?? 0), pcm: scaled, leadMs: a.file ? 0 : PRE * 1000 })
  }
  if (!stems.length) throw new Error('a moment needs at least one cue or file')
  const seconds = Math.max(...stems.map((x) => (x.atMs - x.leadMs) / 1000 + x.pcm.left.length / x.pcm.rate)) + 0.2
  const files = actions.some((a) => a.file)
  if (!files) {
    const session = await s.engine()
    const beds = actions.filter((a) => !a.cue)
    if (beds.some((a) => a.bed)) stems.push({ sound: 'bed', atMs: 0, leadMs: 0, bed: true, pcm: (await session.render({ seconds, actions: beds })).pcm })
    const r = await session.render({ seconds, actions })
    return { stems, whole: r.pcm, limiterDb: r.limiterDb }
  }
  const rate = stems[0].pcm.rate, n = Math.ceil(seconds * rate)
  const whole: Pcm = { rate, left: new Float32Array(n), right: new Float32Array(n) }
  for (const x of stems) {
    if (x.pcm.rate !== rate) throw new Error(`${x.sound} is at ${x.pcm.rate} Hz and ${stems[0].sound} at ${rate}: give every file one rate`)
    const from = Math.round(((x.atMs - x.leadMs) / 1000) * rate)
    for (let i = Math.max(0, -from); i < x.pcm.left.length; i++) { whole.left[from + i] += x.pcm.left[i]; whole.right[from + i] += x.pcm.right[i] }
  }
  return { stems, whole, limiterDb: null }
}

async function targeted<T>(run: (s: Sessions) => Promise<T>): Promise<T> {
  const s = sessions()
  try {
    return await run(s)
  } finally {
    await s.close()
  }
}

function slotRows(t: Target, ms: number, ids?: readonly Slot[]): string[] {
  const count = ids?.length ?? Math.floor((t.pcm.left.length / t.pcm.rate) * 1000 / ms + 1e-6)
  const reach = arrivals(t.pcm, Array.from({ length: count }, (_, i) => i * ms))
  return Array.from({ length: count }, (_, i) => {
    const part = slotPcm(t.pcm, ms, i), m = analyze(part).metrics, id = ids?.[i]
    const near = typeof id === 'number' ? id : id === undefined && m.spectrum.fundamentalHz ? Math.round(midiOf(m.spectrum.fundamentalHz)) : null
    const cents = near === null ? null : tuning(part.left, part.rate, near)
    const note = near === null ? '' : nameOf(near)
    const pitch = cents === null ? '-' : `${note} ${cents > 0 ? '+' : ''}${Math.round(cents)}c`
    return `${brief(`${id ?? i}${typeof id === 'number' ? ` ${note}` : ''}`, m, undefined, false)} | pitch ${pitch} | arrives ${reach[i]} ms${has('partials') ? `\n${partialsLine(m)}` : ''}`
  })
}

type Ref = { file: string; role: string }

function refs(dir: string): Ref[] {
  const index = join(dir, 'index.json')
  if (!existsSync(index)) throw new Error(`${index} is missing: it maps each reference file to a role`)
  const json = JSON.parse(readFileSync(index, 'utf8')) as unknown
  const rows = Array.isArray(json) ? json : Array.isArray((json as { files?: unknown }).files) ? (json as { files: unknown[] }).files
    : Array.isArray((json as { sounds?: unknown }).sounds) ? (json as { sounds: unknown[] }).sounds
    : Object.entries(json as Record<string, unknown>).map(([file, v]) => (typeof v === 'string' ? { file, role: v } : { file, ...(v as object) }))
  return rows.flatMap((row) => {
    const r = row as Record<string, unknown>
    const file = r.file ?? r.path ?? r.name, role = r.role
    return typeof file === 'string' && typeof role === 'string' ? [{ file: resolve(dir, file), role }] : []
  })
}

const [command, ...rest] = words

try {
  if (!command || has('help')) console.log(USAGE)
  else if (command === 'take') {
    if (!rest[0] || !flag('why')) throw new Error('usage: take <slug> --why "<rationale>"')
    const take = await make({
      slug: rest[0], why: flag('why')!, ref: flag('at'), recipes: flag('recipes'), only,
      number: flag('number') === undefined ? undefined : Number(flag('number')), replace: has('replace'), log: (l) => console.log(l),
    })
    console.log(`\ntake ${take.id}: score ${take.score} (cues ${take.scores.cues}, beds ${take.scores.beds}, scenes ${take.scores.scenes}, families ${take.scores.families}, overlaps ${take.scores.overlaps ?? '-'}) at ${take.commit.slice(0, 7)}${take.dirty ? ' with uncommitted engine changes' : ''}`)
    for (const note of take.notes) console.log(`  note: ${note}`)
    console.log(`  ${join(TAKES, take.id)}`)
    try {
      console.log(`  tune sheet: ${await (await import('./tunes.ts')).writeTune(take.id)}`)
    } catch (err) {
      console.log(`  no tune sheet for this take: ${(err as Error).message.split('\n')[0]}; try again with npm run tunes -- ${take.id}`)
    }
  } else if (command === 'ledger') {
    const takes = list()
    if (!takes.length) console.log('no takes yet')
    for (const t of takes)
      console.log(`${t.id.padEnd(26)} ${String(t.score).padStart(5)}  cues ${String(t.scores.cues ?? '-').padStart(5)}  beds ${String(t.scores.beds ?? '-').padStart(5)}  scenes ${String(t.scores.scenes ?? '-').padStart(5)}  families ${String(t.scores.families ?? '-').padStart(5)}  overlaps ${String(t.scores.overlaps ?? '-').padStart(5)}  ${t.commit.slice(0, 7)}${t.dirty ? '+' : ' '} ${t.created.slice(0, 16)}  ${t.why}`)
  } else if (command === 'compare') {
    if (rest.length < 2) throw new Error('usage: compare <take> <take>')
    const sound = flag('trace')
    if (sound) {
      const a = traced(rest[0], sound), b = traced(rest[1], sound)
      for (const t of [a, b]) console.log(`${sound} in take ${t.id}\n${shapeLines(t.shape).join('\n')}`)
      const pair = (x: number | null, y: number | null) => `${cell(x, 0)}/${cell(y, 0)}`
      console.log(`level every ${a.series.stepMs} ms in dBFS: ${a.id}, ${b.id}, and the second less the first${has('bands') ? '; bands as first/second' : ''}`)
      console.log(`${'ms'.padStart(7)}${a.id.slice(0, 13).padStart(14)}${b.id.slice(0, 13).padStart(14)}${'change'.padStart(8)}${has('bands') ? BANDS.map((band) => band.name.padStart(10)).join('') : ''}`)
      for (let f = 0; f < Math.max(a.series.level.length, b.series.level.length); f++) {
        const x = dbOf(a.series.level[f]), y = dbOf(b.series.level[f])
        console.log(`${String(f * a.series.stepMs).padStart(7)}${cell(x).padStart(14)}${cell(y).padStart(14)}${cell(x === null || y === null ? null : y - x).padStart(8)}${has('bands') ? BANDS.map((_, i) => pair(dbOf(a.series.bands[i][f]), dbOf(b.series.bands[i][f])).padStart(10)).join('') : ''}`)
      }
    } else console.log(`side-by-sides in ${compare(rest[0], rest[1], only)}`)
  } else if (command === 'rescore' || command === 'reanalyse') {
    const take = await rescore(rest[0] ?? 'latest', (l) => console.log(l), command === 'reanalyse')
    console.log(`take ${take.id}: score ${take.score} (cues ${take.scores.cues}, beds ${take.scores.beds}, scenes ${take.scores.scenes}, families ${take.scores.families}, overlaps ${take.scores.overlaps ?? '-'})`)
  } else if (command === 'trace') {
    if (!rest.length) throw new Error('usage: trace <take> <sound> | trace <target> [--bands] [--step <ms>] [--from <ms>] [--to <ms>]')
    const t = rest.length > 1 ? traced(rest[0], rest[1]) : tracedOf('', (await targeted((s) => target(rest[0], s))).pcm)
    const top = Math.max(...Array.from(t.series.level, (v) => dbOf(v)!))
    const from = Number(flag('from') ?? 0), to = Number(flag('to') ?? Infinity)
    console.log(`${rest.length > 1 ? `${rest[1]} in take ${t.id}` : rest[0]}: ${Math.round((t.pcm.left.length / t.pcm.rate) * 1000)} ms, level every ${t.series.stepMs} ms in dBFS, peak ${cell(top)}`)
    console.log(shapeLines(t.shape).join('\n'))
    console.log(`${'ms'.padStart(7)}${'level'.padStart(8)}${'re peak'.padStart(9)}${has('bands') ? BANDS.map((b) => b.name.padStart(9)).join('') : ''}`)
    t.series.level.forEach((v, f) => {
      if (f * t.series.stepMs >= from && f * t.series.stepMs <= to) console.log(`${String(f * t.series.stepMs).padStart(7)}${cell(dbOf(v)).padStart(8)}${cell(dbOf(v)! - top).padStart(9)}${has('bands') ? t.series.bands.map((band) => cell(dbOf(band[f])).padStart(9)).join('') : ''}`)
    })
  } else if (command === 'card') {
    const take = find(rest[0] ?? 'latest'), c = card(take)
    const shown = take.sounds.filter((row) => !only?.length || only.some((w) => row.name.includes(w)))
    const named = (text: string) => shown.some((row) => new RegExp(`(^|[^\\w-])${row.name}($|[^\\w-])`).test(text))
    for (const row of shown) {
      const x = c.sounds[row.name]
      console.log([brief(row.name, x.metrics, x.verdict), ...findings(x.verdict)].join('\n'))
    }
    for (const [kind, all] of [['family', c.families], ['overlap', c.overlaps ?? []]] as const) for (const f of all) {
      const lines = findings({ results: f.results.filter((r) => !only?.length || named(r.text)) })
      if (lines.length || !only?.length) console.log([`${kind} ${f.id}: score ${f.score}`, ...lines].join('\n'))
    }
    console.log(`take ${take.id}: score ${take.score}${shown.length < take.sounds.length ? `, ${shown.length} of ${take.sounds.length} sounds shown` : ''}`)
  } else if (command === 'level') {
    const { take, rows } = levels(rest[0] ?? 'latest')
    const most = loadRules().every.find((r) => r.id === 'peak')!.pass![1]!
    console.log(`take ${take.id}: loudness in phon against each cue's tier target; the gain that puts it there`)
    for (const tier of [...new Set(rows.map((r) => r.tier))]) {
      console.log(`${tier} (target ${rows.find((r) => r.tier === tier)!.target} phon)`)
      for (const r of rows.filter((x) => x.tier === tier).sort((a, b) => b.offPhon - a.offPhon))
        console.log(`  ${r.name.padEnd(18)} ${r.on.padEnd(6)} ${r.phon.toFixed(1).padStart(6)} phon  ${`${r.offPhon > 0 ? '+' : ''}${r.offPhon.toFixed(1)}`.padStart(6)}  gain ${`${r.gainDb > 0 ? '+' : ''}${r.gainDb.toFixed(1)}`.padStart(6)} dB  true peak after ${r.peakAfterDb.toFixed(1)} dBTP${r.peakAfterDb > most ? '  (over the peak rule)' : ''}`)
    }
    console.log(`  ${join(TAKES, take.id, 'level.json')}`)
  } else if (command === 'moment') {
    if (!rest[0]) throw new Error('usage: moment <name | scene:<name> | file.json> ... [--rows] [--out <dir>]')
    const rules = loadRules().momentRules!
    const out = resolve(flag('out') ?? join(ROOT, '.qa', 'sound', 'moment'))
    mkdirSync(out, { recursive: true })
    await targeted(async (s) => {
      for (const word of rest) {
        const script = momentOf(word), { stems, whole, limiterDb } = await renderMoment(script, s)
        const first = Math.min(...stems.filter((x) => !x.bed).map((x) => x.atMs))
        const m = readMoment(rules, stems.map((x) => ({ ...x, atMs: x.atMs - first })), whole, -first), name = basename(word.replace(':', '-'), '.json')
        writeFileSync(join(out, `${name}.wav`), encodeWav(whole))
        console.log(`${name}: ${script.about}\n  ${stems.length} sounds, times from the first (${Math.round(first)} ms into the file); loudest ${m.peakPhon} phon at ${m.peakAtMs} ms, within 10 phon of that for ${m.heldMs} ms, limiter ${limiterDb ?? 'not run'}${limiterDb === null ? '' : ' dB'}`)
        for (const r of judgeMoment(rules, m)) console.log(`    ${r.status.toUpperCase().padEnd(4)} ${r.text}`)
        if (has('rows')) {
          let was = ''
          for (const r of m.rows) {
            const who = r.front.join(' + ')
            if (who !== was) console.log(`    ${String(r.atMs).padStart(6)} ms ${r.phon.toFixed(1).padStart(6)} phon  ${who || '-'}`)
            was = who
          }
        }
        console.log(`  ${join(out, `${name}.wav`)}`)
      }
    })
  } else if (command === 'scenes') {
    const program = loadProgram()
    for (const b of program.beds) console.log(`bed ${b.bed}: ${b.bars} bars at intensity ${b.intensities.join(', ')}`)
    for (const [name, v] of Object.entries(program.variants ?? {})) console.log(`variant ${name}: ${v.cue} at rate ${v.rateScale}`)
    for (const [name, s] of Object.entries(program.scenes)) console.log(`scene ${name} (${s.seconds} s): ${s.about}`)
    for (const [name, m] of Object.entries(MOMENTS)) console.log(`moment ${name}: ${m.about}`)
  } else if (command === 'look') {
    if (!rest[0]) throw new Error('usage: look <file | chart.strudel | cue:name | recipe:file.json | bed:name@intensity | scene:name> ...')
    const rules = loadRules()
    const out = resolve(flag('out') ?? join(ROOT, '.qa', 'sound', 'look'))
    const short = has('brief') || rest.length > 1
    mkdirSync(out, { recursive: true })
    const json: unknown[] = []
    await targeted(async (s) => {
      for (const word of rest) {
        let t: Target
        try {
          t = await target(word, s)
        } catch (err) {
          if (rest.length === 1) throw err
          console.log(`${word} FAILED: ${(err as Error).message}`)
          process.exitCode = 1
          continue
        }
        const metrics = analyze(t.pcm, t.triggerMs).metrics
        metrics.band = t.band
        if (t.limiterDb !== undefined) metrics.mixer = { limiterDb: t.limiterDb }
        const entry: Entry = { ...t.entry, ...(flag('role') ? { role: flag('role') } : {}), ...(flag('tier') ? { tier: flag('tier') } : {}) }
        metrics.played = playedOf(rules, entry, t.pcm, metrics)
        const verdict = judge(rules, entry, metrics)
        writeFileSync(join(out, `${t.name}.wav`), encodeWav(t.pcm))
        writeFileSync(join(out, `${t.name}.png`), png(picture(shownOf('look', { name: t.name, kind: 'cue', pcm: t.pcm, metrics }, verdict, flag('at') ?? 'working tree'))))
        const slots = has('slots') ? { ms: Number.isFinite(slotsMs) ? slotsMs : t.voice?.slotMs ?? t.cycleMs, ids: Number.isFinite(slotsMs) ? undefined : t.voice?.slots } : t.voice ? { ms: t.voice.slotMs, ids: t.voice.slots } : null
        if (slots && !slots.ms) throw new Error(`--slots needs a slot length in milliseconds for ${word}`)
        if (has('json')) json.push({ name: t.name, verdict, metrics })
        else if (slots) {
          console.log(`${t.name}: a row for each ${slots.ms} ms slot`)
          console.log(slotRows(t, slots.ms!, slots.ids).join('\n'))
          if (t.voice && slots.ids) {
            const read = readSlots(t.pcm, t.voice)
            console.log([`  ${slotSummary(read)}`, ...slotWarnings(read).map((w) => `    WARN ${w}`)].join('\n'))
          }
        } else if (short) {
          console.log([brief(t.name, metrics, verdict), ...(has('partials') ? [partialsLine(metrics)] : []), ...findings(verdict)].join('\n'))
        } else {
          console.log(report(t.name, metrics, verdict.role === 'bed').join('\n'))
          console.log(`  judged as  ${verdict.role ?? 'no role (pass --role)'}${verdict.tier ? `, ${verdict.tier} tier` : ''}: score ${verdict.score}`)
          for (const r of verdict.results) if (r.status !== 'skip') console.log(`    ${r.status.toUpperCase().padEnd(4)} ${r.text}`)
        }
        if (!short && !has('json')) console.log(`  ${join(out, `${t.name}.png`)}\n  ${join(out, `${t.name}.wav`)}`)
      }
    })
    if (has('json')) console.log(JSON.stringify(json.length === 1 ? json[0] : json, null, 1))
    else if (short) console.log(`a WAV and a picture of each in ${out}`)
  } else if (command === 'calibrate') {
    const dir = resolve(rest[0] ?? join(ROOT, '.qa', 'sound', 'refs'))
    const rules = loadRules()
    const byRole = new Map<string, Metrics[]>()
    for (const ref of refs(dir)) {
      if (flag('role') && ref.role !== flag('role')) continue
      try {
        byRole.set(ref.role, [...(byRole.get(ref.role) ?? []), judged(rules, analyze(load(ref.file)).metrics)])
      } catch (err) {
        console.log(`skipped ${ref.file}: ${(err as Error).message.split('\n')[0]}`)
      }
    }
    if (!byRole.size) console.log(`no reference sounds with a role under ${dirname(join(dir, 'index.json'))}`)
    for (const [role, all] of byRole) {
      console.log(`\n${role}: ${all.length} reference sound${all.length === 1 ? '' : 's'}${rules.roles[role] ? '' : ' (no such role in rules.json: every-sound rules only)'}`)
      console.log(`  ${'metric'.padEnd(30)} ${['p10', 'p25', 'p50', 'p75', 'p90'].map((p) => p.padStart(8)).join('')}   today's pass range`)
      for (const metric of new Set([...metricsOf(rules, role), ...(flag('metric')?.split(',').filter(Boolean) ?? [])])) {
        const values = all.map((m) => lookup(m, metric))
        const numbers = values.filter((v): v is number => typeof v === 'number')
        const rule = rulesOf(rules, role).find((r) => r.metric === metric)
        const today = rule ? `${rule.relativeTo ? 'tier ' : ''}${JSON.stringify(rule.pass ?? rule.in)}` : 'no rule'
        if (numbers.length) console.log(`  ${metric.padEnd(30)} ${[0.1, 0.25, 0.5, 0.75, 0.9].map((p) => String(Math.round(percentile(numbers, p) * 100) / 100).padStart(8)).join('')}   ${today}${numbers.length < all.length ? ` (measured on ${numbers.length})` : ''}`)
        else {
          const counts = new Map<string, number>()
          for (const v of values) if (v !== null && v !== undefined) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1)
          if (counts.size) console.log(`  ${metric.padEnd(30)} ${[...counts].map(([k, n]) => `${k} x${n}`).join(', ')}   ${today}`)
        }
      }
    }
  } else throw new Error(`no command ${command}\n\n${USAGE}`)
} catch (err) {
  console.error((err as Error).message)
  process.exitCode = 1
}
