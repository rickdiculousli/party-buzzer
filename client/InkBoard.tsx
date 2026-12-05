import { useEffect, useRef, useState } from 'preact/hooks'
import { INK_PEEK_ROWS, type InkTeamName } from '../shared/protocol.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { matchFrame } from './minigame-info.ts'
import { MISS_HOLD_MS, TEAM_LABEL, callLine, heldMiss, liveRow } from './ink.ts'
import { DiscardSlip, InkBallot, InkDefs, InkLobby, InkMonitor, InkPad, InkWin, useInkPad, type SetLight } from './InkParts.tsx'
import { playerName, setlistPosition } from './ui.ts'

const other = (team: InkTeamName): InkTeamName => team === 'sun' ? 'moon' : 'sun'
const lights = (on: InkTeamName, light: SetLight = 'on') => ({ [on]: light, [other(on)]: 'dim' }) as Record<InkTeamName, SetLight>

export function InkBoard({ state, frame, now, touches, join }: MinigameBoardProps) {
  const session = state.minigame!
  const ink = matchFrame(frame, 'ink', 'board', session.matchId)
  const pad = useInkPad(ink)
  const nameOf = (id: string) => playerName(state, id)
  const place = setlistPosition(state) ?? 'Phantom Ink'
  const [, again] = useState(0)
  const sawPlay = useRef(false)
  if (ink && ink.step.at !== 'over') sawPlay.current = true
  const held = ink ? heldMiss(ink, now()) : null
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => again((n) => n + 1), held.at + MISS_HOLD_MS - now() + 20)
    return () => clearTimeout(timer)
  }, [held?.at])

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
  const shown = held ? { ...ink, turn: held.team, row: held.row, step: { at: 'guess' as const, holder: held.holder } } : ink
  const winner = ink.step.at === 'over' ? ink.step.winner : null
  const ending = ink.step.at === 'over' && !held
  const call = callLine(shown, nameOf, held ? { ...held, letters: pad[held.team][held.row].letters } : undefined)
  const live = liveRow(ink, held)
  const voting = !held && (ink.step.at === 'choose' || ink.step.at === 'offer') && !!ink.ballot
  const targets = ink.step.at === 'peekPick' ? ink.step.targets : undefined
  const blank = ink.step.at === 'guess' && !held && !pad[ink.turn][ink.row].letters.length
  const lit: Partial<Record<InkTeamName, SetLight>> = held ? lights(held.team, 'miss')
    : ink.step.at === 'choosing' ? {}
    : ink.step.at === 'peekPick' ? { [ink.turn]: 'on' } as const
    : ink.step.at === 'peekWrite' ? lights(ink.step.team)
    : ink.step.at === 'over' ? (winner ? lights(winner) : { sun: 'dim', moon: 'dim' } as const)
    : lights(ink.turn)
  return <main class={ending ? 'ink-board is-over' : 'ink-board'} data-step={ink.step.at} style={{ '--ink-hold': `${MISS_HOLD_MS}ms` }}>
    <InkDefs />
    <header class={`ink-head${call.team ? ` ink-head--${call.team}` : ''}${call.miss ? ' is-miss' : ''}${call.stop ? ' is-stop' : ''}${live ? ' is-live' : ''}${voting ? ' is-vote' : ''}${blank ? ' is-blank' : ''}`}>
      <h1 key={`${call.team}:${call.action}`} class={call.miss || call.stop ? 'ink-head__call' : 'ink-head__call fx-fade'}>
        {call.team && <span class="ink-head__team">{TEAM_LABEL[call.team]}</span>}
        <span class={call.stop ? 'ink-head__action fx-pop' : 'ink-head__action'}>{call.action}</span>
      </h1>
      {live && call.team && <InkMonitor key={`${live.team}:${live.row}`} frame={ink} pad={pad} live={live} team={call.team} missed={!!held} />}
      {voting && call.team && <InkBallot key={`${call.team}:${ink.step.at}:${ink.step.at === 'choose' && ink.step.canRedraw}`} state={state} frame={ink} team={call.team} />}
      <span class="chip ink-head__place">{place}</span>
      <p key={`${call.team}:${call.action}`} class={call.miss ? 'ink-head__line' : 'ink-head__line fx-fade'}>{call.line}</p>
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
