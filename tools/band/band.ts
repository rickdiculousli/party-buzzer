import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bandFile, CHARTS, isImpulse, isLoops, isVoice, loopFile, type Chart, type Impulse, type Loops } from '../../client/band/charts.ts'
import { encodeFloatWav } from './wav.ts'
import { impulseRenderer, openRooms } from './impulse.ts'
import { RECIPES } from '../../client/cues.ts'
import type { Recipe } from '../../client/synth.ts'
import { wired } from '../loudness.ts'
import { encodeWav, load } from '../qa/bench/audio.ts'
import { loadManifest, MANIFEST, manifestText, prune, ROOT, saveManifest, sha256 } from './manifest.ts'
import { chartFile, chartOf, check, definitions, sharedText, withShared, credited, CREDITS, hashes, loadRecords, publicFile, renderer, saveRecords, stale, wavFile, WAV_DIR, type Records } from './record.ts'
import { codeOf, encodeFlac, loopOf } from './loops.ts'
import { open, type Rendered, type Session } from './render.ts'
import { readSlots, slotSummary, slotWarnings } from './slots.ts'

const USAGE = `band: render the Strudel charts in client/band/ to client/public/sounds/band/.

  npm run band                    render every chart whose WAV is stale
  npm run band -- <name> ...      render these charts, stale or not
  npm run band -- --all           render every chart
  npm run band -- --check         list what is stale and render nothing
  npm run band -- --wire <cue>[=<chart>] [--drop <i,i>]
      add the chart's WAV to the cue's recipe in client/cues.ts as a file layer that plays it whole,
      dropping the layers numbered (node tools/qa/sound.ts <cue> --notes numbers them);
      a cue that already plays the chart keeps that one layer, its gain, delay and sends, at the WAV's new length
  npm run band -- <loops chart> --loops <name,name>
      render only these loops of the chart; the others keep their files when they are the ones the last render wrote`

const args = process.argv.slice(2)
const flag = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const named = args.filter((a, i) => !a.startsWith('--') && !['--wire', '--drop', '--loops'].includes(args[i - 1]))
const only = flag('loops')?.split(',')
const unknown = named.filter((n) => !chartOf(n))

function wire(): void {
  const [cue, chart = cue] = flag('wire')?.split('=') ?? []
  if (!cue || !chartOf(chart) || isVoice(chartOf(chart)!)) throw new Error(`--wire wants a cue and a phrase of charts.ts; ${chart ?? 'none'} is not one`)
  if (!existsSync(wavFile(chart))) throw new Error(`${chart} has no WAV: npm run band -- ${chart}`)
  const pcm = load(wavFile(chart)), ms = Math.round((pcm.left.length / pcm.rate) * 1000)
  const drop = flag('drop')?.split(',').map(Number) ?? []
  const file = join(ROOT, 'client', 'cues.ts')
  const again = (RECIPES as Record<string, Recipe>)[cue]?.some((l) => typeof l.source === 'object' && l.source.file === bandFile(chart))
  const next = wired(readFileSync(file, 'utf8'), cue, bandFile(chart), ms, drop)
  if (!next) throw new Error(`client/cues.ts has no one-line recipe for ${cue}`)
  writeFileSync(file, next)
  const done = again ? `kept its layer of ${bandFile(chart)}, its gain, delay and sends, now playing ${ms} ms` : `added ${bandFile(chart)} for its ${ms} ms, at gain 1 with no delay or sends`
  console.log(`${cue}: ${drop.length ? `dropped layer ${drop.join(', ')} and ` : ''}${done}. Level it: npm run loudness -- --apply --band ${cue}`)
}

async function renderImpulse(name: string, chart: Impulse, records: Records): Promise<void> {
  if (!definitions(sharedText()).has(chart.impulse)) throw new Error(`client/band/shared.strudel declares no ${chart.impulse}`)
  const rooms = await openRooms()
  try {
    const room = await rooms.roomOf(sharedText())
    const [wav, again] = [encodeFloatWav(await rooms.impulse(room), 2), encodeFloatWav(await rooms.impulse(room), 2)]
    if (sha256(wav) !== sha256(again)) {
      console.log(`${name}: two renders gave different audio; nothing written`)
      process.exitCode = 1
      return
    }
    mkdirSync(WAV_DIR, { recursive: true })
    writeFileSync(wavFile(name), wav)
    records[name] = { ...hashes(name), renderer: impulseRenderer(), instruments: {}, wav: sha256(wav) }
    saveRecords(records)
    console.log(`${name}: the impulse of ${chart.impulse} (${Object.entries(room).map(([k, v]) => `${k} ${v}`).join(', ')}), ${(((wav.length - 44) / 8) / 48000).toFixed(2)} s, float, ${Math.round(wav.length / 1024)} KiB, rendered twice to sha256 ${sha256(wav).slice(0, 12)}`)
  } finally {
    await rooms.close()
  }
}

