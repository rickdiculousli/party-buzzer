import { cpSync, globSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const ROOT = fileURLToPath(new URL('.', import.meta.url))
const GAMES = join(ROOT, 'shared/extensions.ts')
const SOUND_KITS = join(ROOT, 'client/audio/extensions.ts')
const folders = (name: 'public' | 'pages') => globSync(`extensions/*/*/${name}`, { cwd: ROOT }).map((path) => join(ROOT, path))

export function extensionGames(): Plugin {
  let out = ''
  return {
    name: 'extension-games',
    configResolved(config) { out = resolve(config.root, config.build.outDir) },
    load(id) {
      if (id === GAMES) {
        return `const found = import.meta.glob('../extensions/*/*/game.ts', { eager: true, import: 'default' })
export const EXTENSION_GAMES = Object.fromEntries(Object.entries(found).map(([path, game]) => [path.split('/').at(-2), game]))`
      }
      if (id === SOUND_KITS) {
        return `const found = import.meta.glob('../../extensions/*/*/sound-kit.ts', { eager: true, import: 'default' })
export const EXTENSION_SOUND_KITS = Object.values(found)`
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '/'
        const path = url.split('?')[0]
        const holding = (name: 'public' | 'pages') => folders(name).find((dir) => statSync(join(dir, path), { throwIfNoEntry: false })?.isFile())
        const [asset, page] = [holding('public'), holding('pages')]
        if (page) return res.writeHead(302, { location: `/@fs${page}${url}` }).end()
        if (asset) req.url = `/@fs${asset}${url}`
        next()
      })
    },
    writeBundle() {
      for (const dir of folders('public')) cpSync(dir, out, { recursive: true })
    },
  }
}
