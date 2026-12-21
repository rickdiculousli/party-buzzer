import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Hub } from '../server/hub.ts'
import { newState } from '../server/state.ts'
import { CUTOFF_MAX_MS, NEXT_CUE, Reader, WRONG_QUIP_MAX_MS } from '../server/reader.ts'
import { parsePools } from '../server/quips.ts'
import { loadPack } from '../server/packs.ts'
import { HOUSE_VOICE, clipDurationMs, shrinkTake, synthesize, takePath, timedFor } from '../server/eleven.ts'
import { play } from '../server/speech.ts'

const args = process.argv.slice(2)
const go = args.includes('--go')
const listen = args.includes('--play')
const html = args.includes('--html')
const target = args.find((a) => !a.startsWith('--'))
if (!target) {
  console.log('usage: npm run voice -- <pack.txt | "a line to say"> [--go] [--play]')
  process.exit(2)
}

const packDir = join(import.meta.dirname, '..', 'packs')
const cacheDir = join(packDir, '.cache')
const voice = process.env.ELEVENLABS_VOICE_ID ?? HOUSE_VOICE
const key = process.env.ELEVENLABS_API_KEY
const quips = parsePools(readFileSync(join(packDir, 'quips', 'pools.txt'), 'utf8'))

const isPack = target.endsWith('.txt')
const texts = isPack
  ? new Reader(new Hub(newState(), { packDir }), {
      packDir,
      cacheDir,
      align: async () => [],
      perform: true,
      quips,
      nextCue: NEXT_CUE,
    }).textsOf(target)
  : [target]

const short = (t: string) => (t.length > 90 ? `${t.slice(0, 87)}…` : t)
const cached = (t: string) => existsSync(takePath(cacheDir, t, voice))
const fresh = texts.filter((t) => !cached(t))
const chars = fresh.reduce((n, t) => n + t.length, 0)

const poolLines = new Set([...Object.values(quips.pools), ...Object.values(quips.plain)].flat().map((l) => l.text))
const wrongPool = new Set(quips.pools.wrong.map((l) => l.text))
const cutoffPool = new Set((quips.pools.cutoff ?? []).map((l) => l.text))
const WRONG_TARGET_MS = 2650
const CUTOFF_TARGET_MS = 880
const capFor = (t: string) =>
  wrongPool.has(t) ? { max: WRONG_QUIP_MAX_MS, target: WRONG_TARGET_MS }
  : cutoffPool.has(t) ? { max: CUTOFF_MAX_MS, target: CUTOFF_TARGET_MS }
  : undefined

if (fresh.length && go) {
  if (!key) {
    console.error('ELEVENLABS_API_KEY is not set (cd into the repo so direnv loads it)')
    process.exit(1)
  }
  for (const [i, t] of fresh.entries()) {
    process.stdout.write(`rendering ${i + 1}/${fresh.length}…\r`)
    await synthesize(cacheDir, t, voice, key).catch((e) => console.error(`\nfailed: ${short(t)}\n  ${e}`))
  }
  process.stdout.write('\n')
}

if (go) {
  for (const t of texts) {
    const cap = capFor(t)
    if (!cap) continue
    const path = takePath(cacheDir, t, voice)
    if (!existsSync(path)) continue
    const ms = await clipDurationMs(path)
    const isCutoff = cutoffPool.has(t)
    const maxBefore = isCutoff ? 1600 : cap.max * 1.2
    if (!isCutoff && (ms <= cap.max || ms > maxBefore)) continue
    if (isCutoff && ms > maxBefore) continue
    try {
      const clip = await shrinkTake(path, isCutoff ? Math.min(ms, cap.target) : cap.target)
      if (clip.durationMs < ms) {
        console.log(`tightened (${(ms / 1000).toFixed(2)}s -> ${(clip.durationMs / 1000).toFixed(2)}s)  ${short(t)}`)
      }
    } catch (e) {
      console.error(`tighten failed: ${short(t)}\n  ${e}`)
    }
  }
}

const toPlay: string[] = []
const s = (ms: number) => `${(ms / 1000).toFixed(1)}s`.padStart(6)

for (const t of texts) {
  const path = takePath(cacheDir, t, voice)
  const timed = existsSync(path) ? timedFor(path) : undefined
  const cap = capFor(t)
  const ms = timed && cap ? await clipDurationMs(path) : (timed?.endMs.at(-1) ?? 0)
  const kind = poolLines.has(t) ? 'pool' : t.includes('[') ? 'line' : 'read'
  const over = timed && cap && ms > cap.max ? ` [over ${(cap.max / 1000).toFixed(2)}s]` : ''
  console.log(`${timed ? s(ms) : '   new'}  ${kind}  ${short(t)}${over}`)
  if (timed && kind !== 'read') toPlay.push(t)
}

