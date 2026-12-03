import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { Busy } from '../../devroutes.ts'
import { ROUTE_WAIT_MS, agentArgs, isTune, promptOf, readSet, rowOf, update, type AnySet, type Row, type Said, type Say, type ToneSet } from './set.ts'

export const RUN_MS = 5 * 60_000
const OUT_MAX = 1 << 20
const ROOT = resolve(import.meta.dirname, '../../..')
export const TONES = join(ROOT, '.qa', 'sound', 'tones')
export const instructionsOf = (s: AnySet) => readFileSync(join(import.meta.dirname, isTune(s) ? 'shaper-tune.md' : 'shaper.md'), 'utf8')
export const soundOf = (s: AnySet, part: string) => {
  const p = s.parts.find((x) => x.part === part)
  return { name: isTune(s) ? (p as { sound?: string } | undefined)?.sound ?? part : s.band.find((b) => b.part === part)?.name ?? part, volume: p?.volume ?? 0, tune: isTune(s) }
}

type Runs = { queues: Map<string, Promise<unknown>>; live: Map<string, number> }
const runs = ((globalThis as { toneShaperRuns?: Runs }).toneShaperRuns ??= { queues: new Map(), live: new Map() })
const { queues, live } = runs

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

export function run(bin: string, args: string[], ms = RUN_MS, started: (pid: number) => void = () => {}): Promise<Ran> {
  return new Promise((done) => {
    const child = spawn(bin, args, { cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = '', timedOut = false
    if (child.pid) started(child.pid)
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

export type Reply = { text: string; session?: string; ok?: boolean }

export function replyOf(r: Ran): Reply {
  if (r.timedOut) return { text: 'The shaper stopped after five minutes without an answer. A version it finished before that still shows in the strip.' }
  try {
    const j = JSON.parse(r.out.trim().split('\n').at(-1) ?? '')
    const text = typeof j.result === 'string' && j.result.trim() ? j.result.trim() : ''
    if (j.is_error || !text) return { text: `The shaper did not finish: ${String(j.result ?? j.subtype ?? 'no reply').slice(0, 300)}`, session: j.session_id }
    return { text, session: typeof j.session_id === 'string' ? j.session_id : undefined, ok: true }
  } catch {
    return { text: `The shaper did not finish (exit ${r.code ?? 'none'}): ${(r.err.trim().split('\n').at(-1) ?? '').slice(0, 300) || 'no output'}` }
  }
}

const keyOf = (s: Pick<Say, 'set' | 'part' | 'row'>) => `${s.set}/${s.part}/${s.row}`
const now = () => new Date().toISOString()
const newest = (row: Row) => Math.max(0, ...row.versions.map((v) => Number(v.id) || 0))

function edit(set: string, part: string, row: string, fn: (r: Row) => Row, waitMs = ROUTE_WAIT_MS): void {
  update(join(TONES, set), (s: ToneSet) => {
    rowOf(s, part, row)
    return { set: { ...s, parts: s.parts.map((p) => p.part !== part ? p : { ...p, rows: p.rows.map((r) => (r.key === row ? fn(r) : r)) }) }, out: null }
  }, waitMs)
}

async function editSoon(set: string, part: string, row: string, fn: (r: Row) => Row): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      return edit(set, part, row, fn, 100)
    } catch (e) {
      if (!(e instanceof Busy) || tries >= 120) throw e
    }
    await new Promise((done) => setTimeout(done, 250))
  }
}

const madeSince = (row: Row, after: number) => row.versions.filter((v) => Number(v.id) > after).map((v) => v.id)

export function afterRun(was: Row, now: Row, reply: Reply, resumed: boolean, at = new Date().toISOString()): { session?: string; said: Said } {
  const made = madeSince(now, newest(was))
  const forget = resumed && !reply.ok
  return {
    session: forget ? undefined : reply.session ?? now.session,
    said: { who: 'shaper', text: forget ? `${reply.text} Its earlier conversation could not be carried on, so your next message starts a new one.` : reply.text, ...(made.length ? { version: made.at(-1), made } : {}), at },
  }
}

export function say(s: Say, bin = agentBin()): string | null {
  const dir = join(TONES, s.set), key = keyOf(s)
  if (!existsSync(join(dir, 'tones.json'))) return 'no such set'
  let row: Row
  try {
    row = rowOf(readSet(dir), s.part, s.row)
  } catch {
    return 'no such row'
  }
  if (!row.versions.some((v) => v.voice)) return 'this row has no Strudel voice to shape'
  if (row.pending && live.has(key)) return 'the shaper is still on your last message; its reply comes first'
  if (row.pending) {
    settle(s.set)
    if (rowOf(readSet(dir), s.part, s.row).pending) return 'the run left over from a restart is being stopped; send again in a few seconds'
  }
  edit(s.set, s.part, s.row, (r) => ({ ...r, chat: [...(r.chat ?? []), { who: 'you', text: s.text, version: s.version, at: now() }], pending: { since: now(), about: s.version, after: String(newest(r)) } }))
  live.set(key, 0)
  void inLine(s.set, async () => {
    const latest = readSet<AnySet>(dir), was = rowOf(latest, s.part, s.row) as Row
    const sound = soundOf(latest, s.part)
    const session = was.session ?? randomUUID()
    const ran = await run(bin, agentArgs({ prompt: promptOf(s, `.qa/sound/tones/${s.set}/tones.json`, sound), session, resume: !!was.session, instructions: instructionsOf(latest) }), RUN_MS, (pid) => {
      live.set(key, pid)
      void editSoon(s.set, s.part, s.row, (r) => (r.pending ? { ...r, pending: { ...r.pending, pid } } : r)).catch(() => {})
    })
    const log = join(ROOT, 'cache', 'tones', s.set)
    mkdirSync(log, { recursive: true })
    writeFileSync(join(log, `agent.${s.part}.${s.row}.json`), ran.out || ran.err)
    const reply = replyOf(ran)
    await editSoon(s.set, s.part, s.row, (r) => {
      const done = afterRun(was, r, reply, !!was.session)
      return { ...r, session: done.session, pending: null, chat: [...(r.chat ?? []), done.said] }
    })
  }).catch((e: Error) => editSoon(s.set, s.part, s.row, (r) => ({ ...r, pending: null, chat: [...(r.chat ?? []), { who: 'shaper', text: `The shaper did not start: ${e.message.slice(0, 300)}`, at: now() }] })))
    .catch(() => {})
    .finally(() => live.delete(key))
  return null
}

function stopGroup(pid: number): boolean {
  try {
    process.kill(-pid, 0)
  } catch {
    return false
  }
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {}
  setTimeout(() => { try { process.kill(-pid, 'SIGKILL') } catch {} }, 5000).unref()
  return true
}

export function settle(set: string): void {
  const dir = join(TONES, set)
  for (const p of readSet(dir).parts) for (const r of p.rows) {
    const key = keyOf({ set, part: p.part, row: r.key })
    if (!r.pending || live.has(key) || (r.pending.pid !== undefined && stopGroup(r.pending.pid))) continue
    edit(set, p.part, r.key, (x) => {
      if (!x.pending || live.has(key)) return x
      const made = madeSince(x, Number(x.pending.after ?? Infinity))
      const text = `This message was lost when the dev server restarted${x.pending.pid !== undefined ? ', and the run on it was stopped' : ''}.${made.length ? ` It had made v${made.join(' and v')} first.` : ''} Send it again.`
      return { ...x, pending: null, chat: [...(x.chat ?? []), { who: 'shaper', text, ...(made.length ? { version: made.at(-1), made } : {}), at: now() }] }
    })
  }
}

export function addRow(set: string, part: string, sound: string, n?: number): Promise<Ran> {
  return inLine(set, () => run('node', ['tools/qa/tones.ts', 'row', set, part, sound, ...(n === undefined ? [] : ['--n', String(n)])]))
}

export const KEEP_MS = 10 * 60_000

export function keepFor(set: string): Promise<Ran> {
  return inLine(set, () => run('node', ['tools/qa/tones.ts', 'keep', set], KEEP_MS))
}

let soundList: Promise<string> | null = null
export function sounds(): Promise<string> {
  soundList ??= run('node', ['tools/qa/tones.ts', 'sounds'], 60_000).then((r) => {
    if (r.code !== 0) { soundList = null; throw new Error(r.err.trim() || 'sounds failed') }
    return r.out.trim()
  })
  return soundList
}
