import { useEffect, useRef, useState } from 'preact/hooks'
import { ARM_DELAY_MS, BEAT_MISSES, BEAT_MS } from '../shared/protocol.ts'
import { finaleStep, finaleTiers, scoresStep, type FinaleStep, type ScoresStep } from '../shared/wall.ts'
import { setlistSpent } from '../shared/recap.ts'
import type { MinigameInputAck, ClientMsg, MinigameFrame, Night, Role, ScoresBeat, ServerMsg, State } from '../shared/protocol.ts'
import type { NameHint } from '../shared/name.ts'
import { actionFeedback } from './ui.ts'
import { freshTouches, type TimedTouch } from './ink.ts'
import { emptyPractice, practiceLobbyId, prunePractice, recordPractice, type PracticeFeedback } from './arrival-feedback.ts'
import { recordReaction, type TimedReaction } from './reactions.ts'
import { DRIFT_RESYNC_MS, PROBE_MS, adopt, backoff, drifted, heldBuzz, staleBuild, stalled, type Buzz, type Link, type Mark, type Sync } from './link.ts'

const SAMPLES = 7
const RESYNC_MS = 30_000
const RELOADED_FOR = 'reloadedFor'

export type SocketFixture = {
  state: State
  playerId?: string
  connected?: boolean
  link?: Link
  now: number
  frame?: MinigameFrame
  practice?: PracticeFeedback
  reactions?: TimedReaction[]
}

function estimate(samples: Sync[]): Sync {
  const best = [...samples]
    .sort((a, b) => a.rtt - b.rtt)
    .slice(0, Math.max(1, Math.ceil(samples.length / 2)))
  const offsets = best.map((s) => s.offset).sort((a, b) => a - b)
  return { offset: offsets[Math.floor(offsets.length / 2)], rtt: best[best.length - 1].rtt }
}

function reloadIfStale(serving: string): void {
  const own = document.querySelector('script[src^="/assets/"]')?.getAttribute('src')
  try {
    if (!staleBuild(own, serving, sessionStorage.getItem(RELOADED_FOR))) return
    sessionStorage.setItem(RELOADED_FOR, serving)
  } catch {
    return
  }
  location.reload()
}

export function useRoomClock(pausedAt: number | undefined, now: () => number): () => number {
  const held = useRef(pausedAt)
  held.current = pausedAt
  return () => held.current ?? now()
}

export function useSecondsLeft(until: number, now: () => number, frozen = false): number {
  const [, tick] = useState(0)
  const left = Math.max(0, Math.ceil((until - now()) / 1000))
  useEffect(() => {
    if (frozen || left <= 0) return
    const rem = until - now()
    if (rem <= 0) return
    const wait = Math.max(16, rem - (left - 1) * 1000 + 5)
    const id = setTimeout(() => tick((n) => n + 1), wait)
    return () => clearTimeout(id)
  }, [until, left, frozen])
  return left
}

export function useFinale(
  state: Pick<State, 'setlist' | 'grouping' | 'players' | 'teams' | 'scores'> | null | undefined,
  now: () => number,
  active: boolean,
): { step: FinaleStep; elapsed: number } {
  const spentAt = state && setlistSpent(state) ? state.setlist!.spentAt ?? -Infinity : undefined
  const tiers = spentAt === undefined ? [] : finaleTiers(state!)
  const [ticks, tick] = useState(0)
  const elapsed = spentAt === undefined ? 0 : now() - spentAt
  const { step, until } = finaleStep(tiers, elapsed)
  useEffect(() => {
    if (!active || spentAt === undefined || until === Infinity) return
    const t = setTimeout(() => tick((n) => n + 1), Math.max(0, until - (now() - spentAt)))
    return () => clearTimeout(t)
  }, [active, spentAt, until, ticks])
  return { step, elapsed }
}

export function useScores(beat: ScoresBeat | undefined, now: () => number, active: boolean): ScoresStep | 'over' {
  const [ticks, tick] = useState(0)
  const { step, until } = beat ? scoresStep(beat, now() - beat.at) : { step: 'over' as const, until: Infinity }
  useEffect(() => {
    if (!active || !beat || until === Infinity) return
    const t = setTimeout(() => tick((n) => n + 1), Math.max(0, until - (now() - beat.at)))
    return () => clearTimeout(t)
  }, [active, beat?.id, until, ticks])
  return step
}

