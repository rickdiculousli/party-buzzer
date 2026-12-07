import './scores-beat.css'
import { Fragment } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { HANDOVER, type ScoresCall, type ScoresRow, type ScoresStep, type ScoresWall } from '../shared/wall.ts'
import { few } from '../shared/recap.ts'
import { ordinal, rankClass } from './ui.ts'
import { Burst, CountUp, reduced, useFlip } from './fx.tsx'
import { play } from './sound.ts'
import { joinRate, shuffleCues } from './board-cues.ts'
import { BEAT, countInto, countOrder, countSlot, leaveDelay, moveMark, reached, rowLight, signed, slideMs } from './scores-beat.ts'

export function ScoresBeat({ scores, step, colorOf, sound, left, since = 0, still = false }: {
  scores: ScoresWall
  step: ScoresStep
  colorOf: (row: ScoresRow) => string
  sound: boolean
  left?: number
  since?: number
  still?: boolean
}) {
  const [late] = useState(since >= scores.lead ? since : 0)
  const [into] = useState(countInto(since, scores.lead))
  const rose = useRef(step === 'rows').current
  const lead = reduced() ? 0 : scores.lead
  const held = useHeld(rose && !still && lead > late)
  const risen = useAfter(lead - HANDOVER.drop - late, rose)
  const list = useRef<HTMLOListElement>(null)
  const loud = useRef(sound)
  loud.current = sound
  useFlip(list, (moves) => {
    if (!loud.current) return
    for (const hit of shuffleCues(moves)) play(hit.cue, hit)
  })
  const { call } = scores
  const climbed = reached(step, 'climb')
  const called = step === 'call'
  const watched = useRef(!climbed).current
  const heard = useRef(!called).current
  const swung = useAfter(still || !heard ? 0 : BEAT.swing, called)
  const hit = useRef(swung)
  const gainers = countOrder(scores.rows)
  const counted = useRef(false)
  useEffect(() => {
    if (step !== 'count' || counted.current || !loud.current) return
    counted.current = true
    const stops: (() => void)[] = []
    gainers.forEach((_, idx) => {
      const slot = countSlot(gainers.length, idx, into)
      if (slot.delay < -40) return
      stops.push(play('score-tick', { offsetMs: Math.max(0, slot.delay), rateScale: joinRate(Math.min(idx, 5)) }))
    })
    return () => { for (const stop of stops) stop() }
  }, [step])
  useEffect(() => {
    const was = hit.current
    hit.current = swung
    if (!swung || was || !loud.current) return
    if (call.kind === 'leader') play('leader')
    else if (call.kind === 'tie' && call.fresh) play('open')
    else if (call.kind === 'climb') play('climb', { rateScale: 1.122 })
  }, [swung])
  const leaving = useRef<number | undefined>(undefined)
  if (!called) leaving.current = undefined
  else if (leaving.current === undefined) leaving.current = left

  const rows = climbed ? [...scores.rows].sort((a, b) => b.after - a.after) : scores.rows
  const slides = watched && rows.some((r, i) => r !== scores.rows[i])
  const wide = rows.length > 6
  const per = wide ? Math.ceil(rows.length / 2) : rows.length
  const named = !called ? null : call.kind === 'climb' || call.kind === 'result' ? call.keys : null
  const crowned = called && (call.kind !== 'result' || swung)

  return (
    <div
      class={`beat is-${call.kind}${wide ? ' is-wide' : ''}`}
      data-review-id="board:beat"
      data-step={step}
      style={{ '--per': per }}
    >
      {held && !risen && <span class="beat__held" data-rig-target style={{ left: `${held.x}px`, top: `${held.y}px`, width: `${held.width}px`, height: `${held.height}px` }} />}
      <p class="beat__title">{scores.title}</p>
      <div class="beat__call" data-review-id="board:beat-call">
        {called && (
          <div class="beat__aim" data-rig-target>
            <Call call={call} rows={scores.rows} colorOf={colorOf} landed={!heard} hit={swung} />
          </div>
        )}
      </div>
      <ol class="beat__rows" ref={list} data-rig-target={!called && !climbed && scores.winners.length ? '' : undefined}>
        {rows.map((r, i) => {
          const leads = r.placeAfter === 1 && r.after > 0
          const lit = named ? named.includes(r.key) || (crowned && call.kind === 'result' && leads) : leads
          return (
            <BeatRow
              key={r.key}
              r={r}
              color={colorOf(r)}
              called={called}
              crowned={crowned}
              won={call.kind === 'result' && called && call.keys.includes(r.key)}
              lit={lit}
              quiet={called && !lit && !(leads && !crowned) && rows.some((x) => (named ? named.includes(x.key) : x.placeAfter === 1 && x.after > 0))}
              first={i === 0}
              winners={scores.winners}
              count={step === 'count' && r.gain !== 0 ? countSlot(gainers.length, gainers.indexOf(r), into) : null}
              climbed={climbed}
              slide={slideMs(rows.length, i)}
              slides={slides}
              joined={!watched}
              arrive={rose ? Math.max(0, lead + (i % per) * (reduced() ? 0 : BEAT.arrive) - late) : null}
              leave={called && leaving.current !== undefined ? leaveDelay(leaving.current, rows.length, i) : null}
            />
          )
        })}
      </ol>
    </div>
  )
}

