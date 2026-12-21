import test from 'node:test'
import assert from 'node:assert/strict'
import { ALLOWED_KEYFRAMES, MAX_TRANSITION_WARNS, gpuReport, scanCss, scoreCss } from './gpu-lint.ts'

test('scanCss and scoreCss count GPU coverage and ignore transition: none', () => {
  const src = `
    @keyframes good { from { opacity: 0; transform: scale(1.2); } to { opacity: 1; transform: scale(1); } }
    @keyframes bad { from { width: 10px; box-shadow: 0 0 20px red; } to { width: 40px; } }
    .a { transition: transform 200ms ease, opacity 200ms ease; }
    .b { transition: box-shadow 200ms ease, width 100ms linear; }
    .c { transition: none; }
  `
  const findings = scanCss('demo.css', src)
  assert.deepEqual(
    findings.map((f) => [f.kind, f.name, f.props, f.allowed]),
    [
      ['keyframe', 'bad', ['width', 'box-shadow'], false],
      ['transition', 'transition', ['box-shadow', 'width'], true],
    ],
  )
  const score = scoreCss('demo.css', src)
  assert.equal(score.keyframesTotal, 2)
  assert.equal(score.keyframesGpu, 1)
  assert.equal(score.transitionsTotal, 2)
  assert.equal(score.transitionsGpu, 1)
  assert.equal(score.transitionWarns, 1)
})

test('core CSS holds the GPU keyframe and transition ratchets with no stale budgets', () => {
  const report = gpuReport()
  assert.deepEqual(
    report.badKeyframes,
    [],
    `New non-composited @keyframes found:\n${report.badKeyframes.map((f) => `  ${f.file}:${f.line} ${f.name} (${f.props.join(', ')})`).join('\n')}`,
  )
  const seen = new Set(report.allowlistedKeyframes.map((f) => `${f.file}:${f.name}`))
  for (const [file, names] of Object.entries(ALLOWED_KEYFRAMES)) {
    for (const name of names) {
      assert.ok(seen.has(`${file}:${name}`), `stale gpu-lint allowlist entry ${file}:${name} can be removed`)
    }
  }
  assert.deepEqual(
    report.budgetOver,
    [],
    `Transition warning budget exceeded:\n${report.budgetOver.map((b) => `  ${b.file}: ${b.actual} > ${b.max}`).join('\n')}`,
  )
  assert.deepEqual(
    report.budgetLoose,
    [],
    `Tighten MAX_TRANSITION_WARNS in tools/gpu-lint.ts:\n${report.budgetLoose.map((b) => `  ${b.file}: ${b.actual} < ${b.max}`).join('\n')}`,
  )
  const fileNames = new Set(report.files.map((f) => f.file))
  for (const file of Object.keys(MAX_TRANSITION_WARNS)) {
    assert.ok(fileNames.has(file), `stale MAX_TRANSITION_WARNS file ${file}`)
  }
})
