import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../shared/random.ts'
import { bowAround, chipStack, contacts, soundPlan, simplifyFrames, dealSchedule, gather, potOf, topShades, flop, turnUp, pitch, receive, scatter, slide, street, sweep, toss, wildCard, RECEIVE, REVEAL, SHOW, TOSS, type Frame, type Pose } from './toss.ts'

const along = (frames: Frame[], dx: number, dy: number) => {
  const len = Math.hypot(dx, dy)
  return frames.map((f) => ((f.x - frames[0].x) * dx + (f.y - frames[0].y) * dy) / len)
}

test('a slide starts where it is thrown from and rests exactly on its spot', () => {
  const frames = slide({ x: 0, y: 0, rot: 40 }, { x: 300, y: 400, rot: 5 }, mulberry32(1))
  assert.deepEqual({ x: frames[0].x, y: frames[0].y, rot: frames[0].rot }, { x: 0, y: 0, rot: 40 })
  const last = frames[frames.length - 1]
  assert.deepEqual({ x: last.x, y: last.y, rot: last.rot, lift: last.lift }, { x: 300, y: 400, rot: 5, lift: 0 })
})

test('friction only ever slows a slide down', () => {
  const frames = slide({ x: 0, y: 0, rot: 0 }, { x: 600, y: 0, rot: 0 }, mulberry32(2))
  const progress = along(frames, 600, 0)
  const steps = progress.slice(1).map((p, i) => p - progress[i])
  for (let i = 1; i < steps.length - 1; i++) assert.ok(steps[i] <= steps[i - 1] + 1e-6, `sped up at frame ${i}`)
  assert.ok(steps.every((s) => s >= -1e-6), 'went backwards')
})

test('a card flies fast, then the cloth slows it to a crawl', () => {
  const frames = slide({ x: 0, y: 0, rot: 0 }, { x: 700, y: 0, rot: 0 }, mulberry32(3))
  const total = frames[frames.length - 1].t
  const at = (share: number) => frames.find((f) => f.t >= total * share)!.x
  assert.ok(at(0.4) > 700 * 0.7, `only ${at(0.4)} by 40% of the time`)
  assert.ok(700 - at(0.6) < 700 * 0.1, `still ${700 - at(0.6)} to go in the last 40%`)
  const near = slide({ x: 0, y: 0, rot: 0 }, { x: 200, y: 0, rot: 0 }, mulberry32(3))
  assert.ok(total > near[near.length - 1].t)
})

test('the path wanders sideways in flight but not at either end', () => {
  const frames = slide({ x: 0, y: 0, rot: 0 }, { x: 0, y: 500, rot: 0 }, mulberry32(4))
  const side = frames.map((f) => Math.abs(f.x))
  assert.equal(side[0], 0)
  assert.equal(side[side.length - 1], 0)
  assert.ok(Math.max(...side) > 2, 'no wander at all')
  assert.ok(Math.max(...side) < 500 * 0.12, 'wanders off the path')
})

test('a card is lifted when it leaves the hand and lands before it stops', () => {
  const frames = slide({ x: 0, y: 0, rot: 0 }, { x: 500, y: 0, rot: 0 }, mulberry32(5))
  assert.ok(frames[0].lift > 0)
  const landed = frames.findIndex((f) => f.lift === 0)
  assert.ok(landed > 0 && landed < frames.length * 0.6, 'lands too late to slide')
})

test('the same seed throws the same card', () => {
  const a = pitch({ x: 500, y: -60 }, { x: 200, y: 600, rot: -4 }, mulberry32(6))
  const b = pitch({ x: 500, y: -60 }, { x: 200, y: 600, rot: -4 }, mulberry32(6))
  assert.deepEqual(a, b)
})

test('a dealer pitch spins in the air and settles exactly on its spot', () => {
  for (let seed = 1; seed < 30; seed++) {
    const frames = pitch({ x: 500, y: -60 }, { x: 200, y: 600, rot: -4 }, mulberry32(seed))
    assert.ok(Math.abs(frames[0].rot - -4) >= 20, `barely spun: ${frames[0].rot}`)
    assert.deepEqual({ x: frames[0].x, y: frames[0].y }, { x: 500, y: -60 })
    assert.equal(frames[frames.length - 1].rot, -4)
  }
})

test('spin is quick in the air and the cloth drags it down', () => {
  const frames = pitch({ x: 500, y: -60 }, { x: 200, y: 700, rot: 0 }, mulberry32(5))
  const land = frames.findIndex((f) => f.lift === 0)
  const turn = (i: number) => Math.abs(frames[i + 1].rot - frames[i].rot)
  assert.ok(turn(land - 2) > 1.5 * turn(land + 1), `air ${turn(land - 2)} vs cloth ${turn(land + 1)}`)
  assert.ok(turn(frames.length - 3) < turn(land + 1), 'the cloth does not slow the spin')
})

