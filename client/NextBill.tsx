import { useId } from 'preact/hooks'
import type { JSX } from 'preact'
import type { NextBill as NextBillData, StakeBand, StakeHeat } from '../shared/wall.ts'

const ARC_RADIUS = 76
const ARC_CX = 100
const ARC_CY = 98
const ARC_PATH = `M ${ARC_CX - ARC_RADIUS} ${ARC_CY} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 ${ARC_CX + ARC_RADIUS} ${ARC_CY}`

export function needleDeg(at: number): number {
  return -90 + Math.min(1, Math.max(0, at)) * 180
}

export function meterVars(heat: StakeHeat): JSX.CSSProperties {
  const clamped = Math.min(1, Math.max(0, heat.at))
  return {
    '--needle-deg': `${needleDeg(clamped).toFixed(2)}deg`,
    '--arc-deg': `${(clamped * 180).toFixed(2)}deg`,
  } as JSX.CSSProperties
}

function ValueText({ text, band }: { text: string; band?: StakeBand }) {
  if (band !== 'high' && band !== 'peak') {
    return <p class="board__next-value">{text}</p>
  }
  return (
    <p class="board__next-value board__next-value--wave">
      <span class="board__next-wave">
        <span class="board__next-layer--base fx-fade fx-fade--out">{text}</span>
        <span class="board__next-hot-win" aria-hidden="true">
          <span class="board__next-hot-in">{text}</span>
        </span>
        <span class="board__next-crest-win" aria-hidden="true">
          <span class="board__next-crest-in">{text}</span>
        </span>
      </span>
    </p>
  )
}

function ArcGradient({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0%" y1="100%" x2="100%" y2="100%">
        <stop offset="0%" class="board__next-stop--low" />
        <stop offset="38%" class="board__next-stop--mid" />
        <stop offset="72%" class="board__next-stop--high" />
        <stop offset="100%" class="board__next-stop--peak" />
      </linearGradient>
    </defs>
  )
}

function Meter() {
  const id = useId()
  const ghostId = `nb-ghost-${id}`
  const litId = `nb-lit-${id}`
  return (
    <div class="board__next-dial" aria-hidden="true">
      <svg class="board__next-svg" viewBox="0 14 200 96">
        <ArcGradient id={ghostId} />
        <path class="board__next-track" d={ARC_PATH} />
        <path class="board__next-ghost" d={ARC_PATH} stroke={`url(#${ghostId})`} />
      </svg>
      <div class="board__next-arc-clip">
        <div class="board__next-arc-rotor">
          <div class="board__next-arc-counter">
            <svg class="board__next-svg board__next-svg--lit" viewBox="0 14 200 96">
              <ArcGradient id={litId} />
              <path class="board__next-arc-halo" d={ARC_PATH} stroke={`url(#${litId})`} />
              <path class="board__next-arc" d={ARC_PATH} stroke={`url(#${litId})`} />
            </svg>
          </div>
        </div>
      </div>
      <svg class="board__next-svg board__next-svg--needle" viewBox="0 14 200 96">
        <g class="board__next-needle">
          <polygon class="board__next-needle-halo" points="96.6,98 103.4,98 101.5,31 98.5,31" />
          <polygon class="board__next-needle-core" points="97.8,98 102.2,98 100.7,31 99.3,31" />
          <circle class="board__next-hub" cx={ARC_CX} cy={ARC_CY} r="8.5" />
          <circle class="board__next-hub-pin" cx={ARC_CX} cy={ARC_CY} r="3" />
        </g>
      </svg>
    </div>
  )
}

export function NextBill({ next, last = false }: { next: NextBillData; last?: boolean }) {
  const heat = next.heat
  const label = last ? 'Last question' : 'Next question'
  const text = `${next.value} points`
  const inner = (
    <div key={`${next.value}-${heat?.band ?? 'plain'}`} class="board__next-body" data-band={heat?.band} style={heat ? meterVars(heat) : undefined}>
      <p
        class={last && heat ? 'board__next-label fx-tada' : 'board__next-label'}
        style={last && heat ? { animationDelay: 'calc(var(--next-wave-delay) + var(--next-wave-dur))' } : undefined}
      >
        {label}
      </p>
      {heat && <Meter />}
      <ValueText text={text} band={heat?.band} />
      {next.kind && <p class="board__next-sub" data-review-id="board:next-kind">{next.kind}</p>}
    </div>
  )
  return (
    <div class="board__next fx-rise" data-review-id="board:next">
      {last && !heat ? (
        <div class="fx-tada" style={{ animationDelay: 'var(--fx-rise-dur)' }}>
          {inner}
        </div>
      ) : (
        inner
      )}
    </div>
  )
}
