import { useState } from 'preact/hooks'
import { formatNumber } from '../shared/closest.ts'
import { haptic } from './haptics.ts'
import { useAudio } from './audio/context.tsx'

const KEYS = ['1', '2', '3', '⌫', '4', '5', '6', '.', '7', '8', '9', '0']
const MAX_DIGITS = 12

function press(text: string, key: string): string {
  if (key === '⌫') return text.slice(0, -1)
  if (key === '.') return text.includes('.') ? text : `${text || '0'}.`
  if (text.replace('.', '').length >= MAX_DIGITS) return text
  return text === '0' ? key : text + key
}

function shown(text: string, plain: boolean): string {
  if (!text) return '0'
  const [whole, frac] = text.split('.')
  const w = formatNumber(Number(whole || '0'), plain)
  return frac === undefined ? w : `${w}.${frac}`
}

export function GuessPad({ unit, plain = false, onDraft, onGuess }: { unit?: string; plain?: boolean; onDraft: (n: number | null) => void; onGuess: (n: number) => void }) {
  const audio = useAudio()
  const [text, setText] = useState('')
  const value = Number(text)
  const ready = text !== '' && Number.isFinite(value)
  const typed = shown(text, plain)
  const type = (key: string) => {
    const next = press(text, key)
    setText(next)
    onDraft(next === '' ? null : Number(next))
  }
  return (
    <div class="pad" data-review-id="phone:pad">
      <div class="pad__top">
        <p class={text ? 'pad__value' : 'pad__value is-empty'} style={{ '--len': Math.max(5, typed.length + (unit ? unit.length * 0.5 + 0.5 : 0)) }}>
          <span class="pad__digits">
            {typed}
            {unit && <span class="pad__unit"> {unit}</span>}
          </span>
        </p>
        <button
          class={ready ? 'btn btn--major btn--primary pad__go' : 'btn btn--major pad__go'}
          aria-disabled={!ready}
          onClick={() => {
            if (!ready) {
              haptic('refuse')
              audio.play('phone-refuse')
              return
            }
            onGuess(value)
          }}
        >
          Lock in
        </button>
      </div>
      <div class="pad__keys">
        {KEYS.map((k) => (
          <button key={k} class="pad__key" onClick={() => type(k)} aria-label={k === '⌫' ? 'Delete' : k}>
            {k === '⌫' ? (
              <svg class="pad__erase" viewBox="0 0 24 16" aria-hidden="true">
                <path d="M7 1 H22 V15 H7 L1 8 Z M11 5 L17 11 M17 5 L11 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
              </svg>
            ) : (
              k
            )}
          </button>
        ))}
      </div>
    </div>
  )
}