test('a pushed card rides the hand before it is let go, then slows', () => {
  const frames = slide({ x: 0, y: 0, rot: 0 }, { x: 400, y: 0, rot: 0 }, mulberry32(12), { hand: 0.35, lift: 0 })
  const steps = frames.slice(1).map((f, i) => f.x - frames[i].x)
  const peak = steps.indexOf(Math.max(...steps))
  assert.ok(peak > 1 && peak < steps.length - 2, 'no hand phase')
  for (let i = 1; i <= peak; i++) assert.ok(steps[i] >= steps[i - 1] - 1e-6, 'the hand slowed')
  for (let i = peak + 1; i < steps.length - 1; i++) assert.ok(steps[i] <= steps[i - 1] + 1e-6, 'sped up after release')
})

test('a harder flick throws further and spins more; a timeout only nudges the cards', () => {
  const from = { x: 500, y: 700, rot: 0 }
  const aim = { x: 500, y: 300 }
  const hard = toss(from, aim, { dx: 0, dy: -1, speed: 1 }, mulberry32(8))
  const soft = toss(from, aim, { dx: 0, dy: -1, speed: 0.15 }, mulberry32(8))
  const limp = toss(from, aim, null, mulberry32(8))
  const dist = (r: { rest: { x: number; y: number } }) => Math.hypot(r.rest.x - from.x, r.rest.y - from.y)
  assert.ok(dist(hard) > dist(soft))
  assert.ok(dist(soft) > dist(limp))
  assert.ok(Math.abs(hard.rest.rot) > Math.abs(limp.rest.rot))
  assert.ok(limp.frames.every((f) => f.lift === 0), 'a timeout slides, it is not thrown')
  assert.ok(soft.frames.every((f) => f.lift === 0), 'a soft flick is a push along the cloth')
  assert.ok(hard.rest.y < from.y, 'goes toward the middle')
})

test('a flick to one side bends the toss that way', () => {
  const from = { x: 500, y: 700, rot: 0 }
  const right = toss(from, { x: 500, y: 300 }, { dx: 0.7, dy: -0.7, speed: 0.8 }, mulberry32(9))
  assert.ok(right.rest.x > from.x)
})

test('the dealer sweeps without throwing', () => {
  const frames = sweep({ x: 500, y: 350, rot: 60 }, { x: 700, y: 300, rot: 0 })
  assert.ok(frames.every((f) => f.lift === 0))
  assert.deepEqual(frames[frames.length - 1], { ...frames[frames.length - 1], x: 700, y: 300, rot: 0 })
})

test('a bet stacks at least four chips from the largest chip that can, biggest at the bottom, and keeps its value', () => {
  assert.deepEqual(chipStack(20), [5, 5, 5, 5])
  assert.deepEqual(chipStack(137), [100, 25, 5, 5, 1, 1])
  assert.deepEqual(chipStack(300), [100, 100, 100])
  assert.deepEqual(chipStack(0), [])
  assert.deepEqual(chipStack(3), [1, 1, 1])
  const sum = (amount: number) => chipStack(amount).reduce((a, b) => a + b, 0)
  for (const amount of [20, 40, 60, 80, 100, 120, 180, 240, 300, 460, 470, 1_000, 1_200, 1_600, 2_000]) assert.equal(sum(amount), amount, `${amount} lost value`)
  const tenFromTop = (amount: number) => [500, 100, 25, 5, 1].reduce(([left, n, shown], value) => {
    const take = Math.min(Math.floor(left / value), 10 - n)
    return [left - take * value, n + take, shown + take * value]
  }, [amount, 0, 0])[2]
  for (let amount = 10; amount <= 5_000; amount += 10) assert.ok(sum(amount) >= tenFromTop(amount), `${amount} shows ${sum(amount)}`)
  assert.ok(chipStack(60).length < chipStack(180).length, 'an open to 60 stands under a raise to 180')
  for (let amount = 0; amount <= 99_999; amount += 7) assert.ok(chipStack(amount).length <= 10)
  assert.equal(chipStack(99_999)[0], 500)
})

test('bets pushed into the pot keep every chip, some onto stacks and some beside them', () => {
  const bets = [[100, 25], [25, 5, 5], [100], [5, 1], [25, 25], [100, 5], [25], [5, 5, 5]]
  const { pot, onto } = gather([], bets, mulberry32(4))
  assert.equal(pot.flatMap((stack) => stack.chips).length, bets.flat().length)
  assert.ok(pot.length > 1 && pot.length < bets.length, `${pot.length} stacks for ${bets.length} bets`)
  assert.equal(onto.length, bets.length)
  const again = gather(pot, [[500]], mulberry32(5))
  pot.forEach((stack, i) => assert.deepEqual(again.pot[i].chips.slice(0, stack.chips.length), stack.chips, 'a new bet went under a stack'))
  assert.equal(potOf(1_234, mulberry32(6)).flatMap((stack) => stack.chips).reduce((a, b) => a + b, 0), 1_234)
})

