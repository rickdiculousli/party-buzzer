import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from '@playwright/test'
import { build } from 'esbuild'
import type { Pcm } from './dsp.ts'

export const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
export const RATE = 48_000
const STEP = 0.025
const ORIGIN = 'http://localhost'

export type Layers = Record<string, unknown>[]

export type Action = {
  at: number
  cue?: string
  recipe?: Layers
  rateScale?: number
  gain?: number
  offsetMs?: number
  spaced?: boolean
  cutAt?: number
  bed?: string
  endsInMs?: number
  intensity?: number
  overMs?: number
  stopBed?: boolean
  surfaceGain?: number
  mix?: { volume: number; music: boolean; muted: boolean }
}

export type Job = {
  actions: Action[]
  seconds?: number
  tail?: number
  seed?: number
  recipes?: Record<string, Layers>
  globals?: Record<string, unknown>
}

export type Rendered = { pcm: Pcm; limiterDb: number | null }

export type Engine = {
  recipes: Record<string, Layers>
  standard: Record<string, string | number>
  spans: Record<string, number>
  beds: Record<string, { bpm: number; bars: number }>
  limiter: Record<string, number>
}

export type Session = {
  root: string
  commit: string
  dirty: boolean
  describe(): Promise<Engine>
  render(job: Job): Promise<Rendered>
  close(): Promise<void>
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).trim()

