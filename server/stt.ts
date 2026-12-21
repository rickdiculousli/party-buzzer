import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isMinigameId, type State } from '../shared/protocol.ts'
import type { Transcriber } from './align.ts'
import { run } from './speech.ts'

export type ParakeetWorker = {
  transcribe(wavPath: string, hints?: string[]): Promise<string | null>
  close(): void
}

export type ManagedParakeet = ParakeetWorker & {
  warm(): void
  cool(): void
  unavailable(): boolean
}

export type SttDemand = 'warm' | 'cool' | 'idle'

export function sttDemand(state: State): SttDemand {
  if (state.minigame) return 'cool'
  if (state.arrival?.kind === 'lobby') return 'cool'
  if (state.arrival?.kind === 'introduction') {
    const block = state.setlist?.blocks[state.arrival.blockAt]
    if (!block) return 'idle'
    if (isMinigameId(block.game)) return 'cool'
    return block.pack ? 'warm' : 'idle'
  }
  if (state.readingActive) return 'warm'
  if (state.reading?.pack && state.round.phase !== 'IDLE') return 'warm'
  return 'idle'
}

const DEFAULT_IDLE_MS = 5 * 60_000

export function lazyParakeet(
  dir: string,
  opts: {
    idleMs?: number
    create?: (dir: string) => Promise<ParakeetWorker | null>
    onEvent?: (event: 'ready' | 'cool' | 'unavailable') => void
  } = {},
): ManagedParakeet {
  const create = opts.create ?? parakeetWorker
  const idleMs = opts.idleMs ?? DEFAULT_IDLE_MS
  let live: ParakeetWorker | null = null
  let starting: Promise<ParakeetWorker | null> | null = null
  let idleTimer: NodeJS.Timeout | undefined
  let inflight = 0
  let epoch = 0
  let closed = false
  let dead = false

  const clearIdle = () => {
    clearTimeout(idleTimer)
    idleTimer = undefined
  }

  const armIdle = () => {
    clearIdle()
    if (!live || closed || inflight > 0 || idleMs <= 0) return
    idleTimer = setTimeout(() => cool(), idleMs)
    idleTimer.unref?.()
  }

  const cool = () => {
    clearIdle()
    epoch += 1
    starting = null
    if (live) {
      const w = live
      live = null
      w.close()
      opts.onEvent?.('cool')
    }
  }

  const ensure = (): Promise<ParakeetWorker | null> => {
    if (closed || dead) return Promise.resolve(null)
    if (live) return Promise.resolve(live)
    if (starting) return starting
    const myEpoch = epoch
    const p = create(dir).then((worker) => {
      if (starting === p) starting = null
      if (!worker) {
        if (!closed && myEpoch === epoch) {
          dead = true
          opts.onEvent?.('unavailable')
        }
        return null
      }
      if (closed || myEpoch !== epoch) {
        worker.close()
        return null
      }
      live = worker
      opts.onEvent?.('ready')
      armIdle()
      return worker
    })
    starting = p
    return p
  }

  return {
    warm: () => {
      if (closed || dead) return
      if (live) {
        armIdle()
        return
      }
      void ensure()
    },
    cool,
    unavailable: () => dead,
    transcribe: async (wavPath, hints) => {
      if (closed || dead) return null
      inflight += 1
      clearIdle()
      try {
        const w = await ensure()
        if (!w) return null
        return await w.transcribe(wavPath, hints)
      } finally {
        inflight -= 1
        armIdle()
      }
    },
    close: () => {
      closed = true
      cool()
    },
  }
}

const PARAKEET_BOOT_MS = 45_000
const PARAKEET_REQ_MS = 20_000

