import { spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { stdin, stdout } from 'node:process'
import { parakeetWorker } from '../server/stt.ts'
import { matchAnswer } from '../server/match.ts'

const AUDIO_DEVICE = process.env.STT_MIC ?? ':0'
const RATE = 16000
const RING_BYTES = RATE * 2 * 10
const PRE_ROLL_BYTES = Math.round(RATE * 2 * 0.5)
const POST_ROLL_MS = 180

function parseAnswers(line: string): string[] {
  return line.split('|').map((s) => s.trim()).filter(Boolean)
}

function encodePcmWav(pcm: Buffer, rate: number): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

function peakDb(pcm: Buffer): string {
  let peak = 0
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const v = Math.abs(pcm.readInt16LE(i))
    if (v > peak) peak = v
  }
  if (peak === 0) return '-inf dB'
  return `${Math.round(20 * Math.log10(peak / 32768))} dB`
}

class LiveMic {
  private proc = spawn(
    'ffmpeg',
    [
      '-nostdin', '-loglevel', 'error',
      '-f', 'avfoundation', '-i', AUDIO_DEVICE,
      '-ac', '1', '-ar', String(RATE),
      '-f', 's16le', '-flush_packets', '1', 'pipe:1',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  private chunks: Buffer[] = []
  private buffered = 0
  private markAt = 0
  private readyResolve!: (ok: boolean) => void
  readonly ready = new Promise<boolean>((r) => { this.readyResolve = r })
  private opened = false

  constructor() {
    let err = ''
    this.proc.stderr.setEncoding('utf8')
    this.proc.stderr.on('data', (d: string) => { err += d })
    this.proc.stdout.on('data', (chunk: Buffer) => {
      if (!this.opened) {
        this.opened = true
        this.readyResolve(true)
      }
      this.chunks.push(chunk)
      this.buffered += chunk.length
      while (this.buffered > RING_BYTES && this.chunks.length > 1) {
        const dropped = this.chunks.shift()!
        this.buffered -= dropped.length
        this.markAt = Math.max(0, this.markAt - dropped.length)
      }
    })
    this.proc.on('close', () => {
      if (!this.opened) {
        if (err.trim()) console.error(`[mic] ${err.trim()}`)
        this.readyResolve(false)
      }
    })
    this.proc.on('error', () => {
      if (!this.opened) this.readyResolve(false)
    })
  }

  mark(): void {
    const raw = Math.max(0, this.buffered - PRE_ROLL_BYTES)
    this.markAt = raw - (raw % 2)
  }

  cut(): Buffer {
    const all = Buffer.concat(this.chunks, this.buffered)
    const slice = all.subarray(this.markAt)
    return slice.subarray(0, slice.length - (slice.length % 2))
  }

  close(): void {
    this.proc.kill('SIGTERM')
  }
}

async function main() {
  const sttDir = join(import.meta.dirname, '..', 'server', 'stt')
  console.log('Loading offline Parakeet MLX & opening mic...')
  const mic = new LiveMic()
  const [worker, micOk] = await Promise.all([
    parakeetWorker(sttDir),
    Promise.race([mic.ready, sleep(5000).then(() => false)]),
  ])
  if (!worker) {
    mic.close()
    console.error('Parakeet worker failed to start.')
    process.exit(1)
  }
  if (!micOk) {
    console.warn(`[mic] no audio frames from ${AUDIO_DEVICE} yet — grant Terminal Microphone permission if takes are silent`)
  }

  const dir = join(import.meta.dirname, '..', 'debug', 'audition')
  mkdirSync(dir, { recursive: true })
  const logPath = join(dir, 'log.jsonl')
  const rl = createInterface({ input: stdin, output: stdout })
  let current = parseAnswers(process.argv.slice(2).join(' '))

  console.log(`Ready (mic ${AUDIO_DEVICE}, 500ms pre-roll + ${POST_ROLL_MS}ms post-roll).`)
  console.log(`Logging every take to debug/audition/log.jsonl`)
  console.log('Type expected answer(s) separated by |, Enter to reuse, q to quit.\n')

  try {
    while (true) {
      const hint = current.length ? ` [${current.join(' | ')}]` : ''
      const line = (await rl.question(`Expected${hint}: `)).trim()
      if (line.toLowerCase() === 'q' || line.toLowerCase() === 'quit') break
      if (line) current = parseAnswers(line)
      if (!current.length) continue

      mic.mark()
      await rl.question('  ● SPEAK NOW — press Enter to stop ')
      await sleep(POST_ROLL_MS)
      const pcm = mic.cut()
      if (pcm.length < 3200) {
        console.log('  (no audio captured — check mic permission for Terminal)\n')
        continue
      }

      const at = new Date().toISOString()
      const slug = (current[0] ?? 'take').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'take'
      const file = `${at.replace(/[:.]/g, '-')}-${slug}.wav`
      const wav = join(dir, file)
      writeFileSync(wav, encodePcmWav(pcm, RATE))

      const audioSec = Number((pcm.length / (RATE * 2)).toFixed(2))
      const peak = peakDb(pcm)
      const t0 = performance.now()
      const primed = (await worker.transcribe(wav, current)) ?? ''
      const ms = Math.round(performance.now() - t0)
      const unprimed = (await worker.transcribe(wav, [])) ?? ''
      const hit = !!primed && matchAnswer(primed, current)
      const rawHit = !!unprimed && matchAnswer(unprimed, current)

      appendFileSync(
        logPath,
        `${JSON.stringify({ at, expected: current, hit, primed, unprimed, rawHit, ms, audioSec, peak, file })}\n`,
      )

      console.log(`  verdict:  ${hit ? 'HIT ' : 'MISS'}  (${ms} ms, audio ${audioSec.toFixed(2)}s, peak ${peak})`)
      console.log(`  primed:   ${JSON.stringify(primed)}`)
      console.log(`  unprimed: ${JSON.stringify(unprimed)} (${rawHit ? 'would hit' : 'would miss'})\n`)
    }
  } finally {
    rl.close()
    mic.close()
    worker.close()
  }
}

void main()
