import { HANDOVER } from '../shared/wall.ts'

export type HandoverKind = 'open' | 'close'
export type Layer = 'under' | 'up' | 'on' | 'narrow' | 'dim' | 'held' | 'down'
export type Span = { from: number; until: number }
export type Plan = { dim: number; out: Span; in: Span; end: number }

export function handoverPlan(kind: HandoverKind, phone: boolean): Plan {
  if (phone) return { dim: 0, out: { from: 0, until: HANDOVER.phone }, in: { from: 0, until: 0 }, end: HANDOVER.phone }
  if (kind === 'open') {
    const end = HANDOVER.narrow + HANDOVER.cross
    return { dim: HANDOVER.narrow, out: { from: end - HANDOVER.leave, until: end }, in: { from: HANDOVER.narrow, until: end }, end }
  }
  const risen = HANDOVER.dim + HANDOVER.rise
  return { dim: HANDOVER.dim, out: { from: risen - HANDOVER.drop, until: risen }, in: { from: HANDOVER.dim, until: risen }, end: risen }
}

export function handoverAt(kind: HandoverKind, ms: number, phone: boolean): { out: Layer | null; in: Layer } {
  const plan = handoverPlan(kind, phone)
  const incoming: Layer = ms < plan.in.from ? 'under' : ms < plan.in.until ? 'up' : 'on'
  if (ms >= plan.end) return { out: null, in: 'on' }
  if (ms >= plan.out.from) return { out: 'down', in: incoming }
  return { out: ms >= plan.dim ? 'held' : kind === 'open' ? 'narrow' : 'dim', in: incoming }
}