test('a dealt card lands loose near the seat, not squared on it', () => {
  const neat = { x: 400, y: 600, rot: 3 }
  let moved = 0
  for (let seed = 1; seed < 40; seed++) {
    const land = scatter(neat, 60, mulberry32(seed))
    const off = Math.hypot(land.x - neat.x, land.y - neat.y)
    assert.ok(off <= 60 * RECEIVE.scatter + 1e-9, `landed ${off} away`)
    assert.ok(Math.abs(land.rot - neat.rot) <= RECEIVE.scatterRot + 1e-9)
    if (off > 6 || Math.abs(land.rot - neat.rot) > 4) moved++
  }
  assert.ok(moved > 30, 'most cards should land visibly off their place')
})

test('the player collects the pair after the second card is down, then taps it square from above', () => {
  const neat = { x: 400, y: 600, rot: 3 }
  const land = scatter(neat, 60, mulberry32(4))
  const flight = pitch({ x: 400, y: -80 }, land, mulberry32(5))
  const landedAt = flight[flight.length - 1].t
  const collectAt = landedAt + 700
  const frames = receive(flight, neat, collectAt, mulberry32(6))
  for (const f of frames.filter((f) => f.t >= landedAt && f.t <= collectAt)) {
    assert.deepEqual({ x: f.x, y: f.y, rot: f.rot }, { x: land.x, y: land.y, rot: land.rot })
  }
  const last = frames[frames.length - 1]
  assert.deepEqual({ x: last.x, y: last.y, rot: last.rot, lift: last.lift }, { ...neat, lift: 0 })
  const after = frames.filter((f) => f.t > collectAt)
  const presses = after.filter((f) => f.lift < 0)
  assert.equal(presses.length, 2, 'expected two taps')
  const tapping = after.filter((f) => f.t >= presses[0].t - RECEIVE.tapMs[1])
  const gap = tapping.map((f) => Math.hypot(f.x - neat.x, f.y - neat.y))
  for (let i = 1; i < gap.length; i++) assert.ok(gap[i] <= gap[i - 1] + 1e-9, 'a tap moved the cards away')
  const off = (f: Frame) => Math.abs(f.rot - neat.rot)
  assert.ok(off(presses[1]) < off(presses[0]))
})

test('no two players tap alike', () => {
  const neat = { x: 400, y: 600, rot: 3 }
  const flight = pitch({ x: 400, y: -80 }, scatter(neat, 60, mulberry32(4)), mulberry32(5))
  const taps = (seed: number) => receive(flight, neat, 2_000, mulberry32(seed)).filter((f) => f.lift < 0).map((f) => [Math.round(f.t), f.lift.toFixed(4)].join())
  assert.notDeepEqual(taps(1), taps(2))
})

test('the dealer keeps no metronome: gaps vary but the deal fits its window', () => {
  const starts = dealSchedule(6, 150, 500, 1_300, mulberry32(3))
  assert.equal(starts.length, 12)
  assert.ok(starts[6] - starts[5] > Math.max(...starts.slice(1, 6).map((s, i) => s - starts[i])), 'no pause before the second card')
  assert.equal(starts[0], 0)
  const gaps = starts.slice(1).map((s, i) => s - starts[i])
  assert.ok(gaps.every((g) => g > 0))
  assert.ok(new Set(gaps.map((g) => Math.round(g))).size > 6, 'gaps are too even')
  assert.ok(starts[starts.length - 1] <= 1_300)
})

test('each pitch leaves the fingers at its own speed', () => {
  const time = (seed: number) => { const f = pitch({ x: 0, y: -80 }, { x: 0, y: 600, rot: 0 }, mulberry32(seed)); return Math.round(f[f.length - 1].t) }
  assert.ok(new Set([1, 2, 3, 4, 5, 6].map(time)).size >= 4, 'every pitch takes the same time')
})

test('a fold is a light toss: short, low and barely turning', () => {
  const from = { x: 500, y: 700, rot: 0 }
  const aim = { x: 500, y: 300 }
  for (let seed = 1; seed < 40; seed++) {
    const hard = toss(from, aim, { dx: 0.4, dy: -1, speed: 1 }, mulberry32(seed))
    assert.ok(Math.hypot(hard.rest.x - from.x, hard.rest.y - from.y) <= 400 * 0.78125, 'thrown too far')
    assert.ok(Math.hypot(hard.rest.x - from.x, hard.rest.y - from.y) > 400 * 0.2, 'a hard flick barely moves')
    assert.ok(Math.abs(hard.rest.rot) <= 60, `turned ${hard.rest.rot}`)
    assert.ok(Math.max(...hard.frames.map((f) => f.lift)) <= 0.03, 'thrown too high')
  }
})

test('a fold never slides into the middle of the table', () => {
  const aim = { x: 500, y: 300 }
  for (let seed = 1; seed < 40; seed++) {
    const from = { x: 500 + Math.cos(seed) * 260, y: 300 + Math.sin(seed) * 260, rot: 0 }
    const thrown = toss(from, aim, { dx: 0, dy: -1, speed: 1 }, mulberry32(seed), 180)
    for (const f of thrown.frames) assert.ok(Math.hypot(f.x - aim.x, f.y - aim.y) >= 180 - 1, `into the middle at seed ${seed}`)
  }
})

