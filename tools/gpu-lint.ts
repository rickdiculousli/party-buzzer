import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SKIP_STYLESHEETS = new Set(['bow-board.css', 'bow-phone.css', 'tank-board.css', 'tank-phone.css'])

const KEYFRAME_BAD = new Set([
  'box-shadow', 'text-shadow', 'filter', 'backdrop-filter',
  'background', 'background-color', 'background-image', 'background-size', 'background-position',
  'width', 'height', 'top', 'left', 'right', 'bottom',
  'margin', 'padding', 'font-size', 'mask-image', '-webkit-mask-image', 'clip-path',
])

const TRANSITION_WARN = new Set([
  'all', 'box-shadow', 'text-shadow', 'filter', 'backdrop-filter',
  'background-size', 'background-position',
  'width', 'height', 'top', 'left', 'right', 'bottom',
  'margin', 'padding', 'font-size', 'clip-path',
])

export const ALLOWED_KEYFRAMES: Record<string, string[]> = {
  'stage.css': ['rig-land', 'rig-leave', 'rig-travel'],
  'style.css': [
    'closest-lit', 'fx-hero-glow', 'fx-flash', 'fx-flash-tint', 'fx-shine',
    'fx-glitch-flash', 'fx-glitch-a', 'fx-glitch-b', 'fx-glitch-c', 'fx-glitch-hole',
    'fx-neon', 'poker-bump',
  ],
}

export type GpuFinding = {
  file: string
  line: number
  kind: 'keyframe' | 'transition'
  name: string
  props: string[]
  allowed: boolean
}

export function scanCss(file: string, src: string): GpuFinding[] {
  const out: GpuFinding[] = []
  const allowed = new Set(ALLOWED_KEYFRAMES[file] ?? [])

  const kfRe = /@keyframes\s+([\w-]+)\s*\{/g
  let m: RegExpExecArray | null
  while ((m = kfRe.exec(src))) {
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
      out.push({ file, line, kind: 'keyframe', name: m[1], props: [...props], allowed: allowed.has(m[1]) })
    }
  }

  const trRe = /transition(?:-property)?\s*:\s*([^;{}]+)/g
  while ((m = trRe.exec(src))) {
    const line = src.slice(0, m.index).split('\n').length
    const props = [
      ...new Set(
        m[1]
          .split(',')
          .map((s) => s.trim().split(/\s+/)[0])
          .filter((p) => p && (TRANSITION_WARN.has(p) || p.startsWith('--'))),
      ),
    ]
    if (props.length) {
      out.push({ file, line, kind: 'transition', name: 'transition', props, allowed: true })
    }
  }

  return out
}

export function lintGpu(dir = join(fileURLToPath(new URL('..', import.meta.url)), 'client')): GpuFinding[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.css') && !SKIP_STYLESHEETS.has(f))
    .sort()
  return files.flatMap((f) => scanCss(f, readFileSync(join(dir, f), 'utf8')))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const strict = process.argv.includes('--strict')
  const findings = lintGpu()
  const badKf = findings.filter((f) => f.kind === 'keyframe' && !f.allowed)
  const legacyKf = findings.filter((f) => f.kind === 'keyframe' && f.allowed)
  const warns = findings.filter((f) => f.kind === 'transition')

  console.log(`gpu-lint (core client/*.css): ${badKf.length} new keyframe issues, ${legacyKf.length} allowlisted keyframes, ${warns.length} soft transition warnings`)
  for (const f of badKf) console.log(`  [error] ${f.file}:${f.line} @keyframes ${f.name}: ${f.props.join(', ')}`)
  for (const f of warns) console.log(`  [warn]  ${f.file}:${f.line} transition: ${f.props.join(', ')}`)
  if (strict && badKf.length > 0) process.exit(1)
}
