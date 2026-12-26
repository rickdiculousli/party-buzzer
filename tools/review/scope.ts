import { EXTENSION_GAMES } from '../../shared/extensions.ts'

const MINIGAMES = ['poker', 'sketch', 'ink', 'bow3d', 'bow', 'tank', 'tug', ...Object.keys(EXTENSION_GAMES)]
const POC = new Set<string>(['bow', 'tank', 'tug'])

export type ReviewSurface = 'board' | 'phone'

export function reviewSurface(raw = process.env.REVIEW_SURFACE): ReviewSurface | null {
  const value = raw?.trim().toLowerCase()
  if (!value) return null
  if (value === 'board' || value === 'phone') return value
  throw new Error(`Invalid REVIEW_SURFACE "${raw}" (expected "board" or "phone")`)
}

export function reviewTags(id: string, surface: ReviewSurface): string[] {
  const tags = new Set<string>([`@${surface}`])
  const game = MINIGAMES.find((g) => id.startsWith(`${g}-`) || id.startsWith(`title-${g}`) || id === `scores-${g}`)
  if (game) tags.add(`@${game}`)
  const poc = !!game && POC.has(game) && id.startsWith(`${game}-`)
  if (poc) tags.add('@poc')
  else tags.add('@core')

  if (/^(lobby|intro|title|scores|welcome|finale)-|^(welcome|setlist-complete)$/.test(id)) tags.add('@night')
  if (/^(duel|faceoff)/.test(id)) {
    tags.add('@duel')
    tags.add('@quiz')
  }
  if (id.startsWith('choice-')) {
    tags.add('@choice')
    tags.add('@quiz')
  }
  if (id.startsWith('closest-')) {
    tags.add('@closest')
    tags.add('@quiz')
  }
  if (id.startsWith('landslide-')) {
    tags.add('@landslide')
    tags.add('@quiz')
  }
  if (id.startsWith('order-')) {
    tags.add('@order')
    tags.add('@quiz')
  }
  if (id.startsWith('name-')) {
    tags.add('@name')
    tags.add('@quiz')
  }
  if (id.startsWith('link-')) {
    tags.add('@link')
    tags.add('@quiz')
  }
  if (id.startsWith('pin-')) {
    tags.add('@pin')
    tags.add('@quiz')
  }
  if (!game && !/^(lobby|intro|title|scores)-/.test(id)) tags.add('@quiz')

  return [...tags]
}
