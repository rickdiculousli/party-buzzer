import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { encodeFloatWav } from './wav.ts'
import { openRooms, type Room, type Rooms } from './impulse.ts'
import { ROOT } from './manifest.ts'
import { SHARED, sharedText } from './shared.ts'

export type Use = 'game' | 'tune'
export type Kept = { room: Room; use: Use }

const LOOPS = join(ROOT, 'client', 'band', 'groove.ts')
export const LIMITS: Record<keyof Room, [number, number]> = { roomsize: [0.1, 8], roomfade: [0, 2], roomlp: [100, 20000], roomdim: [100, 20000], amount: [0, 4] }

export function checkRoom(body: unknown): Kept | string {
  const b = body as { room?: Record<string, unknown>; use?: unknown } | null
  if (!b || typeof b !== 'object' || !b.room || typeof b.room !== 'object') return 'not a room'
  const room = {} as Room
  for (const [key, [lo, hi]] of Object.entries(LIMITS) as [keyof Room, [number, number]][]) {
    const v = b.room[key]
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return `${key} is a number from ${lo} to ${hi}`
    room[key] = v
  }
  if (b.use !== undefined && b.use !== 'game' && b.use !== 'tune') return 'use is game or tune'
  return { room, use: (b.use as Use | undefined) ?? 'game' }
}

export const roomLine = (r: Room) => `const tuneRoom = { roomsize: ${r.roomsize}, roomfade: ${r.roomfade}, roomlp: ${r.roomlp}, roomdim: ${r.roomdim}, amount: ${r.amount} }`
export const usedRoom = (): Use => (readFileSync(LOOPS, 'utf8').match(/export const ROOM: Room = '(game|tune)'/)?.[1] as Use | undefined) ?? 'game'

let warm: Promise<Rooms> | null = null
const rooms = () => (warm ??= openRooms())

export async function kept(): Promise<Kept> {
  return { room: await (await rooms()).roomOf(sharedText()), use: usedRoom() }
}

export async function hear(room: Room): Promise<Buffer> {
  return encodeFloatWav(await (await rooms()).impulse(room), 2)
}

let line: Promise<unknown> = Promise.resolve()

export function keep(k: Kept): Promise<string> {
  const job = line.then(async () => {
    const shared = sharedText()
    if (!/^const tuneRoom = .*$/m.test(shared)) throw new Error('client/band/shared.strudel declares no tuneRoom')
    writeFileSync(SHARED, shared.replace(/^const tuneRoom = .*$/m, roomLine(k.room)))
    const loops = readFileSync(LOOPS, 'utf8')
    writeFileSync(LOOPS, loops.replace(/export const ROOM: Room = '(game|tune)'/, `export const ROOM: Room = '${k.use}'`))
    const { stdout } = await promisify(execFile)('node', ['tools/band/band.ts', 'room'], { cwd: ROOT })
    return stdout.trim().split('\n')[0]
  })
  line = job.catch(() => {})
  return job
}

export async function closeRooms(): Promise<void> {
  if (warm) await (await warm).close()
  warm = null
}
