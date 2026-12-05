import { useEffect, useRef, useState } from 'preact/hooks'
import type { SketchMiss } from '../shared/protocol.ts'
import type { ComponentChildren } from 'preact'
import type { SketchInput } from '../shared/protocol.ts'
import type { MinigamePlayerProps } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { nextBowSequence } from './bow-control.ts'
import { PendingBar } from './InkParts.tsx'
import { StandingsDial } from './Player.tsx'
import { Blanks, GotPips, GuessForm, MissFeed, MissLine, RightGuess, SketchCanvas, PhoneClock, SketchInk, useSketchCues, useSketchStrokes } from './SketchParts.tsx'
import { PlayerBar } from './PlayerBar.tsx'
import { haptic } from './haptics.ts'
import { SKETCH_RULES, closeGuess, ordinal, stepLine } from './sketch.ts'
import { scoreKey } from '../shared/scoring.ts'
import { colorForPlayer, playerName } from './ui.ts'
import { sidewaysClass, useSideways } from './useSideways.ts'

const CLOSE_MS = 2_000
const MINE = 3
const FEED = 3

function Screen({ bar, line, card, foot, tight }: { bar: ComponentChildren; line?: ComponentChildren; card: ComponentChildren; foot?: ComponentChildren; tight?: boolean }) {
  return <main class={tight ? 'player sketch-phone sketch-phone--tight' : 'player sketch-phone'}>
    {bar}
    <div class="sketch-phone__line">{line}</div>
    <section class="sketch-card">{card}</section>
    {foot && <div class="sketch-phone__foot">{foot}</div>}
  </main>
}

