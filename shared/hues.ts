export const HUE_ORDER: readonly number[] = [7, 9, 8, 3, 6, 5, 10, 1, 2, 4]

export function nextHue(taken: readonly number[]): number {
  const uses = (hue: number) => taken.filter((t) => t === hue).length
  return HUE_ORDER.reduce((best, hue) => (uses(hue) < uses(best) ? hue : best), HUE_ORDER[0])
}
