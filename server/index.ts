import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { readFile } from 'node:fs/promises'
import { existsSync, readFileSync, watch, type FSWatcher } from 'node:fs'
import { join, extname, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { WebSocketServer } from 'ws'
import { Hub, type Conn } from './hub.ts'
import { NEXT_CUE, Reader } from './reader.ts'
import { loadState, saveState, flushSave } from './state.ts'
import { flushNights, nightDate, saveNight } from './nights.ts'
import { nightKeepsake, setlistSpent } from '../shared/recap.ts'
import { Judge, type Transcribe } from './judge.ts'
import { lazyParakeet, sttDemand, transcribePool, sttBinary, transcribe as sttTranscribe, type ManagedParakeet, type SttDemand } from './stt.ts'
import { locate } from './align.ts'
import type { Aligner } from './reader.ts'
import { render as renderClip, play as playClip, prepare as prepareClip, type Speech } from './speech.ts'
import { synthesize, timedFor, folds, takePath, HOUSE_VOICE } from './eleven.ts'
import { parsePools } from './quips.ts'
import { lanAddresses, pickAddress, banner, link, qrFor, qrSvg } from './net.ts'
import { PROVIDERS, certHost, ensureCert, type Tls } from './cert.ts'
import { BEAT_MISSES, BEAT_MS, type ClientMsg, type ServerMsg } from '../shared/protocol.ts'
import { MinigameRuntime } from './minigames/runtime.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'dist')
const WEDGED_BYTES = 1_000_000

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
}

const ROUTES = new Set(['/', '/host', '/board', '/recap'])

const PACK_MEDIA = '/pack-media/'
const PACK_MEDIA_TYPES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'])

export function packMediaFile(path: string): string | null {
  const file = normalize(path).replace(/^[/\\]+/, '')
  if (/^\.\.([/\\]|$)/.test(file) || !PACK_MEDIA_TYPES.has(extname(file).toLowerCase())) return null
  return file
}

export const etagOf = (body: Uint8Array) => `"${createHash('sha256').update(body).digest('base64url')}"`

export const sameEtag = (header: string | undefined, etag: string) => !!header?.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)

export function entryScript(html: string): string | undefined {
  return /<script\b[^>]*\bsrc="(\/assets\/[^"]+)"/.exec(html)?.[1]
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, packDir: string, dist: string): Promise<void> {
  let path: string
  try {
    path = decodeURIComponent((req.url ?? '/').split('?')[0])
  } catch {
    res.writeHead(400).end('bad path')
    return
  }
  let root = dist
  if (path.startsWith(PACK_MEDIA)) {
    const media = packMediaFile(path.slice(PACK_MEDIA.length))
    if (!media) {
      res.writeHead(404).end('not found')
      return
    }
    root = packDir
    path = `/${media}`
  }
  const file = ROUTES.has(path) && root === dist ? 'index.html' : normalize(path).replace(/^(\.\.[/\\])+/, '')
  const full = join(root, file)

  if (!full.startsWith(root)) {
    res.writeHead(403).end('forbidden')
    return
  }

  try {
    const body = await readFile(full)
    const etag = etagOf(body)
    const cache = { 'cache-control': full.includes('/assets/') ? 'max-age=31536000, immutable' : 'no-cache', etag }
    if (sameEtag(req.headers['if-none-match'], etag)) {
      res.writeHead(304, cache).end()
      return
    }
    res.writeHead(200, { 'content-type': TYPES[extname(full)] ?? 'application/octet-stream', ...cache })
    res.end(body)
  } catch {
    res.writeHead(404).end('not found')
  }
}

