import './scores-beat.css'
import { Fragment } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { ScoresCall, ScoresRow, ScoresStep, ScoresWall } from '../shared/wall.ts'
import { few } from '../shared/recap.ts'
import { ordinal, rankClass } from './ui.ts'
import { Burst, CountUp, reduced, useFlip } from './fx.tsx'
import { play } from './sound.ts'
import { BEAT, countSlot, leaveDelay, moveMark, reached, signed, slideMs } from './scores-beat.ts'

export function ScoresBeat({ scores, step, colorOf, sound, left }: {
  scores: ScoresWall
  step: ScoresStep
  colorOf: (row: ScoresRow) => string
  sound: boolean
  left?: number
}) {
  const list = useRef<HTMLOListElement>(null)
  const loud = useRef(sound)
  loud.current = sound
  useFlip(list, () => { if (loud.current) play('climb') })
  const { call } = scores
  const seen = useRef(step)
  useEffect(() => {
    const was = seen.current
    seen.current = step
    if (step !== 'call' || was === 'call' || !loud.current) return
    if (call.kind === 'leader' || (call.kind === 'tie' && call.fresh)) play('leader')
  }, [step])

  const counted = reached(step, 'count')
  const climbed = reached(step, 'climb')
  const called = step === 'call'
  const paid = scores.rows.some((r) => r.gain !== 0)
  const gainers = scores.rows.filter((r) => r.gain !== 0)
  const rows = climbed ? [...scores.rows].sort((a, b) => b.after - a.after) : scores.rows
  const wide = rows.length > 6
  const per = wide ? Math.ceil(rows.length / 2) : rows.length
  const named = !called ? null : call.kind === 'climb' ? [call.name] : call.kind === 'result' ? call.winners : null

  return (
    <div
      class={`beat is-${call.kind}${wide ? ' is-wide' : ''}`}
      data-review-id="board:beat"
      data-step={step}
      style={{ '--per': per }}
    >
      <p class="beat__title">{scores.title}</p>
      <div class="beat__call" data-review-id="board:beat-call">
        {called && <Call call={call} rows={scores.rows} colorOf={colorOf} />}
      </div>
      <ol class="beat__rows" ref={list}>
        {rows.map((r, i) => {
          const place = (climbed ? r.placeAfter : r.placeBefore) ?? undefined
          const score = climbed ? r.after : r.before
          const top = place === 1 && score > 0
          const lit = named ? named.includes(r.name) : top
          const quiet = called ? rows.some((x) => (named ? named.includes(x.name) : x.placeAfter === 1 && x.after > 0)) && !lit : counted && paid && r.gain === 0 && i > 0
          return (
            <BeatRow
              key={r.key}
              r={r}
              color={colorOf(r)}
              place={place}
              score={score}
              top={top}
              quiet={quiet}
              lit={called ? lit : i === 0}
              aim={!called && i === 0}
              count={step === 'count' && r.gain !== 0 ? countSlot(gainers.length, gainers.indexOf(r)) : null}
              shown={climbed && r.gain !== 0}
              climbed={climbed}
              slide={slideMs(rows.length, i)}
              arrive={step === 'rows' ? (i % per) * BEAT.arrive : null}
              leave={called && left !== undefined ? leaveDelay(left, per, i) : null}
            />
          )
        })}
      </ol>
    </div>
  )
}

export function useAfter(ms: number, on: boolean): boolean {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!on || done || ms <= 0) return
    const t = setTimeout(() => setDone(true), ms)
    return () => clearTimeout(t)
  }, [on])
  return on && (done || ms <= 0 || reduced())
}