test('a quiet fold card spins anywhere from barely to a little', () => {
  const from = { x: 500, y: 700, rot: 0 }
  const turns = Array.from({ length: 60 }, (_, seed) =>
    Math.abs(toss(from, { x: 500, y: 300 }, { dx: 0.3, dy: -1, speed: 0.8 }, mulberry32(seed)).rest.rot))
  assert.ok(Math.min(...turns) < 8, 'never barely turns')
  assert.ok(Math.max(...turns) > 25, 'never turns much')
})

test('a wild fold card spins hard', () => {
  const from = { x: 500, y: 700, rot: 0 }
  for (let seed = 1; seed < 20; seed++) {
    const wild = toss(from, { x: 500, y: 300 }, { dx: 0.3, dy: -1, speed: 0.8 }, mulberry32(seed), 0, true)
    assert.ok(Math.abs(wild.rest.rot) >= 90, `wild card turned only ${wild.rest.rot}`)
  }
})

test('at most one card of a fold spins wild, and usually neither', () => {
  const picks = Array.from({ length: 400 }, (_, seed) => wildCard(mulberry32(seed)))
  assert.ok(picks.every((p) => p === -1 || p === 0 || p === 1))
  const none = picks.filter((p) => p === -1).length
  assert.ok(none > 400 * 0.5 && none < 400 * 0.8, `${none} of 400 folds had no wild card`)
  assert.ok(picks.includes(0) && picks.includes(1))
})

test('a fold with no room to slide stays where it is and stays a number', () => {
  const from = { x: 500, y: 450, rot: 2 }
  const thrown = toss(from, { x: 500, y: 300 }, { dx: 0, dy: -1, speed: 1 }, mulberry32(1), 400)
  assert.ok(thrown.frames.every((f) => [f.x, f.y, f.rot, f.lift].every(Number.isFinite)), 'a frame is not a number')
  assert.equal(Math.round(thrown.rest.x), 500)
  assert.equal(Math.round(thrown.rest.y), 450)
})

test('the two cards of a fold part ways a little, not stuck together', () => {
  const from = { x: 500, y: 700, rot: 0 }
  const aim = { x: 500, y: 300 }
  const heading = (r: { rest: { x: number; y: number } }) => Math.atan2(r.rest.x - from.x, from.y - r.rest.y) * (180 / Math.PI)
  const spread = Array.from({ length: 40 }, (_, seed) => {
    const flick = { dx: 0.2, dy: -1, speed: 0.8 }
    const a = toss(from, aim, flick, mulberry32(seed * 2 + 1))
    const b = toss(from, aim, flick, mulberry32(seed * 2 + 2))
    return { angle: Math.abs(heading(a) - heading(b)), reach: Math.abs(Math.hypot(a.rest.x - from.x, a.rest.y - from.y) - Math.hypot(b.rest.x - from.x, b.rest.y - from.y)) }
  })
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
  assert.ok(mean(spread.map((s) => s.angle)) > 6, 'the pair heads the same way every time')
  assert.ok(Math.max(...spread.map((s) => s.angle)) <= 30, 'the pair splits apart')
  assert.ok(mean(spread.map((s) => s.reach)) > 12, 'the pair travels the same distance every time')
})

const DEALER = { x: 500, y: -60 }
const CARD_W = 60
const slotsAt = (y = 400): Pose[] => [0, 1, 2].map((i) => ({ x: 380 + i * 68, y: y + (i - 1) * 2, rot: i - 1 }))
const settledAt = (frames: Frame[], from: number) => {
  const end = frames[frames.length - 1]
  const moving = frames.filter((f) => f.t >= from && (f.x !== end.x || f.y !== end.y || f.rot !== end.rot))
  return moving.length ? moving[moving.length - 1].t : from
}
const still = (frames: Frame[], from: number, to: number) => {
  const held = frames.filter((f) => f.t >= from && f.t <= to)
  return held.every((f) => f.x === held[0].x && f.y === held[0].y && f.rot === held[0].rot)
}

test('every flop card comes to rest exactly on its slot', () => {
  for (let seed = 1; seed < 20; seed++) {
    const slots = slotsAt()
    flop(DEALER, slots, CARD_W, mulberry32(seed)).frames.forEach((frames, k) => {
      const last = frames[frames.length - 1]
      assert.deepEqual({ x: last.x, y: last.y, rot: last.rot, lift: last.lift }, { ...slots[k], lift: 0 })
    })
  }
})

test('the flop flies as one stack, each card of it showing', () => {
  for (let seed = 1; seed < 20; seed++) {
    const { frames } = flop(DEALER, slotsAt(), CARD_W, mulberry32(seed))
    for (const k of [0, 1]) {
      const [below, card] = [frames[k + 1], frames[k]]
      const gap = (i: number) => ({ x: card[i].x - below[i].x, y: card[i].y - below[i].y, rot: card[i].rot - below[i].rot })
      const first = gap(0)
      const off = Math.hypot(first.x, first.y)
      assert.ok(off >= CARD_W * 0.04 && off <= CARD_W * 0.15, `card ${k} sits ${off.toFixed(1)}px off the one under it`)
      assert.ok(Math.abs(first.rot) <= 5, `card ${k} is twisted ${first.rot.toFixed(1)}° off the one under it`)
      below.forEach((f, i) => {
        if (f.lift <= 0) return
        assert.equal(card[i].t, f.t)
        const now = gap(i)
        assert.ok(Math.hypot(now.x - first.x, now.y - first.y) < 0.01 && Math.abs(now.rot - first.rot) < 0.01, `stack shifted in the air at ${f.t}ms`)
      })
    }
  }
})

