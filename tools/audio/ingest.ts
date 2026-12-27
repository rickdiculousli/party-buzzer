import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { CORE_SPECS } from '../../client/audio/kits/index.ts'
import { LIMITER } from '../../client/audio/engine.ts'
import {
  onsetOfSpec,
  playsOnSurface,
  recipeOfSpec,
  slackPhon,
  spanOfRecipe,
  targetPhon,
  type CatalogManifest,
  type CueSpec,
  type IngestedCue,
} from '../../client/audio/spec.ts'
import {
  DRAWS,
  RATE,
  db20,
  drawn,
  loadKept,
  measure,
  mid,
  phonOf,
  renderStereo,
  round,
  stereo,
  translation,
  type Pcm,
  type Stereo,
} from './dsp.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const PUBLIC = join(ROOT, 'client/public')
const DECODED = join(ROOT, 'cache/decoded')
const CORE_MANIFEST = join(ROOT, 'client/audio/catalog.generated.json')
const CORE_CREDITS = join(ROOT, 'client/public/sounds/CREDITS.md')
const PEAK_CEILING_DB = LIMITER.threshold - 0.25

function tailCutDbOf(pcm: Pcm): number {
  const m = mid(pcm)
  let peak = 1e-6
  for (let i = 0; i < m.length; i++) peak = Math.max(peak, Math.abs(m[i]!))
  const win = Math.min(m.length, Math.round(0.015 * pcm.rate))
  let tail = 0
  for (let i = m.length - win; i < m.length; i++) tail = Math.max(tail, Math.abs(m[i]!))
  return round(db20(tail / peak), 1)
}

