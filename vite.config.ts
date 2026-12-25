import { createReadStream, existsSync } from 'node:fs'
import { readFile, readdir, stat, writeFile, appendFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { hostname } from 'node:os'
import { defineConfig, type Connect, type Plugin, type ViteDevServer } from 'vite'
import preact from '@preact/preset-vite'
import { extensionGames } from './vite.extensions.ts'
import { ffmpegArgs, creditsRow, safeOut, safeRaw } from './tools/sndlib.ts'
import { setConstant } from './tools/tunables.ts'
import { Busy, guarded, hostAllowed } from './tools/devroutes.ts'
import { grooveFile, takeFile, toneFile, twins } from './tools/qa/bench/serve.ts'
import { BODY_MAX, NAME, ROUTE_WAIT_MS, checkAdd, checkCurrent, checkSay, checkSet, checkVolume, fromThePage, isTune, makeCurrent, readSet, setVolume, update, type AnySet, type ToneSet } from './tools/qa/tones/set.ts'
import { addRow, find, keepFor, say, settle, sounds } from './tools/qa/tones/agent.ts'
import { backToKept, settleKeep } from './tools/qa/tones/tuneset.ts'
import { checkRoom, closeRooms, hear, keep, kept } from './tools/band/room.ts'

const run = promisify(execFile)

const STYLE = fileURLToPath(new URL('./client/style.css', import.meta.url))
const OPEN = '/* anim:tunables'
const CLOSE = '/* /anim:tunables */'

const CUES = fileURLToPath(new URL('./client/cues.ts', import.meta.url))
const R_OPEN = '/* cue:recipes'
const R_CLOSE = '/* /cue:recipes */'

const MOTION = fileURLToPath(new URL('./client/toss.ts', import.meta.url))

const RAW = fileURLToPath(new URL('./sounds/raw', import.meta.url))
const OUT = fileURLToPath(new URL('./client/public/sounds', import.meta.url))
const CREDITS = fileURLToPath(new URL('./client/public/sounds/CREDITS.md', import.meta.url))
const TAKES = fileURLToPath(new URL('./.qa/sound/takes', import.meta.url))
const TONES = fileURLToPath(new URL('./.qa/sound/tones', import.meta.url))
const GROOVE = fileURLToPath(new URL('./.qa/sound/groove', import.meta.url))

const routes = (server: ViteDevServer) => (path: string, fn: Parameters<typeof guarded>[0]) => server.middlewares.use(path, guarded(fn) as Connect.NextHandleFunction)

function localOnly(): Plugin {
  return {
    name: 'local-only',
    apply: 'serve',
    configureServer(server) {
      const machine = hostname()
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/__')) return next()
        const { allowedHosts } = server.config.server
        const more = (server.config as { additionalAllowedHosts?: string[] }).additionalAllowedHosts ?? []
        if (hostAllowed(req.headers.host, allowedHosts === true ? true : [...allowedHosts, ...more], machine)) return next()
        res.statusCode = 403
        res.setHeader('content-type', 'text/plain')
        res.end('only this machine, its own name or a host the config allows may use the dev tools')
      })
    },
  }
}