test('as the stack skids, each card rides further on the one under it, then it all lies still until turned over', () => {
  for (let seed = 1; seed < 20; seed++) {
    const { frames, turnAt } = flop(DEALER, slotsAt(), CARD_W, mulberry32(seed))
    const down = frames[0].findIndex((f, i) => i > 0 && f.lift <= 0)
    const travel = { x: frames[0][down].x - frames[0][0].x, y: frames[0][down].y - frames[0][0].y }
    const len = Math.hypot(travel.x, travel.y)
    for (const k of [0, 1]) {
      const [below, card] = [frames[k + 1], frames[k]]
      const ahead = (i: number) => ((card[i].x - below[i].x) * travel.x + (card[i].y - below[i].y) * travel.y) / len
      let last = ahead(down)
      for (let i = down + 1; below[i].t <= turnAt + REVEAL.turnMs; i++) {
        assert.ok(ahead(i) >= last - 1e-6, `card ${k} slid back on the one under it at ${below[i].t}ms`)
        last = ahead(i)
      }
      assert.ok(last - ahead(down) >= CARD_W * 0.05, `card ${k} only rode ${(last - ahead(down)).toFixed(1)}px further`)
      assert.ok(last <= CARD_W * 0.4, `card ${k} rode ${last.toFixed(1)}px clear of the one under it`)
      const rest = frames[k].findIndex((f) => f.t >= turnAt)
      assert.ok(still(frames[k], frames[k][rest].t - REVEAL.beatMs[0] + 16, turnAt + REVEAL.turnMs), `card ${k} moved while lying still`)
    }
  }
})

test('the flop lands, lies still for a beat, and only turns over once it is down', () => {
  for (let seed = 1; seed < 20; seed++) {
    const { frames, turnAt } = flop(DEALER, slotsAt(), CARD_W, mulberry32(seed))
    const down = frames[0].find((f, i) => i > 0 && f.t < turnAt && still(frames[0], f.t, turnAt))!
    assert.ok(turnAt - down.t >= REVEAL.beatMs[0] - 16, `turned ${turnAt - down.t}ms after landing`)
    assert.ok(still(frames[0], down.t, turnAt + REVEAL.turnMs), 'moved while turning over')
  }
})

test('the spread lays the cards out left to right, the top card going furthest', () => {
  for (let seed = 1; seed < 20; seed++) {
    const { frames, turnAt } = flop(DEALER, slotsAt(), CARD_W, mulberry32(seed))
    const from = turnAt + REVEAL.turnMs
    const spreadStart = frames.map((c) => c.find((f) => f.t >= from)!)
    const travel = frames.map((c, k) => Math.hypot(c[c.length - 1].x - spreadStart[k].x, c[c.length - 1].y - spreadStart[k].y))
    assert.ok(travel[0] < travel[1] && travel[1] < travel[2], `travel ${travel.map(Math.round)}`)
    const ends = frames.map((c) => settledAt(c, from))
    assert.ok(ends[0] <= ends[1] && ends[1] <= ends[2], `settled at ${ends.map(Math.round)}`)
    assert.ok(spreadStart[0].x < frames[0][frames[0].length - 1].x + CARD_W * 0.5, 'the stack landed right of the first slot')
  }
})

test('no two flops are dealt alike', () => {
  const rest = (seed: number) => {
    const { frames, turnAt } = flop(DEALER, slotsAt(), CARD_W, mulberry32(seed))
    return frames[0].find((f) => f.t >= turnAt)!
  }
  const poses = [1, 2, 3, 4].map(rest)
  assert.equal(new Set(poses.map((p) => `${p.x.toFixed(1)},${p.rot.toFixed(1)}`)).size, 4)
})

test('a turn or river card lands off its slot, turns over, then is pushed into line', () => {
  for (let seed = 1; seed < 20; seed++) {
    const slot = { x: 600, y: 400, rot: 1 }
    const { frames, turnAt } = street(DEALER, slot, CARD_W, mulberry32(seed))
    const at = frames.find((f) => f.t >= turnAt)!
    const off = Math.hypot(at.x - slot.x, at.y - slot.y)
    assert.ok(off >= CARD_W * 0.1 && off <= CARD_W * 0.5, `landed ${off}px off its slot`)
    assert.ok(still(frames, turnAt - REVEAL.beatMs[0] + 16, turnAt + REVEAL.turnMs), 'moved while turning over')
    const last = frames[frames.length - 1]
    assert.deepEqual({ x: last.x, y: last.y, rot: last.rot, lift: last.lift }, { ...slot, lift: 0 })
  }
})

