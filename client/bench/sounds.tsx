import { useEffect, useRef, useState } from 'preact/hooks'
import type { ToneSet, TuneSet } from '../../tools/qa/tones/set.ts'
import { CHARTS, isLoops, type Chart } from '../band/charts.ts'
import { HEARD_ON, RECIPES, filesOf, span } from '../cues.ts'
import { bedIntensity, playRecipe, primed, setSurfaceGain, startBed, stopBed, unlock } from '../sound.ts'
import type { Recipe } from '../synth.ts'
import { GROUPS, indexOf, type Line } from './heard.ts'
import { isTune, type Shaping } from './shaper.tsx'

const LINES = indexOf(RECIPES as Record<string, Recipe>)
const WORDS = { beds: 'Beds', board: 'Board', phone: 'Phone', sketch: 'Sketch', poker: 'Poker' }

const chartIn = (r: Recipe) => r.flatMap((l) => (typeof l.source === 'object' ? [l.source.file] : [])).map((f) => f.match(/^\/sounds\/band\/(.+)\.wav$/)?.[1]).find((c) => !!c && !isLoops((CHARTS as Record<string, Chart>)[c]))

function setsOf(line: Line, sets: Shaping[]): Shaping[] {
  if (line.group === 'beds') return sets.filter((s) => (isTune(s) ? s.tune : (s as ToneSet).bed) === line.names[0])
  const byCue = sets.filter((s) => isTune(s) && !!s.cues?.some((c) => line.names.includes(c)))
  const chart = line.recipe && chartIn(line.recipe)
  return byCue.length ? byCue : chart ? sets.filter((s) => isTune(s) && s.tune === chart) : []
}

const unkept = (s: Shaping) => isTune(s) && (!!(s as TuneSet).volume || (s as TuneSet).parts.some((p) => {
  const r = p.rows.find((x) => x.key === p.current) ?? p.rows[0], v = (r?.versions as { id: string }[] | undefined)?.find((x) => x.id === r.current) ?? r?.versions[0]
  return !!p.kept && !!r && !!v && (p.kept.row !== r.key || p.kept.version !== v.id || p.kept.volume !== (p.volume ?? 0))
}))
const working = (s: Shaping) => (isTune(s) && !!s.keeping) || s.parts.some((p: { adding?: unknown; rows: { pending?: unknown }[] }) => !!p.adding || p.rows.some((r) => !!r.pending))

export function SoundIndex({ sets, id, onChoose }: { sets: Shaping[]; id: string; onChoose: (id: string, cue?: string) => void }) {
  const [open, setOpen] = useState(false)
  const [sounding, setSounding] = useState('')
  const timer = useRef(0)
  const here = sets.find((s) => s.id === id)
  const name = here ? (isTune(here) ? here.name : here.id) : 'choose a sound'
  useEffect(() => {
    if (!open) return
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [open])
  useEffect(() => () => { clearTimeout(timer.current); stopBed() }, [])

  const hear = async (line: Line) => {
    const key = line.names[0]
    clearTimeout(timer.current)
    stopBed()
    if (sounding === key) return setSounding('')
    unlock()
    setSounding(key)
    if (!line.recipe) { startBed(key as 'groove' | 'tension'); bedIntensity(1, 0); return }
    await primed(filesOf(line.recipe))
    setSurfaceGain(HEARD_ON[key] === 'phone' ? 0.5 : 1)
    playRecipe(line.recipe)
    setSurfaceGain(1)
    timer.current = window.setTimeout(() => setSounding((s) => (s === key ? '' : s)), span(line.recipe))
  }

  return (
    <span class="index">
      <button type="button" class="btn btn--ghost index__toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{name}<span class="index__caret" aria-hidden="true">▾</span></button>
      {open && (
        <div class="index__panel" role="dialog" aria-label="every sound in the game">
          {GROUPS.map((g) => (
            <section key={g} class="index__group" aria-label={WORDS[g]}>
              <h2 class="index__head">{WORDS[g]}</h2>
              <ul class="index__lines">
                {LINES.filter((l) => l.group === g).map((line) => {
                  const shaped = setsOf(line, sets), on = sounding === line.names[0]
                  return (
                    <li key={line.names[0]} class={`index__line${shaped.some((s) => s.id === id) ? ' is-here' : ''}`}>
                      <button type="button" class={`index__play${on ? ' is-on' : ''}`} aria-pressed={on} aria-label={`${on ? 'stop' : 'play'} ${line.names.join(' and ')} as the game does`} onClick={() => void hear(line)}>{on ? '■' : '▶'}</button>
                      <span class="index__names">{line.names.join(' · ')}</span>
                      <span class="index__when">{line.when}</span>
                      <span class="index__marks">
                        {shaped.some(unkept) && <span class="chip chip--armed">not kept</span>}
                        {shaped.some(working) && <span class="chip">shaper working</span>}
                        {shaped.map((s) => <button key={s.id} type="button" class="btn btn--ghost index__open" onClick={() => { setOpen(false); onChoose(s.id, line.names[0]) }}>{shaped.length > 1 ? (isTune(s) ? s.name : s.id) : 'Shape'}</button>)}
                        {!shaped.length && <span class="index__how">no set yet</span>}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </span>
  )
}
