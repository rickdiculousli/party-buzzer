import './stage.css'
import type { RefObject } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { reduced } from './fx.tsx'
import { FIXTURE, HEADER, HEADLINE, aimOf, inLight, restOf, type Box, type Fixture } from './rig.ts'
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

function header(board: Element, marks: (Element | null)[], at: DOMRect): Box[] {
  const boxes: Box[] = []
  const chips = new Set<Element>()
  const walk = document.createTreeWalker(board, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement
    if (!el || !n.textContent?.trim() || marks.some((m) => m?.contains(el))) continue
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const chip = el.closest('.chip')
    if (chip && chips.has(chip)) continue
    if (chip) chips.add(chip)
    const range = document.createRange()
    range.selectNodeContents(n)
    for (const b of chip ? [chip.getBoundingClientRect()] : range.getClientRects()) {
      if (!b.width || !b.height || b.top - at.top > HEADER * at.height || b.left >= at.right || b.right <= at.left) continue
      boxes.push({ x: b.left - at.left, y: b.top - at.top, w: b.width, h: b.height })
    }
  }
  return boxes
}

function holes(w: number, h: number, boxes: Box[]) {
  const rest = boxes.slice(3)
  const four = boxes.length > 4 ? [...boxes.slice(0, 3), {
    x: Math.min(...rest.map((b) => b.x)),
    y: Math.min(...rest.map((b) => b.y)),
    w: Math.max(...rest.map((b) => b.x + b.w)) - Math.min(...rest.map((b) => b.x)),
    h: Math.max(...rest.map((b) => b.y + b.h)) - Math.min(...rest.map((b) => b.y)),
  }] : boxes
  const soft = (14 * h) / 1080
  const rects = four.map((b) => `<rect x="${Math.round(b.x - soft)}" y="${Math.round(b.y - soft)}" width="${Math.round(b.w + 2 * soft)}" height="${Math.round(b.h + 2 * soft)}"/>`).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(w)} ${Math.round(h)}" preserveAspectRatio="none"><filter id="s" filterUnits="userSpaceOnUse" x="0" y="0" width="${Math.round(w)}" height="${Math.round(h)}"><feGaussianBlur stdDeviation="${soft.toFixed(1)}"/></filter><g filter="url(#s)">${rects}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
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
    let light = board.dataset.light
    let painted = false
    const swings = new Map<Element, Animation>()
    const beams = () => [...el.querySelectorAll('.rig__beam')]
    const turn = (b: Element) => {
      const cs = getComputedStyle(b)
      const m = new DOMMatrix(cs.transform)
      return (Math.atan2(m.b, m.a) * 180) / Math.PI + (parseFloat(cs.rotate) || 0)
    }
    const swing = (from: number[]) => {
      const cs = getComputedStyle(el)
      const settle = cs.getPropertyValue('--rig-settle-dur').trim()
      const ms = parseFloat(settle) * (settle.endsWith('ms') ? 1 : 1000) * 0.35
      beams().forEach((b, i) => {
        for (const a of b.getAnimations()) if (a instanceof CSSTransition && a.transitionProperty === 'transform') a.cancel()
        swings.get(b)?.cancel()
        const d = ((from[i] - turn(b) + 540) % 360) - 180
        if (Math.abs(d) < 0.05 || reduced() || !ms) return
        swings.set(b, b.animate([{ rotate: `${d}deg` }, { rotate: '0deg' }], { duration: ms, easing: cs.getPropertyValue('--ease').trim() || 'ease', composite: 'add' }))
      })
    }
    const sizes = new ResizeObserver(() => soon())
    const fixture = (): Fixture => {
      const cs = getComputedStyle(el)
      const at = (side: 'l' | 'r') => parseFloat(cs.getPropertyValue(`--rig-fixture-${side}`)) / 100
      return { l: at('l') || FIXTURE.l, r: at('r') || FIXTURE.r, y: FIXTURE.y }
    }
    const measure = () => {
      frame = 0
      requestAnimationFrame(() => (painted = true))
      const from = beams().map(turn)
      const [l, r] = marked(board)
      const subject = l || r || board.classList.contains('board--match') ? null : board.querySelector('[data-rig-subject]')
      const next = [board, ...new Set([l, r, subject].filter((t): t is Element => !!t))]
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
      const armed = light === 'standby' && board.dataset.light === 'open' && board.dataset.beams === 'split'
      light = board.dataset.light
      if (armed && !reduced()) {
        for (const t of now) if (lit.has(t)) for (const a of t.getAnimations()) if (a instanceof CSSAnimation && a.animationName === 'rig-land') {
          const timing = a.effect!.getComputedTiming()
          a.currentTime = Number(timing.delay) + Number(timing.duration) * 0.08
        }
      }
      lit = new Map([...now].map((t) => {
        const cs = getComputedStyle(t)
        return [t, ON.map((p) => cs.getPropertyValue(p))]
      }))
      const at = el.getBoundingClientRect()
      const box = (t: Element | null): Box | null => {
        const b = t?.getBoundingClientRect()
        return b && b.width && b.height ? { x: b.left - at.left, y: b.top - at.top, w: b.width, h: b.height } : null
      }
      if (!l && !r) {
        last = [null, null]
        el.removeAttribute('data-out')
        el.removeAttribute('data-aim')
        return rest(box(subject), header(board, [subject], at), at)
      }
      el.removeAttribute('data-gather')
      el.removeAttribute('data-pool')
      const fx = fixture()
      const aim = aimOf(at.width, at.height, box(l), box(r), headlines(board, [l, r], at), fx)
      if (!aim) return el.removeAttribute('data-aim')
      const px = (n: number) => `${n.toFixed(1)}px`
      const top = header(board, [l, r], at)
      for (const [side, s] of [['l', aim.l], ['r', aim.r]] as const) {
        const hit = s ? inLight(at.width, at.height, side, s, top, 1, fx) : []
        el.style.setProperty(`--rig-${side}-gather`, hit.length ? '1' : '0')
        if (hit.length) el.style.setProperty(`--rig-${side}-holes`, holes(at.width, at.height, hit))
        if (!s) continue
        el.style.setProperty(`--rig-${side}x`, px(s.x))
        el.style.setProperty(`--rig-${side}y`, px(s.y))
        el.style.setProperty(`--rig-${side}b`, px(s.bottom))
        el.style.setProperty(`--rig-${side}-reach`, s.reach.toFixed(4))
        el.style.setProperty(`--rig-${side}-enter`, s.enter.toFixed(4))
        el.style.setProperty(`--rig-${side}-narrow`, s.narrow.toFixed(4))
      }
      const out = [aim.l?.out && 'l', aim.r?.out && 'r'].filter(Boolean).join(' ')
      if (out) el.setAttribute('data-out', out)
      else el.removeAttribute('data-out')
      for (const t of now) t.style.setProperty('--rig-h', px(t.getBoundingClientRect().height))
      el.style.setProperty('--rig-px', px(aim.pool.x))
      el.style.setProperty('--rig-py', px(aim.pool.y))
      el.style.setProperty('--rig-pb', px(aim.pool.bottom))
      el.style.setProperty('--rig-pool-sx', aim.pool.sx.toFixed(4))
      el.style.setProperty('--rig-pool-sy', aim.pool.sy.toFixed(4))
      el.setAttribute('data-aim', [aim.l && 'l', aim.r && 'r'].filter(Boolean).join(' '))
      if (painted && (l !== last[0] || r !== last[1])) swing(from)
      if (l === last[0] && r === last[1]) return
      last = [l, r]
      el.removeAttribute('data-travel')
      void el.offsetWidth
      el.setAttribute('data-travel', '')
    }
    const rest = (b: Box | null, top: Box[], at: DOMRect) => {
      const cs = getComputedStyle(el)
      const fx = fixture()
      const pool = b && aimOf(at.width, at.height, b, null, [], fx)?.pool
      if (pool) {
        el.style.setProperty('--rig-px', `${pool.x.toFixed(1)}px`)
        el.style.setProperty('--rig-pb', `${pool.bottom.toFixed(1)}px`)
        el.style.setProperty('--rig-pool-sx', pool.sx.toFixed(4))
        el.setAttribute('data-pool', '')
      } else el.removeAttribute('data-pool')
      const aims = { l: Math.atan2((0.5 - fx.l) * at.width, 0.58 * at.height), r: Math.atan2((fx.r - 0.5) * at.width, 0.58 * at.height) }
      const splay = (parseFloat(cs.getPropertyValue('--rig-splay')) * Math.PI) / 180
      const spread = parseFloat(cs.getPropertyValue('--rig-spread'))
      const gather = (el.getAttribute('data-gather') ?? '').split(' ').filter(Boolean)
      const on: string[] = []
      for (const side of ['l', 'r'] as const) {
        const beam = el.querySelector(`.rig__beam--${side}`)
        const cut = beam ? (parseFloat(getComputedStyle(beam).getPropertyValue('--rig-cut-splay')) * Math.PI) / 180 || 0 : 0
        const s = b && restOf(at.width, at.height, side, side === 'l' ? splay + cut - aims.l : aims.r - splay - cut, b, fx)
        const hit = s ? inLight(at.width, at.height, side, s, top, spread, fx) : []
        el.style.setProperty(`--rig-${side}-gather`, hit.length ? '1' : '0')
        if (hit.length) {
          el.style.setProperty(`--rig-${side}-holes`, holes(at.width, at.height, hit))
          el.style.setProperty(`--rig-${side}-enter`, s!.enter.toFixed(4))
        }
        const wrap = el.querySelector(`.rig__side--${side}`)
        const fading = gather.includes(side) && !reduced() && !!wrap && parseFloat(getComputedStyle(wrap).getPropertyValue('--rig-gather')) > 0
        if (hit.length || fading) on.push(side)
      }
      if (on.length) el.setAttribute('data-gather', on.join(' '))
      else el.removeAttribute('data-gather')
    }
    const soon = () => { frame ||= requestAnimationFrame(measure) }
    const ended = (e: Event) => {
      const t = e.target as HTMLElement
      if (e instanceof AnimationEvent && e.animationName === 'rig-leave') {
        t.removeAttribute('data-rig-leaving')
        for (const p of WAS) t.style.removeProperty(p)
        for (const p of FROM) t.style.removeProperty(`--rig-from-${p}`)
      }
      if (!el.contains(t) || (e instanceof TransitionEvent && e.propertyName === '--rig-gather')) soon()
    }
    const marks = new MutationObserver(soon)
    marks.observe(board, { attributes: true, attributeFilter: ['data-rig-target', 'data-rig-subject', 'data-beams', 'data-light', 'data-cut', ...(reduced() ? ['class'] : [])], childList: true, characterData: true, subtree: true })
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
        <span class="rig__side rig__side--l"><span class="rig__beam rig__beam--l" /></span>
        <span class="rig__side rig__side--r"><span class="rig__beam rig__beam--r" /></span>
        <span class="rig__lamps">
          <span class="rig__side rig__side--l rig__lamp--l" />
          <span class="rig__side rig__side--r rig__lamp--r" />
        </span>
        <span class="rig__vignette" />
        <span class="rig__grain" />
      </div>
      {flash && flash !== first.current.flash && <span key={`flash:${flash}`} class="rig-flash" aria-hidden="true" />}
      {miss && miss !== first.current.miss && <span key={`miss:${miss}`} class="rig-flash rig-flash--miss" aria-hidden="true" />}
    </>
  )
}
