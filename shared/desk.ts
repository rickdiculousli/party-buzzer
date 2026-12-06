import { isMinigameId, isPenalty, type HostRow, type MinigameId, type MinigamePhase, type QuestionKind, type State } from './protocol.ts'
import { momentOf, scoresOf, scoresStart, scoresStepAt, titleFor, wallOf, type Light, type Moment } from './wall.ts'
import { arrivalPresentation, autoStarts, introductionFor } from './arrival.ts'
import { eligibleForDuel, readyAsked, refuses } from './legality.ts'
import { ordinal, setlistSpent } from './recap.ts'
import { placed } from './scoring.ts'
import { stalled, willSeat, type Moves } from './go.ts'
import { pickers } from './choice.ts'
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
    const who = pickers(state)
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
    case 'closest:listening': return ['Question', 'The room is listening']
    case 'choice:picking': return ['Picking', count(r.picks, 'picked')]
    case 'choice:reveal': return ['Reveal', r.choices?.[r.correct ?? -1] ?? '']
    case 'closest:guessing': return ['Guessing', count(r.guesses, 'guessed')]
    case 'closest:reveal': return ['Reveal', r.truth === undefined ? '' : formatNumber(r.truth, r.guessing?.plain)]
    case 'answer:judging': return [r.spoken?.name ?? r.order[0]?.name ?? 'Answering', 'Answering']
    case 'answer:locked': return r.order[0] ? [r.order[0].name, 'Answering'] : ['Answering', 'Nobody buzzed']
    case 'verdict:hold': return ['Hold', `${r.award?.name ?? 'A miss'} · rebound next`]
    case 'verdict:award': return ['Correct', r.award ? `${r.award.name} ${pts(r.award.points)}` : '']
    case 'verdict:penalty': return ['Miss', r.award ? `${r.award.name}${r.award.points ? ` ${pts(r.award.points)}` : ''}` : '']
    case 'verdict:unanswered': return ['Unanswered', 'Nobody got it']
    case 'duel:nominating': {
      const rule = state.duelRules.find((x) => x.id === state.duel?.rule)
      if (!rule || rule.resolve === 'votes') return ['Duel vote', 'The room picks two']
      return ['Duel', rule.entry === 'volunteer' ? 'The room volunteers' : 'Two are being picked']
    }
    case 'duel:dead': return ['Duel dead', 'Both seated players missed']
    case 'duel:faceoff': {
      const seated = (state.duel?.seated ?? r.buzzable ?? []).map((id) => state.players.find((p) => p.id === id)?.name ?? '?')
      return ['Duel', seated.join(' vs ')]
    }
    case 'buzz:collecting': return r.order[0] ? [r.order[0].name, 'Answering'] : ['Buzzes', '']
    case 'buzz:open': return ['Open', '']
    case 'buzz:arming': return ['Standing by', 'The buzzers are about to open']
    case 'idle:finale': return ['Finale', 'The podium']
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
  if (r.judge?.until !== undefined) return { until: r.judge.until, label: 'The box calls Wrong' }
  if (m === 'buzz:arming') return { until: r.armedAt, label: 'Buzzers open' }
  if (!wall.countdown) return null
  const label = m === 'choice:picking' ? 'Picking closes' : m === 'closest:guessing' ? 'Guessing closes' : 'Buzzers close'
  return { until: wall.countdown.until, label }
}

