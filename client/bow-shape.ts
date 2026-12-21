import { BOW_TURN_DEG } from '../shared/bow.ts'

type Point = { x: number; y: number }

export type BowShape = { grip: Point; nock: Point; head: Point; pull: Point; tips: [Point, Point]; body: string; string: string }

const at = (from: Point, along: Point, by: number): Point => ({ x: from.x + along.x * by, y: from.y + along.y * by })
const xy = (p: Point) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`

export function bowShape(rest: Point, aim: { angle: number; tension: number }, size: number, draw: number): BowShape {
  const turn = aim.angle * BOW_TURN_DEG * Math.PI / 180
  const up = { x: Math.sin(turn), y: -Math.cos(turn) }
  const across = { x: Math.cos(turn), y: Math.sin(turn) }
  const bend = Math.max(-0.3, Math.min(1, aim.tension))
  const grip = at(rest, up, size * 0.42)
  const nock = at(rest, up, -aim.tension * draw)
  const middle = at(rest, up, -size * 0.22 * bend)
  const span = size * (1 - 0.16 * bend)
  const tips: [Point, Point] = [at(middle, across, -span), at(middle, across, span)]
  const pull = { x: 2 * grip.x - middle.x, y: 2 * grip.y - middle.y }
  return {
    grip,
    nock,
    head: at(nock, up, draw + size * 0.67),
    pull,
    tips,
    body: `M ${xy(tips[0])} Q ${xy(pull)} ${xy(tips[1])}`,
    string: `M ${xy(tips[0])} L ${xy(nock)} L ${xy(tips[1])}`,
  }
}
