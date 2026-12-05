import { useEffect, useRef, useState } from 'preact/hooks'
import type { SoundSettings } from '../shared/protocol.ts'

const SEND_MS = 80
const SETTLE_MS = 600

export const volumePercent = (volume: number) => Math.round(volume * 100)

export function HostSound({ sound, fire }: { sound: SoundSettings; fire: (act: string, data?: unknown) => void }) {
  const [draft, setDraft] = useState<number | null>(null)
  const latest = useRef(0)
  const pending = useRef<ReturnType<typeof setTimeout>>()
  const settle = useRef<ReturnType<typeof setTimeout>>()
  const percent = draft ?? volumePercent(sound.volume)

  useEffect(() => () => {
    clearTimeout(pending.current)
    clearTimeout(settle.current)
  }, [])

  const slide = (value: number) => {
    latest.current = value
    setDraft(value)
    pending.current ??= setTimeout(() => {
      pending.current = undefined
      fire('sound', { volume: latest.current / 100 })
    }, SEND_MS)
    clearTimeout(settle.current)
    settle.current = setTimeout(() => setDraft(null), SETTLE_MS)
  }

  return (
    <div class="desk-sound" role="group" aria-label="Board sound">
      <button
        class={sound.muted ? 'btn btn--no' : 'btn btn--ghost'}
        aria-pressed={sound.muted}
        onClick={() => fire('sound', { muted: !sound.muted })}
      >
        {sound.muted ? 'Muted' : 'Mute'}<span class="key">M</span>
      </button>
      <label class="field desk-sound__volume">
        Volume
        <input
          class="slider"
          type="range"
          min={0}
          max={100}
          step={5}
          value={percent}
          style={{ '--pos': percent / 100 }}
          onInput={(e) => slide(Number((e.target as HTMLInputElement).value))}
        />
        <span class="readout desk-sound__now">{percent}</span>
      </label>
      <label class="field">
        Music
        <input
          class="toggle"
          type="checkbox"
          checked={sound.music}
          onChange={(e) => fire('sound', { music: (e.target as HTMLInputElement).checked })}
        />
      </label>
    </div>
  )
}