export async function parakeetWorker(dir: string): Promise<ParakeetWorker | null> {
  const script = join(dir, 'parakeet.py')
  if (!existsSync(script)) return null

  const online = process.env.PARAKEET_ONLINE === '1'
  const args = [
    'run',
    ...(online ? [] : ['--offline']),
    '--no-project',
    '--python',
    '3.13',
    '--with',
    'parakeet-mlx',
    'python',
    script,
  ]
  const env = online ? process.env : { ...process.env, HF_HUB_OFFLINE: '1' }

  const launch = (): Promise<{
    proc: ChildProcess
    ask(wavPath: string, hints?: string[]): Promise<string | null>
    stop(): void
  } | null> =>
    new Promise((resolve) => {
      let proc: ChildProcess
      try {
        proc = spawn('uv', args, { env, stdio: ['pipe', 'pipe', 'pipe'] })
      } catch {
        resolve(null)
        return
      }
      proc.stdout?.setEncoding('utf8')
      proc.stderr?.setEncoding('utf8')

      let ready = false
      let buffered = ''
      let stderrTail = ''
      let nextId = 1
      const pending = new Map<number, (reply: { text?: string; error?: string } | null) => void>()

      const drain = () => {
        for (const done of pending.values()) done(null)
        pending.clear()
      }

      const timer = setTimeout(() => {
        if (!ready) {
          console.warn('[stt] parakeet timed out starting — falling back to Apple Speech')
          proc.kill()
          resolve(null)
        }
      }, PARAKEET_BOOT_MS)
      timer.unref?.()

      proc.stderr?.on('data', (chunk: string) => {
        stderrTail = (stderrTail + chunk).slice(-2000)
      })

      proc.stdout?.on('data', (chunk: string) => {
        buffered += chunk
        let nl: number
        while ((nl = buffered.indexOf('\n')) >= 0) {
          const line = buffered.slice(0, nl)
          buffered = buffered.slice(nl + 1)
          let parsed: { ready?: boolean; id?: number; text?: string; error?: string }
          try {
            parsed = JSON.parse(line) as { ready?: boolean; id?: number; text?: string; error?: string }
          } catch {
            continue
          }
          if (!ready) {
            if (parsed.ready) {
              ready = true
              clearTimeout(timer)
              resolve({
                proc,
                ask: (wavPath, hints) =>
                  new Promise<string | null>((done) => {
                    const id = nextId++
                    const reqTimer = setTimeout(() => {
                      if (pending.delete(id)) done(null)
                    }, PARAKEET_REQ_MS)
                    reqTimer.unref?.()
                    pending.set(id, (reply) => {
                      clearTimeout(reqTimer)
                      if (!reply) return done(null)
                      if (reply.error) console.warn(`[stt] parakeet error: ${reply.error}`)
                      done(reply.text?.trim() || null)
                    })
                    proc.stdin?.write(`${JSON.stringify({ id, wav: wavPath, hints: hints ?? [] })}\n`)
                  }),
                stop: () => {
                  proc.stdin?.end()
                  proc.kill()
                },
              })
            }
            continue
          }
          if (typeof parsed.id === 'number') {
            const onReply = pending.get(parsed.id)
            if (onReply) {
              pending.delete(parsed.id)
              onReply(parsed)
            }
          }
        }
      })

      proc.on('error', () => {
        clearTimeout(timer)
        drain()
        if (!ready) resolve(null)
      })
      proc.on('close', () => {
        clearTimeout(timer)
        drain()
        if (!ready) {
          const note = stderrTail.trim().split('\n').slice(-2).join(' | ')
          if (note) console.warn(`[stt] parakeet unavailable (${note}) — falling back to Apple Speech`)
          resolve(null)
        }
      })
    })

  let live = await launch()
  if (!live) return null
  let closed = false

  return {
    transcribe: async (wavPath, hints) => {
      if (closed) return null
      if (!live || live.proc.exitCode !== null || live.proc.killed) {
        live = await launch()
        if (!live) return null
      }
      return live.ask(wavPath, hints)
    },
    close: () => {
      closed = true
      live?.stop()
      live = null
    },
  }
}

export async function sttBinary(dir: string): Promise<string | null> {
  const src = join(dir, 'stt.swift')
  const bin = join(dir, 'stt')
  if (!existsSync(src)) return null
  const fresh = existsSync(bin) && statSync(bin).mtimeMs >= statSync(src).mtimeMs
  if (!fresh) {
    const { ok } = await run('swiftc', ['-O', '-o', bin, src])
    if (!ok) {
      console.warn('[stt] swiftc build failed — spoken answers are off, the host judges')
      return null
    }
  }
  return bin
}

export function transcribeSession(bin: string, audioPath: string): {
  transcribe: Transcriber
  close(): void
} {
  const p = spawn(bin, ['--session', audioPath])
  p.stdout.setEncoding('utf8')

  let buffered = ''
  const waiting: ((line: string) => void)[] = []
  p.stdout.on('data', (chunk: string) => {
    buffered += chunk
    let nl: number
    while ((nl = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, nl)
      buffered = buffered.slice(nl + 1)
      waiting.shift()?.(line)
    }
  })
  const drain = () => {
    while (waiting.length) waiting.shift()?.('')
  }
  p.on('close', drain)
  p.on('error', drain)

  return {
    transcribe: (fromMs, toMs) =>
      new Promise<string[]>((resolve) => {
        waiting.push((line) => resolve(line.split(/\s+/).filter(Boolean)))
        p.stdin.write(`${Math.round(fromMs)} ${Math.round(toMs)}\n`)
      }),
    close: () => {
      p.stdin.end()
      p.kill()
    },
  }
}

export function transcribePool(bin: string, audioPath: string, width = 4): {
  transcribe: Transcriber
  close(): void
} {
  const sessions = Array.from({ length: Math.max(1, width) }, () => transcribeSession(bin, audioPath))
  const idle = [...sessions]
  const queue: ((s: (typeof sessions)[number]) => void)[] = []

  const take = () =>
    new Promise<(typeof sessions)[number]>((resolve) => {
      const free = idle.pop()
      if (free) resolve(free)
      else queue.push(resolve)
    })

  return {
    transcribe: async (fromMs, toMs) => {
      const s = await take()
      try {
        return await s.transcribe(fromMs, toMs)
      } finally {
        const next = queue.shift()
        if (next) next(s)
        else idle.push(s)
      }
    },
    close: () => sessions.forEach((s) => s.close()),
  }
}

export async function transcribe(bin: string, wavPath: string): Promise<string | null> {
  const { ok, stdout, stderr, signal } = await run(bin, [wavPath])
  if (stderr.trim()) console.warn(`[stt] ${stderr.trim()}`)
  if (signal) console.warn(`[stt] helper killed by ${signal} — start the server from Terminal, whose speech permission it borrows`)
  if (!ok) return null
  return stdout.trim() || null
}
