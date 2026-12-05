import { HANDOVER } from '../shared/wall.ts'

export type HandoverKind = 'open' | 'close'
export type Layer = 'under' | 'up' | 'on' | 'narrow' | 'dim' | 'held' | 'down'
export type Span = { from: number; until: number }
export type Plan = { dim: number; out: Span; in: Span; end: number }

export function handoverPlan(kind: HandoverKind, phone: boolean): Plan {
  if (phone) return { dim: 0, out: { from: 0, until: HANDOVER.phone * 0.6 }, in: { from: HANDOVER.phone * 0.4, until: HANDOVER.phone }, end: HANDOVER.phone }
  if (kind === 'open') {
    const end = HANDOVER.narrow + HANDOVER.cross
    return {
      dim: HANDOVER.narrow,
      out: { from: HANDOVER.narrow, until: HANDOVER.narrow + HANDOVER.cross * 0.65 },
      in: { from: HANDOVER.narrow + HANDOVER.cross * 0.35, until: end },
      end,
    }
  }
  const risen = HANDOVER.dim + HANDOVER.rise
  return { dim: HANDOVER.dim, out: { from: risen, until: risen + HANDOVER.drop }, in: { from: HANDOVER.dim, until: risen }, end: risen + HANDOVER.drop }
}

export function handoverAt(kind: HandoverKind, ms: number, phone: boolean): { out: Layer | null; in: Layer } {
  const plan = handoverPlan(kind, phone)
  const incoming: Layer = ms < plan.in.from ? 'under' : ms < plan.in.until ? 'up' : 'on'
  if (ms >= plan.end) return { out: null, in: 'on' }
  if (ms >= plan.out.from) return { out: 'down', in: incoming }
  return { out: kind === 'open' ? 'narrow' : ms < plan.dim ? 'dim' : 'held', in: incoming }
}