function useHeld(on: boolean): DOMRect | null {
  const [box, setBox] = useState<DOMRect | null>(null)
  useEffect(() => {
    if (on) setBox(document.querySelector('[data-handover-held]')?.getBoundingClientRect() ?? null)
  }, [])
  return box
}

export function useAfter(ms: number, on: boolean, cut = true): boolean {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!on || done || ms <= 0) return
    const t = setTimeout(() => setDone(true), ms)
    return () => clearTimeout(t)
  }, [on])
  return on && (done || ms <= 0 || (cut && reduced()))
}

function BeatRow({ r, color, called, crowned, won, lit, quiet, first, winners, count, climbed, slide, slides, joined: late, arrive, leave }: {
  r: ScoresRow
  color: string
  called: boolean
  crowned: boolean
  won: boolean
  lit: boolean
  quiet: boolean
  first: boolean
  winners: string[]
  count: { delay: number; ms: number } | null
  climbed: boolean
  slide: number
  slides: boolean
  joined: boolean
  arrive: number | null
  leave: number | null
}) {
  const [risen, setRisen] = useState(false)
  const joined = useRef(late || (!!count && count.delay < 0)).current
  const rising = arrive !== null && !risen && !climbed
  const counting = useAfter(count?.delay ?? 0, !!count, false)
  const settled = useAfter((count?.delay ?? 0) + (count?.ms ?? 0), !!count, false)
  const landed = useAfter(slide, climbed && slides) || (climbed && !slides)
  const chip = (climbed && r.gain !== 0) || counting
  const place = (climbed ? r.placeAfter : r.placeBefore) ?? undefined
  const score = climbed ? r.after : r.before
  const top = place === 1 && score > 0
  const early = rowLight(r.key, top, first, winners, climbed)
  return (
    <li
      data-key={r.key}
      data-score={score}
      data-review-id={`board:beat:${r.key}`}
      data-rig-target={!called && early.aim ? '' : undefined}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget && e.animationName === 'fx-rise') setRisen(true) }}
      class={`row beat__row${(called ? lit : early.lit) || (counting && !settled) ? ' is-lit' : ''}${rising ? ' fx-rise' : ''}${leave !== null ? ' is-leaving' : ''}${quiet ? ' is-quiet' : ''}${won ? ' is-won' : ''}${chip && r.gain > 0 ? ' is-gain' : ''}${(called ? top && crowned : early.brass) ? ' is-top' : ''}`}
      style={{
        '--id': color,
        '--rank-slide-dur': `${slide}ms`,
        ...(rising && { animationDelay: `${arrive}ms` }),
        ...(leave !== null && { '--leave-at': `${leave}ms` }),
      }}
    >
      <span class={`beat__place ${rankClass({ place, score })}`}>{place ? ordinal(place) : ''}</span>
      <span class="beat__name">{r.name}</span>
      <span class="beat__gain">
        {chip && <span class={`beat__chip${joined ? '' : ' fx-pop'}${r.gain < 0 ? ' is-loss' : ''}${climbed || settled ? ' is-spent' : ''}`}>{signed(r.gain)}</span>}
      </span>
      <span class="beat__score readout">
        {count ? (counting ? <CountUp from={r.before} to={r.after} ms={count.ms} skip={Math.max(0, -count.delay)} /> : r.before) : score}
      </span>
      <span class="beat__move">
        {landed && r.moved !== 0 && <span class={`${joined ? '' : 'fx-pop'}${r.moved < 0 ? ' is-down' : ''}`}>{moveMark(r.moved)}</span>}
      </span>
    </li>
  )
}

