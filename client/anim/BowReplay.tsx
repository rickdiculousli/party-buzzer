import { useEffect, useRef, useState } from 'preact/hooks'
import type { BowInput, MinigameFrame, State } from '../../shared/protocol.ts'
import { HUE_ORDER } from '../../shared/hues.ts'
import { bow } from '../../server/minigames/bow/definition.ts'
import type { BowTarget, BowWorld } from '../../server/minigames/bow/types.ts'
import { bowResults, createBowWorld } from '../../server/minigames/bow/world.ts'
import { BowBoard } from '../BowBoard.tsx'
import { BowPlayer } from '../BowPlayer.tsx'
import { fullDrawPx } from '../bow-control.ts'
import { LinkContext } from '../PlayerBar.tsx'
import { advance, archers, boardFrame, bowWorld, drive, NAMES, playerFrame, type BowScript, type Shot } from './bow-script.ts'

type View = { state: State; frame: MinigameFrame | null; round: number }
type Session = NonNullable<State['minigame']>

const now = () => performance.now()

function room(n: number): State {
  const ids = archers(n)
  return {
    grouping: 'solo', teams: [], scores: Object.fromEntries(ids.map((id) => [id, 0])),
    players: ids.map((id, i) => ({ id, name: NAMES[i], hue: HUE_ORDER[i], connected: true })),
  } as unknown as State
}

function session(round: number, n: number, t0: number, endsIn: number): Session {
  return { id: 'bow', matchId: `replay-${round}`, phase: 'playing', options: { durationSec: endsIn / 1000, seed: 1, reloadMs: 100 }, participants: archers(n), startsAt: t0, endsAt: t0 + endsIn }
}

type Project = (world: BowWorld, matchId: string, clock: (ms: number) => number) => MinigameFrame

function useReplay(lead: boolean, n: number, loopMs: number, endsIn: number, make: () => BowWorld, step: (world: BowWorld) => void, project: Project, resultsAt = Infinity) {
  const [view, setView] = useState<View | null>(null)
  const live = useRef<BowWorld | null>(null)
  useEffect(() => {
    setView(null)
    if (lead) return
    const base = room(n)
    let round = 0
    let t0 = 0
    let world = make()
    let match = session(0, n, 0, endsIn)
    const begin = () => {
      round++
      t0 = now()
      world = make()
      match = session(round, n, t0, endsIn)
      live.current = world
    }
    begin()
    const timer = setInterval(() => {
      if (now() - t0 >= loopMs) begin()
      if (now() - t0 >= resultsAt) return setView({ state: { ...base, minigame: { ...match, phase: 'results', results: bowResults(world) } }, frame: null, round })
      advance(world, now() - t0, () => step(world))
      setView({ state: { ...base, minigame: { ...match } }, frame: project(world, match.matchId, (ms) => t0 + ms), round })
    }, 50)
    return () => clearInterval(timer)
  }, [lead])
  return { view, live }
}

export function BowReplay({ lead, script }: { lead: boolean; script: BowScript }) {
  const done = useRef(new Set<Shot>())
  const { view } = useReplay(lead, script.players, script.loopMs, script.endsAt, () => {
    done.current = new Set()
    return bowWorld(script)
  }, (world) => drive(world, script, done.current), boardFrame, script.resultsAt)
  if (!view) return <div class="harness-bow" />
  const { state, frame } = view
  return (
    <div class="harness-bow">
      <BowBoard key={view.round} state={state} frame={frame} now={now} touches={[]} join={false} />
    </div>
  )
}

export type Gesture = { dx: number; dy: number; drawMs: number; holdMs: number }

const ME = 'bo'
const PHONE_ARCHERS = 4
const PRESS_AT = 700

function pull(el: HTMLElement, gesture: Gesture, stopped: () => boolean) {
  el.setPointerCapture = () => {}
  const box = el.getBoundingClientRect()
  const full = fullDrawPx(box.width)
  const x = box.left + box.width / 2
  const y = box.top + box.height * 0.3
  const fire = (type: string, p: number) => el.dispatchEvent(new PointerEvent(type, {
    clientX: x + gesture.dx * full * p, clientY: y + gesture.dy * full * p, pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true,
  }))
  fire('pointerdown', 0)
  const begin = now()
  const move = () => {
    if (stopped()) return
    const t = now() - begin
    const p = Math.min(1, t / gesture.drawMs)
    if (t >= gesture.drawMs + gesture.holdMs) return fire('pointerup', 1)
    fire('pointermove', 1 - (1 - p) ** 2)
    requestAnimationFrame(move)
  }
  requestAnimationFrame(move)
}

export function BowPhoneReplay({ lead, gesture, targets, loopMs }: { lead: boolean; gesture: Gesture; targets: BowTarget[]; loopMs: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const { view, live } = useReplay(lead, PHONE_ARCHERS, loopMs, 60_000,
    () => createBowWorld({ seed: 1, playerIds: archers(PHONE_ARCHERS), targets }), () => {}, (world, matchId, clock) => playerFrame(world, ME, matchId, clock))
  const round = view?.round ?? 0
  useEffect(() => {
    if (!round) return
    let stopped = false
    const timer = setTimeout(() => {
      const el = holder.current?.querySelector<HTMLElement>('.bow-control')
      if (el) pull(el, gesture, () => stopped)
    }, PRESS_AT)
    return () => { stopped = true; clearTimeout(timer) }
  }, [round])
  if (!view) return <div class="harness-bow-phone" />
  const send = (msg: { t: string; input?: unknown }) => {
    if (msg.t === 'minigameInput' && live.current) bow.apply(live.current, ME, msg.input as BowInput)
  }
  return (
    <div class="harness-bow-phone" ref={holder}>
      <LinkContext.Provider value="online">
        <BowPlayer key={round} state={view.state} playerId={ME} connected frame={view.frame} now={now} send={send} ack={null} touches={[]} />
      </LinkContext.Provider>
    </div>
  )
}
