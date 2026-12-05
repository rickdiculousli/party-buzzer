export type InkChoice = 'ask' | 'guess' | 'redraw'

export const INK_OFFER = 2

export const inkChoices = (hand: number, redrawn: boolean): InkChoice[] => [
  ...(hand >= INK_OFFER ? ['ask' as const] : []),
  'guess',
  ...(redrawn ? [] : ['redraw' as const]),
]