function animSave(): Plugin {
  return {
    name: 'anim-save',
    apply: 'serve',
    configureServer(server) {
      const use = routes(server)
      use('/__anim/save', async (req, res) => {
        const reply = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify(body))
        }
        if (req.method !== 'POST') return reply(405, { error: 'POST only' })

        try {
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const { css: values = {}, recipes, motion = {} } = JSON.parse(
            Buffer.concat(chunks).toString(),
          ) as { css?: Record<string, string>; recipes?: unknown; motion?: Record<string, string> }

          const css = await readFile(STYLE, 'utf8')
          const start = css.indexOf(OPEN)
          const end = css.indexOf(CLOSE)
          if (start === -1 || end === -1) return reply(500, { error: 'markers missing' })

          const block = css.slice(start, end)
          let written = 0
          const patched = block.replace(
            /^(\s*)(--[\w-]+):\s*[^;]+;/gm,
            (line, indent: string, name: string) => {
              const v = values[name]
              if (v === undefined) return line
              written++
              return `${indent}${name}: ${v};`
            },
          )

          const unknown = Object.keys(values).filter((k) => !block.includes(`${k}:`))
          if (unknown.length) return reply(400, { error: `not in the block: ${unknown.join(', ')}` })

          const rec = recipes && typeof recipes === 'object' ? recipes : null
          const src = rec ? await readFile(CUES, 'utf8') : ''
          const rs = src.indexOf(R_OPEN)
          const re = src.indexOf(R_CLOSE)
          if (rec && (rs === -1 || re === -1)) return reply(500, { error: 'cue markers missing' })

          const moves = Object.entries(motion)
          let toss = moves.length ? await readFile(MOTION, 'utf8') : ''
          for (const [key, value] of moves) {
            const next = setConstant(toss, key, String(value))
            if (next === null) return reply(400, { error: `cannot write ${key} = ${value} in toss.ts` })
            toss = next
          }

          await writeFile(STYLE, css.slice(0, start) + patched + css.slice(end))
          if (moves.length) await writeFile(MOTION, toss)

          let cues = 0
          if (rec) {
            const head = src.slice(0, rs)
            const marker = src.slice(rs, src.indexOf('*/', rs) + 2)
            const body =
              `\nexport const RECIPES = ${JSON.stringify(rec, null, 2)}` +
              ` satisfies Partial<Record<Cue, Recipe>>\n`
            await writeFile(CUES, head + marker + body + src.slice(re))
            cues = Object.keys(rec).length
          }
          reply(200, { written, cues, motion: moves.length })
        } catch (err) {
          reply(500, { error: (err as Error).message })
        }
      })
    },
  }
}

function sndLibrary(): Plugin {
  return {
    name: 'snd-library',
    apply: 'serve',
    configureServer(server) {
      const use = routes(server)
      use('/__snd/library', async (_req, res) => {
        res.setHeader('content-type', 'application/json')
        try {
          const names = await readdir(RAW)
          const files = []
          for (const name of names) {
            if (!safeRaw(RAW, name)) continue
            const s = await stat(resolve(RAW, name))
            files.push({ name, size: s.size, mtime: s.mtimeMs })
          }
          files.sort((a, b) => b.mtime - a.mtime)
          res.end(JSON.stringify({ files }))
        } catch {
          res.end(JSON.stringify({ files: [] }))
        }
      })

      use('/__snd/adopted', async (_req, res) => {
        res.setHeader('content-type', 'application/json')
        try {
          const names = await readdir(OUT)
          const files = []
          for (const name of names) {
            if (!safeOut(name)) continue
            const s = await stat(resolve(OUT, name))
            files.push({ name, size: s.size })
          }
          files.sort((a, b) => a.name.localeCompare(b.name))
          res.end(JSON.stringify({ files }))
        } catch {
          res.end(JSON.stringify({ files: [] }))
        }
      })

      use('/__snd/raw', (req, res) => {
        let name = ''
        try {
          name = decodeURIComponent((req.url ?? '').split('?')[0].slice(1))
        } catch {}
        const full = safeRaw(RAW, name)
        if (!full) {
          res.statusCode = 400
          return res.end('bad name')
        }
        createReadStream(full)
          .on('error', () => {
            res.statusCode = 404
            res.end('not found')
          })
          .pipe(res)
      })

      use('/__snd/adopt', async (req, res) => {
        const reply = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify(body))
        }
        if (req.method !== 'POST') return reply(405, { error: 'POST only' })
        try {
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const b = JSON.parse(Buffer.concat(chunks).toString())

          const input = safeRaw(RAW, String(b.name ?? ''))
          const out = safeOut(String(b.out ?? ''))
          if (!input) return reply(400, { error: 'no such raw file' })
          if (!out) return reply(400, { error: 'output must match [a-z0-9-]+.(wav|ogg)' })
          if (!b.replace && existsSync(resolve(OUT, out)))
            return reply(409, { error: `${out} already exists — pick another name or delete it` })

          const args = ffmpegArgs({
            preset: b.preset === 'bed' ? 'bed' : 'one-shot',
            input,
            output: resolve(OUT, out),
            headMs: Number(b.headMs) || 0,
            cutMs: Number(b.cutMs) || 0,
            rate: Number(b.rate) || 1,
          })
          await run('ffmpeg', args, { timeout: 60_000 })

          const command = `ffmpeg ${args.join(' ')}`
          await appendFile(
            CREDITS,
            creditsRow({
              out,
              role: String(b.role ?? 'TODO — say what this is for'),
              source: basename(input),
              command,
            }),
          )
          reply(200, { command, out })
        } catch (err) {
          const msg = (err as NodeJS.ErrnoException).code === 'ENOENT'
            ? 'ffmpeg is not on PATH'
            : (err as Error).message
          reply(500, { error: msg })
        }
      })
    },
  }
}

