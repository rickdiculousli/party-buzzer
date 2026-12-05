import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { INK_PEEK_ROWS, type InkTeamName } from '../shared/protocol.ts'
import type { MinigameBoardProps } from './minigames.tsx'
import { JoinCode } from './JoinCode.tsx'
import { matchFrame } from './minigame-info.ts'
import { MISS_HOLD_MS, TEAM_LABEL, callLine, missOf, turnSteps, type InkMiss } from './ink.ts'
import { DiscardSlip, InkDefs, InkLobby, InkPad, InkStrip, InkWin, useInkPad, type SetLight } from './InkParts.tsx'
import { playerName, setlistPosition } from './ui.ts'

const other = (team: InkTeamName): InkTeamName => team === 'sun' ? 'moon' : 'sun'
const lights = (on: InkTeamName, light: SetLight = 'on') => ({ [on]: light, [other(on)]: 'dim' }) as Record<InkTeamName, SetLight>

export function InkBoard({ state, frame, touches, join }: MinigameBoardProps) {
  const session = state.minigame!
  const ink = matchFrame(frame, 'ink', 'board', session.matchId)
  const pad = useInkPad(ink)
  const nameOf = (id: string) => playerName(state, id)
  const place = setlistPosition(state) ?? 'Phantom Ink'
  const [held, setHeld] = useState<InkMiss | null>(null)
  const last = useRef<typeof ink>(null)
  const sawPlay = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useLayoutEffect(() => {
    if (!ink) return
    const miss = missOf(last.current, ink)
    last.current = ink
    if (ink.step.at !== 'over') sawPlay.current = true
    if (!miss) return
    clearTimeout(timer.current)
    setHeld(miss)
    timer.current = setTimeout(() => setHeld(null), MISS_HOLD_MS)
  }, [ink])
  useEffect(() => () => clearTimeout(timer.current), [])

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
  const steps = turnSteps(shown, pad, INK_PEEK_ROWS).map((step) => held && step.state === 'now' ? { ...step, state: 'miss' as const } : step)
  const lit = held ? lights(held.team, 'miss')
    : ink.step.at === 'choosing' ? {}
    : ink.step.at === 'over' ? (winner ? lights(winner) : { sun: 'dim', moon: 'dim' } as const)
    : lights(ink.turn)
  return <main class={ending ? 'ink-board is-over' : 'ink-board'}>
    <InkDefs />
    <header class={`ink-head${call.team ? ` ink-head--${call.team}` : ''}${call.miss ? ' is-miss' : ''}`}>
      <h1 class="ink-head__call">
        {call.team && <span class="ink-head__team">{TEAM_LABEL[call.team]}</span>}
        <span class="ink-head__action">{call.action}</span>
      </h1>
      <span class="chip ink-head__place">{place}</span>
      <p class="ink-head__line">{call.line}</p>
      <InkStrip steps={steps} />
    </header>
    <InkPad state={state} frame={shown} pad={pad} touches={touches} peekRows={INK_PEEK_ROWS} sets lit={lit} missRow={held?.row} aside={(team) => {
      const discard = <aside key={`discard-${team}`} class={`ink-discard ink-discard--${team}`}>
        <span class="chip">{TEAM_LABEL[team]} discarded</span>
        {ink.discard[team].length > 0 && <ol>{ink.discard[team].map((text, i) => <DiscardSlip key={i} text={text} />).reverse()}</ol>}
      </aside>
      return team === 'moon' && join
        ? <div key="moon-side" class="ink-board__moon">{discard}<JoinCode small /></div>
        : discard
    }} />
    {ending && <InkWin state={state} frame={ink} settled={!sawPlay.current} />}
  </main>
}