export function useOpen(
  round: State['round'] | undefined,
  now: () => number,
  onOpen?: () => void,
  active = true,
): { open: boolean } {
  const armed = round?.phase === 'ARMED' || round?.phase === 'COLLECTING'
  const armedAt = round?.armedAt ?? 0
  const attemptId = round?.attemptId ?? ''
  const [openedFor, setOpenedFor] = useState('')
  const fire = useRef(onOpen)
  fire.current = onOpen

  useEffect(() => {
    if (!active) return
    if (!armed) return
    const go = () => {
      setOpenedFor(attemptId)
      fire.current?.()
    }
    const wait = Math.min(ARM_DELAY_MS, Math.max(0, armedAt - now()))
    if (wait <= 0) return go()
    const id = setTimeout(go, wait)
    return () => clearTimeout(id)
  }, [armed, attemptId, armedAt, active])

  return { open: armed && openedFor === attemptId }
}

export type SlotParams = {
  slot: string
  name: string
  team: 'sun' | 'moon' | ''
  station: string
}

export function slotParams(): SlotParams {
  if (typeof location === 'undefined') return { slot: '', name: '', team: '', station: '' }
  const p = new URLSearchParams(location.search)
  const team = p.get('team')
  return {
    slot: p.get('slot')?.trim() || '',
    name: p.get('name')?.trim() || '',
    team: team === 'sun' || team === 'moon' ? team : '',
    station: p.get('station')?.trim() || '',
  }
}

export function readStoredPlayer(slot: string): { id: string | null; name: string | null } {
  if (!slot) return { id: localStorage.getItem('playerId'), name: localStorage.getItem('playerName') }
  return {
    id: new URLSearchParams(location.search).get('id') ?? sessionStorage.getItem(`slot:${slot}:playerId`),
    name: sessionStorage.getItem(`slot:${slot}:playerName`),
  }
}

export function writeStoredPlayerId(slot: string, id: string): void {
  if (!slot) localStorage.setItem('playerId', id)
  else sessionStorage.setItem(`slot:${slot}:playerId`, id)
}

export function writeStoredPlayerName(slot: string, name: string): void {
  if (!slot) localStorage.setItem('playerName', name)
  else sessionStorage.setItem(`slot:${slot}:playerName`, name)
}

export function readStoredHostPin(slot: string): string | null {
  if (typeof localStorage === 'undefined') return null
  return slot ? sessionStorage.getItem(`slot:${slot}:hostPin`) : localStorage.getItem('hostPin')
}

export function writeStoredHostPin(slot: string, pin: string | null): void {
  if (typeof localStorage === 'undefined') return
  const store = slot ? sessionStorage : localStorage
  const key = slot ? `slot:${slot}:hostPin` : 'hostPin'
  if (pin) store.setItem(key, pin)
  else store.removeItem(key)
}

export type HostAuth = 'locked' | 'unlocked' | 'bad'

