import { BANDS, FINE, type Metrics, slice, stft, type Stft } from './analysis.ts'
import { type Pcm, db10, mid } from './dsp.ts'
import { type Canvas, type Rgb, blit, canvas, rect, text, textWidth } from './png.ts'

export type Finding = { status: 'pass' | 'warn' | 'fail'; text: string }
export type Shown = {
  name: string
  caption: string
  pcm: Pcm
  metrics: Metrics
  score?: number
  findings?: Finding[]
}

const INK: Rgb = [236, 232, 220]
const DIM: Rgb = [150, 148, 140]
const FAINT: Rgb = [70, 70, 76]
const BG: Rgb = [16, 16, 20]
const PANEL: Rgb = [26, 26, 32]
const WAVE: Rgb = [120, 200, 255]
const GOOD: Rgb = [120, 220, 140]
const WARN: Rgb = [250, 200, 80]
const BAD: Rgb = [255, 120, 100]
const STRIPS: Rgb[] = [[200, 110, 255], [110, 150, 255], [90, 210, 220], [120, 220, 140], [250, 200, 80], [255, 130, 110]]
const LABELS = ['sub', 'bass', 'low-mid', 'mid', 'presence', 'air']

const HEAT: Rgb[] = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]]
export const SCALE = { floor: -90, top: -10 }

export function heat(db: number): Rgb {
  const v = Math.min(0.9999, Math.max(0, (db - SCALE.floor) / (SCALE.top - SCALE.floor))) * (HEAT.length - 1)
  const i = Math.floor(v), f = v - i
  const a = HEAT[i], b = HEAT[i + 1]
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
}

const SPANS = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 4000, 6000, 8000, 10000, 15000, 20000, 30000, 45000, 60000, 120000, 300000]
export const spanFor = (seconds: number) => SPANS.find((s) => s >= seconds * 1000) ?? Math.ceil(seconds) * 1000

const statusColor = (s: Finding['status']) => (s === 'fail' ? BAD : s === 'warn' ? WARN : GOOD)
const scoreColor = (score: number) => (score >= 80 ? GOOD : score >= 60 ? WARN : BAD)
const fit = (s: string, width: number, scale: number) => (textWidth(s, scale) <= width ? s : `${s.slice(0, Math.max(0, Math.floor(width / (6 * scale)) - 2))}..`)

function wave(c: Canvas, x: number, y: number, w: number, h: number, m: Float32Array, rate: number, spanMs: number): number {
  rect(c, x, y, w, h, PANEL)
  let peak = 1e-9
  for (let i = 0; i < m.length; i++) if (Math.abs(m[i]) > peak) peak = Math.abs(m[i])
  const per = (spanMs / 1000) * rate / w
  rect(c, x, y + h / 2, w, 1, FAINT)
  for (let px = 0; px < w; px++) {
    const a = Math.floor(px * per), b = Math.min(m.length, Math.max(a + 1, Math.floor((px + 1) * per)))
    if (a >= m.length) break
    let lo = Infinity, hi = -Infinity
    for (let i = a; i < b; i++) { if (m[i] < lo) lo = m[i]; if (m[i] > hi) hi = m[i] }
    const top = y + h / 2 - (hi / peak) * (h / 2 - 2), bottom = y + h / 2 - (lo / peak) * (h / 2 - 2)
    rect(c, x + px, top, 1, Math.max(1, bottom - top), WAVE)
  }
  return peak
}

function gram(c: Canvas, x: number, y: number, w: number, rowPx: number, st: Stft, spanMs: number): void {
  const nb = st.bands.length
  rect(c, x, y, w, nb * rowPx, heat(SCALE.floor))
  const frames = Math.min(st.frames, Math.ceil(spanMs / 1000 / st.hop))
  for (let f = 0; f < frames; f++) {
    const x0 = x + Math.round((f * st.hop * 1000 / spanMs) * w), x1 = x + Math.round(((f + 1) * st.hop * 1000 / spanMs) * w)
    if (x0 >= x + w) break
    for (let b = 0; b < nb; b++) {
      const v = st.power[f * nb + b]
      if (v <= 1e-9) continue
      rect(c, x0, y + (nb - 1 - b) * rowPx, Math.min(x + w, Math.max(x1, x0 + 1)) - x0, rowPx, heat(db10(v)))
    }
  }
}

