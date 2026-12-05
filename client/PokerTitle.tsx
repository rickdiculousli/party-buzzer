import './poker-title.css'
import type { TitlePartProps } from './minigames.tsx'

function Peek() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect x="10" y="12" width="26" height="38" rx="3" transform="rotate(-10 23 31)" />
      <path d="M25 13h20a3 3 0 0 1 3 3v24l-12 12H25a3 3 0 0 1-3-3V16a3 3 0 0 1 3-3z" />
      <path class="poker-title__hot" d="M48 40L36 52c1-7 5-11 12-12z" />
      <path class="poker-title__hot" d="M55 58V44m-4 4l4-4 4 4" />
    </svg>
  )
}

function DoubleTap() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect x="12" y="14" width="24" height="36" rx="3" transform="rotate(-8 24 32)" />
      <rect x="28" y="14" width="24" height="36" rx="3" transform="rotate(8 40 32)" />
      <circle class="poker-title__dot" cx="32" cy="33" r="3.5" />
      <circle class="poker-title__hot" cx="32" cy="33" r="9" />
      <circle class="poker-title__hot" cx="32" cy="33" r="15" stroke-dasharray="5 4" />
    </svg>
  )
}

function Flick() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect x="28" y="8" width="22" height="32" rx="3" transform="rotate(24 39 24)" />
      <rect x="22" y="12" width="22" height="32" rx="3" transform="rotate(12 33 28)" />
      <path class="poker-title__hot" d="M8 56l12-12M6 46l9-9M18 60l9-9" />
      <path class="poker-title__hot" d="M50 46l8-8m-7 0h7v7" />
    </svg>
  )
}

const GESTURES = [
  { Icon: Peek, word: 'Peek', how: 'Lift a corner' },
  { Icon: DoubleTap, word: 'Check or call', how: 'Double tap' },
  { Icon: Flick, word: 'Fold', how: 'Flick away' },
]

export function PokerGestures() {
  return (
    <ul class="poker-title__gestures" data-review-id="board:poker-gestures">
      {GESTURES.map(({ Icon, word, how }) => (
        <li key={word} class="poker-title__gesture">
          <Icon />
          <span class="poker-title__word">{word}</span>
          <span class="poker-title__how">{how}</span>
        </li>
      ))}
    </ul>
  )
}

export function PokerTable({ card, plate }: TitlePartProps) {
  const seats = card.cast.flatMap((g) => g.members)
  return (
    <div class="poker-title__table" data-review-id="board:cast">
      <span class="poker-title__felt" aria-hidden="true" />
      {seats.map((m, i) => (
        <span key={m.id} class="poker-title__spot" style={{ '--a': `${-90 + (i + 0.5) * (360 / seats.length)}deg` }}>
          {plate?.(m)}
        </span>
      ))}
    </div>
  )
}
