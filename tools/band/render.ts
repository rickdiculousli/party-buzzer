import { chromium, type Browser } from '@playwright/test'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { isVoice, type Chart } from '../../client/band/charts.ts'
import { truePeak } from '../loudness.ts'
import type { Pcm } from '../qa/bench/dsp.ts'
import { fetchFile, fileOf, fontSource, loadManifest, pinned, type Manifest } from './manifest.ts'
import type { Job, Onset, Output } from './page.ts'

export const RATE = 48_000
export const PEAK_DB = -1
export const SILENT_DB = -60
const FADE = 0.01
const EDGE = 0.03
const ORIGIN = 'http://localhost'
const SEED = 1
const ROUNDS = 6

export type Rendered = {
  pcm: Pcm
  channels: 1 | 2
  cps: number
  instruments: Record<string, string>
  pinned: string[]
  problems: string[]
}

export type Session = {
  render(code: string, chart: Chart): Promise<Rendered>
  close(): Promise<void>
}

type Want = { source: string; path: string }
type Attempt = { out: Output | null; error: string | null; wanted: Want[]; blocked: string[]; served: Want[] }

const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-9))

function peakOf(x: Float32Array, from = 0, to = x.length): number {
  let most = 0
  for (let i = Math.max(0, from); i < Math.min(x.length, to); i++) most = Math.max(most, Math.abs(x[i]))
  return most
}

function decode(s: string): Float32Array {
  const b = Buffer.from(s, 'base64')
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}

export function finish(out: { left: Float32Array; right: Float32Array; cps: number; onsets: Onset[] }, chart: Chart): { pcm: Pcm; problems: string[] } {
  const problems: string[] = []
  const left = chart.channels === 1 ? out.left.map((v, i) => (v + out.right[i]) / 2) : out.left
  const right = chart.channels === 1 ? left : out.right
  const sides = chart.channels === 1 ? [left] : [left, right]
  const fade = Math.round(FADE * RATE), edge = Math.round(EDGE * RATE)
  const loud = (from: number, to: number) => db(Math.max(...sides.map((s) => peakOf(s, from, to))))
  if (sides.some((s) => s.some((v) => !Number.isFinite(v)))) problems.push('the render holds a sample that is not a number')

  if (isVoice(chart)) {
    const slot = Math.round((chart.slotMs / 1000) * RATE)
    if (Math.abs(1000 / out.cps - chart.slotMs) > 1e-6) problems.push(`the chart plays a cycle of ${Math.round(100000 / out.cps) / 100} ms; its entry in charts.ts gives slots of ${chart.slotMs} ms`)
    chart.slots.forEach((midi, i) => {
      const notes = out.onsets.filter((o) => o.cycle === i)
      const name = `slot ${i} (${typeof midi === 'number' ? `pitch ${midi}` : midi})`
      if (!notes.length) problems.push(`${name}: the chart plays no note in cycle ${i}`)
      for (const n of notes) {
        if (typeof midi === 'number' && n.midi !== midi) problems.push(`${name}: the chart plays pitch ${n.midi} in cycle ${i}`)
        if (Math.abs(n.at * RATE - i * slot) > 1) problems.push(`${name}: a note starts ${Math.round(n.at * 1000 - i * chart.slotMs)} ms into the cycle; a slot's notes start with it`)
      }
      if (loud(i * slot, (i + 1) * slot) < SILENT_DB) problems.push(`${name} is silent`)
      const end = loud((i + 1) * slot - edge, (i + 1) * slot)
      if (end > SILENT_DB) problems.push(`${name} still sounds at ${end.toFixed(1)} dBFS where the next slot starts: shorten the note or slow the chart`)
    })
  } else {
    const end = loud(left.length - fade - edge, left.length - fade)
    if (end > SILENT_DB + 20) problems.push(`the phrase still sounds at ${end.toFixed(1)} dBFS where the file ends: give it a longer tail`)
  }

  for (const s of sides) for (let i = 0; i < fade; i++) s[s.length - fade + i] *= 1 - (i + 1) / fade
  const peak = db(Math.max(...sides.map(truePeak)))
  if (peak < SILENT_DB) problems.push('the render is silent')
  if (peak > PEAK_DB) problems.push(`true peak ${peak.toFixed(2)} dBFS is above ${PEAK_DB} dBFS: lower the chart's gain`)
  return { pcm: { rate: RATE, left, right }, problems }
}

