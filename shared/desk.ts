import { isMinigameId, isPenalty, type HostRow, type MinigameId, type MinigamePhase, type QuestionKind, type State } from './protocol.ts'
import { momentOf, scoresOf, scoresStart, scoresStepAt, titleFor, wallOf, type Light, type Moment } from './wall.ts'
import { arrivalPresentation, autoStarts, introductionFor } from './arrival.ts'
import { eligibleForDuel, readyAsked, refuses } from './legality.ts'
import { ordinal, setlistSpent } from './recap.ts'
import { placed } from './scoring.ts'
import { stalled, willSeat, type Moves } from './go.ts'
import { answerers } from './answers.ts'
import { atSummit } from './landslide.ts'
import { nameCount } from './name.ts'
import { linkPay } from './link.ts'
import { formatNumber } from './closest.ts'

export type DeskClock = { until: number; label: string }

export type DeskBoard = {
  moment: Moment
  light: Light
  label: string
  sub: string
  match: { id: MinigameId; phase: MinigamePhase } | null
  clock: DeskClock | null
  headline: string | null
  heard: { name: string; transcript: string; hit: boolean } | null
  players: { connected: number; total: number }
  question: {
    read: string
    unread: string
    now: boolean
    answer: string
    onBoard: boolean
    position: string
    kind?: QuestionKind
    choices?: string[]
    correct?: number
  } | null
}

const MATCH_LABEL: Record<MinigamePhase, string> = { ready: 'Title card', countdown: 'Starting', playing: 'Playing', results: 'Results' }

function words(state: State, m: Moment): [string, string] {
  const r = state.round
  const pts = (n: number) => (n > 0 ? `+${n}` : `${n}`)
  const count = (got: Record<string, number> | undefined, verb: string) => {
    const who = answerers(state)
    return `${who.filter((id) => got?.[id] !== undefined).length} of ${who.length} ${verb}`
  }
  switch (m) {
    case 'arrival:lobby': return ['Lobby', 'Phones test their buzzers']
    case 'arrival:introduction': {
      const shown = arrivalPresentation(state)
      return ['Title card', shown?.kind === 'introduction' ? shown.title : '']
    }
    case 'block:title': return ['Title card', titleFor(state, m)?.title ?? '']
    case 'block:scores': return ['Scores', scoresOf(state)?.title ?? '']
    case 'choice:listening':
    case 'landslide:listening':
    case 'closest:listening':
    case 'order:listening':
    case 'name:listening':
    case 'link:listening':
    case 'pin:listening': return ['Question', 'Listening']
    case 'choice:picking': return ['Picking', count(r.answers, 'picked')]
    case 'choice:reveal': return ['Reveal', r.choices?.[r.truth ?? -1] ?? '']
    case 'closest:guessing': return ['Guessing', count(r.answers, 'guessed')]
    case 'closest:reveal': return ['Reveal', r.truth === undefined ? '' : formatNumber(r.truth, r.plain)]
    case 'landslide:climbing': return ['Climbing', `Statement ${r.climb!.no} of ${r.climb!.total}`]
    case 'landslide:reveal': return ['Reveal', wallOf(state, { open: false, settled: true, retired: true }).landslide?.result ?? '']
    case 'order:ordering': return ['Ordering', count(r.answers, 'locked')]
    case 'order:reveal': {
      const places = wallOf(state, { open: false, settled: true, retired: true }).ordering?.reveal?.places
      return ['Reveal', places?.map((p) => p.text).join(' → ') || 'In order']
    }
    case 'name:naming': return ['Naming', `${r.named?.claims.length ?? 0} of ${r.named?.total ?? 0} named`]
    case 'name:reveal': return ['Reveal', `${r.named?.claims.length ?? 0} of ${r.named?.total ?? 0} named`]
    case 'link:playing': return ['Missing link', count(r.answers, 'locked')]
    case 'link:reveal': return ['Reveal', r.answer ?? r.link?.answer ?? '']
    case 'pin:pinning': return ['Pinning', count(r.answers, 'locked')]
    case 'pin:reveal': return ['Reveal', r.pin?.label || 'Pin it']
    case 'answer:judging': return [r.spoken?.name ?? r.order[0]?.name ?? 'Answering', 'Answering']
    case 'answer:locked': return r.order[0] ? [r.order[0].name, 'Answering'] : ['Answering', 'No buzz']
    case 'verdict:hold': return ['Hold', `${r.award?.name ?? 'Miss'} · rebound next`]
    case 'verdict:award': return ['Correct', r.award ? `${r.award.name} ${pts(r.award.points)}` : '']
    case 'verdict:penalty': return ['Miss', r.award ? `${r.award.name}${r.award.points ? ` ${pts(r.award.points)}` : ''}` : '']
    case 'verdict:unanswered': return ['Unanswered', 'Time’s up']
    case 'duel:nominating': {
      const rule = state.duelRules.find((x) => x.id === state.duel?.rule)
      if (!rule || rule.resolve === 'votes') return ['Duel vote', 'Players are voting']
      return ['Duel', rule.entry === 'volunteer' ? 'Taking volunteers' : 'Picking two']
    }
    case 'duel:dead': return ['Duel over', 'Both missed']
    case 'duel:faceoff': {
      const seated = (state.duel?.seated ?? r.buzzable ?? []).map((id) => state.players.find((p) => p.id === id)?.name ?? '?')
      return ['Duel', seated.join(' vs ')]
    }
    case 'buzz:collecting': return r.order[0] ? [r.order[0].name, 'Answering'] : ['Buzzes', '']
    case 'buzz:open': return ['Open', '']
    case 'buzz:arming': return ['Standing by', 'Buzzers opening']
    case 'idle:finale': return ['Finale', 'Podium']
    case 'idle:ready': return ['Standings', 'Between questions']
    case 'idle:welcome': return ['Welcome', 'Join code up']
  }
}

