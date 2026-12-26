import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parsePack } from './pack.ts'

test('a full pack: values, fragments, continuations, answers', () => {
  const { questions, errors } = parsePack(`V: 200
The first fragment, spoken first. / The second fragment, which
ends the power window. / The giveaway.
A: The answer

This one has no value and two fragments. / Second fragment.
A: Another answer
`)
  assert.deepEqual(errors, [])
  assert.equal(questions.length, 2)
  assert.equal(questions[0].value, 200)
  assert.deepEqual(questions[0].fragments, [
    'The first fragment, spoken first.',
    'The second fragment, which ends the power window.',
    'The giveaway.',
  ])
  assert.equal(questions[0].answer, 'The answer')
  assert.equal(questions[1].value, undefined)
  assert.deepEqual(questions[1].fragments, [
    'This one has no value and two fragments.',
    'Second fragment.',
  ])
})

test('a question without an A: line is skipped and the error names the line', () => {
  const { questions, errors } = parsePack(`No answer here. / Still none.

Good question.
A: Yes
`)
  assert.equal(questions.length, 1)
  assert.equal(questions[0].answer, 'Yes')
  assert.equal(errors.length, 1)
  assert.match(errors[0], /line 1/)
})

test('an I: line attaches an image; a path leaving the pack directory is refused', () => {
  const { questions, errors } = parsePack(`What is this?
I: images/tower.jpg
A: Eiffel Tower

What is this?
I: ../secret.png
A: Nothing
`)
  assert.equal(questions[0].image, 'images/tower.jpg')
  assert.equal(questions[1].image, undefined)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /line 6/)
})

test('a bad V: line is named and does not kill the question', () => {
  const { questions, errors } = parsePack(`V: lots
Real question.
A: Real answer
`)
  assert.equal(questions.length, 1)
  assert.equal(questions[0].value, undefined)
  assert.match(errors[0], /line 1/)
})

test('an empty pack parses to nothing, no errors', () => {
  assert.deepEqual(parsePack('\n\n'), { questions: [], errors: [] })
})

test('an A: line split on " | " carries every variant, first one is the display answer', () => {
  const { questions, errors } = parsePack(`Question one.
A: Vermont | VT | the Green Mountain State
`)
  assert.deepEqual(errors, [])
  assert.equal(questions[0].answer, 'Vermont')
  assert.deepEqual(questions[0].answers, ['Vermont', 'VT', 'the Green Mountain State'])
})

test('a plain A: line is one variant — existing packs parse unchanged', () => {
  const { questions, errors } = parsePack(`Question one.
A: gold
`)
  assert.deepEqual(errors, [])
  assert.equal(questions[0].answer, 'gold')
  assert.deepEqual(questions[0].answers, ['gold'])
})

test('K: shown marks a question shown; K: read is the default', () => {
  const { questions, errors } = parsePack(`K: shown
Shown question.
A: yes

K: read
Read question.
A: yes
`)
  assert.deepEqual(errors, [])
  assert.equal(questions[0].kind, 'shown')
  assert.equal(questions[1].kind, undefined)
})

test('a C: line makes a choice question and records the right index', () => {
  const { questions, errors } = parsePack(`V: 200
C: Mars | Venus | Saturn | Jupiter
Which planet has the most moons?
A: saturn
`)
  assert.deepEqual(errors, [])
  assert.equal(questions[0].kind, 'choice')
  assert.deepEqual(questions[0].choices, ['Mars', 'Venus', 'Saturn', 'Jupiter'])
  assert.equal(questions[0].correct, 2)
  assert.equal(questions[0].value, 200)
})

test('bad choice questions are skipped with a reason', () => {
  const { questions, errors } = parsePack(`C: Mars | Venus
Q one.
A: Pluto

C: Only
Q two.
A: Only

C: a | b | c | d | e | f | g
Q three.
A: a

K: shown
C: a | b
Q four.
A: a

K: choice
Q five.
A: a
`)
  assert.equal(questions.length, 0)
  assert.equal(errors.length, 5)
  assert.match(errors[0], /must equal one of the C: choices/)
  assert.match(errors[1], /2 to 6/)
  assert.match(errors[2], /2 to 6/)
  assert.match(errors[3], /K: shown/)
  assert.match(errors[4], /K: must be read, shown, closest, landslide, order, name, link, pin or reveal/)
})

test('S: lines are one performed script, kept beside the fragments', () => {
  const { questions, errors } = parsePack(`Plain one. / Plain two.
S: [curious] Plain ONE...
S: and get this — plain twooo!
A: x`)
  assert.deepEqual(errors, [])
  assert.deepEqual(questions[0].fragments, ['Plain one.', 'Plain two.'])
  assert.equal(questions[0].script, '[curious] Plain ONE... and get this — plain twooo!')
})

