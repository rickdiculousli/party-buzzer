import { useEffect, useState } from 'preact/hooks'
import type { ClientMsg, HostAction, ScoreKey, State } from '../shared/protocol.ts'
import { isMidGame } from '../shared/legality.ts'
import type { HostAuth } from './useSocket.ts'
import { standings } from './ui.ts'

function PauseIcon() {
  return (
    <svg class="host-lip__ic" viewBox="0 0 10 10" aria-hidden="true">
      <rect x="1.5" y="1" width="2.5" height="8" rx="0.6" fill="currentColor" />
      <rect x="6" y="1" width="2.5" height="8" rx="0.6" fill="currentColor" />
    </svg>
  )
}

function PlayIcon() {
  return (
    <svg class="host-lip__ic" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2 1.2L8.8 5L2 8.8Z" fill="currentColor" />
    </svg>
  )
}

function ChevronIcon({ up = false }: { up?: boolean }) {
  return (
    <svg class={up ? 'host-lip__ic host-lip__chev is-up' : 'host-lip__ic host-lip__chev'} viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2 3.5L5 6.8L8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  )
}

export function HostPinSheet({ open, auth, onSubmit, onClose, onClear }: {
  open: boolean
  auth: HostAuth
  onSubmit: (pin: string) => void
  onClose: () => void
  onClear: () => void
}) {
  const [pin, setPin] = useState('')

  useEffect(() => {
    if (!open) {
      setPin('')
      onClear()
    }
  }, [open])

  useEffect(() => {
    if (open && auth === 'unlocked') onClose()
  }, [open, auth])

  useEffect(() => {
    if (open && auth === 'bad') setPin('')
  }, [open, auth])

  if (!open) return null

  const push = (digit: string) => {
    onClear()
    const next = (pin + digit).slice(0, 6)
    setPin(next)
    if (next.length === 4) onSubmit(next)
  }

  const back = () => {
    onClear()
    setPin((cur) => cur.slice(0, -1))
  }

  const submit = (e?: Event) => {
    e?.preventDefault()
    if (pin.trim()) onSubmit(pin.trim())
  }

  return (
    <div class="host-pin" data-overlap role="dialog" aria-modal="true" aria-label="Unlock host controls">
      <button class="host-pin__backdrop" type="button" aria-label="Close PIN entry" onClick={onClose} />
      <form class="host-pin__sheet" onSubmit={submit}>
        <div class="host-pin__head">
          <span class="eyebrow">Host controls</span>
          <button class="btn btn--ghost" type="button" onClick={onClose}>Close</button>
        </div>
        <p class="host-pin__sub">Enter the 4-digit PIN from /host or the server terminal.</p>
        <input
          class="input host-pin__input"
          type="password"
          inputmode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          autocomplete="one-time-code"
          aria-label="Host PIN"
          placeholder="••••"
          value={pin}
          onInput={(e) => {
            onClear()
            const val = (e.target as HTMLInputElement).value.replace(/\s+/g, '')
            setPin(val)
            if (val.length === 4 && /^\d{4}$/.test(val)) onSubmit(val)
          }}
        />
        {auth === 'bad' && <p class="host-pin__err" role="alert">Wrong PIN. Check /host or the terminal.</p>}
        <div class="host-pin__pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} class="btn host-pin__key" type="button" onClick={() => push(d)}>{d}</button>
          ))}
          <button class="btn btn--ghost host-pin__key" type="button" onClick={back}>Del</button>
          <button class="btn host-pin__key" type="button" onClick={() => push('0')}>0</button>
          <button class="btn btn--primary host-pin__key" type="submit" disabled={!pin.trim()}>Go</button>
        </div>
      </form>
    </div>
  )
}

