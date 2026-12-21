import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SKIP_STYLESHEETS = new Set(['bow-board.css', 'bow-phone.css', 'tank-board.css', 'tank-phone.css'])

const KEYFRAME_BAD = new Set([
  'box-shadow', 'text-shadow', 'filter', 'backdrop-filter',
  'background', 'background-color', 'background-image', 'background-size', 'background-position',
  'width', 'height', 'top', 'left', 'right', 'bottom',
  'margin', 'padding', 'font-size', 'mask-image', '-webkit-mask-image', 'clip-path',
  'stroke-dashoffset',
])

const TRANSITION_WARN = new Set([
  'all', 'box-shadow', 'text-shadow', 'filter', 'backdrop-filter',
  'background-size', 'background-position',
  'width', 'height', 'top', 'left', 'right', 'bottom',
  'margin', 'padding', 'font-size', 'clip-path',
])

export const ALLOWED_KEYFRAMES: Record<string, string[]> = {
  'buzzer.css': ['plunger-count'],
  'style.css': [
    'closest-lit', 'fx-hero-glow', 'fx-flash', 'fx-flash-tint', 'fx-shine',
    'fx-glitch-flash', 'fx-glitch-a', 'fx-glitch-b', 'fx-glitch-c', 'fx-glitch-hole',
    'poker-bump',
  ],
}

export const MAX_TRANSITION_WARNS: Record<string, number> = {
  'stage.css': 2,
  'style.css': 16,
}

export type GpuFinding = {
  file: string
  line: number
  kind: 'keyframe' | 'transition'
  name: string
  props: string[]
  allowed: boolean
}

export type FileScore = {
  file: string
  keyframesTotal: number
  keyframesGpu: number
  transitionsTotal: number
  transitionsGpu: number
  transitionWarns: number
  findings: GpuFinding[]
}

export type GpuReport = {
  files: FileScore[]
  keyframesTotal: number
  keyframesGpu: number
  transitionsTotal: number
  transitionsGpu: number
  badKeyframes: GpuFinding[]
  allowlistedKeyframes: GpuFinding[]
  transitionWarns: GpuFinding[]
  budgetOver: { file: string; actual: number; max: number }[]
  budgetLoose: { file: string; actual: number; max: number }[]
}