export async function startServer(opts: {
  port?: number
  statePath?: string
  revealMs?: number
  collectMs?: number
  beatMs?: number
  packDir?: string
  transcribe?: Transcribe | null
  setlistDir?: string
  tls?: boolean
  nightsDir?: string
  distDir?: string
  hostPin?: string
} = {}) {
  const port = opts.port ?? Number(process.env.PORT ?? 8080)
  const statePath = opts.statePath ?? join(ROOT, 'state.json')
  const hostPin = opts.hostPin ?? (process.env.HOST_PIN?.trim() || undefined)

  const packDir = opts.packDir ?? join(ROOT, 'packs')
  const setlistDir = opts.setlistDir ?? join(ROOT, 'setlists')
  const nightsDir = opts.nightsDir ?? join(ROOT, 'nights')
  const distDir = opts.distDir ?? DIST
  const state = loadState(statePath)
  const hub = new Hub(state, {
    revealMs: opts.revealMs,
    collectMs: opts.collectMs,
    packDir,
    setlistDir,
    hostPin,
    tracePath: process.env.TRACE ? 'trace.jsonl' : undefined,
    onChange: (s) => saveState(statePath, s),
  })
  const minigame = new MinigameRuntime(state, {
    onState: (cause) => hub.minigameChanged(cause),
    onFrame: (boardDue) => hub.broadcastMinigame(boardDue),
    onAck: (playerId, ack) => hub.acknowledgeMinigame(playerId, ack),
    onComplete: (matchId, results) => hub.completeMinigame(matchId, results),
  })
  hub.setMinigameRuntime(minigame)
  minigame.checkPacks()
  let packWatch: FSWatcher | undefined
  try {
    packWatch = watch(join(ROOT, 'packs'), (_event, name) => {
      if ((!name || name.endsWith('.txt')) && minigame.checkPacks()) hub.minigameChanged('packs')
    })
    packWatch.on('error', (err) => {
      console.warn(`[packs] watch stopped (${err.message}); a desk reload re-checks minigame packs`)
      packWatch?.close()
    })
    packWatch.unref()
  } catch (err) {
    console.warn(`[packs] no watch (${(err as Error).message}); a desk reload re-checks minigame packs`)
    packWatch = undefined
  }
  const minigameTimer = setInterval(() => minigame.pump(), 16)
  minigameTimer.unref?.()

  const sttDir = join(ROOT, 'server/stt')
  let transcribe = opts.transcribe ?? undefined
  let parakeet: ManagedParakeet | null = null
  let realStt = false
  let appleStt = false
  if (opts.transcribe === undefined) {
    const hasParakeetScript = existsSync(join(sttDir, 'parakeet.py'))
    let appleBin: Promise<string | null> | null = null
    const fallbackApple = () => (appleBin ??= sttBinary(sttDir))
    if (hasParakeetScript) {
      const managed = lazyParakeet(sttDir, {
        onEvent: (ev) => {
          if (ev === 'ready') console.log('[stt] parakeet (mlx) warm')
          else if (ev === 'cool') console.log('[stt] parakeet (mlx) unloaded')
          else console.warn('[stt] parakeet unavailable — using Apple Speech')
        },
      })
      parakeet = managed
      transcribe = async (wav, hints) => {
        if (!managed.unavailable()) {
          const text = await managed.transcribe(wav, hints)
          if (!managed.unavailable()) return text
        }
        const bin = await fallbackApple()
        return bin ? sttTranscribe(bin, wav) : null
      }
      realStt = true
      console.log('[stt] parakeet (mlx, on-demand)')
    } else {
      const bin = await fallbackApple()
      if (bin) {
        transcribe = (wav) => sttTranscribe(bin, wav)
        realStt = true
        appleStt = true
        console.log('[stt] Apple Speech')
      }
    }
  }
  if (realStt && process.env.SAVE_WRONG_SPOKEN === '1') state.saveWrongSpoken = true
  const judge = new Judge(hub, {
    transcribe,
    log: realStt,
    debugDir: realStt ? join(ROOT, 'debug', 'wrong-spoken') : undefined,
    onPrime: () => parakeet?.warm(),
  })
  hub.setJudge(judge)

  const alignBin = realStt ? await sttBinary(sttDir) : null
  const sttAlign: Aligner | undefined = alignBin
    ? async (joined, clip) => {
        const pool = transcribePool(alignBin, clip.path)
        try {
          return await locate(joined, clip.durationMs, pool.transcribe)
        } finally {
          pool.close()
        }
      }
    : undefined

  const elevenKey = process.env.ELEVENLABS_API_KEY
  const elevenVoice =
    process.env.ELEVENLABS_VOICE_ID ?? (process.argv.includes('--eleven') ? HOUSE_VOICE : undefined)
  if (process.argv.includes('--eleven') && !elevenKey) console.warn('[speech] --eleven needs ELEVENLABS_API_KEY; using say')
  console.log(elevenKey && elevenVoice ? `[speech] ElevenLabs v4, voice ${elevenVoice}` : '[speech] say')
  const speech: Speech | undefined =
    elevenKey && elevenVoice
      ? {
          render: (dir, text, voice) =>
            synthesize(dir, text, elevenVoice, elevenKey).catch((e) => {
              console.warn(`[speech] elevenlabs failed, falling back to say — ${e}`)
              return renderClip(dir, text.replace(/\[[^\]]*\]\s*/g, ''), voice)
            }),
          play: playClip,
          prepare: prepareClip,
          cached: (dir, text) => existsSync(takePath(dir, text, elevenVoice)),
        }
      : undefined
  const poolsPath = join(packDir, 'quips', 'pools.txt')
  const align: Aligner | undefined = speech
    ? async (joined, clip) => {
        const timed = timedFor(clip.path)
        if (timed) return folds(joined, timed)
        return sttAlign ? sttAlign(joined, clip) : []
      }
    : sttAlign

  const reader = new Reader(hub, {
    packDir,
    cacheDir: join(packDir, '.cache'),
    speech,
    perform: !!speech,
    quips: speech && existsSync(poolsPath)
      ? parsePools(await readFile(poolsPath, 'utf8'))
      : undefined,
    judge,
    align,
    nextCardMs: 2000,
    nextCue: NEXT_CUE,
  })
  hub.setReader(reader)
  reader.priceUp()
  let lastSttDemand: SttDemand = 'idle'
  const syncStt = (s: typeof state) => {
    if (!parakeet) return
    const next = sttDemand(s)
    if (next === lastSttDemand) return
    lastSttDemand = next
    if (next === 'warm') parakeet.warm()
    else if (next === 'cool') parakeet.cool()
  }

  hub.setOnChange((s) => {
    saveState(statePath, s)
    if (setlistSpent(s)) saveNight(nightsDir, s)
    reader.onStateChange(s)
    judge.onStateChange()
    syncStt(s)
  })

  if (appleStt && transcribe) {
    const hear = transcribe
    void renderClip(join(packDir, '.cache'), 'Warming up.').then((clip) => {
      if (clip.durationMs > 0) return hear(clip.path)
    }).catch(() => {})
  }

  let joinUrl = ''

  let tls: Tls | null = null
  let provider = PROVIDERS[0]

  const bootId = crypto.randomUUID()

  const onRequest = (req: IncomingMessage, res: ServerResponse) => {
    if (req.url === '/boot') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end(bootId)
      return
    }
    if ((req.url ?? '').startsWith('/recap.json')) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(nightKeepsake(state, nightDate(state))))
      return
    }
    if ((req.url ?? '').startsWith('/recap.svg')) {
      qrSvg(`${joinUrl}/recap`).then(
        (svg) => res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(svg),
        () => res.writeHead(500).end('qr failed'),
      )
      return
    }
    if ((req.url ?? '').startsWith('/qr.svg')) {
      qrSvg(joinUrl + (new URL(req.url ?? '/', 'http://localhost').searchParams.get('go') ?? '')).then(
        (svg) => res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(svg),
        () => res.writeHead(500).end('qr failed'),
      )
      return
    }
    if (req.method === 'POST' && (req.url ?? '').startsWith('/spoken')) {
      const player = new URL(req.url ?? '/', 'http://localhost').searchParams.get('player') ?? ''
      const isText = (req.headers['content-type'] ?? '').startsWith('text/plain')
      const chunks: Buffer[] = []
      let size = 0
      req.on('data', (c: Buffer) => {
        size += c.length
        if (size <= 2_000_000) chunks.push(c)
      })
      req.on('end', () => {
        if (size > 2_000_000) {
          res.writeHead(413).end('too large')
          return
        }
        void judge.submit(player, Buffer.concat(chunks), isText).then((r) => {
          res.writeHead(r.ok ? 200 : 409, { 'content-type': 'application/json' })
          res.end(JSON.stringify(r))
        }, () => {
          res.writeHead(500).end('judge error')
        })
      })
      return
    }
    void serveStatic(req, res, packDir, distDir)
  }

  const listen = async () => {
    const server = tls ? createSecureServer(tls, onRequest) : createServer(onRequest)
    await new Promise<void>((resolve) => server.listen(port, '0.0.0.0', resolve))
    return server
  }
  const host = pickAddress(lanAddresses(), process.env.HOST_IP)
  let http: Awaited<ReturnType<typeof listen>> | null = null

  for (const p of (opts.tls ?? true) ? PROVIDERS : []) {
    tls = await ensureCert(join(ROOT, '.cert', p.domain), p)
    if (!tls) continue
    http = await listen()
    const url = `https://${certHost(host, p)}:${(http.address() as { port: number }).port}`
    try {
      const res = await fetch(`${url}/boot`, { signal: AbortSignal.timeout(5000) })
      if ((await res.text()) !== bootId) throw new Error('a different server answered')
      provider = p
      break
    } catch (err) {
      const e = err as Error & { cause?: Error }
      console.warn(`[cert] ${url} does not work (${e.cause?.message ?? e.message})`)
      http.closeAllConnections()
      const closing = http
      await new Promise<void>((resolve) => closing.close(() => resolve()))
      http = null
      tls = null
    }
  }
  if (!http) {
    if (opts.tls ?? true) console.warn('[cert] no working certificate; serving http')
    http = await listen()
  }

  const wss = new WebSocketServer({ server: http, path: '/ws' })

  const missed = new WeakMap<object, number>()
  const backedUp = new WeakSet<object>()
  const heartbeat = setInterval(() => {
    const beat = JSON.stringify({ t: 'beat', now: Date.now() } satisfies ServerMsg)
    for (const socket of wss.clients) {
      const count = missed.get(socket) ?? 0
      const over = socket.bufferedAmount > WEDGED_BYTES
      if (count >= BEAT_MISSES || (over && backedUp.has(socket))) {
        socket.terminate()
        continue
      }
      if (over) backedUp.add(socket)
      else backedUp.delete(socket)
      missed.set(socket, count + 1)
      if (socket.readyState !== socket.OPEN) continue
      socket.ping()
      socket.send(beat)
    }
  }, opts.beatMs ?? BEAT_MS)

  const build = (): string | undefined => {
    try {
      return entryScript(readFileSync(join(distDir, 'index.html'), 'utf8'))
    } catch {
      return undefined
    }
  }

  wss.on('connection', (socket) => {
    socket.on('pong', () => missed.set(socket, 0))
    const conn: Conn = {
      id: crypto.randomUUID(),
      send: (msg, json) => {
        if (socket.readyState === socket.OPEN) socket.send(json ?? JSON.stringify(msg))
      },
      sendBinary: (data) => {
        if (socket.readyState === socket.OPEN) socket.send(data, { binary: true })
      },
    }
    hub.add(conn)
    const entry = build()
    if (entry) conn.send({ t: 'build', entry })

    socket.on('message', (raw, isBinary) => {
      if (isBinary) return
      let msg: ClientMsg
      try {
        msg = JSON.parse(String(raw)) as ClientMsg
      } catch {
        return
      }
      hub.handle(conn, msg)
    })

    socket.on('close', () => hub.remove(conn))
    socket.on('error', () => hub.remove(conn))
  })

  const actualPort = (http.address() as { port: number }).port
  joinUrl = tls
    ? `https://${certHost(host, provider)}:${actualPort}`
    : `http://${host}:${actualPort}`

  return {
    url: joinUrl,
    fallbackUrl: `http${tls ? 's' : ''}://${host}:${actualPort}`,
    tls: !!tls,
    port: actualPort,
    hostPin: hub.hostPin,
    hub,
    close: async () => {
      clearInterval(minigameTimer)
      packWatch?.close()
      clearInterval(heartbeat)
      minigame.stop()
      parakeet?.close()
      for (const client of wss.clients) client.terminate()
      wss.close()
      http.closeAllConnections()
      await new Promise<void>((resolve) => http.close(() => resolve()))
      await flushSave()
      flushNights()
    },
  }
}

