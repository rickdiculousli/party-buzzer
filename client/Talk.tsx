import { useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { Recorder } from './recorder.ts'
import { encodeWav } from './wav.ts'
import { Buzzer } from './Buzzer.tsx'

const MAX_ANSWER_MS = 6000
const MIN_HOLD_MS = 250
const POST_ROLL_MS = 180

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
}: {
  playerId: string | null
  until?: number
  capSec: number
  now: () => number
  ctx: AudioContext | null
  micOk: boolean
  lost?: string
}) {
  const micStream = useRef<MediaStream | null>(null)
  const recorder = useRef<Recorder | null>(null)
  const [talking, setTalking] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [tooShort, setTooShort] = useState(false)
  const dragY = useRef(0)
  const pressAt = useRef(0)
  const capTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const postTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (!micOk || !ctx) return
    let dead = false
    const rec = new Recorder()
    recorder.current = rec
    void navigator.mediaDevices.getUserMedia({
      audio: {
        autoGainControl: false,
        noiseSuppression: true,
        echoCancellation: true,
      },
    }).then(async (stream) => {
      if (dead) {
        for (const t of stream.getTracks()) t.stop()
        return
      }
      micStream.current = stream
      await rec.start(stream, ctx)
      if (dead) rec.stop()
    })
    return () => {
      dead = true
      clearTimeout(capTimer.current)
      clearTimeout(postTimer.current)
      recorder.current = null
      rec.stop()
      for (const t of micStream.current?.getTracks() ?? []) t.stop()
      micStream.current = null
    }
  }, [])

  const sendAnswer = (heldMs: number) => {
    const rec = recorder.current
    if (!rec) return
    if (heldMs < MIN_HOLD_MS) {
      setTooShort(true)
      return
    }
    const { samples, rate } = rec.cut()
    if (samples.length < rate * 0.25) {
      setTooShort(true)
      return
    }
    setTooShort(false)
    void fetch(`/spoken?player=${playerId}`, {
      method: 'POST',
      body: encodeWav(samples, rate),
    })
  }

  const talkDown = (e?: JSX.TargetedPointerEvent<HTMLElement>) => {
    if (!e) return
    clearTimeout(postTimer.current)
    dragY.current = e.clientY
    pressAt.current = Date.now()
    recorder.current?.mark()
    setTalking(true)
    setCancelling(false)
    setTooShort(false)
    clearTimeout(capTimer.current)
    capTimer.current = setTimeout(() => {
      setTalking(false)
      setCancelling(false)
      sendAnswer(Date.now() - pressAt.current)
    }, MAX_ANSWER_MS)
  }

  const talkMove = (e: JSX.TargetedPointerEvent<HTMLElement>) => {
    if (talking) setCancelling(e.clientY - dragY.current > 60)
  }

  const talkUp = () => {
    if (!talking) return
    const heldMs = Date.now() - pressAt.current
    setTalking(false)
    clearTimeout(capTimer.current)
    if (cancelling) {
      setCancelling(false)
      return
    }
    if (heldMs < MIN_HOLD_MS) {
      setTooShort(true)
      return
    }
    clearTimeout(postTimer.current)
    postTimer.current = setTimeout(() => sendAnswer(heldMs), POST_ROLL_MS)
  }

  const countdown = until ? <TalkCountdown until={until} capSec={capSec} now={now} /> : null

  if (!micOk) {
    return <Buzzer id="phone:answer" look="first" inert live={false} label="Say it out loud" sub={countdown ?? 'The host is judging this one'} lost={lost} />
  }

  return (
    <Buzzer
      id="phone:answer"
      look="first"
      tone={cancelling ? 'cancelling' : undefined}
      live
      latched={talking}
      label={talking
        ? (cancelling ? 'Let go to cancel' : 'Let go to send')
        : (tooShort ? 'Hold a little longer' : 'Hold to answer')}
      sub={talking
        ? (cancelling ? 'This answer will not be sent' : <>{countdown}{countdown && ' · '}Drag down to cancel</>)
        : tooShort
          ? 'That was too short to hear'
          : countdown ?? 'Answer when ready'}
      lost={lost}
      onPress={talkDown}
      onMove={talkMove}
      onRelease={talkUp}
    />
  )
}
