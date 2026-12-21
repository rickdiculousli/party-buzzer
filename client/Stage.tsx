import './stage.css'
import type { RefObject } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { reduced } from './fx.tsx'
import { FIXTURE, HEADER, HEADLINE, QUIET_TREE, aimOf, inLight, isRelevantMutation, needsHeadlines, restOf, type Box, type Fixture } from './rig.ts'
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

function washOn(t: HTMLElement): HTMLElement | null {
  for (const c of t.children) if (c.classList.contains('rig-wash')) return c as HTMLElement
  return null
}

function ensureWash(t: HTMLElement): HTMLElement {
  const hit = washOn(t)
  if (hit) return hit
  const w = document.createElement('span')
  w.className = 'rig-wash'
  w.setAttribute('aria-hidden', 'true')
  t.appendChild(w)
  return w
}

function hasWash(face: string[]): boolean {
  const c = face[0]?.trim()
  return !!c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)'
}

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

function setProp(el: HTMLElement, name: string, value: string) {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value)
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
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      if (!painted) requestAnimationFrame(() => (painted = true))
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
        const w = washOn(t)
        t.removeAttribute('data-rig-lit')
        if (w) {
          w.style.setProperty('--rig-from-lit', getComputedStyle(w, '::before').opacity)
          w.style.setProperty('--rig-from-flare', getComputedStyle(w, '::after').opacity)
          WAS.forEach((p, i) => t.style.setProperty(p, face[i]))
          t.setAttribute('data-rig-leaving', '')
        }
      }
      for (const t of now) {
        if (lit.has(t)) continue
        const w = washOn(t)
        if (w && t.hasAttribute('data-rig-leaving')) w.style.setProperty('--rig-from-lit', getComputedStyle(w, '::before').opacity)
        else w?.style.removeProperty('--rig-from-lit')
        w?.style.removeProperty('--rig-from-flare')
        t.removeAttribute('data-rig-leaving')
        t.setAttribute('data-rig-lit', '')
      }
      const armed = light === 'standby' && board.dataset.light === 'open' && board.dataset.beams === 'split'
      light = board.dataset.light
      if (armed && !reduced()) {
        for (const t of now) if (lit.has(t)) for (const a of t.getAnimations({ subtree: true })) if (a instanceof CSSAnimation && (a.animationName === 'rig-wash-land' || a.animationName === 'rig-wash-flare')) {
          const timing = a.effect!.getComputedTiming()
          a.currentTime = Number(timing.delay) + Number(timing.duration) * 0.08
        }
      }
      lit = new Map([...now].map((t) => {
        const cs = getComputedStyle(t)
        const face = ON.map((p) => cs.getPropertyValue(p))
        if (hasWash(face)) ensureWash(t)
        return [t, face]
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
      const lb = box(l)
      const rb = box(r)
      const aim = aimOf(at.width, at.height, lb, rb, needsHeadlines(at.width, lb, rb, fx) ? headlines(board, [l, r], at) : [], fx)
      if (!aim) return el.removeAttribute('data-aim')
      const px = (n: number) => `${n.toFixed(1)}px`
      const top = header(board, [l, r], at)
      const gatherOn: string[] = []
      for (const [side, s] of [['l', aim.l], ['r', aim.r]] as const) {
        const hit = s ? inLight(at.width, at.height, side, s, top, 1, fx) : []
        if (hit.length) gatherOn.push(side)
        if (!s) continue
        setProp(el, `--rig-${side}x`, px(s.x))
        setProp(el, `--rig-${side}y`, px(s.y))
        setProp(el, `--rig-${side}b`, px(s.bottom))
        setProp(el, `--rig-${side}-reach`, s.reach.toFixed(4))
        setProp(el, `--rig-${side}-enter`, s.enter.toFixed(4))
        setProp(el, `--rig-${side}-narrow`, s.narrow.toFixed(4))
      }
      if (gatherOn.length) el.setAttribute('data-gather', aim.l && aim.r ? 'l r' : gatherOn.join(' '))
      else el.removeAttribute('data-gather')
      const out = [aim.l?.out && 'l', aim.r?.out && 'r'].filter(Boolean).join(' ')
      if (out) el.setAttribute('data-out', out)
      else el.removeAttribute('data-out')
      for (const t of now) setProp(t, '--rig-h', px(t.getBoundingClientRect().height))
      setProp(el, '--rig-px', px(aim.pool.x))
      setProp(el, '--rig-py', px(aim.pool.y))
      setProp(el, '--rig-pb', px(aim.pool.bottom))
      setProp(el, '--rig-pool-sx', aim.pool.sx.toFixed(4))
      setProp(el, '--rig-pool-sy', aim.pool.sy.toFixed(4))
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
        setProp(el, '--rig-px', `${pool.x.toFixed(1)}px`)
        setProp(el, '--rig-pb', `${pool.bottom.toFixed(1)}px`)
        setProp(el, '--rig-pool-sx', pool.sx.toFixed(4))
        el.setAttribute('data-pool', '')
      } else el.removeAttribute('data-pool')
      const aims = { l: Math.atan2((0.5 - fx.l) * at.width, 0.58 * at.height), r: Math.atan2((fx.r - 0.5) * at.width, 0.58 * at.height) }
      const splay = (parseFloat(cs.getPropertyValue('--rig-splay')) * Math.PI) / 180
      const spread = parseFloat(cs.getPropertyValue('--rig-spread'))
      const spots: Partial<Record<'l' | 'r', ReturnType<typeof restOf>>> = {}
      let anyHit = false
      for (const side of ['l', 'r'] as const) {
        const beam = el.querySelector(`.rig__beam--${side}`)
        const cut = beam ? (parseFloat(getComputedStyle(beam).getPropertyValue('--rig-cut-splay')) * Math.PI) / 180 || 0 : 0
        const s = b && restOf(at.width, at.height, side, side === 'l' ? splay + cut - aims.l : aims.r - splay - cut, b, fx)
        if (!s) continue
        spots[side] = s
        if (inLight(at.width, at.height, side, s, top, spread, fx).length) anyHit = true
      }
      if (anyHit) {
        for (const side of ['l', 'r'] as const) {
          if (spots[side]) setProp(el, `--rig-${side}-enter`, spots[side]!.enter.toFixed(4))
        }
        el.setAttribute('data-gather', 'l r')
      } else el.removeAttribute('data-gather')
    }
    const soon = () => { frame ||= requestAnimationFrame(measure) }
    const ended = (e: Event) => {
      const t = e.target as HTMLElement
      if (e instanceof AnimationEvent && e.animationName === 'rig-wash-leave') {
        const host = t.classList.contains('rig-wash') ? t.parentElement : t
        if (host) {
          host.removeAttribute('data-rig-leaving')
          for (const p of WAS) host.style.removeProperty(p)
        }
        if (t.classList.contains('rig-wash')) t.remove()
      }
      if (!el.contains(t) && !t.closest(QUIET_TREE)) soon()
    }
    const marks = new MutationObserver((records) => { if (isRelevantMutation(records)) measure() })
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
      for (const w of board.querySelectorAll('.rig-wash')) w.remove()
    }
  }, [])
}

export function Stage({ flash = '', miss = '', podium = '' }: { flash?: string; miss?: string; podium?: string }) {
  const first = useRef({ flash, miss })
  const rig = useRef<HTMLDivElement>(null)
  useAim(rig)
  const struck = useRef(podium)
  useLayoutEffect(() => {
    const el = rig.current
    const was = struck.current
    struck.current = podium
    if (!el) return
    if (!podium || podium === 'build' || podium === 'podium') {
      delete el.dataset.strike
      return
    }
    if (podium === was || reduced()) return
    delete el.dataset.strike
    void el.offsetWidth
    el.dataset.strike = ''
    const done = (e: AnimationEvent) => {
      if ((e.animationName === 'rig-strike' || e.animationName === 'rig-strike-gold') && (e.target as Element)?.classList.contains('rig__side--r')) {
        delete el.dataset.strike
        el.removeEventListener('animationend', done)
      }
    }
    el.addEventListener('animationend', done)
    return () => el.removeEventListener('animationend', done)
  }, [podium])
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