const turnsOnce = (frames: Frame[], turnAt: number, down: number) => {
  assert.ok(frames.every((f) => f.turn !== undefined), 'a frame has no turn')
  for (const f of frames) {
    if (f.t <= turnAt) assert.equal(f.turn, down, `turned early at ${f.t}ms`)
    if (f.t >= turnAt + REVEAL.turnMs) assert.equal(f.turn, 0, `still turning at ${f.t}ms`)
  }
  const turning = frames.filter((f) => f.t > turnAt && f.t < turnAt + REVEAL.turnMs)
  assert.ok(turning.length >= 8, `only ${turning.length} frames of turning`)
  frames.forEach((f, i) => i && assert.ok(Math.abs(f.turn!) <= Math.abs(frames[i - 1].turn!) + 1e-9, `turned back at ${f.t}ms`))
}

test('the flop turns over as one on a hinge by its left edge, toward the spread', () => {
  for (let seed = 1; seed < 20; seed++) {
    const { frames, turnAt, hinge } = flop(DEALER, slotsAt(), CARD_W, mulberry32(seed))
    assert.equal(hinge, 1 - REVEAL.hinge)
    for (const card of frames) turnsOnce(card, turnAt, -180)
    const window = (card: Frame[]) => card.filter((f) => f.t > turnAt && f.t < turnAt + REVEAL.turnMs).map((f) => [f.t, f.turn])
    assert.deepEqual(window(frames[1]), window(frames[0]))
    assert.deepEqual(window(frames[2]), window(frames[0]))
  }
})

test('a turn or river card turns over toward the board, on a hinge by its right edge, lifting its left side', () => {
  for (let seed = 1; seed < 20; seed++) {
    const { frames, turnAt, hinge } = street(DEALER, { x: 600, y: 400, rot: 1 }, CARD_W, mulberry32(seed))
    assert.equal(hinge, REVEAL.hinge)
    turnsOnce(frames, turnAt, 180)
  }
})

test('turning the stack over turns its order over too: the first card is on top face down, the last face up', () => {
  for (let seed = 1; seed < 20; seed++) {
    const { frames } = flop(DEALER, slotsAt(), CARD_W, mulberry32(seed))
    frames[0].forEach((f, i) => {
      const zs = frames.map((card) => card[i].z!)
      assert.ok(zs.every((z) => z !== undefined), 'a frame has no stacking order')
      const faceDown = Math.abs(f.turn!) > 90
      assert.deepEqual([...zs].sort((a, b) => a - b), faceDown ? [...zs].reverse() : zs, `wrong card on top at ${f.t}ms`)
    })
  }
})

test('a player shows their pair by turning it over as one, toward the middle, from exactly where it lay face down', () => {
  const middle = { x: 500, y: 300 }
  for (const pair of [
    [{ x: 192, y: 300, rot: 3 }, { x: 208, y: 302, rot: 8 }],
    [{ x: 792, y: 300, rot: -7 }, { x: 808, y: 302, rot: -2 }],
    [{ x: 492, y: 600, rot: 178 }, { x: 508, y: 602, rot: 183 }],
  ]) {
    const shown = turnUp(pair, middle, CARD_W)
    const a = ((pair[0].rot + pair[1].rot) / 2) * (Math.PI / 180)
    const across = { x: Math.cos(a), y: Math.sin(a) }
    const pivots = shown.map((card, k) => {
      const start = card.frames[0]
      const r = (start.rot * Math.PI) / 180
      const swing = (2 * card.hinge - 1) * CARD_W
      assert.ok(Math.hypot(start.x + Math.cos(r) * swing - pair[k].x, start.y + Math.sin(r) * swing - pair[k].y) < 1e-6, `card ${k} jumped when it started turning`)
      assert.ok(Math.abs(start.lift - (1 / SHOW.grow - 1)) < 1e-9, `card ${k} does not start at the face-down size`)
      const toMiddle = { x: middle.x - pair[k].x, y: middle.y - pair[k].y }
      const square = Math.abs(toMiddle.x * across.x + toMiddle.y * across.y) < 0.3 * Math.hypot(toMiddle.x, toMiddle.y)
      if (!square) assert.ok((start.x - pair[k].x) * toMiddle.x + (start.y - pair[k].y) * toMiddle.y > 0, `card ${k} turned away from the middle`)
      turnsOnce(card.frames, 0, card.hinge > 0.5 ? 180 : -180)
      return ((start.x + pair[k].x) / 2) * across.x + ((start.y + pair[k].y) / 2) * across.y
    })
    assert.ok(Math.abs(pivots[0] - pivots[1]) < 1.5, `the two cards turn about lines ${(pivots[0] - pivots[1]).toFixed(1)}px apart`)
    assert.deepEqual(shown[0].frames.map((f) => [f.t, f.turn]), shown[1].frames.map((f) => [f.t, f.turn]), 'the two cards turn at different times')
    shown[0].frames.forEach((f, i) => {
      const [z0, z1] = [f.z!, shown[1].frames[i].z!]
      assert.ok(Math.abs(f.turn!) > 90 ? z1 > z0 : z0 > z1, `wrong card on top at ${f.t}ms`)
    })
  }
})

