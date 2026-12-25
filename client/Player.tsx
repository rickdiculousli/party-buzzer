import { useEffect, useRef, useState } from 'preact/hooks'
import { readStoredPlayer, slotParams, useFinale, useOpen, useScores, useSecondsLeft, useSocket, writeStoredPlayerName, type SocketFixture } from './useSocket.ts'
import { Talk } from './Talk.tsx'
import { colorForPlayer, placeLabel, rankClass, standings, windowAround } from './ui.ts'
import { settleMs } from './Spoken.tsx'
import { Nominate, nominates, PlayerDuel } from './PlayerDuel.tsx'
import { PlayerItems } from './PlayerItems.tsx'
import { finaleCalled, finalePlace, heldMoment, lastUp, mine as myScores, momentOf, phoneOf, scoresBeforeReveal, scoresOf, titleFor, type Revealing } from '../shared/wall.ts'
import { isPenalty, QUIZ_REACT_LABEL, REACT_COOLDOWN_MS, type Award, type QuizReactKind, type State } from '../shared/protocol.ts'
import { scoreKey } from '../shared/scoring.ts'
import { MINIGAMES } from './minigames.tsx'
import { Handover } from './Handover.tsx'
import { LETTERS, pickGuarded } from '../shared/choice.ts'
import { GuessPad } from './GuessPad.tsx'
import { useReboundHold, useRevealHold } from './useReveal.ts'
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
}

function PickCountdown({ until, now }: { until: number; now: () => number }) {
  const left = useSecondsLeft(until, now)
  return <p class="player__countdown" data-review-id="phone:countdown" data-left={Math.min(left, 4)} aria-label={`${left} seconds`}>{left}</p>
}

