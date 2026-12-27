import { useEffect, useRef, useState } from 'preact/hooks'
import { INK_PEEK_ROWS, type InkDecidedView, type InkTeamName } from '../shared/protocol.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { matchFrame } from './minigame-info.ts'
import { MISS_HOLD_MS, TEAM_LABEL, VOTE_HOLD_MS, callLine, heldMiss, heldPad, heldVote, inkCues, liveRow, queueVote, type InkCueFrame } from './ink.ts'
import { DiscardSlip, InkBallot, InkDefs, InkLobby, InkMonitor, InkPad, InkWin, useInkPad, type SetLight } from './InkParts.tsx'
import { useShake } from './Stage.tsx'
import { useAudio } from './audio/context.tsx'
import { playerName, setlistPosition } from './ui.ts'

const other = (team: InkTeamName): InkTeamName => team === 'sun' ? 'moon' : 'sun'
const lights = (on: InkTeamName, light: SetLight = 'on') => ({ [on]: light, [other(on)]: 'dim' }) as Record<InkTeamName, SetLight>

export function InkBoard({ state, frame, now, touches, join, audio: audioProp }: MinigameBoardProps) {
  const ctxAudio = useAudio()
  const audio = audioProp ?? ctxAudio
  const session = state.minigame!
  const ink = matchFrame(frame, 'ink', 'board', session.matchId)
  const latest = useInkPad(ink)
  const nameOf = (id: string) => playerName(state, id)
  const place = setlistPosition(state) ?? 'Phantom Ink'
  const [, again] = useState(0)
  const sawPlay = useRef(false)
  if (ink && ink.step.at !== 'over') sawPlay.current = true
  const held = ink ? heldMiss(ink, now()) : null
  const votes = useRef<InkDecidedView[]>([])
  if (ink) votes.current = queueVote(votes.current, ink.decided, now())
  const decided = ink ? heldVote(ink, now(), votes.current) : null
  const until = held ? held.at + MISS_HOLD_MS : decided ? decided.at + VOTE_HOLD_MS : null
  useEffect(() => {
    if (until === null) return
    const timer = setTimeout(() => again((n) => n + 1), until - now() + 20)
    return () => clearTimeout(timer)
  }, [until])

  const boardRef = useRef<HTMLElement>(null)
  const prevCue = useRef<InkCueFrame | null>(null)
  const cueFrame: InkCueFrame | null = ink && latest
    ? { matchId: session.matchId, turn: ink.turn, row: ink.row, step: ink.step, miss: ink.miss, ballot: ink.ballot, letters: latest[ink.turn][ink.row]?.letters.length ?? 0 }
    : null
  useEffect(() => {
    if (!cueFrame) return
    for (const { cue, ...opts } of inkCues(prevCue.current, cueFrame, 'board')) audio.play(cue, opts)
    prevCue.current = cueFrame
  }, [ink, latest, audio])
  const shakeKey = !ink ? '' : held ? `miss:${held.at}` : ink.step.at === 'clue' && ink.step.stopped ? `stop:${ink.turn}:${ink.row}` : ''
  useShake(boardRef, shakeKey, !!ink)

  const pad = ink && latest && heldPad(latest, ink, !!(held || decided))
  if (session.phase === 'ready' || !ink || !pad) {
    return <main class="ink-board">
      <header class="ink-board__bar">
        <span class="chip">{place}</span>
        <h1 class="ink-board__call">Phantom Ink</h1>
      </header>
      <InkLobby state={state} />
      {join && <JoinCode small />}
    </main>
  }
  const shown = held ? { ...ink, turn: held.team, row: held.row, step: { at: 'guess' as const, holder: held.holder } }
    : decided ? { ...ink, step: decided.step, ballot: decided.ballot } : ink
  const step = shown.step
  const winner = step.at === 'over' ? step.winner : null
  const ending = step.at === 'over'
  const call = callLine(shown, nameOf, held ? { ...held, letters: pad[held.team][held.row].letters } : undefined)
  const live = liveRow(shown, held)
  const voting = !held && (step.at === 'choose' || step.at === 'offer') && !!shown.ballot
  const targets = step.at === 'peekPick' ? step.targets : undefined
  const blank = step.at === 'guess' && !held && !pad[ink.turn][ink.row].letters.length
  const lit: Partial<Record<InkTeamName, SetLight>> = held ? lights(held.team, 'miss')
    : step.at === 'choosing' ? {}
    : step.at === 'peekPick' ? { [ink.turn]: 'on' } as const
    : step.at === 'peekWrite' ? lights(step.team)
    : step.at === 'over' ? (winner ? lights(winner) : { sun: 'dim', moon: 'dim' } as const)
    : lights(ink.turn)
  return <main ref={boardRef} class={ending ? 'ink-board is-over' : 'ink-board'} data-step={step.at} style={{ '--ink-hold': `${MISS_HOLD_MS}ms` }}>
    <InkDefs />
    <header class={`ink-head${call.team ? ` ink-head--${call.team}` : ''}${call.miss ? ' is-miss' : ''}${call.stop ? ' is-stop' : ''}${live ? ' is-live' : ''}${voting ? ' is-vote' : ''}${blank ? ' is-blank' : ''}`}>
      <h1 key={`${call.team}:${call.action}`} class={call.miss || call.stop ? 'ink-head__call' : 'ink-head__call fx-fade'}>
        {call.team && <span class="ink-head__team">{TEAM_LABEL[call.team]}</span>}
        <span class={call.stop ? 'ink-head__action fx-pop' : 'ink-head__action'}>{call.action}</span>
      </h1>
      {live && call.team && <InkMonitor key={`${live.team}:${live.row}`} frame={ink} pad={pad} live={live} team={call.team} missed={!!held} />}
      {voting && call.team && <InkBallot key={`${call.team}:${step.at}:${step.at === 'choose' && step.options.join()}`} state={state} frame={shown} team={call.team} />}
      <span class="chip ink-head__place">{place}</span>
      <p key={`${call.team}:${call.action}${decided ? ':decided' : ''}`} class={call.miss || decided ? 'ink-head__line' : 'ink-head__line fx-fade'}>{decided ? '' : call.line}</p>
    </header>
    <InkPad state={state} frame={shown} pad={pad} touches={touches} peekRows={INK_PEEK_ROWS} sets lit={lit} missRow={held?.row} live={live} targets={targets} aside={(team) => <aside key={`discard-${team}`} class={`ink-discard ink-discard--${team}${lit[team] === 'dim' ? ' is-dim' : ''}`}>
      {ink.discard[team].length > 0 && <>
        <span class="chip">{TEAM_LABEL[team]} discarded</span>
        <ol>{ink.discard[team].map((text, i) => <DiscardSlip key={i} text={text} />).reverse()}</ol>
      </>}
    </aside>} />
    {join && <JoinCode small />}
    {ending && <InkWin state={state} frame={ink} settled={!sawPlay.current} />}
  </main>
}
