import { useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { MID_ATTEMPT_GRACE_MS } from '../shared/protocol.ts'
import { Recorder } from './recorder.ts'
import { encodeWav, hasVoiceEnergy } from './wav.ts'
import { Buzzer } from './Buzzer.tsx'

const MAX_ANSWER_MS = 6000
const MIN_HOLD_MS = 250
const POST_ROLL_MS = 180

type RetryNote = null | 'short' | 'quiet' | 'empty' | 'false-start'

type SpokenReply = {
  ok?: boolean
  retry?: boolean
  reason?: 'empty' | 'false-start'
  finalTry?: boolean
}

function TalkCountdown({
  until,
  capSec,
  now,
}: {
  until: number
  capSec: number
  now: () => number
}) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 200)
    return () => clearInterval(id)
  }, [until])
  const left = Math.min(capSec * 1000, Math.max(0, until - now()))
  const secs = Math.ceil(left / 1000)
  return <span key={secs} class={secs <= 3 ? 'talk__count fx-ripple' : 'talk__count'}>{secs}s</span>
}

export function Talk({
  playerId,
  until,
  capSec,
  now,
  ctx,
  micOk,
  lost,
  serverChecking = false,
  serverFinal = false,
  onTalking,
}: {
  playerId: string | null
  until?: number
  capSec: number
  now: () => number
  ctx: AudioContext | null
  micOk: boolean
  lost?: string
  serverChecking?: boolean
  serverFinal?: boolean
  onTalking?: (active: boolean) => void
}) {
  const micStream = useRef<MediaStream | null>(null)
  const recorder = useRef<Recorder | null>(null)
  const dead = useRef(false)
  const talkingRef = useRef(false)
  const cancellingRef = useRef(false)
  const onTalkingRef = useRef(onTalking)
  onTalkingRef.current = onTalking
  const [talking, setTalking] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [checking, setChecking] = useState(false)
  const [overtime, setOvertime] = useState(false)
  const [retryNote, setRetryNote] = useState<RetryNote>(null)
  const [finalTry, setFinalTry] = useState(false)
  const prevServerChecking = useRef(serverChecking)
  useEffect(() => {
    if (prevServerChecking.current && !serverChecking && !checking) {
      setRetryNote('empty')
    }
    prevServerChecking.current = serverChecking
  }, [serverChecking, checking])
  const isChecking = checking || serverChecking
  const isFinal = finalTry || serverFinal
  const dragY = useRef(0)
  const pressAt = useRef(0)
  const capTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const overtimeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const postTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    dead.current = false
    if (!micOk || !ctx) return
    const rec = new Recorder()
    recorder.current = rec
    void navigator.mediaDevices.getUserMedia({
      audio: {
        autoGainControl: false,
        noiseSuppression: true,
        echoCancellation: true,
      },
    }).then(async (stream) => {
      if (dead.current) {
        for (const t of stream.getTracks()) t.stop()
        return
      }
      micStream.current = stream
      await rec.start(stream, ctx)
      if (dead.current) rec.stop()
    })
    return () => {
      dead.current = true
      clearTimeout(capTimer.current)
      clearTimeout(overtimeTimer.current)
      clearTimeout(postTimer.current)
      if (talkingRef.current) {
        talkingRef.current = false
        onTalkingRef.current?.(false)
      }
      recorder.current = null
      rec.stop()
      for (const t of micStream.current?.getTracks() ?? []) t.stop()
      micStream.current = null
    }
  }, [])

  const sendAnswer = async (heldMs: number) => {
    const rec = recorder.current
    if (!rec || dead.current) return
    if (heldMs < MIN_HOLD_MS) {
      setRetryNote('short')
      return
    }
    const { samples, rate, pressOffset } = rec.cut()
    if (samples.length < rate * 0.25) {
      setRetryNote('short')
      return
    }
    if (!hasVoiceEnergy(samples, rate, pressOffset)) {
      setRetryNote('quiet')
      return
    }
    setRetryNote(null)
    setChecking(true)
    try {
      const res = await fetch(`/spoken?player=${playerId}`, {
        method: 'POST',
        body: encodeWav(samples, rate),
      })
      if (dead.current) return
      if (!res.ok) {
        setChecking(false)
        return
      }
      const reply = (await res.json().catch(() => ({}))) as SpokenReply
      if (dead.current) return
      if (reply.retry) {
        setChecking(false)
        setRetryNote(reply.reason === 'false-start' ? 'false-start' : 'empty')
        if (reply.finalTry) setFinalTry(true)
      }
    } catch {
      if (!dead.current) {
        setChecking(false)
        setRetryNote('empty')
      }
    }
  }

  const talkDown = (e?: JSX.TargetedPointerEvent<HTMLElement>) => {
    if (!e || isChecking) return
    const leftMs = until !== undefined ? until - now() : undefined
    if (leftMs !== undefined && leftMs <= 0) return
    clearTimeout(postTimer.current)
    clearTimeout(capTimer.current)
    clearTimeout(overtimeTimer.current)
    dragY.current = e.clientY
    pressAt.current = Date.now()
    recorder.current?.mark()
    talkingRef.current = true
    cancellingRef.current = false
    onTalkingRef.current?.(true)
    setTalking(true)
    setCancelling(false)
    setOvertime(false)
    setRetryNote(null)
    const capMs = leftMs !== undefined
      ? Math.min(MAX_ANSWER_MS, Math.max(0, leftMs + MID_ATTEMPT_GRACE_MS))
      : MAX_ANSWER_MS
    if (leftMs !== undefined && leftMs < capMs) {
      overtimeTimer.current = setTimeout(() => {
        if (!dead.current && talkingRef.current) setOvertime(true)
      }, Math.max(0, leftMs))
    }
    capTimer.current = setTimeout(() => {
      const wasCancelling = cancellingRef.current
      talkingRef.current = false
      cancellingRef.current = false
      onTalkingRef.current?.(false)
      setTalking(false)
      setCancelling(false)
      setOvertime(false)
      if (!wasCancelling) void sendAnswer(Date.now() - pressAt.current)
    }, capMs)
  }

  const talkMove = (e: JSX.TargetedPointerEvent<HTMLElement>) => {
    if (!talkingRef.current) return
    const next = e.clientY - dragY.current > 60
    cancellingRef.current = next
    setCancelling(next)
  }

  const talkUp = () => {
    if (!talkingRef.current) return
    const heldMs = Date.now() - pressAt.current
    const wasCancelling = cancellingRef.current
    talkingRef.current = false
    cancellingRef.current = false
    onTalkingRef.current?.(false)
    setTalking(false)
    setOvertime(false)
    clearTimeout(capTimer.current)
    clearTimeout(overtimeTimer.current)
    if (wasCancelling) {
      setCancelling(false)
      return
    }
    if (heldMs < MIN_HOLD_MS) {
      setRetryNote('short')
      return
    }
    clearTimeout(postTimer.current)
    postTimer.current = setTimeout(() => void sendAnswer(heldMs), POST_ROLL_MS)
  }

  const countdown = until && !isChecking ? <TalkCountdown until={until} capSec={capSec} now={now} /> : null

  if (!micOk) {
    return <Buzzer id="phone:answer" look="first" inert live={false} label="Say it out loud" sub={countdown ?? 'The host is judging this one'} lost={lost} />
  }

  const idleLabel = retryNote === 'short'
    ? 'Hold a little longer'
    : retryNote === 'quiet'
      ? 'Didn’t hear you'
      : retryNote === 'empty'
        ? 'Didn’t catch that'
        : retryNote === 'false-start'
          ? 'Try again'
          : isFinal
            ? 'Final try'
            : 'Hold to answer'

  const idleSub = retryNote === 'short'
    ? <>{countdown}{countdown && ' · '}Too short to hear</>
    : retryNote === 'quiet'
      ? <>{countdown}{countdown && ' · '}Speak while holding</>
      : retryNote === 'empty' || retryNote === 'false-start'
        ? <>{countdown}{countdown && ' · '}{isFinal ? 'Final try · hold to answer' : 'No answer heard · try again'}</>
        : isFinal
          ? <>{countdown}{countdown && ' · '}Hold to give your answer</>
          : countdown ?? 'Answer when ready'

  return (
    <Buzzer
      id="phone:answer"
      look="first"
      tone={cancelling ? 'cancelling' : undefined}
      live={!isChecking}
      latched={talking}
      label={isChecking
        ? 'Checking…'
        : talking
          ? (cancelling ? 'Let go to cancel' : overtime ? 'Finish up' : 'Let go to send')
          : idleLabel}
      sub={isChecking
        ? 'Listening to your answer'
        : talking
          ? (cancelling ? 'This answer will not be sent' : overtime ? 'Let go to send' : <>{countdown}{countdown && ' · '}Drag down to cancel</>)
          : idleSub}
      lost={lost}
      onPress={talkDown}
      onMove={talkMove}
      onRelease={talkUp}
    />
  )
}
