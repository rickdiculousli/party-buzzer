import { test, expect, type Page } from '@playwright/test'
import { room } from '../../shared/fixtures.ts'
import type { Round, State } from '../../shared/protocol.ts'
import { reviewSurface } from './scope.ts'

const SIZES = [
  { width: 1280, height: 720 },
  { width: 1024, height: 600 },
]

const NOW = 1_700_000_000_000

const svgImage = (w: number, h: number, fill: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.3}" fill="#f5ede0"/></svg>`)}`

function baseState(round: Partial<Round>, extra: Partial<State> = {}): State {
  const s = room()
  s.players = [
    { id: 'ada', name: 'Ada', hue: 0, connected: true },
    { id: 'bo', name: 'Bo', hue: 2, connected: true },
    { id: 'cy', name: 'Cy', hue: 4, connected: true },
    { id: 'di', name: 'Di', hue: 6, connected: true },
    { id: 'ed', name: 'Ed', hue: 8, connected: true },
    { id: 'fen', name: 'Fen', hue: 10, connected: true },
  ]
  s.scores = { ada: 400, bo: 200, cy: 600, di: 200, ed: 0, fen: 400 }
  s.readingActive = true
  s.round = {
    questionId: 'q-1',
    attemptId: 'a-1',
    value: 400,
    phase: 'ARMED',
    armedAt: NOW - 2000,
    order: [],
    total: 0,
    lockedOut: [],
    ...round,
  }
  return { ...s, ...extra }
}

type Rect = { top: number; left: number; width: number; height: number }
type FitFinding = { scroll: string | null; bounds: string[]; overlaps: string[] }