test('a taller stack between the lamp and a lower one shades its top, longer for a bigger drop', () => {
  const lamp = { x: 0, y: 0 }
  const shades = (n: number) => topShades([{ x: 100, y: 0, n }, { x: 140, y: 0, n: 2 }], lamp, 40)
  assert.deepEqual(shades(2), [[], []])
  assert.equal(shades(8)[1].length, 1)
  assert.equal(shades(8)[0].length, 0, 'a lower stack shaded a taller one')
  assert.ok(shades(12)[1][0].dx > shades(8)[1][0].dx)
  assert.deepEqual(topShades([{ x: 100, y: 0, n: 12 }, { x: 50, y: 0, n: 2 }], lamp, 40)[1], [], 'a shadow fell toward the lamp')
})


test('motion samples thin out within bounded position, spin, lift and turn error', () => {
  for (let seed = 1; seed <= 16; seed++) {
    const neat = { x: 800, y: 700, rot: 3 }
    const flight = pitch({ x: 800, y: -150 }, scatter(neat, 72, mulberry32(seed)), mulberry32(seed + 20))
    const paths = [receive(flight, neat, flight.at(-1)!.t + 300, mulberry32(seed + 40)),
      street({ x: 800, y: -150 }, neat, 72, mulberry32(seed + 60)).frames,
      toss(neat, { x: 800, y: 350 }, { dx: 0.2, dy: -0.98, speed: 1 }, mulberry32(seed), 150, true).frames]
    for (const frames of paths) {
      const compact = simplifyFrames(frames)
      assert.equal(compact[0], frames[0])
      assert.equal(compact.at(-1), frames.at(-1))
      assert.ok(compact.length < frames.length, 'no samples removed')
      for (const f of frames) {
        const at = compact.findIndex((g) => g.t >= f.t)
        const a = compact[Math.max(0, at - 1)], b = compact[at]
        const share = (f.t - a.t) / (b.t - a.t || 1)
        const value = (key: 'x' | 'y' | 'rot' | 'lift' | 'turn') => (a[key] ?? 0) + ((b[key] ?? 0) - (a[key] ?? 0)) * share
        assert.ok(Math.hypot(f.x - value('x'), f.y - value('y')) <= 0.3 + 1e-8)
        assert.ok(Math.abs(f.rot - value('rot')) <= 0.25 + 1e-8)
        assert.ok(Math.abs(f.lift - value('lift')) <= 0.0006 + 1e-8)
        assert.ok(Math.abs((f.turn ?? 0) - value('turn')) <= 0.25 + 1e-8)
      }
    }
  }
})

test('sample thinning retains exact touchdown, linger, tap and stacking landmarks', () => {
  const frames: Frame[] = [
    { t: 0, x: 0, y: 0, rot: 0, lift: 0.02, z: 10 },
    { t: 20, x: 20, y: 0, rot: 0, lift: 0, z: 10 },
    { t: 35, x: 20, y: 0, rot: 0, lift: 0, z: 10 },
    { t: 60, x: 20, y: 0, rot: 0, lift: 0, z: 10 },
    { t: 80, x: 20, y: 0, rot: 0, lift: -0.02, z: 2 },
    { t: 90, x: 20, y: 0, rot: 0, lift: 0, z: 2 },
    { t: 110, x: 20, y: 0, rot: 0, lift: -0.01, z: 2 },
    { t: 120, x: 20, y: 0, rot: 0, lift: 0, z: 2 },
  ]
  const compact = simplifyFrames(frames)
  for (const at of [0, 20, 60, 80, 90, 110, 120]) assert.ok(compact.some((f) => f.t === at), `lost landmark ${at}`)
  const turned = turnUp([{ x: 100, y: 200, rot: 3 }, { x: 110, y: 200, rot: -2 }], { x: 400, y: 200 }, 72)
  for (const card of turned) {
    const thin = simplifyFrames(card.frames)
    for (let i = 1; i < card.frames.length; i++) if (card.frames[i].z !== card.frames[i - 1].z) {
      assert.ok(thin.includes(card.frames[i - 1])); assert.ok(thin.includes(card.frames[i]))
    }
  }
})

