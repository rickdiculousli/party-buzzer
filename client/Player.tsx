import { useEffect, useRef, useState } from 'preact/hooks'
import { readStoredHostPin, readStoredPlayer, slotParams, useFinale, useOpen, useRoomClock, useScores, useSecondsLeft, useSocket, writeStoredHostPin, writeStoredPlayerName, type SocketFixture } from './useSocket.ts'
import { Talk } from './Talk.tsx'
import { HostPinSheet, HostShade } from './HostShade.tsx'
import { colorForPlayer, placeLabel, rankClass, standings, windowAround } from './ui.ts'
import { settleMs } from './Spoken.tsx'
import { Nominate, nominates, PlayerDuel } from './PlayerDuel.tsx'
import { PlayerItems } from './PlayerItems.tsx'
import { finaleCalled, finalePlace, heldMoment, lastUp, mine as myScores, momentOf, phoneOf, scoresBeforeReveal, scoresOf, titleFor, type Revealing } from '../shared/wall.ts'
import { isPenalty, QUIZ_REACT_LABEL, REACT_COOLDOWN_MS, type Award, type QuizReactKind, type State } from '../shared/protocol.ts'
import { scoreKey } from '../shared/scoring.ts'
import { MINIGAMES } from './minigames.tsx'
import { Handover } from './Handover.tsx'
import { answerAct, everyoneAnswers, type AnswerValue } from '../shared/answers.ts'
import { LETTERS, pickGuarded } from '../shared/choice.ts'
import { atSummit } from '../shared/landslide.ts'
import { countRight } from '../shared/order.ts'
import { nameCount, namePeekAct, nameSayAct } from '../shared/name.ts'
import { linkPay } from '../shared/link.ts'
import { pinDistanceCodes } from '../shared/pin.ts'
import { ClimbFinish, ClimbPad } from './ClimbPad.tsx'
import { GuessPad } from './GuessPad.tsx'
import { OrderPad } from './OrderPad.tsx'
import { NamePad, type NamePadPreview } from './NamePad.tsx'
import { LinkLocked, LinkPad } from './LinkPad.tsx'
import { PinGlobe } from './PinGlobe.tsx'
import { prefetchAtlas } from './pin-atlas.ts'
import { usePauseVeil, useReboundHold, useRevealHold } from './useReveal.ts'
import { ArrivalPhone } from './ArrivalPhone.tsx'
import { TitlePhone } from './TitlePhone.tsx'
import { ScoresPhone, useCountedIn } from './ScoresPhone.tsx'
import { practiceLobbyId } from './arrival-feedback.ts'
import { usePracticeTime } from './usePractice.ts'
import { ScoreChange, useFlip, warmFonts } from './fx.tsx'
import { Buzzer, lostWhy } from './Buzzer.tsx'
import { LinkContext, Lamp } from './PlayerBar.tsx'
import { haptic } from './haptics.ts'
import { play, prefetchAudio, prime, setMix, unlock } from './sound.ts'
import { pressLag } from './link.ts'
import { VERDICT_NOTE_MS } from './board-cues.ts'

const SHORT_PX = 420

function useTold(round: State['round'] | undefined, instant: boolean): Award | undefined {
  const spoken = round?.spoken
  const spokenKey = spoken ? `${spoken.name}:${spoken.hit}:${spoken.transcript}` : ''
  const [toldKey, setToldKey] = useState('')
  useEffect(() => {
    if (!spokenKey || instant) return
    const t = setTimeout(() => setToldKey(spokenKey), settleMs(spoken!.transcript))
    return () => clearTimeout(t)
  }, [spokenKey, instant])
  return !spokenKey || instant || toldKey === spokenKey ? round?.award : undefined
}

export function StandingsDial({ state, playerId, held = false }: { state: State; playerId?: string | null; held?: boolean }) {
  const all = standings(state)
  const list = useRef<HTMLOListElement>(null)
  useFlip(list)
  const mine = playerId ? scoreKey(state, playerId) : undefined
  const { start, rows } = windowAround(all, all.findIndex((r) => r.key === mine))

  return (
    <div class={held ? 'dial is-held' : 'dial'} aria-label="Standings" data-review-id="phone:standings">
      <ol class="dial__list" ref={list}>
        {rows.map((r, i) => (
          <li key={r.key} data-key={r.key} data-review-id={`phone:standing:${r.key}`} class={`dial__row fx-pop${r.away ? ' is-away' : ''}${r.key === mine ? ' is-mine' : ''}`} style={{ '--id': r.color }}>
            <span class={`dial__rank ${rankClass(r)}`}>{placeLabel(r)}</span>
            <span class="dial__name">{r.label}</span>
            {r.away && <span class="chip chip--away">away</span>}
            <ScoreChange class="dial__score readout" score={r.score} />
          </li>
        ))}
      </ol>
    </div>
  )
}

