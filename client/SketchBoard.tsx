import type { ComponentChildren } from 'preact'
import type { MinigameBoardProps } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { Blanks, SketchChat, SketchClock, SketchGot, SketchInk, SketchPoints, SketchStandings, useSketchCues, useSketchStrokes, type SketchRow } from './SketchParts.tsx'
import { SKETCH_RULES, inkShift, justPicked, leadChange, leaders, revealBeat, revealTone, secondsLeft, turnBefore, winLine } from './sketch.ts'
import { play } from './sound.ts'
import { joinRate, runGain, shuffleCues } from './board-cues.ts'
import { JoinCode } from './JoinCode.tsx'
import { colorForPlayer, playerName, setlistPosition, standings } from './ui.ts'

function Wall({ chips, mood, left, tint, head, easel, chat, call, join, children }: {
  chips: string[]
  mood: string
  left?: number
  tint?: string
  head?: ComponentChildren
  easel: ComponentChildren
  chat?: ComponentChildren
  call?: ComponentChildren
  join: boolean
  children: ComponentChildren
}) {
  return <main class="board sketch-turn">
    <section class="board__wall sketch-wall">
      <header class="sketch-top">{chips.map((chip) => <span class="chip">{chip}</span>)}</header>
      <div class="sketch-stage">
        <div class={`sketch-frame ${mood}`} data-left={left}>
          <div class="sketch-head">{head}</div>
          <div class="sketch-easel" data-review-id="sketch:easel" style={tint ? { '--id': tint } : undefined}>{easel}</div>
          <div class="sketch-column">
            {children}
            {chat}
            {join && <JoinCode small />}
          </div>
        </div>
      </div>
      {call}
    </section>
  </main>
}

function WinName({ rows }: { rows: SketchRow[] }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const lines = rows.map((r, i) => ({ key: r.key, text: i === 1 && rows.length === 2 ? `& ${r.label}` : r.label }))
  const names = lines.map((l) => l.text).join('\n')
  useLayoutEffect(() => {
    const centre = () => {
      const ctx = document.createElement('canvas').getContext('2d')
      if (!ctx || !ref.current) return
      for (const span of ref.current.children as HTMLCollectionOf<HTMLElement>) {
        const css = getComputedStyle(span)
        const size = parseFloat(css.fontSize)
        ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
        ctx.letterSpacing = css.letterSpacing
        const text = css.textTransform === 'uppercase' ? (span.textContent ?? '').toUpperCase() : span.textContent ?? ''
        const m = ctx.measureText(text)
        span.style.setProperty('--ink-x', `${inkShift({ left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, width: m.width }, size, (parseFloat(css.letterSpacing) || 0) / size)}em`)
      }
    }
    centre()
    document.fonts.ready.then(centre)
  }, [names])
  return <p ref={ref} class="board__hero is-awarded sketch-win__name" style={{ '--chars': Math.max(...lines.map((l) => [...l.text].length)), '--lines': lines.length }}>
    {lines.map((l) => <span key={l.key}>{l.text}</span>)}
  </p>
}