function benchTakes(): Plugin {
  return {
    name: 'bench-takes',
    apply: 'serve',
    configureServer(server) {
      const use = routes(server)
      use('/__bench/takes', async (_req, res) => {
        res.setHeader('content-type', 'application/json')
        res.setHeader('cache-control', 'no-cache')
        const takes: unknown[] = []
        for (const dir of (await readdir(TAKES).catch(() => [] as string[])).sort()) {
          try {
            takes.push(JSON.parse(await readFile(resolve(TAKES, dir, 'take.json'), 'utf8')))
          } catch {}
        }
        res.end(JSON.stringify({ takes }))
      })

      use('/__bench/same', (req, res) => {
        const [, before = '', now = ''] = (req.url ?? '').split('?')[0].split('/')
        res.setHeader('content-type', 'application/json')
        res.setHeader('cache-control', 'no-cache')
        res.end(JSON.stringify({ same: twins(TAKES, before, now) }))
      })

      use('/__bench/tones', async (_req, res) => {
        res.setHeader('content-type', 'application/json')
        res.setHeader('cache-control', 'no-cache')
        const sets: (AnySet & { id: string })[] = []
        for (const id of (await readdir(TONES).catch(() => [] as string[])).sort()) {
          if (!NAME.test(id)) continue
          try {
            sets.push({ id, ...readSet<AnySet>(resolve(TONES, id)) })
          } catch {}
        }
        const moved = new Set(sets.flatMap((s) => (isTune(s) && s.from ? [s.from] : [])))
        for (const s of sets) {
          if (moved.has(s.id)) continue
          try {
            if (isTune(s)) settleKeep(s.id)
            settle(s.id)
            Object.assign(s, readSet<AnySet>(resolve(TONES, s.id)))
          } catch {}
        }
        res.end(JSON.stringify({ sets }))
      })

      use('/__bench/sounds', async (_req, res) => {
        res.setHeader('content-type', 'application/json')
        try {
          res.end(await sounds())
        } catch (e) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: (e as Error).message }))
        }
      })

      const posted = async (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<unknown> => {
        const reply = (code: number, error: string) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ error })) }
        if (req.method !== 'POST') return reply(405, 'POST only')
        if (!fromThePage(req.headers)) return reply(403, 'only the tone shaper page posts here, as JSON')
        const chunks: Buffer[] = []
        let size = 0
        for await (const c of req) {
          size += (c as Buffer).length
          if (size > BODY_MAX) return reply(413, `a body is at most ${BODY_MAX} bytes`)
          chunks.push(c as Buffer)
        }
        try {
          return JSON.parse(Buffer.concat(chunks).toString())
        } catch {
          return reply(400, 'not JSON')
        }
      }

      use('/__bench/tone/row', async (req, res) => {
        const body = await posted(req, res)
        if (res.writableEnded) return
        const add = checkAdd(body)
        res.setHeader('content-type', 'application/json')
        if (typeof add === 'string') {
          res.statusCode = 400
          return res.end(JSON.stringify({ error: add }))
        }
        if ('words' in add) {
          const error = find(add)
          res.statusCode = error ? 400 : 202
          return res.end(JSON.stringify(error ? { error } : { ok: true }))
        }
        const ran = await addRow(add.set, add.part, add.sound, add.n)
        res.statusCode = ran.code === 0 ? 200 : 500
        res.end(ran.code === 0 ? ran.out.trim().split('\n').at(-1) : JSON.stringify({ error: ran.timedOut ? 'adding the row took over five minutes' : ran.err.trim().split('\n').at(-1) || `adding the row failed (exit ${ran.code ?? 'none'})` }))
      })

      const changed = <T extends { set: string }>(check: (body: unknown) => T | string, fn: (s: ToneSet, c: T) => ToneSet) => async (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => {
        const body = await posted(req, res)
        if (res.writableEnded) return
        const c = check(body)
        let error = typeof c === 'string' ? c : ''
        if (typeof c !== 'string' && !existsSync(resolve(TONES, c.set, 'tones.json'))) error = 'no such set'
        else if (typeof c !== 'string') {
          try {
            update(resolve(TONES, c.set), (s) => ({ set: fn(s, c), out: null }), ROUTE_WAIT_MS)
          } catch (e) {
            if (e instanceof Busy) throw e
            error = (e as Error).message
          }
        }
        res.setHeader('content-type', 'application/json')
        res.statusCode = error ? 400 : 200
        res.end(JSON.stringify(error ? { error } : { ok: true }))
      }

      use('/__bench/tone/current', changed(checkCurrent, makeCurrent))

      use('/__bench/tone/volume', changed(checkVolume, (s, c) => setVolume(s, c.part, c.volume)))

      use('/__bench/tone/back', changed(checkSet, (s) => {
        if (!isTune(s)) throw new Error('only a tune set has picks kept for the game')
        return backToKept(s) as unknown as ToneSet
      }))

      use('/__bench/tone/keep', async (req, res) => {
        const body = await posted(req, res)
        if (res.writableEnded) return
        const k = checkSet(body)
        res.setHeader('content-type', 'application/json')
        if (typeof k === 'string' || !existsSync(resolve(TONES, k.set, 'tones.json'))) {
          res.statusCode = 400
          return res.end(JSON.stringify({ error: typeof k === 'string' ? k : 'no such set' }))
        }
        const ran = await keepFor(k.set)
        res.statusCode = ran.code === 0 ? 200 : 500
        res.end(JSON.stringify(ran.code === 0 ? { said: ran.out.trim().split('\n').at(-1) } : { error: ran.timedOut ? 'keeping took over ten minutes' : ran.err.trim().split('\n').at(-1) || `keeping failed (exit ${ran.code ?? 'none'})` }))
      })

      use('/__bench/tone/say', async (req, res) => {
        const body = await posted(req, res)
        if (res.writableEnded) return
        const said = checkSay(body)
        const error = typeof said === 'string' ? said : say(said)
        res.setHeader('content-type', 'application/json')
        res.statusCode = error ? 400 : 202
        res.end(JSON.stringify(error ? { error } : { ok: true }))
      })

      use('/__bench/tone', (req, res) => {
        const file = toneFile(req.url ?? '')
        if (!file) {
          res.statusCode = 400
          return res.end('bad path')
        }
        res.setHeader('content-type', file.type)
        res.setHeader('cache-control', 'no-cache')
        createReadStream(resolve(TONES, file.set, file.path))
          .on('error', () => {
            res.statusCode = 404
            res.end('not found')
          })
          .pipe(res)
      })

      use('/__bench/groove-room', async (req, res) => {
        const path = (req.url ?? '/').split('?')[0]
        const reply = (code: number, body: unknown) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)) }
        if (path === '/' && req.method === 'GET') return reply(200, await kept())
        if (path !== '/hear' && path !== '/keep') return reply(404, { error: 'no such room route' })
        const body = await posted(req, res)
        if (res.writableEnded) return
        const k = checkRoom(body)
        if (typeof k === 'string') return reply(400, { error: k })
        if (path === '/keep') return reply(200, { ok: true, said: await keep(k) })
        res.setHeader('content-type', 'audio/wav')
        res.setHeader('cache-control', 'no-cache')
        res.end(await hear(k.room))
      })
      server.httpServer?.on('close', () => void closeRooms())

      use('/__bench/groove', (req, res) => {
        const file = grooveFile(req.url ?? '')
        if (!file) {
          res.statusCode = 400
          return res.end('bad path')
        }
        res.setHeader('content-type', file.type)
        res.setHeader('cache-control', 'no-cache')
        createReadStream(resolve(GROOVE, file.path))
          .on('error', () => {
            res.statusCode = 404
            res.end('not found')
          })
          .pipe(res)
      })

      use('/__bench/file', (req, res) => {
        const file = takeFile(req.url ?? '')
        if (!file) {
          res.statusCode = 400
          return res.end('bad path')
        }
        res.setHeader('content-type', file.type)
        res.setHeader('cache-control', 'no-cache')
        createReadStream(resolve(TAKES, file.take, file.path))
          .on('error', () => {
            res.statusCode = 404
            res.end('not found')
          })
          .pipe(res)
      })
    },
  }
}

export default defineConfig({
  root: 'client',
  plugins: [localOnly(), preact(), extensionGames(), animSave(), sndLibrary(), benchTakes()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: { input: fileURLToPath(new URL('./client/index.html', import.meta.url)) },
  },
  server: {
    proxy: {
      '/ws': { target: 'ws://localhost:8080', ws: true },
      '/qr.svg': 'http://localhost:8080',
    },
  },
})