export function useSocket(role: Role, fixture?: SocketFixture) {
  const params = useRef(fixture ? { slot: '', name: '', team: '' as const, station: '' } : slotParams()).current
  const [state, setState] = useState<State | null>(fixture?.state ?? null)
  const [playerId, setPlayerId] = useState<string | null>(
    () => fixture?.playerId ?? readStoredPlayer(params.slot).id,
  )
  const [hostAuth, setHostAuth] = useState<HostAuth>(() => (fixture?.state.hostPanel ? 'unlocked' : 'locked'))
  const [link, setLink] = useState<Link>(fixture?.link ?? (fixture?.connected ? 'online' : 'connecting'))
  const [current, setCurrent] = useState(!!fixture?.state)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [actionResult, setActionResult] = useState<Extract<ServerMsg, { t: 'actionResult' }> | null>(null)
  const [minigameFrame, setMinigameFrame] = useState<MinigameFrame | null>(fixture?.frame ?? null)
  const [minigameAck, setMinigameAck] = useState<MinigameInputAck | null>(null)
  const [minigameTouches, setMinigameTouches] = useState<TimedTouch[]>([])
  const [practice, setPractice] = useState<PracticeFeedback>(() => fixture?.practice ?? emptyPractice())
  const lobbyId = useRef<string | undefined>(undefined)
  const [reactions, setReactions] = useState<TimedReaction[]>(() => fixture?.reactions ?? [])
  const nameHintListeners = useRef(new Set<(hint: NameHint) => void>())
  const onNameHint = useRef((fn: (hint: NameHint) => void) => {
    nameHintListeners.current.add(fn)
    return () => { nameHintListeners.current.delete(fn) }
  }).current
  const questionId = useRef<string | undefined>(undefined)

  const socket = useRef<WebSocket | null>(null)
  const clock = useRef<Sync>({ offset: Date.now() - performance.now(), rtt: Infinity })
  const ticked = useRef<Mark>({ at: performance.now(), wall: Date.now() })
  const now = (): number => {
    const at = performance.now()
    const wall = Date.now()
    const gap = stalled(ticked.current, at, wall)
    if (gap) clock.current = { ...clock.current, offset: clock.current.offset + gap }
    ticked.current = { at, wall }
    return at + clock.current.offset
  }
  const samples = useRef<Sync[]>([])
  const held = useRef<Buzz | null>(null)
  const night = useRef<Night | undefined>(undefined)
  const binaryListeners = useRef(new Set<(buf: ArrayBuffer) => void>())
  const lastBinary = useRef<ArrayBuffer | null>(null)
  const onBinaryFrame = useRef((fn: (buf: ArrayBuffer) => void) => {
    binaryListeners.current.add(fn)
    if (lastBinary.current) fn(lastBinary.current)
    return () => { binaryListeners.current.delete(fn) }
  }).current

  const send = (msg: ClientMsg): boolean => {
    if (fixture) return false
    if (msg.t === 'host' || msg.t === 'act') setActionMessage(null)
    if (msg.t === 'buzz') held.current = msg
    const s = socket.current
    if (!s || s.readyState !== WebSocket.OPEN) return msg.t === 'buzz'
    s.send(JSON.stringify(msg))
    return true
  }

  useEffect(() => {
    if (fixture) return
    let closed = false
    let attempt = 0
    let wasOnline = false
    const mark = () => ({ at: performance.now(), wall: Date.now() })
    const since = (m: { at: number; wall: number }) => Math.max(performance.now() - m.at, Date.now() - m.wall)
    let synced = { at: -Infinity, wall: -Infinity }
    let heard = mark()
    let retry: ReturnType<typeof setTimeout> | undefined
    let probe: ReturnType<typeof setTimeout> | undefined
    let resync: ReturnType<typeof setInterval> | undefined
    let watchdog: ReturnType<typeof setInterval> | undefined

    const ping = () => {
      synced = mark()
      samples.current = []
      for (let i = 0; i < SAMPLES; i++) {
        setTimeout(() => send({ t: 'ping', t0: performance.now() }), i * 30)
      }
    }

    const drop = (now: boolean) => {
      const ws = socket.current
      socket.current = null
      if (ws) {
        ws.onclose = ws.onerror = ws.onmessage = ws.onopen = null
        ws.close()
      }
      clearInterval(resync)
      clearInterval(watchdog)
      clearTimeout(probe)
      clearTimeout(retry)
      probe = undefined
      if (closed) return
      setLink(wasOnline ? 'reconnecting' : 'connecting')
      setCurrent(false)
      lobbyId.current = undefined
      setPractice(emptyPractice())
      questionId.current = undefined
      setReactions([])
      if (now) {
        attempt = 0
        connect()
      } else {
        retry = setTimeout(connect, backoff(attempt++))
      }
    }

    const connect = () => {
      if (closed) return
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(`${proto}//${location.host}/ws`)
      ws.binaryType = 'arraybuffer'
      socket.current = ws
      heard = mark()

      ws.onopen = () => {
        heard = mark()
        attempt = 0
        wasOnline = true
        setLink('online')
        const stored = readStoredPlayer(params.slot)
        const storedPin = role === 'player' ? readStoredHostPin(params.slot) : null
        const joinName = params.name || stored.name
        if (role !== 'player' || stored.id || (params.slot && joinName)) {
          send({
            t: 'hello',
            role,
            playerId: stored.id ?? undefined,
            name: joinName ?? undefined,
            rejoin: params.slot ? true : undefined,
            ...(storedPin ? { pin: storedPin } : {}),
          })
          if (held.current) send(held.current)
        }
        ping()
        resync = setInterval(ping, RESYNC_MS)
      }

      ws.onmessage = (ev) => {
        heard = mark()
        if (ev.data instanceof ArrayBuffer) {
          lastBinary.current = ev.data
          for (const fn of binaryListeners.current) fn(ev.data)
          return
        }
        const msg = JSON.parse(ev.data as string) as ServerMsg
        if (msg.t === 'night') night.current = msg.night
        else if (msg.t === 'state') {
          held.current = heldBuzz(held.current, msg.state.round.attemptId)
          setState({ ...msg.state, night: night.current })
          setCurrent(true)
          if (!msg.state.minigame) {
            setMinigameFrame(null)
            lastBinary.current = null
          }
          lobbyId.current = practiceLobbyId(msg.state)
          questionId.current = msg.state.round.questionId
          const ids = msg.state.players.map((p) => p.id)
          setPractice((f) => prunePractice(f, lobbyId.current, ids))
        }
        else if (msg.t === 'practiceBuzz') {
          const at = performance.now()
          setPractice((f) => recordPractice(f, msg.receipt, lobbyId.current, at))
        }
        else if (msg.t === 'reaction') {
          const at = performance.now()
          setReactions((list) => recordReaction(list, msg.receipt, questionId.current, at))
        }
        else if (msg.t === 'nameHint') {
          for (const fn of nameHintListeners.current) fn(msg.hint)
        }
        else if (msg.t === 'actionResult') {
          setActionMessage(actionFeedback(msg.action, msg.result))
          setActionResult(msg)
        }
        else if (msg.t === 'minigameFrame') setMinigameFrame(msg.frame)
        else if (msg.t === 'minigameAck') setMinigameAck(msg.ack)
        else if (msg.t === 'minigameTouch') {
          const at = performance.now()
          setMinigameTouches((list) => [...freshTouches(list, at), { ...msg.touch, at }])
        }
        else if (msg.t === 'welcome') {
          writeStoredPlayerId(params.slot, msg.playerId)
          setPlayerId(msg.playerId)
        } else if (msg.t === 'hostAuth') {
          if (msg.ok) {
            setHostAuth('unlocked')
          } else {
            const hadPin = !!readStoredHostPin(params.slot)
            writeStoredHostPin(params.slot, null)
            setHostAuth(hadPin ? 'bad' : 'locked')
          }
        } else if (msg.t === 'pong') {
          const t1 = performance.now()
          samples.current.push({
            rtt: t1 - msg.t0,
            offset: msg.serverTime - (msg.t0 + t1) / 2,
          })
          if (samples.current.length >= SAMPLES) {
            now()
            clock.current = adopt(clock.current, estimate(samples.current))
          }
        } else if (msg.t === 'beat') {
          if (drifted(now() - msg.now) && since(synced) >= DRIFT_RESYNC_MS) ping()
        } else if (msg.t === 'build') reloadIfStale(msg.entry)
      }

      ws.onclose = () => drop(false)
      ws.onerror = () => ws.close()
      watchdog = setInterval(() => {
        if (since(heard) >= BEAT_MS * BEAT_MISSES) drop(false)
      }, 1000)
    }

    const resume = () => {
      if (closed) return
      const ws = socket.current
      if (ws?.readyState !== WebSocket.OPEN) {
        if (ws?.readyState === WebSocket.CONNECTING && since(heard) < PROBE_MS) attempt = 0
        else drop(true)
        return
      }
      if (probe) return
      const before = heard
      ping()
      probe = setTimeout(() => {
        probe = undefined
        if (heard === before) drop(true)
      }, PROBE_MS)
    }
    const shown = () => {
      if (document.visibilityState === 'visible') resume()
    }

    document.addEventListener('visibilitychange', shown)
    window.addEventListener('pageshow', resume)
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    connect()
    return () => {
      closed = true
      document.removeEventListener('visibilitychange', shown)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
      drop(false)
    }
  }, [role, fixture])

  const unlockHost = (pin: string) => {
    const clean = pin.trim()
    if (!clean) return
    writeStoredHostPin(params.slot, clean)
    setHostAuth('locked')
    send({ t: 'unlockHost', pin: clean })
  }

  const lockHost = () => {
    writeStoredHostPin(params.slot, null)
    setHostAuth('locked')
    send({ t: 'lockHost' })
  }

  const clearHostAuth = () => setHostAuth((cur) => (cur === 'bad' ? 'locked' : cur))

  return {
    state: fixture ? fixture.state : state,
    playerId,
    hostAuth,
    unlockHost,
    lockHost,
    clearHostAuth,
    connected: link === 'online',
    link,
    current,
    actionMessage,
    actionResult,
    minigameFrame,
    onBinaryFrame,
    minigameAck,
    minigameTouches,
    practice,
    reactions,
    onNameHint,
    now: () => fixture?.now ?? now(),
    send,
  }
}
