import { useEffect, useState } from 'preact/hooks'
import { position } from './mixer.ts'

export function Position({ loop, bars, on }: { loop: number; bars: number; on: boolean }) {
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (!on) return setAt(0)
    let raf = 0
    const tick = () => { setAt(position()); raf = requestAnimationFrame(tick) }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [on])
  const bar = loop / bars, b = Math.floor(at / bar), beat = Math.floor(((at % bar) / bar) * 4)
  return (
    <span class="shaper__where" aria-label="where the loop is">
      <span class="readout readout--ms shaper__bar">{on ? `bar ${b + 1}.${beat + 1}` : `${bars} bars`}</span>
      <span class="shaper__bars">{Array.from({ length: bars }, (_, i) => <i key={i} class={on && i === b ? 'is-on' : on && i < b ? 'is-past' : ''} />)}</span>
    </span>
  )
}