export async function open(ref?: string, prepare?: (root: string) => void): Promise<Session> {
  let root = ROOT, commit = git('rev-parse', 'HEAD'), dirty = false, scratch: string | null = null
  if (ref) {
    commit = git('rev-parse', `${ref}^{commit}`)
    scratch = mkdtempSync(join(tmpdir(), 'buzzer-bench-'))
    execFileSync('sh', ['-c', 'git archive "$1" client shared | tar -x -C "$2"', 'sh', commit, scratch], { cwd: ROOT })
    root = scratch
    prepare?.(root)
  } else if (prepare) throw new Error('the engine is prepared only on a copy of a commit, never the working tree')
  else dirty = git('status', '--porcelain', '--', 'client', 'shared') !== ''

  const out = await build({
    stdin: {
      contents: `import * as sound from './client/sound.ts'\nimport * as music from './client/music.ts'\nimport * as cues from './client/cues.ts'\nglobalThis.pb = { sound, music, cues }\n`,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    nodePaths: [join(ROOT, 'node_modules')],
    logLevel: 'silent',
  })
  const bundle = out.outputFiles[0].text
  let browser: Browser | null = await chromium.launch({ headless: true })

  const page = async () => {
    const p = await browser!.newPage()
    const errors: string[] = []
    p.on('pageerror', (e) => errors.push(e.message))
    const served = join(root, 'client', 'public')
    await p.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== ORIGIN) return route.abort()
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>bench</title>' })
      const file = normalize(join(served, decodeURIComponent(url.pathname)))
      if (!file.startsWith(served + sep) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({ status: 404, body: '' })
      return route.fulfill({ body: readFileSync(file) })
    })
    await p.goto(`${ORIGIN}/`)
    return { p, errors }
  }

  return {
    root,
    commit,
    dirty,
    async describe() {
      const { p } = await page()
      const engine = await p.evaluate((code: string) => {
        new Function(code)()
        const pb = (globalThis as unknown as { pb: Record<string, Record<string, any>> }).pb
        const recipes = pb.cues.RECIPES as Record<string, Record<string, unknown>[]>
        return {
          recipes,
          standard: { ...(pb.cues.STANDARD ?? {}) } as Record<string, string | number>,
          spans: Object.fromEntries(Object.entries(recipes).map(([cue, r]) => [cue, pb.cues.span(r) as number])),
          beds: Object.fromEntries(Object.entries(pb.music.BEDS as Record<string, { bpm: number; bars: number }>).map(([bed, b]) => [bed, { bpm: b.bpm, bars: b.bars }])),
          limiter: { ...(pb.sound.LIMITER ?? {}) } as Record<string, number>,
        }
      }, bundle)
      await p.close()
      return engine
    },
    async render(job) {
      const { p, errors } = await page()
      const result = await p.evaluate(async ({ code, job, rate, step }: { code: string; job: Job; rate: number; step: number }) => {
        const w = window as unknown as Record<string, any>
        let seed = (job.seed ?? 1) | 0
        Math.random = () => {
          seed = (seed + 0x6d2b79f5) | 0
          let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
        let now = 0
        const timers = new Map<number, { fn: () => void; due: number; every: number }>()
        let ids = 0
        w.setInterval = (fn: () => void, ms = 0) => { timers.set(++ids, { fn, due: now + ms / 1000, every: Math.max(ms, 1) / 1000 }); return ids }
        w.setTimeout = (fn: () => void, ms = 0) => { timers.set(++ids, { fn, due: now + ms / 1000, every: 0 }); return ids }
        w.clearInterval = w.clearTimeout = (id: number) => void timers.delete(id)
        try {
          Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true, isActive: true }, configurable: true })
        } catch {}
        let limiter: DynamicsCompressorNode | null = null
        const make = BaseAudioContext.prototype.createDynamicsCompressor
        BaseAudioContext.prototype.createDynamicsCompressor = function () {
          const node = make.call(this)
          limiter ??= node
          return node
        }
        Object.assign(w, job.globals ?? {})
        new Function(code)()
        const pb = w.pb as Record<string, Record<string, any>>
        const actions = [...job.actions].sort((a, b) => a.at - b.at)
        const recipeOf = (a: Action) => a.recipe ?? job.recipes?.[a.cue ?? ''] ?? pb.cues.recipeFor(a.cue ?? '')
        const ends = actions.map((a) => {
          const r = a.cue || a.recipe ? recipeOf(a) : null
          if ((a.cue || a.recipe) && !r) throw new Error(`no recipe for cue ${a.cue}`)
          return a.at + (r ? pb.cues.span(r) / 1000 / Math.max(0.05, a.rateScale ?? 1) + (a.offsetMs ?? 0) / 1000 : 0)
        })
        const seconds = job.seconds ?? Math.max(...ends) + (job.tail ?? 2)
        let ctx: OfflineAudioContext | null = null
        w.AudioContext = class extends OfflineAudioContext {
          constructor() {
            super(2, Math.ceil(seconds * rate), rate)
            ctx = this
          }
          get state() { return 'running' as AudioContextState }
          resume() { return Promise.resolve() }
        }
        pb.sound.unlock()
        if (job.recipes && pb.sound.setDialled) pb.sound.setDialled(job.recipes)
        if (typeof pb.sound.primed === 'function') {
          const played = actions.flatMap((a) => (a.cue || a.recipe ? recipeOf(a) ?? [] : [])) as { source?: unknown }[]
          const named = played.flatMap((l) => (typeof l.source === 'object' && l.source ? [(l.source as { file: string }).file] : []))
          const missing = (await pb.sound.primed([...new Set([...pb.sound.FILES, ...named])])) as string[]
          if (missing.length) throw new Error(`audio files did not load or decode: ${missing.join(', ')}`)
        }
        const ac = ctx as unknown as OfflineAudioContext
        const need = (name: string) => {
          if (typeof pb.sound[name] !== 'function') throw new Error(`this engine has no sound.${name}`)
          return pb.sound[name]
        }
        const cuts: { at: number; stop: () => void }[] = []
        const run = (a: Action) => {
          if (a.surfaceGain !== undefined) need('setSurfaceGain')(a.surfaceGain)
          if (a.mix) need('setMix')(a.mix)
          if (a.stopBed) need('stopBed')()
          if (a.intensity !== undefined && a.bed) need('bedIntensity')(a.intensity, 0)
          if (a.bed) need('startBed')(a.bed, a.offsetMs ?? 0, a.endsInMs)
          if (a.intensity !== undefined && !a.bed) need('bedIntensity')(a.intensity, a.overMs ?? 500)
          const opts = { rateScale: a.rateScale ?? 1, offsetMs: a.bed ? 0 : a.offsetMs ?? 0, gain: a.gain ?? 1 }
          if (a.recipe && a.cue) need('play')(a.cue, { ...opts, recipe: a.recipe })
          else if (a.recipe) need('playRecipe')(a.recipe, opts.rateScale, opts.offsetMs, opts.gain)
          else if (a.cue && a.spaced) need('playSpaced')(a.cue)
          else if (a.cue) {
            const stop = need('play')(a.cue, opts)
            if (a.cutAt !== undefined) cuts.push({ at: a.cutAt, stop })
          }
        }
        let reduction = 0
        const settle = 2.5
        const tick = (t: number) => {
          now = t
          while (actions.length && actions[0].at <= t + 1e-6) run(actions.shift()!)
          for (const c of cuts.splice(0)) if (c.at <= t + 1e-6) c.stop(); else cuts.push(c)
          for (const [id, timer] of [...timers]) {
            if (timer.due > t + 1e-6) continue
            if (timer.every) timer.due = Math.max(timer.due + timer.every, t)
            else timers.delete(id)
            timer.fn()
          }
          if (t >= settle) reduction = Math.min(reduction, limiter?.reduction ?? 0)
        }
        tick(0)
        const go = OfflineAudioContext.prototype.resume
        for (let k = 1; k * step < seconds - 0.001; k++) {
          const at = k * step
          void ac.suspend(at).then(() => {
            tick(at)
            return go.call(ac)
          })
        }
        const buf = await ac.startRendering()
        const b64 = (f: Float32Array) => {
          const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength)
          let s = ''
          for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
          return btoa(s)
        }
        return { left: b64(buf.getChannelData(0)), right: b64(buf.getChannelData(1)), reduction: seconds > settle + 0.5 ? reduction : null }
      }, { code: bundle, job, rate: RATE, step: STEP })
      await p.close()
      if (errors.length) throw new Error(`the engine threw while rendering: ${errors.join('; ')}`)
      const f32 = (s: string) => {
        const b = Buffer.from(s, 'base64')
        return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
      }
      const left = f32(result.left), right = f32(result.right)
      let same = true
      for (let i = 0; i < left.length && same; i++) if (left[i] !== right[i]) same = false
      return { pcm: { rate: RATE, left, right: same ? left : right }, limiterDb: result.reduction === null ? null : Math.round(result.reduction * 100) / 100 }
    },
    async close() {
      await browser?.close()
      browser = null
      if (scratch) rmSync(scratch, { recursive: true, force: true })
    },
  }
}

export function cut(p: Pcm, fromSeconds: number): Pcm {
  const from = Math.round(fromSeconds * p.rate)
  const left = p.left.slice(from)
  return { rate: p.rate, left, right: p.left === p.right ? left : p.right.slice(from) }
}
