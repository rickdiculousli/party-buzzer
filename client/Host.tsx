import { useEffect, useRef, useState } from 'preact/hooks'
import { useOpen, useSocket } from './useSocket.ts'
import { REFUSAL_TEXT } from './ui.ts'
import { HostGames, HostPlayers } from './HostSetup.tsx'
import type { HostAction, State } from '../shared/protocol.ts'
import { goOf, type GoSend, type Moves } from '../shared/go.ts'
import { deskBoardOf, deskCastOf, deskNowOf } from '../shared/desk.ts'
import { setMix } from './sound.ts'
import { ASLEEP_MS, keyHit, shiftAlone, stepFor, type KeyContext, type Panel } from './hostKeys.ts'
import { DeskWall } from './DeskWall.tsx'
import { DeskGo } from './DeskGo.tsx'
import { DeskRoom } from './DeskRoom.tsx'
import { DeskTape, DeskTop } from './DeskBars.tsx'

const FLASH_MS = 4000
const PANELS: Panel[] = ['games', 'players']
const panelFromHash = (): Panel | null => PANELS.find((p) => location.hash === `#${p}`) ?? null

function useTick(ms: number, on: boolean) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => tick((n) => n + 1), ms)
    return () => clearInterval(id)
  }, [on, ms])
}