const rowOf = (hz: number, nb: number, rowPx: number) => (nb - Math.log2(hz / 20) * 12) * rowPx

export function picture(s: Shown, spanMs = spanFor(s.metrics.seconds)): Canvas {
  const W = 1500, left = 112, right = 96, w = W - left - right
  const findings = (s.findings ?? []).filter((f) => f.status !== 'pass').sort((a, b) => (a.status === b.status ? 0 : a.status === 'fail' ? -1 : 1)).slice(0, 6)
  const waveY = 134, waveH = 130, gramY = 288, rowPx = 3, gramH = FINE.length * rowPx, stripY = gramY + gramH + 34, stripH = 40, stripGap = 6
  const axisY = stripY + BANDS.length * (stripH + stripGap) + 4
  const H = axisY + 34 + Math.max(1, findings.length) * 22 + 12
  const c = canvas(W, H, BG)
  const m = mid(s.pcm), a = s.metrics.anatomy, l = s.metrics.loudness
  const xAt = (ms: number) => left + (ms / spanMs) * w

  text(c, 12, 10, fit(s.name, 900, 4), INK, 4)
  if (s.score !== undefined) text(c, W - 12 - textWidth(`score ${Math.round(s.score)}`, 4), 10, `score ${Math.round(s.score)}`, scoreColor(s.score), 4)
  text(c, 12, 48, fit(s.caption, W - 24, 2), DIM, 2)
  text(c, 12, 68, fit(`${l.lufs100} LUFS (100ms)  perceived ${l.perceived}  ${l.phon ?? '-'} phon  integrated ${l.integrated ?? '-'}  true peak ${l.truePeakDb} dBTP  crest ${l.crestDb} dB  width ${s.metrics.stereo.widthDb} dB  mono ${s.metrics.stereo.monoLossDb} dB`, W - 24, 2), INK, 2)
  text(c, 12, 88, fit(`${a.durationMs} ms  ${a.events} event${a.events === 1 ? '' : 's'}  rise ${a.riseMs} ms  punch ${a.punchDb} dB  body ${a.bodyMs} ms  tail ${a.tailMs} ms  T60 ${a.t60Ms ?? '-'} ms  |  tonal ${s.metrics.spectrum.tonality}  rough ${s.metrics.roughness?.value ?? '-'}  phone ${s.metrics.translation.phone.lostDb}  tv ${s.metrics.translation.tv.lostDb} dB`, W - 24, 2), INK, 2)

  const sh = s.metrics.shape
  if (sh) text(c, 12, 108, fit(`in 6 dB ${sh.within6Ms} ms  ${sh.decay.ratio === null ? 'never falls 20 dB' : `falls ${sh.decay.earlyDbPer100}>${sh.decay.lateDbPer100} dB/100ms x${sh.decay.ratio}`}  step ${sh.cliff.db} dB at ${sh.cliff.atMs} ms (+${sh.cliff.overDb})  alike ${sh.bands.alike ?? '-'}  tail tonal ${sh.tail.tonality ?? '-'}  lows ${sh.underDb} dB${sh.body ? `  body ${sh.body.db} dB, in 6 dB ${sh.body.within6Ms} ms${sh.body.ratio === null ? '' : ` x${sh.body.ratio}`}` : ''}`, W - 24, 2), INK, 2)
  const peak = wave(c, left, waveY, w, waveH, m, s.pcm.rate, spanMs)
  text(c, 8, waveY + 4, 'wave', DIM, 2)
  text(c, 8, waveY + 24, 'x' + (1 / peak).toFixed(peak < 0.1 ? 0 : 1), DIM, 2)
  text(c, 8, waveY + 44, 'to fit', DIM, 2)
  const mark = (ms: number, label: string, color: Rgb, row: number) => {
    if (ms < 0 || ms > spanMs) return
    rect(c, xAt(ms), waveY, 1, waveH, color)
    const tw = textWidth(label, 2)
    text(c, Math.min(left + w - tw, xAt(ms) + 3), waveY + 3 + row * 18, label, color, 2)
  }
  if (!s.metrics.silent) {
    mark(a.onsetMs, 'onset', GOOD, 0)
    mark(a.bodyEndMs, '-10dB', WARN, 1)
    if (a.decay20Ms !== null) mark(a.onsetMs + a.toPeakMs + a.decay20Ms, '-20', DIM, 2)
    if (a.decay40Ms !== null) mark(a.onsetMs + a.toPeakMs + a.decay40Ms, '-40', DIM, 3)
    mark(a.onsetMs + a.durationMs, '-60 end', BAD, 4)
  }
  for (const at of a.eventsMs) if (at <= spanMs) {
    rect(c, xAt(at) - 3, waveY + waveH - 8, 7, 8, INK)
    rect(c, xAt(at), gramY - 10, 1, 10, INK)
  }
  text(c, left, gramY - 22, fit(`events (white ticks): ${a.eventsMs.slice(0, 24).join(', ') || 'none'} ms`, w, 2), DIM, 2)

  const hop = Math.max(0.001, spanMs / 1000 / w)
  const all = stft(m, s.pcm.rate, [...FINE, ...BANDS], hop)
  gram(c, left, gramY, w, rowPx, slice(all, 0, FINE.length), spanMs)
  const edges = [20, ...BANDS.map((b) => b.hi)]
  BANDS.forEach((band, i) => {
    const yTop = gramY + rowOf(band.hi, FINE.length, rowPx), yLow = gramY + rowOf(band.lo, FINE.length, rowPx)
    if (i < BANDS.length - 1) rect(c, left, yTop, w, 1, INK, 0.35)
    text(c, 8, (yTop + yLow) / 2 - 8, LABELS[i], STRIPS[i], 2)
  })
  for (const hz of edges.slice(1, -1)) text(c, left - 6 - textWidth(hz >= 1000 ? `${hz / 1000}k` : String(hz), 1), gramY + rowOf(hz, FINE.length, rowPx) - 4, hz >= 1000 ? `${hz / 1000}k` : String(hz), DIM, 1)
  const legendX = left + w + 14
  for (let py = 0; py < gramH; py++) rect(c, legendX, gramY + py, 16, 1, heat(SCALE.top - (py / gramH) * (SCALE.top - SCALE.floor)))
  for (let d = SCALE.top; d >= SCALE.floor; d -= 20) text(c, legendX + 22, gramY + ((SCALE.top - d) / (SCALE.top - SCALE.floor)) * (gramH - 16), String(d), INK, 2)
  text(c, legendX, gramY - 22, 'dBFS', DIM, 2)

  const named = slice(all, FINE.length, BANDS.length)
  text(c, left, stripY - 22, `band level over time, ${SCALE.floor} to ${SCALE.top} dBFS; right: share of energy`, DIM, 2)
  BANDS.forEach((band, i) => {
    const row = BANDS.length - 1 - i, y = stripY + row * (stripH + stripGap)
    rect(c, left, y, w, stripH, PANEL)
    const frames = Math.min(named.frames, Math.ceil(spanMs / 1000 / named.hop))
    for (let f = 0; f < frames; f++) {
      const v = named.power[f * BANDS.length + i]
      const tall = Math.round(Math.min(1, Math.max(0, (db10(v) - SCALE.floor) / (SCALE.top - SCALE.floor))) * stripH)
      const x0 = left + Math.round((f * named.hop * 1000 / spanMs) * w), x1 = left + Math.round(((f + 1) * named.hop * 1000 / spanMs) * w)
      if (tall > 0 && x0 < left + w) rect(c, x0, y + stripH - tall, Math.min(left + w, Math.max(x1, x0 + 1)) - x0, tall, STRIPS[i])
    }
    text(c, 8, y + 12, LABELS[i], STRIPS[i], 2)
    text(c, left + w + 8, y + 4, `${Math.round(s.metrics.spectrum.share[band.name] * 100)}%`, INK, 2)
    text(c, left + w + 8, y + 22, `${s.metrics.spectrum.db[band.name]}`, DIM, 2)
  })

  const step = spanMs / 10
  for (let k = 0; k <= 10; k++) {
    const x = xAt(k * step)
    for (const [y, h] of [[waveY, waveH], [gramY, gramH], [stripY, BANDS.length * (stripH + stripGap) - stripGap]]) if (k > 0 && k < 10) rect(c, x, y, 1, h, INK, 0.12)
    const label = `${Math.round(k * step)}`
    text(c, Math.min(W - textWidth(label, 2) - 4, x - textWidth(label, 2) / 2), axisY + 4, label, INK, 2)
  }
  text(c, 8, axisY + 4, 'ms', DIM, 2)

  if (!findings.length) text(c, 12, axisY + 34, s.findings ? 'every rule passes' : '', GOOD, 2)
  findings.forEach((f, i) => text(c, 12, axisY + 34 + i * 22, fit(`${f.status.toUpperCase()} ${f.text}`, W - 24, 2), statusColor(f.status), 2))
  return c
}