function BeatRow({ r, color, place, score, top, quiet, lit, aim, count, shown, climbed, slide, arrive, leave }: {
  r: ScoresRow
  color: string
  place?: number
  score: number
  top: boolean
  quiet: boolean
  lit: boolean
  aim: boolean
  count: { delay: number; ms: number } | null
  shown: boolean
  climbed: boolean
  slide: number
  arrive: number | null
  leave: number | null
}) {
  const counting = useAfter(count?.delay ?? 0, !!count)
  const settled = useAfter((count?.delay ?? 0) + (count?.ms ?? 0), !!count)
  const chip = shown || counting
  return (
    <li
      data-key={r.key}
      data-score={score}
      data-review-id={`board:beat:${r.key}`}
      data-rig-target={aim ? '' : undefined}
      class={`row beat__row${lit || (counting && !settled) ? ' is-lit' : ''}${arrive !== null ? ' fx-rise' : ''}${leave !== null ? ' is-leaving' : ''}${quiet ? ' is-quiet' : ''}${chip && r.gain > 0 ? ' is-gain' : ''}${top ? ' is-top' : ''}`}
      style={{
        '--id': color,
        '--rank-slide-dur': `${slide}ms`,
        ...(arrive !== null && { animationDelay: `${arrive}ms` }),
        ...(leave !== null && { '--leave-at': `${leave}ms` }),
      }}
    >
      <span class={`beat__place ${rankClass({ place, score })}`}>{place ? ordinal(place) : ''}</span>
      <span class="beat__name">{r.name}</span>
      <span class="beat__gain">
        {chip && <span class={`beat__chip fx-pop${r.gain < 0 ? ' is-loss' : ''}`}>{signed(r.gain)}</span>}
      </span>
      <span class="beat__score readout">
        {count ? (counting ? <CountUp from={r.before} to={r.after} ms={count.ms} /> : r.before) : score}
      </span>
      <span class="beat__move">
        {climbed && r.moved !== 0 && <span class={`fx-pop${r.moved < 0 ? ' is-down' : ''}`}>{moveMark(r.moved)}</span>}
      </span>
    </li>
  )
}

function Names({ names, rows, colorOf }: { names: string[]; rows: ScoresRow[]; colorOf: (row: ScoresRow) => string }) {
  const shown = names.length > 3 ? names.slice(0, 2) : names
  const tint = (name: string) => {
    const row = rows.find((r) => r.name === name)
    return row ? colorOf(row) : undefined
  }
  return (
    <>
      {shown.map((name, i) => (
        <Fragment key={name}>
          {i > 0 && <span class="beat__and">{i === shown.length - 1 && names.length <= 3 ? ' & ' : ', '}</span>}
          <span style={{ color: tint(name), '--fx-color': tint(name) }}>{name}</span>
        </Fragment>
      ))}
      {names.length > 3 && <span class="beat__and"> & {names.length - 2} more</span>}
    </>
  )
}

function Call({ call, rows, colorOf }: { call: ScoresCall; rows: ScoresRow[]; colorOf: (row: ScoresRow) => string }) {
  if (call.kind === 'leader' || call.kind === 'tie') {
    const text = call.kind === 'leader' ? call.names[0]! : few(call.names)
    return (
      <div class="beat__crown" data-rig-target>
        <p class="beat__eyebrow fx-rise">{call.kind === 'leader' ? 'New leader' : 'Tied at the top'}</p>
        <p class="board__hero board__hero--toned beat__hero" style={{ '--len': text.length }}>
          <span class="board__hero-tone"><Names names={call.names} rows={rows} colorOf={colorOf} /></span>
          {call.kind === 'leader' && <Burst kind="confetti" count={26} from="top" />}
        </p>
      </div>
    )
  }
  if (call.kind === 'climb') {
    return <p class="beat__line fx-rise" data-rig-target><Names names={[call.name]} rows={rows} colorOf={colorOf} /> climbs to {ordinal(call.to)}</p>
  }
  if (call.kind === 'state') return <p class="beat__line fx-rise" data-rig-target>{call.text}</p>
  return (
    <div class="beat__result" data-rig-target>
      {call.winners.length > 0 && (
        <p class="beat__line fx-rise">
          <Names names={call.winners} rows={rows} colorOf={colorOf} /> {call.winners.length === 1 ? 'wins' : 'win'} the match
        </p>
      )}
      <p class="beat__sub fx-rise">Standings unchanged</p>
    </div>
  )
}
