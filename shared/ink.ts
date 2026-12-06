export type InkChoice = 'ask' | 'guess' | 'redraw'

const INK_OFFER = 2

export const inkChoices = (hand: number, redrawn: boolean): InkChoice[] => [
  ...(hand >= INK_OFFER ? ['ask' as const] : []),
  'guess',
  ...(redrawn ? [] : ['redraw' as const]),
]

export const voteTitle = (options: InkChoice[]) =>
  options.includes('ask') ? 'Ask or guess' : options.includes('redraw') ? 'Guess or redraw' : 'Vote to guess'