function VerdictTap() {
  useEffect(() => { haptic('verdict') }, [])
  return null
}

export type PlayerPreview = {
  socket: SocketFixture
  practiceNow?: number
  open: boolean
  pressed: boolean
  revealing?: Revealing
  selected?: number
  namePreview?: NamePadPreview
}

function PickCountdown({ until, now, frozen }: { until: number; now: () => number; frozen?: boolean }) {
  const left = useSecondsLeft(until, now, frozen)
  return <p class="player__countdown" data-review-id="phone:countdown" data-left={Math.min(left, 4)} aria-label={`${left} seconds`}>{left}</p>
}

export function Player({ preview }: { preview?: PlayerPreview } = {}) {
  const params = useRef(preview ? { slot: '', name: '', team: '' as const, station: '' } : slotParams()).current
  const { state, playerId, hostAuth, unlockHost, lockHost, clearHostAuth, actionMessage, connected, link, now, send, minigameFrame, onBinaryFrame, minigameAck, minigameTouches, practice, onNameHint } = useSocket('player', preview?.socket)
  const pulseNow = usePracticeTime(practice, practiceLobbyId(state), preview?.practiceNow)
  const [name, setName] = useState(() => params.name || readStoredPlayer(params.slot).name || '')
  const [joinPin, setJoinPin] = useState(() => (preview ? '' : readStoredHostPin(params.slot) ?? ''))
  const [showJoinPin, setShowJoinPin] = useState(() => !preview && !!readStoredHostPin(params.slot))
  const [pinSheetOpen, setPinSheetOpen] = useState(false)
  const [ready, setReady] = useState(() => !!preview || (!!params.slot && !!params.name))
  const paused = state?.pausedAt !== undefined
  const clock = useRoomClock(state?.pausedAt, now)

  useEffect(() => {
    if (preview || hostAuth !== 'bad') return
    setJoinPin('')
    if (ready) setPinSheetOpen(true)
  }, [hostAuth, ready, preview])
  const returning = !!readStoredPlayer(params.slot).id
  const audio = useRef<AudioContext | null>(null)
  const wakeLock = useRef<WakeLockSentinel | null>(null)
  const micOk = useRef(false)
  const pressedAt = useRef(0)
  const collecting = useRef({ attemptId: '', at: 0 })
  const muted = !!state?.sound.muted
  useEffect(() => {
    if (!preview) setMix({ volume: 1, music: false, muted })
  }, [muted, preview])

  useEffect(() => {
    if (preview) return
    if (!ready) return
    const acquire = async () => {
      try {
        wakeLock.current = await navigator.wakeLock?.request('screen')
      } catch {
      }
    }
    void acquire()
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      void acquire()
      unlock()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      void wakeLock.current?.release()
    }
  }, [ready, preview])

  const round = state?.round
  const mine = round?.order.find((b) => b.playerId === playerId)
  const [pressedFor, setPressedFor] = useState(
    preview?.pressed ? (state?.round.attemptId ?? '') : '',
  )
  const key = state && playerId ? scoreKey(state, playerId) : playerId
  const barred = !!key && !!round?.lockedOut.includes(key)
  const frozen =
    !!state &&
    !!playerId &&
    state.effects.some(
      (e) =>
        e.kind === 'frozen' &&
        e.playerId === playerId &&
        e.attemptId === state.round.attemptId,
    )
  const seats = round?.buzzable ?? state?.duel?.seated
  const spectator = !!seats && !!playerId && !seats.includes(playerId)
  const nameOf = (id: string) => state?.players.find((p) => p.id === id)?.name ?? '?'
  const pairNames = state?.duel?.seated?.map(nameOf)
  const rival = state?.duel?.seated?.includes(playerId ?? '') ? state.duel.seated.find((id) => id !== playerId) : undefined

  const hold = useRevealHold(round, clock, !preview, paused)
  const holding = preview ? preview.revealing : hold
  const told = useTold(round, !!preview)
  const before = useRef<State['scores']>()
  if (state && !holding) before.current = state.scores
  const shownState = state && holding ? { ...state, scores: before.current ?? scoresBeforeReveal(state) } : state
  const score = key ? shownState?.scores[key] ?? 0 : 0
  const armed = round?.phase === 'ARMED' || round?.phase === 'COLLECTING'
  const pressed = !!round && pressedFor === round.attemptId && !!round.attemptId

  const opening = useOpen(round, clock, () => {
    if (preview || !ready || paused) return
    if (barred || frozen || spectator || everyoneAnswers(round?.kind)) return
    haptic('open')
    play('phone-open')
  }, !preview && !paused)
  const open = preview?.open ?? opening.open

  const ownMiss = useRef(preview ? '' : (sessionStorage.getItem('ownMiss') ?? ''))
  if (round && playerId && isPenalty(round.award) && round.award?.playerId === playerId && ownMiss.current !== round.questionId) {
    ownMiss.current = round.questionId
    if (!preview) sessionStorage.setItem('ownMiss', round.questionId)
  }
  const team = state?.grouping === 'teams' ? state.teams.find((t) => t.id === key) : undefined
  const teamMissed = barred && team && ownMiss.current !== round?.questionId ? team.name : undefined

  const out = barred && (!round?.award || !!told)
  const outHeard = useRef(false)
  useEffect(() => {
    if (!barred) outHeard.current = false
    if (preview || !ready || !out || outHeard.current) return
    outHeard.current = true
    haptic('out')
    play('phone-out', { offsetMs: VERDICT_NOTE_MS })
  }, [barred, out, ready, preview])

  const won = mine?.leader === true
  const right = won && !!told && !isPenalty(told)
  useEffect(() => {
    if (preview || !ready || !right) return
    haptic('award')
    play('phone-award', { offsetMs: VERDICT_NOTE_MS })
  }, [right, ready, preview])
  const up = won && round?.phase === 'LOCKED'
  useEffect(() => {
    if (preview || !ready || !up) return
    haptic('up')
    play('phone-up')
  }, [up, round?.attemptId, ready, preview])

  useEffect(() => {
    if (preview) return
    warmFonts()
    prefetchAudio('phone')
  }, [preview])

  const wantsPinMap = round?.kind === 'pin' || round?.nextKind === 'pin'
  useEffect(() => {
    if (!wantsPinMap) return
    prefetchAtlas('110m')
    prefetchAtlas('50m')
  }, [wantsPinMap])

  useEffect(() => {
    if (preview || !ready || !connected || playerId) return
    const savedPin = readStoredHostPin(params.slot)
    send({ t: 'hello', role: 'player', name: name.trim(), ...(savedPin ? { pin: savedPin } : {}) })
  }, [ready, connected, playerId, preview])

  const join = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    writeStoredPlayerName(params.slot, trimmed)
    const pin = showJoinPin ? joinPin.trim() : ''
    if (pin) writeStoredHostPin(params.slot, pin)
    audio.current = unlock()
    prime('phone-open', 'phone-press', 'phone-up', 'phone-award', 'phone-out', 'phone-refuse')
    play('phone-press')
    haptic('press')
    void navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((s) => {
        micOk.current = true
        for (const t of s.getTracks()) t.stop()
      })
      .catch(() => {})
    if (returning) send({ t: 'hello', role: 'player', playerId: playerId ?? undefined, name: trimmed, rejoin: removed, ...(pin ? { pin } : {}) })
    setReady(true)
  }

  const removed = !preview && !!state && !!playerId && !state.players.some((p) => p.id === playerId)
  const joining = !ready || (removed && !params.slot)

  useEffect(() => {
    if (preview || !params.slot || !connected || !removed) return
    send({ t: 'hello', role: 'player', playerId: playerId ?? undefined, name: params.name || name.trim(), rejoin: true })
  }, [preview, params.slot, params.name, connected, removed, playerId, name])

  useEffect(() => {
    if (preview || !params.slot || !playerId) return
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'seat-ready', slot: params.slot, playerId }, location.origin)
    }
  }, [preview, params.slot, playerId])

  useEffect(() => {
    if (preview || !params.slot || !params.team || !playerId || !connected) return
    const mg = state?.minigame
    if (!mg || !MINIGAMES[mg.id].picksTeams || mg.phase !== 'ready') return
    const lobby = mg.lobby
    if (lobby?.teams[playerId] !== params.team) {
      send({ t: 'minigameLobby', change: { do: 'join', team: params.team } })
      return
    }
    if (params.station && lobby?.stations?.[playerId] !== params.station) {
      send({ t: 'minigameLobby', change: { do: 'station', station: params.station } })
    }
  }, [preview, params.slot, params.team, params.station, playerId, connected, state?.minigame])

  const sheet = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const view = window.visualViewport
    if (preview || !joining || !view) return
    const fit = () => {
      if (view.height > 0) sheet.current?.style.setProperty('--vvh', `${view.height}px`)
      sheet.current?.toggleAttribute('data-short', view.height < SHORT_PX)
    }
    fit()
    view.addEventListener('resize', fit)
    return () => view.removeEventListener('resize', fit)
  }, [joining, preview])

  if (joining) {
    const typed = name.trim()
    return (
      <form class="join" ref={sheet} onSubmit={(e) => { e.preventDefault(); join() }}>
        <h1 class="join__sign fx-neon">Party<br /><span>Buzzer</span></h1>
        <input
          class="input join__name"
          placeholder="Your name"
          aria-label="Your name"
          value={name}
          maxLength={20}
          autocomplete="off"
          autocapitalize="words"
          enterkeyhint="go"
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
        />
        <Buzzer
          id="phone:join"
          look={typed ? 'primary' : 'waiting'}
          label={returning && typed ? `Play as ${typed}` : 'Join the game'}
          sub={!typed ? 'Type your name to join' : removed ? 'The host removed you. Tap to join again' : returning ? 'Your score is waiting. Tap to turn the sound on' : 'Tap to join and turn the sound on'}
          live={!!typed}
          quiet
          submit
        />
        {!preview && (
          <div class="join__host">
            {showJoinPin ? (
              <div class="join__pin-row">
                <input
                  class="input join__pin"
                  type="password"
                  inputmode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  placeholder="Host PIN"
                  aria-label="Host PIN"
                  value={joinPin}
                  onInput={(e) => setJoinPin((e.target as HTMLInputElement).value.replace(/\s+/g, ''))}
                />
                <button class="btn btn--ghost" type="button" onClick={() => { setShowJoinPin(false); setJoinPin(''); clearHostAuth(); writeStoredHostPin(params.slot, null) }}>Cancel</button>
              </div>
            ) : (
              <button class="join__host-toggle" type="button" onClick={() => { clearHostAuth(); setShowJoinPin(true) }}>
                Host controls (PIN)
              </button>
            )}
            {hostAuth === 'bad' && <p class="host-pin__err" role="alert">Wrong PIN. Check /host or the terminal.</p>}
          </div>
        )}
      </form>
    )
  }

  const pauseVeil = usePauseVeil(paused, !!preview)
  const pausedOverlay = pauseVeil.shown ? (
    <div
      class={pauseVeil.open ? (preview ? 'phone-paused is-open is-instant' : 'phone-paused is-open') : 'phone-paused'}
      data-overlap
      role="status"
      aria-hidden={!paused}
    >
      <div class="phone-paused__card">
        <span class="eyebrow">Break</span>
        <p class="phone-paused__title">Paused</p>
        <p class="phone-paused__sub">{state?.hostPanel ? 'Tap Play above to resume' : 'Waiting for host to resume'}</p>
      </div>
    </div>
  ) : null

  const hostOverlay = (
    <>
      {state?.hostPanel && (
        <HostShade state={state} send={send} actionMessage={actionMessage} onLock={lockHost} />
      )}
      {!preview && !state?.hostPanel && (
        <button type="button" class="player__host-fab" data-overlap onClick={() => setPinSheetOpen(true)}>
          Host
        </button>
      )}
      {!preview && (
        <HostPinSheet
          open={pinSheetOpen}
          auth={hostAuth}
          onSubmit={unlockHost}
          onClose={() => setPinSheetOpen(false)}
          onClear={clearHostAuth}
        />
      )}
    </>
  )

  if (state?.minigame && state.minigame.phase !== 'ready') {
    const Surface = MINIGAMES[state.minigame.id].player
    return <>
      <Handover side="match" id={state.minigame.matchId} phone still={!!preview}><LinkContext.Provider value={link}>
        <Surface key={state.minigame.matchId} state={state} playerId={playerId} connected={connected} frame={minigameFrame} now={clock} send={send} ack={minigameAck} touches={minigameTouches} pressed={preview?.pressed} onBinaryFrame={preview ? undefined : onBinaryFrame} />
      </LinkContext.Provider></Handover>
      {pausedOverlay}
      {hostOverlay}
    </>
  }

  const choice = everyoneAnswers(round?.kind)
  const myAnswer = playerId ? round?.answers?.[playerId] : undefined
  const myLink = playerId ? round?.link?.locks[playerId] : undefined
  const sent = useRef<{ window: string; value: AnswerValue | null; draft?: true }>()
  const windowKey = `${round?.questionId}:${round?.window}`
  const answer = (value: AnswerValue | null, draft?: true) => {
    sent.current = { window: windowKey, value, draft }
    return send(answerAct(round, value, draft))
  }
  useEffect(() => {
    const last = sent.current
    const missing = round?.kind === 'link' ? !myLink : last?.value !== myAnswer
    if (!paused && connected && last?.window === windowKey && missing) answer(last.value, last.draft)
  }, [paused, connected])
  const [picked, setPicked] = useState<{ q: string; index: number } | null>(null)
  const choiceOpened = useRef<{ q: string; at: number }>({ q: '', at: -Infinity })
  const selected = preview?.selected !== undefined
    ? preview.selected
    : picked && picked.q === round?.questionId
      ? picked.index
      : null
  const selectOption = (i: number) => {
    if (preview || paused) return
    if (pickGuarded(choiceOpened.current.at, performance.now())) return
    const shut = round?.closesAt !== undefined && clock() >= round.closesAt
    if (shut) {
      haptic('refuse')
      play('phone-refuse')
      return
    }
    setPicked({ q: round?.questionId ?? '', index: i })
    haptic('pick')
    answer(i, true)
  }
  const lockPick = () => {
    if (preview || paused) return
    const shut = round?.closesAt !== undefined && clock() >= round.closesAt
    if (selected === null || shut) {
      haptic('refuse')
      play('phone-refuse')
      return
    }
    haptic('pick')
    play('phone-press')
    answer(selected)
  }
  const guess = (n: number) => {
    if (preview || paused) return
    answer(n)
    haptic('pick')
    play('phone-press')
  }

  const practiceBuzz = () => {
    const lobbyId = practiceLobbyId(state)
    if (preview || paused || !connected || lobbyId === undefined) return
    send({ t: 'practiceBuzz', lobbyId })
    haptic('press')
    play('phone-press')
  }

  const [coolingUntil, setCoolingUntil] = useState(0)
  const cooling = coolingUntil > now()
  useEffect(() => {
    if (!cooling) return
    const id = setTimeout(() => setCoolingUntil(0), Math.max(0, coolingUntil - now()))
    return () => clearTimeout(id)
  }, [coolingUntil])
  const reactWith = (kind: QuizReactKind) => {
    if (preview || paused || !connected || cooling) return
    send({ t: 'react', kind })
    setCoolingUntil(now() + REACT_COOLDOWN_MS + 250)
    haptic('pick')
  }

  const buzz = (e?: { timeStamp: number }) => {
    if (preview || paused) return
    if (!open || barred || pressed || frozen || spectator || choice) return
    const lag = pressLag(performance.now(), e?.timeStamp)
    if (!send({ t: 'buzz', at: now() - lag, attemptId: round?.attemptId ?? '' })) return
    pressedAt.current = performance.now() - lag
    setPressedFor(round?.attemptId ?? '')
    haptic('press')
    play('phone-press')
  }

  const scoresStep = useScores(state?.scoresBeat, clock, !preview && !paused)
  const reached = state
    ? momentOf(state, { open, settled: true, retired: true, scoresStep })
    : ('idle:welcome' as const)
  const moment = heldMoment(reached, holding)
  const missHeld = useReboundHold(state, true, !preview && !paused) && !pressed
  const guessingClosed = !!holding || round?.truth !== undefined || (round?.window !== undefined && round.closesAt !== undefined && clock() >= round.closesAt)
  const place = shownState && key ? finalePlace(shownState, key) : undefined
  const finale = useFinale(state, clock, !preview && !paused).step
  const beat = state ? scoresOf(state) : null
  const countedIn = useCountedIn(beat, key, scoresStep)
  const called = place !== undefined && finaleCalled(finale, place)
  const dialHeld = moment === 'idle:finale' && finale !== 1
  const me = state?.players.find((p) => p.id === playerId)
  const title = state ? titleFor(state, moment) : null
  const { label, sub, mood, talk, tone, react } = phoneOf(moment, {
    frozen,
    barred,
    spectator,
    locked: round?.phase === 'LOCKED',
    scored: !!round?.award,
    dead: state?.round.buzzable?.length === 0,
    pairNames,
    won,
    deltaMs: mine?.deltaMs,
    pressed,
    armed,
    open,
    judging: !!round?.judge,
    place,
    called,
    next: round?.value,
    nextKind: round?.nextKind,
    last: !!state && lastUp(state),
    answer: myAnswer,
    orderRight: round?.kind === 'order' && round.truth !== undefined ? countRight(myAnswer, round.truth) : undefined,
    pinKm: round?.kind === 'pin' && round.truth !== undefined && myAnswer !== undefined ? (pinDistanceCodes(myAnswer, round.truth) ?? undefined) : undefined,
    pinLabel: round?.pin?.label,
    summit: !!playerId && atSummit(round?.climb, playerId),
    named: playerId ? nameCount(round?.named, playerId) : undefined,
    linkText: myLink?.text,
    linkPay: myLink && round ? linkPay(round.value, myLink.shown) : undefined,
    linkAnswer: round?.answer ?? round?.link?.answer,
    linkHit: !!playerId && !!round?.link?.hits?.[playerId],
    choices: round?.choices,
    unit: round?.unit,
    plain: !!round?.plain,
    closed: guessingClosed,
    truth: round?.truth,
    paid: playerId ? round?.paid?.[playerId] : undefined,
    nearest: round?.nearest,
    value: round?.value,
    awardPoints: round?.award && !round.award.penalty ? round.award.points : undefined,
    told: told && told.name !== me?.name ? told : undefined,
    duel: !!state?.duel?.seated,
    teamMissed,
    answerShown: !!(round?.answerShown || round?.answer),
    rival: rival && nameOf(rival),
    missHeld,
    waits: title?.waits,
    gain: beat && key ? myScores(beat, key)?.gain : undefined,
  })

  const naming = moment === 'name:naming' && !!state?.readingActive && !!round?.named && !!playerId && !frozen && !spectator && !guessingClosed
  const dial = !!shownState && moment !== 'block:scores' && !naming
  const ranked = dial && !dialHeld && !!key && standings(shownState).some((r) => r.key === key)
  const climbing = moment === 'landslide:climbing' && !!round?.climb && !!playerId && !frozen && !spectator
  const climbOver = moment === 'landslide:reveal' && !!round?.climb && !!playerId && !frozen && !spectator
  const linking = moment === 'link:playing' && !!round?.link && !!playerId && !frozen && !spectator
  const question = climbing || climbOver || naming || linking ? undefined : round?.fragments?.join(' ') || state?.typed
  const can = open && !barred && !pressed && !frozen && !spectator && !choice
  const dead = round?.buzzable?.length === 0
  const racing = armed && !barred && !frozen && !spectator && !choice
  const pickingChoice = moment === 'choice:picking' && myAnswer === undefined && !holding && !frozen && !spectator
  if (pickingChoice && choiceOpened.current.q !== (round?.questionId ?? '')) {
    choiceOpened.current = { q: round?.questionId ?? '', at: performance.now() }
  }
  if (!pickingChoice && choiceOpened.current.q) {
    choiceOpened.current = { q: '', at: -Infinity }
  }
  const nominating = moment === 'duel:nominating' && !!state && nominates(state)
  const look = mood === 'barred' && !barred && !frozen && !spectator && !dead && !choice ? 'waiting' : mood
  if (round?.phase === 'COLLECTING' && collecting.current.attemptId !== round.attemptId)
    collecting.current = { attemptId: round.attemptId, at: performance.now() }
  const counted = collecting.current.attemptId === round?.attemptId ? collecting.current.at : Infinity
  const since = !pressed || !armed ? undefined : Math.min(pressedAt.current, counted)
  const LobbyPhone = state?.minigame && MINIGAMES[state.minigame.id].lobbyPhone
  if (title && state && LobbyPhone) return <>
    <Handover side="stage" phone still={!!preview}><LinkContext.Provider value={link}><LobbyPhone state={state} card={title} playerId={playerId} link={link} send={send} /></LinkContext.Provider></Handover>
    {pausedOverlay}
    {hostOverlay}
  </>
  if (title && state) return <>
    <Handover side="stage" phone still={!!preview}><LinkContext.Provider value={link}><TitlePhone state={state} card={title} playerId={playerId} link={link} score={score} still={!!preview} send={send} /></LinkContext.Provider></Handover>
    {pausedOverlay}
    {hostOverlay}
  </>

  const stage = (
    <LinkContext.Provider value={link}>
    <main class="player" data-review-id="phone:root" data-paused={paused ? 'true' : undefined} data-mood={paused ? 'waiting' : look} data-tone={paused ? undefined : tone} data-link={link}>
      <div class="player__bar" data-review-id="phone:identity">
        <span
          class="player__name"
          style={{ '--id': state && playerId ? colorForPlayer(state, playerId) : undefined }}
        >
          {me?.name ?? name.trim()}
        </span>
        <Lamp />
        {!ranked && !naming && (moment === 'block:scores' && beat && key
          ? <span class="player__score readout">{countedIn ? score : score - (myScores(beat, key)?.gain ?? 0)}</span>
          : <ScoreChange class="player__score readout" score={score} />)}
      </div>

      {dial && <StandingsDial state={shownState} playerId={playerId} held={dialHeld} />}

      {state?.arrival?.kind === 'lobby' && state ? (
        <ArrivalPhone
          state={state}
          playerId={playerId}
          link={link}
          still={!!preview}
          feedback={practice}
          pulseNow={pulseNow}
          onPractice={practiceBuzz}
        />
      ) : moment === 'block:scores' && beat && scoresStep !== 'over' ? (
        <ScoresPhone scores={beat} scoreKey={key} step={scoresStep} team={state?.grouping === 'teams'} />
      ) : (
        <>
        {round?.image && <img class="player__image" data-review-id="phone:image" src={round.image} alt="" />}
        {!climbing && !climbOver && !naming && !linking && (question || (state?.mirrorFragments && !round?.image)) && (
          <p class="player__question" data-review-id="phone:question"><span>{question}</span></p>
        )}

        {state && <PlayerDuel state={state} playerId={playerId} />}

        {moment === 'choice:picking' && (round?.closesAt !== undefined && !holding
          ? <PickCountdown until={round.closesAt} now={clock} frozen={!!preview || paused} />
          : <p class="player__countdown is-stowed" aria-hidden="true">0</p>)}
        {moment === 'closest:guessing' && round?.closesAt !== undefined && (
          <PickCountdown until={round.closesAt} now={clock} frozen={!!preview || paused} />
        )}
        {moment === 'order:ordering' && (round?.closesAt !== undefined && !holding && myAnswer === undefined
          ? <PickCountdown until={round.closesAt} now={clock} frozen={!!preview || paused} />
          : <p class="player__countdown is-stowed" aria-hidden="true">0</p>)}
        {moment === 'pin:pinning' && (round?.closesAt !== undefined && !holding && myAnswer === undefined
          ? <PickCountdown until={round.closesAt} now={clock} frozen={!!preview || paused} />
          : <p class="player__countdown is-stowed" aria-hidden="true">0</p>)}

        {pickingChoice ? (
          <div class="player__choice-panel" data-review-id="phone:choices">
            <div class="player__choices">
              {round!.choices!.map((c, i) => (
                <button
                  key={i}
                  class={selected === i ? 'choice__cell player__choice is-selected' : 'choice__cell player__choice'}
                  aria-pressed={selected === i}
                  onClick={() => selectOption(i)}
                >
                  <span class="choice__letter">{LETTERS[i]}</span>
                  <span class="choice__option">{c}</span>
                </button>
              ))}
            </div>
            <button
              class={selected === null ? 'btn btn--major player__lock' : 'btn btn--major btn--primary player__lock'}
              data-review-id="phone:lock"
              aria-disabled={selected === null}
              onClick={lockPick}
            >
              {selected === null ? 'Tap an option' : `Lock in ${LETTERS[selected]}`}
            </button>
          </div>
        ) : moment === 'closest:guessing' && myAnswer === undefined && !guessingClosed && !frozen && !spectator ? (
          <GuessPad key={round?.questionId} unit={round?.unit} plain={!!round?.plain} onDraft={(n) => !preview && answer(n, true)} onGuess={guess} />
        ) : moment === 'order:ordering' && !!round?.ordering && !!playerId && !frozen && !spectator ? (
          <OrderPad
            key={round.questionId}
            round={round}
            playerId={playerId}
            now={clock}
            paused={paused}
            closed={guessingClosed}
            still={!!preview}
            onDraft={(v) => { if (!preview && !paused) answer(v, true) }}
            onLock={(v) => { if (!preview && !paused) answer(v) }}
          />
        ) : moment === 'pin:pinning' && !!round && !!playerId && !frozen && !spectator ? (
          <PinGlobe
            key={round.questionId}
            round={round}
            playerId={playerId}
            color={state ? colorForPlayer(state, playerId) : 'var(--tungsten)'}
            now={clock}
            connected={connected}
            paused={paused}
            closed={guessingClosed}
            still={!!preview}
            onDraft={(v) => { if (!preview && !paused) answer(v, true) }}
            onLock={(v) => { if (!preview && !paused) answer(v) }}
          />
        ) : climbing ? (
          <ClimbPad key={round!.questionId} round={round!} playerId={playerId!} now={clock} onSide={(side) => { if (!preview && !paused) answer(side) }} />
        ) : climbOver ? (
          <ClimbFinish round={round!} playerId={playerId!} />
        ) : naming && state ? (
          <NamePad
            key={round!.questionId}
            round={round!}
            players={state.players}
            playerId={playerId!}
            colorOf={(id) => colorForPlayer(state, id)}
            now={clock}
            paused={paused}
            still={!!preview}
            connected={connected}
            onNameHint={onNameHint}
            preview={preview?.namePreview}
            onPeek={(seq, text) => { if (!preview && !paused) send(namePeekAct(round, seq, text)) }}
            onSay={(seq, text) => (!preview && !paused ? send(nameSayAct(round, seq, text)) : false)}
          />
        ) : linking && myLink ? (
          <LinkLocked text={myLink.text ?? ''} pay={linkPay(round!.value, myLink.shown)} />
        ) : linking ? (
          <LinkPad
            key={round!.questionId}
            link={round!.link!}
            value={round!.value}
            closesAt={round!.closesAt}
            now={clock}
            paused={paused}
            preview={!!preview}
            onDraft={(text) => { if (!preview && !paused) answer(text, true) }}
            onLock={(text) => { if (!preview && !paused) answer(text) }}
          />
        ) : nominating ? (
          <Nominate state={state} playerId={playerId} send={send} />
        ) : talk && !paused ? (
          <Talk
            playerId={playerId}
            until={round?.judge?.until}
            capSec={state?.answerWindowSec ?? 0}
            now={clock}
            ctx={audio.current}
            micOk={micOk.current}
            lost={lostWhy(link)}
            serverChecking={!!round?.judge?.checking}
            serverFinal={!!round?.judge?.final}
            onTalking={(active) => { if (!preview && !paused) send({ t: 'talking', active }) }}
          />
        ) : (
          <Buzzer
            id="phone:buzzer"
            look={look}
            tone={tone}
            label={label}
            sub={sub}
            lost={lostWhy(link, pressed)}
            live={can && !paused}
            latched={pressed && armed}
            since={since}
            wobble={frozen}
            still={!!preview || paused}
            onPress={buzz}
          />
        )}

        {(!choice || react) && !nominating && (
          <div class={!paused && react && !racing ? 'react-row' : 'react-row is-stowed'} data-review-id="phone:reactions">
            {(Object.keys(QUIZ_REACT_LABEL) as QuizReactKind[]).map((kind) => (
              <button key={kind} class="btn" disabled={cooling || paused} onClick={() => reactWith(kind)}>
                {QUIZ_REACT_LABEL[kind]}
              </button>
            ))}
          </div>
        )}

        {mood === 'verdict' && !preview && <VerdictTap key={`${label}:${sub}`} />}

        {state && !paused && <PlayerItems state={state} playerId={playerId} send={send} />}
        </>
      )}
    </main>
    </LinkContext.Provider>
  )
  return <><Handover side="stage" phone still={!!preview}>{stage}</Handover>{pausedOverlay}{hostOverlay}</>
}
