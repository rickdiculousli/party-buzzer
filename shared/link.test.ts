import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { linkPay, linkPays, linkTimes, matchLink, openLink, recordLinkLock, redactLink, settleLinkFacts, turnLink } from './link.ts'
import { revealTimes } from './choreography.ts'
import { parsePack } from './pack.ts'
import { newState } from '../server/state.ts'

test('linkPay scales 2.5x, 2x, 1.5x, 1x across cards 2 to 5', () => {
  assert.equal(linkPay(200, 2), 500)
  assert.equal(linkPay(200, 3), 400)
  assert.equal(linkPay(200, 4), 300)
  assert.equal(linkPay(200, 5), 200)
  assert.equal(linkPay(100, 2), 250)
  assert.equal(linkPay(100, 3), 200)
  assert.equal(linkPay(100, 4), 150)
  assert.equal(linkPay(100, 5), 100)
})

test('typed matcher rejects substring hedging, handles plurals, punctuation, spaces, and typos', () => {
  assert.equal(matchLink('candy or space', ['candy', 'sweets']), false)
  assert.equal(matchLink('board game', ['board games', 'games', 'Hasbro']), true)
  assert.equal(matchLink('Board-Games!', ['board games', 'games', 'Hasbro']), true)
  assert.equal(matchLink('boardgame', ['board games', 'games', 'Hasbro']), true)
  assert.equal(matchLink('musician', ['music acts', 'musicians', 'singers', 'bands', 'artists']), true)
  assert.equal(matchLink('musican', ['music acts', 'musicians', 'singers', 'bands', 'artists']), true)
  assert.equal(matchLink('baord games', ['board games', 'games', 'Hasbro']), true)
  assert.equal(matchLink('candies', ['candy', 'sweets']), true)
  assert.equal(matchLink('bus', ['buses']), true)
  assert.equal(matchLink('lens', ['lenses']), true)
  assert.equal(matchLink('gas', ['gases']), true)
  assert.equal(matchLink('horse', ['horses']), true)
  assert.equal(matchLink('1980s', ['1990s', '1990s movies']), false)
  assert.equal(matchLink('1980s movies', ['1990s', '1990s movies']), false)
  assert.equal(matchLink('1990s moveis', ['1990s', '1990s movies']), true)
  assert.equal(matchLink('baseball teams', ['basketball teams']), false)
  assert.equal(matchLink('baskteball teams', ['basketball teams']), true)
  assert.equal(matchLink('the musicians', ['music acts', 'musicians']), true)
  assert.equal(matchLink('birds', ['music acts', 'musicians', 'singers', 'bands', 'artists']), false)
  assert.equal(matchLink('car', ['cat']), false)
  assert.equal(matchLink('   ', ['candy']), false)
})

test('price on each side of a card turn uses the cards currently shown', () => {
  const s = newState()
  s.round.kind = 'link'
  s.round.value = 200
  s.round.link = openLink(['Crow', 'Eagles'], 1000, 13000)

  Object.assign(s.round, recordLinkLock(s.round, 'ada', 'musicians', 12999))
  s.round.link = turnLink(s.round.link!, ['Crow', 'Eagles', 'Swift'], 13000, 20000)
  Object.assign(s.round, recordLinkLock(s.round, 'bo', 'musicians', 13001))
  s.round.link = turnLink(s.round.link!, ['Crow', 'Eagles', 'Swift', 'Queen'], 20000, 27000)
  Object.assign(s.round, recordLinkLock(s.round, 'cy', 'birds', 20005))

  const paid = linkPays(s.round.link!, 200, ['music acts', 'musicians'])
  assert.deepEqual(paid, { ada: 500, bo: 400 })
})

test('redactLink hides typed text from board and other phones before reveal', () => {
  const s = newState()
  s.round.link = openLink(['Crow', 'Eagles'], 1000, 13000)
  Object.assign(s.round, recordLinkLock(s.round, 'ada', 'music acts', 2000))
  Object.assign(s.round, recordLinkLock(s.round, 'bo', 'birds', 3000))

  const board = redactLink(s.round.link, false, 'board')!
  assert.equal(board.locks.ada.shown, 2)
  assert.equal(board.locks.ada.text, undefined)
  assert.equal(board.locks.bo.text, undefined)

  const ada = redactLink(s.round.link, false, 'ada')!
  assert.equal(ada.locks.ada.text, 'music acts')
  assert.equal(ada.locks.bo, undefined)

  const revealedBoard = redactLink(s.round.link, true, 'board')!
  assert.equal(revealedBoard.locks.ada.text, 'music acts')
  assert.equal(revealedBoard.locks.bo.text, 'birds')
})

test('linkTimes covers all-right reveals and revealTimes matches between board and redacted phones', () => {
  const allRight = linkTimes(6, 0)
  assert.ok(allRight.doneAt >= allRight.rightAt + 5 * allRight.stepMs + 480)

  const s = newState()
  s.round.kind = 'link'
  s.round.value = 200
  s.round.truth = 1
  s.round.link = openLink(['Crow', 'Eagles', 'Swift', 'Queen', 'Prince'], 1000)
  for (const [id, text] of [['a', 'musicians'], ['b', 'singers'], ['c', 'bands'], ['d', 'birds'], ['e', 'royalty']]) {
    Object.assign(s.round, recordLinkLock(s.round, id, text, 2000))
  }
  const accepted = ['Music acts', 'musicians', 'singers', 'bands']
  Object.assign(s.round, { paid: linkPays(s.round.link!, 200, accepted), ...settleLinkFacts(s.round.link!, accepted, 'Music acts') })

  const boardRound = { ...s.round, link: redactLink(s.round.link, true, 'board') }
  const phoneRound = { ...s.round, link: redactLink(s.round.link, true, 'd') }
  assert.deepEqual(revealTimes(phoneRound), revealTimes(boardRound))
})

test('starter pack packs/link.txt parses cleanly with 15 valid link sets', () => {
  const raw = readFileSync(join(process.cwd(), 'packs/link.txt'), 'utf8')
  const { questions, errors } = parsePack(raw)
  assert.deepEqual(errors, [])
  assert.equal(questions.length, 15)
  for (const q of questions) {
    assert.equal(q.kind, 'link')
    assert.equal(q.cards?.length, 5)
    assert.ok(q.answers.length >= 2, `expected synonyms for ${q.answer}`)
  }
})
