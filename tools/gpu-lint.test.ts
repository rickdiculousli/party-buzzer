import test from 'node:test'
import assert from 'node:assert/strict'
import { ALLOWED_KEYFRAMES, lintGpu, scanCss } from './gpu-lint.ts'

test('scanCss flags non-composited @keyframes and soft transition warnings, ignoring transform/opacity', () => {
  const src = `
    @keyframes good { from { opacity: 0; transform: scale(1.2); } to { opacity: 1; transform: scale(1); } }
    @keyframes bad { from { width: 10px; box-shadow: 0 0 20px red; } to { width: 40px; } }
    .a { transition: transform 200ms ease, opacity 200ms ease; }
    .b { transition: box-shadow 200ms ease, width 100ms linear; }
  `
  const findings = scanCss('demo.css', src)
  assert.deepEqual(
    findings.map((f) => [f.kind, f.name, f.props, f.allowed]),
    [
      ['keyframe', 'bad', ['width', 'box-shadow'], false],
      ['transition', 'transition', ['box-shadow', 'width'], true],
    ],
  )
})

test('core CSS adds no new non-composited @keyframes beyond the explicit allowlist', () => {
  const findings = lintGpu()
  const unexpected = findings.filter((f) => f.kind === 'keyframe' && !f.allowed)
  assert.deepEqual(
    unexpected,
    [],
    `New non-composited @keyframes found:\n${unexpected.map((f) => `  ${f.file}:${f.line} ${f.name} (${f.props.join(', ')})`).join('\n')}`,
  )
  const seen = new Set(findings.filter((f) => f.kind === 'keyframe').map((f) => `${f.file}:${f.name}`))
  for (const [file, names] of Object.entries(ALLOWED_KEYFRAMES)) {
    for (const name of names) {
      assert.ok(seen.has(`${file}:${name}`), `stale gpu-lint allowlist entry ${file}:${name} can be removed`)
    }
  }
})
