import { useRef } from 'preact/hooks'
import type { Bill as BillData, Call as CallData } from '../shared/wall.ts'

type ColorOf = (id: string) => string | undefined

export function Bill({ bill, colorOf }: { bill: BillData; colorOf: ColorOf }) {
  return <BillCard key={`${bill.marquee ? 'marquee' : 'strip'}:${bill.title}`} bill={bill} colorOf={colorOf} />
}

function BillCard({ bill, colorOf }: { bill: BillData; colorOf: ColorOf }) {
  const firstLine = useRef(bill.line)
  const cast = !!bill.cast?.length && (
    <span class="bill__cast">
      {bill.cast.map((c) => (
        <span key={c.id} class={c.out ? 'bill__who is-out' : 'bill__who'} style={{ color: colorOf(c.id) }}>{c.name}</span>
      ))}
    </span>
  )
  const line = bill.line && (
    <span key={bill.line} class={bill.line === firstLine.current ? 'bill__line' : 'bill__line fx-flip'}>{bill.line}</span>
  )
  if (bill.marquee) {
    return (
      <div class="bill bill--marquee fx-rise" data-review-id="board:bill">
        <p class="bill__title">{bill.title}</p>
        {bill.stake && <p class="board__award bill__stake">{bill.stake}</p>}
        {cast && <p class="bill__row bill__row--cast">{cast}</p>}
        {line && <p class="bill__row">{line}</p>}
      </div>
    )
  }
  return (
    <div class="bill fx-rise" data-review-id="board:bill">
      <p class="bill__title">{bill.title}</p>
      {(bill.stake || cast) && (
        <p class="bill__row">
          {bill.stake && <span class="bill__stake">{bill.stake}</span>}
          {cast}
        </p>
      )}
      {line && <p class="bill__row">{line}</p>}
    </div>
  )
}

export function Call({ call, colorOf }: { call: CallData; colorOf: ColorOf }) {
  const n = call.names.length
  const headline = call.headline
  const nameAt = (i: number) => `calc(var(--call-names-at) + ${i} * var(--call-step))`
  const stamp = call.stamp && (
    <p class={call.tone === 'won' ? 'board__award call__stamp' : 'board__award call__stamp is-none'} style={{ '--call-at': nameAt(n) }}>
      {call.stamp}
    </p>
  )
  return (
    <div class={`call is-${call.tone}${headline ? ' has-headline' : ''}`} style={{ '--n': Math.max(1, n) }} data-review-id="board:call">
      {headline && (
        <p class="call__headline fx-hero-slam-glow" style={{ '--len': headline.text.length }}>
          {headline.tag && <span class="call__tag">{headline.tag}</span>}
          <span class="call__text">{headline.text}</span>
        </p>
      )}
      <div class="call__names">
        {call.names.map((who, i) => (
          <span key={who.id} class="call__name fx-hero-slam-glow" style={{ '--id': colorOf(who.id), '--call-at': nameAt(i) }}>
            {who.name}
            <span class="board__plate" aria-hidden="true" />
          </span>
        ))}
        {headline && stamp}
      </div>
      {!headline && stamp}
      {!!call.rest?.length && (
        <p class="call__rest fx-rise" style={{ '--call-at': `calc(${nameAt(n)} + var(--call-step) * 2)` }}>{call.rest.join(' · ')}</p>
      )}
    </div>
  )
}