export function SketchPlayer({ state, playerId, connected = true, frame, now, send }: MinigamePlayerProps) {
  const session = state.minigame!
  const sketch = matchFrame(frame, 'sketch', 'player', session.matchId)
  const strokes = useSketchStrokes(sketch)
  const [closeText, setCloseText] = useState<string | null>(null)
  const sent = useRef<string[]>([])
  const tried = useRef({ key: '', list: [] as SketchMiss[] })
  const rotation = useSideways()
  useSketchCues(sketch, playerId)
  const close = sketch?.close ?? 0
  const closeSeen = useRef(close)
  useEffect(() => {
    const rose = close > closeSeen.current
    closeSeen.current = close
    if (!close) setCloseText(null)
    if (!rose) return
    setCloseText(closeGuess(sent.current, tried.current.list.map((m) => m.text), close))
    const timer = setTimeout(() => setCloseText(null), CLOSE_MS)
    return () => clearTimeout(timer)
  }, [close])

  const nameOf = (id: string) => playerName(state, id)
  const me = playerId ?? ''
  const score = sketch && session.phase === 'playing' ? sketch.scores[me] ?? 0 : state.scores[scoreKey(state, me)] ?? 0
  const bar = <PlayerBar state={state} playerId={playerId} connected={connected} score={score} />

  if (session.phase === 'ready') return <Screen
    bar={bar}
    card={<>
      <p class="sketch-card__title">Sketch</p>
      <p class="sketch-card__note">{SKETCH_RULES}</p>
    </>}
    foot={<PendingBar label="Waiting for the host to start" />}
  />

  if (session.phase === 'results') {
    const results = session.results ?? []
    const at = results.findIndex((r) => r.playerId === playerId)
    return <main class="player sketch-phone">
      {bar}
      <div class="sketch-phone__line" />
      <section class="sketch-card">
        {at >= 0 ? <>
          <p class={at === 0 ? 'sketch-card__title is-won fx-tada' : 'sketch-card__title is-rest'}>{ordinal(at + 1)} in Sketch</p>
          <p class="sketch-card__paid"><span class="readout">{results[at].points}</span> points</p>
        </> : <p class="sketch-card__title">Match over</p>}
      </section>
      <p class="eyebrow sketch-phone__night">The night</p>
      <StandingsDial state={state} playerId={playerId} />
    </main>
  }

  if (!sketch || !strokes) return <Screen
    bar={bar}
    card={<PendingBar label={frame?.role === 'spectator' ? 'Watching this game' : 'Starting'} />}
  />

  const input = (value: { kind: string } & Record<string, unknown>) => send({
    t: 'minigameInput', matchId: session.matchId, seq: nextBowSequence(localStorage),
    input: (value.kind === 'ink' ? value : { ...value, at: now() }) as SketchInput,
  })
  const drawer = sketch.drawer === playerId
  const clock = <PhoneClock endsAt={sketch.endsAt} now={now()} />
  const colorOf = (id: string) => colorForPlayer(state, id)
  const guessers = Object.keys(sketch.scores).filter((id) => id !== sketch.drawer)
  const pips = <GotPips key={`${session.matchId}:${sketch.turn}`} guessers={guessers} correct={sketch.correct} nameOf={nameOf} colorOf={colorOf} />
  const who = <span class="sketch-name" style={{ '--id': colorOf(sketch.drawer) }}>{nameOf(sketch.drawer)}</span>

  if (sketch.step === 'choosing') return drawer
    ? <Screen
        bar={bar}
        line={clock}
        card={<>
          <p class="sketch-card__head">Choose a word to draw</p>
          <p class="sketch-card__note">You draw sideways: hold the phone with its left edge down.</p>
        </>}
        foot={<ol class="sketch-choices">
          {sketch.choices.map((word, i) => <li key={word}><button class="btn btn--major" onClick={() => input({ kind: 'pickWord', index: i })}>{word}</button></li>)}
        </ol>}
      />
    : <Screen
        bar={bar}
        line={clock}
        card={<>
          <p class="sketch-card__note">Choosing a word</p>
          <p class="sketch-card__title">{who}</p>
        </>}
        foot={<PendingBar label="Get ready to guess" />}
      />

  if (drawer && sketch.step === 'drawing') return <main class={`player sketch-phone sketch-phone--draw ${sidewaysClass(rotation)}`}>
    <SketchCanvas strokes={strokes} author={me} processed={sketch.inkOps} send={input} onPass={() => input({ kind: 'pass' })}>
      <PlayerBar state={state} playerId={playerId} connected={connected} score={score}>{clock}</PlayerBar>
      <p class="sketch-phone__word" style={{ '--chars': sketch.word?.length }}>{sketch.word}</p>
      {pips}
      <MissLine miss={sketch.misses.at(-1)} nameOf={nameOf} colorOf={colorOf} />
    </SketchCanvas>
  </main>

  const place = sketch.correct.findIndex((c) => c.player === playerId)
  const right = sketch.correct[place]
  const drawing = <div class="sketch-stage"><SketchInk strokes={strokes} live={sketch.step === 'drawing' ? sketch.live : null} /></div>
  const word = sketch.word ? <p class="sketch-card__word">{sketch.word}</p> : <Blanks text={sketch.blanks} />

  if (sketch.step === 'reveal' || sketch.step === 'over') return <Screen
    tight
    bar={bar}
    line={<p class="sketch-phone__step is-head">{stepLine(sketch, nameOf)}</p>}
    card={<>
      {drawing}
      <p class="sketch-card__word fx-rise">{sketch.word}</p>
    </>}
    foot={sketch.step === 'over' ? null : drawer
      ? sketch.correct.length
        ? <p class="sketch-phone__outcome">{sketch.correct.length} of {guessers.length} got it · <span class="is-paid">+{sketch.drawerPoints}</span></p>
        : <p class="sketch-phone__step">{sketch.end === 'pass' ? 'You passed' : 'Nobody got it'}</p>
      : right
        ? <p class="sketch-phone__outcome is-paid">+{right.points} · {ordinal(place + 1)}</p>
        : <p class="sketch-phone__step">{sketch.end === 'pass' ? 'No points this turn' : 'Missed this one'}</p>}
  />

  if (right) return <Screen
    tight
    bar={bar}
    line={clock}
    card={<>
      {drawing}
      {word}
    </>}
    foot={<>
      <RightGuess points={right.points} place={place + 1} ms={right.ms} />
      {pips}
      <MissFeed misses={sketch.misses.filter((m) => m.player !== playerId).slice(-FEED)} nameOf={nameOf} colorOf={colorOf} />
    </>}
  />

  const turnKey = `${session.matchId}:${sketch.turn}`
  if (tried.current.key !== turnKey) {
    tried.current = { key: turnKey, list: [] }
    sent.current = []
  }
  for (const m of sketch.misses) if (m.player === playerId && !tried.current.list.some((t) => t.seq === m.seq)) tried.current.list.push(m)
  const mine = tried.current.list
  return <Screen
    tight
    bar={bar}
    line={clock}
    card={<>
      {drawing}
      {word}
    </>}
    foot={<GuessForm key={turnKey} tried={mine.slice(-MINE)} close={closeText} missed={mine.at(-1)?.seq ?? 0}
      onGuess={(text) => {
        sent.current.push(text)
        haptic('pick')
        input({ kind: 'guess', text })
      }} />}
  />
}