function questionOf(state: State): DeskBoard['question'] {
  const q = state.desk?.question
  if (!q) return null
  const r = state.round
  const text = q.fragments.join(' ')
  const shown = q.now ? r.fragments ?? [] : []
  const n = shown.reduce((sum, part, i) => sum + (i ? 1 : 0) + Math.min(part.length, q.fragments[i]?.length ?? 0), 0)
  const answer = q.kind === 'closest' && q.unit ? `${q.answer} ${q.unit}` : q.answer
  const onBoard = q.now && (r.answer !== undefined || r.correct !== undefined || r.truth !== undefined)
  const block = state.setlist?.blocks[state.setlist.at]
  return {
    read: text.slice(0, n),
    unread: text.slice(n),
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
  if (blank) return { label: 'No board yet', sub: 'No TV has the board open' }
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
    const starts = !readyAsked(state) ? '' : !autoStarts(state) ? 'This match starts on Space, not by itself.' : refusal ? 'The box cannot start it yet.' : 'The box starts it once everyone is ready, or after a minute.'
    const sub = refusal === 'unpicked' ? '' : starts || (moves.unready.length ? '' : board.headline ?? '')
    const plate = refusal === 'unpicked' ? 'Everyone needs a team first.' : ''
    const then = moves.unready.length ? `Starting now takes ${listed(moves.unready)} in as they are.` : `Then: ${game} starts on a short countdown.`
    return { ...base, eyebrow: 'Now · the match waits to start', headline, sub, then, plate }
  }
  if (mg.phase === 'countdown') return { ...base, eyebrow: 'Now · the match is starting', headline: game }
  if (mg.phase === 'playing') {
    return {
      ...base,
      eyebrow: 'Now · the match is running',
      headline: board.headline ?? game,
      lines: (mg.status ?? []).filter((line) => !line.role).map((line) => ({ text: line.text, ...(line.until !== undefined && { until: line.until }) })),
      plate: 'It ends by its own rules.',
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
    eyebrow: 'Done · the match is over',
    headline: names.length ? `${listed(names)} ${names.length > 1 ? 'win' : 'wins'}` : 'Match over',
    sub: even ? `${listed(gainers.map((r) => nameOf(state, r.playerId)))} ${gainers.length > 1 ? 'take' : 'takes'} ${gainers[0].points}${gainers.length > 1 ? ' each' : ''}.` : '',
    then: state.setlist ? `Then: the scores, then ${nextBlock(state)}.` : '',
  }
}

export function deskNowOf(state: State, moves: Moves, board: DeskBoard, now: number): DeskNow {
  const r = state.round
  const base: DeskNow = {
    eyebrow: moves.wait ? `Now · ${moves.wait.sub.toLowerCase()}` : 'Now',
    headline: moves.wait?.title ?? moves.primary?.label ?? '',
    sub: '', facts: [], lines: [], heard: null,
    then: '', plate: moves.wait ? 'The room has the floor.' : '', stall: false,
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
      ...base, eyebrow: 'Now · the lobby is open',
      headline: `${here.length - untested.length} of ${here.length} tested`,
      then: first ? `Then: the title card for block 1 · ${gameName(state, first.game)} goes up.` : 'Then: the night starts.',
    }
  }
  if (arrival?.kind === 'introduction') {
    const block = state.setlist?.blocks[arrival.blockAt]
    return {
      ...base, eyebrow: 'Now · the title card is up',
      headline: `Block ${arrival.blockAt + 1} · ${gameName(state, block?.game ?? state.game.id)}`,
      sub: state.autoplay.on ? `Continues by itself after ${state.autoplay.introSec} s.` : 'Say the rules out loud, then go.',
      then: 'Reading and arming wait until you continue.',
    }
  }
  if (id === 'openLobby') {
    return { ...base, eyebrow: 'Now · let people in', headline: 'Nobody in yet', sub: 'The lobby gives phones a test buzzer. No points.', then: 'After this, Space closes the lobby and the night starts.' }
  }
  if (id === 'openMatch') {
    const block = state.setlist!.blocks[state.setlist!.at]
    const up = board.moment === 'block:title'
    return {
      ...base, eyebrow: up ? 'Now · the title card is up' : `Next · block ${state.setlist!.at + 1} of ${state.setlist!.blocks.length}`,
      headline: gameName(state, block.game),
      sub: moves.primary?.refusal ? '' : 'Space opens the match. Phones get ready.',
    }
  }

  switch (board.moment) {
    case 'answer:judging':
    case 'answer:locked': {
      const leader = r.order[0]
      if (id !== 'correct' || !leader) break
      const left = stillIn(state, leader.playerId)
      return {
        ...base, eyebrow: 'Now · judge the answer', headline: leader.name,
        facts: [...answer, ...heard],
        heard: r.spoken ? { hit: r.spoken.hit, text: r.spoken.hit ? 'Heard matches the answer' : 'Heard does not match the answer' } : null,
        then: left.length ? `Wrong puts ${leader.name} out and reopens for ${listed(left)}.` : `Wrong puts ${leader.name} out. Nobody is left to buzz.`,
      }
    }
    case 'verdict:hold':
      return {
        ...base, eyebrow: 'Done · wrong', headline: awardText(state),
        facts: [...heard, { k: 'Still in', v: listed(stillIn(state, awardee(state) ?? undefined)) || 'nobody' }],
        plate: 'The rebound opens by itself.',
      }
    case 'verdict:award':
      return { ...base, eyebrow: 'Done · correct', headline: awardText(state), facts: answer }
    case 'verdict:penalty':
      return { ...base, eyebrow: 'Done · wrong', headline: awardText(state), facts: answer }
    case 'verdict:unanswered':
      return { ...base, eyebrow: 'Done · time up', headline: 'Nobody got it', facts: answer }
    case 'choice:reveal':
    case 'closest:reveal':
      return { ...base, eyebrow: 'Done · the reveal', headline: board.sub || board.label }
    case 'choice:picking':
    case 'closest:guessing': {
      const picking = board.moment === 'choice:picking'
      return {
        ...base, eyebrow: picking ? 'Now · the room is picking' : 'Now · the room is guessing', headline: board.sub,
        facts: picking ? [] : answer,
        plate: `It settles when all have ${picking ? 'picked' : 'guessed'}.`,
      }
    }
    case 'choice:listening':
    case 'closest:listening':
      return { ...base, eyebrow: 'Now · the box is reading', headline: 'Reading', plate: 'The room answers on phones once it is read.' }
    case 'duel:nominating': {
      const rule = state.duelRules.find((x) => x.id === state.duel?.rule)
      if (rule?.resolve !== 'votes') {
        const random = rule?.resolve === 'random'
        if (rule?.entry === 'volunteer') {
          const ins = state.duel?.pool.filter((e) => e.in).length ?? 0
          return {
            ...base, eyebrow: 'Now · the room volunteers', headline: `${ins} of ${eligibleForDuel(state).length} in`,
            plate: ins < 2 ? 'Needs two volunteers, or click two names.' : 'Draw two, or click two names.',
          }
        }
        return {
          ...base, eyebrow: 'Now · a duel needs two', headline: random ? 'Random draw' : 'Pick two',
          plate: random ? 'Draw two, or click two names.' : 'Click two names in the room list.',
        }
      }
      const pair = willSeat(state)
      const voted = new Set(state.duel?.pool.flatMap((e) => e.votes))
      return {
        ...base, eyebrow: 'Now · the room picks two',
        headline: pair ? listed(pair.map((k) => nameOf(state, k))) : `${voted.size} of ${eligibleForDuel(state).length} voted`,
        sub: pair ? 'They lead the vote.' : '',
        ...(pair ? { then: 'Or click two names in the room list to seat another pair.' } : { plate: 'No pair leads yet, or click two names.' }),
      }
    }
    case 'duel:dead':
      return { ...base, eyebrow: 'Done · the pair is out', headline: 'Both missed', sub: 'Next shows the answer and clears the wall.' }
    case 'buzz:arming':
      return { ...base, eyebrow: 'Now · wait', headline: 'Buzzers opening' }
    case 'buzz:collecting':
      return { ...base, eyebrow: 'Now · buzzes are coming in', headline: r.order[0]?.name ?? 'Buzzes', plate: 'The floor is decided in a moment.' }
    case 'idle:finale':
      if (moves.wait) return { ...base, eyebrow: 'Now · the podium is running', headline: 'Finale', plate: 'A stray tap cannot cut the podium.' }
      return {
        ...base, eyebrow: 'Done · the night is over', headline: 'Good night',
        sub: 'The recap is saved. Scores stay up until you choose.',
        plate: 'Ending a night is never one stray tap.',
        then: 'Z takes back a new night.',
      }
  }

  if (r.phase === 'ARMED') {
    const silent = now - r.armedAt
    const stall = stalled(state, now)
    const out = state.players.filter((p) => r.lockedOut.includes(p.id) || (!!p.teamId && r.lockedOut.includes(p.teamId))).map((p) => p.name)
    const rebound = out.length > 0 || !!r.award
    return {
      ...base,
      eyebrow: stall ? 'Now · a long silence' : state.readingActive ? 'Now · the box is reading' : rebound ? 'Now · the rest of the room has the floor' : 'Now · the room has the floor',
      headline: stall ? `No buzz for ${Math.floor(silent / 1000)} s` : state.readingActive ? 'Reading' : moves.wait?.title ?? 'Buzzers open',
      then: stall ? 'Time up shows the answer and scores no one.' : '',
      sub: stall ? 'The room can still buzz; a buzz brings up Correct and Wrong.'
        : rebound && out.length ? `${listed(out)} ${out.length === 1 ? 'is' : 'are'} out. ${listed(stillIn(state)) || 'Nobody'} can still buzz.` : '',
      plate: 'Space is back at the first buzz.', stall,
    }
  }

  if (state.readingActive && moves.wait) return { ...base, plate: 'The buzzers open once it is read.' }
  if (id === 'next') return { ...base, eyebrow: 'Done · this question', headline: 'Question settled', facts: answer }
  if (id === 'read' || id === 'arm') {
    const seated = state.duel?.seated
    const list = state.setlist
    const block = list?.blocks[list.at]
    return {
      ...base,
      eyebrow: seated ? 'Now · the pair is seated' : 'Now · between questions',
      headline: seated ? seated.map((k) => nameOf(state, k)).join(' vs ') : q && !q.now ? `Question ${(state.desk?.question?.index ?? 0) + 1} ready` : id === 'read' ? 'Question ready' : 'Ready to arm',
      sub: seated ? 'They stay seated for every question until you cancel the duel.'
        : id === 'read' ? 'The box reads it and opens the buzzers.' : 'Arm opens the buzzers. You read the question.',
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
  if (r.correct !== undefined) for (const [id, pick] of Object.entries(r.picks ?? {})) if (pick === r.correct) set(id, 'correct', 'gold')
  if (r.phase !== 'IDLE') r.order.forEach((b, i) => set(b.playerId, i === 0 ? 'answering' : `buzzed +${b.deltaMs} ms`, i === 0 ? 'floor' : 'cold'))
  for (const p of state.players) if (r.lockedOut.includes(p.id) || duel?.missed.includes(p.id)) set(p.id, 'out', 'out')
  if (r.phase === 'ARMED' && (r.kind === 'choice' || r.closesAt !== undefined || r.guessing) && (r.choices || r.guessing)) {
    const picking = !!r.choices && !r.guessing
    for (const id of pickers(state)) {
      const got = picking ? r.picks?.[id] : r.guesses?.[id]
      if (got === undefined) set(id, picking ? 'no pick yet' : 'no guess yet', 'wait')
      else set(id, picking ? 'picked' : `guess ${got}`, 'done')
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
    count: state.players.length ? `${connected} of ${state.players.length} here` : '0 joined',
    column: readying ? 'ready' : !rows.some((row) => row.score !== null) ? '' : live ? unit ?? '' : 'score',
    rows,
  }
}