function loadFrom(publicDir: string): (url: string) => Pcm {
  const cache = new Map<string, Pcm>()
  return (url) => {
    const known = cache.get(url)
    if (known) return known
    const full = join(publicDir, url.replace(/^\//, ''))
    if (!existsSync(full)) throw new Error(`missing audio file ${full}`)
    const pcm = loadKept(full, DECODED)
    cache.set(url, pcm)
    return pcm
  }
}

function measureRecipe(
  spec: CueSpec,
  durationMs: number,
  gainDb: number,
  loader: (url: string) => Pcm,
): { phon: number; truePeakDb: number; sample: Stereo } {
  const recipe = recipeOfSpec(spec, { durationMs, gainDb })
  const seeds = spec.source.kind === 'synth' && drawn(recipe) ? Array.from({ length: DRAWS }, (_, i) => i + 1) : [1]
  const takes = seeds.map((seed) => renderStereo(recipe, seed, loader))
  const phons = takes.map(phonOf).sort((a, b) => a - b)
  const phon = phons[phons.length >> 1]!
  const truePeakDb = Math.max(...takes.map((t) => measure(t).peak))
  return { phon, truePeakDb, sample: takes[0]! }
}

function solveGainDb(
  spec: CueSpec,
  durationMs: number,
  loader: (url: string) => Pcm,
): { gainDb: number; phon: number; truePeakDb: number; sample: Stereo } {
  const want = targetPhon(spec)
  if (spec.source.kind === 'synth') {
    const base = measureRecipe(spec, durationMs, 0, loader)
    if (Math.abs(base.phon - want) <= slackPhon(spec) && base.truePeakDb <= PEAK_CEILING_DB) {
      return { gainDb: 0, ...base }
    }
  }
  let lo = -60
  let hi = 30
  for (let i = 0; i < 18; i++) {
    const midDb = (lo + hi) / 2
    const m = measureRecipe(spec, durationMs, midDb, loader)
    if (m.phon < want) lo = midDb
    else hi = midDb
  }
  let gainDb = round((lo + hi) / 2, 3)
  let solved = measureRecipe(spec, durationMs, gainDb, loader)
  if (solved.truePeakDb > PEAK_CEILING_DB) {
    gainDb = round(gainDb - (solved.truePeakDb - PEAK_CEILING_DB) - 0.05, 3)
    solved = measureRecipe(spec, durationMs, gainDb, loader)
  }
  return { gainDb, ...solved }
}

export type IngestIssue = { cue: string; severity: 'error' | 'warn'; detail: string }

export function ingestSpecs(
  specs: readonly CueSpec[],
  { publicDir, creditsPath }: { publicDir: string; creditsPath?: string },
): { manifest: CatalogManifest; issues: IngestIssue[] } {
  const loader = loadFrom(publicDir)
  const cues: Record<string, IngestedCue> = {}
  const issues: IngestIssue[] = []

  for (const spec of specs) {
    let durationMs: number
    let tailCutDb: number | undefined
    if (spec.source.kind === 'asset') {
      const pcm = loader(spec.source.file)
      durationMs = Math.round((pcm.left.length / pcm.rate) * 1000)
      tailCutDb = tailCutDbOf(pcm)
      if (tailCutDb > -30) {
        issues.push({ cue: spec.id, severity: 'warn', detail: `tail ends at ${tailCutDb} dB relative to peak` })
      }
    } else {
      durationMs = Math.round(spanOfRecipe(spec.source.layers))
    }

    const { gainDb, phon, truePeakDb, sample } = solveGainDb(spec, durationMs, loader)
    const pcm: Pcm = { rate: RATE, left: sample.left, right: sample.right }
    const st = stereo(pcm)
    const tr = translation(pcm)
    const onsetMs = onsetOfSpec(spec)
    const entry: IngestedCue = {
      durationMs,
      gainDb,
      onsetMs,
      phon: round(phon, 1),
      truePeakDb: round(truePeakDb, 2),
      monoLossDb: st.monoLossDb,
      ...(playsOnSurface(spec.surface, 'board') && { tvLostDb: tr.tv.lostDb }),
      ...(playsOnSurface(spec.surface, 'phone') && { phoneLostDb: tr.phone.lostDb }),
      ...(tailCutDb !== undefined && { tailCutDb }),
    }
    cues[spec.id] = entry

    const want = targetPhon(spec)
    if (Math.abs(phon - want) > slackPhon(spec)) {
      issues.push({ cue: spec.id, severity: 'error', detail: `${phon.toFixed(1)} phon misses target ${want} (±${slackPhon(spec)})` })
    }
    if (truePeakDb > PEAK_CEILING_DB) {
      issues.push({ cue: spec.id, severity: 'error', detail: `true peak ${truePeakDb.toFixed(2)} dBTP exceeds ${PEAK_CEILING_DB} dBTP` })
    }
    if (st.monoLossDb < -4) {
      issues.push({ cue: spec.id, severity: 'error', detail: `mono fold-down loses ${st.monoLossDb} dB` })
    }
  }

  if (creditsPath) {
    const soundsDir = join(publicDir, 'sounds')
    if (existsSync(soundsDir) && existsSync(creditsPath)) {
      const credits = readFileSync(creditsPath, 'utf8')
      const shipped = readdirSync(soundsDir, { recursive: true, encoding: 'utf8' })
        .filter((f) => /\.(wav|flac|ogg)$/.test(f) && !f.startsWith('demo-'))
      for (const file of shipped) {
        if (!credits.includes(`\`${file}\``)) {
          issues.push({ cue: file, severity: 'error', detail: `not listed in ${creditsPath}` })
        }
      }
    }
  }

  return { manifest: { version: 1, cues }, issues }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const checkOnly = args.includes('--check')
  const extIdx = args.indexOf('--ext')
  let specs: readonly CueSpec[] = CORE_SPECS
  let publicDir = PUBLIC
  let outPath = CORE_MANIFEST
  let creditsPath: string | undefined = CORE_CREDITS

  if (extIdx !== -1) {
    const dir = resolve(ROOT, args[extIdx + 1] ?? '')
    const specsFile = existsSync(join(dir, 'sound-specs.ts')) ? join(dir, 'sound-specs.ts') : join(dir, 'sound-kit.ts')
    const mod = await import(pathToFileURL(specsFile).href) as { specs?: CueSpec[]; default?: CueSpec[] | { specs?: CueSpec[] } }
    specs = mod.specs ?? (Array.isArray(mod.default) ? mod.default : mod.default?.specs) ?? []
    publicDir = join(dir, 'public')
    outPath = join(dir, 'catalog.generated.json')
    creditsPath = existsSync(join(publicDir, 'sounds/CREDITS.md')) ? join(publicDir, 'sounds/CREDITS.md') : undefined
  }

  const { manifest, issues } = ingestSpecs(specs, { publicDir, creditsPath })
  const errors = issues.filter((i) => i.severity === 'error')
  const warns = issues.filter((i) => i.severity === 'warn')
  const text = `${JSON.stringify(manifest, null, 2)}\n`

  for (const w of warns) console.log(`WARN ${w.cue}: ${w.detail}`)
  for (const e of errors) console.error(`FAIL ${e.cue}: ${e.detail}`)

  if (checkOnly) {
    const prev = existsSync(outPath) ? readFileSync(outPath, 'utf8') : ''
    if (prev !== text) {
      console.error(`${outPath} is stale; run npm run audio:ingest`)
      process.exit(1)
    }
  } else if (!errors.length) {
    writeFileSync(outPath, text)
    console.log(`ingested ${Object.keys(manifest.cues).length} cues -> ${outPath} (${warns.length} warn)`)
  }

  if (errors.length) process.exit(1)
}

if (import.meta.main) await main()
