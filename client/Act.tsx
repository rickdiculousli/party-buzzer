import { Fragment } from 'preact'
import { useRef } from 'preact/hooks'
import type { Bill as BillData, Call as CallData } from '../shared/wall.ts'

type ColorOf = (id: string) => string | undefined

type Leaving = { leaving?: boolean; onGone?: () => void }

export function Bill({ bill, colorOf, leaving, onGone }: { bill: BillData; colorOf: ColorOf } & Leaving) {
  return <BillCard key={`${bill.marquee ? 'marquee' : 'strip'}:${bill.title}`} bill={bill} colorOf={colorOf} leaving={leaving} onGone={onGone} />
}

function BillCard({ bill, colorOf, leaving, onGone }: { bill: BillData; colorOf: ColorOf } & Leaving) {
  const firstLine = useRef(bill.line)
  const moved = useRef(false)
  if (bill.line !== firstLine.current) moved.current = true
  const cast = !!bill.cast?.length && (
    <span class="bill__cast">
      {bill.cast.map((c, i) => (
        <Fragment key={c.id}>
          {i === 1 && bill.cast!.length === 2 && <span class="bill__vs">vs</span>}
          <span class={c.out ? 'bill__who is-out' : 'bill__who'} style={c.out ? undefined : { color: colorOf(c.id) }}>{c.name}</span>
        </Fragment>
      ))}
    </span>
  )
  const line = bill.line && (
    <span key={bill.line} class={moved.current ? 'bill__line fx-flip' : 'bill__line'}>{bill.line}</span>
  )
  if (bill.marquee) {
    return (
      <div class="bill bill--marquee fx-rise" data-review-id="board:bill" data-rig-subject="">
        <p class="bill__title">{bill.title}</p>
        {bill.stake && <p class="board__award bill__stake">{bill.stake}</p>}
        {cast && <p class="bill__row bill__row--cast">{cast}</p>}
        {line && <p class="bill__row">{line}</p>}
      </div>
    )
  }
  return (
    <div
      class={leaving ? 'bill fx-fade fx-fade--out' : 'bill fx-rise'}
      data-review-id="board:bill"
      onAnimationEnd={(e) => leaving && e.target === e.currentTarget && onGone?.()}
    >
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
  const nameAt = (i: number) => `calc(var(--_names-at) + ${i} * var(--_step))`
  const stamp = call.stamp && (
    <p class={call.tone === 'won' ? 'board__award call__stamp' : 'board__award call__stamp is-none'} style={{ '--call-at': nameAt(n) }}>
      {call.stamp}
    </p>
  )
  return (
    <div class={`call is-${call.tone}${headline ? ' has-headline' : ''}`} style={{ '--n': Math.max(1, n) }} data-review-id="board:call">
      {headline && (
        <p class="call__headline" data-rig-target data-text={headline.tag ? undefined : headline.text} style={{ '--len': headline.text.length }}>
          {headline.tag && <span class="call__tag">{headline.tag}</span>}
          {headline.text}
          {headline.tag && (
            <span class="call__flare" aria-hidden="true">
              <span class="call__tag is-ghost">{headline.tag}</span>
              {headline.text}
            </span>
          )}
        </p>
      )}
      <div class="call__names">
        {call.names.map((who, i) => (
          <span key={who.id} class="call__name" data-text={who.name} style={{ '--id': colorOf(who.id), '--call-at': nameAt(i) }}>
            {who.name}
            <span class="board__plate" aria-hidden="true" />
          </span>
        ))}
        {headline && stamp}
      </div>
      {!headline && stamp}
      {!!call.rest?.length && (
        <p class="call__rest fx-rise" style={{ '--call-at': `calc(${nameAt(n)} + var(--_rest-gap))` }}>{call.rest.join(' · ')}</p>
      )}
    </div>
  )
}
