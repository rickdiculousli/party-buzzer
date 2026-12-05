import type { MinigameBoardProps } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Blanks, SketchChat, SketchClock, SketchGot, SketchInk, SketchRail, SketchStandings, useSketchCues, useSketchStrokes, type SketchRow } from './SketchParts.tsx'
import { COUNT_AFTER_MS, SKETCH_RULES, holdScores, revealTone, secondsLeft, type TurnScores } from './sketch.ts'
import { JoinCode } from './JoinCode.tsx'
import { colorForPlayer, playerName, setlistPosition, standings } from './ui.ts'

export function SketchBoard({ state, frame, now, join }: MinigameBoardProps) {
  const session = state.minigame!
  const sketch = matchFrame(frame, 'sketch', 'board', session.matchId)
  const strokes = useSketchStrokes(sketch)
  useSketchCues(sketch, 'board')
  const nameOf = (id: string) => playerName(state, id)
  const rowOf = (id: string, score: number): SketchRow => ({ key: id, label: nameOf(id), color: colorForPlayer(state, id), score })
  const place = setlistPosition(state) ?? 'Sketch'
  const seen = useRef({ turn: '', seq: 0 })
  const drawn = useRef({ turn: '', seq: 0 })
  const held = useRef<TurnScores>({ turn: '', start: {}, before: null })
  const [counted, setCounted] = useState('')
  const turnKey = sketch ? `${sketch.matchId}:${sketch.turn}` : ''
  const choosing = sketch?.step === 'choosing'
  if (sketch && session.phase === 'playing') held.current = holdScores(held.current, turnKey, sketch.scores)
  const holding = choosing && !!held.current.before && counted !== turnKey
  useEffect(() => {
    if (!holding) return
    const timer = setTimeout(() => setCounted(turnKey), COUNT_AFTER_MS)
    return () => clearTimeout(timer)
  }, [holding, turnKey])

  if (session.phase === 'results') {
    const results = session.results ?? []
    const top = results.filter((r) => r.points === results[0]?.points)
    return <main class="board">
      <section class="board__wall sketch-results">
        <div class="board__status"><span class="chip">{place}</span></div>
        <div class="board__above" />
        <div class="board__mid">
          {top.length
            ? <p key="winner" class="board__hero fx-anchor is-awarded">{top.map((r) => nameOf(r.playerId)).join(' & ')}</p>
            : <p class="board__idle">Match over</p>}
        </div>
        <div class="board__below">
          {!!top.length && <p class="board__answer">{top.length > 1 ? 'Share the win' : 'Wins Sketch'} with {top[0].points}</p>}
        </div>
      </section>
      <SketchStandings title="Sketch points" rows={results.map((r) => rowOf(r.playerId, r.points))} join={join} />
    </main>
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
    <SketchStandings title="Standings" rows={standings(state)} join={join} />
  </main>

  const rows = Object.entries(holding ? { ...sketch.scores, ...held.current.before } : sketch.scores)
    .map(([id, score]) => rowOf(id, score))
    .sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1))
  const drawer = <span class="sketch-name" style={{ '--id': colorForPlayer(state, sketch.drawer) }}>{nameOf(sketch.drawer)}</span>
  const guessers = Object.keys(sketch.scores).filter((id) => id !== sketch.drawer)
  const tone = revealTone(sketch)
  const newest = Math.max(0, ...sketch.correct.map((c) => c.seq))
  if (seen.current.turn !== turnKey) seen.current = { turn: turnKey, seq: newest }
  if (sketch.step === 'drawing') drawn.current = { turn: turnKey, seq: newest }
  const late = !!sketch.word && drawn.current.turn === turnKey && newest > drawn.current.seq
  const drawMs = (session.options.drawSec ?? 80) * 1000
  const resting = sketch.step === 'drawing' && sketch.endsAt - sketch.serverTime > drawMs / 3

  return <main class={choosing ? 'board' : 'board sketch-turn'}>
    <section class="board__wall sketch-wall">
      <header class="sketch-top">
        <span class="chip">{place}</span>
        <span class="chip">Turn {sketch.turn + 1}/{sketch.turns}</span>
      </header>

      {choosing ? (
        <div class="sketch-stage">
          <div class="sketch-choose fx-rise" key={sketch.turn}>
            <p class="sketch-choose__name sketch-name" style={{ '--id': colorForPlayer(state, sketch.drawer), '--chars': [...nameOf(sketch.drawer)].length }}>{nameOf(sketch.drawer)}</p>
            <p class="sketch-choose__line">Choosing a word <span class="sketch-choose__clock readout" data-review-id="sketch:clock">{secondsLeft(sketch.endsAt, sketch.serverTime)}</span></p>
          </div>
        </div>
      ) : (
        <div class="sketch-stage">
          <div class={sketch.word ? `sketch-frame is-${tone}${late ? ' is-late' : ''}` : resting ? 'sketch-frame is-rest' : 'sketch-frame'} data-left={sketch.step === 'drawing' ? Math.min(secondsLeft(sketch.endsAt, sketch.serverTime), 6) : undefined}>
            <div class="sketch-head">
              <p class="sketch-who">{drawer} {sketch.word ? 'drew' : 'draws'}</p>
              <Blanks text={sketch.blanks} word={sketch.word ?? undefined} />
              <SketchClock endsAt={sketch.endsAt} serverTime={sketch.serverTime} live={sketch.step === 'drawing'} />
            </div>
            <div class="sketch-easel" data-review-id="sketch:easel" style={{ '--id': colorForPlayer(state, sketch.drawer) }}>
              <SketchInk strokes={strokes} live={sketch.live} />
              {sketch.step === 'drawing' && <p class={strokes.length || sketch.live?.length ? 'sketch-easel__who sketch-name is-gone' : 'sketch-easel__who sketch-name'} style={{ '--chars': [...nameOf(sketch.drawer)].length }} aria-hidden="true">{nameOf(sketch.drawer)}</p>}
              {sketch.step === 'drawing' && newest > seen.current.seq && <span key={newest} class="sketch-easel__pulse fx-fade fx-fade--out" aria-hidden="true" />}
              {sketch.word && <div key={`reveal:${turnKey}`} class="sketch-call">
                {tone === 'won' && <p class="board__award">{sketch.correct.length} got it</p>}
                {tone === 'none' && <p class="board__award is-neg">Nobody got it</p>}
                {tone === 'pass' && <p class="sketch-call__line">{drawer} passed</p>}
                <p class={tone === 'won' ? 'board__hero is-awarded sketch-call__word' : 'board__hero board__hero--toned sketch-call__word'} style={{ '--chars': [...sketch.word].length }}>{sketch.word}</p>
              </div>}
            </div>
            <SketchRail turn={turnKey} endsAt={sketch.endsAt} serverTime={sketch.serverTime} now={now} drawMs={drawMs} live={sketch.step === 'drawing'} />
            <div class="sketch-column">
              <SketchGot
                correct={sketch.correct}
                guessers={guessers}
                nameOf={nameOf}
                colorOf={(id) => colorForPlayer(state, id)}
                payout={sketch.word ? { drawer: sketch.drawer, points: sketch.drawerPoints, end: sketch.end } : undefined}
              />
              <SketchChat turn={turnKey} misses={sketch.misses} nameOf={nameOf} colorOf={(id) => colorForPlayer(state, id)} />
              {join && <JoinCode small />}
            </div>
          </div>
        </div>
      )}
    </section>
    {choosing && <SketchStandings title="Sketch points" rows={rows} join={join} />}
  </main>
}
