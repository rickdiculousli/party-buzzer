import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { analyze, BANDS, lookup, type Metrics, series, type Series, type Shape, storedStep, TELEMETRY_FLOOR } from './bench/analysis.ts'
import { encodeWav, load, trim } from './bench/audio.ts'
import { type Pcm, db10, mid, percentile } from './bench/dsp.ts'
import { type Layers, cut, open, ROOT } from './bench/engine.ts'
import { picture } from './bench/picture.ts'
import { png } from './bench/png.ts'
import { type Entry, entryFor, judge, judged, loadRules, metricsOf, playedOf, rulesOf } from './bench/rules.ts'
import { compare, find, LEAD, levels, list, loadProgram, make, PRE, rescore, shownOf, TAKES, wavOf } from './bench/takes.ts'

const USAGE = `sound bench: render through the real engine, measure, picture, judge, and keep takes.

  take <slug> --why "<rationale>" [--at <git-ref>] [--recipes <file.json>] [--only <word,word>] [--number <n>] [--replace]
      render every cue, each bed and every scene into .qa/sound/takes/<nn>-<slug>/
  ledger                          list the takes with their scores
  compare <take> <take> [--only <word,word>]
      metric and score deltas per sound; side-by-sides into .qa/sound/compare/
  compare <take> <take> --trace <sound> [--bands] [--step <ms>]
      one sound's level over time in both takes, side by side
  trace <take> <sound> [--bands] [--step <ms>]
      one sound's level over time as a table, with its shape figures
  rescore <take>                  judge a take's stored metrics against today's rules.json and redraw it
  reanalyse <take>                measure a take's stored WAVs again with today's analysis, then judge and redraw it
  look <target> [--role <role>] [--tier <tier>] [--at <git-ref>] [--rate <x>] [--bars <n>] [--out <dir>] [--json]
      one sound: metrics, verdict, a WAV and a picture. A target is an audio file,
      cue:<name>, recipe:<file.json>[#<name>], bed:<bed>@<intensity>, scene:<name>
      or strudel:<chart file> [--cycles <n>] [--tail <seconds>] [--mono], a chart rendered by tools/band
  calibrate [<dir>] [--role <role>] [--metric <path,path>]
      measure a folder of reference sounds (roles in its index.json) and print each rule metric's spread per role,
      and the spread of any other metric named
  scenes                          list the scenes and beds a take renders
  level <take>                    each tiered cue's loudness in phon against its tier's target,
      and the gain in dB that would put it there; into <take>/level.json

A take is named by its id (00-baseline), its slug, its number, or "latest".`

const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const has = (name: string) => args.includes(`--${name}`)
const VALUED = new Set(['why', 'at', 'recipes', 'only', 'number', 'role', 'tier', 'rate', 'bars', 'out', 'metric', 'step', 'trace', 'cycles', 'tail'])
const words = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1]?.startsWith('--') && VALUED.has(args[i - 1].slice(2))))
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

function traced(word: string, sound: string): { id: string; pcm: Pcm; series: Series; shape: Shape } {
  const take = find(word)
  if (!take.sounds.some((row) => row.name === sound)) throw new Error(`take ${take.id} has no sound ${sound}; it has ${take.sounds.map((row) => row.name).join(', ')}`)
  const pcm = wavOf(take, sound)
  const step = Math.max(5, Number(flag('step') ?? storedStep(pcm.left.length / pcm.rate)))
  return { id: take.id, pcm, series: series(mid(pcm), pcm.rate, step), shape: analyze(pcm).metrics.shape }
}

const dbOf = (power: number | undefined) => (power === undefined ? null : Math.max(TELEMETRY_FLOOR, db10(power)))
const cell = (v: number | null, places = 1) => (v === null ? '-' : v.toFixed(places))

