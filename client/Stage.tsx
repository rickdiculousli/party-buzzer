import './stage.css'
import type { RefObject } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { reduced } from './fx.tsx'
import type { Light } from '../shared/wall.ts'

export type RigBeam = { color?: string; cut?: boolean }
export type Rig = { light: Light; color?: string; beams?: { left: RigBeam; right: RigBeam } }

export function rigOf({ light, color, beams }: Rig) {
  const cut = [beams?.left.cut && 'l', beams?.right.cut && 'r'].filter(Boolean).join(' ')
  return {
    'data-light': light,
    'data-beams': beams ? 'split' : undefined,
    'data-cut': cut || undefined,
    style: { '--rig-id': color, '--rig-id-l': beams?.left.color, '--rig-id-r': beams?.right.color },
  }
}

export function useShake(target: RefObject<HTMLElement>, key: string, ready = true) {
  const seen = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!ready) return
    const was = seen.current
    seen.current = key
    if (was === null || was === key) return
    const el = target.current
    if (!el || !key || reduced()) return
    delete el.dataset.shake
    void el.offsetWidth
    el.dataset.shake = ''
  }, [key, ready])
}

export function Stage({ flash = '', miss = '' }: { flash?: string; miss?: string }) {
  const first = useRef({ flash, miss })
  return (
    <>
      <div class="rig" aria-hidden="true">
        <span class="rig__floor" />
        <span class="rig__key" />
        <span class="rig__beam rig__beam--l" />
        <span class="rig__beam rig__beam--r" />
        <span class="rig__lamps" />
        <span class="rig__vignette" />
        <span class="rig__grain" />
      </div>
      {flash && flash !== first.current.flash && <span key={`flash:${flash}`} class="rig-flash" aria-hidden="true" />}
      {miss && miss !== first.current.miss && <span key={`miss:${miss}`} class="rig-flash rig-flash--miss" aria-hidden="true" />}
    </>
  )
}
