import test from 'node:test'
import assert from 'node:assert/strict'
import {
  countRight,
  decodeOrder,
  emptyStamps,
  encodeOrder,
  isValidOrder,
  numericFactKey,
  ORDER_MS,
  orderFactTie,
  orderPayFor,
  orderPays,
  orderRevealSteps,
  orderRevealTimes,
  prepareOrder,
  shuffleOrder,
  tapOrder,
} from './order.ts'

test('encodeOrder and decodeOrder round-trip full and partial stamps', () => {
  for (const stamps of [
    [1, 2, 3, 4],
    [4, 3, 2, 1],
    [2, 0, 1, 0],
    [0, 0, 0, 1],
    [3, 1, 0, 2],
  ] as const) {
    const code = encodeOrder(stamps)
    assert.equal(isValidOrder(code), true)
    assert.deepEqual(decodeOrder(code), [...stamps])
  }
  assert.equal(isValidOrder(0), false)
  assert.equal(isValidOrder(-1), false)
  assert.equal(isValidOrder(625), false)
  assert.equal(isValidOrder(encodeOrder([1, 1, 0, 0])), false)
})

test('tapOrder stamps next number, unstamps without shifting others, and fills lowest gap', () => {
  let s = emptyStamps()
  s = tapOrder(s, 2)
  assert.deepEqual(s, [0, 0, 1, 0])
  s = tapOrder(s, 0)
  assert.deepEqual(s, [2, 0, 1, 0])
  s = tapOrder(s, 3)
  assert.deepEqual(s, [2, 0, 1, 3])
  s = tapOrder(s, 0)
  assert.deepEqual(s, [0, 0, 1, 3])
  s = tapOrder(s, 1)
  assert.deepEqual(s, [0, 2, 1, 3])
  s = tapOrder(s, 0)
  assert.deepEqual(s, [4, 2, 1, 3])
  s = tapOrder(s, 2)
  assert.deepEqual(s, [4, 2, 0, 3])
  s = tapOrder(s, 3)
  assert.deepEqual(s, [4, 2, 0, 0])
  s = tapOrder(s, 2)
  assert.deepEqual(s, [4, 2, 1, 0])
  s = tapOrder(s, 3)
  assert.deepEqual(s, [4, 2, 1, 3])
})

test('shuffleOrder reaches all 23 non-identity orders without bias across 1000 seeds', () => {
  const seen = new Set<string>()
  const firstCounts = [0, 0, 0, 0]
  for (let i = 0; i < 1000; i++) {
    const perm = shuffleOrder(`seed-${i}`)
    assert.deepEqual([...perm].sort(), [0, 1, 2, 3])
    assert.notDeepEqual(perm, [0, 1, 2, 3])
    seen.add(perm.join(','))
    firstCounts[perm[0]!]! += 1
  }
  assert.equal(seen.size, 23)
  assert.ok(seen.has('3,2,1,0'))
  for (const count of firstCounts) {
    assert.ok(count >= 180 && count <= 320, `unexpected first-card distribution: ${firstCounts.join(', ')}`)
  }
})

test('prepareOrder produces consistent shuffled items, facts, and truth encoding', () => {
  const items = [
    { text: 'Nintendo', fact: '1889' },
    { text: 'Betty White', fact: '1922' },
    { text: 'Sliced bread', fact: '1928' },
    { text: 'Chocolate chip cookies', fact: '1938' },
  ]
  const prep = prepareOrder(items, 'q-42')
  const truth = decodeOrder(prep.truth)!
  assert.notDeepEqual(truth, [1, 2, 3, 4])
  for (let i = 0; i < 4; i++) {
    const trueIdx = truth[i]! - 1
    assert.equal(prep.items[i], items[trueIdx]!.text)
    assert.equal(prep.facts[i], items[trueIdx]!.fact)
  }
})

test('orderPays pays quarter value per right place and double value for all four, including part-finished orders', () => {
  const truth = encodeOrder([3, 1, 4, 2])
  assert.equal(orderPayFor(0, 200), 0)
  assert.equal(orderPayFor(1, 200), 50)
  assert.equal(orderPayFor(2, 200), 100)
  assert.equal(orderPayFor(3, 200), 150)
  assert.equal(orderPayFor(4, 200), 400)

  const paid = orderPays(
    {
      perfect: encodeOrder([3, 1, 4, 2]),
      twoRight: encodeOrder([3, 1, 2, 4]),
      oneRight: encodeOrder([3, 2, 1, 4]),
      noneRight: encodeOrder([1, 2, 3, 4]),
      partialThree: encodeOrder([3, 1, 4, 0]),
      partialOne: encodeOrder([0, 1, 0, 0]),
    },
    truth,
    200,
  )
  assert.deepEqual(paid, {
    perfect: 400,
    twoRight: 100,
    oneRight: 50,
    partialThree: 150,
    partialOne: 50,
  })
  assert.equal(countRight(encodeOrder([3, 1, 4, 0]), truth), 3)
})

test('orderRevealSteps with a perfect player turns most-right first and last two together', () => {
  const truth = encodeOrder([3, 1, 4, 2])
  const steps = orderRevealSteps(truth, {
    dee: encodeOrder([3, 1, 4, 2]),
    jo: encodeOrder([3, 1, 4, 2]),
    ada: encodeOrder([4, 2, 3, 1]),
    bo: encodeOrder([1, 2, 4, 3]),
    cy: encodeOrder([3, 2, 4, 1]),
  })
  assert.deepEqual(steps, [[3], [2], [0, 1]])
})

