/// <reference types="vite/client" />
import { Fragment, render } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { createCoreCatalog } from '../audio/catalog.ts'
import { AudioProvider } from '../audio/context.tsx'
import { createAudioEngine, dispatchCueEvent } from '../audio/engine.ts'
import { bindActiveEngine } from '../audio/active.ts'
import { SCENARIOS, applyMotion, commitMotion, committedMotion, dialKey, type Dial } from './scenarios.tsx'

const LEAD_MS = 500
const num = (v: string) => parseFloat(v)

const engine = createAudioEngine(createCoreCatalog(), { surface: 'board', onCue: dispatchCueEvent })
bindActiveEngine(engine)

function readDefaults(dials: Dial[]): Record<string, string> {
  const root = getComputedStyle(document.documentElement)
  const out: Record<string, string> = {}
  for (const d of dials) if ('var' in d) out[dialKey(d)] = root.getPropertyValue(d.var).trim()
  return out
}

function readMotion(dials: Dial[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const d of dials) if ('motion' in d) out[d.motion] = String(committedMotion(d.motion))
  return out
}

const kept = (key: string) => {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

const keep = (key: string, value: string | null) => {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
  } catch {}
}

function Harness() {
  const [id, setId] = useState(() => SCENARIOS.find((s) => s.id === kept('anim:scenario'))?.id ?? SCENARIOS[0]!.id)
  const scenario = SCENARIOS.find((s) => s.id === id)!

  const [values, setValues] = useState<Record<string, string>>(() => readDefaults(scenario.dials))
  const [origin, setOrigin] = useState<Record<string, string>>(() => readDefaults(scenario.dials))
  const [motion, setMotion] = useState<Record<string, string>>(() => readMotion(scenario.dials))
  const [motionOrigin, setMotionOrigin] = useState<Record<string, string>>(() => readMotion(scenario.dials))
  applyMotion(motion)

  const [lead, setLead] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [looping, setLooping] = useState(false)
  const [every, setEvery] = useState(2000)
  const [saved, setSaved] = useState(() => kept('anim:saved') ?? '')
  useEffect(() => keep('anim:scenario', id), [id])
  useEffect(() => {
    keep('anim:saved', null)
    if (saved) setTimeout(() => setSaved(''), 4000)
  }, [])
  const [muted, setMuted] = useState(false)
  const [follow, setFollow] = useState(true)
  const stage = useRef<HTMLDivElement>(null)

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const trigger = () => {
    clearTimeout(timer.current)
    setLead(true)
    timer.current = setTimeout(() => setLead(false), LEAD_MS)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    const fresh = readDefaults(scenario.dials)
    setValues(fresh)
    setOrigin(fresh)
    const freshMotion = readMotion(scenario.dials)
    setMotion(freshMotion)
    setMotionOrigin(freshMotion)
    trigger()
  }, [id])

  useEffect(() => {
    if (!looping) return
    const t = setInterval(trigger, Math.max(LEAD_MS + 300, every))
    return () => clearInterval(t)
  }, [looping, every])

  const handled = useRef(new WeakSet<Animation>())

  useLayoutEffect(() => {
    if (!stage.current) return
    for (const a of stage.current.getAnimations({ subtree: true })) {
      if (handled.current.has(a)) {
        a.playbackRate = speed
        continue
      }
      handled.current.add(a)

      const el = a.effect && 'target' in a.effect ? (a.effect.target as Element | null) : null
      if (!el || !(el.matches(scenario.subject) || el.closest(scenario.subject))) {
        a.cancel()
        continue
      }
      a.currentTime = 0
      a.playbackRate = speed
    }
  }, [lead, speed, id])

  useEffect(() => {
    if (lead || muted || !scenario.sound) return
    for (const cue of [scenario.sound].flat()) {
      engine.play(cue, { rateScale: follow ? speed : 1 })
    }
  }, [lead])

  useEffect(() => {
    if (!muted) engine.prefetch()
  }, [muted])

  const css =
    ':root {\n' +
    Object.entries(values)
      .map(([k, v]) => `  ${k}: ${v};`)
      .join('\n') +
    '\n}'

  const cssDirty = scenario.dials.some((d) => 'var' in d && values[dialKey(d)] !== origin[dialKey(d)])
  const movedMotion = Object.fromEntries(Object.entries(motion).filter(([k, v]) => v !== motionOrigin[k]))
  const dirty = cssDirty || Object.keys(movedMotion).length > 0

  const save = async () => {
    setSaved('saving')
    try {
      const res = await fetch('/__anim/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ css: values, motion: movedMotion }),
      })
      const body = await res.json()
      if (res.ok) {
        setOrigin({ ...values })
        setMotionOrigin({ ...motion })
        commitMotion(movedMotion)
      }
      const message = res.ok
        ? `wrote ${body.written} ${body.written === 1 ? 'value' : 'values'} to style.css` +
          (body.motion ? ` and ${body.motion} ${body.motion === 1 ? 'number' : 'numbers'} to toss.ts` : '')
        : `failed: ${body.error}`
      setSaved(message)
      if (res.ok && body.motion) keep('anim:saved', message)
    } catch (err) {
      setSaved(`failed: ${(err as Error).message}`)
    }
    setTimeout(() => setSaved(''), 4000)
  }

  return (
    <main class="harness">
      <aside class="harness__panel">
        <h1 class="harness__title">Motion</h1>

        <div class="harness__scenarios">
          {SCENARIOS.map((s, i) => (
            <Fragment key={s.id}>
              {s.family && s.family !== SCENARIOS[i - 1]?.family && <p class="eyebrow">{s.family}</p>}
              <button class={s.id === id ? 'btn btn--primary' : 'btn'} onClick={() => setId(s.id)}>
                {s.label}
              </button>
            </Fragment>
          ))}
        </div>

        <p class="eyebrow">Trigger</p>
        <div class="harness__row">
          <button
            class="btn btn--go"
            onClick={() => {
              engine.unlock()
              trigger()
            }}
          >
            Retrigger
          </button>
          <label class="harness__check">
            <input
              type="checkbox"
              checked={looping}
              onChange={(e) => setLooping((e.target as HTMLInputElement).checked)}
            />
            Loop
          </label>
          <input
            class="input input--num"
            type="number"
            step={100}
            min={200}
            value={every}
            onInput={(e) => setEvery(num((e.target as HTMLInputElement).value))}
          />
          <span class="harness__unit">ms</span>
        </div>

        {scenario.sound && (
          <div class="harness__row">
            <label class="harness__check">
              <input
                type="checkbox"
                checked={!muted}
                onChange={(e) => setMuted(!(e.target as HTMLInputElement).checked)}
              />
              Sound
            </label>
            <label class="harness__check">
              <input
                type="checkbox"
                checked={follow}
                disabled={muted}
                onChange={(e) => setFollow((e.target as HTMLInputElement).checked)}
              />
              Follow speed
            </label>
          </div>
        )}

        <div class="harness__dial">
          <label>
            Speed
            <span class="readout harness__value">{speed}×</span>
          </label>
          <input
            type="range"
            min={0.05}
            max={2}
            step={0.05}
            value={speed}
            onInput={(e) => setSpeed(num((e.target as HTMLInputElement).value))}
          />
        </div>

        <p class="eyebrow">{scenario.label}</p>
        {scenario.dials.map((d) => {
          const k = dialKey(d)
          const was = 'motion' in d ? motionOrigin[k] ?? '' : origin[k] ?? ''
          const now = 'motion' in d ? motion[k] ?? '' : values[k] ?? ''
          const moved = now !== was
          const back = () =>
            'motion' in d
              ? setMotion((v) => ({ ...v, [k]: was }))
              : setValues((v) => ({ ...v, [k]: was }))

          if ('text' in d) {
            return (
              <div class="harness__dial" key={k}>
                <label>
                  {d.label}
                  {moved && (
                    <button class="harness__origin-btn" onClick={back} title={was}>
                      reset
                    </button>
                  )}
                </label>
                <input
                  class="input"
                  value={now}
                  onInput={(e) =>
                    setValues((v) => ({ ...v, [k]: (e.target as HTMLInputElement).value }))
                  }
                />
                {moved && <span class="harness__was">was {was}</span>}
              </div>
            )
          }

          const at = was === '' ? 0 : (num(was) - d.min) / (d.max - d.min)

          return (
            <div class="harness__dial" key={k}>
              <label>
                {d.label}
                <span class={moved ? 'readout harness__value is-moved' : 'readout harness__value'}>
                  {num(now)}
                  {d.unit}
                </span>
              </label>
              <div class="harness__track">
                <input
                  type="range"
                  min={d.min}
                  max={d.max}
                  step={d.step}
                  value={num(now)}
                  onInput={(e) => {
                    const raw = (e.target as HTMLInputElement).value
                    if ('motion' in d) setMotion((v) => ({ ...v, [k]: raw }))
                    else setValues((v) => ({ ...v, [k]: `${raw}${d.unit}` }))
                  }}
                />
                <span
                  class="harness__origin"
                  style={{ left: `calc(0.5rem + ${at} * (100% - 1rem))` }}
                  aria-hidden="true"
                />
              </div>
              {moved && (
                <button class="harness__was" onClick={back}>
                  was {num(was)}
                  {d.unit} — reset
                </button>
              )}
            </div>
          )
        })}

        <p class="eyebrow">Write back</p>
        <p class="harness__hint">
          {dirty
            ? 'Writes the moved dials into the anim:tunables block in style.css and each moved motion number into its own line in toss.ts.'
            : 'Nothing has moved yet. Drag a dial and this writes it back to the file it came from.'}
        </p>
        <div class="harness__row">
          <button class="btn btn--primary" disabled={!dirty} onClick={save}>
            Save
          </button>
          <button
            class="btn btn--ghost"
            disabled={!dirty}
            onClick={() => {
              setValues({ ...origin })
              setMotion({ ...motionOrigin })
              trigger()
            }}
          >
            Reset all
          </button>
        </div>
        {saved && <p class="harness__saved">{saved}</p>}
        <p class="harness__hint">The style.css half, as it will be written:</p>
        <pre class="harness__css">{css}</pre>
      </aside>

      <div class="harness__stage" style={values}>
        <p class="harness__note">{scenario.note}</p>
        <div class="harness__preview" key={id} ref={stage}>
          {scenario.render(lead)}
        </div>
      </div>
    </main>
  )
}

render(
  <AudioProvider engine={engine}>
    <Harness />
  </AudioProvider>,
  document.getElementById('app')!,
)

import.meta.hot?.on('vite:ws:disconnect', () => {
  fetch(location.href, { method: 'HEAD' }).catch(() => window.close())
})
