import './stage.css'
import type { RefObject } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { reduced } from './fx.tsx'
import { HEADLINE, aimOf, type Box } from './rig.ts'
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

const ONE = '[data-rig-target]:not([data-rig-target="left"], [data-rig-target="right"])'

function marked(board: HTMLElement) {
  if (board.dataset.beams !== 'split') {
    const one = board.querySelector(ONE)
    return [one, one]
  }
  return [board.querySelector('[data-rig-target="left"]'), board.querySelector('[data-rig-target="right"]')]
}

const ON = ['--rig-on', '--rig-on-shade', '--rig-on-spill']
const WAS = ['--rig-was', '--rig-was-shade', '--rig-was-spill']
const FROM = ['lit', 'flare', 'ink']

function headlines(board: Element, marks: (Element | null)[], at: DOMRect): Box[] {
  const blocks: Box[] = []
  const walk = document.createTreeWalker(board, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement
    if (!el || !n.textContent?.trim() || marks.some((m) => m?.contains(el))) continue
    if (parseFloat(getComputedStyle(el).fontSize) < HEADLINE * at.height) continue
    const range = document.createRange()
    range.selectNodeContents(n)
    const b = range.getBoundingClientRect()
    blocks.push({ x: b.left - at.left, y: b.top - at.top, w: b.width, h: b.height })
  }
  return blocks
}

function useAim(rig: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const el = rig.current
    const board = el?.parentElement
    if (!el || !board) return
    let frame = 0
    let watched: Element[] = []
    let last: (Element | null)[] = [null, null]
    let lit = new Map<HTMLElement, string[]>()
    const sizes = new ResizeObserver(() => soon())
    const measure = () => {
      frame = 0
      const [l, r] = marked(board)
      const next = [board, ...new Set([l, r].filter((t): t is Element => !!t))]
      if (next.length !== watched.length || next.some((t, i) => t !== watched[i])) {
        sizes.disconnect()
        for (const t of next) sizes.observe(t)
        watched = next
      }
      const now = new Set([l, r].filter((t): t is HTMLElement => t instanceof HTMLElement))
      for (const [t, face] of lit) {
        if (now.has(t) || !t.isConnected) continue
        const cs = getComputedStyle(t)
        for (const p of FROM) t.style.setProperty(`--rig-from-${p}`, cs.getPropertyValue(`--rig-${p}`))
        WAS.forEach((p, i) => t.style.setProperty(p, face[i]))
        t.removeAttribute('data-rig-lit')
        t.setAttribute('data-rig-leaving', '')
      }
      for (const t of now) {
        if (lit.has(t)) continue
        if (t.hasAttribute('data-rig-leaving')) t.style.setProperty('--rig-from-lit', getComputedStyle(t).getPropertyValue('--rig-lit'))
        else t.style.removeProperty('--rig-from-lit')
        t.removeAttribute('data-rig-leaving')
        t.setAttribute('data-rig-lit', '')
      }
      lit = new Map([...now].map((t) => {
        const cs = getComputedStyle(t)
        return [t, ON.map((p) => cs.getPropertyValue(p))]
      }))
      if (!l && !r) {
        last = [null, null]
        el.removeAttribute('data-out')
        return el.removeAttribute('data-aim')
      }
      const at = el.getBoundingClientRect()
      const box = (t: Element | null): Box | null => {
        const b = t?.getBoundingClientRect()
        return b && b.width && b.height ? { x: b.left - at.left, y: b.top - at.top, w: b.width, h: b.height } : null
      }
      const aim = aimOf(at.width, at.height, box(l), box(r), headlines(board, [l, r], at))
      if (!aim) return el.removeAttribute('data-aim')
      const px = (n: number) => `${n.toFixed(1)}px`
      for (const [side, s] of [['l', aim.l], ['r', aim.r]] as const) {
        if (!s) continue
        el.style.setProperty(`--rig-${side}x`, px(s.x))
        el.style.setProperty(`--rig-${side}y`, px(s.y))
        el.style.setProperty(`--rig-${side}-reach`, s.reach.toFixed(4))
        el.style.setProperty(`--rig-${side}-enter`, s.enter.toFixed(4))
        el.style.setProperty(`--rig-${side}-narrow`, s.narrow.toFixed(4))
        el.style.setProperty(`--rig-${side}-band`, s.band.toFixed(4))
      }
      const out = [aim.l?.out && 'l', aim.r?.out && 'r'].filter(Boolean).join(' ')
      if (out) el.setAttribute('data-out', out)
      else el.removeAttribute('data-out')
      for (const t of now) t.style.setProperty('--rig-h', px(t.getBoundingClientRect().height))
      el.style.setProperty('--rig-px', px(aim.pool.x))
      el.style.setProperty('--rig-py', px(aim.pool.y))
      el.style.setProperty('--rig-pool-sx', aim.pool.sx.toFixed(4))
      el.style.setProperty('--rig-pool-sy', aim.pool.sy.toFixed(4))
      el.setAttribute('data-aim', [aim.l && 'l', aim.r && 'r'].filter(Boolean).join(' '))
      if (l === last[0] && r === last[1]) return
      last = [l, r]
      el.removeAttribute('data-travel')
      void el.offsetWidth
      el.setAttribute('data-travel', '')
    }
    const soon = () => { frame ||= requestAnimationFrame(measure) }
    const ended = (e: Event) => {
      const t = e.target as HTMLElement
      if (e instanceof AnimationEvent && e.animationName === 'rig-leave') {
        t.removeAttribute('data-rig-leaving')
        for (const p of WAS) t.style.removeProperty(p)
        for (const p of FROM) t.style.removeProperty(`--rig-from-${p}`)
      }
      if (!el.contains(t)) soon()
    }
    const marks = new MutationObserver(soon)
    marks.observe(board, { attributes: true, attributeFilter: ['data-rig-target', 'data-beams'], childList: true, subtree: true })
    board.addEventListener('transitionend', ended)
    board.addEventListener('animationend', ended)
    measure()
    return () => {
      cancelAnimationFrame(frame)
      marks.disconnect()
      sizes.disconnect()
      board.removeEventListener('transitionend', ended)
      board.removeEventListener('animationend', ended)
    }
  }, [])
}

export function Stage({ flash = '', miss = '' }: { flash?: string; miss?: string }) {
  const first = useRef({ flash, miss })
  const rig = useRef<HTMLDivElement>(null)
  useAim(rig)
  return (
    <>
      <div ref={rig} class="rig" aria-hidden="true">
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
