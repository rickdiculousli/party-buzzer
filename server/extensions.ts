import { globSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = new URL('..', import.meta.url)

export const extensionRepos = (root: string) => globSync('extensions/*/.git', { cwd: root }).map((path) => dirname(path).replaceAll('\\', '/')).sort()

export async function loadExtensions<T>(file: 'game.ts' | 'server.ts' | 'review.ts', root = ROOT): Promise<Record<string, T>> {
  const found = globSync(`extensions/*/*/${file}`, { cwd: fileURLToPath(root) }).sort()
  const games: Record<string, T> = {}
  for (const path of found) {
    const id = path.split(/[\\/]/).at(-2)!
    if (id in games) throw new Error(`extensions: two games are called ${id}`)
    games[id] = (await import(new URL(path, root).href)).default
  }
  return games
}
