import './handover.css'
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { reduced } from './fx.tsx'
import { handoverAt, handoverPlan, type HandoverKind } from './handover.ts'

type Side = 'stage' | 'match'
type Hole = { x: number; y: number; w: number; h: number }
type Leaving = { kind: HandoverKind; side: Side; key: string; node: ComponentChildren; since: number; hole?: Hole | null }

function headlineOf(root: Element): Element | null {
  const marked = root.querySelector('[data-handover-headline]')
  let best: Element | null = marked
  let size = 0
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = marked ? null : walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement
    if (!el || !n.textContent?.trim() || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const box = el.getBoundingClientRect()
    const px = parseFloat(getComputedStyle(el).fontSize)
    if (box.width > 0 && box.height > 0 && px > size) {
      size = px
      best = el
    }
  }
  return best
}

export function Handover({ side, id = '', phone = false, still = false, children }: {
  side: Side
  id?: string
  phone?: boolean
  still?: boolean
  children: ComponentChildren
}) {
  const key = `${side}:${id}`
  const shown = useRef<{ side: Side; key: string; node: ComponentChildren } | null>(null)
  const leaving = useRef<Leaving | null>(null)
  const outEl = useRef<HTMLDivElement>(null)
  const [, tick] = useState(0)

  const was = shown.current
  if (was && was.side !== side) {
    const busy = leaving.current && handoverAt(leaving.current.kind, performance.now() - leaving.current.since, phone).out
    leaving.current = still || reduced() || busy ? null : { kind: side === 'match' ? 'open' : 'close', side: was.side, key: was.key, node: was.node, since: performance.now() }
  }
  shown.current = { side, key, node: children }

  let going = leaving.current
  const out = going ? handoverAt(going.kind, performance.now() - going.since, phone).out : null
  if (!out) going = leaving.current = null
  const plan = going ? handoverPlan(going.kind, phone) : null
  const held = !phone && (out === 'held' || out === 'down')

  useLayoutEffect(() => {
    const now = leaving.current
    if (!now || phone || now.hole !== undefined || !outEl.current) return
    for (const old of outEl.current.querySelectorAll('[data-handover-held]')) old.removeAttribute('data-handover-held')
    const headline = headlineOf(outEl.current)
    const box = headline?.getBoundingClientRect()
    headline?.setAttribute('data-handover-held', '')
    now.hole = box ? { x: box.left + box.width / 2, y: box.top + box.height / 2, w: box.width, h: box.height } : null
    tick((n) => n + 1)
  })
  useEffect(() => {
    if (!going || !plan) return
    const next = held || phone ? plan.end : plan.dim
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(0, going.since + next - performance.now()) + 1)
    return () => clearTimeout(timer)
  })

  const spans = going && plan ? {
    '--handover-dim': `${plan.dim}ms`,
    '--handover-out-delay': `${plan.out.from}ms`,
    '--handover-out-ms': `${plan.out.until - plan.out.from}ms`,
    '--handover-in-delay': `${plan.in.from}ms`,
    '--handover-in-ms': `${plan.in.until - plan.in.from}ms`,
  } : undefined
  const marks = going ? { 'data-kind': going.kind, 'data-phone': phone || undefined } : {}
  const layer = (s: Side) => {
    if (going && going.side === s && s !== side) {
      const hole = going.hole
      return (
        <div
          key={going.key}
          ref={outEl}
          class="handover"
          data-side={s}
          data-handover="out"
          inert
          data-held={held || undefined}
          {...marks}
          style={{ ...spans, ...(hole && { '--hole-x': `${hole.x}px`, '--hole-y': `${hole.y}px`, '--hole-w': `${hole.w}px`, '--hole-h': `${hole.h}px` }) }}
        >
          {going.node}
        </div>
      )
    }
    if (s !== side) return null
    return <div key={key} class="handover" data-side={s} data-handover={going ? 'in' : undefined} {...marks} style={spans}>{children}</div>
  }
  return <>{layer('stage')}{layer('match')}</>
}
