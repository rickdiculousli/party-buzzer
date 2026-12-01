import * as core from '@strudel/core'
import * as mini from '@strudel/mini'
import * as tonal from '@strudel/tonal'
import { transpiler } from '@strudel/transpiler'

async function query(code: string, from: number, to: number) {
  await core.evalScope(core, mini, tonal)
  mini.miniAllStrings()
  let failed: Error | null = null
  const repl = core.repl({ defaultOutput: () => {}, getTime: () => 0, transpiler, onEvalError: (e: Error) => { failed = e } })
  const pattern = await repl.evaluate(code, false)
  if (failed) throw failed
  const haps = (pattern.queryArc(from, to) as { hasOnset(): boolean; ensureObjectValue(): void; whole: { begin: { valueOf(): number } }; duration: { valueOf(): number }; value: Record<string, unknown> }[]).filter((h) => h.hasOnset())
  return { cps: repl.scheduler.cps as number, haps: haps.map((h) => { h.ensureObjectValue(); return { begin: h.whole.begin.valueOf(), duration: h.duration.valueOf(), value: h.value } }) }
}

Object.assign(globalThis, { query })