function clockOf(state: State, m: Moment, wall: ReturnType<typeof wallOf>): DeskClock | null {
  const mg = state.minigame
  if (mg?.phase === 'countdown' && mg.startsAt !== undefined) return { until: mg.startsAt, label: 'Match starts' }
  if (mg) {
    const tick = mg.status?.find((line) => line.role === 'clock' && line.until !== undefined)
    if (tick) return { until: tick.until!, label: tick.text }
    return mg.phase === 'playing' && mg.endsAt !== undefined ? { until: mg.endsAt, label: 'Match ends' } : null
  }
  const beat = state.scoresBeat
  if (m === 'block:scores' && beat) {
    const after = momentOf(state, { open: true, settled: true, retired: isPenalty(state.round.award), scoresStep: 'over' })
    return { until: beat.at + scoresStart(beat, 'over'), label: words(state, after)[0] }
  }
  const r = state.round
  if (r.judge?.until !== undefined) return { until: r.judge.until, label: 'Auto-wrong' }
  if (m === 'buzz:arming') return { until: r.armedAt, label: 'Buzzers open' }
  if (!wall.countdown) return null
  const label = m === 'choice:picking' ? 'Picking closes' : m === 'closest:guessing' ? 'Guessing closes' : m === 'order:ordering' ? 'Ordering closes' : m === 'name:naming' ? 'Naming closes' : m === 'link:playing' ? 'Cards close' : m === 'pin:pinning' ? 'Pinning closes' : 'Buzzers close'
  return { until: wall.countdown.until, label }
}

function questionOf(state: State): DeskBoard['question'] {
  const q = state.desk?.question
  if (!q) return null
  const r = state.round
  const text = q.fragments.join(' ')
  let read = ''
  let unread = text
  if (q.kind === 'link') {
    const cards = text.split(' · ')
    const up = q.now ? (r.truth !== undefined ? cards.length : r.link?.cards.length ?? 0) : 0
    read = cards.slice(0, up).join(' · ')
    const rest = cards.slice(up).join(' · ')
    unread = read && rest ? ` · ${rest}` : rest
  } else {
    const shown = q.now ? r.fragments ?? [] : []
    const n = shown.reduce((sum, part, i) => sum + (i ? 1 : 0) + Math.min(part.length, q.fragments[i]?.length ?? 0), 0)
    read = text.slice(0, n)
    unread = text.slice(n)
  }
  const answer = q.kind === 'closest' && q.unit ? `${q.answer} ${q.unit}` : q.answer
  const onBoard = q.now && (r.answer !== undefined || r.truth !== undefined)
  const block = state.setlist?.blocks[state.setlist.at]
  return {
    read,
    unread,
    now: q.now,
    answer,
    onBoard,
    position: `${q.now ? 'Question' : 'Up next'} ${block ? Math.min(state.setlist!.done + 1, block.count) : q.index + 1} of ${block ? block.count : q.total}`,
    ...(q.kind && { kind: q.kind }),
    ...(q.choices && { choices: q.choices, correct: q.correct }),
  }
}

export function asking(state: State): boolean {
  const block = state.setlist?.blocks[state.setlist.at]
  return !state.minigame && !setlistSpent(state) && !(block && isMinigameId(block.game))
}

function headlineOf(state: State): string | null {
  const mg = state.minigame
  if (!mg) return state.game.status?.headline ?? null
  const name = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const head = mg.status?.find((line) => line.role === 'headline')
  return head ? [head.players?.map(name).join(' & '), head.text].filter(Boolean).join(' ') : null
}