export function scoreCss(file: string, src: string): FileScore {
  const findings: GpuFinding[] = []
  const allowed = new Set(ALLOWED_KEYFRAMES[file] ?? [])
  let keyframesTotal = 0
  let keyframesGpu = 0
  let transitionsTotal = 0
  let transitionsGpu = 0
  let transitionWarns = 0

  const kfRe = /@keyframes\s+([\w-]+)\s*\{/g
  let m: RegExpExecArray | null
  while ((m = kfRe.exec(src))) {
    keyframesTotal++
    let depth = 1
    let i = m.index + m[0].length
    while (i < src.length && depth > 0) {
      if (src[i] === '{') depth++
      else if (src[i] === '}') depth--
      i++
    }
    const body = src.slice(m.index + m[0].length, i - 1)
    const line = src.slice(0, m.index).split('\n').length
    const props = new Set<string>()
    for (const pm of body.matchAll(/(?:^|[{;\s])([a-z-]+|--[\w-]+)\s*:/g)) {
      const p = pm[1]
      if (KEYFRAME_BAD.has(p) || p.startsWith('--')) props.add(p)
    }
    if (props.size) {
      findings.push({ file, line, kind: 'keyframe', name: m[1], props: [...props], allowed: allowed.has(m[1]) })
    } else {
      keyframesGpu++
    }
  }

  const trRe = /transition(?:-property)?\s*:\s*([^;{}]+)/g
  while ((m = trRe.exec(src))) {
    const raw = m[1].trim()
    if (!raw || raw === 'none') continue
    transitionsTotal++
    const line = src.slice(0, m.index).split('\n').length
    const props = [
      ...new Set(
        raw
          .split(',')
          .map((s) => s.trim().split(/\s+/)[0])
          .filter((p) => p && (TRANSITION_WARN.has(p) || p.startsWith('--'))),
      ),
    ]
    if (props.length) {
      transitionWarns++
      findings.push({ file, line, kind: 'transition', name: 'transition', props, allowed: true })
    } else {
      transitionsGpu++
    }
  }

  return { file, keyframesTotal, keyframesGpu, transitionsTotal, transitionsGpu, transitionWarns, findings }
}

export function scanCss(file: string, src: string): GpuFinding[] {
  return scoreCss(file, src).findings
}

export function gpuReport(dir = join(fileURLToPath(new URL('..', import.meta.url)), 'client')): GpuReport {
  const names = readdirSync(dir)
    .filter((f) => f.endsWith('.css') && !SKIP_STYLESHEETS.has(f))
    .sort()
  const files = names.map((f) => scoreCss(f, readFileSync(join(dir, f), 'utf8')))
  const all = files.flatMap((f) => f.findings)
  const badKeyframes = all.filter((f) => f.kind === 'keyframe' && !f.allowed)
  const allowlistedKeyframes = all.filter((f) => f.kind === 'keyframe' && f.allowed)
  const transitionWarns = all.filter((f) => f.kind === 'transition')
  const budgetOver: { file: string; actual: number; max: number }[] = []
  const budgetLoose: { file: string; actual: number; max: number }[] = []
  for (const f of files) {
    const max = MAX_TRANSITION_WARNS[f.file] ?? 0
    if (f.transitionWarns > max) budgetOver.push({ file: f.file, actual: f.transitionWarns, max })
    else if (f.file in MAX_TRANSITION_WARNS && f.transitionWarns < max) budgetLoose.push({ file: f.file, actual: f.transitionWarns, max })
  }
  return {
    files,
    keyframesTotal: files.reduce((s, f) => s + f.keyframesTotal, 0),
    keyframesGpu: files.reduce((s, f) => s + f.keyframesGpu, 0),
    transitionsTotal: files.reduce((s, f) => s + f.transitionsTotal, 0),
    transitionsGpu: files.reduce((s, f) => s + f.transitionsGpu, 0),
    badKeyframes,
    allowlistedKeyframes,
    transitionWarns,
    budgetOver,
    budgetLoose,
  }
}

export function lintGpu(dir = join(fileURLToPath(new URL('..', import.meta.url)), 'client')): GpuFinding[] {
  return gpuReport(dir).files.flatMap((f) => f.findings)
}

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : '100.0%')

export function formatReport(r: GpuReport, verbose = true): string {
  const budgetTotal = Object.values(MAX_TRANSITION_WARNS).reduce((s, n) => s + n, 0)
  const lines = [
    `gpu-lint (core client/*.css):`,
    `  keyframes:   ${r.keyframesGpu}/${r.keyframesTotal} composited (${pct(r.keyframesGpu, r.keyframesTotal)}), ${r.badKeyframes.length} new issues, ${r.allowlistedKeyframes.length} allowlisted`,
    `  transitions: ${r.transitionsGpu}/${r.transitionsTotal} composited (${pct(r.transitionsGpu, r.transitionsTotal)}), ${r.transitionWarns.length}/${budgetTotal} ratcheted warnings`,
  ]
  for (const f of r.badKeyframes) lines.push(`  [error] ${f.file}:${f.line} @keyframes ${f.name}: ${f.props.join(', ')}`)
  for (const b of r.budgetOver) lines.push(`  [error] ${b.file} transition warnings ${b.actual} > budget ${b.max}`)
  for (const b of r.budgetLoose) lines.push(`  [tighten] ${b.file} transition warnings ${b.actual} < budget ${b.max}`)
  if (verbose) {
    for (const f of r.transitionWarns) lines.push(`  [warn]  ${f.file}:${f.line} transition: ${f.props.join(', ')}`)
  }
  return lines.join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const strict = process.argv.includes('--strict')
  const report = gpuReport()
  console.log(formatReport(report, !process.argv.includes('--summary')))
  if (strict && (report.badKeyframes.length > 0 || report.budgetOver.length > 0 || report.budgetLoose.length > 0)) process.exit(1)
}