function report(name: string, m: Metrics): string[] {
  const l = m.loudness, a = m.anatomy, s = m.spectrum, t = m.translation
  const pct = (v: number) => `${Math.round(v * 100)}%`
  return [
    `${name}: ${m.seconds} s${m.silent ? ' (silent)' : ''}`,
    `  loudness   loudest 100 ms ${l.lufs100} LUFS | momentary ${l.momentary} | integrated ${l.integrated ?? '-'} | perceived ${l.perceived} | ${l.phon} phon (${l.sone} sone, at ${l.phonAtMs} ms)${m.played && m.played.gainDb !== 0 ? `, ${m.played.phon} phon as the phone plays it (${m.played.gainDb} dB)` : ''} | exposure ${l.exposure} | peak ${l.peakDb} dBFS, true ${l.truePeakDb} dBTP | crest ${l.crestDb} dB`,
    `  anatomy    onset ${a.onsetMs} ms (pre-roll ${a.preRollMs}) | rise ${a.riseMs} ms, peak at ${a.toPeakMs} | punch ${a.punchDb} dB, head crest ${a.transientCrestDb} | first 15 ms above 2 kHz ${pct(a.headHfShare)} (burst ${a.burstDb} dB) | body ${a.bodyMs} ms | tail ${a.tailMs} ms: -20 dB at ${a.decay20Ms ?? '-'}, -40 at ${a.decay40Ms ?? '-'}, T60 ${a.t60Ms ?? '-'} | length ${a.durationMs} ms`,
    `  events     ${a.events}: ${a.eventsMs.slice(0, 40).join(', ')} ms`,
    `  spectrum   sub ${pct(s.share.sub)} bass ${pct(s.share.bass)} low-mid ${pct(s.share.lowMid)} mid ${pct(s.share.mid)} presence ${pct(s.share.presence)} air ${pct(s.share.air)} | ${s.occupied} of 6 occupied | below 120 Hz ${s.weightDb} dB | tilt ${s.tiltDbPerOct} dB/oct | centroid ${s.centroidHz} Hz, ${s.centroidStartHz} to ${s.centroidEndHz} (${s.centroidMoveOct} oct) | harsh ${s.harshDb} dB | mud ${s.mudDb} dB`,
    `  tone       tonality ${s.tonality}, flatness ${s.flatness} | fundamental ${s.fundamentalHz ?? '-'} Hz, harmonic ${pct(s.harmonicShare)}, inharmonicity ${s.inharmonicity} | partials ${s.partials.map((p) => `${p.note}${p.cents >= 0 ? '+' : ''}${p.cents}c ${p.db}dB`).join(', ')}`,
    `  roughness  ${m.roughness?.value ?? '-'}${m.roughness?.value === null || !m.roughness ? ' (no steady pitched stretch)' : ` over ${m.roughness.steadyMs} ms of steady partials; the roughest pair ${m.roughness.worst}`}`,
    `  voicing    ${m.voicing ? `${m.voicing.notes} notes read on their partials from 150 Hz: speak in ${m.voicing.speakMs ?? '-'} ms, within 6 dB of their peak for ${m.voicing.heldMs ?? '-'} ms, falling ${m.voicing.sagDbPer100 ?? '-'} dB per 100 ms there, leaving a straight line by ${m.voicing.wanderDb ?? '-'} dB` : 'not measured'}`,
    `  melody     ${m.melody.notes.map((n) => `${Math.round(n.midi * 10) / 10}@${n.ms}ms`).join(' ') || 'no notes'} | contour ${m.melody.contour} semitones, last glide ${m.melody.lastGlide}`,
    `  stereo     width ${m.stereo.widthDb} dB (side against mid) | correlation ${m.stereo.correlation} | mono fold-down ${m.stereo.monoLossDb} dB | balance ${m.stereo.balanceDb} dB`,
    `  speakers   ${(['phone', 'laptop', 'tv'] as const).map((k) => `${k} ${t[k].lostDb} dB, weight ${t[k].weight}${t[k].impliedDb === null ? '' : ` (harmonics ${t[k].impliedDb} dB)`}`).join(' | ')}`,
    ...shapeLines(m.shape),
    ...(m.masking ? [`  over bed   ${m.masking.over}: ${Object.entries(m.masking.marginDb).map(([k, v]) => `${k} ${v}`).join(' ')} dB | ${m.masking.audibleBands} of the ${m.masking.realBands} bands that carry it clear the bed by 6 dB | main band ${m.masking.worstDb} dB`] : []),
    ...(m.mixer ? [`  mixer      limiter ${m.mixer.limiterDb ?? '-'} dB`] : []),
  ]
}