test('a shown pair ends spread and a quarter larger, both faces clear, no nearer its seat than it lay', () => {
  const middle = { x: 500, y: 300 }
  for (const pair of [
    [{ x: 192, y: 300, rot: 3 }, { x: 208, y: 302, rot: 8 }],
    [{ x: 792, y: 300, rot: -7 }, { x: 808, y: 302, rot: -2 }],
    [{ x: 492, y: 600, rot: 178 }, { x: 508, y: 602, rot: 183 }],
    [{ x: 492, y: 40, rot: -1 }, { x: 508, y: 42, rot: 4 }],
  ]) {
    const shown = turnUp(pair, middle, CARD_W)
    const [a, b] = shown.map((card) => card.rest)
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 1.05 * SHOW.grow * CARD_W, 'the two faces overlap')
    assert.ok(Math.abs(a.rot - b.rot) <= 4 * SHOW.fan + 1e-9 && Math.abs(a.rot - b.rot) > 0, 'the pair is not a slight fan')
    for (const card of shown) {
      const last = card.frames.at(-1)!
      assert.ok(last.lift === 0 && last.turn === 0, 'the card does not end flat and face up')
      assert.ok(Math.hypot(last.x - card.rest.x, last.y - card.rest.y) < 1e-9, 'the card stops short of its rest')
    }
    const mid = { x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 }
    const len = Math.hypot(middle.x - mid.x, middle.y - mid.y)
    const u = { x: (middle.x - mid.x) / len, y: (middle.y - mid.y) / len }
    const reach = (poses: { x: number; y: number; rot: number }[], w: number) => Math.max(...poses.flatMap((p) => {
      const r = (p.rot * Math.PI) / 180
      const h = (w * 88) / 63
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => -((p.x + (i * w * Math.cos(r)) / 2 - (j * h * Math.sin(r)) / 2) * u.x + (p.y + (i * w * Math.sin(r)) / 2 + (j * h * Math.cos(r)) / 2) * u.y))
    }))
    assert.ok(reach([a, b], SHOW.grow * CARD_W) <= reach(pair, CARD_W) + 1e-6, 'the shown pair reaches back over its seat')
  }
})

test('a dealt card sounds at each tap, and a street once as it starts to turn over', () => {
  const rand = mulberry32(5)
  const flight = pitch({ x: 0, y: -200 }, { x: 0, y: 100, rot: 0 }, rand)
  const dealt = contacts(receive(flight, { x: 0, y: 100, rot: 0 }, 900, rand))
  assert.equal(dealt.tap.length, 2)
  assert.ok(dealt.air > 0 && dealt.air < flight[flight.length - 1].t)
  assert.ok(dealt.tap[0] > 900 && dealt.tap[1] > dealt.tap[0])
  assert.equal(dealt.flip.length, 0)
  const laid = street({ x: 0, y: -200 }, { x: 0, y: 0, rot: 0 }, 56, mulberry32(6))
  const turned = contacts(laid.frames)
  assert.deepEqual(turned.flip, [laid.turnAt])
  assert.equal(turned.tap.length, 0)
  assert.equal(contacts(sweep({ x: 0, y: 0, rot: 0 }, { x: 50, y: 0, rot: 0 })).air, 0)
})

test('a thrown fold rises off the felt and comes back down, never jumping up at release', () => {
  for (let seed = 1; seed < 20; seed++) {
    const { frames } = toss({ x: 500, y: 700, rot: 0 }, { x: 500, y: 300 }, { dx: 0, dy: -1, speed: 1 }, mulberry32(seed))
    const air = contacts(frames).air
    assert.equal(frames[0].lift, 0)
    assert.ok(air > 0, 'a hard flick leaves the cloth')
    const mid = frames.find((f) => f.t >= air / 2)!
    assert.ok(mid.lift > 0.02 && mid.lift <= 0.03, `lift ${mid.lift} mid-flight`)
  }
})

test('a whoosh starts at release and lasts the flight; contact sounds land on their contacts', () => {
  const flight = pitch({ x: 0, y: -200 }, { x: 0, y: 100, rot: 0 }, mulberry32(5))
  const frames = receive(flight, { x: 0, y: 100, rot: 0 }, 900, mulberry32(5))
  const at = contacts(frames)
  const plan = soundPlan({ air: 'poker-deal', tap: 'poker-tap' }, frames)
  assert.deepEqual(plan[0], { cue: 'poker-deal', at: 0, airMs: at.air })
  assert.deepEqual(plan.slice(1).map((h) => h.at), at.tap)
  assert.deepEqual(soundPlan({ air: 'poker-fold' }, sweep({ x: 0, y: 0, rot: 0 }, { x: 50, y: 0, rot: 0 })), [])
})

test('a slide whose straight path crosses the board bows round it, and a clear path stays straight', () => {
  const board = { left: 400, top: 450, right: 900, bottom: 600 }
  const from = { x: 500, y: 380, rot: 0 }
  const to = { x: 1000, y: 700, rot: 0 }
  const bow = bowAround(from, to, [board], 30)
  assert.notEqual(bow, 0)
  const frames = slide(from, to, mulberry32(9), { hand: 0.35, lift: 0, bow })
  const crossed = frames.filter((f) => f.x > board.left - 30 && f.x < board.right + 30 && f.y > board.top - 30 && f.y < board.bottom + 30)
  assert.equal(crossed.length, 0, `${crossed.length} frames over the board`)
  assert.equal(bowAround({ x: 0, y: 0 }, { x: 300, y: 0 }, [board], 30), 0)
})

test('a box the path starts or ends in is not an obstacle', () => {
  assert.equal(bowAround({ x: 450, y: 500 }, { x: 1000, y: 500 }, [{ left: 400, top: 450, right: 500, bottom: 550 }]), 0)
})
