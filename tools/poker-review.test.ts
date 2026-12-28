import test from 'node:test'
import assert from 'node:assert/strict'
import { MINIGAME_OPTIONS } from '../shared/protocol.ts'
import type { MinigameFrame } from '../shared/protocol.ts'
import { pokerMoment } from '../client/poker.ts'
import { makeReviewScenarios } from './review/fixtures.ts'

type Table = Extract<MinigameFrame, { id: 'poker' }>
const STACK = Number(MINIGAME_OPTIONS.poker.find((option) => option.key === 'stack')!.default)
const scenarios = makeReviewScenarios().filter((scenario) => scenario.boardFrame?.id === 'poker')
const states = scenarios.map((scenario) => ({ id: scenario.id, frames: [scenario.boardFrame as Table, ...scenario.phones.map((phone) => phone.frame as Table)] }))

test('every poker review state holds the six starting stacks, paid pots counted once', () => {
  assert.ok(states.length > 10)
  for (const { id, frames } of states) for (const frame of frames) {
    const paid = frame.phase === 'showdown' || frame.phase === 'muck'
    const chips = frame.seats.reduce((sum, seat) => sum + seat.stack + seat.bet, 0) + (paid ? 0 : frame.pots.reduce((a, b) => a + b, 0))
    assert.equal(chips, 6 * STACK, `${id} ${frame.role}`)
  }
})

test('no player holds two places across the poker review states', () => {
  const places = new Map<string, Set<number>>()
  const note = (player: string, place: number | null, id: string) => {
    if (place === null) return
    places.set(player, (places.get(player) ?? new Set()).add(place))
    assert.equal(places.get(player)!.size, 1, `${player} in ${id}`)
  }
  for (const { id, frames } of states) for (const frame of frames) {
    for (const seat of frame.seats) note(seat.player, seat.place, id)
    for (const entry of frame.feed) if (entry.kind === 'bust') note(entry.player!, entry.amount!, id)
    const moment = pokerMoment(frame, frame.serverTime)
    if (moment.at === 'bust') for (const player of moment.players) note(player, moment.place, id)
  }
  for (const scenario of scenarios) for (const phone of scenario.phones) {
    const frame = phone.frame as Extract<MinigameFrame, { id: 'poker'; role: 'player' }>
    note(phone.playerId, frame.place, scenario.id)
  }
})

test('poker review states with one hand number share its blinds', () => {
  const blinds = new Map<number, string>()
  for (const { id, frames } of states) {
    const frame = frames[0]
    const seen = blinds.get(frame.handNo) ?? `${frame.sb}/${frame.bb}`
    blinds.set(frame.handNo, seen)
    assert.equal(`${frame.sb}/${frame.bb}`, seen, `${id} hand ${frame.handNo}`)
  }
})
