import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { agentArgs, promptOf, readSet, rowOf, update, type Row, type Say, type ToneSet } from './set.ts'

export const RUN_MS = 5 * 60_000
const OUT_MAX = 1 << 20
const ROOT = resolve(import.meta.dirname, '../../..')
export const TONES = join(ROOT, '.qa', 'sound', 'tones')
const INSTRUCTIONS = join(import.meta.dirname, 'shaper.md')

const queues = new Map<string, Promise<unknown>>()
const live = new Set<string>()

export function inLine<T>(set: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(set) ?? Promise.resolve()).then(job, job)
  queues.set(set, next.catch(() => {}))
  return next
}

export function agentBin(env: NodeJS.ProcessEnv = process.env): string {
  if (env.TONES_AGENT) return env.TONES_AGENT
  for (const dir of (env.PATH ?? '').split(delimiter)) if (dir && existsSync(join(dir, 'claude'))) return join(dir, 'claude')
  return join(homedir(), '.local', 'bin', 'claude')
}

export type Ran = { code: number | null; out: string; err: string; timedOut: boolean }

export function run(bin: string, args: string[], ms = RUN_MS): Promise<Ran> {
  return new Promise((done) => {
    const child = spawn(bin, args, { cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = '', timedOut = false
    child.stdout.on('data', (d: Buffer) => { if (out.length < OUT_MAX) out += d })
    child.stderr.on('data', (d: Buffer) => { if (err.length < OUT_MAX) err += d })
    const stop = (signal: NodeJS.Signals) => { try { process.kill(-child.pid!, signal) } catch {} }
    const timer = setTimeout(() => {
      timedOut = true
      stop('SIGTERM')
      setTimeout(() => stop('SIGKILL'), 5000).unref()
    }, ms)
    child.on('error', (e) => { clearTimeout(timer); done({ code: null, out, err: `${err}${e.message}`, timedOut }) })
    child.on('close', (code) => { clearTimeout(timer); done({ code, out, err, timedOut }) })
  })
}

export function replyOf(r: Ran): { text: string; session?: string } {
  if (r.timedOut) return { text: 'The shaper stopped after five minutes without an answer. A version it finished before that still shows in the strip.' }
  try {
    const j = JSON.parse(r.out.trim().split('\n').at(-1) ?? '')
    const text = typeof j.result === 'string' && j.result.trim() ? j.result.trim() : ''
    if (j.is_error || !text) return { text: `The shaper did not finish: ${String(j.result ?? j.subtype ?? 'no reply').slice(0, 300)}`, session: j.session_id }
    return { text, session: typeof j.session_id === 'string' ? j.session_id : undefined }
  } catch {
    return { text: `The shaper did not finish (exit ${r.code ?? 'none'}): ${(r.err.trim().split('\n').at(-1) ?? '').slice(0, 300) || 'no output'}` }
  }
}

const keyOf = (s: Pick<Say, 'set' | 'part' | 'row'>) => `${s.set}/${s.part}/${s.row}`
const now = () => new Date().toISOString()
const newest = (row: Row) => Math.max(0, ...row.versions.map((v) => Number(v.id) || 0))

function edit(set: string, part: string, row: string, fn: (r: Row) => Row): void {
  update(join(TONES, set), (s: ToneSet) => {
    rowOf(s, part, row)
    return { set: { ...s, parts: s.parts.map((p) => p.part !== part ? p : { ...p, rows: p.rows.map((r) => (r.key === row ? fn(r) : r)) }) }, out: null }
  })
}

export function say(s: Say, bin = agentBin()): string | null {
  const dir = join(TONES, s.set)
  if (!existsSync(join(dir, 'tones.json'))) return 'no such set'
  let row: Row
  try {
    row = rowOf(readSet(dir), s.part, s.row)
  } catch {
    return 'no such row'
  }
  if (!row.versions.some((v) => v.voice)) return 'this row has no Strudel voice to shape'
  edit(s.set, s.part, s.row, (r) => ({ ...r, chat: [...(r.chat ?? []), { who: 'you', text: s.text, version: s.version, at: now() }], pending: { since: now(), about: s.version } }))
  live.add(keyOf(s))
  void inLine(s.set, async () => {
    const before = readSet(dir), was = rowOf(before, s.part, s.row)
    const session = was.session ?? randomUUID()
    const ran = await run(bin, agentArgs({ prompt: promptOf(s, `.qa/sound/tones/${s.set}/tones.json`), session, resume: !!was.session, instructions: readFileSync(INSTRUCTIONS, 'utf8') }))
    const reply = replyOf(ran)
    const log = join(ROOT, 'cache', 'tones', s.set)
    mkdirSync(log, { recursive: true })
    writeFileSync(join(log, `agent.${s.part}.${s.row}.json`), ran.out || ran.err)
    edit(s.set, s.part, s.row, (r) => {
      const made = newest(r) > newest(was) ? String(newest(r)) : undefined
      return { ...r, session: reply.session ?? r.session, pending: null, chat: [...(r.chat ?? []), { who: 'shaper', text: reply.text, ...(made ? { version: made } : {}), at: now() }] }
    })
  }).catch((e: Error) => {
    try {
      edit(s.set, s.part, s.row, (r) => ({ ...r, pending: null, chat: [...(r.chat ?? []), { who: 'shaper', text: `The shaper did not start: ${e.message.slice(0, 300)}`, at: now() }] }))
    } catch {}
  }).finally(() => live.delete(keyOf(s)))
  return null
}

export function settle(set: string): void {
  const dir = join(TONES, set)
  const stale = readSet(dir).parts.flatMap((p) => p.rows.filter((r) => r.pending && !live.has(keyOf({ set, part: p.part, row: r.key }))).map((r) => [p.part, r.key] as const))
  for (const [part, row] of stale)
    edit(set, part, row, (r) => !r.pending || live.has(keyOf({ set, part, row })) ? r : { ...r, pending: null, chat: [...(r.chat ?? []), { who: 'shaper', text: 'This message was lost when the dev server restarted. Send it again.', at: now() }] })
}

export function addRow(set: string, part: string, sound: string, n?: number): Promise<Ran> {
  return inLine(set, () => run('node', ['tools/qa/tones.ts', 'row', set, part, sound, ...(n === undefined ? [] : ['--n', String(n)])]))
}

let soundList: Promise<string> | null = null
export function sounds(): Promise<string> {
  soundList ??= run('node', ['tools/qa/tones.ts', 'sounds'], 60_000).then((r) => {
    if (r.code !== 0) { soundList = null; throw new Error(r.err.trim() || 'sounds failed') }
    return r.out.trim()
  })
  return soundList
}
