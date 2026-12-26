import { LANDSLIDE, LANDSLIDE_INTRO } from './landslide.ts'
import { ORDER_COUNT, orderFactTie, type OrderItem } from './order.ts'
import { norm, type NameItem } from './name.ts'
import { LINK } from './link.ts'
import { parsePinAnswer } from './pin.ts'

export type Question = {
  value?: number
  fragments: string[]
  answer: string
  answers: string[]
  image?: string
  kind?: 'shown' | 'choice' | 'closest' | 'landslide' | 'order' | 'name' | 'link' | 'pin' | 'reveal'
  truth?: number
  unit?: string
  plain?: true
  choices?: string[]
  correct?: number
  cards?: string[]
  statements?: { text: string; truth: boolean }[]
  orderItems?: OrderItem[]
  items?: NameItem[]
  script?: string
  reaction?: string
}
export type PackResult = { questions: Question[]; errors: string[] }

export function parsePack(text: string): PackResult {
  const questions: Question[] = []
  const errors: string[] = []
  let value: number | undefined
  let fragments: string[] = []
  let answer = ''
  let variants: string[] = []
  let image: string | undefined
  let kind: 'shown' | 'closest' | 'landslide' | 'order' | 'name' | 'link' | 'pin' | 'reveal' | undefined
  let statements: { text: string; truth: boolean }[] = []
  let orderItems: OrderItem[] = []
  let orderError: string | undefined
  let items: NameItem[] = []
  let unit: string | undefined
  let choices: string[] | undefined
  let kindError: string | undefined
  let script: string | undefined
  let reaction: string | undefined
  let startLine = 0

  const flush = () => {
    if (value === undefined && fragments.length === 0 && !answer && !image && !kind && !unit && !choices && !statements.length && !orderItems.length && !orderError && !kindError && !script && !reaction) return
    if (kindError) {
      errors.push(kindError)
    } else if (orderError) {
      errors.push(orderError)
    } else if (statements.length > 0 && kind !== 'landslide') {
      errors.push(`line ${startLine}: T: and F: lines belong to a K: landslide question`)
    } else if (orderItems.length > 0 && kind !== 'order') {
      errors.push(`line ${startLine}: O: lines belong to a K: order question`)
    } else if (kind === 'landslide') {
      if (value !== undefined || fragments.length || answer || image || unit || choices || script || reaction) {
        errors.push(`line ${startLine}: a landslide question has only T: and F: lines`)
      } else if (statements.length < LANDSLIDE.summit || statements.length > LANDSLIDE.statements) {
        errors.push(`line ${startLine}: a landslide question needs ${LANDSLIDE.summit} to ${LANDSLIDE.statements} T: and F: lines`)
      } else {
        questions.push({ fragments: [LANDSLIDE_INTRO], answer: `${statements.length} statements`, answers: [], kind, statements })
      }
    } else if (kind === 'order') {
      const tie = orderItems.length === ORDER_COUNT ? orderFactTie(orderItems) : null
      if (answer || choices || unit || statements.length || items.length) {
        errors.push(`line ${startLine}: an order question has only a prompt and four O: lines`)
      } else if (fragments.length === 0) {
        errors.push(`line ${startLine}: an order question needs a prompt line naming the direction`)
      } else if (orderItems.length !== ORDER_COUNT) {
        errors.push(`line ${startLine}: an order question needs exactly ${ORDER_COUNT} O: lines`)
      } else if (tie) {
        errors.push(`line ${startLine}: an order question cannot have ${tie}`)
      } else {
        const summary = orderItems.map((item) => `${item.text} (${item.fact})`).join(' → ')
        questions.push({ value, fragments, answer: summary, answers: [], kind, orderItems, ...(image && { image }), ...(script && { script }), ...(reaction && { reaction }) })
      }
    } else if (kind === 'name') {
      const names = new Set(items.map((it) => norm(it.name)))
      const aliasClash = items.some((it) => it.aliases.some((a) => {
        const k = norm(a)
        return k !== norm(it.name) && names.has(k)
      }))
      if (choices || unit !== undefined || orderItems.length) {
        errors.push(`line ${startLine}: a name question has no C:, U: or O: line`)
      } else if (fragments.length === 0 || items.length < 2) {
        errors.push(`line ${startLine}: a name question needs a prompt and at least 2 A: items`)
      } else if (names.size !== items.length) {
        errors.push(`line ${startLine}: a name question cannot repeat items`)
      } else if (aliasClash) {
        errors.push(`line ${startLine}: a name alias cannot match another item's name`)
      } else {
        questions.push({ value, fragments, answer: `${items.length} items`, answers: [], kind, items, ...(image && { image }), ...(script && { script }), ...(reaction && { reaction }) })
      }
    } else if (kind === 'link') {
      const cards = fragments.length === 1 ? fragments[0]!.split(' | ').map((s) => s.trim()).filter(Boolean) : []
      if (choices || unit !== undefined || image) {
        errors.push(`line ${startLine}: a link question has only five cards and an A: line`)
      } else if (cards.length !== LINK.cards) {
        errors.push(`line ${startLine}: a link question needs ${LINK.cards} cards separated by " | " on one line`)
      } else if (!answer) {
        errors.push(`line ${startLine}: a question needs at least one fragment and an A: line`)
      } else {
        questions.push({ value, fragments: [cards.join(' · ')], answer, answers: variants, kind, cards, ...(script && { script }), ...(reaction && { reaction }) })
      }
    } else if (kind === 'pin') {
      const parsed = parsePinAnswer(variants)
      if (choices) {
        errors.push(`line ${startLine}: a pin question has no C: line`)
      } else if (unit !== undefined) {
        errors.push(`line ${startLine}: a U: line belongs to a K: closest question`)
      } else if (fragments.length === 0 && !image) {
        errors.push(`line ${startLine}: a pin question needs a prompt or an I: image`)
      } else if (!parsed) {
        errors.push(`line ${startLine}: a pin question's A: must be "lat, lon | Name"`)
      } else {
        questions.push({ value, fragments, answer: parsed.label, answers: [], kind, truth: parsed.truth, ...(image && { image }), ...(script && { script }), ...(reaction && { reaction }) })
      }
    } else if (fragments.length === 0 || !answer) {
      errors.push(`line ${startLine}: a question needs at least one fragment and an A: line`)
    } else if (unit !== undefined && kind !== 'closest') {
      errors.push(`line ${startLine}: a U: line belongs to a K: closest question`)
    } else if (kind === 'closest') {
      const truth = /^[\d,\s]*\.?\d+$/.test(answer) ? Number(answer.replace(/[,\s]/g, '')) : NaN
      if (choices) {
        errors.push(`line ${startLine}: a closest question has no C: line`)
      } else if (!Number.isFinite(truth)) {
        errors.push(`line ${startLine}: a closest question's A: must be a number of zero or more`)
      } else {
        const plain = truth >= 1000 && !answer.includes(',')
        questions.push({ value, fragments, answer, answers: variants, kind, truth, ...(unit && { unit }), ...(plain && { plain: true as const }), ...(image && { image }), ...(script && { script }), ...(reaction && { reaction }) })
      }
    } else if (kind === 'reveal' && (choices || !image)) {
      errors.push(`line ${startLine}: ${choices ? 'a reveal question has no C: line' : 'a reveal question needs an I: line'}`)
    } else if (choices) {
      const correct = choices.findIndex((c) => c.toLowerCase() === answer.toLowerCase())
      if (kind === 'shown') {
        errors.push(`line ${startLine}: a C: line makes a choice question; drop K: shown`)
      } else if (choices.length < 2 || choices.length > 6) {
        errors.push(`line ${startLine}: a choice question needs 2 to 6 choices`)
      } else if (correct < 0) {
        errors.push(`line ${startLine}: A: must equal one of the C: choices`)
      } else {
        questions.push({ value, fragments, answer, answers: variants, kind: 'choice', choices, correct, ...(image && { image }), ...(script && { script }), ...(reaction && { reaction }) })
      }
    } else {
      questions.push({ value, fragments, answer, answers: variants, ...(kind && { kind }), ...(image && { image }), ...(script && { script }), ...(reaction && { reaction }) })
    }
    value = undefined
    fragments = []
    answer = ''
    variants = []
    image = undefined
    kind = undefined
    unit = undefined
    choices = undefined
    statements = []
    orderItems = []
    orderError = undefined
    items = []
    kindError = undefined
    script = undefined
    reaction = undefined
  }

  text.split('\n').forEach((raw, i) => {
    const line = raw.trim()
    const n = i + 1
    if (!line) {
      flush()
      return
    }
    if (line.startsWith('V:')) {
      const v = Number(line.slice(2).trim())
      if (!Number.isFinite(v) || fragments.length > 0 || answer) {
        errors.push(`line ${n}: bad or misplaced V: line`)
        return
      }
      value = v
      startLine = n
      return
    }
    if (line.startsWith('A:')) {
      variants = line.slice(2).split(' | ').map((s) => s.trim()).filter(Boolean)
      answer = variants[0] ?? ''
      if (answer) items.push({ name: answer, aliases: variants.slice(1) })
      return
    }
    if (line.startsWith('K:')) {
      const k = line.slice(2).trim()
      if (k === 'shown' || k === 'closest' || k === 'landslide' || k === 'order' || k === 'name' || k === 'link' || k === 'pin' || k === 'reveal') kind = k
      else if (k !== 'read') kindError = `line ${n}: K: must be read, shown, closest, landslide, order, name, link, pin or reveal; a C: line makes a choice question`
      if (fragments.length === 0) startLine = n
      return
    }
    if (line.startsWith('O:')) {
      const body = line.slice(2).trim()
      const eq = body.indexOf('=')
      const itemText = eq >= 0 ? body.slice(0, eq).trim() : ''
      const fact = eq >= 0 ? body.slice(eq + 1).trim() : ''
      if (!itemText || !fact) orderError ??= `line ${n}: an O: line must be "Item = fact"`
      else orderItems.push({ text: itemText, fact })
      if (fragments.length === 0 && orderItems.length === 1 && !kind) startLine = n
      return
    }
    if (/^[TF]:/.test(line)) {
      const text = line.slice(2).trim()
      if (text) statements.push({ text, truth: line[0] === 'T' })
      if (fragments.length === 0 && statements.length === 1 && !kind) startLine = n
      return
    }
    if (line.startsWith('S:')) {
      script = script ? `${script} ${line.slice(2).trim()}` : line.slice(2).trim()
      if (fragments.length === 0) startLine = n
      return
    }
    if (line.startsWith('R:')) {
      reaction = line.slice(2).trim()
      if (fragments.length === 0) startLine = n
      return
    }
    if (line.startsWith('U:')) {
      unit = line.slice(2).trim()
      if (fragments.length === 0) startLine = n
      return
    }
    if (line.startsWith('C:')) {
      choices = line.slice(2).split(' | ').map((s) => s.trim()).filter(Boolean)
      if (fragments.length === 0) startLine = n
      return
    }
    if (line.startsWith('I:')) {
      const path = line.slice(2).trim()
      if (!path || path.startsWith('/') || path.split(/[/\\]/).includes('..')) {
        errors.push(`line ${n}: an I: line needs a path inside the pack directory`)
        return
      }
      image = path
      if (fragments.length === 0 && !startLine) startLine = n
      return
    }
    if (fragments.length === 0) startLine = n
    const parts = line.split(' / ').map((s) => s.trim())
    if (fragments.length === 0) {
      fragments = parts
    } else {
      fragments[fragments.length - 1] += ` ${parts[0]}`
      fragments.push(...parts.slice(1))
    }
  })
  flush()
  return { questions, errors }
}