export function deskBoardOf(state: State, open: boolean, now?: number): DeskBoard {
  const wall = wallOf(state, { open, settled: true, retired: isPenalty(state.round.award), scoresStep: scoresStepAt(state.scoresBeat, now) })
  const mg = state.minigame
  const [label, sub] = mg ? [MATCH_LABEL[mg.phase], ''] : words(state, wall.moment)
  const spoken = state.round.spoken
  return {
    moment: wall.moment,
    light: mg ? 'standby' : wall.light,
    label,
    sub,
    match: mg ? { id: mg.id, phase: mg.phase } : null,
    clock: clockOf(state, wall.moment, wall),
    headline: headlineOf(state),
    heard: spoken && !mg ? { name: spoken.name, transcript: spoken.transcript, hit: spoken.hit } : null,
    players: { connected: state.players.filter((p) => p.connected).length, total: state.players.length },
    question: asking(state) ? questionOf(state) : null,
  }
}

export function deskBandOf(state: State, board: DeskBoard, blank: boolean, card: Pick<DeskNow, 'eyebrow' | 'headline'>): { label: string; sub: string } {
  if (blank) return { label: 'No board open', sub: 'Open /board on a TV' }
  const waiting = board.match?.phase === 'ready'
  const label = board.match && !waiting ? gameName(state, board.match.id) : board.label
  const said = [label, card.headline, card.eyebrow].map((text) => text.toLowerCase())
  const parts = waiting ? [gameName(state, board.match!.id)] : board.match ? [board.label, board.headline ?? ''] : [board.sub]
  return { label, sub: parts.filter((part) => part && !said.some((text) => text.includes(part.toLowerCase()))).join(' · ') }
}

type DeskFact = { k: string; v: string; answer?: true }

export type DeskNow = {
  eyebrow: string
  headline: string
  sub: string
  facts: DeskFact[]
  lines: { text: string; until?: number }[]
  heard: { hit: boolean; text: string } | null
  then: string
  plate: string
  stall: boolean
}

export const gameName = (state: State, id: string) => state.games.find((g) => g.id === id)?.name ?? introductionFor(id).title

const nameOf = (state: State, id: string) => state.players.find((p) => p.id === id)?.name ?? '?'