test('orderRevealSteps with nobody perfect starts with most-missed and turns rest at once when last perfect falls', () => {
  const truth = encodeOrder([2, 1, 4, 3])
  const fallFirst = orderRevealSteps(truth, {
    ada: encodeOrder([1, 2, 4, 3]),
    bo: encodeOrder([1, 2, 4, 3]),
  })
  assert.equal(fallFirst.length, 2)
  assert.equal(fallFirst[0]!.length, 1)
  assert.deepEqual(fallFirst[1], [...fallFirst[1]!].sort(), 'the rest turn up the row')
  assert.equal(fallFirst[1]!.length, 3)

  const fallSecond = orderRevealSteps(truth, {
    ada: encodeOrder([2, 1, 3, 4]),
    bo: encodeOrder([1, 2, 4, 3]),
    cy: encodeOrder([1, 3, 4, 2]),
  })
  assert.equal(fallSecond[0]![0], 0)
  assert.equal(fallSecond.length, 3)
  assert.equal(fallSecond[2]!.length, 2)

  assert.deepEqual(orderRevealSteps(truth, {}), [[0, 1, 2, 3]])
})

test('orderRevealTimes schedules monotonically increasing beats and lightAt before doneAt', () => {
  const t = orderRevealTimes([[3], [2], [0, 1]])
  assert.equal(t.turnAt.length, 3)
  assert.ok(t.turnAt[0]! < t.turnAt[1]!)
  assert.ok(t.turnAt[1]! < t.turnAt[2]!)
  assert.ok(t.cardAt[0] < t.cardAt[1])
  assert.ok(t.cardAt[1] < t.lightAt)
  assert.ok(t.lightAt < t.doneAt)
  const rest = orderRevealTimes([[0], [1, 2, 3]])
  assert.equal(rest.cardAt[2] - rest.cardAt[1], ORDER_MS.restGap, 'three left turn a beat apart')
})

test('orderFactTie refuses equal numeric facts and accepts distinct values or different units', () => {
  assert.deepEqual(numericFactKey('about 1450'), { value: 1450, unit: '' })
  assert.deepEqual(numericFactKey('around 1450'), { value: 1450, unit: '' })
  assert.deepEqual(numericFactKey('$5 million'), { value: 5_000_000, unit: '$' })
  assert.deepEqual(numericFactKey('$5m'), { value: 5_000_000, unit: '$' })
  assert.deepEqual(numericFactKey('$5k'), { value: 5_000, unit: '$' })
  assert.deepEqual(numericFactKey('$5b'), { value: 5_000_000_000, unit: '$' })
  assert.deepEqual(numericFactKey('5 m'), { value: 5, unit: 'm' })
  assert.deepEqual(numericFactKey('$5,000,000'), { value: 5_000_000, unit: '$' })
  assert.deepEqual(numericFactKey('£5 million'), { value: 5_000_000, unit: '£' })
  assert.deepEqual(numericFactKey('500 BC'), { value: -500, unit: '' })
  assert.deepEqual(numericFactKey('1.5 million'), { value: 1_500_000, unit: '' })
  assert.deepEqual(numericFactKey('51.5° N'), { value: 51.5, unit: '° n' })
  assert.deepEqual(numericFactKey('50%'), { value: 50, unit: '%' })
  assert.deepEqual(numericFactKey('100 cents'), { value: 100, unit: 'cents' })
  assert.ok(orderFactTie([
    { text: 'A', fact: '$5m' },
    { text: 'B', fact: '$5 million' },
    { text: 'C', fact: '$8 million' },
    { text: 'D', fact: '$12 million' },
  ]))
  assert.ok(orderFactTie([
    { text: 'A', fact: '$5 million' },
    { text: 'B', fact: '$5,000,000' },
    { text: 'C', fact: '$8 million' },
    { text: 'D', fact: '$12 million' },
  ]))
  assert.ok(orderFactTie([
    { text: 'A', fact: '1450' },
    { text: 'B', fact: 'around 1450' },
    { text: 'C', fact: '1503' },
    { text: 'D', fact: '1600' },
  ]))
  assert.equal(orderFactTie([
    { text: 'A', fact: '$5 million' },
    { text: 'B', fact: '£5 million' },
    { text: 'C', fact: '€5 million' },
    { text: 'D', fact: '5 million' },
  ]), null)
  assert.ok(orderFactTie([
    { text: 'A', fact: '51.5° N' },
    { text: 'B', fact: 'about 51.50° N' },
    { text: 'C', fact: '40.7° N' },
    { text: 'D', fact: '34.1° N' },
  ]))
  assert.ok(orderFactTie([
    { text: 'A', fact: '1920' },
    { text: 'B', fact: 'about 1920' },
    { text: 'C', fact: '1930' },
    { text: 'D', fact: '1940' },
  ]))
  assert.ok(orderFactTie([
    { text: 'A', fact: '1,000 m' },
    { text: 'B', fact: '1000 m' },
    { text: 'C', fact: '2,000 m' },
    { text: 'D', fact: '3,000 m' },
  ]))
  assert.equal(orderFactTie([
    { text: 'A', fact: '500 BC' },
    { text: 'B', fact: '500 AD' },
    { text: 'C', fact: '1096' },
    { text: 'D', fact: 'about 1450' },
  ]), null)
})
