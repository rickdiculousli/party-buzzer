import { colorForPlayer } from './ui.ts'
import { eligibleForDuel } from '../shared/go.ts'
import { Votes } from './Votes.tsx'
import type { ClientMsg, State } from '../shared/protocol.ts'

export function PlayerDuel({ state, playerId }: { state: State; playerId: string | null }) {
  const seated = state.duel?.seated
  if (!seated?.includes(playerId ?? '')) return null
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const who = (id: string) => state.duel!.missed.includes(id)
    ? <span class="is-out">{nameOf(id)}</span>
    : <span style={{ color: colorForPlayer(state, id) }}>{nameOf(id)}</span>
  return (
    <div class="player__duel fx-tada" data-review-id="phone:duel">
      <p class="eyebrow">Duel</p>
      <p class="player__faceoff">
        {who(seated[0])} <span class="muted">vs</span> {who(seated[1])}
      </p>
      <p class="muted">You’re one of them</p>
    </div>
  )
}

export function Nominate({
  state,
  playerId,
  send,
}: {
  state: State
  playerId: string | null
  send: (m: ClientMsg) => void
}) {
  const duel = state.duel!
  const entry = state.duelRules.find((r) => r.id === duel.rule)?.entry ?? 'none'
  const votes = entry === 'vote' || entry === 'both'
  const volunteers = entry === 'volunteer' || entry === 'both'
  const mine = duel.pool.find((e) => e.playerId === playerId)
  const myVoteFor = duel.pool.find((e) => e.votes.includes(playerId ?? ''))?.playerId
  const inCount = duel.pool.filter((e) => e.in).length
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const myTeam = state.players.find((p) => p.id === playerId)?.teamId
  const canNominate = state.grouping !== 'teams' || !!myTeam
  const nominees = eligibleForDuel(state).filter(
    (p) => p.id !== playerId && (state.grouping !== 'teams' || p.teamId === myTeam),
  )

  const said = [
    volunteers && (mine?.in ? `You’re in · ${inCount} in${inCount > 2 ? ', someone has to back off' : ''}` : `Tap I’m in${inCount ? ` · ${inCount} in` : ''}`),
    votes && (!canNominate
      ? 'You are not on a team yet · ask the host to put you on one'
      : myVoteFor
        ? `You voted ${nameOf(myVoteFor)} · tap again to take it back`
        : entry === 'both' ? 'or vote: who plays the duel?' : 'Vote: who plays the duel?'),
    entry === 'none' && 'The host is picking',
  ].filter(Boolean).join(' · ')

  return (
    <div class="plunger player__nominate" data-review-id="phone:nominate" data-mood="waiting">
      <span class="plunger__plate">
        <span class="plunger__why" style={{ '--len': Math.max(24, said.length) }}>{said}</span>
      </span>
      <div class="player__nominees">
        {volunteers && (
          <button
            class={mine?.in ? 'btn btn--primary player__in' : 'btn player__in'}
            onPointerDown={() => send({ t: 'act', act: mine?.in ? 'duelBackOff' : 'duelVolunteer' })}
          >
            {mine?.in ? 'Back off' : 'I’m in'}
          </button>
        )}
        {votes && canNominate && nominees.map((p) => (
          <button
            key={p.id}
            class={myVoteFor === p.id ? 'btn nom-btn is-mine fx-nudge' : 'btn nom-btn'}
            style={{ '--id': colorForPlayer(state, p.id) }}
            onPointerDown={() => send({ t: 'act', act: 'duelVote', data: p.id })}
          >
            <span class="nom-btn__name">{p.name}</span>
            <Votes voters={duel.pool.find((e) => e.playerId === p.id)?.votes ?? []} />
          </button>
        ))}
      </div>
    </div>
  )
}
