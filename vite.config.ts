import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { hostname } from 'node:os'
import { defineConfig, type Connect, type Plugin, type ViteDevServer } from 'vite'
import preact from '@preact/preset-vite'
import { extensionGames } from './vite.extensions.ts'
import { setConstant } from './tools/tunables.ts'
import { guarded, hostAllowed } from './tools/devroutes.ts'

const STYLE = fileURLToPath(new URL('./client/style.css', import.meta.url))
const OPEN = '/* anim:tunables'
const CLOSE = '/* /anim:tunables */'
const MOTION = fileURLToPath(new URL('./client/toss.ts', import.meta.url))

const routes = (server: ViteDevServer) => (path: string, fn: Parameters<typeof guarded>[0]) =>
  server.middlewares.use(path, guarded(fn) as Connect.NextHandleFunction)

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
          const { css: values = {}, motion = {} } = JSON.parse(
            Buffer.concat(chunks).toString(),
          ) as { css?: Record<string, string>; motion?: Record<string, string> }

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

          const moves = Object.entries(motion)
          let toss = moves.length ? await readFile(MOTION, 'utf8') : ''
          for (const [key, value] of moves) {
            const next = setConstant(toss, key, String(value))
            if (next === null) return reply(400, { error: `cannot write ${key} = ${value} in toss.ts` })
            toss = next
          }

          await writeFile(STYLE, css.slice(0, start) + patched + css.slice(end))
          if (moves.length) await writeFile(MOTION, toss)

          reply(200, { written, motion: moves.length })
        } catch (err) {
          reply(500, { error: (err as Error).message })
        }
      })
    },
  }
}

export default defineConfig({
  root: 'client',
  plugins: [localOnly(), preact(), extensionGames(), animSave()],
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