function listed(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

const awardText = (state: State) => {
  const award = state.round.award
  return award ? `${award.name}${award.points ? ` ${signed(award.points)}` : ''}` : ''
}

const awardee = (state: State) => state.players.find((p) => p.id === state.round.award?.playerId)?.id ?? null

function stillIn(state: State, except?: string): string[] {
  const r = state.round
  return state.players
    .filter((p) => p.connected && p.id !== except)
    .filter((p) => !r.lockedOut.includes(p.id) && !(p.teamId && r.lockedOut.includes(p.teamId)))
    .filter((p) => !r.buzzable || r.buzzable.includes(p.id))
    .map((p) => p.name)
}

function nextBlock(state: State): string {
  const list = state.setlist
  if (!list) return ''
  const block = list.blocks[list.at + 1]
  return block ? `block ${list.at + 2} · ${gameName(state, block.game)}` : 'the finale'
}

function matchNow(state: State, moves: Moves, board: DeskBoard, base: DeskNow): DeskNow {
  const mg = state.minigame!
  const game = gameName(state, mg.id)
  const here = state.players.filter((p) => p.connected)
  if (mg.phase === 'ready') {
    const refusal = moves.primary?.refusal
    const teams = mg.lobby?.teams ?? {}
    const sideless = here.filter((p) => !teams[p.id]).map((p) => p.name)
    const ready = mg.lobby?.ready ?? []
    const count = refusal === 'unpicked' || refusal === 'team-too-small'
      ? `${here.length - sideless.length} of ${here.length} on a team`
      : readyAsked(state) ? `${here.filter((p) => ready.includes(p.id)).length} of ${here.length} ready` : game
    const headline = `Title card · ${count}`
    const starts = !readyAsked(state) ? '' : !autoStarts(state) ? 'Press Space when ready to start.' : refusal ? 'Waiting to start.' : 'Starts automatically when everyone is ready (or after 60 s).'
    const sub = refusal === 'unpicked' ? '' : starts || (moves.unready.length ? '' : board.headline ?? '')
    const plate = refusal === 'unpicked' ? 'Everyone needs a team first.' : ''
    const then = moves.unready.length ? `Starting now includes ${listed(moves.unready)} without waiting.` : `Next: ${game} starts after a short countdown.`
    return { ...base, eyebrow: 'Match ready', headline, sub, then, plate }
  }
  if (mg.phase === 'countdown') return { ...base, eyebrow: 'Starting match', headline: game }
  if (mg.phase === 'playing') {
    return {
      ...base,
      eyebrow: 'Match live',
      headline: board.headline ?? game,
      lines: (mg.status ?? []).filter((line) => !line.role).map((line) => ({ text: line.text, ...(line.until !== undefined && { until: line.until }) })),
      plate: 'Match ends automatically.',
    }
  }
  const results = mg.results ?? []
  const top = results.some((r) => r.place === 1)
    ? results.filter((r) => r.place === 1)
    : results.filter((r) => r.points > 0 && r.points === Math.max(...results.map((x) => x.points)))
  const names = top.map((r) => nameOf(state, r.playerId))
  const gainers = results.filter((r) => r.points > 0)
  const even = gainers.length > 0 && gainers.every((r) => r.points === gainers[0].points)
  return {
    ...base,
    eyebrow: 'Match complete',
    headline: names.length ? `${listed(names)} ${names.length > 1 ? 'win' : 'wins'}` : 'Match over',
    sub: even ? `${listed(gainers.map((r) => nameOf(state, r.playerId)))} ${gainers.length > 1 ? 'earn' : 'earns'} ${gainers[0].points}${gainers.length > 1 ? ' each' : ''}.` : '',
    then: state.setlist ? `Next: scores, then ${nextBlock(state)}.` : '',
  }
}

export function deskNowOf(state: State, moves: Moves, board: DeskBoard, now: number): DeskNow {
  const r = state.round
  const base: DeskNow = {
    eyebrow: moves.wait ? moves.wait.sub : 'Now',
    headline: moves.wait?.title ?? moves.primary?.label ?? '',
    sub: '', facts: [], lines: [], heard: null,
    then: '', plate: moves.wait ? 'In play.' : '', stall: false,
  }
  if (state.minigame) return matchNow(state, moves, board, base)
  if (board.moment === 'block:scores') return { ...base, headline: `Scores after ${gameName(state, state.scoresBeat!.game)}` }
  const q = board.question
  const answer: DeskFact[] = q?.now ? [{ k: 'Answer', v: q.answer, answer: true }] : []
  const heard: DeskFact[] = r.spoken ? [{ k: 'Heard', v: `“${r.spoken.transcript || 'no answer'}”` }] : []
  const here = state.players.filter((p) => p.connected)
  const id = moves.primary?.id
  const arrival = state.arrival

  if (arrival?.kind === 'lobby') {
    const untested = here.filter((p) => !arrival.testedPlayerIds.includes(p.id)).map((p) => p.name)
    const first = state.setlist?.blocks[0]
    return {
      ...base, eyebrow: 'Lobby open',
      headline: `${here.length - untested.length} of ${here.length} tested`,
      then: first ? `Next: title card for block 1 · ${gameName(state, first.game)}.` : 'Next: game starts.',
    }
  }
  if (arrival?.kind === 'introduction') {
    const block = state.setlist?.blocks[arrival.blockAt]
    return {
      ...base, eyebrow: 'Title card',
      headline: `Block ${arrival.blockAt + 1} · ${gameName(state, block?.game ?? state.game.id)}`,
      sub: state.autoplay.on ? `Advances automatically in ${state.autoplay.introSec} s.` : 'Introduce the round, then press Space.',
      then: 'Press Space when ready to start.',
    }
  }
  if (id === 'openLobby') {
    return { ...base, eyebrow: 'Lobby', headline: 'Waiting for players', sub: 'Opens a practice buzzer on phones (no points).', then: 'Press Space again to close the lobby and start.' }
  }
  if (id === 'openMatch') {
    const block = state.setlist!.blocks[state.setlist!.at]
    const up = board.moment === 'block:title'
    return {
      ...base, eyebrow: up ? 'Title card' : `Next · block ${state.setlist!.at + 1} of ${state.setlist!.blocks.length}`,
      headline: gameName(state, block.game),
      sub: moves.primary?.refusal ? '' : 'Press Space to open the match.',
    }
  }

  switch (board.moment) {
    case 'answer:judging':
    case 'answer:locked': {
      const leader = r.order[0]
      if (id !== 'correct' || !leader) break
      const left = stillIn(state, leader.playerId)
      return {
        ...base, eyebrow: 'Judge answer', headline: leader.name,
        facts: [...answer, ...heard],
        heard: r.spoken ? { hit: r.spoken.hit, text: r.spoken.hit ? 'Matches answer' : 'Does not match answer' } : null,
        then: left.length ? `Wrong locks out ${leader.name} and reopens for ${listed(left)}.` : `Wrong locks out ${leader.name} — no eligible players left.`,
      }
    }
    case 'verdict:hold':
      return {
        ...base, eyebrow: 'Wrong', headline: awardText(state),
        facts: [...heard, { k: 'Still in', v: listed(stillIn(state, awardee(state) ?? undefined)) || 'none' }],
        plate: 'Rebound opens automatically.',
      }
    case 'verdict:award':
      return { ...base, eyebrow: 'Correct', headline: awardText(state), facts: answer }
    case 'verdict:penalty':
      return { ...base, eyebrow: 'Wrong', headline: awardText(state), facts: answer }
    case 'verdict:unanswered':
      return { ...base, eyebrow: 'Time up', headline: 'No winner', facts: answer }
    case 'choice:reveal':
    case 'closest:reveal':
    case 'landslide:reveal':
    case 'order:reveal':
    case 'name:reveal':
    case 'link:reveal':
    case 'pin:reveal':
      return { ...base, eyebrow: 'Reveal', headline: board.sub || board.label }
    case 'choice:picking':
    case 'closest:guessing':
    case 'order:ordering':
    case 'pin:pinning': {
      const picking = board.moment === 'choice:picking'
      const ordering = board.moment === 'order:ordering'
      const pinning = board.moment === 'pin:pinning'
      return {
        ...base, eyebrow: pinning ? 'Pinning' : ordering ? 'Ordering' : picking ? 'Picking' : 'Guessing', headline: board.sub,
        facts: picking ? [] : answer,
        plate: `Closes once everyone ${pinning || ordering ? 'locks in' : picking ? 'picks' : 'guesses'}.`,
      }
    }
    case 'landslide:climbing':
      return { ...base, eyebrow: 'Climbing', headline: board.sub, plate: state.round.climb?.text ?? '' }
    case 'name:naming':
      return { ...base, eyebrow: 'Naming', headline: board.sub, plate: 'Closes when the list is cleared or time runs out.' }
    case 'link:playing':
      return {
        ...base,
        eyebrow: 'Missing link',
        headline: board.sub,
        facts: answer,
        plate: 'Closes once everyone locks.',
      }
    case 'landslide:listening':
    case 'choice:listening':
    case 'closest:listening':
    case 'order:listening':
    case 'name:listening':
    case 'link:listening':
    case 'pin:listening':
      return { ...base, eyebrow: 'Reading question', headline: 'Reading', plate: 'Phones unlock once reading finishes.' }
    case 'duel:nominating': {
      const rule = state.duelRules.find((x) => x.id === state.duel?.rule)
      if (rule?.resolve !== 'votes') {
        const random = rule?.resolve === 'random'
        if (rule?.entry === 'volunteer') {
          const ins = state.duel?.pool.filter((e) => e.in).length ?? 0
          return {
            ...base, eyebrow: 'Volunteers', headline: `${ins} of ${eligibleForDuel(state).length} in`,
            plate: ins < 2 ? 'Needs two volunteers, or click two names.' : 'Draw two, or click two names.',
          }
        }
        return {
          ...base, eyebrow: 'Pick duelists', headline: random ? 'Random draw' : 'Pick two',
          plate: random ? 'Draw two, or click two names.' : 'Click two names on the right.',
        }
      }
      const pair = willSeat(state)
      const voted = new Set(state.duel?.pool.flatMap((e) => e.votes))
      return {
        ...base, eyebrow: 'Duel vote',
        headline: pair ? listed(pair.map((k) => nameOf(state, k))) : `${voted.size} of ${eligibleForDuel(state).length} voted`,
        sub: pair ? 'Leading the vote.' : '',
        ...(pair ? { then: 'Or click two names on the right to pick manually.' } : { plate: 'Waiting for votes — or click two names.' }),
      }
    }
    case 'duel:dead':
      return { ...base, eyebrow: 'Duel missed', headline: 'Both missed', sub: 'Press Next to reveal the answer.' }
    case 'buzz:arming':
      return { ...base, eyebrow: 'Arming', headline: 'Buzzers opening' }
    case 'buzz:collecting':
      return { ...base, eyebrow: 'Buzzes in', headline: r.order[0]?.name ?? 'Buzzes', plate: 'Locking in fastest buzz…' }
    case 'idle:finale':
      if (moves.wait) return { ...base, eyebrow: 'Finale', headline: 'Finale', plate: 'Locked while finale plays.' }
      return {
        ...base, eyebrow: 'Game over', headline: 'Good night',
        sub: 'Recap saved. Scores stay up until you pick a next step.',
        plate: 'Pick an option below to continue.',
        then: 'Press Z to undo New night.',
      }
  }

  if (r.phase === 'ARMED') {
    const silent = now - r.armedAt
    const stall = stalled(state, now)
    const out = state.players.filter((p) => r.lockedOut.includes(p.id) || (!!p.teamId && r.lockedOut.includes(p.teamId))).map((p) => p.name)
    const rebound = out.length > 0 || !!r.award
    return {
      ...base,
      eyebrow: stall ? 'Waiting for buzzes' : state.readingActive ? 'Reading question' : rebound ? 'Rebound open' : 'Buzzers open',
      headline: stall ? `No buzz for ${Math.floor(silent / 1000)} s` : state.readingActive ? 'Reading' : moves.wait?.title ?? 'Buzzers open',
      then: stall ? 'Time up reveals the answer with no points awarded.' : '',
      sub: stall ? 'Buzzers are still live.'
        : rebound && out.length ? `${listed(out)} ${out.length === 1 ? 'is' : 'are'} out. ${stillIn(state).length ? `${listed(stillIn(state))} can still buzz.` : 'No eligible players left.'}` : '',
      plate: 'Space returns on the first buzz.', stall,
    }
  }

  if (state.readingActive && moves.wait) return { ...base, plate: 'Buzzers open once reading finishes.' }
  if (id === 'next') return { ...base, eyebrow: 'Question done', headline: 'Question settled', facts: answer }
  if (id === 'read' || id === 'arm') {
    const seated = state.duel?.seated
    const list = state.setlist
    const block = list?.blocks[list.at]
    return {
      ...base,
      eyebrow: seated ? 'Duel ready' : 'Ready',
      headline: seated ? seated.map((k) => nameOf(state, k)).join(' vs ') : q && !q.now ? `Question ${(state.desk?.question?.index ?? 0) + 1} ready` : id === 'read' ? 'Question ready' : 'Ready to arm',
      sub: seated ? 'Stays seated until you cancel the duel.'
        : id === 'read' ? 'Reads the question, then opens buzzers.' : 'Opens buzzers while you read the question.',
      then: block && list ? `After question ${block.count}: scores, then ${nextBlock(state)}.` : '',
    }
  }
  return base
}

type TagKind = 'wait' | 'done' | 'floor' | 'out' | 'cold' | 'gold' | 'quiet'

export type CastTag = { text: string; kind: TagKind }

export type CastRow = {
  key: string
  label: string
  playerId: string | null
  head?: true
  connected: boolean
  place: number | null
  side?: string
  sideColor?: string
  sideKey?: string
  outside?: true
  tag?: CastTag
  delta?: number
  score: number | null
}

export type DeskCast = { head: string; count: string; column: string; rows: CastRow[] }

const TONE: Record<NonNullable<HostRow['tone']> | 'cold', CastTag['kind']> = { wait: 'quiet', done: 'done', out: 'out', turn: 'floor', cold: 'cold' }

function tagsOf(state: State, hostRows: HostRow[] | null): Map<string, CastTag> {
  const tags = new Map<string, CastTag>()
  const r = state.round
  const mg = state.minigame
  const set = (id: string, text: string, kind: CastTag['kind']) => tags.has(id) || tags.set(id, { text, kind })
  const here = state.players.filter((p) => p.connected)
  if (state.arrival?.kind === 'lobby') {
    for (const p of here) set(p.id, state.arrival.testedPlayerIds.includes(p.id) ? 'tested' : 'not tested', state.arrival.testedPlayerIds.includes(p.id) ? 'done' : 'wait')
    return tags
  }
  if (mg) {
    if (mg.phase === 'ready') {
      const teams = mg.lobby?.teams ?? {}
      const ready = mg.lobby?.ready ?? []
      const sides = Object.keys(teams).length > 0 || refuses(state, { a: 'startMinigame' }) === 'unpicked'
      for (const p of here) {
        if (sides && !teams[p.id]) set(p.id, 'no team', 'wait')
        else if (readyAsked(state)) set(p.id, ready.includes(p.id) ? 'ready' : 'not ready', ready.includes(p.id) ? 'done' : 'wait')
      }
    }
    if (mg.phase === 'results') {
      const results = mg.results ?? []
      for (const res of results) {
        if (res.place) set(res.playerId, ordinal(res.place), res.place === 1 ? 'gold' : 'cold')
      }
    }
    const waitable = mg.phase !== 'countdown'
    for (const row of hostRows ?? []) for (const id of row.players) if (row.word && (waitable || row.tone !== 'wait')) set(id, row.word, TONE[row.tone ?? 'cold'])
    return tags
  }
  const duel = state.duel
  if (duel && !duel.seated) {
    const pair: string[] = willSeat(state) ?? []
    const voting = state.duelRules.find((rule) => rule.id === duel.rule)?.resolve === 'votes'
    const voted = new Set(duel.pool.flatMap((e) => e.votes))
    for (const e of duel.pool) {
      if (e.votes.length) set(e.playerId, `${e.votes.length} ${e.votes.length === 1 ? 'vote' : 'votes'}`, pair.includes(e.playerId) ? 'floor' : 'cold')
      else if (e.in) set(e.playerId, 'in', 'cold')
    }
    if (voting) {
      for (const p of eligibleForDuel(state)) {
        if (!voted.has(p.id)) set(p.id, 'no vote yet', 'wait')
      }
    }
    return tags
  }
  if (r.award) {
    const who = awardee(state)
    if (who) set(who, isPenalty(r.award) ? 'out' : 'correct', isPenalty(r.award) ? 'out' : 'gold')
  }
  if (r.kind === 'choice' && r.truth !== undefined) for (const [id, pick] of Object.entries(r.answers ?? {})) if (pick === r.truth) set(id, 'correct', 'gold')
  if (r.phase !== 'IDLE') r.order.forEach((b, i) => set(b.playerId, i === 0 ? 'answering' : `buzzed +${b.deltaMs} ms`, i === 0 ? 'floor' : 'cold'))
  for (const p of state.players) if (r.lockedOut.includes(p.id) || duel?.missed.includes(p.id)) set(p.id, 'out', 'out')
  if (r.climb) {
    for (const [id, ledge] of Object.entries(r.climb.ledges)) set(id, atSummit(r.climb, id) ? 'summit' : `ledge ${ledge}`, atSummit(r.climb, id) ? 'gold' : 'done')
  } else if (r.named) {
    for (const id of answerers(state)) {
      const n = nameCount(r.named, id)
      set(id, `${n} named`, n > 0 ? 'done' : 'wait')
    }
  } else if (r.link) {
    if (r.truth !== undefined) {
      const val = r.link.value ?? r.value
      for (const [id, lock] of Object.entries(r.link.locks)) {
        if (r.link.hits?.[id]) set(id, `right +${linkPay(val, lock.shown)}`, 'gold')
        else set(id, lock.text ? `“${lock.text}”` : 'missed', 'out')
      }
    } else {
      for (const id of answerers(state)) {
        const lock = r.link.locks[id]
        if (!lock) set(id, 'no lock yet', 'wait')
        else set(id, `locked · ${linkPay(r.value, lock.shown)}`, 'done')
      }
    }
  } else if (r.phase === 'ARMED' && r.window !== undefined) {
    const picking = r.kind === 'choice'
    const ordering = r.kind === 'order'
    const pinning = r.kind === 'pin'
    for (const id of answerers(state)) {
      const got = r.answers?.[id]
      if (got === undefined) set(id, pinning ? 'pinning' : ordering ? 'ordering' : picking ? 'no pick yet' : 'no guess yet', 'wait')
      else set(id, pinning || ordering ? 'locked' : picking ? 'picked' : `guess ${got}`, 'done')
    }
  }
  if (duel?.seated) for (const p of here) set(p.id, duel.seated.includes(p.id) ? 'seated' : 'watching', duel.seated.includes(p.id) ? 'floor' : 'quiet')
  return tags
}

function duelHead(state: State): string {
  const rule = state.duelRules.find((x) => x.id === state.duel?.rule)
  return !rule || rule.resolve === 'votes' ? 'votes' : rule.entry === 'volunteer' ? 'volunteers' : 'duel'
}

type Side = { name?: string; color?: string; key?: string }

function sidesOf(state: State, hostRows: HostRow[] | null): Map<string, Side> {
  if (!hostRows) {
    const mg = state.minigame
    const drawn = mg?.phase === 'ready' ? (mg.sides ?? []).filter((side) => side.color) : []
    return new Map<string, Side>([
      ...Object.entries(mg?.lobby?.teams ?? {}).map(([id, key]) => [id, { key }] as const),
      ...drawn.flatMap((side) => side.members.map((m) => [m.id, { name: side.name, color: side.color }] as const)),
    ])
  }
  return new Map(hostRows.flatMap((row) => row.side ? row.players.map((id) => [id, row.side!] as const) : []))
}

export function deskCastOf(state: State, hostRows: HostRow[] | null, unit?: string): DeskCast {
  const mg = state.minigame
  const live = !!mg && (mg.phase === 'countdown' || mg.phase === 'playing')
  const tags = tagsOf(state, live ? hostRows : null)
  const waits = [...tags.values()].filter((t) => t.kind === 'wait')
  const everyone = waits.length > 1 && waits.length === tags.size && waits.length >= state.players.filter((p) => p.connected).length
  if (everyone && waits.every((t) => t.text === waits[0].text)) for (const t of waits) t.kind = 'quiet'
  const match = new Map<string, number | undefined>()
  if (live) for (const row of hostRows ?? []) for (const id of row.players) match.set(id, row.score)
  const sides = sidesOf(state, live ? hostRows : null)
  const here = new Set(state.players.map((p) => p.id))
  const crews = new Map((live ? hostRows ?? [] : []).flatMap((row) => {
    const crew = row.players.filter((id) => here.has(id))
    return row.side || crew.length < 2 ? [] : crew.map((id) => [id, crew] as const)
  }))
  const night = state.grouping === 'teams' && !(live && sides.size > 0) ? state.teams : []
  const teamOf = new Map(state.players.flatMap((p) => night.some((t) => t.id === p.teamId) ? [[p.id, p.teamId!] as const] : []))
  const deltas = new Map<string, number>()
  if (mg?.phase === 'results') {
    for (const res of mg.results ?? []) if (res.points) deltas.set(res.playerId, res.points)
  } else if (state.round.award && !mg) {
    const key = state.round.award.teamId ?? awardee(state)
    if (key) deltas.set(key, state.round.award.points)
  }
  const lobby = state.arrival?.kind === 'lobby' || mg?.phase === 'ready'
  const readying = mg?.phase === 'ready' && readyAsked(state)
  const scored = (k: string) => state.scores[k] ?? 0
  const people = state.players.filter((p) => (crews.get(p.id)?.[0] ?? p.id) === p.id)
  const standing = placed((state.grouping === 'teams' ? state.teams : state.players).map((k) => ({ key: k.id, score: scored(k.id) })))
  const ranked = !live && !lobby && standing.some((row) => row.place !== undefined)
  const places = new Map(ranked ? standing.map((row) => [row.key, row.place ?? null]) : [])
  const finish = (row: Omit<CastRow, 'score' | 'place'>, score: number | null): CastRow => ({
    ...row,
    score,
    place: places.get(row.key) ?? null,
    ...(deltas.has(row.key) && { delta: deltas.get(row.key) }),
  })
  const blocks = [...new Set([...sides.values()].map((s) => s.key ?? s.name))]
  const block = (row: CastRow) => blocks.includes(row.sideKey ?? row.side) ? blocks.indexOf(row.sideKey ?? row.side) : Infinity
  const players = people
    .map((p) => {
      const tag = tags.get(p.id)
      const crew = crews.get(p.id)
      const side = sides.get(p.id)
      const team = night.find((t) => t.id === teamOf.get(p.id))
      return finish({
        key: p.id, label: crew ? crew.map((id) => nameOf(state, id)).join(' & ') : p.name, playerId: p.id,
        connected: crew ? state.players.some((o) => crew.includes(o.id) && o.connected) : p.connected, ...(tag && { tag }),
        ...(side?.name && { side: side.name }),
        ...((side?.color ?? team?.color) && { sideColor: side?.color ?? team?.color }),
        ...(side?.key && { sideKey: side.key }),
        ...(live && sides.size > 0 && !side && { outside: true as const }),
      }, live ? match.get(p.id) ?? null : team || readying ? null : scored(p.id))
    })
    .sort((a, b) => {
      const [g, h] = [block(a), block(b)]
      if (live && g !== h) return g - h
      if (readying) return 0
      const [x, y] = live ? [a.score ?? -Infinity, b.score ?? -Infinity] : [scored(a.key), scored(b.key)]
      return x === y ? (a.sideKey ?? a.side ?? '').localeCompare(b.sideKey ?? b.side ?? '') : y > x ? 1 : -1
    })
  const rows = [
    ...[...night].sort((a, b) => readying ? 0 : scored(b.id) - scored(a.id)).flatMap((t) => {
      const members = players.filter((row) => teamOf.get(row.key) === t.id)
      const on = state.players.some((p) => p.teamId === t.id && p.connected)
      return [finish({ key: t.id, label: t.name, playerId: null, head: true, connected: on, sideColor: t.color }, live || readying ? null : scored(t.id)), ...members]
    }),
    ...(night.length && players.some((row) => !teamOf.has(row.key)) ? [finish({ key: 'no-team', label: 'No team', playerId: null, head: true, connected: true }, null)] : []),
    ...players.filter((row) => !teamOf.has(row.key)),
  ]
  const connected = state.players.filter((p) => p.connected).length
  return {
    head: live ? 'Room · match' : state.duel && !state.duel.seated ? `Room · ${duelHead(state)}` : ranked ? 'Room · by score' : 'Room',
    count: state.players.length ? `${connected} / ${state.players.length} online` : '0 joined',
    column: readying ? 'ready' : !rows.some((row) => row.score !== null) ? '' : live ? unit ?? '' : 'score',
    rows,
  }
}