test('K: closest takes a numeric A:, commas allowed, and an optional unit', () => {
  const { questions, errors } = parsePack(`V: 200
K: closest
U: steps
How many steps are in the Eiffel Tower?
A: 1,665

K: closest
In what year did the Berlin Wall fall?
A: 1989
`)
  assert.deepEqual(errors, [])
  assert.equal(questions[0].kind, 'closest')
  assert.equal(questions[0].truth, 1665)
  assert.equal(questions[0].unit, 'steps')
  assert.equal(questions[0].answer, '1,665', 'the display answer keeps the pack spelling')
  assert.equal(questions[1].truth, 1989)
  assert.equal(questions[1].unit, undefined)
  assert.equal(questions[1].plain, true, 'a year written without a comma keeps none')
  assert.equal(questions[0].plain, undefined)
})

test('a closest question refuses a non-numeric A:, a C: line, and a U: line needs K: closest', () => {
  const { questions, errors } = parsePack(`K: closest
Q one.
A: about a thousand

K: closest
C: 1 | 2
Q two.
A: 1

K: closest
Q three.
A: -4

K: closest
Q 3b.
A: 1e3

U: metres
Q four.
A: 4
`)
  assert.equal(questions.length, 0)
  assert.equal(errors.length, 5)
  assert.match(errors[0], /must be a number/)
  assert.match(errors[1], /no C: line/)
  assert.match(errors[2], /must be a number/)
  assert.match(errors[3], /must be a number/)
  assert.match(errors[4], /U: line belongs to a K: closest/)
})

test('K: reveal needs an I: picture and takes no C: line', () => {
  const { questions, errors } = parsePack(`V: 200
K: reveal
I: images/camel.svg
What animal is this?
A: a camel | camel

K: reveal
What animal is this?
A: a camel

K: reveal
I: images/camel.svg
C: camel | horse
What animal is this?
A: camel
`)
  assert.equal(questions.length, 1)
  assert.equal(questions[0].kind, 'reveal')
  assert.equal(questions[0].image, 'images/camel.svg')
  assert.equal(errors.length, 2)
  assert.match(errors[0], /a reveal question needs an I: line/)
  assert.match(errors[1], /no C: line/)
})

test('a landslide question is six to ten true or false lines and nothing else', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `${i % 2 ? 'F' : 'T'}: Statement ${i}`).join('\n')
  const { questions, errors } = parsePack(`K: landslide\n${lines(6)}`)
  assert.deepEqual(errors, [])
  assert.equal(questions[0].kind, 'landslide')
  assert.deepEqual(questions[0].statements!.slice(0, 2), [{ text: 'Statement 0', truth: true }, { text: 'Statement 1', truth: false }])
  for (const bad of [`K: landslide\n${lines(5)}`, `K: landslide\n${lines(11)}`, `K: landslide\nV: 200\n${lines(6)}`, `Q?\nT: x\nA: y`]) {
    assert.equal(parsePack(bad).errors.length, 1, bad)
    assert.equal(parsePack(bad).questions.length, 0, bad)
  }
})

test('K: order parses prompt and four O: items and refuses wrong counts, ties, or bad lines', () => {
  const { questions, errors } = parsePack(`V: 200
K: order
Oldest first
O: Nintendo = 1889
O: Betty White = 1922
O: Sliced bread = 1928
O: Chocolate chip cookies = 1938
`)
  assert.deepEqual(errors, [])
  assert.equal(questions.length, 1)
  assert.equal(questions[0].kind, 'order')
  assert.equal(questions[0].value, 200)
  assert.deepEqual(questions[0].fragments, ['Oldest first'])
  assert.equal(questions[0].orderItems?.length, 4)
  assert.deepEqual(questions[0].orderItems?.[0], { text: 'Nintendo', fact: '1889' })

  for (const bad of [
    `K: order\nOldest first\nO: A = 1\nO: B = 2\nO: C = 3`,
    `K: order\nOldest first\nO: A = 1\nO: B = 2\nO: C = 3\nO: D = 4\nO: E = 5`,
    `K: order\nO: A = 1\nO: B = 2\nO: C = 3\nO: D = 4`,
    `K: order\nOldest first\nO: A = 1920\nO: B = about 1920\nO: C = 1930\nO: D = 1940`,
    `K: order\nOldest first\nO: A = 1\nO: B = 2\nO: C = 3\nO: D`,
    `K: order\nOldest first\nO: A = 1\nO: B = 2\nO: C = 3\nO: D = 4\nA: A`,
    `Oldest first\nO: A = 1\nA: A`,
  ]) {
    const res = parsePack(bad)
    assert.equal(res.questions.length, 0, bad)
    assert.ok(res.errors.length >= 1, bad)
  }

  const starter = parsePack(readFileSync('packs/order.txt', 'utf8'))
  assert.deepEqual(starter.errors, [])
  assert.equal(starter.questions.length, 12)
  assert.ok(starter.questions.every((q) => q.kind === 'order' && q.orderItems?.length === 4))
})

