import { colorForPlayer } from './ui.ts'
import { eligibleForDuel } from '../shared/legality.ts'
import { Votes } from './Votes.tsx'
import { useChanged } from './Buzzer.tsx'
import type { ClientMsg, State } from '../shared/protocol.ts'

export function PlayerDuel({ state, playerId }: { state: State; playerId: string | null }) {
  const seated = state.duel?.seated
  if (!seated) return null
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const who = (id: string) => state.duel!.missed.includes(id)
    ? <span class="is-out">{nameOf(id)}</span>
    : <span style={{ color: colorForPlayer(state, id) }}>{nameOf(id)}</span>
  return (
    <p class="player__faceoff fx-tada" data-review-id="phone:duel">
      {who(seated[0])} <span class="muted">vs</span> {who(seated[1])}
    </p>
  )
}

const ruleOf = (state: State) => state.duelRules.find((r) => r.id === state.duel?.rule)
const entryOf = (state: State) => ruleOf(state)?.entry ?? 'none'

export const nominates = (state: State) => entryOf(state) !== 'none'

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
  const entry = entryOf(state)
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

  const draws = ruleOf(state)?.resolve === 'random'
  const over = inCount > 2 && !draws
  const half = over && !!mine?.in
  const line = [
    volunteers && (half
      ? 'Too many in'
      : over
        ? 'Too many in\u00a0· someone\u00a0has\u00a0to\u00a0back\u00a0off'
        : mine?.in
          ? entry !== 'both' && 'Who plays the duel?'
          : `Who plays the duel? Tap I’m in${entry === 'both' ? ' or vote' : ''}`),
    votes && (!canNominate
      ? 'You are not on a team yet · ask the host to put you on one'
      : myVoteFor
        ? `You voted ${nameOf(myVoteFor)}\u00a0· tap\u00a0again\u00a0to\u00a0take\u00a0it\u00a0back`
        : entry === 'vote' ? 'Vote: who plays the duel?' : mine?.in && 'or vote: who plays the duel?'),
  ].filter(Boolean).join(' · ')
  const said = line.charAt(0).toUpperCase() + line.slice(1)
  const count = inCount > 2 ? `${inCount}\u00a0in\u00a0· ${draws ? 'a\u00a0draw\u00a0picks\u00a02' : '2\u00a0seats'}` : inCount ? `${inCount}\u00a0in` : ''
  const arrives = useChanged(said)

  return (
    <div class="plunger player__nominate" data-review-id="phone:nominate" data-mood="waiting">
      <span class="plunger__plate">
        <span key={said} class={arrives ? 'plunger__why fx-rise' : 'plunger__why'} style={{ '--len': Math.max(24, said.length) }}>{said}</span>
      </span>
      <div class="player__nominees">
        {volunteers && (
          <button
            class={half ? 'btn player__in is-mine is-over fx-squash' : mine?.in ? 'btn player__in is-mine fx-nudge' : over ? 'btn player__in is-full' : 'btn player__in'}
            aria-pressed={!!mine?.in}
            onPointerDown={() => send({ t: 'act', act: mine?.in ? 'duelBackOff' : 'duelVolunteer' })}
          >
            <span>{mine?.in ? 'You’re in' : 'I’m in'}</span>
            <span key={over ? 'over' : 'count'} class={over ? 'player__in-count is-over fx-tada' : 'player__in-count'}>
              {mine?.in ? (inCount > 2 ? `${count}\u00a0· tap\u00a0to\u00a0back\u00a0off` : 'tap\u00a0to\u00a0back\u00a0off') : count || '\u00a0'}
            </span>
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
