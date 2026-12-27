import './bow3d-board.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { BOW3D_LANES, decodeBow3dBinary, matchIdHash16 } from '../../shared/bow3d.ts'
import type { MinigameBoardProps } from '../minigames.tsx'
import { JoinCode } from '../JoinCode.tsx'
import { MatchClock, MatchCount, useSecondTick } from '../MatchClock.tsx'
import { scoreless } from '../match-words.ts'
import { matchFrame } from '../minigame-info.ts'
import { colorForPlayer, playerName } from '../ui.ts'
import { reduced } from '../fx.tsx'
import { useAudio } from '../audio/context.tsx'
import { bow3dLeaders } from './control.ts'
import type { Bow3dScene } from './scene.ts'

export function Bow3dBoard({ state, frame, onBinaryFrame, now, join, audio: audioProp }: MinigameBoardProps) {
  const ctxAudio = useAudio()
  const audio = audioProp ?? ctxAudio
  const audioRef = useRef(audio)
  audioRef.current = audio
  const session = state.minigame!
  const participants = session.participants
  const ended = session.phase === 'results'
  const jsonFrame = matchFrame(frame, 'bow3d', 'board', session.matchId)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<Bow3dScene | null>(null)
  const pendingBinaryRef = useRef<ArrayBuffer | null>(null)
  const heardAward = useRef(-Infinity)

  const [scores, setScores] = useState<number[]>(() => participants.map(() => 0))

  const expectedHash = matchIdHash16(session.matchId)
  const colors = participants.map((id) => colorForPlayer(state, id))
  const colorsKey = colors.join('|')
  const colorsRef = useRef(colors)
  const endedRef = useRef(ended)
  const jsonFrameRef = useRef(jsonFrame)
  colorsRef.current = colors
  endedRef.current = ended
  jsonFrameRef.current = jsonFrame

  useEffect(() => {
    if (!onBinaryFrame) return
    return onBinaryFrame((buf) => {
      const scene = sceneRef.current
      if (!scene) {
        pendingBinaryRef.current = buf
        return
      }
      const snap = decodeBow3dBinary(buf)
      if (!snap || snap.matchHash !== expectedHash) return
      scene.pushSnapshot(snap, performance.now())
    })
  }, [onBinaryFrame, expectedHash])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let observer: ResizeObserver | null = null

    void import('./scene.ts').then(({ Bow3dScene: SceneCtor }) => {
      if (cancelled || !canvasRef.current) return
      const scene = new SceneCtor({
        canvas: canvasRef.current,
        playerColors: colorsRef.current,
        preserveDrawingBuffer: !onBinaryFrame,
        reducedMotion: reduced(),
        onHud: (update) => {
          setScores(update.scores)
          const nowMs = performance.now()
          if (update.bullseye && nowMs - heardAward.current >= 500) {
            heardAward.current = nowMs
            audioRef.current.play('award')
          }
        },
      })
      sceneRef.current = scene
      scene.setEnded(endedRef.current)
      const syncSize = () => {
        if (!canvasRef.current) return
        scene.resize(canvasRef.current.clientWidth || 1280, canvasRef.current.clientHeight || 720)
        if (!onBinaryFrame && jsonFrameRef.current) scene.renderAt(jsonFrameRef.current.snapshot)
      }
      syncSize()
      observer = new ResizeObserver(syncSize)
      observer.observe(canvasRef.current)

      if (onBinaryFrame) {
        if (pendingBinaryRef.current) {
          const snap = decodeBow3dBinary(pendingBinaryRef.current)
          pendingBinaryRef.current = null
          if (snap && snap.matchHash === expectedHash) scene.pushSnapshot(snap, performance.now())
        }
        scene.start()
      } else if (jsonFrameRef.current) {
        setScores(jsonFrameRef.current.snapshot.players.map((p) => p.score))
        scene.renderAt(jsonFrameRef.current.snapshot)
      }
    })

    return () => {
      cancelled = true
      observer?.disconnect()
      sceneRef.current?.dispose()
      sceneRef.current = null
    }
  }, [session.matchId, !!onBinaryFrame])

  useLayoutEffect(() => {
    if (!sceneRef.current || !canvasRef.current) return
    sceneRef.current.syncColors(colors, canvasRef.current)
    sceneRef.current.setEnded(ended)
    if (!onBinaryFrame && jsonFrame) {
      setScores(jsonFrame.snapshot.players.map((p) => p.score))
      sceneRef.current.renderAt(jsonFrame.snapshot)
    }
  }, [colorsKey, ended, jsonFrame, onBinaryFrame])

  const results = session.results ?? []
  const resultScore = (id: string) => results.find((r) => r.playerId === id)?.points ?? 0
  const plateRows = participants.length
    ? participants.map((id, i) => ({
        id,
        name: playerName(state, id),
        color: colorForPlayer(state, id),
        score: ended ? resultScore(id) : (scores[i] ?? 0),
      }))
    : results.map((r) => ({
        id: r.playerId,
        name: playerName(state, r.playerId),
        color: colorForPlayer(state, r.playerId),
        score: r.points,
      }))

  const leaders = new Set(bow3dLeaders(plateRows))
  const topScore = results[0]?.points ?? 0
  const winners = ended && topScore > 0 ? results.filter((r) => r.points === topScore) : []
  useSecondTick(session.phase === 'playing' && !ended, session.endsAt, now)
  const clock = now()
  const out = ended || (session.phase === 'playing' && !!session.endsAt && clock >= session.endsAt)

  return (
    <main class="bow3d-board">
      <header class="bow3d-board__header">
        <div class="bow3d-board__title">
          <strong>Bow 3D</strong>
          {!ended && (
            <div class="bow3d-lanes">
              {BOW3D_LANES.map((lane) => (
                <span key={lane.lane} class="bow3d-lane-tag">
                  {lane.label}<strong>{lane.points.bull}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
        {ended ? <span class="match-clock is-last is-out" style={{ visibility: 'hidden' }} aria-hidden="true">0</span> : <MatchClock session={session} now={now} />}
      </header>
      <div class="bow3d-board__stage">
        <div class="bow3d-viewport" data-overlap>
          <canvas ref={canvasRef} class="bow3d-viewport__canvas" aria-label="3D shooting gallery" />
          <div class="bow3d-viewport__hud">
            <svg class="bow3d-count" viewBox="0 0 1600 900" aria-hidden="true">
              <MatchCount session={session} now={now} x={800} y={480} />
              {out && !ended && <text x={800} y={470} class="match-count bow3d-time-call fx-pop">Time</text>}
            </svg>
            {ended && (
              <div class="bow3d-call" data-handover-headline>
                {scoreless(state) || !winners.length ? (
                  <p class="bow3d-call__name fx-pop">No hits</p>
                ) : (
                  <>
                    <p class="bow3d-call__name fx-pop">{winners.map((w) => playerName(state, w.playerId)).join(' & ')}</p>
                    <p class="bow3d-call__stamp fx-rubber-stamp">
                      {winners.length > 1 ? `Tied · ${topScore} pts` : `${topScore} pts`}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <div class="bow3d-plates" style={{ '--count': Math.max(1, plateRows.length) }}>
        {plateRows.map((p) => (
          <div
            key={p.id}
            class={leaders.has(p.id) ? 'bow3d-plate is-leader' : 'bow3d-plate'}
            style={{ '--id': p.color }}
          >
            <span class="bow3d-plate__name">{p.name}</span>
            <span class="bow3d-plate__score">{p.score}</span>
          </div>
        ))}
      </div>
      {join && <JoinCode small />}
    </main>
  )
}