test('a name question needs a prompt and at least two distinct A: items with optional aliases', () => {
  const { questions, errors } = parsePack(`V: 200\nK: name\nName a state.\nA: California | Cali\nA: Texas\n`)
  assert.deepEqual(errors, [])
  assert.equal(questions[0].kind, 'name')
  assert.equal(questions[0].value, 200)
  assert.deepEqual(questions[0].items, [
    { name: 'California', aliases: ['Cali'] },
    { name: 'Texas', aliases: [] },
  ])
  for (const bad of [
    `K: name\nName one.\nA: Only`,
    `K: name\nA: One\nA: Two`,
    `K: name\nDup.\nA: Texas\nA: texas`,
    `K: name\nClash.\nA: DR Congo | Congo\nA: Congo`,
    `K: name\nU: m\nDup.\nA: One\nA: Two`,
  ]) {
    assert.equal(parsePack(bad).errors.length, 1, bad)
    assert.equal(parsePack(bad).questions.length, 0, bad)
  }
})

test('K: link takes five cards on one line and an A: line', () => {
  const { questions, errors } = parsePack(`V: 200
K: link
Crow | Eagles | Swift | Queen | Prince
A: Music acts | musicians | singers
`)
  assert.deepEqual(errors, [])
  assert.equal(questions.length, 1)
  assert.equal(questions[0].kind, 'link')
  assert.deepEqual(questions[0].cards, ['Crow', 'Eagles', 'Swift', 'Queen', 'Prince'])
  assert.equal(questions[0].answer, 'Music acts')
  assert.deepEqual(questions[0].answers, ['Music acts', 'musicians', 'singers'])

  for (const bad of [
    'K: link\nCrow | Eagles | Swift | Queen\nA: Music acts\n',
    'K: link\nCrow | Eagles | Swift | Queen | Prince\n',
    'K: link\nU: pts\nCrow | Eagles | Swift | Queen | Prince\nA: Music acts\n',
  ]) {
    assert.equal(parsePack(bad).errors.length, 1, bad)
    assert.equal(parsePack(bad).questions.length, 0, bad)
  }
})

test('parsePack parses K: pin questions, accepts skyline/landmark images with or without text, validates coordinates, and checks packs/pin.txt', () => {
  const { questions, errors } = parsePack(`V: 200
K: pin
Where is Timbuktu?
A: 16.7666, -3.0026 | Timbuktu, Mali

V: 200
K: pin
I: images/eiffel-tower.jpg
Where is this landmark?
A: 48.8584, 2.2945 | Eiffel Tower, Paris

V: 200
K: pin
I: images/eiffel-tower.jpg
A: 48.8584, 2.2945 | Eiffel Tower, Paris
`)
  assert.deepEqual(errors, [])
  assert.equal(questions.length, 3)
  assert.equal(questions[0].kind, 'pin')
  assert.equal(questions[0].value, 200)
  assert.equal(questions[0].answer, 'Timbuktu, Mali')
  assert.ok(typeof questions[0].truth === 'number' && questions[0].truth >= 1)
  assert.equal(questions[1].kind, 'pin')
  assert.equal(questions[1].image, 'images/eiffel-tower.jpg')
  assert.deepEqual(questions[1].fragments, ['Where is this landmark?'])
  assert.equal(questions[2].kind, 'pin')
  assert.equal(questions[2].image, 'images/eiffel-tower.jpg')
  assert.deepEqual(questions[2].fragments, [])
  assert.equal(questions[2].answer, 'Eiffel Tower, Paris')

  for (const bad of [
    `K: pin\nA: 16.7, -3.0 | Timbuktu`,
    `K: pin\nWhere is Timbuktu?\nA: Timbuktu, Mali`,
    `K: pin\nWhere is Timbuktu?\nA: 95.0, -3.0 | Timbuktu`,
    `K: pin\nWhere is Timbuktu?\nA: 16.7, 190.0 | Timbuktu`,
    `K: pin\nWhere is Timbuktu?\nA: 16.7, -3.0`,
    `K: pin\nWhere is Timbuktu?\nC: A | B\nA: 16.7, -3.0 | Timbuktu`,
    `K: pin\nWhere is Timbuktu?\nU: km\nA: 16.7, -3.0 | Timbuktu`,
  ]) {
    const res = parsePack(bad)
    assert.equal(res.questions.length, 0, bad)
    assert.ok(res.errors.length >= 1, bad)
  }

  const starter = parsePack(readFileSync('packs/pin.txt', 'utf8'))
  assert.deepEqual(starter.errors, [])
  assert.equal(starter.questions.length, 12)
  assert.ok(starter.questions.every((q) => q.kind === 'pin' && typeof q.truth === 'number' && q.answer.length > 0))
})