if (fresh.length && !go) {
  console.log(`\n${fresh.length} new, ~${chars.toLocaleString()} credits. Add --go to render them.`)
}

if (html) {
  type Row = { id: number; kind: string; t: string; path?: string; ms?: number }
  const all: Row[] = []
  const add = (kind: string, t: string, render = true) => {
    const path = takePath(cacheDir, t, voice)
    const timed = render && existsSync(path) ? timedFor(path) : undefined
    all.push({ id: all.length + 1, kind, t, ...(timed && { path, ms: timed.endMs.at(-1) ?? 0 }) })
  }
  for (const name of readdirSync(packDir).filter((f) => f.endsWith('.txt')).sort()) {
    const questions = loadPack(packDir, name).questions
    for (const q of questions) if (q.script) add(`${name} S:`, q.script)
    for (const q of questions) if (q.reaction) add(`${name} R:`, q.reaction)
  }
  const sets = (file: string) => {
    const { pools, plain } = parsePools(readFileSync(file, 'utf8'))
    return [...Object.entries(pools).map(([v, l]) => [v, l] as const), ...Object.entries(plain).map(([v, l]) => [`plain ${v}`, l] as const)]
  }
  for (const [kind, lines] of sets(join(packDir, 'quips', 'pools.txt'))) {
    for (const l of lines) add(kind, l.text)
  }
  const draftPath = join(packDir, 'quips', 'draft.txt')
  if (existsSync(draftPath)) {
    for (const [kind, lines] of sets(draftPath)) for (const l of lines) add(`draft ${kind}`, `${l.sincere ? '★ ' : ''}${l.text}`, false)
  }
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
  const body = all
    .map(
      (r, i) => `${all[i - 1]?.kind === r.kind ? '' : `<tr class="h"><th colspan="7">${esc(r.kind)}</th></tr>`}<tr data-id="${r.id}" data-kind="${esc(r.kind)}" data-t="${esc(r.t)}">
<td>#${r.id}</td><td>${esc(r.kind)}</td><td>${r.ms === undefined ? '' : `${(r.ms / 1000).toFixed(1)}s`}</td>
<td>${r.path ? `<audio controls preload="none" src="file://${esc(r.path)}"></audio>` : '<i>not rendered</i>'}</td>
<td><input class="t" value="${esc(r.t)}"></td><td><input class="note" placeholder="note"></td>
<td><button onclick="this.closest('tr').classList.toggle('nixed')">nix</button></td></tr>`,
    )
    .join('\n')
  const out = join(cacheDir, 'workbench.html')
  writeFileSync(
    out,
    `<!doctype html><meta charset="utf-8"><title>voice: ${esc(target)}</title>
<style>
body{font:14px system-ui;margin:2em}td{padding:4px 8px;border-bottom:1px solid #ddd;vertical-align:middle}
input.t{width:34em}input.note{width:14em}tr.nixed td{opacity:.35;text-decoration:line-through}
th{text-align:left;padding:18px 8px 6px;font-size:16px}#bar{position:sticky;top:0;background:#fff;padding:8px 0;z-index:1}textarea{width:100%;height:8em}
</style>
<h1>${esc(target)}</h1>
<div id="bar"><button onclick="copyFeedback()">Copy feedback</button> <span id="said"></span>
<textarea id="general" placeholder="general notes"></textarea></div>
<table>${body}</table>
<script>
function copyFeedback() {
  const out = []
  for (const tr of document.querySelectorAll('tr[data-id]')) {
    const { id, kind, t } = tr.dataset
    const now = tr.querySelector('.t').value.trim()
    const note = tr.querySelector('.note').value.trim()
    if (tr.classList.contains('nixed')) out.push('nix #' + id + ' [' + kind + '] ' + t)
    else if (now !== t) out.push('edit #' + id + ' [' + kind + '] ' + t + '\\n    -> ' + now)
    if (note) out.push('note #' + id + ' [' + kind + '] ' + t + '\\n    ' + note)
  }
  const general = document.getElementById('general').value.trim()
  if (general) out.push('general: ' + general)
  const text = out.join('\\n') || '(no changes)'
  const ta = document.createElement('textarea')
  ta.value = text
  document.body.append(ta)
  ta.select()
  document.execCommand('copy')
  ta.remove()
  navigator.clipboard?.writeText(text).catch(() => {})
  document.getElementById('said').textContent = 'copied ' + out.length + ' item(s)'
}
</script>`,
  )
  await import('node:child_process').then(({ spawn }) => spawn('open', [out]))
  console.log(`\nopened ${out}`)
}

if (listen) {
  for (const t of toPlay) {
    console.log(`▶ ${short(t)}`)
    await play(takePath(cacheDir, t, voice)).done
  }
}
