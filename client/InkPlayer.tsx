import { useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { INK_PEEK_ROWS } from '../shared/protocol.ts'
import type { InkInput, InkTeamName } from '../shared/protocol.ts'
import type { InkChoice } from '../shared/ink.ts'
import type { MinigamePlayerProps } from './minigames.tsx'
import { matchFrame } from './minigame-info.ts'
import { TEAM_LABEL, inkCues, lastMiss, nowLine, type InkCueFrame } from './ink.ts'
import { sidewaysClass, useSideways } from './useSideways.ts'
import { playerName } from './ui.ts'
import { PlayerBar } from './PlayerBar.tsx'
import { and, matchEyebrow, SideWords, TitleSheet } from './TitlePhone.tsx'
import { matchCardOf } from '../shared/wall.ts'
import { scoreKey } from '../shared/scoring.ts'
import { haptic } from './haptics.ts'
import { useAudio } from './audio/context.tsx'
import { HoldButton, InkCanvas, InkDefs, InkLobby, InkRowCell, InkScreen, LetterEntry, NowCard, Touchable, VotePips, VoteRow, useInkPad } from './InkParts.tsx'

const CHOICES: Record<InkChoice, string> = { ask: 'Ask', guess: 'Guess', redraw: 'Redraw hand' }

export function InkPlayer({ state, playerId, connected = true, frame, now, send, touches, audio: audioProp }: MinigamePlayerProps) {
  const ctxAudio = useAudio()
  const audio = audioProp ?? ctxAudio
  const session = state.minigame!
  const ink = matchFrame(frame, 'ink', 'player', session.matchId)
  const pad = useInkPad(ink)
  const seq = useRef(1)
  const [picked, setPicked] = useState<number[]>([])
  const stepAt = ink?.step.at ?? null
  useEffect(() => { if (stepAt !== 'offer') setPicked([]) }, [stepAt])
  const rotation = useSideways()
  const prevCue = useRef<InkCueFrame | null>(null)
  useEffect(() => {
    if (!ink || !playerId) return
    const next: InkCueFrame = { matchId: session.matchId, turn: ink.turn, row: ink.row, step: ink.step, miss: ink.miss, letters: 0, me: ink.me }
    for (const { cue, ...opts } of inkCues(prevCue.current, next, playerId)) audio.play(cue, opts)
    prevCue.current = next
  }, [ink, playerId, session.matchId, audio])
  const felt = useRef<{ miss: string; over: boolean } | null>(null)
  useEffect(() => {
    if (!ink) return
    const was = felt.current
    const miss = ink.miss ? `${ink.miss.team}:${ink.miss.row}` : ''
    felt.current = { miss, over: ink.step.at === 'over' }
    if (!was) return
    if (ink.miss && miss !== was.miss && ink.miss.team === ink.me.team) haptic('out')
    if (ink.step.at === 'over' && !was.over && ink.step.winner === ink.me.team) haptic('award')
  }, [ink?.miss?.team, ink?.miss?.row, stepAt])

  const nameOf = (id: string) => playerName(state, id)
  const bar = (extra?: ComponentChildren) => <PlayerBar state={state} playerId={playerId} connected={connected} score={extra ? undefined : state.scores[scoreKey(state, playerId ?? '')] ?? 0}>{extra}</PlayerBar>

  if (session.phase === 'ready') return <main class="ink-phone">{bar()}<InkLobby state={state} playerId={playerId} send={send} /></main>
  if (!ink || !pad) return <main class="ink-phone">{bar()}<p class="ink-phone__status">{frame?.role === 'spectator' ? 'Watching this game' : 'Starting…'}</p></main>

  const input = (value: { kind: string } & Record<string, unknown>) => send({
    t: 'minigameInput', matchId: session.matchId, seq: seq.current++,
    input: (value.kind === 'ink' ? value : { ...value, at: now() }) as InkInput,
  })
  const touch = (target: string, x: number, y: number) => send({ t: 'minigameTouch', matchId: session.matchId, target, x, y })
  const s = ink.step
  const ours = ink.me.team === ink.turn
  const writer = ink.me.role === 'writer'
  const other = TEAM_LABEL[ink.turn === 'sun' ? 'moon' : 'sun']
  const myVote = ink.votes.find((vote) => vote.player === playerId)?.choice ?? ''
  const vote = (choice: string) => input({ kind: 'vote', choice: myVote === choice ? '' : choice })
  const force = <div class="ink-vote__foot" data-overlap><HoldButton label="Hold 2 s: take the leading vote" disabled={!ink.votes.length} onHeld={() => input({ kind: 'force' })} /></div>
  const voteRow = (target: string, selected: boolean, onPress: () => void, counts: (choice: string) => boolean, children: ComponentChildren) =>
    <VoteRow key={target} state={state} self={playerId} target={target} touches={touches} onTouch={touch} selected={selected} onPress={onPress}
      pips={<VotePips state={state} votes={ink.votes} choice={counts} />}>{children}</VoteRow>

  const row = (team: InkTeamName, index: number, current = false) =>
    <InkRowCell state={state} frame={ink} row={pad[team][index]} team={team} index={index} touches={[]} current={current}
      class={`ink-phone__row ink-phone__row--${team}`} label={`${TEAM_LABEL[team]} ${index + 1}`} />
  const turnRow = row(ink.turn, ink.row, s.at === 'guess')
  const kept = ink.kept && <p class="ink-phone__kept">Prompt: <strong>{ink.kept}</strong></p>
  const canvas = (team: InkTeamName, index: number, done: boolean, apart?: ComponentChildren, stopped = false) => <section class={stopped ? 'ink-write is-stopped' : 'ink-write'}>
    <InkCanvas row={pad[team][index]} author={playerId ?? ''} processed={ink.inkOps} canUndo={ink.canUndo} send={(value) => input(value)} apart={apart}>
      <button class={done ? 'btn btn--primary ink-write__done' : 'btn ink-write__done'} disabled={!done} onClick={() => input({ kind: 'done' })}>Done</button>
    </InkCanvas>
  </section>

  const writerFocus = (): ComponentChildren => {
    if (s.at === 'choosing') {
      const picks = Object.entries(ink.picks).map(([team, index]) => ({
        player: ink.roster[team as InkTeamName].writer,
        choice: String(index),
      }))
      return <ol class="ink-words">
        {ink.wordCard.map((word, i) => (
          <li key={i}>
            <Touchable state={state} target={`word:${i}`} touches={touches} onTouch={touch} class="ink-word">
              <button
                class={ink.picks[ink.me.team] === i ? 'btn btn--major btn--primary' : 'btn btn--major'}
                onClick={() => input({ kind: 'pickWord', index: i })}
              >
                <span>{i + 1}. {word}</span>
                <VotePips state={state} votes={picks} choice={(choice) => choice === String(i)} />
              </button>
            </Touchable>
          </li>
        ))}
      </ol>
    }
    if (s.at === 'peekWrite' && ink.roster[s.team].writer === playerId) {
      return canvas(s.team, s.row, pad[s.team][s.row].strokes.length > s.from)
    }
    if (s.at === 'peekWrite') return row(s.team, s.row)
    if (s.at === 'clue' && !ours) return turnRow
    if (s.at === 'guess') return turnRow
    if (!ours || s.at === 'over') return null
    if (s.at === 'keep') {
      return <div class="ink-offer">
        {ink.offered.map((card) => <button key={card.id} class="btn btn--major ink-card" onClick={() => input({ kind: 'keep', prompt: card.id })}>{card.text}</button>)}
      </div>
    }
    if (s.at === 'clue') {
      return <>
        {kept}
        {canvas(ink.turn, ink.row, s.stopped, <button class="btn ink-write__end" onClick={() => input({ kind: 'endClue' })}>End clue: answer complete</button>, s.stopped)}
      </>
    }
    return null
  }

  const guesserFocus = (): ComponentChildren => {
    if (s.at === 'choosing') return null
    if (s.at === 'peekWrite') return row(s.team, s.row)
    if (s.at === 'clue' && !ours) return turnRow
    if (s.at === 'guess' && !ours) return turnRow
    if (!ours || s.at === 'over') return null
    if (s.at === 'choose') {
      const notes: Record<InkChoice, string> = {
        ask: `${nameOf(ink.roster[ink.turn].writer)} writes a clue`,
        guess: 'Spell the secret word',
        redraw: 'Once a match: new prompts',
      }
      return <div class="ink-vote">
        {s.options.map((choice) =>
          voteRow(`vote:${choice}`, myVote === choice, () => vote(choice), (c) => c === choice, <>
            <span class="ink-vote-row__title">{CHOICES[choice]}</span>
            <span class="ink-vote-row__note">{notes[choice]}</span>
          </>))}
        {force}
      </div>
    }
    if (s.at === 'offer') {
      return <div class="ink-vote">
        <section class="ink-hand">
          {ink.hand.map((card) => {
            const selected = picked.includes(card.id)
            return voteRow(`card:${card.id}`, selected, () => {
              const next = selected ? picked.filter((id) => id !== card.id) : [...picked, card.id].slice(-2)
              setPicked(next)
              if (next.length === 2) vote([...next].sort((a, b) => a - b).join(','))
              else if (myVote) input({ kind: 'vote', choice: '' })
            }, (c) => c.split(',').includes(String(card.id)), <span class="ink-vote-row__prompt">{card.text}</span>)
          })}
        </section>
        {force}
      </div>
    }
    if (s.at === 'keep') {
      return <div class="ink-offer">
        {ink.offered.map((card) => <div key={card.id} class="ink-card">{card.text}</div>)}
      </div>
    }
    if (s.at === 'clue') {
      return <>
        {kept}
        {turnRow}
        <button class="btn btn--major btn--no ink-stop" disabled={s.stopped} onClick={() => { haptic('press'); audio.play('phone-press'); input({ kind: 'stop' }) }}>{s.stopped ? 'Stopped' : 'Stop'}</button>
        <p class="ink-stop__why">The fewer letters on the pad, the less {other} learns.</p>
      </>
    }
    if (s.at === 'guess') {
      if (s.holder !== null && s.holder !== playerId) return turnRow
      return <>
        {turnRow}
        <LetterEntry placeholder={s.holder ? 'Next letter' : 'First letter'} onLetter={(value) => { haptic('pick'); input({ kind: 'letter', value }) }} />
      </>
    }
    if (s.at === 'peekPick') {
      return <div class="ink-vote">
        {s.targets.map((target) => {
          const [team, index] = target.split(':') as [InkTeamName, string]
          return voteRow(`row:${target}`, myVote === target, () => vote(target), (c) => c === target, row(team, Number(index)))
        })}
        {force}
      </div>
    }
    return turnRow
  }

  const focus = writer ? writerFocus() : guesserFocus()
  const line = nowLine(ink, playerId ?? '', nameOf)
  const miss = lastMiss(pad, ink)
  const role = <span class={`chip ink-team-chip ink-team-chip--${ink.me.team}`}>{TEAM_LABEL[ink.me.team]} · {writer ? 'Writer' : 'Guesser'}</span>
  const secret = writer && s.at !== 'over' && ink.secret && <span class="ink-phone__secret"><span class="ink-phone__secret-label">Secret word</span>{ink.secret}</span>
  const missed = miss && <span class="ink-phone__miss">
    {TEAM_LABEL[miss.team]} missed with <span class="ink-now__word">{miss.letters.slice(0, -1).join('')}<span class="is-wrong">{miss.letters.at(-1)}</span></span>.
  </span>
  const writing =
    (writer && ours && s.at === 'clue') ||
    (s.at === 'peekWrite' && ink.roster[s.team].writer === playerId)
  if (writing) {
    return <main class={`ink-phone ink-phone--${ink.me.team} ink-phone--write ${sidewaysClass(rotation)}`}>
      <InkDefs />
      {bar(secret)}
      <NowCard mine={line.mine} text={line.text}>
        {role}
        {missed && <p class="ink-now__miss">{missed}</p>}
      </NowCard>
      {focus}
    </main>
  }
  const card = matchCardOf(state)
  const team = ink.roster[ink.me.team]
  const mates = [team.writer, ...team.guessers].filter((id) => id !== playerId).map(nameOf)
  const winner = s.at === 'over' ? s.winner : null

  return <main class={`ink-phone ink-phone--${ink.me.team}`}>
    <InkDefs />
    {bar()}
    <TitleSheet
      eyebrow={matchEyebrow(card)}
      title={card?.title ?? 'Phantom Ink'}
      line={s.at === 'over' ? undefined : <span key={line.text} class={line.mine ? 'ink-phone__now is-mine fx-rise' : 'ink-phone__now fx-rise'}>{missed}{missed && ' '}{line.text}</span>}
      stakes={s.at === 'over' ? undefined : session.stakes ?? card?.stakes}
      side={<SideWords name={TEAM_LABEL[ink.me.team]} color={`var(--team-${ink.me.team})`} role={writer ? 'writer' : 'guesser'} mates={and(mates)} />}
    />
    {secret}

    {s.at === 'over' && <section class={winner === ink.me.team ? 'ink-result is-won fx-rise' : 'ink-result fx-rise'}>
      <p class={winner ? `ink-result__call ink-result__call--${winner}` : 'ink-result__call is-none'}>
        {winner ? (winner === ink.me.team ? 'Your team wins' : `${TEAM_LABEL[winner]} wins`) : 'No winner'}
      </p>
      {ink.secret && <p class="ink-result__word">{ink.secret}</p>}
    </section>}
    {focus}

    {!(s.at === 'peekPick' && ours && !writer) && <section class="ink-phone__pad" aria-label="Pad">
      {(['sun', 'moon'] as const).map((team) => <div key={team} class={`ink-phone__side ink-phone__side--${team}`}>
        <span class="ink-team-name">{TEAM_LABEL[team]}</span>
        <InkScreen state={state} frame={ink} pad={pad} touches={[]} peekRows={INK_PEEK_ROWS} team={team} />
      </div>)}
    </section>}

    <footer class="ink-phone__more">
      {!writer && !(ours && s.at === 'offer') && ink.hand.length > 0 && <details>
        <summary>Your prompts ({ink.hand.length})</summary>
        <ul>{ink.hand.map((card) => <li key={card.id}>{card.text}</li>)}</ul>
      </details>}
      {ink.asked.length > 0 && <details>
        <summary>Asked ({ink.asked.length})</summary>
        <ul>{ink.asked.map((text, i) => <li key={i}>{text}</li>)}</ul>
      </details>}
    </footer>
  </main>
}