export const THUMB = { w: 372, h: 200 }

export function thumb(s: Shown): Canvas {
  const { w: W, h: H } = THUMB
  const c = canvas(W, H, BG)
  const spanMs = spanFor(s.metrics.seconds)
  const m = mid(s.pcm)
  const pad = 4, w = W - pad * 2
  text(c, pad, 4, fit(s.name, s.score === undefined ? w : w - 44, 2), INK, 2)
  if (s.score !== undefined) text(c, W - pad - textWidth(String(Math.round(s.score)), 2), 4, String(Math.round(s.score)), scoreColor(s.score), 2)
  wave(c, pad, 24, w, 36, m, s.pcm.rate, spanMs)
  const st = stft(m, s.pcm.rate, FINE, Math.max(0.001, spanMs / 1000 / w))
  gram(c, pad, 64, w, 1, st, spanMs)
  for (const band of BANDS.slice(0, -1)) rect(c, pad, 64 + rowOf(band.hi, FINE.length, 1), w, 1, INK, 0.25)
  for (const at of s.metrics.anatomy.eventsMs) if (at <= spanMs) rect(c, pad + (at / spanMs) * w, 60, 1, 4, INK)
  const fails = (s.findings ?? []).filter((f) => f.status === 'fail').length, warns = (s.findings ?? []).filter((f) => f.status === 'warn').length
  text(c, pad, 64 + FINE.length + 4, fit(`${spanMs}ms ${s.metrics.loudness.lufs100}LU`, w - 110, 1), DIM, 1)
  if (s.findings) text(c, W - pad - textWidth(`${fails} fail ${warns} warn`, 1), 64 + FINE.length + 4, `${fails} fail ${warns} warn`, fails ? BAD : warns ? WARN : GOOD, 1)
  return c
}

export function sheet(title: string, thumbs: Canvas[], columns = 4): Canvas {
  const gap = 4, head = 44
  const rows = Math.ceil(thumbs.length / columns)
  const c = canvas(columns * (THUMB.w + gap) + gap, head + rows * (THUMB.h + gap) + gap, [44, 44, 52])
  text(c, 10, 8, fit(title, c.w - 20, 3), INK, 3)
  thumbs.forEach((t, i) => blit(c, t, gap + (i % columns) * (THUMB.w + gap), head + Math.floor(i / columns) * (THUMB.h + gap)))
  return c
}

export function pair(a: Shown, b: Shown): Canvas {
  const span = Math.max(spanFor(a.metrics.seconds), spanFor(b.metrics.seconds))
  const top = picture(a, span), bottom = picture(b, span)
  const c = canvas(top.w, top.h + bottom.h + 6, [90, 90, 100])
  blit(c, top, 0, 0)
  blit(c, bottom, 0, top.h + 6)
  return c
}