function closeTabs(url: string): Promise<void> {
  if (process.platform !== 'darwin') return Promise.resolve()
  const lines = [
    'tell application "Google Chrome"',
    'repeat with w in windows',
    'set i to count of tabs of w',
    'repeat while i > 0',
    `if URL of tab i of w starts with ${JSON.stringify(url)} then close tab i of w`,
    'set i to i - 1',
    'end repeat',
    'end repeat',
    'end tell',
  ]
  const step = (cmd: string, args: string[]) =>
    new Promise<boolean>((resolve) => {
      const p = spawn(cmd, args, { stdio: 'ignore' })
      const t = setTimeout(() => p.kill('SIGKILL'), 1500)
      p.on('close', (code) => (clearTimeout(t), resolve(code === 0)))
      p.on('error', () => (clearTimeout(t), resolve(false)))
    })
  return step('pgrep', ['-qx', 'Google Chrome'])
    .then((running) => (running ? step('osascript', lines.flatMap((l) => ['-e', l])) : false))
    .then(() => {})
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await startServer()
  const candidates = lanAddresses()
  if (candidates.length > 1) {
    console.log(`  Multiple networks found: ${candidates.join(', ')}`)
    console.log(`  Using ${link(server.url)}. Override with HOST_IP=<addr> npm start\n`)
  }
  console.log(banner(server.url, await qrFor(server.url), server.hostPin))

  if (server.tls) {
    console.log(`  Phones need this name, not the IP — it is what the certificate covers.`)
    console.log(`  If it will not resolve, ${link(server.fallbackUrl)} still plays (no mic).\n`)
  } else {
    console.log(`  No working certificate: serving http, so phones cannot use the microphone.`)
    console.log(`  Spoken answers need internet and local-ip.sh or local-ip.co at startup.\n`)
  }

  if (!process.env.NO_OPEN) {
    const opener =
      process.platform === 'darwin' ? 'open'
      : process.platform === 'win32' ? 'start'
      : 'xdg-open'
    for (const path of ['/board', '/host'])
      spawn(opener, [`${server.url}${path}`], {
        stdio: 'ignore',
        detached: true,
        shell: process.platform === 'win32',
      })
        .on('error', () => {})
        .unref()
  }

  process.on('SIGINT', () => {
    void closeTabs(server.url).then(() =>
      server.close().then(() => process.exit(0)),
    )
  })
}
