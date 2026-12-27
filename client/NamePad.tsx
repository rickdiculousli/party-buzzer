import './name.css'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { NameHint } from '../shared/name.ts'
import type { Player, PlayerId, Round } from '../shared/protocol.ts'
import { haptic } from './haptics.ts'
import { useAudio } from './audio/context.tsx'
import { useSecondsLeft } from './useSocket.ts'

export type NamePadPreview = {
  text: string
  offer?: string
  taken?: { item: string; by: PlayerId }
}

type Bubble =
  | { kind: 'empty' }
  | { kind: 'offer'; item: string; longer: boolean; forText: string }
  | { kind: 'taken'; item: string; by: PlayerId }

export function NamePad({ round, players, playerId, colorOf, now, paused, still, connected, onNameHint, preview, onPeek, onSay }: {
  round: Round
  players: Player[]
  playerId: PlayerId
  colorOf: (id: string) => string
  now: () => number
  paused: boolean
  still: boolean
  connected: boolean
  onNameHint: (fn: (hint: NameHint) => void) => () => void
  preview?: NamePadPreview
  onPeek: (seq: number, text: string) => void
  onSay: (seq: number, text: string) => boolean
}) {
  const audio = useAudio()
  const [text, setText] = useState(preview?.text ?? '')
  const [shake, setShake] = useState(0)
  const [bubble, setBubble] = useState<Bubble>(() =>
    preview?.taken
      ? { kind: 'taken', item: preview.taken.item, by: preview.taken.by }
      : preview?.offer
        ? { kind: 'offer', item: preview.offer, longer: false, forText: preview.text }
        : { kind: 'empty' },
  )
  const inputRef = useRef<HTMLInputElement>(null)
  const seqRef = useRef(0)
  const lockedTextRef = useRef(preview?.taken ? preview.text : '')
  const pendingSayRef = useRef<{ seq: number; submittedText: string; at: number } | null>(null)
  const textRef = useRef(text)
  textRef.current = text
  const roundRef = useRef(round)
  roundRef.current = round
  const onPeekRef = useRef(onPeek)
  onPeekRef.current = onPeek

  const claims = round.named?.claims ?? []
  const mine = claims.filter((c) => c.by === playerId).reverse()
  const left = useSecondsLeft(round.closesAt ?? 0, now, still || paused)
  const closed = round.closesAt !== undefined && now() >= round.closesAt

  const focusInput = () => {
    if (still || paused) return
    inputRef.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (preview) return
    seqRef.current += 1
    pendingSayRef.current = null
    lockedTextRef.current = ''
    setText('')
    setBubble({ kind: 'empty' })
    focusInput()
  }, [round.questionId, preview])

  useEffect(() => {
    pendingSayRef.current = null
    if (preview || paused || !connected || lockedTextRef.current) return
    const current = textRef.current
    if (current.trim().length < 2) return
    const seq = ++seqRef.current
    onPeekRef.current(seq, current)
  }, [paused, connected, preview])

  const clearBox = () => {
    if (preview) return
    seqRef.current += 1
    pendingSayRef.current = null
    lockedTextRef.current = ''
    setText('')
    setBubble({ kind: 'empty' })
    if (inputRef.current) inputRef.current.value = ''
    focusInput()
  }

  useEffect(() => {
    if (preview) return
    return onNameHint((hint) => {
      const r = roundRef.current
      if (hint.questionId !== r.questionId || hint.window !== r.window) return
      const pending = pendingSayRef.current
      if (pending && hint.seq === pending.seq) {
        pendingSayRef.current = null
        if (hint.claimed) {
          haptic('pick')
          audio.play('phone-press')
          const current = textRef.current
          if (current.length > pending.submittedText.length && current.startsWith(pending.submittedText)) {
            const rest = current.slice(pending.submittedText.length)
            lockedTextRef.current = ''
            setText(rest)
            if (inputRef.current) inputRef.current.value = rest
            setBubble({ kind: 'empty' })
            const nextSeq = ++seqRef.current
            if (rest.trim().length >= 2) onPeekRef.current(nextSeq, rest)
            focusInput()
          } else {
            clearBox()
          }
          return
        }
        if (hint.taken) {
          haptic('refuse')
          audio.play('phone-refuse')
          lockedTextRef.current = textRef.current
          setBubble({ kind: 'taken', item: hint.taken.item, by: hint.taken.by })
          return
        }
        haptic('refuse')
        audio.play('phone-refuse')
        setShake((n) => n + 1)
        return
      }
      if (hint.seq !== seqRef.current) return
      if (hint.taken) {
        haptic('refuse')
        audio.play('phone-refuse')
        lockedTextRef.current = textRef.current
        setBubble({ kind: 'taken', item: hint.taken.item, by: hint.taken.by })
        return
      }
      if (hint.match) {
        setBubble({ kind: 'offer', item: hint.match, longer: !!hint.longer, forText: textRef.current })
        return
      }
      setBubble({ kind: 'empty' })
    })
  }, [onNameHint, preview, audio])

  useEffect(() => {
    if (preview || bubble.kind !== 'offer' || bubble.longer || bubble.forText !== textRef.current) return
    const holder = claims.find((c) => c.item === bubble.item && c.by !== playerId)
    if (!holder) return
    haptic('refuse')
    audio.play('phone-refuse')
    lockedTextRef.current = textRef.current
    setBubble({ kind: 'taken', item: bubble.item, by: holder.by })
  }, [claims, bubble, playerId, preview, audio])

  const submitCurrent = () => {
    if (preview || paused || still || closed) return
    if (bubble.kind === 'taken') return
    const sendText = textRef.current
    if (!sendText.trim()) return
    if (pendingSayRef.current && Date.now() - pendingSayRef.current.at < 1500) return
    const seq = ++seqRef.current
    const sent = onSay(seq, sendText)
    if (sent) pendingSayRef.current = { seq, submittedText: sendText, at: Date.now() }
    focusInput()
  }

  const onInput = (e: Event) => {
    const el = e.currentTarget as HTMLInputElement
    if (preview || paused) {
      el.value = textRef.current
      return
    }
    const inputType = (e as InputEvent).inputType ?? ''
    if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
      el.value = bubble.kind === 'taken' ? lockedTextRef.current : textRef.current
      haptic('refuse')
      return
    }
    const raw = el.value
    if (bubble.kind === 'taken') {
      if (inputType.startsWith('delete') || raw.length < lockedTextRef.current.length) {
        clearBox()
      } else {
        el.value = lockedTextRef.current
      }
      return
    }
    setText(raw)
    const seq = ++seqRef.current
    if (raw.trim().length < 2) {
      setBubble({ kind: 'empty' })
      return
    }
    onPeek(seq, raw)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (preview || paused) return
    if (bubble.kind === 'taken') {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        clearBox()
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        return
      }
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
      }
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      submitCurrent()
    }
  }

  const keepFocus = (action: () => void) => ({
    onPointerDown: (e: PointerEvent) => {
      e.preventDefault()
      action()
      focusInput()
    },
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) {
        action()
        focusInput()
      }
    },
  })

  const taken = bubble.kind === 'taken'
  const holderName = taken ? (players.find((p) => p.id === bubble.by)?.name ?? '?') : ''
  const holderColor = taken ? colorOf(bubble.by) : undefined
  const prompt = round.fragments?.join(' ') ?? ''
  const myColor = colorOf(playerId)
  const showX = !!text && !taken

  return (
    <div class="name-pad" data-review-id="phone:name">
      <div class="name-pad__head">
        <p class="name-pad__prompt" data-review-id="phone:name-prompt">{prompt}</p>
        <span class="name-pad__timer" data-review-id="phone:countdown" data-left={Math.min(left, 4)} aria-label={`${left} seconds`}>
          {left}
        </span>
      </div>

      <div class="name-pad__bubble-slot" data-review-id="phone:name-bubble">
        {bubble.kind === 'offer' && (
          <button
            type="button"
            class="name-bubble is-offer fx-rise"
            data-review-id="phone:name-offer"
            {...keepFocus(submitCurrent)}
          >
            <span class="name-bubble__item">{bubble.item}</span>
            <span class="name-bubble__enter" aria-hidden="true">↵</span>
          </button>
        )}
        {bubble.kind === 'taken' && (
          <div class="name-bubble is-taken fx-rise" data-review-id="phone:name-taken" role="status" style={{ '--id': holderColor }}>
            <strong class="name-bubble__who">{holderName}</strong>
            <span class="name-bubble__has">has {bubble.item}</span>
          </div>
        )}
      </div>

      <form class="name-pad__row" data-review-id="phone:name-row" onSubmit={(e) => { e.preventDefault(); submitCurrent() }}>
        <div key={shake} class={taken ? 'name-pad__field is-taken' : shake ? 'name-pad__field fx-shake' : 'name-pad__field'}>
          <input
            ref={inputRef}
            class={taken ? 'name-pad__input is-taken' : 'name-pad__input'}
            data-review-id="phone:name-input"
            type="text"
            name="pb-name"
            value={text}
            placeholder="Type an answer"
            aria-label="Type an answer"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck={false}
            enterkeyhint="send"
            data-lpignore="true"
            onInput={onInput}
            onKeyDown={onKeyDown}
            onPaste={(e) => { e.preventDefault(); haptic('refuse') }}
            onDrop={(e) => e.preventDefault()}
          />
          <button
            type="button"
            class={showX ? 'name-pad__x' : 'name-pad__x is-hidden'}
            data-review-id="phone:name-x"
            aria-label="Clear"
            tabIndex={showX ? 0 : -1}
            {...keepFocus(clearBox)}
          >
            ×
          </button>
        </div>
        <button
          type="button"
          class={taken ? 'name-pad__go is-clear' : bubble.kind === 'offer' ? 'name-pad__go is-ready' : 'name-pad__go'}
          data-review-id="phone:name-go"
          {...keepFocus(taken ? clearBox : submitCurrent)}
        >
          {taken ? 'Clear' : 'Say it'}
        </button>
      </form>

      <ul class="name-pad__list" data-review-id="phone:name-list">
        {mine.map((c) => (
          <li key={c.item} class="name-pad__chip fx-pop" style={{ '--id': myColor }}>{c.item}</li>
        ))}
      </ul>
    </div>
  )
}