export function Host() {
  const { state, link, current, send, now, actionMessage, minigameFrame } = useSocket('host')
  const act = (action: HostAction) => send({ t: 'host', action })
  const fire = (a: string, data?: unknown) => send({ t: 'act', act: a, data })
  const { open } = useOpen(state?.round, now)
  const [panel, setPanelState] = useState<Panel | null>(panelFromHash)
  const setPanel = (p: Panel | null) => {
    setPanelState(p)
    history.replaceState(null, '', p ? `#${p}` : location.pathname + location.search)
  }
  const [flash, setFlash] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const shift = useRef<number | null>(null)
  const asked = useRef<{ label: string; was: string; at: number } | null>(null)
  const [pick, setPick] = useState<string[]>([])
  const offline = link !== 'online' || !current
  const lostAt = useRef(0)
  if (!offline) lostAt.current = 0
  else if (!lostAt.current) lostAt.current = Date.now()

  const moves: Moves = state ? goOf(state, { open, now: now(), pick }) : { also: [], unready: [] }
  const wake = `${moves.primary?.id ?? ''}|${state?.round.order[0]?.playerId ?? ''}`
  const woke = useRef({ key: '', at: 0 })
  if (woke.current.key !== wake) woke.current = { key: wake, at: performance.now() }
  const [, rouse] = useState(0)
  useEffect(() => {
    const t = setTimeout(() => rouse((n) => n + 1), ASLEEP_MS)
    return () => clearTimeout(t)
  }, [wake])
  const asleep = () => performance.now() - woke.current.at < ASLEEP_MS

  useTick(1000, offline || state?.round.phase === 'ARMED' || !!state?.setlist?.spentAt)

  const sound = state?.sound
  useEffect(() => {
    if (sound) setMix(sound)
  }, [sound?.volume, sound?.music, sound?.muted])

  useEffect(() => {
    if (!state?.duel || state.duel.seated) setPick([])
  }, [!!state?.duel && !state.duel.seated])

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), FLASH_MS)
    return () => clearTimeout(t)
  }, [flash])

  useEffect(() => {
    if (!said) return
    const t = setTimeout(() => setSaid(null), FLASH_MS)
    return () => clearTimeout(t)
  }, [said])

  useEffect(() => setSaid(null), [wake])

  const undoOff = state?.minigame?.phase === 'countdown' || state?.minigame?.phase === 'playing'
  const undo = () => {
    const label = state?.desk?.undo[0]
    if (!label || undoOff || offline) return
    act({ a: 'undo' })
    asked.current = { label, was: state.desk!.undo.join('\n'), at: Date.now() }
  }
  const taken = state?.desk?.undo.join('\n')
  useEffect(() => {
    const ask = asked.current
    if (!ask || taken === undefined || taken === ask.was) return
    asked.current = null
    if (Date.now() - ask.at < FLASH_MS) setFlash(ask.label)
  }, [taken])
  const sendStep = (msg: GoSend) => {
    setSaid(null)
    if (msg.t === 'host' && msg.action.a === 'undo') undo()
    else send(msg)
  }

  const live = useRef({ moves, ctx: null as Omit<KeyContext, 'repeat' | 'asleep'> | null, sendStep, setPanel, setSaid })
  live.current = {
    moves,
    sendStep,
    setPanel,
    setSaid,
    ctx: state && {
      online: !offline,
      panel,
      reading: state.readingActive ? (state.reading?.paused ? 'paused' : 'on') : null,
      muted: state.sound.muted,
      undoOff,
    },
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = !!el && (el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && !['range', 'checkbox'].includes((el as HTMLInputElement).type)))
      const key = e.key.toLowerCase()
      const up = e.type === 'keyup'
      if (up && key !== 'shift') return
      const plain = !typing && !e.metaKey && !e.ctrlKey && !e.altKey
      const downAt = shift.current
      const held = shiftAlone(downAt, key === 'shift' && plain ? (up ? 'up' : 'down') : 'other', performance.now())
      shift.current = held.heldAt
      if (!plain || (key === 'shift' && !held.fire)) return
      if (el?.tagName === 'INPUT' && key !== 'z' && key !== 'm') return
      const { moves, ctx, sendStep, setPanel, setSaid } = live.current
      if (!ctx) return
      if (key === ' ' && !(ctx.panel && el?.closest('[data-desk="drawer"]'))) e.preventDefault()
      const hit = keyHit(key, moves, { ...ctx, repeat: e.repeat, asleep: asleep() || (key === 'shift' && downAt !== null && downAt < woke.current.at) })
      if (!hit) return
      e.preventDefault()
      if ('panel' in hit) setPanel(hit.panel)
      else if ('refused' in hit) setSaid(moves.primary && stepFor(key, moves) === moves.primary ? `Nothing happened: ${moves.primary.label} is off.` : REFUSAL_TEXT[hit.refused])
      else sendStep(hit.send)
    }
    const drop = () => { shift.current = null }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('pointerdown', drop)
    window.addEventListener('blur', drop)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('pointerdown', drop)
      window.removeEventListener('blur', drop)
    }
  }, [])

  if (!state) return <main class="desk"><p class="muted">Connecting…</p></main>

  const board = deskBoardOf(state, open)
  const card = deskNowOf(state, moves, board, now())
  const hostFrame = minigameFrame?.role === 'host' && minigameFrame.matchId === state.minigame?.matchId ? minigameFrame : null
  const cast = deskCastOf(state, hostFrame?.rows ?? null)
  const boards = state.desk?.boards ?? 1
  const nominating = !!state.duel && !state.duel.seated && !offline
  const togglePick = (id: string) => setPick((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-2)))
  const judgeWaits = moves.primary?.id === 'correct' && state.round.order[0]

  return (
    <main class={['desk', panel && 'has-drawer', offline && 'is-offline'].filter(Boolean).join(' ')}>
      <DeskTop state={state} offline={offline} panel={panel} setPanel={setPanel} />
      <DeskWall state={state} board={board} now={now} act={act} fire={fire} boards={boards} panel={!!panel} openGames={() => setPanel('games')} />
      <DeskGo state={state} moves={moves} card={card} meter={state.minigame?.phase === 'playing' ? hostFrame?.meter : undefined} send={sendStep}
        asleep={asleep()} offline={offline} lostFor={Math.round((Date.now() - lostAt.current) / 1000)}
        noBoard={boards === 0 && !state.players.length} message={actionMessage} said={said} refuse={setSaid} now={now} />
      <DeskRoom state={state} cast={cast} pick={pick} onPick={nominating ? togglePick : null} />
      <DeskTape state={state} offline={offline} undoOff={!!undoOff} flash={flash} undo={undo} fire={fire} />
      {panel && (
        <aside class="desk-drawer" data-desk="drawer" aria-label={panel === 'games' ? 'Games' : 'Players'}>
          <div class="desk-drawer__head">
            <h2>{panel === 'games' ? 'Games' : 'Players'}</h2>
            <span class="desk-tiny">Space, N, R, A, C, W, X, Shift and P are off while this is open · Z, M, G, L and Esc work</span>
            <button class="btn btn--ghost" onClick={() => setPanel(null)}>Close<span class="key">Esc</span></button>
          </div>
          <p class={judgeWaits ? 'desk-drawer__now is-lit' : 'desk-drawer__now'}>
            {judgeWaits
              ? <><b>{state.round.order[0].name} has the floor.</b> Esc to judge.</>
              : <>On the desk: <b>{card.headline}</b>{moves.primary && !moves.primary.refusal ? `. Space is ${moves.primary.label} once this is closed.` : '.'}</>}
          </p>
          <div class="desk-drawer__body">
            {panel === 'games'
              ? <HostGames state={state} act={act} fire={fire} play={() => setPanel(null)} />
              : <HostPlayers state={state} act={act} />}
          </div>
        </aside>
      )}
    </main>
  )
}
