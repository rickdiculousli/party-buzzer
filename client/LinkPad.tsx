import './link.css'
import { useState } from 'preact/hooks'
import { LINK, linkPay } from '../shared/link.ts'
import type { LinkState } from '../shared/link.ts'
import { haptic } from './haptics.ts'
import { useAudio } from './audio/context.tsx'
import { useSecondsLeft } from './useSocket.ts'

export function LinkLocked({ text, pay }: { text: string; pay: number }) {
  return (
    <div class="link-locked" data-review-id="phone:link-locked">
      <p class="eyebrow link-locked__tag">Locked</p>
      <p class="link-locked__word">“{text}”</p>
      <p class="link-locked__pay">{pay} pts</p>
    </div>
  )
}

export function LinkPad({ link, value, closesAt, now, paused, preview, onDraft, onLock }: {
  link: LinkState
  value: number
  closesAt?: number
  now: () => number
  paused: boolean
  preview?: boolean
  onDraft: (text: string | null) => void
  onLock: (text: string) => void
}) {
  const audio = useAudio()
  const [text, setText] = useState('')
  const left = useSecondsLeft(closesAt ?? 0, now, !!preview || paused)
  const shown = Math.max(LINK.start, link.cards.length)
  const pay = linkPay(value, shown)
  const trimmed = text.trim()
  const shut = !!link.fast || (closesAt !== undefined && now() >= closesAt)
  const ready = !shut && !paused && trimmed.length > 0

  const submit = () => {
    if (!ready) {
      haptic('refuse')
      audio.play('phone-refuse')
      return
    }
    haptic('pick')
    audio.play('phone-press')
    onLock(trimmed)
  }

  return (
    <div class="link-pad" data-review-id="phone:link-pad">
      <div class="link-pad__top">
        <p class="link-pad__stake" data-review-id="phone:link-pay">{pay} pts</p>
        {closesAt !== undefined && (
          <p class="player__countdown link-pad__clock" data-review-id="phone:countdown" data-left={Math.min(left, 4)} aria-label={`${left} seconds`}>
            {left}
          </p>
        )}
      </div>
      <ol class="link-pad__cards" data-review-id="phone:link-cards">
        {Array.from({ length: link.total }, (_, i) => {
          const word = link.cards[i]
          return (
            <li key={i} class={word ? 'link-pad__card is-up' : 'link-pad__card is-down'}>
              {word ?? i + 1}
            </li>
          )
        })}
      </ol>
      <form class="link-pad__form" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <input
          class="input link-pad__input"
          type="text"
          value={text}
          maxLength={LINK.maxChars}
          placeholder="The link"
          aria-label="The link"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck={false}
          enterkeyhint="done"
          disabled={shut || paused}
          onInput={(e) => {
            const next = (e.target as HTMLInputElement).value
            setText(next)
            if (!preview && !paused) onDraft(next.trim() || null)
          }}
        />
        <button
          type="submit"
          class={ready ? 'btn btn--major btn--primary link-pad__lock' : 'btn btn--major link-pad__lock'}
          data-review-id="phone:link-lock"
          aria-disabled={!ready}
        >
          {ready ? `Lock · ${pay}` : 'Type the link'}
        </button>
      </form>
    </div>
  )
}