export function Player({ preview }: { preview?: PlayerPreview } = {}) {
  const params = useRef(preview ? { slot: '', name: '', team: '' as const, station: '' } : slotParams()).current
  const { state, playerId, connected, link, now, send, minigameFrame, onBinaryFrame, minigameAck, minigameTouches, practice } = useSocket('player', preview?.socket)
  const pulseNow = usePracticeTime(practice, practiceLobbyId(state), preview?.practiceNow)
  const [name, setName] = useState(() => params.name || readStoredPlayer(params.slot).name || '')
  const [ready, setReady] = useState(() => !!preview || (!!params.slot && !!params.name))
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

  const hold = useRevealHold(round, now, !preview)
  const holding = preview ? preview.revealing : hold
  const told = useTold(round, !!preview)
  const before = useRef<State['scores']>()
  if (state && !holding) before.current = state.scores
  const shownState = state && holding ? { ...state, scores: before.current ?? scoresBeforeReveal(state) } : state
  const score = key ? shownState?.scores[key] ?? 0 : 0
  const armed = round?.phase === 'ARMED' || round?.phase === 'COLLECTING'
  const pressed = !!round && pressedFor === round.attemptId && !!round.attemptId

  const opening = useOpen(round, now, () => {
    if (preview || !ready) return
    if (barred || frozen || spectator || round?.kind === 'choice' || round?.kind === 'closest') return
    haptic('open')
    play('phone-open')
  }, !preview)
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

  useEffect(() => {
    if (preview || !ready || !connected || playerId) return
    send({ t: 'hello', role: 'player', name: name.trim() })
  }, [ready, connected, playerId, preview])

  const join = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    writeStoredPlayerName(params.slot, trimmed)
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
    if (returning) send({ t: 'hello', role: 'player', playerId: playerId ?? undefined, name: trimmed, rejoin: removed })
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
      </form>
    )
  }

  if (state?.minigame && state.minigame.phase !== 'ready') {
    const Surface = MINIGAMES[state.minigame.id].player
    return <Handover side="match" id={state.minigame.matchId} phone still={!!preview}><LinkContext.Provider value={link}>
      <Surface key={state.minigame.matchId} state={state} playerId={playerId} connected={connected} frame={minigameFrame} now={now} send={send} ack={minigameAck} touches={minigameTouches} pressed={preview?.pressed} onBinaryFrame={preview ? undefined : onBinaryFrame} />
    </LinkContext.Provider></Handover>
  }

  const choice = round?.kind === 'choice' || round?.kind === 'closest'
  const myPick = playerId ? round?.picks?.[playerId] : undefined
  const [picked, setPicked] = useState<{ q: string; index: number } | null>(null)
  const choiceOpened = useRef<{ q: string; at: number }>({ q: '', at: -Infinity })
  const selected = preview?.selected !== undefined
    ? preview.selected
    : picked && picked.q === round?.questionId
      ? picked.index
      : null
  const selectOption = (i: number) => {
    if (preview) return
    if (pickGuarded(choiceOpened.current.at, performance.now())) return
    const shut = round?.closesAt !== undefined && now() >= round.closesAt
    if (shut) {
      haptic('refuse')
      play('phone-refuse')
      return
    }
    setPicked({ q: round?.questionId ?? '', index: i })
    haptic('pick')
    send({ t: 'act', act: 'draftPick', data: i })
  }
  const lockPick = () => {
    if (preview) return
    const shut = round?.closesAt !== undefined && now() >= round.closesAt
    if (selected === null || shut) {
      haptic('refuse')
      play('phone-refuse')
      return
    }
    haptic('pick')
    play('phone-press')
    send({ t: 'act', act: 'pick', data: selected })
  }
  const myGuess = playerId ? round?.guesses?.[playerId] : undefined
  const guess = (n: number) => {
    if (preview) return
    send({ t: 'act', act: 'guess', data: n })
    haptic('pick')
    play('phone-press')
  }

  const practiceBuzz = () => {
    const lobbyId = practiceLobbyId(state)
    if (preview || !connected || lobbyId === undefined) return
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
    if (preview || !connected || cooling) return
    send({ t: 'react', kind })
    setCoolingUntil(now() + REACT_COOLDOWN_MS + 250)
    haptic('pick')
  }

  const buzz = (e?: { timeStamp: number }) => {
    if (preview) return
    if (!open || barred || pressed || frozen || spectator || choice) return
    const lag = pressLag(performance.now(), e?.timeStamp)
    if (!send({ t: 'buzz', at: now() - lag, attemptId: round?.attemptId ?? '' })) return
    pressedAt.current = performance.now() - lag
    setPressedFor(round?.attemptId ?? '')
    haptic('press')
    play('phone-press')
  }

  const scoresStep = useScores(state?.scoresBeat, now, !preview)
  const reached = state
    ? momentOf(state, { open, settled: true, retired: true, scoresStep })
    : ('idle:welcome' as const)
  const moment = heldMoment(reached, holding)
  const missHeld = useReboundHold(state, true, !preview) && !pressed
  const guessingClosed = !!holding || round?.truth !== undefined || (!!round?.guessing && now() >= round.guessing.closesAt)
  const place = shownState && key ? finalePlace(shownState, key) : undefined
  const finale = useFinale(state, now, !preview).step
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
    pick: myPick,
    choices: round?.choices,
    correct: round?.correct,
    guess: myGuess,
    unit: round?.guessing?.unit,
    plain: !!round?.guessing?.plain,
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

  const dial = !!shownState && moment !== 'block:scores'
  const ranked = dial && !dialHeld && !!key && standings(shownState).some((r) => r.key === key)
  const question = round?.fragments?.join(' ') || state?.typed
  const can = open && !barred && !pressed && !frozen && !spectator && !choice
  const dead = round?.buzzable?.length === 0
  const racing = armed && !barred && !frozen && !spectator && !choice
  const pickingChoice = moment === 'choice:picking' && myPick === undefined && !holding && !frozen && !spectator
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
  if (title && state && LobbyPhone) return <Handover side="stage" phone still={!!preview}><LinkContext.Provider value={link}><LobbyPhone state={state} card={title} playerId={playerId} link={link} send={send} /></LinkContext.Provider></Handover>
  if (title && state) return <Handover side="stage" phone still={!!preview}><LinkContext.Provider value={link}><TitlePhone state={state} card={title} playerId={playerId} link={link} score={score} still={!!preview} send={send} /></LinkContext.Provider></Handover>

  const stage = (
    <LinkContext.Provider value={link}>
    <main class="player" data-review-id="phone:root" data-mood={look} data-tone={tone} data-link={link}>
      <div class="player__bar" data-review-id="phone:identity">
        <span
          class="player__name"
          style={{ '--id': state && playerId ? colorForPlayer(state, playerId) : undefined }}
        >
          {me?.name ?? name.trim()}
        </span>
        <Lamp />
        {!ranked && (moment === 'block:scores' && beat && key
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
        {(state?.mirrorFragments || question) && (
          <p class="player__question" data-review-id="phone:question"><span>{question}</span></p>
        )}

        {state && <PlayerDuel state={state} playerId={playerId} />}

        {moment === 'choice:picking' && (round?.closesAt !== undefined && !holding
          ? <PickCountdown until={round.closesAt} now={now} />
          : <p class="player__countdown is-stowed" aria-hidden="true">0</p>)}
        {moment === 'closest:guessing' && round?.guessing && (
          <PickCountdown until={round.guessing.closesAt} now={now} />
        )}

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
        ) : moment === 'closest:guessing' && myGuess === undefined && !guessingClosed && !frozen && !spectator ? (
          <GuessPad key={round?.questionId} unit={round?.guessing?.unit} plain={!!round?.guessing?.plain} onGuess={guess} />
        ) : nominating ? (
          <Nominate state={state} playerId={playerId} send={send} />
        ) : talk ? (
          <Talk
            playerId={playerId}
            until={round?.judge?.until}
            capSec={state?.answerWindowSec ?? 0}
            now={now}
            ctx={audio.current}
            micOk={micOk.current}
            lost={lostWhy(link)}
          />
        ) : (
          <Buzzer
            id="phone:buzzer"
            look={look}
            tone={tone}
            label={label}
            sub={sub}
            lost={lostWhy(link, pressed)}
            live={can}
            latched={pressed && armed}
            since={since}
            wobble={frozen}
            still={!!preview}
            onPress={buzz}
          />
        )}

        {(!choice || react) && !nominating && (
          <div class={react && !racing ? 'react-row' : 'react-row is-stowed'} data-review-id="phone:reactions">
            {(Object.keys(QUIZ_REACT_LABEL) as QuizReactKind[]).map((kind) => (
              <button key={kind} class="btn" disabled={cooling} onClick={() => reactWith(kind)}>
                {QUIZ_REACT_LABEL[kind]}
              </button>
            ))}
          </div>
        )}

        {mood === 'verdict' && !preview && <VerdictTap key={`${label}:${sub}`} />}

        {state && <PlayerItems state={state} playerId={playerId} send={send} />}
        </>
      )}
    </main>
    </LinkContext.Provider>
  )
  return <Handover side="stage" phone still={!!preview}>{stage}</Handover>
}