async function target(word: string): Promise<{ name: string; pcm: Pcm; triggerMs: number; entry: Entry; limiterDb?: number | null }> {
  const rules = loadRules()
  const [kind, ...restParts] = word.split(':')
  const rest = restParts.join(':')
  if (!rest || existsSync(word)) {
    if (!existsSync(word)) throw new Error(`no file ${word}`)
    return { name: basename(word, extname(word)), pcm: load(word), triggerMs: 0, entry: {} }
  }
  if (kind === 'strudel') {
    if (!existsSync(rest)) throw new Error(`no chart ${rest}`)
    const name = basename(rest, extname(rest))
    const { chartOf } = await import('../band/record.ts')
    const { open: openBand } = await import('../band/render.ts')
    const band = await openBand()
    try {
      const chart = flag('cycles') || flag('tail') || has('mono') || !chartOf(name)
        ? { channels: has('mono') ? 1 as const : 2 as const, cycles: Number(flag('cycles') ?? 1), tail: Number(flag('tail') ?? 0.5) }
        : chartOf(name)!
      const r = await band.render(readFileSync(rest, 'utf8'), chart)
      for (const file of r.pinned) console.error(`pinned ${file} in the instrument manifest`)
      for (const problem of r.problems) console.error(`npm run band would refuse this render: ${problem}`)
      return { name, pcm: r.pcm, triggerMs: 0, entry: entryFor(rules, name) }
    } finally {
      await band.close()
    }
  }
  const session = await open(flag('at'))
  try {
    const rateScale = Number(flag('rate') ?? 1)
    if (kind === 'cue') {
      const r = await session.render({ actions: [{ at: LEAD, cue: rest, rateScale }] })
      return { name: rest, pcm: trim(cut(r.pcm, LEAD - PRE)), triggerMs: PRE * 1000, entry: entryFor(rules, rest) }
    }
    if (kind === 'recipe') {
      const [file, key] = rest.split('#')
      const json = JSON.parse(readFileSync(file, 'utf8')) as Layers | Record<string, Layers>
      const recipe = Array.isArray(json) ? json : json[key ?? Object.keys(json)[0]]
      if (!recipe) throw new Error(`${file} has no recipe ${key}`)
      const name = key ?? (Array.isArray(json) ? basename(file, '.json') : Object.keys(json)[0])
      const r = await session.render({ actions: [{ at: LEAD, recipe, rateScale }] })
      return { name, pcm: trim(cut(r.pcm, LEAD - PRE)), triggerMs: PRE * 1000, entry: entryFor(rules, name) }
    }
    if (kind === 'bed') {
      const [bed, level = '1'] = rest.split('@')
      const engine = await session.describe()
      if (!engine.beds[bed]) throw new Error(`no bed ${bed}; beds: ${Object.keys(engine.beds).join(', ')}`)
      const bars = Number(flag('bars') ?? 4)
      const r = await session.render({ seconds: (bars * 240) / engine.beds[bed].bpm, actions: [{ at: 0, bed, intensity: Number(level) }] })
      return { name: `bed-${bed}-${Number(level)}`, pcm: r.pcm, triggerMs: 0, entry: { role: 'bed' } }
    }
    if (kind === 'scene') {
      const scene = loadProgram().scenes[rest]
      if (!scene) throw new Error(`no scene ${rest}; scenes: ${Object.keys(loadProgram().scenes).join(', ')}`)
      const r = await session.render({ seconds: scene.seconds, actions: scene.actions })
      return { name: `scene-${rest}`, pcm: r.pcm, triggerMs: 0, entry: { role: 'scene' }, limiterDb: r.limiterDb }
    }
    throw new Error(`cannot read target ${word}`)
  } finally {
    await session.close()
  }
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
    const take = rescore(rest[0] ?? 'latest', (l) => console.log(l), command === 'reanalyse')
    console.log(`take ${take.id}: score ${take.score} (cues ${take.scores.cues}, beds ${take.scores.beds}, scenes ${take.scores.scenes}, families ${take.scores.families}, overlaps ${take.scores.overlaps ?? '-'})`)
  } else if (command === 'trace') {
    if (rest.length < 2) throw new Error('usage: trace <take> <sound> [--bands] [--step <ms>]')
    const t = traced(rest[0], rest[1])
    const top = Math.max(...Array.from(t.series.level, (v) => dbOf(v)!))
    console.log(`${rest[1]} in take ${t.id}: ${Math.round((t.pcm.left.length / t.pcm.rate) * 1000)} ms, level every ${t.series.stepMs} ms in dBFS, peak ${cell(top)}`)
    console.log(shapeLines(t.shape).join('\n'))
    console.log(`${'ms'.padStart(7)}${'level'.padStart(8)}${'re peak'.padStart(9)}${has('bands') ? BANDS.map((b) => b.name.padStart(9)).join('') : ''}`)
    t.series.level.forEach((v, f) => console.log(`${String(f * t.series.stepMs).padStart(7)}${cell(dbOf(v)).padStart(8)}${cell(dbOf(v)! - top).padStart(9)}${has('bands') ? t.series.bands.map((band) => cell(dbOf(band[f])).padStart(9)).join('') : ''}`))
  } else if (command === 'level') {
    const { take, rows } = levels(rest[0] ?? 'latest')
    console.log(`take ${take.id}: loudness in phon against each cue's tier target; the gain that puts it there`)
    for (const tier of [...new Set(rows.map((r) => r.tier))]) {
      console.log(`${tier} (target ${rows.find((r) => r.tier === tier)!.target} phon)`)
      for (const r of rows.filter((x) => x.tier === tier).sort((a, b) => b.offPhon - a.offPhon))
        console.log(`  ${r.name.padEnd(18)} ${r.on.padEnd(6)} ${r.phon.toFixed(1).padStart(6)} phon  ${`${r.offPhon > 0 ? '+' : ''}${r.offPhon.toFixed(1)}`.padStart(6)}  gain ${`${r.gainDb > 0 ? '+' : ''}${r.gainDb.toFixed(1)}`.padStart(6)} dB  true peak after ${r.peakAfterDb.toFixed(1)} dBTP${r.peakAfterDb > -1.5 ? '  (over the peak rule)' : ''}`)
    }
    console.log(`  ${join(TAKES, take.id, 'level.json')}`)
  } else if (command === 'scenes') {
    const program = loadProgram()
    for (const b of program.beds) console.log(`bed ${b.bed}: ${b.bars} bars at intensity ${b.intensities.join(', ')}`)
    for (const [name, v] of Object.entries(program.variants ?? {})) console.log(`variant ${name}: ${v.cue} at rate ${v.rateScale}`)
    for (const [name, s] of Object.entries(program.scenes)) console.log(`scene ${name} (${s.seconds} s): ${s.about}`)
  } else if (command === 'look') {
    if (!rest[0]) throw new Error('usage: look <file | cue:name | recipe:file.json | bed:name@intensity | scene:name | strudel:chart>')
    const rules = loadRules()
    const t = await target(rest[0])
    const metrics = analyze(t.pcm, t.triggerMs).metrics
    if (t.limiterDb !== undefined) metrics.mixer = { limiterDb: t.limiterDb }
    const entry: Entry = { ...t.entry, ...(flag('role') ? { role: flag('role') } : {}), ...(flag('tier') ? { tier: flag('tier') } : {}) }
    metrics.played = playedOf(rules, entry, t.pcm, metrics)
    const verdict = judge(rules, entry, metrics)
    const out = resolve(flag('out') ?? join(ROOT, '.qa', 'sound', 'look'))
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, `${t.name}.wav`), encodeWav(t.pcm))
    writeFileSync(join(out, `${t.name}.png`), png(picture(shownOf('look', { name: t.name, kind: 'cue', pcm: t.pcm, metrics }, verdict, flag('at') ?? 'working tree'))))
    if (has('json')) console.log(JSON.stringify({ name: t.name, verdict, metrics }, null, 1))
    else {
      console.log(report(t.name, metrics).join('\n'))
      console.log(`  judged as  ${verdict.role ?? 'no role (pass --role)'}${verdict.tier ? `, ${verdict.tier} tier` : ''}: score ${verdict.score}`)
      for (const r of verdict.results) if (r.status !== 'skip') console.log(`    ${r.status.toUpperCase().padEnd(4)} ${r.text}`)
      console.log(`  ${join(out, `${t.name}.png`)}\n  ${join(out, `${t.name}.wav`)}`)
    }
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