function Names({ names, keys, rows, colorOf }: { names: string[]; keys: string[]; rows: ScoresRow[]; colorOf: (row: ScoresRow) => string }) {
  const shown = names.length > 3 ? names.slice(0, 2) : names
  const tint = (i: number) => {
    const row = rows.find((r) => r.key === keys[i])
    return row ? colorOf(row) : undefined
  }
  return (
    <>
      {shown.map((name, i) => (
        <Fragment key={keys[i]}>
          {i > 0 && <span class="beat__and">{i === shown.length - 1 && names.length <= 3 ? ' & ' : ', '}</span>}
          <span style={{ color: tint(i), '--fx-color': tint(i) }}>{name}</span>
        </Fragment>
      ))}
      {names.length > 3 && <span class="beat__and"> & {names.length - 2} more</span>}
    </>
  )
}

function Call({ call, rows, colorOf, landed, hit }: { call: ScoresCall; rows: ScoresRow[]; colorOf: (row: ScoresRow) => string; landed: boolean; hit: boolean }) {
  const rise = landed ? '' : ' fx-rise'
  if (call.kind === 'leader' || call.kind === 'tie') {
    const text = call.kind === 'leader' ? call.names[0]! : few(call.names)
    return (
      <div class="beat__crown">
        <p class={`beat__eyebrow${rise}`}>{call.kind === 'leader' ? 'New leader' : 'Tied at the top'}</p>
        <p key={hit ? 'hit' : 'wait'} class="board__hero board__hero--toned beat__hero" style={{ '--len': text.length, visibility: hit ? undefined : 'hidden' }}>
          <span class="board__hero-tone"><Names names={call.names} keys={call.keys} rows={rows} colorOf={colorOf} /></span>
          {call.kind === 'leader' && !landed && hit && <><Burst kind="confetti" count={13} from="left" angle={-160} spread={25} /><Burst kind="confetti" count={13} from="right" angle={-20} spread={25} /></>}
        </p>
      </div>
    )
  }
  if (call.kind === 'climb') {
    return <p class={`beat__line${rise}`} style={{ '--len': call.name.length + 14 }}><Names names={[call.name]} keys={call.keys} rows={rows} colorOf={colorOf} /> <span class="beat__and">climbs to {ordinal(call.to)}</span></p>
  }
  if (call.kind === 'state') return <p class={`beat__line${rise}`} style={{ '--len': call.text.length }}>{call.text}</p>
  return (
    <div class="beat__result">
      {call.winners.length > 0 && (
        <p class={`beat__line${rise}`} style={{ '--len': few(call.winners).length + 14 }}>
          <Names names={call.winners} keys={call.keys} rows={rows} colorOf={colorOf} /> won the match
        </p>
      )}
      <p class={`beat__sub${rise}`}>No score change</p>
    </div>
  )
}