export function SketchBoard({ state, frame, join }: MinigameBoardProps) {
  const session = state.minigame!
  const sketch = matchFrame(frame, 'sketch', 'board', session.matchId)
  const strokes = useSketchStrokes(sketch)
  useSketchCues(sketch, 'board')
  const nameOf = (id: string) => playerName(state, id)
  const colorOf = (id: string) => colorForPlayer(state, id)
  const rowsOf = (scores: Record<string, number>): SketchRow[] => Object.entries(scores)
    .map(([id, score]) => ({ key: id, label: nameOf(id), color: colorOf(id), score }))
    .sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1))
  const place = setlistPosition(state) ?? 'Sketch'
  const seen = useRef({ turn: '', seq: 0 })
  const drawn = useRef({ turn: '', seq: 0 })
  const countSound = useRef<string | null>(null)
  const countTurnKey = sketch?.step === 'reveal'
    && revealBeat(sketch.endsAt, sketch.serverTime) === 'count'
    ? `${sketch.matchId}:${sketch.turn}` : ''
  useEffect(() => {
    const was = countSound.current
    countSound.current = countTurnKey
    if (was === null || !countTurnKey || countTurnKey === was || !sketch) return
    const before = turnBefore(sketch)
    const gained = Object.entries(sketch.scores).filter(([k, v]) => v > (before[k] ?? 0)).length
    if (!gained) return
    const stops: (() => void)[] = []
    const pips = Math.min(gained, 3)
    for (let i = 0; i < pips; i++) stops.push(play('score-tick', { offsetMs: i * 110, rateScale: joinRate(i), gain: runGain('score-tick', pips) }))
    const lead = leadChange(before, sketch.scores).length > 0
    const beforeOrder = rowsOf(before).map((r) => r.key)
    const afterOrder = rowsOf(sketch.scores).map((r) => r.key)
    const moved = afterOrder.reduce((sum, k, i) => {
      const was = beforeOrder.indexOf(k)
      return sum + (was > i ? was - i : 0)
    }, 0)
    if (moved > 0) for (const hit of shuffleCues(moved, pips * 110 + 60)) stops.push(play(hit.cue, hit))
    else if (lead) stops.push(play('climb', { offsetMs: pips * 110 + 90, rateScale: 1.122 }))
    return () => { for (const stop of stops) stop() }
  }, [countTurnKey])

  const totals = session.phase === 'results' ? Object.fromEntries((session.results ?? []).map((r) => [r.playerId, r.points]))
    : sketch?.step === 'over' ? sketch.scores : null
  if (totals) {
    const stamp = winLine(Object.values(totals))
    const top = leaders(totals)
    const winners = rowsOf(totals).filter((r) => top.includes(r.key))
    return <Wall chips={[place]} mood="is-win" join={join} easel={<><SketchInk strokes={[]} live={null} /></>} call={<div class="sketch-win"><div class="sketch-win__call" data-handover-headline>
      {stamp
        ? <WinName key="winner" rows={winners} />
        : <p class="board__idle">Match over</p>}
      {stamp && <p class="board__award">{stamp}</p>}
    </div></div>}>
      <SketchPoints rows={rowsOf(totals)} lit={[]} />
    </Wall>
  }

  if (session.phase === 'ready' || !sketch || !strokes) return <main class="board">
    <section class="board__wall">
      <div class="board__status"><span class="chip">{place}</span></div>
      <div class="board__above" />
      <div class="board__mid">
        <div class="board__next">
          <p class="board__next-label">{session.phase === 'ready' ? 'Next up' : 'Starting'}</p>
          <p class="board__next-value">Sketch</p>
        </div>
      </div>
      <div class="board__below"><p class="sketch-rules">{SKETCH_RULES}</p></div>
    </section>
    <SketchStandings rows={standings(state)} join={join} />
  </main>

  const turnKey = `${sketch.matchId}:${sketch.turn}`
  const choosing = sketch.step === 'choosing'
  const drawing = sketch.step === 'drawing'
  const beat = sketch.step === 'reveal' ? revealBeat(sketch.endsAt, sketch.serverTime) : null
  const drawMs = (session.options.drawSec ?? 80) * 1000
  const tally = choosing || (drawing && justPicked(sketch.endsAt, sketch.serverTime, drawMs)) || beat === 'before' || beat === 'count'
  const lit = beat === 'count' ? leadChange(turnBefore(sketch), sketch.scores) : []
  const drawerName = nameOf(sketch.drawer)
  const drawer = <span class="sketch-name" style={{ '--id': colorOf(sketch.drawer) }}>{drawerName}</span>
  const guessers = Object.keys(sketch.scores).filter((id) => id !== sketch.drawer)
  const tone = revealTone(sketch)
  const newest = Math.max(0, ...sketch.correct.map((c) => c.seq))
  if (seen.current.turn !== turnKey) seen.current = { turn: turnKey, seq: newest }
  if (drawing) drawn.current = { turn: turnKey, seq: newest }
  const late = !!sketch.word && drawn.current.turn === turnKey && newest > drawn.current.seq
  const resting = drawing && sketch.endsAt - sketch.serverTime > drawMs / 3
  const signed = sketch.inked
  const mood = sketch.word ? `is-${tone}${late ? ' is-late' : ''}${tally ? ' is-counted' : ''}` : choosing ? 'is-idle' : resting ? 'is-rest' : ''

  return <Wall
    chips={[place, `Turn ${sketch.turn + 1}/${sketch.turns}`]}
    mood={mood}
    left={drawing ? Math.min(secondsLeft(sketch.endsAt, sketch.serverTime), 6) : undefined}
    tint={colorOf(sketch.drawer)}
    join={join}
    chat={!tally && <SketchChat turn={turnKey} misses={sketch.misses} nameOf={nameOf} colorOf={colorOf} />}
    head={<>
      {(drawing || (sketch.word && signed && tone !== 'pass')) && <p class={signed ? 'sketch-who' : 'sketch-who is-gone'} aria-hidden={!signed}>{drawer} {sketch.word ? 'drew' : 'draws'}</p>}
      {drawing && <Blanks text={sketch.blanks} />}
      {choosing && <p class="sketch-wait">Choosing a word <span class="sketch-wait__n readout" data-review-id="sketch:clock">{secondsLeft(sketch.endsAt, sketch.serverTime)}</span></p>}
      {drawing && <SketchClock endsAt={sketch.endsAt} serverTime={sketch.serverTime} live />}
    </>}
    easel={<>
      <SketchInk strokes={strokes} live={sketch.live} />
      {(choosing || drawing) && <p key={turnKey} class={signed ? 'sketch-easel__who sketch-name is-gone' : 'sketch-easel__who sketch-name'} style={{ '--chars': [...drawerName].length }} aria-hidden={signed}>
        <span class="sketch-easel__name fx-rise">{drawerName}</span>
      </p>}
      {drawing && newest > seen.current.seq && <span key={newest} class="sketch-easel__pulse fx-fade fx-fade--out" aria-hidden="true" />}
      {sketch.word && <div key={`reveal:${turnKey}`} class="sketch-call">
        {tone === 'won' && <p class="board__award">{sketch.correct.length} got it</p>}
        {tone === 'none' && <p class="board__award is-neg">Time’s up</p>}
        {tone === 'pass' && <p class="sketch-call__line">{drawer} passed</p>}
        <p class={tone === 'won' ? 'board__hero is-awarded sketch-call__word' : 'board__hero board__hero--toned sketch-call__word'} style={{ '--chars': [...sketch.word].length }}>{sketch.word}</p>
      </div>}
    </>}
  >
    {tally
      ? <SketchPoints rows={rowsOf(beat === 'before' ? turnBefore(sketch) : sketch.scores)} lit={lit} />
      : <SketchGot
        correct={sketch.correct}
        guessers={guessers}
        nameOf={nameOf}
        colorOf={colorOf}
        payout={sketch.word ? { drawer: sketch.drawer, points: sketch.drawerPoints, end: sketch.end } : undefined}
      />}
  </Wall>
}