async function renderLoops(session: Session, name: string, code: string, chart: Loops, records: Records, engine: string): Promise<void> {
  const files: Record<string, string> = {}, instruments: Record<string, string> = {}, used: Record<string, string[]> = {}, was = records[name]
  for (const loop of chart.loops) {
    const file = loopFile(name, loop.name), prior = was?.used?.[loop.name]
    if (only && !only.includes(loop.name) && prior && was.files?.[file] && existsSync(publicFile(file)) && sha256(readFileSync(publicFile(file))) === was.files[file]) {
      files[file] = was.files[file]
      used[loop.name] = prior
      for (const k of prior) instruments[k] = was.instruments[k]
      console.log(`${name}.${loop.name}: unchanged, kept as its last render wrote it`)
      continue
    }
    const takes = [await session.render(codeOf(code, loop), chart), await session.render(codeOf(code, loop), chart)]
    for (const file of takes[0].pinned) console.log(`${name}: pinned ${file} in the instrument manifest`)
    const problems = takes[0].problems.filter((p) => !/still sounds at .* where the file ends/.test(p))
    if (problems.length) {
      for (const p of problems) console.log(`${name}.${loop.name}: ${p}`)
      process.exitCode = 1
      return
    }
    const channels = loop.pan === 'stereo' ? 2 : 1
    const [flac, again] = takes.map((t) => encodeFlac(loopOf(t.pcm, 1 / t.cps, chart.cycles, loop), channels))
    if (sha256(flac) !== sha256(again)) {
      console.log(`${name}.${loop.name}: two renders gave different audio; nothing written`)
      process.exitCode = 1
      return
    }
    mkdirSync(WAV_DIR, { recursive: true })
    writeFileSync(publicFile(loopFile(name, loop.name)), flac)
    files[loopFile(name, loop.name)] = sha256(flac)
    Object.assign(instruments, takes[0].instruments)
    used[loop.name] = Object.keys(takes[0].instruments).sort()
    console.log(`${name}.${loop.name}: ${loop.bars} ${loop.bars === 1 ? 'bar' : 'bars'}, ${channels === 1 ? 'mono' : 'stereo'}, ${Math.round(flac.length / 1024)} KiB, rendered twice to sha256 ${sha256(flac).slice(0, 12)}`)
  }
  records[name] = { ...hashes(name), renderer: engine, instruments: Object.fromEntries(Object.entries(instruments).sort(([a], [b]) => (a < b ? -1 : 1))), wav: sha256(JSON.stringify(files)), files, used }
  saveRecords(records)
}

async function main(): Promise<void> {
  if (args.includes('--help')) return console.log(USAGE)
  if (args.includes('--wire')) return wire()
  if (unknown.length) throw new Error(`no chart ${unknown.join(', ')} in charts.ts; it has ${Object.keys(CHARTS).join(', ')}`)
  if (!args.includes('--check')) {
    const records = loadRecords(), engine = renderer()
    const due = named.length ? named : Object.keys(CHARTS).filter((n) => args.includes('--all') || stale(n, records, loadManifest(), engine))
    if (due.length) {
      const session = await open()
      try {
        for (const name of due) {
          const chart = chartOf(name)!
          if (isImpulse(chart)) {
            await renderImpulse(name, chart, records)
            continue
          }
          const code = withShared(readFileSync(chartFile(name), 'utf8'))
          if (isLoops(chart)) {
            await renderLoops(session, name, code, chart, records, engine)
            continue
          }
          const takes: Rendered[] = [await session.render(code, chart), await session.render(code, chart)]
          for (const file of takes[0].pinned) console.log(`${name}: pinned ${file} in the instrument manifest`)
          if (takes[0].problems.length) {
            for (const p of takes[0].problems) console.log(`${name}: ${p}`)
            process.exitCode = 1
            continue
          }
          const [wav, again] = takes.map((t) => encodeWav(t.pcm, t.channels))
          if (sha256(wav) !== sha256(again)) {
            console.log(`${name}: two renders gave different audio (${sha256(wav).slice(0, 12)} and ${sha256(again).slice(0, 12)}); nothing written`)
            process.exitCode = 1
            continue
          }
          mkdirSync(WAV_DIR, { recursive: true })
          writeFileSync(wavFile(name), wav)
          records[name] = { ...hashes(name), renderer: engine, instruments: takes[0].instruments, wav: sha256(wav) }
          saveRecords(records)
          console.log(`${name}: ${(takes[0].pcm.left.length / takes[0].pcm.rate).toFixed(2)} s, ${takes[0].channels === 1 ? 'mono' : 'stereo'}, ${Math.round(wav.length / 1024)} KiB, rendered twice to sha256 ${sha256(wav).slice(0, 12)}`)
          if (isVoice(chart)) console.log(`${name}: ${slotSummary(readSlots(takes[0].pcm, chart))}`)
        }
      } finally {
        await session.close()
      }
    }
    const manifest = loadManifest()
    const dropped = prune(manifest, Object.values(records).flatMap((r) => Object.keys(r.instruments)))
    if (readFileSync(MANIFEST, 'utf8') !== manifestText(manifest)) saveManifest(manifest)
    for (const file of dropped) console.log(`dropped the pin of ${file}, which no rendered chart uses`)
    const credits = readFileSync(CREDITS, 'utf8'), next = credited(credits, records, manifest)
    if (next !== credits) {
      writeFileSync(CREDITS, next)
      console.log('CREDITS.md: wrote the band table from rendered.json and the instrument manifest')
    }
  }
  for (const [name, chart] of Object.entries(CHARTS as Record<string, Chart>))
    if (isVoice(chart) && existsSync(wavFile(name))) for (const w of slotWarnings(readSlots(load(wavFile(name)), chart))) console.log(`${name}: WARN ${w}`)
  const problems = check()
  for (const p of problems) console.log(p)
  if (problems.length) process.exitCode = 1
  else console.log('every band WAV matches its chart')
}

main().catch((err) => {
  console.error((err as Error).message)
  process.exitCode = 1
})
