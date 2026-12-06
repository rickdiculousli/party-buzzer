import assert from 'node:assert/strict'
import test from 'node:test'
import { CENTRE, CORD, FIELD_W, KICK, MARK_DISTANCE, NAME_MAX, RIBBON, NAME_MIN, NO_CROSSING, PULSE_LEN, PULSE_MS, easeToward, follow, glowNear, kick, nameSize, pulse, stations, tense, watchCrossing } from './tug.ts'

test('a swing cues on the frame the flag crosses the centre, once armed past the margin', () => {
  let c = watchCrossing(NO_CROSSING, 0.03, 0).next
  assert.equal(watchCrossing(c, -0.01, 100).crossed, false, 'a wobble that never cleared the margin is not a swing')
  c = watchCrossing(c, 0.2, 200).next
  assert.equal(watchCrossing(c, 0.04, 300).crossed, false, 'still on the armed side')
  const over = watchCrossing(c, -0.001, 5000)
  assert.equal(over.crossed, true, 'cues exactly at the centre line')
  assert.equal(watchCrossing(over.next, -0.02, 5050).crossed, false, 'once')
})

test('no more than one swing cue per gap; a swing inside it passes silently', () => {
  let c = watchCrossing(NO_CROSSING, -0.4, 0).next
  const first = watchCrossing(c, 0.01, 5000)
  assert.equal(first.crossed, true)
  c = watchCrossing(first.next, 0.2, 5200).next
  const quick = watchCrossing(c, -0.01, 5600)
  assert.equal(quick.crossed, false)
  c = watchCrossing(quick.next, -0.2, 5800).next
  assert.equal(watchCrossing(c, 0.01, 7000).crossed, true, 'the next swing after the gap cues')
})

test('the flag shakes only in a stalemate, without flicker', () => {
  assert.equal(tense(false, [0.7, 0.7], 0), true)
  assert.equal(tense(false, [0.7, 0.3], 0), false, 'one side pulling alone is not a stalemate')
  assert.equal(tense(false, [0.7, 0.7], 0.5), false, 'a running flag is not a stalemate')
  assert.equal(tense(true, [0.55, 0.55], 0.25), true, 'once on, it holds through small dips')
})

test('easing approaches the target and is frame-rate independent', () => {
  const once = easeToward(0, 1, 32, 300)
  const twice = easeToward(easeToward(0, 1, 16, 300), 1, 16, 300)
  assert.ok(Math.abs(once - twice) < 1e-9)
  assert.ok(once > 0 && once < 1)
  assert.equal(easeToward(0.5, 1, 0, 300), 0.5)
})

test('the rope heaves toward a step, carries a little past and settles, at any frame rate', () => {
  const run = (frameMs: number) => {
    let rope = { x: 0, v: 0 }, peak = 0
    for (let t = 0; t < 2000; t += frameMs) { rope = follow(rope, 1, frameMs); peak = Math.max(peak, rope.x) }
    return { rope, peak }
  }
  const smooth = run(1000 / 60), slow = run(1000 / 30)
  assert.ok(Math.abs(smooth.rope.x - 1) < 0.01 && Math.abs(smooth.rope.v) < 0.05, 'settled within two seconds')
  assert.ok(smooth.peak > 1 && smooth.peak < 1.05, `a slight carry past (${smooth.peak})`)
  assert.ok(Math.abs(smooth.peak - slow.peak) < 0.005, '30 and 60 fps move alike')
  let rope = { x: 0, v: 0 }
  rope = follow(rope, 0.12, 1000 / 60)
  assert.ok(rope.x < 0.01, `one 1v1 tap does not jolt the flag in a frame (${rope.x})`)
})

test('plates stand outside the posts, alternate above and below the rope, never overlap and never leave the wall', () => {
  for (let n = 1; n <= 8; n++) {
    for (const side of [0, 1] as const) {
      const { width, at } = stations(n, side)
      const post = side ? CENTRE + MARK_DISTANCE : CENTRE - MARK_DISTANCE
      if (n <= 6) assert.ok(Math.floor((width - 14) / (nameSize(n) * 0.5)) >= 6, `${n} a side keep plates wide enough for a six-letter name (${width})`)
      assert.equal(at.some((s) => s.above), n >= 3, `${n}: one or two hang in one row below the rope`)
      for (const [k, s] of at.entries()) {
        const l = s.x - width / 2, r = s.x + width / 2
        assert.ok(l - KICK >= 0 && r + KICK <= FIELD_W, `${n}: plate inside the wall`)
        const fromPost = side ? l - post : post - r
        assert.ok(fromPost >= (s.above ? 60 : 20), `${n}: plate ${k} clears the post${s.above ? ' and the side name on it' : ''} (${fromPost})`)
        if (k > 0) assert.ok(Math.abs(s.x - CENTRE) > Math.abs(at[k - 1].x - CENTRE), `${n}: stations run outward from the mark`)
        const ribbon = RIBBON.top - (RIBBON.top - RIBBON.foot) * (8 + CORD - 8) / (RIBBON.long - 8)
        if (!s.above) assert.ok(fromPost - ribbon >= 12, `${n}: plate ${k} stands clear of the flag's ribbon when the knot stops at the post (${fromPost - ribbon})`)
      }
      for (const a of at) for (const b of at) {
        if (a !== b && a.above === b.above) assert.ok(Math.abs(a.x - b.x) >= width + KICK + 8, `${n}: plates in a row stay apart through a kick`)
      }
    }
  }
})

test('names size to the slot a side has, from a ceiling at two a side down to the floor at six, and plates grow with them', () => {
  const sizes = [1, 2, 4, 6].map(nameSize)
  for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] <= sizes[i - 1], `fewer a side never means a smaller name (${sizes})`)
  assert.equal(sizes[1], NAME_MAX, 'two a side reach the ceiling')
  assert.ok(sizes[2] > NAME_MIN && sizes[2] < NAME_MAX, `four a side sit between (${sizes[2]})`)
  assert.equal(Math.round(sizes[3]), NAME_MIN, 'six a side sit at the floor')
  assert.equal(nameSize(8), NAME_MIN, 'never below the floor')
  assert.ok(NAME_MAX < 48, 'a plate name stays under the side name on its post')
  const [two, six] = [stations(2, 0), stations(6, 0)]
  assert.ok(two.width > six.width && two.height > six.height, 'plates grow with the name')
})

test('a kick goes out and settles inside 150 ms, and a pulse runs from the cord to the knot and fades as it arrives', () => {
  assert.equal(kick(0), 0)
  assert.ok(Math.max(...[20, 30, 40, 50].map(kick)) >= 13)
  assert.equal(kick(150), 0)
  assert.equal(kick(-5), 0)
  const start = pulse(0, 300, 900)!, mid = pulse(PULSE_MS / 2, 300, 900)!, end = pulse(PULSE_MS - 1, 300, 900)!
  assert.equal(start.head, 300)
  assert.ok(mid.head > 300 && mid.head < 900 && mid.head - mid.tail === PULSE_LEN)
  assert.ok(end.alpha < 0.05 && end.head > 890)
  assert.equal(pulse(PULSE_MS, 300, 900), null)
  assert.ok(pulse(100, 900, 300)!.tail > pulse(100, 900, 300)!.head, 'runs leftwards too')
  assert.deepEqual([0, 0.8, 0.9, 1, -1].map((x) => Math.round(glowNear(x) * 100) / 100), [0, 0, 0.5, 1, 1])
})