export async function open(): Promise<Session> {
  const bundle = (await build({
    entryPoints: [fileURLToPath(new URL('./page.ts', import.meta.url))],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    logLevel: 'silent',
  })).outputFiles[0].text
  const manifest: Manifest = loadManifest()
  const maps = new Map<string, Buffer>()
  const order: Job['maps'] = []
  for (const [name, source] of Object.entries(manifest.sources)) {
    if (source.map) maps.set(`${name}.json`, await pinned(source.map))
    else if (source.sounds) maps.set(`${name}.json`, Buffer.from(JSON.stringify(source.sounds)))
    else continue
    if (source.alias) maps.set(`${name}.alias.json`, await pinned(source.alias))
    order.push({ source: name, alias: !!source.alias })
  }
  let browser: Browser | null = await chromium.launch({ headless: true })

  const attempt = async (code: string, chart: Chart): Promise<Attempt> => {
    const page = await browser!.newPage()
    const wanted: Want[] = [], served: Want[] = [], blocked: string[] = []
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()) })
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      const [, kind, ...rest] = url.pathname.split('/')
      if (url.origin !== ORIGIN) {
        blocked.push(url.href)
        return route.abort()
      }
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>band</title>' })
      if (kind === 'map' && maps.has(rest.join('/'))) return route.fulfill({ contentType: 'application/json', body: maps.get(rest.join('/'))! })
      const want = kind === 'font' ? { source: fontSource(rest.join('/')) ?? '', path: rest.join('/') } : kind === 'sample' ? { source: rest[0], path: rest.slice(1).join('/') } : null
      if (!want || !manifest.sources[want.source]) {
        blocked.push(url.href)
        return route.abort()
      }
      const data = fileOf(manifest, want.source, want.path)
      if (!data) {
        wanted.push(want)
        return route.fulfill({ status: 404, body: '' })
      }
      served.push(want)
      return route.fulfill({ body: data })
    })
    await page.goto(`${ORIGIN}/`)
    await page.addScriptTag({ content: bundle })
    const job: Job = { code, rate: RATE, seed: SEED, maps: order, ...(isVoice(chart) ? { cycles: chart.slots.length, tail: 0 } : { cycles: chart.cycles, tail: chart.tail }) }
    let out: Output | null = null, error: string | null = null
    try {
      out = await page.evaluate((j) => (globalThis as unknown as { band: { render(j: Job): Promise<Output> } }).band.render(j), job)
    } catch (err) {
      error = (err as Error).message.split('\n')[0].replace(/^page\.evaluate: (Error: )?/, '')
    }
    await page.close()
    return { out, error: error ?? out?.errors[0] ?? errors[0] ?? null, wanted, blocked, served }
  }

  return {
    async render(code, chart) {
      const fresh: string[] = []
      for (let round = 0; round < ROUNDS; round++) {
        const a = await attempt(code, chart)
        if (a.blocked.length) throw new Error(`the chart asked for ${[...new Set(a.blocked)].join(', ')}, which is outside Strudel's default sounds`)
        if (a.wanted.length) {
          for (const w of a.wanted) if ((await fetchFile(manifest, w.source, w.path)) === 'pinned') fresh.push(`${w.source}/${w.path}`)
          continue
        }
        if (!a.out || a.error) throw new Error(a.error ?? 'the render page returned no audio')
        const instruments: Record<string, string> = {}
        for (const { source, path } of a.served) {
          const from = manifest.sources[source]
          instruments[`${source}/${path}`] = from.files[path]
          if (from.map) instruments[`${source}/map`] = from.map.sha256
          if (from.alias) instruments[`${source}/alias`] = from.alias.sha256
        }
        const { pcm, problems } = finish({ left: decode(a.out.left), right: decode(a.out.right), cps: a.out.cps, onsets: a.out.onsets }, chart)
        return {
          pcm, channels: chart.channels, cps: a.out.cps, pinned: fresh, problems,
          instruments: Object.fromEntries(Object.entries(instruments).sort(([x], [y]) => (x < y ? -1 : 1))),
        }
      }
      throw new Error(`the chart still asked for new instrument files after ${ROUNDS} rounds`)
    },
    async close() {
      await browser?.close()
      browser = null
    },
  }
}
