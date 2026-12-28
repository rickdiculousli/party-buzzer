import { randomInt, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { resolveBuzzes, type RawBuzz, type Resolved } from './resolve.ts'
import { applyHostAction, mergeSound } from './state.ts'
import { buzzBlockReason, reactBlockReason } from './eligibility.ts'
import { ANSWERS, answerBlockReason, answerers, everyoneAnswers, type AnswerMsg, type AnswerOpen, type AnswerValue } from '../shared/answers.ts'
import { PIN_REDACTED } from '../shared/pin.ts'
import { dropRocks } from '../shared/landslide.ts'
import { indexOf, lookupName, nameCount, type NameHint, type NameIndex, type NameItem, type NamePeekMsg } from '../shared/name.ts'
import { redactLink, turnLink } from '../shared/link.ts'
import { bump, leaderValue, lockedPlayerIds, scoreKey } from '../shared/scoring.ts'
import { catalog, moduleFor } from './modes/index.ts'
import { useItem } from './items.ts'
import { duelAct, duelCatalog } from './duel.ts'
import { listPacks, packSizes } from './packs.ts'
import { listSetlists, readSetlist, writeSetlist } from './setlists.ts'
import { clueBlockReason, refuses } from '../shared/legality.ts'
import { arrivalBlocksPlay, arrivalPresentation, endLobby, introductionLine, practiceAllowed } from '../shared/arrival.ts'
import { READY_FALLBACK_MS, READY_SHOWN_MS, beginFor, everyoneReady } from './night.ts'
import { isPenalty, COLLECT_MS, QUIZ_REACT_LABEL, REACT_COOLDOWN_MS, type QuizReactKind } from '../shared/protocol.ts'
import { makeTracer, type Tracer } from './trace.ts'
import { gameSnapshot, restoreGame, type GameSnapshot } from './snapshot.ts'
import { mergeKey, undoLabel, type ReaderSnapshot, type UndoEntry, type UndoStep } from './undo.ts'
import { goOf } from '../shared/go.ts'
import { nightFacts } from './ledger.ts'
import { closeBlock } from './setlist.ts'
import { scoresLeft } from '../shared/wall.ts'
import { nextHue } from '../shared/hues.ts'
import { MINIGAMES } from './minigames/registry.ts'
import type { MinigameRuntime } from './minigames/runtime.ts'
import type {
  ClientMsg, DeskQuestion, DeskView, HostPanelView, MinigameFrame, NightFact, PlayerId, RecentWrong, Role, ServerMsg, State, ReadingUpdate, HostAction, ActionResult,
} from '../shared/protocol.ts'

export type Conn = {
  id: string
  role?: Role
  playerId?: PlayerId
  canHost?: boolean
  send: (msg: ServerMsg, json?: string) => void
  sendBinary?: (data: Uint8Array) => void
}

type Encoded = [ServerMsg, string]
const encode = (msg: ServerMsg): Encoded => [msg, JSON.stringify(msg)]

const UNDO_DEPTH = 20

const RESETS = new Set(['arm', 'wrong', 'correct', 'next', 'resetRound', 'undo', 'prepareMinigame', 'startMinigame', 'cancelMinigame', 'closeMinigame'])

const REVEAL_MS = 150

export type ReaderControls = {
  select(name: string): Promise<void>
  start(): void
  carryOn(): void
  pause(): void
  resume(): void
  stop(): void
  rewind(): void
  closeChoice(): void
  announce(text: string): void
  deskQuestion?(): DeskQuestion | undefined
  snapshot?(): ReaderSnapshot
  restore?(snap: ReaderSnapshot): void
  advanceFromOverride?(): void
  canRewindQuestion?(): boolean
  rewindQuestion?(): boolean
}

export type JudgeControls = {
  pause(): void
  resume(): void
  setTalking?(playerId: PlayerId, active: boolean): void
}

export type HubOpts = {
  revealMs?: number
  collectMs?: number
  onChange?: (state: State) => void
  packDir?: string
  setlistDir?: string
  reader?: ReaderControls
  tracePath?: string
  tracer?: Tracer
  hostPin?: string
}

export class Hub {
  readonly state: State
  readonly hostPin: string
  private conns = new Set<Conn>()
  private pending: RawBuzz[] = []
  private history: UndoEntry[] = []
  private steps = 0
  private changes = 0
  private mergeAt = -1
  private removed = new Set<PlayerId>()
  private timer: NodeJS.Timeout | undefined
  private revealTimer: NodeJS.Timeout | undefined
  private revealDueAt: number | undefined
  private settleDueAt: number | undefined
  private pausedRevealMs: number | undefined
  private pausedSettleMs: number | undefined
  private pausedDeadlines: {
    armedAt?: number
    closesAt?: number
    climbAt?: number
    settledAt?: number
    penaltyAt?: number
    answerAt?: number
    linkAt?: number
    linkNextAt?: number
    revealFrom?: number
    revealUntil?: number
    revealHeldAt?: number
    judgeUntil?: number
    scoresBeatAt?: number
    spentAt?: number
  } | undefined
  private resumeReader = false
  private announceTimer: NodeJS.Timeout | undefined
  private revealed = false
  private revealMs: number
  private collectMs: number
  private onChange: (state: State) => void
  private reader: ReaderControls | undefined
  private judge: JudgeControls | undefined
  private setlistDir: string | undefined
  private trace: Tracer
  private restoring = false
  private minigame: MinigameRuntime | undefined
  private practiceSeq = 0
  private reactSeq = 0
  private reactedAt = new Map<PlayerId, number>()
  private drafts = new Map<PlayerId, AnswerMsg>()
  private nameList: { questionId: string; items: NameItem[]; index: NameIndex } | undefined
  private night = new Map<'intro' | 'ready' | 'set' | 'results', { key: string; handle?: NodeJS.Timeout; fired: boolean; dueAt: number; remainingMs?: number; fire: (key: string) => void }>()
  private nightBusy = false
  private opening = false
  private nightDirty = false
  private ledgerSent = new WeakMap<Conn, { facts: NightFact[] | undefined; length: number | undefined }>()
  private frameSent = new WeakMap<Conn, string>()

  constructor(state: State, opts: HubOpts = {}) {
    this.state = state
    this.hostPin = opts.hostPin ?? String(randomInt(1000, 10000))
    this.state.games = catalog()
    this.state.duelRules = duelCatalog()
    this.state.packs = opts.packDir ? listPacks(opts.packDir) : []
    this.state.packSizes = opts.packDir ? packSizes(opts.packDir, this.state.packs) : {}
    this.setlistDir = opts.setlistDir
    this.state.setlists = opts.setlistDir ? listSetlists(opts.setlistDir) : []
    this.revealMs = opts.revealMs ?? REVEAL_MS
    this.collectMs = opts.collectMs ?? COLLECT_MS
    this.onChange = opts.onChange ?? (() => {})
    this.reader = opts.reader
    this.trace = opts.tracer ?? (opts.tracePath ? makeTracer(opts.tracePath) : () => {})
  }

  add(conn: Conn): void {
    this.conns.add(conn)
  }

  remove(conn: Conn): void {
    if (!this.conns.delete(conn)) return
    const player = this.state.players.find((p) => p.id === conn.playerId)
    if (player && !this.online(player.id)) player.connected = false
    this.changed('leave')
  }

  private online(playerId: PlayerId): boolean {
    return [...this.conns].some((c) => c.playerId === playerId)
  }

  setOnChange(fn: (state: State) => void): void {
    this.onChange = fn
  }

  setReader(reader: ReaderControls): void {
    this.reader = reader
  }

  setJudge(judge: JudgeControls): void {
    this.judge = judge
  }

  setMinigameRuntime(runtime: MinigameRuntime): void {
    this.minigame = runtime
  }

  send(conn: Conn, msg: ClientMsg): void {
    this.handle(conn, msg)
  }

  handle(conn: Conn, msg: ClientMsg): void {
    if (msg.t !== 'hello' && msg.t !== 'ping' && conn.playerId && !this.state.players.some((p) => p.id === conn.playerId)) return
    switch (msg.t) {
      case 'hello':
        if (msg.role !== 'player' && msg.role !== 'host' && msg.role !== 'board') return
        conn.role = msg.role
        if (msg.role === 'player') {
          if (typeof msg.pin === 'string') {
            const ok = msg.pin.trim() === this.hostPin
            conn.canHost = ok
            conn.send({ t: 'hostAuth', ok })
          }
          this.join(conn, msg.playerId, msg.name, msg.rejoin)
        } else {
          this.ledgerSent.delete(conn)
          if (msg.role === 'host' && this.minigame?.checkPacks()) this.changed('packs')
          this.sendState(msg.role === 'board' ? [...this.conns].filter((c) => c === conn || c.role === 'host' || c.canHost) : [conn])
        }
        if (this.minigame) {
          if (msg.role === 'board' && conn.sendBinary) {
            const bin = this.minigame.boardBinaryFrame()
            if (bin) {
              conn.sendBinary(bin)
              return
            }
          }
          if (msg.role === 'player' && this.minigame.boardBinaryTo(conn.playerId)) {
            const bin = this.minigame.boardBinaryFrame()
            if (bin) conn.sendBinary?.(bin)
          }
          const frame = this.minigame.frameFor(msg.role, conn.playerId)
          if (frame) this.sendMinigameFrame(conn, frame, false)
        }
        return

      case 'unlockHost': {
        if (conn.role !== 'player') return
        const ok = typeof msg.pin === 'string' && msg.pin.trim() === this.hostPin
        if (ok) conn.canHost = true
        conn.send({ t: 'hostAuth', ok })
        if (ok) this.sendState([conn])
        return
      }

      case 'lockHost':
        if (conn.role !== 'player') return
        conn.canHost = false
        conn.send({ t: 'hostAuth', ok: false })
        this.sendState([conn])
        return

      case 'ping':
        conn.send({ t: 'pong', t0: msg.t0, serverTime: Date.now() })
        return

      case 'buzz':
        this.buzz(conn, msg.at, msg.attemptId)
        return

      case 'host':
        if (conn.role !== 'host' && !conn.canHost) return
        conn.send({ t: 'actionResult', action: msg.action.a, result: this.dispatch(msg.action) })
        return

      case 'act':
        this.act(conn, msg.act, msg.data)
        return

      case 'practiceBuzz':
        this.practice(conn, msg.lobbyId)
        return

      case 'react':
        this.react(conn, msg.kind)
        return

      case 'talking':
        if (conn.role === 'player' && conn.playerId) this.judge?.setTalking?.(conn.playerId, !!msg.active)
        return

      case 'minigameInput':
        if (conn.role === 'player' && conn.playerId) this.minigame?.input(conn.playerId, msg)
        return

      case 'minigameLobby':
        if (conn.role === 'player' && conn.playerId && this.minigame?.lobby(conn.playerId, msg.change)) {
          this.changed('minigame:lobby')
        }
        return

      case 'minigameTouch': {
        if (conn.role !== 'player' || !conn.playerId || !this.minigame) return
        const audience = this.minigame.touch(conn.playerId, msg)
        if (!audience) return
        const name = this.state.players.find((player) => player.id === conn.playerId)?.name ?? '?'
        const out: ServerMsg = { t: 'minigameTouch', touch: { playerId: conn.playerId, name, target: msg.target, x: msg.x, y: msg.y } }
        for (const other of this.conns) {
          const wanted = other.role === 'board'
            ? audience.board
            : other.role === 'player' && !!other.playerId && audience.players.includes(other.playerId)
          if (wanted) other.send(out)
        }
        return
      }
    }
  }

  dispatch(action: HostAction): ActionResult {
    if (action.a === 'openLobby' || (action.a === 'closeArrival' && this.state.arrival?.kind === 'lobby')) {
      return this.lobby(action)
    }
    if (action.a === 'pause') return this.pauseRoom()
    if (action.a === 'resume') return this.resumeRoom()
    if (action.a === 'undoTo') return this.undoTo(action.id)
    if (action.a === 'overrideCorrect') return this.overrideCorrect(action.undoId)
    if (action.a === 'rewindQuestion') return this.rewindQuestion()
    if (this.state.pausedAt !== undefined && (action.a === 'arm' || action.a === 'rebound' || action.a === 'startMinigame')) {
      this.resumeRoom()
    }
    const wasReading = this.state.readingActive
    let result: ActionResult
    let before: GameSnapshot | undefined
    let dismissedIntro = false
    let raisedIntro = false
    if (action.a === 'undo') {
      result = { status: this.undo() ? 'applied' : 'unchanged' }
    } else if (
      action.a === 'prepareMinigame' || action.a === 'startMinigame' ||
      action.a === 'skipMinigameIntro' || action.a === 'cancelMinigame' || action.a === 'closeMinigame'
    ) {
      before = gameSnapshot(this.state)
      const reason = refuses(this.state, action)
      result = reason ? { status: 'refused', reason } : this.minigame?.host(action) ?? { status: 'unchanged' }
      if (result.status === 'applied') {
        const setlist = this.state.setlist
        const block = setlist && setlist.blocks[setlist.at]?.game === before.minigame?.id ? setlist.at : undefined
        if (action.a === 'closeMinigame' && block !== undefined) {
          applyHostAction(this.state, { a: 'setlistJump', at: block + 1 })
        }
        if (action.a === 'closeMinigame' && before.minigame) {
          closeBlock(this.state, before.minigame.id, { matchId: before.minigame.matchId, block }, Date.now())
        }
        if (action.a === 'prepareMinigame') {
          endLobby(this.state)
          this.stopReaderQuietly()
        }
        if (this.introRaised(before)) {
          raisedIntro = true
          this.stopReaderQuietly()
        }
        if (action.a === 'startMinigame' && this.state.autoMatch !== undefined && before.minigame?.matchId === this.state.autoMatch) {
          this.state.autoMatch = this.state.minigame?.matchId
        }
        if (action.a === 'closeMinigame') delete this.state.autoMatch
        if (this.opening) this.state.autoMatch = this.state.minigame?.matchId
        else if (action.a !== 'skipMinigameIntro') this.remember(action, before)
      }
    } else {
      before = gameSnapshot(this.state)
      if (action.a === 'settleAnswers' && !refuses(this.state, action)) this.commitDrafts(false)
      result = applyHostAction(this.state, action)
      if (result.status === 'applied') {
        if (action.a === 'kick') {
          this.removed.add(action.playerId)
          this.drafts.delete(action.playerId)
        }
        this.remember(action, before)
        if (this.introRaised(before)) {
          raisedIntro = true
          this.stopReaderQuietly()
        }
        dismissedIntro = action.a === 'closeArrival' && before.arrival?.kind === 'introduction'
      }
    }
    if (result.status === 'applied') {
      if (before && action.a !== 'undo') this.state.night?.facts.push(...nightFacts(before, this.state, { action }, Date.now()))
      if (action.a === 'undo' || action.a === 'clearSetlist' || action.a === 'setlistJump') this.nightClear(action.a !== 'undo')
      if (RESETS.has(action.a)) this.clearWindow()
      if (dismissedIntro && beginFor(this.state)?.do === 'prepare') this.nightBegin()
      if ((action.a === 'correct' || (action.a === 'next' && before?.round.questionId)) && !wasReading) {
        this.reader?.advanceFromOverride?.()
      }
      this.changed(`host:${action.a}`)
      if (action.a === 'startMinigame' || action.a === 'skipMinigameIntro') this.broadcastMinigame()
      const shown = this.state.autoplay.on && raisedIntro ? arrivalPresentation(this.state) : null
      if (shown?.kind === 'introduction' && this.state.pausedAt === undefined) this.announceAfterScores(introductionLine(shown), this.state.arrival?.id)
      if (dismissedIntro) this.nightBegin()
      if ((action.a === 'correct' || action.a === 'next') && this.state.autoplay.on && !this.state.readingActive && !this.state.minigame && !arrivalBlocksPlay(this.state)) {
        if (this.state.pausedAt !== undefined) this.resumeReader = true
        else this.reader?.carryOn()
      }
    }
    return result
  }

  private announceAfterScores(line: string, arrivalId: string | undefined): void {
    const say = () => {
      if (this.state.autoplay.on && this.state.arrival?.id === arrivalId) this.reader?.announce(line)
    }
    this.announceClear()
    const wait = scoresLeft(this.state.scoresBeat, Date.now())
    if (wait <= 0) return say()
    this.announceTimer = setTimeout(() => {
      this.announceTimer = undefined
      say()
    }, wait)
    this.announceTimer.unref?.()
  }

  private announceClear(): void {
    clearTimeout(this.announceTimer)
    this.announceTimer = undefined
  }

  private remember(step: UndoStep, before: GameSnapshot, readerOverride?: ReaderSnapshot): void {
    const merge = mergeKey(step)
    const top = this.history.at(-1)
    const untouched = this.changes === this.mergeAt
    this.mergeAt = this.changes + 1
    if (merge && top?.merge === merge && untouched) {
      top.label = undoLabel(step, top.snapshot, this.state)
      return
    }
    const leader = step.a === 'wrong' ? before.round.order[0] : undefined
    const wrongMeta = leader && step.a === 'wrong'
      ? {
          questionId: before.round.questionId,
          playerId: leader.playerId,
          name: leader.name,
          ...(before.round.spoken?.transcript && { transcript: before.round.spoken.transcript }),
          points: leaderValue(before.round),
          neg: step.neg,
        }
      : undefined
    const reader = readerOverride ?? this.reader?.snapshot?.()
    this.history.push({
      id: ++this.steps,
      snapshot: before,
      label: undoLabel(step, before, this.state),
      step: step.a,
      merge,
      ...(reader && { reader }),
      ...(wrongMeta && { wrongMeta }),
    })
    if (this.history.length > UNDO_DEPTH) this.history.shift()
  }

  private introRaised(before: GameSnapshot): boolean {
    const intro = this.state.arrival
    return intro?.kind === 'introduction' && intro.id !== before.arrival?.id
  }

  fragmentEnded(questionId: string, completed: number): void {
    const round = this.state.round
    if (!questionId || round.questionId !== questionId || round.phase !== 'ARMED') return
    if (moduleFor(this.state.game.id).onFragmentEnd?.(this.state, completed, Date.now())) {
      this.changed('fragment:end')
    }
  }

  private unknownActs = new Set<string>()

  private act(conn: Conn, name: string, data: unknown): void {
    if (name === 'useItem') {
      if (!conn.playerId || this.state.pausedAt !== undefined) return
      if (useItem(this.state, conn.playerId, data)) {
        const used = (data ?? {}) as Record<string, unknown>
        this.state.night?.facts.push(...nightFacts(this.state, this.state, {
          item: {
            itemId: String(used.itemId),
            playerId: conn.playerId,
            targetId: typeof used.targetId === 'string' ? used.targetId : undefined,
          },
        }, Date.now()))
        if (this.revealed) this.publish()
        this.changed('item')
      }
      return
    }
    if (name.startsWith('duel')) {
      if (!conn.playerId || this.state.pausedAt !== undefined || arrivalBlocksPlay(this.state)) return
      if (duelAct(this.state, conn.playerId, name, data)) this.changed('duel')
      return
    }
    if (name === 'namePeek') {
      const round = this.state.round
      const msg = data as NamePeekMsg | null
      if (!conn.playerId || this.state.pausedAt !== undefined || !this.state.readingActive || !msg) return
      if (round.kind !== 'name' || round.window === undefined || round.truth !== undefined) return
      if (msg.questionId !== round.questionId || msg.window !== round.window) return
      if (typeof msg.seq !== 'number' || typeof msg.text !== 'string') return
      if (round.closesAt !== undefined && Date.now() >= round.closesAt) return
      if (!answerers(this.state).includes(conn.playerId) || this.nameList?.questionId !== round.questionId) return
      const res = lookupName(msg.text, this.nameList.index, round.named?.claims ?? [], false)
      const hint: NameHint = {
        questionId: round.questionId,
        window: round.window,
        seq: msg.seq,
        ...(res.kind === 'offer' ? { match: res.item, ...(res.longer && { longer: true as const }) } : {}),
        ...(res.kind === 'taken' ? { taken: { item: res.item, by: res.by } } : {}),
      }
      conn.send({ t: 'nameHint', hint })
      return
    }
    if (name === 'answer') {
      const round = this.state.round
      const msg = data as AnswerMsg | null
      if (!conn.playerId || this.state.pausedAt !== undefined || !msg || answerBlockReason(this.state, conn.playerId, msg)) return
      if (round.kind === 'name') {
        if (!this.state.readingActive || typeof msg.text !== 'string' || !round.named || this.nameList?.questionId !== round.questionId) return
        const seq = typeof msg.seq === 'number' ? msg.seq : 0
        const res = lookupName(msg.text, this.nameList.index, round.named.claims, true)
        if (res.kind === 'offer') {
          round.named = { ...round.named, claims: [...round.named.claims, { item: res.item, by: conn.playerId }] }
          round.answers = { ...round.answers, [conn.playerId]: nameCount(round.named, conn.playerId) }
          conn.send({ t: 'nameHint', hint: { questionId: round.questionId, window: round.window!, seq, claimed: res.item } })
          this.changed('answer')
        } else if (res.kind === 'taken') {
          conn.send({ t: 'nameHint', hint: { questionId: round.questionId, window: round.window!, seq, taken: { item: res.item, by: res.by } } })
        } else {
          conn.send({ t: 'nameHint', hint: { questionId: round.questionId, window: round.window!, seq } })
        }
        return
      }
      this.drafts.delete(conn.playerId)
      if (msg.value === null) return
      if (msg.draft) {
        this.drafts.set(conn.playerId, msg)
        return
      }
      this.recordAnswer(conn.playerId, msg.value)
      this.changed('answer')
      return
    }
    if (name === 'sound') {
      if (conn.role !== 'host' && conn.role !== 'board' && !conn.canHost) return
      const sound = mergeSound(this.state.sound, data)
      if (isDeepStrictEqual(sound, this.state.sound)) return
      this.state.sound = sound
      this.changed('act:sound')
      return
    }
    if (conn.canHost && ['closeChoice', 'read', 'pauseRead', 'resumeRead', 'stopRead', 'rewindRead'].includes(name)) {
      if (name === 'closeChoice') {
        if (this.state.pausedAt !== undefined) this.resumeRoom()
        this.reader?.closeChoice()
      } else if (name === 'read') {
        if (arrivalBlocksPlay(this.state)) return
        if (this.state.pausedAt !== undefined) this.resumeRoom()
        this.reader?.start()
      } else if (name === 'pauseRead') {
        if (this.state.round.window === undefined) this.reader?.pause()
        else this.pauseRoom()
      } else if (name === 'resumeRead') {
        if (this.state.pausedAt === undefined) this.reader?.resume()
        else this.resumeRoom()
      } else if (name === 'stopRead') this.reader?.stop()
      else if (name === 'rewindRead') this.reader?.rewind()
      this.changed(`act:${name}`)
      return
    }
    if (conn.role !== 'host') return
    const round = this.state.round
    if (name === 'fragment' && typeof data === 'string') {
      round.fragments = [...(round.fragments ?? []), data]
    } else if (name === 'extend' && typeof data === 'string') {
      const f = round.fragments
      if (f?.length && data.length > f[f.length - 1].length) {
        round.fragments = [...f.slice(0, -1), data]
      }
    } else if (name === 'whole' && typeof data === 'string') {
      round.whole = data
    } else if (name === 'image' && typeof data === 'string') {
      round.image = data
    } else if (name === 'nameList' && Array.isArray(data)) {
      const items = data as NameItem[]
      this.nameList = { questionId: round.questionId, items, index: indexOf(items) }
      return
    } else if (name === 'openAnswers' && everyoneAnswers(round.kind)) {
      const opening = data as AnswerOpen
      const { window, choices, unit, plain, closesAt, named } = opening
      Object.assign(round, { window, ...(choices && { choices }), ...(unit && { unit }), ...(plain && { plain }), ...(closesAt !== undefined && { closesAt }), ...(named && { named }) }, ANSWERS[round.kind].open?.(round, opening, answerers(this.state), Date.now()))
    } else if (name === 'rocks' && typeof data === 'number') {
      if (!round.climb) return
      round.closesAt = Math.min(round.closesAt ?? Infinity, Date.now())
      round.climb = dropRocks(round.climb, round.answers ?? {}, answerers(this.state), data, Date.now())
    } else if (name === 'turnLink' && round.link) {
      const d = data as { cards?: string[]; nextAt?: number; fast?: true } | undefined
      if (d?.cards) round.link = turnLink(round.link, d.cards, Date.now(), d.nextAt, d.fast)
    } else if (name === 'closesAt') {
      if (typeof data === 'number') round.closesAt = data
      else delete round.closesAt
    } else if (name === 'closeChoice') {
      if (this.state.pausedAt !== undefined) this.resumeRoom()
      this.reader?.closeChoice()
    } else if (name === 'revealAnswer' && typeof data === 'string') {
      const at = this.state.pausedAt ?? Date.now()
      round.answer = data
      round.answerAt ??= at
      if (!round.award || isPenalty(round.award)) round.settledAt ??= at
    } else if (name === 'judgeWindow') {
      const d = data as { until?: number; checking?: boolean; final?: boolean } | undefined
      if (d) {
        round.judge = {
          ...(typeof d.until === 'number' && { until: d.until }),
          ...(d.checking && { checking: true as const }),
          ...(d.final && { final: true as const }),
        }
      } else {
        delete round.judge
      }
    } else if (name === 'spoken') {
      round.spoken = (data ?? undefined) as State['round']['spoken']
    } else if (name === 'reading') {
      const update = data as ReadingUpdate | undefined
      this.state.reading = update?.progress
      this.state.readingActive = update?.active ?? false
      if (this.state.readingActive) {
        endLobby(this.state)
        delete this.state.typed
      }
    } else if (name === 'selectPack' && typeof data === 'string') {
      if (this.state.round.phase !== 'IDLE') return
      this.reader?.select(data).catch((e) => console.warn(`[hub] selectPack failed: ${e}`))
    } else if (name === 'typeClue' && typeof data === 'string') {
      const text = data.trim()
      if (clueBlockReason(this.state) || text === (this.state.typed ?? '')) return
      if (text) this.state.typed = text
      else delete this.state.typed
    } else if (name === 'saveWrongSpoken' && typeof data === 'boolean') {
      if (data === !!this.state.saveWrongSpoken) return
      if (data) this.state.saveWrongSpoken = true
      else delete this.state.saveWrongSpoken
    } else if (name === 'read') {
      if (arrivalBlocksPlay(this.state)) return
      if (this.state.pausedAt !== undefined) this.resumeRoom()
      this.reader?.start()
    } else if (name === 'pauseRead') {
      if (round.window === undefined) this.reader?.pause()
      else this.pauseRoom()
    } else if (name === 'resumeRead') {
      if (this.state.pausedAt === undefined) this.reader?.resume()
      else this.resumeRoom()
    } else if (name === 'stopRead') {
      this.reader?.stop()
    } else if (name === 'rewindRead') {
      this.reader?.rewind()
    } else if (name === 'saveSetlist' && typeof data === 'string') {
      if (!this.setlistDir || !this.state.setlist) return
      try {
        writeSetlist(this.setlistDir, data, this.state.setlist.blocks)
      } catch (e) {
        console.warn(`[hub] saveSetlist failed: ${e}`)
        return
      }
      this.state.setlists = listSetlists(this.setlistDir)
    } else if (name === 'loadSetlist' && typeof data === 'string') {
      conn.send({ t: 'actionResult', action: 'loadSetlist', result: this.loadSetlist(data) })
      return
    } else {
      const handled = moduleFor(this.state.game.id).onAct?.(this.state, name, data) ?? false
      if (!handled) {
        if (!this.unknownActs.has(name)) {
          this.unknownActs.add(name)
          console.warn(`[hub] unknown act "${name}" — dropped`)
        }
        return
      }
    }
    this.changed(`act:${name}`)
  }

  private lobby(action: HostAction): ActionResult {
    const reason = refuses(this.state, action)
    if (reason) return { status: 'refused', reason }
    if (action.a === 'openLobby') {
      if (this.state.arrival?.kind === 'lobby') return { status: 'unchanged' }
      this.state.arrival = { kind: 'lobby', id: randomUUID(), testedPlayerIds: [] }
      delete this.state.scoresBeat
      this.practiceSeq = 0
    } else {
      delete this.state.arrival
    }
    this.trace(`host:${action.a}`, this.state)
    this.broadcast()
    return { status: 'applied' }
  }

  private practice(conn: Conn, lobbyId: unknown): void {
    const playerId = conn.playerId
    const lobby = this.state.arrival
    if (conn.role !== 'player' || !playerId || !this.conns.has(conn) || typeof lobbyId !== 'string') return
    if (lobby?.kind !== 'lobby' || !practiceAllowed(this.state, playerId, lobbyId)) return
    if (!lobby.testedPlayerIds.includes(playerId)) {
      lobby.testedPlayerIds = [...lobby.testedPlayerIds, playerId]
      this.broadcast()
    }
    const out: ServerMsg = { t: 'practiceBuzz', receipt: { lobbyId, seq: ++this.practiceSeq, playerId } }
    for (const other of this.conns) if (other.role) other.send(out)
  }

  private react(conn: Conn, kind: unknown): void {
    const playerId = conn.playerId
    if (conn.role !== 'player' || !playerId || !this.conns.has(conn)) return
    if (typeof kind !== 'string' || !(kind in QUIZ_REACT_LABEL)) return
    if (reactBlockReason(this.state, playerId)) return
    const now = Date.now()
    const last = this.reactedAt.get(playerId)
    if (last !== undefined && now - last < REACT_COOLDOWN_MS) return
    this.reactedAt.set(playerId, now)
    const receipt = { questionId: this.state.round.questionId, seq: ++this.reactSeq, playerId, kind: kind as QuizReactKind }
    const out: ServerMsg = { t: 'reaction', receipt }
    for (const other of this.conns) if (other.role === 'board') other.send(out)
  }

  private loadSetlist(name: string): ActionResult {
    const reason = refuses(this.state, { a: 'setSetlist', blocks: [] })
    if (reason) return { status: 'refused', reason }
    if (!this.setlistDir) return { status: 'failed', message: 'Saved setlists are unavailable.' }
    try {
      const blocks = readSetlist(this.setlistDir, name)
      if (!blocks.length) return { status: 'failed', message: 'This setlist has no playable blocks.' }
      return this.dispatch({ a: 'setSetlist', blocks })
    } catch (e) {
      console.warn(`[hub] loadSetlist failed: ${e}`)
      return { status: 'failed', message: 'The setlist could not be loaded.' }
    }
  }

  private join(conn: Conn, playerId: PlayerId | undefined, name?: string, rejoin = false): void {
    const id = playerId ?? conn.playerId
    let player = id ? this.state.players.find((p) => p.id === id) : undefined

    if (!player && id && this.removed.has(id) && !rejoin) {
      conn.playerId = id
      this.sendState([conn])
      return
    }
    if (id) this.removed.delete(id)
    if (!player) {
      player = {
        id: playerId ?? randomUUID(),
        name: name?.trim() || 'Player',
        hue: nextHue(this.state.players.map((p) => p.hue)),
        connected: true,
      }
      this.state.players.push(player)
      this.state.scores[player.id] ??= 0
    } else {
      player.connected = true
      if (name?.trim()) player.name = name.trim()
      if (this.state.round.kind === 'pin' && this.state.round.answers?.[player.id] === undefined) {
        this.drafts.delete(player.id)
      }
    }

    conn.playerId = player.id
    conn.send({ t: 'welcome', playerId: player.id, serverTime: Date.now() })
    this.changed('join')
  }

  private buzz(conn: Conn, at: number, attemptId: string): void {
    const round = this.state.round
    if (!conn.playerId || this.state.pausedAt !== undefined) return
    if (round.phase !== 'ARMED' && round.phase !== 'COLLECTING') return
    if (attemptId !== round.attemptId) return

    const arrivedAt = Date.now()
    if (arrivedAt < round.armedAt) return

    if (round.buzzable && !round.buzzable.includes(conn.playerId)) return

    if (lockedPlayerIds(this.state).includes(conn.playerId)) return

    if (buzzBlockReason(this.state, conn.playerId)) return

    this.pending.push({ playerId: conn.playerId, at: Number.isFinite(at) ? at : arrivedAt, arrivedAt })

    if (round.phase === 'ARMED') {
      round.phase = 'COLLECTING'
      delete round.spoken
      this.revealDueAt = arrivedAt + this.revealMs
      this.revealTimer = setTimeout(() => this.reveal(), this.revealMs)
      this.revealTimer.unref?.()
      this.settleDueAt = arrivedAt + this.collectMs
      this.timer = setTimeout(() => this.settle(), this.collectMs)
      this.timer.unref?.()
    }
    if (this.revealed) this.publish()
    this.changed('buzz')
  }

  private entry(b: Resolved) {
    return {
      playerId: b.playerId,
      name: this.state.players.find((p) => p.id === b.playerId)?.name ?? '?',
      at: b.at,
      deltaMs: b.deltaMs,
    }
  }

  private publish(): void {
    const round = this.state.round
    const excluded = lockedPlayerIds(this.state)
    const frozen = new Set(
      this.state.effects
        .filter((e) => e.kind === 'frozen' && e.attemptId === round.attemptId)
        .map((e) => e.playerId),
    )
    round.order = resolveBuzzes(this.pending, round.armedAt, [...excluded, ...frozen]).map(
      (b) => this.entry(b),
    )
    const steal = this.state.effects.find(
      (e) => e.kind === 'steal' && e.attemptId === round.attemptId,
    )
    if (steal && !frozen.has(steal.playerId) && !excluded.includes(steal.playerId)) {
      const name =
        this.state.players.find((p) => p.id === steal.playerId)?.name ?? '?'
      const at = round.reveal
        ? (round.order.find((b) => b.playerId === steal.playerId) ?? round.order[0])?.at ?? round.armedAt
        : round.armedAt
      round.order = [
        { playerId: steal.playerId, name, at, deltaMs: 0 },
        ...round.order.filter((b) => b.playerId !== steal.playerId),
      ].map((b) => ({ ...b, deltaMs: Math.max(0, Math.round(b.at - at)) }))
    }
    round.total = round.order.length
  }

  private reveal(): void {
    this.revealTimer = undefined
    this.revealed = true
    this.publish()
    this.changed('reveal')
  }

  private settle(): void {
    clearTimeout(this.revealTimer)
    this.revealTimer = undefined
    this.timer = undefined
    this.state.round.phase = 'LOCKED'
    this.revealed = true
    this.publish()
    this.pending = []
    this.changed('settle')
  }

  private restoreEntry(entry: UndoEntry): void {
    this.restoring = true
    try {
      this.reader?.stop()
      this.minigame?.stop()
      restoreGame(this.state, entry.snapshot)
      if (entry.reader) this.reader?.restore?.(entry.reader)
      for (const player of this.state.players) player.connected = this.online(player.id)
    } finally {
      this.restoring = false
    }
  }

  private undo(): boolean {
    const prev = this.history.pop()
    if (!prev) return false
    this.restoreEntry(prev)
    return true
  }

  private undoTo(id: number): ActionResult {
    const idx = this.history.findIndex((entry) => entry.id === id)
    if (idx === -1) return { status: 'refused', reason: 'no-undo-step' }
    const target = this.history[idx]
    this.history.length = idx
    this.restoreEntry(target)
    this.clearWindow()
    this.nightClear(false)
    this.changed('host:undoTo')
    return { status: 'applied' }
  }

  private overrideCorrect(undoId: number): ActionResult {
    const idx = this.history.findIndex((entry) => entry.id === undoId && entry.step === 'wrong')
    if (idx === -1) return { status: 'refused', reason: 'no-undo-step' }
    const target = this.history[idx]
    const wasAutoplay = this.state.autoplay.on
    const wasPaused = this.state.pausedAt !== undefined
    this.history.length = idx
    this.restoreEntry(target)
    delete this.state.round.spoken
    this.clearWindow()
    this.nightClear(false)
    const answer = this.reader?.deskQuestion?.()?.answer
    const result = this.dispatch({ a: 'correct' })
    if (result.status !== 'applied') return result
    if (answer && !this.state.round.answer) {
      this.state.round.answer = answer
      this.state.round.answerAt ??= this.state.pausedAt ?? Date.now()
      this.broadcast()
    }
    this.reader?.advanceFromOverride?.()
    if (wasPaused) {
      if (wasAutoplay) this.resumeReader = true
    } else if (wasAutoplay && !this.state.minigame && !arrivalBlocksPlay(this.state)) {
      this.reader?.carryOn()
    }
    return result
  }

  private rewindQuestion(): ActionResult {
    if (this.state.minigame) return { status: 'refused', reason: 'minigame-active' }
    if (arrivalBlocksPlay(this.state)) return { status: 'refused', reason: 'introduction-active' }
    if (!this.reader?.canRewindQuestion?.()) return { status: 'refused', reason: 'no-pack' }
    const before = gameSnapshot(this.state)
    const readerSnap = this.reader.snapshot?.()
    const qid = this.state.round.questionId
    let ok = false
    this.restoring = true
    try {
      ok = !!this.reader.rewindQuestion?.()
      if (!ok) return { status: 'refused', reason: 'no-pack' }
      if (qid) {
        const armIdx = this.history.findLastIndex((entry) => entry.step === 'arm' && entry.snapshot.round.questionId !== qid)
        if (armIdx !== -1 && (this.state.round.award || this.state.round.lockedOut.length > 0 || this.state.round.truth !== undefined)) {
          const armSnap = this.history[armIdx]
          restoreGame(this.state, armSnap.snapshot)
          for (const player of this.state.players) player.connected = this.online(player.id)
        }
      }
    } finally {
      this.restoring = false
    }
    applyHostAction(this.state, { a: 'resetRound' })
    this.remember({ a: 'rewindQuestion' }, before, readerSnap)
    this.clearWindow()
    this.nightClear(false)
    this.changed('host:rewindQuestion')
    if (this.state.pausedAt !== undefined) {
      this.resumeReader = true
    } else {
      this.reader.carryOn()
    }
    return { status: 'applied' }
  }

  private pauseRoom(): ActionResult {
    if (this.state.pausedAt !== undefined) return { status: 'unchanged' }
    const at = Date.now()
    this.state.pausedAt = at
    const r = this.state.round
    this.pausedDeadlines = {
      armedAt: (r.phase === 'ARMED' || r.phase === 'COLLECTING') && r.armedAt > at ? r.armedAt : undefined,
      closesAt: r.closesAt,
      climbAt: r.climb?.at,
      settledAt: r.settledAt,
      penaltyAt: r.penaltyAt,
      answerAt: r.answerAt,
      linkAt: r.link?.at,
      linkNextAt: r.link?.nextAt,
      revealFrom: r.reveal?.from,
      revealUntil: r.reveal?.until,
      revealHeldAt: r.reveal?.heldAt,
      judgeUntil: r.judge?.until,
      scoresBeatAt: this.state.scoresBeat?.at,
      spentAt: this.state.setlist?.spentAt,
    }
    this.resumeReader = this.state.readingActive
    if (this.revealTimer && this.revealDueAt !== undefined) {
      this.pausedRevealMs = Math.max(0, this.revealDueAt - at)
      clearTimeout(this.revealTimer)
      this.revealTimer = undefined
      this.revealDueAt = undefined
    }
    if (this.timer && this.settleDueAt !== undefined) {
      this.pausedSettleMs = Math.max(0, this.settleDueAt - at)
      clearTimeout(this.timer)
      this.timer = undefined
      this.settleDueAt = undefined
    }
    for (const entry of this.night.values()) {
      if (entry.handle) {
        clearTimeout(entry.handle)
        entry.handle = undefined
        entry.remainingMs = Math.max(0, entry.dueAt - at)
      }
    }
    this.announceClear()
    this.reader?.pause()
    this.judge?.pause()
    this.changed('host:pause')
    return { status: 'applied' }
  }

  private resumeRoom(): ActionResult {
    if (this.state.pausedAt === undefined) return { status: 'unchanged' }
    const pausedAt = this.state.pausedAt
    const saved = this.pausedDeadlines
    this.pausedDeadlines = undefined
    const now = Date.now()
    const delta = Math.max(0, now - pausedAt)
    delete this.state.pausedAt
    const r = this.state.round
    if ((r.phase === 'ARMED' || r.phase === 'COLLECTING') && r.armedAt > pausedAt) {
      r.armedAt = saved?.armedAt === r.armedAt ? r.armedAt + delta : now + 300
    }
    if (r.closesAt !== undefined && saved?.closesAt === r.closesAt) r.closesAt += delta
    if (r.climb && saved?.climbAt === r.climb.at) r.climb = { ...r.climb, at: r.climb.at + delta }
    if (r.settledAt !== undefined && (saved?.settledAt === r.settledAt || r.settledAt === pausedAt)) r.settledAt += delta
    if (r.penaltyAt !== undefined && (saved?.penaltyAt === r.penaltyAt || r.penaltyAt === pausedAt)) r.penaltyAt += delta
    if (r.answerAt !== undefined && (saved?.answerAt === r.answerAt || r.answerAt === pausedAt)) r.answerAt += delta
    if (r.link) {
      const shiftAt = saved?.linkAt === r.link.at ? r.link.at + delta : r.link.at
      const shiftNext = r.link.nextAt !== undefined && saved?.linkNextAt === r.link.nextAt ? r.link.nextAt + delta : r.link.nextAt
      if (shiftAt !== r.link.at || shiftNext !== r.link.nextAt) {
        r.link = { ...r.link, at: shiftAt, ...(shiftNext !== undefined && { nextAt: shiftNext }) }
      }
    }
    if (r.reveal && saved?.revealUntil === r.reveal.until) {
      r.reveal = {
        from: r.reveal.from + delta,
        until: r.reveal.until + delta,
        ...(r.reveal.heldAt !== undefined && { heldAt: r.reveal.heldAt + delta }),
      }
    }
    if (r.judge?.until !== undefined && saved?.judgeUntil === r.judge.until) {
      r.judge = { ...r.judge, until: r.judge.until + delta }
    }
    if (this.state.scoresBeat && saved?.scoresBeatAt === this.state.scoresBeat.at) {
      this.state.scoresBeat = { ...this.state.scoresBeat, at: this.state.scoresBeat.at + delta }
    }
    if (this.state.setlist?.spentAt !== undefined && saved?.spentAt === this.state.setlist.spentAt) {
      this.state.setlist.spentAt += delta
    }
    this.minigame?.resume(delta)
    if (r.phase === 'COLLECTING') {
      if (this.pausedRevealMs !== undefined) {
        const ms = this.pausedRevealMs
        this.pausedRevealMs = undefined
        this.revealDueAt = now + ms
        this.revealTimer = setTimeout(() => this.reveal(), ms)
        this.revealTimer.unref?.()
      }
      if (this.pausedSettleMs !== undefined) {
        const ms = this.pausedSettleMs
        this.pausedSettleMs = undefined
        this.settleDueAt = now + ms
        this.timer = setTimeout(() => this.settle(), ms)
        this.timer.unref?.()
      }
    } else {
      this.pausedRevealMs = undefined
      this.pausedSettleMs = undefined
    }
    for (const [slot, entry] of this.night) {
      if (entry.remainingMs === undefined || entry.fired) continue
      const ms = entry.remainingMs
      entry.remainingMs = undefined
      entry.dueAt = now + ms
      const handle = setTimeout(() => {
        const cur = this.night.get(slot)
        if (!cur || cur.key !== entry.key) return
        cur.fired = true
        cur.handle = undefined
        cur.fire(entry.key)
      }, ms)
      handle.unref?.()
      entry.handle = handle
    }
    this.judge?.resume()
    this.reader?.resume()
    const shouldResumeRead = this.resumeReader &&
      !this.state.readingActive && !this.state.minigame && !arrivalBlocksPlay(this.state) &&
      r.phase === 'IDLE'
    this.resumeReader = false
    if (shouldResumeRead) this.reader?.carryOn()
    this.changed('host:resume')
    return { status: 'applied' }
  }

  private clearWindow(): void {
    clearTimeout(this.timer)
    clearTimeout(this.revealTimer)
    this.timer = undefined
    this.revealTimer = undefined
    this.revealDueAt = undefined
    this.settleDueAt = undefined
    this.pausedRevealMs = undefined
    this.pausedSettleMs = undefined
    this.revealed = false
    this.pending = []
    this.drafts.clear()
  }

  private recordAnswer(playerId: PlayerId, value: AnswerValue): void {
    const round = this.state.round
    if (!everyoneAnswers(round.kind)) return
    const patch = ANSWERS[round.kind].record?.(round, playerId, value, Date.now())
    if (patch) Object.assign(round, patch)
    else if (typeof value === 'number') round.answers = { ...round.answers, [playerId]: value }
  }

  commitDrafts(broadcast = true): void {
    let committed = false
    for (const [playerId, msg] of this.drafts) {
      if (msg.value === null || answerBlockReason(this.state, playerId, msg, -Infinity)) continue
      this.recordAnswer(playerId, msg.value)
      committed = true
    }
    this.drafts.clear()
    if (committed && broadcast) this.changed('answer')
  }

  private stopReaderQuietly(): void {
    this.restoring = true
    try {
      this.reader?.stop()
    } finally {
      this.restoring = false
    }
  }

  private recentWrong(): (RecentWrong & { questionId: string }) | undefined {
    if (this.state.minigame) return undefined
    const stopAt = new Set(['correct', 'settleAnswers', 'results', 'clearNight', 'setlistJump', 'prepareMinigame', 'startMinigame'])
    for (let i = this.history.length - 1, scanned = 0; i >= 0 && scanned < 12; i--, scanned++) {
      const entry = this.history[i]
      if (stopAt.has(entry.step)) return undefined
      if (entry.step === 'wrong' && entry.wrongMeta) {
        return { undoId: entry.id, ...entry.wrongMeta }
      }
    }
    return undefined
  }

  private hostPanelFor(): HostPanelView {
    const leader = this.state.round.phase === 'LOCKED' ? this.state.round.order[0] : undefined
    const moves = goOf(this.state, { open: true, now: this.state.pausedAt ?? Date.now() })
    const primaryGo = moves.primary && !moves.primary.refusal && moves.primary.id !== 'correct'
      ? moves.primary
      : moves.also.find((step) => !step.refusal && ['closeNaming', 'closePicking', 'closeGuessing', 'closeOrdering', 'closePinning', 'dropRocks', 'closeLink'].includes(step.id))
    const go = primaryGo ? { label: primaryGo.label, action: primaryGo.action } : undefined
    const foundWrong = this.recentWrong()
    const recentWrong = foundWrong && (!leader || foundWrong.questionId === this.state.round.questionId)
      ? { undoId: foundWrong.undoId, playerId: foundWrong.playerId, name: foundWrong.name, ...(foundWrong.transcript && { transcript: foundWrong.transcript }), points: foundWrong.points, neg: foundWrong.neg }
      : undefined
    return {
      undo: this.history.slice(-12).reverse().map((entry) => ({ id: entry.id, label: entry.label, step: entry.step })),
      canRewindQuestion: !this.state.minigame && !!this.reader?.canRewindQuestion?.(),
      ...(leader && { leader: { playerId: leader.playerId, name: leader.name } }),
      ...(recentWrong && { recentWrong }),
      ...(go && { go }),
      boards: [...this.conns].filter((c) => c.role === 'board').length,
    }
  }

  viewFor(conn: Conn): State {
    const mod = moduleFor(this.state.game.id)
    let game = {
      ...this.state.game,
      status: conn.role === 'host' ? mod.hostStatus?.(this.state) : undefined,
    }
    if (mod.viewModuleState) {
      const viewer = conn.role === 'player' ? (conn.playerId ?? '') : conn.role ?? 'board'
      game = { ...game, moduleState: mod.viewModuleState(this.state, viewer) }
    } else if (conn.role === 'player') {
      game = { ...game, moduleState: undefined }
    }
    const session = this.state.minigame
    const minigame = session?.checkpoint
      ? { ...session, checkpoint: { version: session.checkpoint.version, label: session.checkpoint.label } }
      : session
    const packReady = !this.state.setlist || !!this.state.setlist.blocks[this.state.setlist.at]?.pack
    const peeked = !this.state.round.questionId && packReady ? this.reader?.deskQuestion?.() : undefined
    const peekedKind = !this.state.round.nextKind ? peeked?.kind : undefined
    const nextKind = everyoneAnswers(peekedKind) ? peekedKind : undefined
    const nextValue = this.state.readingActive && peeked?.value !== undefined ? peeked.value : undefined
    const roundPatch = nextKind || nextValue !== undefined ? { ...(nextKind && { nextKind }), ...(nextValue !== undefined && { value: nextValue }) } : undefined
    if (conn.role !== 'player') {
      const question = conn.role === 'host' ? this.reader?.deskQuestion?.() : undefined
      const desk: DeskView | undefined = conn.role === 'host'
        ? {
            undo: this.history.slice(-3).reverse().map((entry) => entry.label),
            undoStep: this.history.at(-1)?.step,
            undoId: this.history.at(-1)?.id,
            ...(question && { question }),
            boards: [...this.conns].filter((c) => c.role === 'board').length,
            hostPin: this.hostPin,
          }
        : undefined
      const link = redactLink(this.state.round.link, this.state.round.truth !== undefined, conn.role === 'host' ? 'host' : 'board')
      const hidePins = this.state.round.kind === 'pin' && this.state.round.truth === undefined && !!this.state.round.answers
      const redactedAnswers = hidePins
        ? Object.fromEntries(Object.keys(this.state.round.answers!).map((id) => [id, PIN_REDACTED]))
        : undefined
      const roundView = roundPatch || link !== this.state.round.link || redactedAnswers
        ? {
            ...this.state.round,
            ...roundPatch,
            ...(link !== this.state.round.link && { link }),
            ...(redactedAnswers && { answers: redactedAnswers }),
          }
        : this.state.round
      return {
        ...this.state,
        game,
        round: roundView,
        minigame,
        desk,
        hostPanel: undefined,
      }
    }
    const round = this.state.round
    const mirror = this.state.mirrorFragments || !!round.kind
    const own = <T>(all: Record<string, T> | undefined) => {
      const v = conn.playerId !== undefined ? all?.[conn.playerId] : undefined
      return v === undefined ? undefined : { [conn.playerId!]: v }
    }
    return {
      ...this.state,
      game,
      round: {
        ...round,
        ...roundPatch,
        order: round.order
          .filter((b) => b.playerId === conn.playerId)
          .map((b) => ({ ...b, leader: round.order[0]?.playerId === b.playerId })),
        fragments: mirror ? round.fragments : undefined,
        clued: !!round.fragments?.length || !!round.image || !!this.state.typed,
        whole: undefined,
        image: round.kind === 'reveal'
          ? (this.state.mirrorFragments && round.phase === 'IDLE' ? round.image : undefined)
          : mirror ? round.image : undefined,
        answer: this.state.mirrorFragments ? round.answer : undefined,
        answerShown: round.answer !== undefined,
        answers: own(round.answers),
        named: round.named ? { total: round.named.total, claims: round.named.claims } : undefined,
        link: redactLink(round.link, round.truth !== undefined, conn.playerId ?? ''),
      },
      reading: undefined,
      typed: this.state.mirrorFragments ? this.state.typed : undefined,
      night: undefined,
      desk: undefined,
      hostPanel: conn.canHost ? this.hostPanelFor() : undefined,
      saveWrongSpoken: undefined,
      minigame,
    }
  }

  broadcast(): void {
    this.sendState(this.conns)
  }

  private sendState(conns: Iterable<Conn>): void {
    const views = new Map<Role, Encoded>()
    let ledger: Encoded | undefined
    for (const conn of conns) {
      if (!conn.role) continue
      if (conn.role === 'player') {
        conn.send({ t: 'state', state: this.viewFor(conn) })
        continue
      }
      if (this.ledgerDue(conn)) {
        ledger ??= encode({ t: 'night', night: this.state.night })
        conn.send(...ledger)
      }
      let view = views.get(conn.role)
      if (!view) {
        view = encode({ t: 'state', state: { ...this.viewFor(conn), night: undefined } })
        views.set(conn.role, view)
      }
      conn.send(...view)
    }
  }

  private ledgerDue(conn: Conn): boolean {
    const facts = this.state.night?.facts
    const sent = this.ledgerSent.get(conn)
    if (sent && sent.facts === facts && sent.length === facts?.length) return false
    this.ledgerSent.set(conn, { facts, length: facts?.length })
    return true
  }

  minigameChanged(cause: string): void {
    this.changed(cause)
  }

  broadcastMinigame(boardDue = true): void {
    if (!this.minigame) return
    const bin = boardDue ? this.minigame.boardBinaryFrame() : null
    for (const conn of this.conns) {
      if (!conn.role) continue
      if (conn.role === 'board') {
        if (!boardDue) continue
        if (bin && conn.sendBinary) {
          conn.sendBinary(bin)
          continue
        }
      } else if (bin && conn.role === 'player' && this.minigame.boardBinaryTo(conn.playerId)) conn.sendBinary?.(bin)
      const frame = this.minigame.frameFor(conn.role, conn.playerId)
      if (frame) this.sendMinigameFrame(conn, frame, true)
    }
  }

  private sendMinigameFrame(conn: Conn, frame: MinigameFrame, dedup: boolean): void {
    if (conn.role !== 'board') {
      const { tick: _t, serverTime: _s, ...body } = frame
      const key = JSON.stringify(body)
      if (dedup && this.frameSent.get(conn) === key) return
      this.frameSent.set(conn, key)
    }
    conn.send({ t: 'minigameFrame', frame })
  }

  acknowledgeMinigame(playerId: PlayerId, ack: import('../shared/protocol.ts').MinigameInputAck): void {
    for (const conn of this.conns) {
      if (conn.role === 'player' && conn.playerId === playerId) conn.send({ t: 'minigameAck', ack })
    }
  }

  completeMinigame(matchId: string, results: import('../shared/protocol.ts').MinigameResult[]): void {
    if (!this.minigame || this.state.minigame?.matchId !== matchId) return
    const before = gameSnapshot(this.state)
    if (!this.minigame.finish(matchId, results)) return
    for (const result of results) bump(this.state, scoreKey(this.state, result.playerId), result.points)
    const id = this.state.minigame?.id
    if (id) this.state.night?.facts.push(...nightFacts(before, this.state, { results, matchId, id }, Date.now()))
    this.remember({ a: 'results', id: before.minigame?.id ?? '' }, before)
    this.changed('minigame:results')
  }

  private changed(cause = 'change'): void {
    this.changes += 1
    if (!this.state.scoresBeat) this.announceClear()
    if (this.restoring) return
    this.minigame?.refreshSides()
    this.trace(cause, this.state)
    this.broadcast()
    this.onChange(this.state)
    this.nightEval()
  }

  private nightEval(): void {
    if (this.nightBusy) {
      this.nightDirty = true
      return
    }
    this.nightBusy = true
    try {
      for (let pass = 0; pass < 8; pass++) {
        this.nightDirty = false
        this.nightStep()
        if (!this.nightDirty) break
      }
    } finally {
      this.nightBusy = false
    }
  }

  private nightStep(): void {
    const s = this.state
    if (s.pausedAt !== undefined) return
    if (!s.autoplay.on) {
      this.nightClear(false)
      return
    }
    const intro = s.arrival?.kind === 'introduction' && s.arrival.blockAt > 0 ? s.arrival.id : undefined
    this.nightTimer('intro', intro, s.autoplay.introSec * 1000 + scoresLeft(s.scoresBeat, Date.now()), (key) => {
      this.dispatch({ a: 'closeArrival', arrivalId: key })
    })

    const mg = s.minigame
    const mine = mg !== undefined && mg.matchId === s.autoMatch
    const waiting = mine && mg.phase === 'ready' ? mg.matchId : undefined
    this.nightTimer('ready', waiting, READY_FALLBACK_MS, () => this.nightStart())
    this.nightTimer('set', waiting && everyoneReady(s) ? waiting : undefined, READY_SHOWN_MS, () => this.nightStart())
    if (waiting && this.night.get('ready')?.fired) this.nightStart()

    const done = mine && mg.phase === 'results' ? mg.matchId : undefined
    this.nightTimer('results', done, s.autoplay.nextSec * 1000 + (mg ? MINIGAMES[mg.id].finaleMs ?? 0 : 0), (key) => {
      if (this.state.minigame?.matchId === key) this.dispatch({ a: 'closeMinigame' })
    })
  }

  private nightStart(): void {
    const mg = this.state.minigame
    if (mg && mg.matchId === this.state.autoMatch && mg.phase === 'ready') this.dispatch({ a: 'startMinigame' })
  }

  private nightTimer(slot: 'intro' | 'ready' | 'set' | 'results', key: string | undefined, ms: number, fire: (key: string) => void): void {
    const held = this.night.get(slot)
    if (held && held.key === key) return
    if (held?.handle) clearTimeout(held.handle)
    this.night.delete(slot)
    if (key === undefined) return
    const wait = Math.max(0, ms)
    const handle = setTimeout(() => {
      const entry = this.night.get(slot)
      if (!entry || entry.key !== key) return
      entry.fired = true
      entry.handle = undefined
      fire(key)
    }, wait)
    handle.unref?.()
    this.night.set(slot, { key, handle, fired: false, dueAt: Date.now() + wait, fire })
  }

  private nightClear(forgetMatch: boolean): void {
    for (const entry of this.night.values()) if (entry.handle) clearTimeout(entry.handle)
    this.night.clear()
    this.announceClear()
    if (forgetMatch) delete this.state.autoMatch
  }

  private nightBegin(): void {
    const begin = beginFor(this.state)
    if (begin?.do === 'read') {
      if (this.state.pausedAt !== undefined) this.resumeReader = true
      else this.reader?.carryOn()
    } else if (begin?.do === 'prepare') {
      this.opening = true
      try {
        this.dispatch({ a: 'prepareMinigame', id: begin.id, options: begin.options })
      } finally {
        this.opening = false
      }
    }
  }
}