export function HostShade({ state, send, actionMessage, onLock }: {
  state: State
  send: (msg: ClientMsg) => boolean
  actionMessage: string | null
  onLock: () => void
}) {
  const panel = state.hostPanel
  const [open, setOpen] = useState(false)
  const [autoPause, setAutoPause] = useState<'idle' | 'pending' | 'active'>('idle')
  const [scoresOpen, setScoresOpen] = useState(false)
  const [moreHistory, setMoreHistory] = useState(false)
  const [customStep, setCustomStep] = useState<number | null>(null)
  const paused = state.pausedAt !== undefined
  const autoPaused = autoPause !== 'idle'
  const canSkip = state.minigame?.canSkip === true && (state.minigame.phase === 'countdown' || state.minigame.phase === 'playing')
  const inGame = isMidGame(state)
  const willAutoPause = !!panel && inGame && !paused

  useEffect(() => {
    const active = !!panel
    document.documentElement.classList.toggle('has-host-lip', active)
    document.documentElement.classList.toggle('has-host-lip-live', willAutoPause)
    document.documentElement.classList.toggle('has-host-lip-skip', active && canSkip)
    document.documentElement.classList.toggle('has-host-shade-open', active && open)
    return () => {
      document.documentElement.classList.remove('has-host-lip')
      document.documentElement.classList.remove('has-host-lip-live')
      document.documentElement.classList.remove('has-host-lip-skip')
      document.documentElement.classList.remove('has-host-shade-open')
    }
  }, [!!panel, willAutoPause, canSkip, open])

  useEffect(() => {
    if (autoPause === 'pending' && paused) setAutoPause('active')
    else if (autoPause === 'active' && !paused) setAutoPause('idle')
  }, [paused, autoPause])

  if (!panel) return null

  const matchLive = state.minigame?.phase === 'countdown' || state.minigame?.phase === 'playing'
  const openShade = () => {
    setOpen(true)
    if (!paused && inGame) {
      setAutoPause('pending')
      send({ t: 'host', action: { a: 'pause' } })
    } else {
      setAutoPause('idle')
    }
  }
  const closeShade = () => {
    setOpen(false)
    if (autoPaused) {
      setAutoPause('idle')
      send({ t: 'host', action: { a: 'resume' } })
    }
  }
  const lockFromShade = () => {
    if (autoPaused) {
      setAutoPause('idle')
      send({ t: 'host', action: { a: 'resume' } })
    }
    setOpen(false)
    onLock()
  }
  const act = (action: HostAction, playAction = false) => {
    send({ t: 'host', action })
    if (!playAction) return
    if (autoPaused) {
      setAutoPause('idle')
      if (action.a !== 'arm' && action.a !== 'rebound' && action.a !== 'startMinigame' && action.a !== 'resume') {
        send({ t: 'host', action: { a: 'resume' } })
      }
      setOpen(false)
    } else if (!paused) {
      setOpen(false)
    }
  }
  const fire = (a: string, data?: unknown) => send({ t: 'act', act: a, data })
  const roundStep = state.round.value || 100
  const scoreStep = customStep ?? roundStep
  const stepChoices = [...new Set([50, 100, roundStep])].sort((a, b) => a - b)
  const rows = standings(state, false)
  const newestUndo = panel.undo[0]
  const undoSub = !newestUndo ? 'empty' : newestUndo.label.length <= 13 ? newestUndo.label : newestUndo.label.split(' · ')[0] ?? 'last step'
  const olderUndo = panel.undo.slice(1)
  const history = moreHistory ? olderUndo : olderUndo.slice(0, 2)
  const goIsNext = panel.go?.action.t === 'host' && panel.go.action.action.a === 'next'
  const showFooterNext = !state.minigame && !panel.leader && !goIsNext
  const attention = !open && (!!panel.recentWrong || !!panel.leader)

  const bumpScore = (key: ScoreKey, delta: number) => {
    const current = state.scores[key] ?? 0
    act({ a: 'setScore', key, score: current + delta })
  }

  return (
    <>
      {!open && (
        <div class={willAutoPause ? 'host-lip is-live' : paused ? 'host-lip is-paused' : 'host-lip'} data-overlap role="group" aria-label="Host quick controls">
          {canSkip && (
            <button
              type="button"
              class="host-lip__btn host-lip__skip"
              aria-label="Skip tutorial"
              onClick={() => send({ t: 'host', action: { a: 'skipMinigameIntro' } })}
            >
              <span>Skip</span>
            </button>
          )}
          <button
            type="button"
            class={paused ? 'host-lip__btn host-lip__pause is-paused' : 'host-lip__btn host-lip__pause'}
            aria-label={paused ? 'Resume game' : 'Pause game'}
            aria-pressed={paused}
            onClick={() => {
              setAutoPause('idle')
              send({ t: 'host', action: { a: paused ? 'resume' : 'pause' } })
            }}
          >
            {paused ? <><PlayIcon /><span>Play</span></> : <PauseIcon />}
          </button>
          <button
            type="button"
            class={willAutoPause ? 'host-lip__btn host-lip__menu is-live' : 'host-lip__btn host-lip__menu'}
            aria-expanded={open}
            aria-label={willAutoPause ? 'Open host controls and pause active game' : 'Open host controls'}
            onClick={openShade}
          >
            {attention ? <span class="host-lip__dot" aria-hidden="true" /> : willAutoPause && <span class="host-lip__pip" aria-hidden="true" />}
            <span>{willAutoPause ? 'Host · pauses' : 'Host'}</span>
            <ChevronIcon />
          </button>
        </div>
      )}

      <div class={open ? 'host-shade-wrap is-open' : 'host-shade-wrap'} data-overlap aria-hidden={!open}>
        <button
          type="button"
          class="host-shade__backdrop"
          tabIndex={open ? 0 : -1}
          aria-label="Close host controls"
          onClick={closeShade}
        />
        <aside class="host-shade" role="dialog" aria-label="Host controls">
          <div class="host-shade__head">
            <span class="host-shade__title">Host controls</span>
            <div class="host-shade__head-right">
              {paused && !autoPaused ? (
                <span class="chip chip--armed">Paused</span>
              ) : !paused && state.autoplay.on ? (
                <span class="chip">Autoplay</span>
              ) : null}
              <button type="button" class="btn btn--ghost host-shade__mini" onClick={closeShade}>Close</button>
            </div>
          </div>

          {autoPaused && paused && (
            <div class="host-shade__autopause" role="status">
              <span>Auto-paused · closes to resume</span>
              <button type="button" class="btn btn--ghost host-shade__mini" onClick={() => setAutoPause('idle')}>Keep paused</button>
            </div>
          )}

          <div class="host-shade__pace">
            <button
              type="button"
              class={paused && (!autoPaused || (!panel.recentWrong && !panel.leader)) ? 'btn btn--primary host-shade__btn' : 'btn host-shade__btn'}
              onClick={() => {
                setAutoPause('idle')
                send({ t: 'host', action: { a: paused ? 'resume' : 'pause' } })
                if (paused) setOpen(false)
              }}
            >
              <span>{paused ? 'Resume' : 'Pause'}</span>
              <small>{paused ? 'back to play' : 'freeze room'}</small>
            </button>
            <button
              type="button"
              class="btn host-shade__btn"
              disabled={!panel.canRewindQuestion}
              onClick={() => act({ a: 'rewindQuestion' }, true)}
            >
              <span>Rewind Q</span>
              <small>read again</small>
            </button>
            <button
              type="button"
              class="btn host-shade__btn"
              disabled={!newestUndo || matchLive}
              onClick={() => act({ a: 'undo' })}
            >
              <span>Undo</span>
              <small>{undoSub}</small>
            </button>
          </div>

          {panel.leader && (
            <div class="host-shade__call">
              <div class="host-shade__call-head">
                <span>On the floor</span>
                <span>±{roundStep} pts</span>
              </div>
              <p class="host-shade__call-line"><b>{panel.leader.name}</b> is answering</p>
              <div class="host-shade__call-actions">
                <button type="button" class="btn host-shade__btn is-brass" onClick={() => act({ a: 'correct' }, true)}>
                  <span>Correct</span>
                  <small>+{roundStep}</small>
                </button>
                <button type="button" class="btn host-shade__btn is-tally" onClick={() => act({ a: 'wrong', neg: roundStep }, true)}>
                  <span>Wrong</span>
                  <small>−{roundStep}</small>
                </button>
              </div>
              <div class="host-shade__sub-actions">
                <button type="button" class="btn btn--ghost host-shade__mini" onClick={() => act({ a: 'wrong', neg: 0 }, true)}>Wrong, no penalty</button>
                <button type="button" class="btn btn--ghost host-shade__mini" onClick={() => act({ a: 'next' }, true)}>Next question</button>
              </div>
            </div>
          )}

          {panel.recentWrong && (
            <div class="host-shade__call">
              <div class="host-shade__call-head">
                <span>{panel.recentWrong.transcript ? 'Last call · speech' : 'Last wrong call'}</span>
                <span>{panel.recentWrong.neg > 0 ? `−${panel.recentWrong.neg} pts` : 'no neg'}</span>
              </div>
              <p class="host-shade__call-line">
                <b>{panel.recentWrong.name}</b>
                {panel.recentWrong.transcript ? <> said <em>"{panel.recentWrong.transcript}"</em> — marked wrong</> : ' — marked wrong'}
              </p>
              <div class="host-shade__call-actions">
                <button
                  type="button"
                  class="btn host-shade__btn is-brass"
                  onClick={() => act({ a: 'overrideCorrect', undoId: panel.recentWrong!.undoId }, true)}
                >
                  <span>Award {panel.recentWrong.name} +{panel.recentWrong.points}</span>
                  <small>undo wrong → correct</small>
                </button>
                {state.round.held ? (
                  <button type="button" class="btn host-shade__btn is-tally" onClick={() => { setAutoPause('idle'); send({ t: 'host', action: { a: 'rebound' } }); setOpen(false) }}>
                    <span>Keep wrong</span>
                    <small>reopen now</small>
                  </button>
                ) : (
                  <button
                    type="button"
                    class="btn host-shade__btn"
                    onClick={() => act({ a: 'undoTo', id: panel.recentWrong!.undoId })}
                  >
                    <span>Rewind to call</span>
                    <small>judge by hand</small>
                  </button>
                )}
              </div>
            </div>
          )}

          {!panel.leader && !panel.recentWrong && panel.go && (
            <button
              type="button"
              class="btn host-shade__go"
              onClick={() => {
                const msg = panel.go!.action
                send(msg)
                if (autoPaused) {
                  setAutoPause('idle')
                  const resumes = msg.t === 'host' && (msg.action.a === 'arm' || msg.action.a === 'rebound' || msg.action.a === 'startMinigame' || msg.action.a === 'resume')
                  if (!resumes) send({ t: 'host', action: { a: 'resume' } })
                }
                setOpen(false)
              }}
            >
              {panel.go.label}
            </button>
          )}

          {!matchLive && history.length > 0 && (
            <div class="host-shade__history">
              <span class="host-shade__call-head">Earlier steps</span>
              {history.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  class="btn host-shade__hist-row"
                  onClick={() => act({ a: 'undoTo', id: entry.id })}
                >
                  <span class="host-shade__hist-label">{entry.label}</span>
                  <span class="host-shade__hist-act">Jump back</span>
                </button>
              ))}
              {olderUndo.length > 2 && (
                <button type="button" class="host-shade__more" onClick={() => setMoreHistory((v) => !v)}>
                  {moreHistory ? 'Show fewer steps' : `Show all ${olderUndo.length} earlier steps`}
                </button>
              )}
            </div>
          )}

          {scoresOpen && (
            <div class="host-shade__scores">
              <div class="host-shade__scores-head">
                <span class="host-shade__call-head">Adjust scores</span>
                <div class="host-shade__steps">
                  {stepChoices.map((n) => (
                    <button
                      key={n}
                      type="button"
                      class="btn btn--ghost host-shade__mini"
                      aria-pressed={scoreStep === n}
                      onClick={() => setCustomStep(n)}
                    >
                      ±{n}
                    </button>
                  ))}
                </div>
              </div>
              <ul class="host-shade__score-list">
                {rows.map((r) => (
                  <li key={r.key} class="row host-shade__score-row" style={{ '--id': r.color }}>
                    <span class="row__label">{r.label}</span>
                    <span class="stepper">
                      <button type="button" class="btn btn--ghost" aria-label={`Subtract ${scoreStep} from ${r.label}`} onClick={() => bumpScore(r.key, -scoreStep)}>−</button>
                      <span class="row__score readout host-shade__score-val">{r.score}</span>
                      <button type="button" class="btn btn--ghost" aria-label={`Add ${scoreStep} to ${r.label}`} onClick={() => bumpScore(r.key, scoreStep)}>+</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {actionMessage && <p class="host-shade__msg" role="status">{actionMessage}</p>}

          <div class="host-shade__foot">
            <div class="host-shade__foot-left">
              <button type="button" class="btn btn--ghost host-shade__mini" aria-pressed={scoresOpen} onClick={() => setScoresOpen((v) => !v)}>
                Scores {scoresOpen ? '▴' : '▾'}
              </button>
              <button type="button" class="btn btn--ghost host-shade__mini" aria-pressed={state.sound.muted} onClick={() => fire('sound', { muted: !state.sound.muted })}>
                {state.sound.muted ? 'Muted' : 'Mute'}
              </button>
              {showFooterNext && (
                <button type="button" class="btn btn--ghost host-shade__mini" onClick={() => act({ a: 'next' }, true)}>Next question</button>
              )}
            </div>
            <button type="button" class="btn btn--ghost host-shade__mini" onClick={lockFromShade}>Lock</button>
          </div>
          <button type="button" class="host-shade__close-lip" aria-label="Close host controls" onClick={closeShade}>
            <ChevronIcon up />
          </button>
        </aside>
      </div>
    </>
  )
}
