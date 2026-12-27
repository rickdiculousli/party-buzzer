import type { Idea, Pad } from './kit.ts'

export type Card = Omit<Idea, 'scene' | 'over'> & { image: string; over?: string }
export type Deck = { title: string; ideas: Card[] }[]

const INK = 'rgba(20,16,12,.85)'
const TINTS = ['#ff5a4e', '#ff7ac0', '#3aa0ff', '#3ecf6e', '#ffc93c', '#b678ff', '#ff8a2b', '#2fd3c9']

const stroke = (d: string, color: string, width: number) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const LEAN = stroke('M-64 6Q-70 26-54 38l-9-1M-54 38l1-9M64-6Q70-26 54-38l9 1M54-38l-1 9', 'currentColor', 4)
const POINT = stroke('M-14-38l-22-12M0-40V-50M14-38l22-12', 'currentColor', 4)
const SLIDE = stroke('M-38 0H38M-38 0l9-8M-38 0l9 8M38 0l-9-8M38 0l-9 8', INK, 5)
const AIM = stroke('M0-22V22M0-22l-6 6M0-22l6 6M0 22l-6-6M0 22l6-6M-26 0H26M-26 0l6-6M-26 0l6 6M26 0l-6-6M26 0l-6 6', INK, 4)
const SWIPE = stroke('M0 26V-32l-9 10M0-32l9 10', INK, 5)

function thumbOf(thumb: Pad['thumb'], upright: boolean): string {
  if (!thumb) return ''
  const [x, y] = thumb === 'swipe' ? [0, 28] : thumb === 'slide' || thumb === 'aim' ? [0, 0] : upright ? [0, 14] : [28, 4]
  const around = thumb === 'hold' || thumb === 'tap'
    ? `<circle cx="${x}" cy="${y}" r="19" fill="none" stroke="${INK}" stroke-width="3"${thumb === 'hold' ? ' stroke-dasharray="5 5"' : ''}/>`
    : { slide: SLIDE, aim: AIM, swipe: SWIPE }[thumb]
  return `${around}<circle cx="${x}" cy="${y}" r="11" fill="${INK}"/>`
}

export function padSvg({ lean, point, thumb, upright = point || thumb === 'swipe' }: Pad, tint: string): string {
  const [w, h] = upright ? [56, 100] : [106, 56]
  const pose = point ? 'translate(0 9) scale(.78)' : `rotate(${lean && !upright ? -13 : 0})`
  const phone = `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="10" fill="#15130f" stroke="#8d8577" stroke-width="2"/><rect x="${5 - w / 2}" y="${5 - h / 2}" width="${w - 10}" height="${h - 10}" rx="6" fill="${tint}"/>`
  return `<svg viewBox="-80 -52 160 104" width="136" height="88" aria-hidden="true"><g transform="${pose}">${phone}${thumbOf(thumb, upright)}</g>${lean ? LEAN : ''}${point ? POINT : ''}</svg>`
}

const STYLE = `h2{font-size:20px;margin:36px 0 12px}section:first-of-type h2{margin-top:4px}
article{display:grid;grid-template-columns:minmax(0,1.62fr) minmax(0,1fr);gap:12px 18px;padding-bottom:26px;margin-bottom:26px;border-bottom:1px solid var(--border)}section:last-of-type article:last-child{border:0;margin:0}
.tv{position:relative;border-radius:8px;overflow:hidden;aspect-ratio:16/9;background:#000}.tv>*{position:absolute;inset:0;width:100%;height:100%;display:block}
h3{font-size:19px;margin:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;line-height:1.2}h3 span{color:var(--muted-foreground)}
h3 em{font-style:normal;font-size:12px;font-weight:600;padding:2px 8px;border-radius:99px;background:var(--primary);color:var(--primary-foreground)}
.line{margin:6px 0 10px;font-size:15px;line-height:1.4}.pad{display:flex;flex-direction:column;align-items:flex-start;gap:6px;font-size:14px;line-height:1.35}.pad svg{margin-left:-8px;flex:none}
dl{grid-column:1/-1;display:grid;grid-template-columns:1.5fr 1fr 1.2fr;gap:18px;margin:0;font-size:14px;line-height:1.45}dt{color:var(--muted-foreground);font-size:13px}dd{margin:2px 0 0}
@media(max-width:560px){article,dl{grid-template-columns:1fr}dl{gap:10px}.pad{flex-direction:row;align-items:center}}`

const fact = (name: string, text: string) => `<div><dt>${name}</dt><dd>${text}</dd></div>`
const cardHtml = (card: Card, number: number) => `<article><div class="tv"><img src="${card.image}" alt="Rough frame of ${card.name} on the TV">${card.over ?? ''}</div>
<div><h3><span>${card.number ?? number}</span>${card.name}${card.pick ? '<em>My pick</em>' : ''}</h3><p class="line">${card.line}</p><div class="pad">${padSvg(card.pad, TINTS[(number - 1) % TINTS.length])}<b>${card.control}</b></div></div>
<dl>${fact('Round', card.round)}${fact('Pays', card.pays)}${fact('Weak spot', card.weak)}</dl></article>`

export function deckHtml(deck: Deck): string {
  let number = 0
  const sections = deck.map(({ title, ideas }) => `<section><h2>${title}</h2>${ideas.map((card) => cardHtml(card, ++number)).join('\n')}</section>`)
  return `<!doctype html><meta charset="utf-8"><title>Previs</title><style>${STYLE}</style>\n${sections.join('\n')}\n`
}
