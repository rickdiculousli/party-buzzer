import './buzzer.css'
import type { ComponentChildren, JSX } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { COLLECT_MS } from '../shared/protocol.ts'
import type { Mood } from '../shared/wall.ts'
import type { Link } from './link.ts'
import { face, refusable } from './dome.ts'
import { haptic } from './haptics.ts'
import { useAudio } from './audio/context.tsx'

export type Look = Mood | 'primary'
type Press = JSX.TargetedPointerEvent<HTMLElement>

const MEASURE = /^[+−-]?[\d.,]+ ms$/
const CHORD = 0.84
const CLICK_AFTER_LIFT_MS = 700

export function lostWhy(link: Link, saved = false): string | undefined {
  if (link === 'online') return undefined
  if (link === 'connecting') return 'Connecting'
  return saved ? 'Reconnecting — your press is saved' : 'Reconnecting'
}

export function useChanged(text: string): boolean {
  const seen = useRef({ text, changed: false })
  if (text !== seen.current.text) seen.current = { text, changed: true }
  return seen.current.changed
}

export function Buzzer({
  id,
  look,
  tone,
  label,
  sub,
  lost,
  live,
  latched = false,
  since,
  wobble = false,
  inert = false,
  quiet = false,
  still = false,
  submit = false,
  onPress,
  onMove,
  onRelease,
}: {
  id: string
  look: Look
  tone?: string
  label: string
  sub?: ComponentChildren
  lost?: string
  live: boolean
  latched?: boolean
  since?: number
  wobble?: boolean
  inert?: boolean
  quiet?: boolean
  still?: boolean
  submit?: boolean
  onPress?: (e?: Press) => void
  onMove?: (e: Press) => void
  onRelease?: (e: Press) => void
}) {
  const audio = useAudio()
  const ripple = useRef<HTMLSpanElement>(null)
  const refused = useRef(-Infinity)
  const finger = useRef<number | null>(null)
  const lifted = useRef(-Infinity)
  useLayoutEffect(() => {
    finger.current = null
  }, [inert])
  const well = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (live) well.current?.closest('.plunger')?.removeAttribute('data-refuse')
  }, [live])
  const text = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = text.current
    const dome = el?.parentElement
    if (!el || !dome) return
    const fit = () => {
      const over = el.scrollWidth / (dome.clientWidth * CHORD)
      el.style.scale = over > 1 ? String(1 / over) : ''
    }
    fit()
    void document.fonts?.ready.then(fit)
  }, [label])
  const ring = useRef<SVGCircleElement>(null)
  useLayoutEffect(() => {
    if (since !== undefined) ring.current?.style.setProperty('animation-delay', `${Math.min(0, since - performance.now())}ms`)
  }, [since, lost])
  const flash = useRef({ look, latched, n: !inert && (latched || look === 'first') ? 1 : 0 })
  if ((latched && !flash.current.latched) || (look === 'first' && flash.current.look !== 'first')) flash.current.n++
  flash.current.look = look
  flash.current.latched = latched
  const why = lost ?? sub
  const said = typeof why === 'string' ? why : ''
  const shown = face(label)
  const arrives = useChanged(said)
  const wired = !still && !inert

  const refuse = (node: HTMLElement) => {
    const now = performance.now()
    if (!refusable(refused.current, now)) return
    refused.current = now
    node.removeAttribute('data-refuse')
    void node.offsetWidth
    node.setAttribute('data-refuse', '')
    haptic('refuse')
    if (!quiet) audio.play('phone-refuse')
  }

  const down = (e: Press) => {
    if (e.button !== 0 || finger.current !== null) return
    const node = e.currentTarget
    if (!live) {
      if (!latched && look !== 'first' && look !== 'placed') refuse(node)
      return
    }
    node.setAttribute('data-down', '')
    onPress?.(e)
    try {
      node.setPointerCapture(e.pointerId)
      finger.current = e.pointerId
    } catch {
    }
    const ring = ripple.current
    if (ring) {
      const box = node.getBoundingClientRect()
      ring.style.setProperty('--x', `${e.clientX - box.left}px`)
      ring.style.setProperty('--y', `${e.clientY - box.top}px`)
      ring.removeAttribute('data-on')
      void ring.offsetWidth
      ring.setAttribute('data-on', '')
    }
  }

  const move = (e: Press) => {
    if (finger.current === null || e.pointerId === finger.current) onMove?.(e)
  }

  const up = (e: Press) => {
    lifted.current = performance.now()
    if (finger.current !== null && e.pointerId !== finger.current) return
    finger.current = null
    e.currentTarget.removeAttribute('data-down')
    onRelease?.(e)
  }

  const dropped = (e: Press) => {
    if (e.pointerId === finger.current) up(e)
  }

  const click = () => {
    if (live && performance.now() - lifted.current > CLICK_AFTER_LIFT_MS) onPress?.()
  }

  const Tag = inert ? 'div' : 'button'
  return (
    <Tag
      type={inert ? undefined : submit ? 'submit' : 'button'}
      class="plunger"
      data-review-id={id}
      data-mood={look}
      data-tone={tone}
      data-lost={lost ? '' : undefined}
      data-latched={latched ? '' : undefined}
      data-inert={inert ? '' : undefined}
      role={inert ? 'note' : undefined}
      aria-disabled={inert ? undefined : !live}
      aria-label={said ? `${label}. ${said}` : label}
      onPointerDown={wired ? down : undefined}
      onPointerMove={wired ? move : undefined}
      onPointerUp={wired ? up : undefined}
      onPointerCancel={wired ? up : undefined}
      onLostPointerCapture={wired ? dropped : undefined}
      onClick={wired ? click : undefined}
      onAnimationEnd={(e: JSX.TargetedAnimationEvent<HTMLElement>) => { if (e.animationName === 'fx-shake' && e.target === well.current) e.currentTarget.removeAttribute('data-refuse') }}
    >
      <span class="plunger__plate">
        {why ? (
          <span key={said} class={`${MEASURE.test(said) ? 'plunger__why readout readout--ms' : 'plunger__why'}${arrives ? ' fx-rise' : ''}`} style={{ '--len': Math.max(24, said.length) }}>
            {why}
          </span>
        ) : (
          <svg class="plunger__go" viewBox="0 0 64 12" aria-hidden="true">
            <path d="M4 2l8 8 8-8M24 2l8 8 8-8M44 2l8 8 8-8" />
          </svg>
        )}
      </span>
      <span class="plunger__bay">
        <span class="plunger__well" ref={well}>
          <span class="plunger__rays" aria-hidden="true" />
          <span class="plunger__halo" aria-hidden="true" />
          <span class="plunger__dome">
            {(latched || look === 'first') && flash.current.n > 0 && <span key={flash.current.n} class="plunger__flash" aria-hidden="true" />}
            <span ref={text} class={wobble ? 'plunger__label fx-wobble' : 'plunger__label'} style={{ '--face': shown.size }}>
              {shown.lines.map((line) => <span class="plunger__line">{line}</span>)}
            </span>
            {look === 'verdict' && !lost && sub && <span class="plunger__said">{sub}</span>}
          </span>
          {(lost || since !== undefined) && (
            <svg key={lost ? 'seek' : since} class={lost ? 'plunger__ring plunger__ring--seek' : 'plunger__ring'} viewBox="0 0 100 100" aria-hidden="true" style={{ '--collect': `${COLLECT_MS}ms` }}>
              <circle ref={ring} cx="50" cy="50" r="48" pathLength="1" />
            </svg>
          )}
        </span>
      </span>
      <span class="plunger__ripple" aria-hidden="true" ref={ripple} />
    </Tag>
  )
}