function measureFit(): FitFinding {
  const EPS = 0.5
  type Box = { l: number; t: number; r: number; b: number }
  const name = (el: Element) => {
    const id = el.getAttribute('data-review-id')
    if (id) return id
    const cls = [...el.classList].filter((c) => !c.startsWith('fx-')).slice(0, 2).join('.')
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`
  }
  const REPLACED = ['img', 'svg', 'canvas', 'input', 'button', 'select', 'textarea', 'video']
  const shows = (el: Element, cs: CSSStyleDeclaration) => {
    if (REPLACED.includes(el.tagName.toLowerCase())) return true
    if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') return true
    if (cs.backgroundImage !== 'none' || cs.boxShadow !== 'none') return true
    const sides = ['top', 'right', 'bottom', 'left']
    if (sides.some((s) => parseFloat(cs.getPropertyValue(`border-${s}-width`)) > 0 && cs.getPropertyValue(`border-${s}-style`) !== 'none')) return true
    return [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== '')
  }
  const visible = (el: Element) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })
  const shown = (el: Element): Box => {
    const b = el.getBoundingClientRect()
    let r = { l: b.left, t: b.top, r: b.right, b: b.bottom }
    for (let e = el.parentElement; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e)
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
      const c = e.getBoundingClientRect()
      r = { l: Math.max(r.l, c.left), t: Math.max(r.t, c.top), r: Math.min(r.r, c.right), b: Math.min(r.b, c.bottom) }
    }
    return r
  }

  const boxes: { el: Element; r: Box }[] = []
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('[data-overlap], [aria-hidden="true"]')) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'inline' || cs.display === 'contents') continue
    if (!shows(el, cs) || !visible(el)) continue
    const r = shown(el)
    if (r.r - r.l <= EPS || r.b - r.t <= EPS) continue
    boxes.push({ el, r })
  }

  const root = document.scrollingElement ?? document.documentElement
  const y = root.scrollHeight - innerHeight
  const x = root.scrollWidth - innerWidth
  const scroll = y > 0 || x > 0
    ? [y > 0 && `${y}px down`, x > 0 && `${x}px across`].filter(Boolean).join(', ')
    : null
  const bounds = boxes
    .filter(({ r }) => r.l < -EPS || r.t < -EPS || r.r > innerWidth + EPS || r.b > innerHeight + EPS)
    .map(({ el }) => name(el))
  const overlaps: string[] = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]
      const b = boxes[j]
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      const w = Math.min(a.r.r, b.r.r) - Math.max(a.r.l, b.r.l)
      const h = Math.min(a.r.b, b.r.b) - Math.max(a.r.t, b.r.t)
      if (w > EPS && h > EPS) overlaps.push(`${name(a.el)} × ${name(b.el)}`)
    }
  }
  return { scroll, bounds: [...new Set(bounds)], overlaps: [...new Set(overlaps)] }
}

async function openLive(page: Page) {
  await page.goto('/review-frame.html?live=1&scenario=choice-listening')
  await page.locator('html[data-review-ready="true"]').waitFor({ state: 'attached' })
}

async function setBoard(
  page: Page,
  state: State,
  opts: { open?: boolean; settled?: boolean; retired?: boolean; now?: number } = {},
) {
  await page.evaluate(({ state, opts }) => {
    const fn = (window as unknown as { __setBoard: (p: unknown) => void }).__setBoard
    fn({
      socket: { state, connected: true, now: opts.now ?? 1_700_000_000_000 },
      open: opts.open ?? true,
      settled: opts.settled ?? false,
      retired: opts.retired ?? false,
    })
  }, { state, opts })
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
}

async function sampleFrames(page: Page, selectors: string[], frames = 8) {
  return page.evaluate(({ selectors, frames }) => {
    return new Promise<Record<string, { rect: Rect | null; opacity: number | null }>[]>((resolve) => {
      const out: Record<string, { rect: Rect | null; opacity: number | null }>[] = []
      const step = () => {
        const snap: Record<string, { rect: Rect | null; opacity: number | null }> = {}
        for (const sel of selectors) {
          const el = document.querySelector(sel)
          if (!el) {
            snap[sel] = { rect: null, opacity: null }
          } else {
            const b = el.getBoundingClientRect()
            snap[sel] = {
              rect: { top: b.top, left: b.left, width: b.width, height: b.height },
              opacity: parseFloat(getComputedStyle(el).opacity),
            }
          }
        }
        out.push(snap)
        if (out.length >= frames) resolve(out)
        else requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
  }, { selectors, frames })
}

async function settleAnims(page: Page, scope?: string) {
  await page.evaluate((sel) => {
    const root = sel ? document.querySelector(sel) : document.body
    if (!root) return
    for (const a of document.getAnimations()) {
      const t = a.effect && 'target' in a.effect ? (a.effect as KeyframeEffect).target : null
      if (!t || !root.contains(t)) continue
      const iter = a.effect?.getTiming().iterations
      if (iter !== Infinity) a.finish()
    }
  }, scope)
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
}

const STILL = '*, *::before, *::after { animation-delay: -10s !important; animation-iteration-count: 1 !important; transition: none !important; }'

async function assertFits(page: Page, label: string, freeze = false) {
  let tag: { remove: () => void } | null = null
  if (freeze) {
    await page.evaluate((css) => {
      const s = document.createElement('style')
      s.id = 'q-still'
      s.textContent = css
      document.head.append(s)
    }, STILL)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    tag = { remove: () => {} }
  } else {
    await settleAnims(page)
  }
  const f = await page.evaluate(measureFit)
  const gather = await page.evaluate(() => document.querySelector('.rig')?.getAttribute('data-gather') ?? null)
  if (tag) await page.evaluate(() => document.getElementById('q-still')?.remove())
  expect.soft(gather === null || gather === 'l r', `${label}: asymmetric rig gather "${gather}"`).toBe(true)
  expect.soft(f.scroll, `${label}: page scrolls`).toBeNull()
  expect.soft(f.bounds, `${label}: boxes leave screen`).toEqual([])
  expect.soft(f.overlaps, `${label}: boxes overlap`).toEqual([])
}

const SURFACE = reviewSurface()

test.describe.configure({ mode: 'parallel' })

if (SURFACE !== 'phone') {
  const CHOICE_VARIANTS = [
    {
      name: 'short-1line',
      question: 'Which planet is closest to the Sun?',
      choices: ['Venus', 'Mercury', 'Mars', 'Earth'],
      correct: 1,
    },
    {
      name: 'medium-2line',
      question: 'Which country has the longest total coastline in the world when islands are counted?',
      choices: ['Russian Federation', 'Republic of Indonesia', 'Commonwealth of Australia', 'Canada'],
      correct: 3,
    },
    {
      name: 'long-3line-wrapping-options',
      question: 'In 1993, Russian cosmonaut Aleksandr Serebrov carried a Game Boy aboard the Mir space station, making which puzzle game the first video game ever played in outer space?',
      choices: ['Super Mario Land 2: Six Golden Coins', 'Tetris by Alexey Pajitnov', 'The Legend of Zelda: Link’s Awakening', 'Space Invaders Deluxe Edition'],
      correct: 1,
    },
    {
      name: 'two-options',
      question: 'Does sound travel faster through dry air at sea level or through liquid seawater?',
      choices: ['Dry air at sea level', 'Liquid seawater'],
      correct: 1,
    },
  ]

  for (const v of CHOICE_VARIANTS) {
    test(`choice transitions and fit: ${v.name}`, { tag: ['@board', '@core', '@choice', '@quiz', '@questions'] }, async ({ page }) => {
      await openLive(page)
      for (const size of SIZES) {
        const at = `${v.name}@${size.width}x${size.height}`
        await page.setViewportSize(size)
        const qid = `mc-${v.name}-${size.width}`

        await setBoard(page, baseState({
          questionId: qid,
          kind: 'choice',
          choiceCount: v.choices.length,
          whole: v.question,
          fragments: [v.question],
        }))
        const before = (await sampleFrames(page, ['.board__question', '.board__choices', '.board__grid'], 2))[1]
        expect(before['.board__question'].rect, `${at}: question mounted`).not.toBeNull()
        expect(before['.board__grid'].rect, `${at}: waiting grid mounted`).not.toBeNull()
        await assertFits(page, `${at} listening`)

        await page.evaluate(({ state }) => {
          const fn = (window as unknown as { __setBoard: (p: unknown) => void }).__setBoard
          fn({ socket: { state, connected: true, now: 1_700_000_000_000 }, open: true, settled: false, retired: false })
        }, {
          state: baseState({
            questionId: qid,
            kind: 'choice',
            choiceCount: v.choices.length,
            whole: v.question,
            fragments: [v.question],
            choices: v.choices,
            window: 0,
            closesAt: NOW + 15_000,
            answers: { ada: v.correct, bo: 0 },
          }),
        })
        const frames = await sampleFrames(page, ['.board__question', '.board__choices', '.board__grid'], 8)
        for (const [idx, snap] of frames.entries()) {
          expect(snap['.board__choices'].opacity, `${at} picking frame ${idx}: wrapper opacity must stay 1`).toBeCloseTo(1, 2)
          expect(Math.abs(snap['.board__question'].rect!.top - before['.board__question'].rect!.top), `${at} picking frame ${idx}: question top drifted`).toBeLessThanOrEqual(1)
          expect(Math.abs(snap['.board__question'].rect!.height - before['.board__question'].rect!.height), `${at} picking frame ${idx}: question height drifted`).toBeLessThanOrEqual(1)
          expect(Math.abs(snap['.board__grid'].rect!.top - before['.board__grid'].rect!.top), `${at} picking frame ${idx}: grid top drifted`).toBeLessThanOrEqual(1)
        }
        await assertFits(page, `${at} picking`)

        await setBoard(page, baseState({
          questionId: qid,
          kind: 'choice',
          choiceCount: v.choices.length,
          whole: v.question,
          fragments: [v.question],
          choices: v.choices,
          window: 0,
          answers: { ada: v.correct, bo: 0, cy: v.correct, di: 0 },
          truth: v.correct,
          settledAt: NOW - 10_000,
          award: { name: 'Ada', points: 400 },
        }))
        await assertFits(page, `${at} reveal`, true)
      }
    })
  }

  const CLOSEST_VARIANTS: {
    name: string
    question: string
    unit?: string
    plain?: true
    guesses: Record<string, number>
    truth: number
    paid: Record<string, number>
    nearest: number
  }[] = [
    {
      name: 'short-unit',
      question: 'How many steps are in the Eiffel Tower to the top?',
      unit: 'steps',
      guesses: { ada: 1650, bo: 1200, cy: 1820, di: 1670 },
      truth: 1665,
      paid: { di: 200, ada: 100 },
      nearest: 5,
    },
    {
      name: 'long-question-crowded-plain',
      question: 'Opened to traffic after four years of construction across the strait, in what calendar year did the Golden Gate Bridge officially open to pedestrians and automobiles?',
      plain: true,
      guesses: { ada: 1937, bo: 1929, cy: 1935, di: 1941, ed: 1938, fen: 1950 },
      truth: 1937,
      paid: { ada: 400, ed: 200 },
      nearest: 0,
    },
  ]

  for (const v of CLOSEST_VARIANTS) {
    test(`closest transitions and fit: ${v.name}`, { tag: ['@board', '@core', '@closest', '@quiz', '@questions'] }, async ({ page }) => {
      await openLive(page)
      for (const size of SIZES) {
        const at = `${v.name}@${size.width}x${size.height}`
        await page.setViewportSize(size)
        const qid = `cl-${v.name}-${size.width}`

        await setBoard(page, baseState({
          questionId: qid,
          kind: 'closest',
          whole: v.question,
          fragments: [v.question],
        }))
        const before = (await sampleFrames(page, ['.board__question', '.closest', '.closest__line'], 2))[1]
        expect(before['.closest__line'].rect, `${at}: waiting line mounted`).not.toBeNull()
        await assertFits(page, `${at} listening`)

        await page.evaluate(({ state }) => {
          const fn = (window as unknown as { __setBoard: (p: unknown) => void }).__setBoard
          fn({ socket: { state, connected: true, now: 1_700_000_000_000 }, open: true, settled: false, retired: false })
        }, {
          state: baseState({
            questionId: qid,
            kind: 'closest',
            whole: v.question,
            fragments: [v.question],
            window: 0, ...(v.unit && { unit: v.unit }), ...(v.plain && { plain: v.plain }), closesAt: NOW + 15_000,
            answers: { ada: v.guesses.ada },
          }),
        })
        const frames = await sampleFrames(page, ['.board__question', '.closest', '.closest__line'], 8)
        for (const [idx, snap] of frames.entries()) {
          expect(snap['.closest'].opacity, `${at} guessing frame ${idx}: line container opacity dipped`).toBeCloseTo(1, 2)
          expect(Math.abs(snap['.board__question'].rect!.top - before['.board__question'].rect!.top), `${at} guessing frame ${idx}: question top drifted`).toBeLessThanOrEqual(1)
          expect(Math.abs(snap['.closest__line'].rect!.top - before['.closest__line'].rect!.top), `${at} guessing frame ${idx}: line top drifted`).toBeLessThanOrEqual(1)
          expect(Math.abs(snap['.closest__line'].rect!.height - before['.closest__line'].rect!.height), `${at} guessing frame ${idx}: line height drifted`).toBeLessThanOrEqual(1)
        }
        await assertFits(page, `${at} guessing`)

        await setBoard(page, baseState({
          questionId: qid,
          kind: 'closest',
          whole: v.question,
          fragments: [v.question],
          window: 0, ...(v.unit && { unit: v.unit }), ...(v.plain && { plain: v.plain }), closesAt: NOW - 10_000,
          answers: v.guesses,
          truth: v.truth,
          paid: v.paid,
          nearest: v.nearest,
          settledAt: NOW - 10_000,
        }))
        await assertFits(page, `${at} reveal`, true)
      }
    })
  }

  const PROGRESSIVE_VARIANTS = [
    { name: 'short-1line', text: 'What is the dot over a lowercase letter "i" or "j" called?' },
    { name: 'medium-2line', text: 'Its name comes from the Japanese words for "empty" and "orchestra." Name this bar pastime where singers read lyrics off a screen.' },
    { name: 'long-quizbowl-4line', text: 'Located in the South Pacific more than 1,600 miles from the nearest land, its closest human neighbors are often astronauts aboard the International Space Station. Named after a Jules Verne submarine captain, what is this oceanic pole of inaccessibility called?' },
  ]

  for (const v of PROGRESSIVE_VARIANTS) {
    test(`progressive buzz text stays pinned while words reveal: ${v.name}`, { tag: ['@board', '@core', '@quiz', '@questions'] }, async ({ page }) => {
      await openLive(page)
      for (const size of SIZES) {
        const at = `${v.name}@${size.width}x${size.height}`
        await page.setViewportSize(size)
        const qid = `prog-${v.name}-${size.width}`
        const cuts = [0, 0.2, 0.55, 0.85, 1]
        let anchor: Rect | null = null
        for (const frac of cuts) {
          const shown = v.text.slice(0, Math.round(v.text.length * frac))
          await setBoard(page, baseState({
            questionId: qid,
            whole: v.text,
            fragments: shown ? [shown] : [],
          }))
          const snap = (await sampleFrames(page, ['.board__question'], 2))[1]
          const rect = snap['.board__question'].rect!
          expect(rect, `${at} frac=${frac}: question rendered`).not.toBeNull()
          if (!anchor) anchor = rect
          else {
            expect(Math.abs(rect.top - anchor.top), `${at} frac=${frac}: question top shifted`).toBeLessThanOrEqual(1)
            expect(Math.abs(rect.height - anchor.height), `${at} frac=${frac}: question height shifted`).toBeLessThanOrEqual(1)
            expect(Math.abs(rect.width - anchor.width), `${at} frac=${frac}: question width shifted`).toBeLessThanOrEqual(1)
          }
          await assertFits(page, `${at} frac=${frac}`)
        }
      }
    })
  }

  const REVEAL_VARIANTS = [
    { name: 'landscape-16x9', image: svgImage(800, 450, '#2a4d69'), caption: 'What is this?' },
    { name: 'square-1x1', image: svgImage(600, 600, '#6a381f'), caption: 'Name this classic percussion tempo keeper.' },
    { name: 'portrait-3x4', image: svgImage(450, 600, '#3a5a40'), caption: 'Identify this tall pink wading bird photographed in profile.' },
  ]

  for (const v of REVEAL_VARIANTS) {
    test(`blur-to-clear image reveal stays pinned and fits: ${v.name}`, { tag: ['@board', '@core', '@quiz', '@questions'] }, async ({ page }) => {
      await openLive(page)
      for (const size of SIZES) {
        const at = `${v.name}@${size.width}x${size.height}`
        await page.setViewportSize(size)
        const qid = `rev-${v.name}-${size.width}`
        let frameAnchor: Rect | null = null
        let textAnchor: Rect | null = null

        for (const [label, reveal] of [
          ['blur-early', { from: NOW - 1000, until: NOW + 9000 }],
          ['blur-mid', { from: NOW - 5000, until: NOW + 5000 }],
          ['blur-held', { from: NOW - 5000, until: NOW + 5000, heldAt: NOW - 2000 }],
          ['clear', { from: NOW - 10_000, until: NOW }],
        ] as const) {
          await setBoard(page, baseState({
            questionId: qid,
            kind: 'reveal',
            image: v.image,
            whole: v.caption,
            fragments: [v.caption],
            reveal,
          }))
          await page.waitForFunction(() => {
            const c = document.querySelector<HTMLCanvasElement>('.board__reveal')
            return !!c && c.width > 0
          })
          const snap = (await sampleFrames(page, ['.board__reveal', '.board__question'], 2))[1]
          const fr = snap['.board__reveal'].rect!
          const qr = snap['.board__question'].rect!
          if (!frameAnchor) {
            frameAnchor = fr
            textAnchor = qr
          } else {
            expect(Math.abs(fr.top - frameAnchor.top), `${at} ${label}: image top shifted`).toBeLessThanOrEqual(1)
            expect(Math.abs(fr.height - frameAnchor.height), `${at} ${label}: image height shifted`).toBeLessThanOrEqual(1)
            expect(Math.abs(qr.top - textAnchor!.top), `${at} ${label}: caption top shifted`).toBeLessThanOrEqual(1)
          }
          await assertFits(page, `${at} ${label}`)
        }

        await setBoard(page, baseState({
          questionId: qid,
          kind: 'reveal',
          phase: 'IDLE',
          image: v.image,
          whole: v.caption,
          fragments: [v.caption],
          award: { name: 'Ada', points: 400 },
          answer: 'Acoustic Guitar',
        }), { open: false, settled: true })
        await assertFits(page, `${at} award`)
      }
    })
  }

  const DEAD_VARIANTS = [
    {
      name: 'long-question-short-answer',
      question: 'Its name comes from the Japanese words for "empty" and "orchestra." Name this bar pastime where brave singers read lyrics off a screen over instrumental backing tracks.',
      answer: 'Karaoke',
    },
    {
      name: 'long-question-long-answer',
      question: 'Signed in Osnabrück and Münster in 1648, which pair of treaties ended both the Thirty Years’ War in the Holy Roman Empire and the Eighty Years’ War?',
      answer: 'The Peace of Westphalia',
    },
  ]

  for (const v of DEAD_VARIANTS) {
    test(`unanswered question drops grey aside and pins stamp when answer lands: ${v.name}`, { tag: ['@board', '@core', '@quiz', '@questions'] }, async ({ page }) => {
      await openLive(page)
      for (const size of SIZES) {
        const at = `${v.name}@${size.width}x${size.height}`
        await page.setViewportSize(size)
        const qid = `dead-${v.name}-${size.width}`

        await setBoard(page, baseState({
          questionId: qid,
          phase: 'IDLE',
          whole: v.question,
          fragments: [v.question],
        }), { open: false, retired: true })
        await settleAnims(page)
        const before = (await sampleFrames(page, ['.board__award', '.board__question'], 2))[1]
        expect(before['.board__award'].rect, `${at}: Nobody stamp mounted`).not.toBeNull()
        await assertFits(page, `${at} stamp-only`)

        await setBoard(page, baseState({
          questionId: qid,
          phase: 'IDLE',
          whole: v.question,
          fragments: [v.question],
          answer: v.answer,
        }), { open: false, retired: true })
        await settleAnims(page)
        const after = (await sampleFrames(page, ['.board__award', '.board__question', '.call__headline'], 2))[1]
        expect(after['.board__question'].rect, `${at}: no grey aside question above answer`).toBeNull()
        expect(after['.call__headline'].rect, `${at}: answer headline shown`).not.toBeNull()
        expect(Math.abs(after['.board__award'].rect!.top - before['.board__award'].rect!.top), `${at}: Nobody stamp shifted when answer landed`).toBeLessThanOrEqual(1)
        await assertFits(page, `${at} with-answer`)
      }
    })
  }

  test('in order transitions and fit', { tag: ['@board', '@core', '@order', '@quiz', '@questions'] }, async ({ page }) => {
    await openLive(page)
    const items = ['Sliced bread', 'Nintendo', 'Chocolate chip cookies', 'Betty White']
    const facts = ['1928', '1889', '1938', '1922']
    const truth = 3 + 1 * 5 + 4 * 25 + 2 * 125
    for (const size of SIZES) {
      const at = `order@${size.width}x${size.height}`
      await page.setViewportSize(size)
      const qid = `ord-${size.width}`

      await setBoard(page, baseState({
        questionId: qid,
        kind: 'order',
        value: 200,
        whole: 'Oldest first',
        fragments: ['Oldest first'],
      }))
      await assertFits(page, `${at} listening`)

      await setBoard(page, baseState({
        questionId: qid,
        kind: 'order',
        value: 200,
        whole: 'Oldest first',
        fragments: ['Oldest first'],
        window: 0,
        ordering: { items },
        closesAt: NOW + 25_000,
        answers: { ada: truth },
      }))
      await assertFits(page, `${at} ordering`)

      await setBoard(page, baseState({
        questionId: qid,
        kind: 'order',
        value: 200,
        phase: 'IDLE',
        whole: 'Oldest first',
        fragments: ['Oldest first'],
        window: 0,
        ordering: { items, facts, steps: [[3], [2], [0, 1]] },
        answers: { ada: truth, bo: 3 + 2 * 5 + 4 * 25 + 1 * 125, cy: truth },
        truth,
        paid: { ada: 400, bo: 100, cy: 400 },
        settledAt: NOW - 10_000,
      }))
      await assertFits(page, `${at} reveal`, true)
    }
  })

  const NAME_VARIANTS = [
    {
      name: 'us-states-50',
      prompt: 'Name a US state.',
      total: 50,
      claims: Array.from({ length: 44 }, (_, i) => ({ item: i === 0 ? 'Massachusetts' : i === 1 ? 'North Carolina' : `State ${i + 1}`, by: ['ada', 'bo', 'cy', 'di', 'ed', 'fen'][i % 6]! })),
      missed: ['Arkansas', 'Mississippi', 'North Dakota', 'South Dakota', 'West Virginia', 'Wyoming'],
    },
    {
      name: 'africa-54-long-names',
      prompt: 'Name a country in Africa.',
      total: 54,
      claims: Array.from({ length: 48 }, (_, i) => ({ item: i === 0 ? 'Democratic Republic of the Congo' : i === 1 ? 'Central African Republic' : i === 2 ? 'São Tomé and Príncipe' : `Country ${i + 1}`, by: ['ada', 'bo', 'cy', 'di', 'ed', 'fen'][i % 6]! })),
      missed: ['South Sudan', 'Equatorial Guinea', 'Guinea-Bissau', 'Burkina Faso', 'Sierra Leone', 'Cabo Verde'],
    },
  ]

  for (const v of NAME_VARIANTS) {
    test(`name board stays pinned and fits across phases: ${v.name}`, { tag: ['@board', '@core', '@name', '@quiz', '@questions'] }, async ({ page }) => {
      await openLive(page)
      for (const size of SIZES) {
        const at = `${v.name}@${size.width}x${size.height}`
        await page.setViewportSize(size)
        const qid = `nm-${v.name}-${size.width}`

        await setBoard(page, baseState({
          questionId: qid,
          kind: 'name',
          value: 200,
          choiceCount: v.total,
          whole: v.prompt,
          fragments: [v.prompt],
        }))
        const before = (await sampleFrames(page, ['.name-board__head', '.name-board__grid'], 2))[1]
        expect(before['.name-board__head'].rect, `${at}: prompt mounted`).not.toBeNull()
        await assertFits(page, `${at} listening`)

        await setBoard(page, baseState({
          questionId: qid,
          kind: 'name',
          value: 200,
          window: 0,
          closesAt: NOW + 30_000,
          whole: v.prompt,
          fragments: [v.prompt],
          named: { total: v.total, claims: v.claims.slice(0, 12) },
        }))
        const mid = (await sampleFrames(page, ['.name-board__head', '.name-board__grid'], 2))[1]
        expect(Math.abs(mid['.name-board__head'].rect!.top - before['.name-board__head'].rect!.top), `${at}: prompt shifted`).toBeLessThanOrEqual(1)
        await assertFits(page, `${at} naming`)

        await setBoard(page, baseState({
          questionId: qid,
          kind: 'name',
          value: 200,
          phase: 'IDLE',
          window: 0,
          truth: v.claims.length,
          settledAt: NOW - 5000,
          whole: v.prompt,
          fragments: [v.prompt],
          named: { total: v.total, claims: v.claims, missed: v.missed },
          paid: { ada: 400, bo: 400, cy: 350, di: 350, ed: 350, fen: 350 },
        }))
        const end = (await sampleFrames(page, ['.name-board__head'], 2))[1]
        expect(Math.abs(end['.name-board__head'].rect!.top - before['.name-board__head'].rect!.top), `${at}: prompt shifted at reveal`).toBeLessThanOrEqual(1)
        await assertFits(page, `${at} reveal`, true)
      }
    })
  }

  test('missing link cards stay pinned from open through reveal and fit 8 players', { tag: ['@board', '@core', '@link', '@quiz', '@questions'] }, async ({ page }) => {
    await openLive(page)
    for (const size of SIZES) {
      const at = `link@${size.width}x${size.height}`
      await page.setViewportSize(size)
      const qid = `link-${size.width}`

      await setBoard(page, baseState({
        questionId: qid,
        kind: 'link',
        value: 200,
        window: 0,
        closesAt: NOW + 28_000,
        answers: { bo: 2 },
        link: {
          cards: ['Crow', 'Eagles'],
          total: 5,
          at: NOW - 4000,
          nextAt: NOW + 8000,
          locks: { bo: { shown: 2, at: NOW - 2000 } },
        },
      }))
      const before = (await sampleFrames(page, ['[data-review-id="board:link-cards"]'], 2))[1]
      expect(before['[data-review-id="board:link-cards"]'].rect, `${at}: cards mounted`).not.toBeNull()
      await assertFits(page, `${at} early`, true)

      await setBoard(page, baseState({
        questionId: qid,
        kind: 'link',
        value: 200,
        window: 0,
        closesAt: NOW + 16_000,
        answers: { bo: 2, di: 3 },
        link: {
          cards: ['Crow', 'Eagles', 'Swift'],
          total: 5,
          at: NOW - 6400,
          nextAt: NOW + 600,
          locks: { bo: { shown: 2, at: NOW - 10_000 }, di: { shown: 3, at: NOW - 2000 } },
        },
      }))
      const mid = (await sampleFrames(page, ['[data-review-id="board:link-cards"]'], 2))[1]
      expect(Math.abs(mid['[data-review-id="board:link-cards"]'].rect!.top - before['[data-review-id="board:link-cards"]'].rect!.top), `${at}: cards top shifted on turn`).toBeLessThanOrEqual(1)
      await assertFits(page, `${at} hold`, true)

      const crowdState = baseState({
        questionId: qid,
        kind: 'link',
        value: 200,
        phase: 'IDLE',
        window: 0,
        truth: 1,
        answer: 'Music acts',
        settledAt: NOW - 4000,
        answers: { ada: 2, bo: 2, cy: 2, di: 2, ed: 3, fen: 4, gus: 5, hal: 5 },
        paid: { cy: 500, ed: 400, fen: 300, hal: 200 },
        link: {
          cards: ['Crow', 'Eagles', 'Swift', 'Queen', 'Prince'],
          total: 5,
          at: NOW - 4000,
          answer: 'Music acts',
          locks: {
            ada: { shown: 2, at: NOW - 9000, text: 'birds' },
            bo: { shown: 2, at: NOW - 8800, text: 'birds' },
            cy: { shown: 2, at: NOW - 8500, text: 'music acts' },
            di: { shown: 2, at: NOW - 8200, text: 'eagles' },
            ed: { shown: 3, at: NOW - 6000, text: 'singers' },
            fen: { shown: 4, at: NOW - 4500, text: 'bands' },
            gus: { shown: 5, at: NOW - 2000, text: 'royalty' },
            hal: { shown: 5, at: NOW - 1500, text: 'musicians' },
          },
          hits: { ada: false, bo: false, cy: true, di: false, ed: true, fen: true, gus: false, hal: true },
        },
      })
      crowdState.players.push(
        { id: 'gus', name: 'Gus', hue: 1, connected: true },
        { id: 'hal', name: 'Hal', hue: 3, connected: true },
      )
      await setBoard(page, crowdState)
      const after = (await sampleFrames(page, ['[data-review-id="board:link-cards"]'], 2))[1]
      expect(Math.abs(after['[data-review-id="board:link-cards"]'].rect!.top - before['[data-review-id="board:link-cards"]'].rect!.top), `${at}: cards top shifted on reveal`).toBeLessThanOrEqual(1)
      await assertFits(page, `${at} reveal-8p`, true)
    }
  })

  test('pin it transitions and fit (text and landmark image)', { tag: ['@board', '@core', '@pin', '@quiz', '@questions'] }, async ({ page }) => {
    await openLive(page)
    const truth = 1 + Math.round((16.7666 + 90) * 10_000) * 4_000_000 + Math.round((-3.0026 + 180) * 10_000)
    const ada = 1 + Math.round((17.4 + 90) * 10_000) * 4_000_000 + Math.round((-2.5 + 180) * 10_000)
    const bo = 1 + Math.round((-25.3 + 90) * 10_000) * 4_000_000 + Math.round((131.0 + 180) * 10_000)
    const cy = 1 + Math.round((12.6 + 90) * 10_000) * 4_000_000 + Math.round((-8.0 + 180) * 10_000)
    const landmark = svgImage(800, 420, '#273a57')
    for (const size of SIZES) {
      const at = `pin@${size.width}x${size.height}`
      await page.setViewportSize(size)
      const qid = `pin-${size.width}`

      await setBoard(page, baseState({
        questionId: qid,
        kind: 'pin',
        value: 200,
        whole: 'Where is Timbuktu?',
        fragments: ['Where is Timbuktu?'],
      }))
      await page.locator('[data-map-ready="true"]').waitFor({ state: 'attached' })
      await assertFits(page, `${at} listening`)

      await setBoard(page, baseState({
        questionId: qid,
        kind: 'pin',
        value: 200,
        whole: 'Where is Timbuktu?',
        fragments: ['Where is Timbuktu?'],
        window: 0,
        closesAt: NOW + 25_000,
        answers: { ada: 0, bo: 0 },
      }))
      await page.locator('[data-map-ready="true"]').waitFor({ state: 'attached' })
      await assertFits(page, `${at} pinning`)

      await setBoard(page, baseState({
        questionId: qid,
        kind: 'pin',
        value: 200,
        phase: 'IDLE',
        whole: 'Where is Timbuktu?',
        fragments: ['Where is Timbuktu?'],
        window: 0,
        answers: { ada, bo, cy },
        truth,
        pin: { label: 'Timbuktu, Mali' },
        paid: { ada: 500, cy: 250 },
        nearest: 88,
        guessed: 3,
        settledAt: NOW - 10_000,
      }))
      await page.locator('[data-map-ready="true"]').waitFor({ state: 'attached' })
      await assertFits(page, `${at} reveal`, true)

      await setBoard(page, baseState({
        questionId: `${qid}-img`,
        kind: 'pin',
        value: 200,
        image: landmark,
        whole: 'Where is this skyline?',
        fragments: ['Where is this skyline?'],
        window: 0,
        closesAt: NOW + 25_000,
        answers: { ada: 0 },
      }))
      await page.locator('[data-map-ready="true"]').waitFor({ state: 'attached' })
      await assertFits(page, `${at} image-pinning`)

      await setBoard(page, baseState({
        questionId: `${qid}-img`,
        kind: 'pin',
        value: 200,
        phase: 'IDLE',
        image: landmark,
        window: 0,
        answers: { ada, bo, cy },
        truth,
        pin: { label: 'Eiffel Tower, Paris' },
        paid: { ada: 500, cy: 250 },
        nearest: 88,
        guessed: 3,
        settledAt: NOW - 10_000,
      }))
      await page.locator('[data-map-ready="true"]').waitFor({ state: 'attached' })
      await assertFits(page, `${at} image-only-reveal`, true)
    }
  })
}
