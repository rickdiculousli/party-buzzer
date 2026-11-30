import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { CHARTS, isVoice, type Chart } from '../../client/band/charts.ts'
import { encodeWav, load } from '../qa/bench/audio.ts'
import { loadManifest, prune, saveManifest, sha256 } from './manifest.ts'
import { chartFile, chartOf, check, hashes, loadRecords, renderer, saveRecords, stale, wavFile, WAV_DIR } from './record.ts'
import { open, type Rendered } from './render.ts'
import { readSlots, slotSummary, slotWarnings } from './slots.ts'

const USAGE = `band: render the Strudel charts in client/band/ to client/public/sounds/band/.

  npm run band                    render every chart whose WAV is stale
  npm run band -- <name> ...      render these charts, stale or not
  npm run band -- --all           render every chart
  npm run band -- --check         list what is stale and render nothing`

const args = process.argv.slice(2)
const named = args.filter((a) => !a.startsWith('--'))
const unknown = named.filter((n) => !chartOf(n))

async function main(): Promise<void> {
  if (args.includes('--help')) return console.log(USAGE)
  if (unknown.length) throw new Error(`no chart ${unknown.join(', ')} in charts.ts; it has ${Object.keys(CHARTS).join(', ')}`)
  if (!args.includes('--check')) {
    const records = loadRecords(), engine = renderer()
    const due = named.length ? named : Object.keys(CHARTS).filter((n) => args.includes('--all') || stale(n, records, loadManifest(), engine))
    if (due.length) {
      const session = await open()
      try {
        for (const name of due) {
          const code = readFileSync(chartFile(name), 'utf8'), chart = chartOf(name)!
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
    const dropped = prune(manifest, Object.values(loadRecords()).flatMap((r) => Object.keys(r.instruments)))
    if (dropped.length) saveManifest(manifest)
    for (const file of dropped) console.log(`dropped the pin of ${file}, which no rendered chart uses`)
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
