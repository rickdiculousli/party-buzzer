import './landslide.css'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { LANDSLIDE_MS, TRUE_SIDE } from '../shared/landslide.ts'
import type { LandslideWall } from '../shared/wall.ts'
import { landslideCues } from './board-cues.ts'
import { reduced } from './fx.tsx'
import { LandslideScene } from './landslide-scene.ts'
import { play } from './sound.ts'
import { useSecondsLeft } from './useSocket.ts'

export function InkStamp({ truth }: { truth?: number }) {
  if (truth === undefined) return null
  return (
    <strong class={`ink-stamp fx-rubber-stamp ${truth === TRUE_SIDE ? 'is-true' : 'is-false'}`}>
      <span class="ink-stamp__ink">{truth === TRUE_SIDE ? 'True' : 'False'}</span>
    </strong>
  )
}

export function LandslideBoard({ wall, now, still, sound, colorOf }: {
  wall: LandslideWall
  now: () => number
  still: boolean
  sound: boolean
  colorOf: (id: string) => string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ wall, colorOf })
  latest.current = { wall, colorOf }

  useLayoutEffect(() => {
    const el = canvas.current!
    const g = el.getContext('2d')!
    const scene = new LandslideScene()
    let raf = 0
    const paints = new Map<string, string>()
    const paintOf = (id: string) => {
      const color = latest.current.colorOf(id)
      if (!paints.has(color)) {
        el.style.color = color
        paints.set(color, getComputedStyle(el).color)
      }
      return paints.get(color)!
    }
    const draw = () => scene.draw(g, latest.current.wall, paintOf, now(), still || reduced())
    const fit = () => {
      const ratio = Math.min(2, devicePixelRatio || 1)
      el.width = Math.round(el.clientWidth * ratio)
      el.height = Math.round(el.clientHeight * ratio)
      draw()
    }
    const sized = new ResizeObserver(fit)
    sized.observe(el)
    fit()
    void document.fonts.ready.then(draw)
    const loop = () => {
      draw()
      raf = requestAnimationFrame(loop)
    }
    if (!still) raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      sized.disconnect()
    }
  }, [])

  const landed = useSecondsLeft(wall.rocks === undefined ? 0 : wall.at + LANDSLIDE_MS.rocks, now) === 0
  const swept = useSecondsLeft(wall.swept ? wall.at + LANDSLIDE_MS.sweep : 0, now) === 0
  const count = useSecondsLeft(wall.closesAt ?? 0, now)

  const cueKey = `${wall.at}:${wall.closesAt ?? ''}:${wall.rocks ?? ''}:${wall.result ?? ''}`
  useEffect(() => {
    if (!sound) return
    const t = now()
    const stops = landslideCues(wall).flatMap(({ cue, offsetMs = 0, rateScale }) => {
      const wait = wall.at + offsetMs - t
      return wait < -80 ? [] : [play(cue, { offsetMs: Math.max(0, wait), rateScale })]
    })
    return () => { for (const stop of stops) stop() }
  }, [cueKey, sound])

  const over = wall.result !== undefined && swept
  const truth = over ? undefined : wall.result !== undefined ? wall.truth : landed ? wall.rocks : undefined
  return (
    <div class="landslide">
      <canvas ref={canvas} class="landslide__scene" data-review-id="board:landslide" aria-hidden="true" />
      {wall.tag && <p class="landslide__tag" data-review-id="board:landslide-tag">{wall.tag}</p>}
      <p class="landslide__line" data-review-id="board:landslide-line" role="status">
        {over ? wall.result : wall.statement ?? 'Left is true, right is false'}
        <InkStamp key={wall.statement} truth={truth} />
      </p>
      {wall.closesAt !== undefined && count > 0 && count <= LANDSLIDE_MS.warn / 1000 && (
        <p key={count} class="landslide__count fx-pop" data-review-id="board:landslide-count">{count}</p>
      )}
    </div>
  )
}
