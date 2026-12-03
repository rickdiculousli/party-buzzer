import { useEffect, useRef, useState } from 'preact/hooks'
import { bufferOf, decode, sampleRate, setSpace, type Placing } from './mixer.ts'
import type { Loop } from '../band/groove.ts'
import { gameTap } from '../music.ts'
import { impulse } from '../synth.ts'

export type Use = 'game' | 'tune'
type Room = { roomsize: number; roomfade: number; roomlp: number; roomdim: number; amount: number }
type Dial = { key: keyof Room; name: string; hint: string; min: number; max: number; step: number; shown: (v: number) => string }

const hzOf = (f: number) => (f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} kHz`)
const DIALS: Dial[] = [
  { key: 'roomsize', name: 'How long it rings', hint: 'seconds until the ring has died away', min: 0.2, max: 6, step: 0.05, shown: (v) => `${v.toFixed(2)} s` },
  { key: 'roomfade', name: 'How slowly it swells', hint: 'how long the ring takes to come in after a note', min: 0, max: 1, step: 0.01, shown: (v) => `${Math.round(v * 1000)} ms` },
  { key: 'roomlp', name: 'Brightness', hint: 'the highest the ring reaches as it starts', min: 500, max: 20000, step: 100, shown: (v) => hzOf(v) },
  { key: 'roomdim', name: 'Brightness at the end', hint: 'the highest the ring still reaches as it dies away', min: 100, max: 15000, step: 50, shown: (v) => hzOf(v) },
  { key: 'amount', name: 'Amount', hint: 'how much of every sound goes into the room', min: 0, max: 3, step: 0.05, shown: (v) => `${Math.round(v * 100)}%` },
]
const USES: { use: Use; name: string }[] = [{ use: 'game', name: "The game's room" }, { use: 'tune', name: "The tune's room" }]
const same = (a: Room | null, b: Room | null) => !!a && !!b && DIALS.every((d) => a[d.key] === b[d.key])

export const placingOf = (loop: Loop, use: Use, pan = true): Placing => ({
  ...(pan && typeof loop.pan === 'number' ? { pan: loop.pan } : {}),
  ...(loop.send ? { send: use === 'tune' ? { space: 'tune', gain: loop.send.amount, post: true } : { space: loop.send.kind, gain: gameTap(loop), post: false } } : {}),
})

export type RoomState = ReturnType<typeof useRoom>

export function useRoom() {
  const [use, setUse] = useState<Use>('game')
  const [room, setRoom] = useState<Room | null>(null)
  const [kept, setKept] = useState<{ room: Room; use: Use } | null>(null)
  const [heard, setHeard] = useState('')
  const [keeping, setKeeping] = useState('')
  const asked = useRef(0)

  useEffect(() => {
    fetch('./__bench/groove-room').then((r) => r.json()).then((k: { room: Room; use: Use }) => { setKept(k); setRoom(k.room); setUse(k.use) }).catch(() => {})
    for (const kind of ['room', 'hall'] as const) setSpace(kind, bufferOf(impulse(kind, sampleRate()), sampleRate()))
  }, [])

  useEffect(() => {
    if (!room) return
    const asking = ++asked.current, t0 = performance.now()
    setHeard('making the room')
    const timer = setTimeout(() => {
      fetch('./__bench/groove-room/hear', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room }) })
        .then((r) => (r.ok ? r.arrayBuffer() : r.json().then((j: { error?: string }) => Promise.reject(new Error(j.error ?? `${r.status}`)))))
        .then(decode)
        .then((buf) => {
          if (asking !== asked.current) return
          setSpace('tune', buf)
          setHeard(`in ${Math.round(performance.now() - t0)} ms`)
        })
        .catch((e: Error) => asking === asked.current && setHeard(`the room did not render: ${e.message}`))
    }, 120)
    return () => clearTimeout(timer)
  }, [room])

  const keep = () => {
    if (!room) return
    setKeeping('keeping')
    fetch('./__bench/groove-room/keep', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room, use }) })
      .then((r) => r.json().then((j: { error?: string }) => (r.ok ? j : Promise.reject(new Error(j.error ?? `${r.status}`)))))
      .then(() => { setKept({ room, use }); setKeeping('kept') })
      .catch((e: Error) => setKeeping(`not kept: ${e.message}`))
  }
  const back = () => { if (kept) { setRoom(kept.room); setUse(kept.use) } }
  const changed = !!kept && (kept.use !== use || !same(kept.room, room))
  return { use, setUse, room, setRoom, kept, heard, keeping, keep, back, changed }
}

export function RoomPanel({ r, note }: { r: RoomState; note: string }) {
  const { use, room, kept, keeping, changed } = r
  return (
    <section class="room" aria-label="the room">
      <header class="room__head">
        <h2 class="room__title">Room</h2>
        <span class="shaper__tunes" role="radiogroup" aria-label="which room the tune plays in">
          {USES.map((x) => <button key={x.use} role="radio" aria-checked={use === x.use} class={`shaper__tune${use === x.use ? ' is-on' : ''}`} onClick={() => r.setUse(x.use)}>{x.name}</button>)}
        </span>
        <span class="room__said" role="status">{use === 'tune' ? `heard ${r.heard}` : 'the room the game has always had'}</span>
      </header>
      <p class="room__note">{note}</p>
      <div class={`room__dials${use === 'tune' ? '' : ' is-idle'}`}>
        {room && DIALS.map((d) => (
          <label key={d.key} class="room__dial" title={d.hint}>
            <span class="room__dial-name">{d.name}</span>
            <input type="range" min={d.min} max={d.max} step={d.step} value={room[d.key]} disabled={use !== 'tune'} onInput={(e) => r.setRoom({ ...room, [d.key]: Number(e.currentTarget.value) })} />
            <span class="readout room__dial-value">{d.shown(room[d.key])}</span>
          </label>
        ))}
      </div>
      <div class="room__acts">
        <button class="btn btn--primary" disabled={!changed || keeping === 'keeping'} onClick={r.keep}>{use === 'tune' ? 'Keep this room for the game' : "Keep the game's room"}</button>
        <button class="btn btn--ghost" disabled={!changed} onClick={r.back}>Back to what is kept</button>
        <span class="shaper__hint">{keeping === 'kept' && !changed ? `kept: the game plays ${kept?.use === 'tune' ? "the tune's room" : 'its own room'}` : keeping === 'keeping' ? 'keeping' : keeping.startsWith('not') ? keeping : kept ? `the game plays ${kept.use === 'tune' ? "the tune's room" : 'its own room'}` : ''}</span>
      </div>
    </section>
  )
}
