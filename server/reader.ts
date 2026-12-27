import { join as joinFragments, type Fold, type Joined } from './align.ts'
import type { Hub, Conn } from './hub.ts'
import { loadPack } from './packs.ts'
import { render as realRender, play as realPlay, prepare as realPrepare, type Clip, type Playback, type Prepared, type Speech } from './speech.ts'
import type { Question } from '../shared/pack.ts'
import type { DeskQuestion, State } from '../shared/protocol.ts'
import { FALSE_SIDE, LANDSLIDE_MS, TRUE_SIDE } from '../shared/landslide.ts'
import { ORDER_MS, prepareOrder } from '../shared/order.ts'
import { nameCleared, NAME_MS } from '../shared/name.ts'
import { LINK, LINK_MS, linkTotalMs } from '../shared/link.ts'
import { PIN_MS } from '../shared/pin.ts'
import { optionsText } from '../shared/choice.ts'
import { allAnswered, everyoneAnswers, type AnswerOpen } from '../shared/answers.ts'
import type { ReaderSnapshot } from './undo.ts'
import { KIND_LABEL } from '../shared/wall.ts'
import { revealTimes } from '../shared/choreography.ts'
import type { Judge } from './judge.ts'
import { Picker, type Pools, type Verdict } from './quips.ts'
import { isPenalty } from '../shared/protocol.ts'
import { arrivalBlocksPlay } from '../shared/arrival.ts'
import { refuses } from '../shared/legality.ts'

type Statements = NonNullable<Question['statements']>

export type Aligner = (joined: Joined, clip: Clip) => Promise<Fold[]>

export type ReaderOpts = {
  packDir: string
  cacheDir: string
  speech?: Speech
  voice?: string
  judge?: Judge
  align?: Aligner
  perform?: boolean
  quips?: { pools: Pools; plain?: Pools }
  onClip?: (clip: Clip, startedAt: number) => void
  nextCardMs?: number
  nextCue?: string
}

const REVEAL_LAG_MS = -80

const LOCK_BEAT_MS = 1000

export const NEXT_CUE = 'Next question.'

export function nextCueFor(kind: Question['kind'], base?: string): string | undefined {
  if (!base) return undefined
  const label = kind ? KIND_LABEL[kind] : undefined
  return label ? `${base} ${label}.` : base
}

export const WRONG_QUIP_MAX_MS = 2750

export const CUTOFF_MAX_MS = 950

export const CUTOFF_CHANCE = 0.2

function valueRangeOf(questions: readonly Question[]): { min: number; max: number } | undefined {
  let min = Infinity
  let max = -Infinity
  for (const q of questions) {
    if (q.value === undefined) continue
    if (q.value < min) min = q.value
    if (q.value > max) max = q.value
  }
  return Number.isFinite(min) && min < max ? { min, max } : undefined
}

function imagesOf(questions: readonly Question[]): string[] | undefined {
  const urls = [...new Set(questions.flatMap((q) => (q.image ? [`/pack-media/${encodeURI(q.image)}`] : [])))]
  return urls.length ? urls : undefined
}

export class Reader {
  private hub: Hub
  private opts: ReaderOpts
  private speech: Speech
  private conn: Conn
  private loaded = new Map<string, Question[]>()
  private peeked = new Map<string, Question[]>()
  private pos = new Map<string, number>()
  private clips = new Map<string, string>()
  private durations = new Map<string, number>()
  private aligned = new Map<string, { clip: Clip; folds: Fold[] }>()
  private ready = new Map<string, Promise<void>>()
  private resolvers = new Map<string, () => void>()
  private queue: string[] = []
  private renderers = 0
  private rendered = 0
  private renderTotal = 0
  private pack = ''
  private fragIndex = 0
  private paused = false
  private closeNow = false
  private playback: Playback | undefined
  private quipback: Playback | undefined
  private cutback: Playback | undefined
  private warmCutoffs = new Map<string, Prepared>()
  private voiceEpoch = 0
  private picker = new Picker()
  private loop: Promise<void> = Promise.resolve()
  private running = false
  private played = false
  private waiters = new Set<() => void>()
  private session = new AbortController()

  constructor(hub: Hub, opts: ReaderOpts) {
    this.hub = hub
    this.opts = opts
    this.speech = opts.speech ?? { render: realRender, play: realPlay, prepare: realPrepare }
    this.conn = { id: 'reader', role: 'host', send: () => {} }
  }

  onStateChange(state: State): void {
    if (state.round.phase !== 'ARMED') {
      const cut = !!this.playback
      this.playback?.stop()
      if (state.round.phase === 'COLLECTING' && cut) {
        this.cutoff()
      } else if (state.round.phase !== 'COLLECTING') {
        this.cutback?.stop()
        this.cutback = undefined
      }
    }
    for (const w of [...this.waiters]) w()
  }

  settled(): Promise<void> {
    return this.loop
  }

  private get questions(): Question[] {
    return this.loaded.get(this.pack) ?? []
  }

  private get qIndex(): number {
    return this.pos.get(this.pack) ?? 0
  }

  private set qIndex(n: number) {
    this.pos.set(this.pack, n)
  }

  deskQuestion(): DeskQuestion | undefined {
    const now = this.running && !!this.hub.state.round.questionId
    const pack = now ? this.pack : this.nextPack() ?? this.pack
    const questions = pack ? this.loaded.get(pack) ?? this.peek(pack) : undefined
    const index = (this.pos.get(pack) ?? 0) + (this.running && this.played && !now && pack === this.pack ? 1 : 0)
    const q = questions?.[index]
    if (!q) return undefined
    return {
      pack, index, total: questions!.length, fragments: q.fragments, read: now ? this.fragIndex : 0, now, answer: q.answer,
      ...(q.value !== undefined && { value: q.value }),
      ...(q.kind && { kind: q.kind }),
      ...(q.choices && { choices: q.choices, correct: q.correct }),
      ...(q.truth !== undefined && { truth: q.truth }),
      ...(q.unit && { unit: q.unit }),
    }
  }

  private peek(name: string): Question[] | undefined {
    if (!this.peeked.has(name)) {
      try {
        this.peeked.set(name, loadPack(this.opts.packDir, name).questions)
      } catch {
        this.peeked.set(name, [])
      }
    }
    return this.peeked.get(name)
  }

  rewind(): void {
    this.pos.clear()
  }

  snapshot(): ReaderSnapshot {
    return { pack: this.pack, pos: [...this.pos.entries()], played: this.played }
  }

  restore(snap: ReaderSnapshot): void {
    this.pack = snap.pack
    this.pos = new Map(snap.pos)
    this.played = snap.played
  }

  advanceFromOverride(): void {
    if (this.pack && this.played) {
      this.qIndex = this.qIndex + 1
      this.played = false
    }
  }

  canRewindQuestion(): boolean {
    if (arrivalBlocksPlay(this.hub.state)) return false
    const pack = this.nextPack() ?? this.pack
    if (!pack) return false
    return this.played || (this.pos.get(pack) ?? 0) > 0
  }

  rewindQuestion(): boolean {
    if (arrivalBlocksPlay(this.hub.state)) return false
    const pack = this.nextPack() ?? this.pack
    if (!pack) return false
    const wasPlayed = this.played
    this.stop()
    if (!this.pack) this.pack = pack
    if (!wasPlayed) {
      const cur = this.pos.get(pack) ?? 0
      if (cur <= 0) return false
      this.pos.set(pack, cur - 1)
      if (this.hub.state.setlist && this.hub.state.setlist.done > 0) {
        this.hub.state.setlist.done -= 1
      }
    }
    this.played = false
    this.fragIndex = 0
    return true
  }

  async select(name: string): Promise<void> {
    this.stop()
    await this.ensure(name)
    this.pack = name
    this.qIndex = 0
    this.fragIndex = 0
    this.publish({})
  }

  private textsFor(q: Question): string[] {
    const reaction = this.opts.perform && q.reaction ? [q.reaction] : []
    if (q.kind === 'link' && q.cards) {
      return [`${q.cards[0]}. ${q.cards[1]}.`, ...q.cards.slice(2), ...reaction]
    }
    const question = this.opts.align ? [this.spoken(q)].filter(Boolean) : q.fragments
    return [...question, ...(q.choices ? [optionsText(q.choices)] : []), ...(q.statements ?? []).map((s) => s.text), ...reaction]
  }

  private async ensure(name: string, sig?: AbortSignal): Promise<void> {
    if (this.loaded.has(name)) {
      sig?.throwIfAborted()
      return
    }
    const { questions, errors } = loadPack(this.opts.packDir, name)
    for (const e of errors) console.warn(`[reader] ${name}: ${e}`)
    if (questions.length === 0) {
      throw new Error(`pack "${name}" has no valid questions`)
    }
    this.loaded.set(name, questions)
    if (!this.pack) this.pack = name

    const texts = [...new Set(questions.flatMap((q) => this.textsFor(q)))]
    const cutoffs = this.cutoffTexts()
    for (const text of [...cutoffs, ...texts, ...this.cueTexts(questions), ...this.poolTexts()]) {
      if (this.ready.has(text)) continue
      this.ready.set(text, new Promise<void>((r) => this.resolvers.set(text, r)))
      this.queue.push(text)
      this.renderTotal += 1
    }
    this.pump()
    await Promise.all([...(texts[0] !== undefined ? [this.ready.get(texts[0])] : []), ...cutoffs.map((t) => this.ready.get(t))])
    sig?.throwIfAborted()
  }

  private pump(): void {
    while (this.renderers < 4 && this.queue.length) {
      this.renderers += 1
      void this.drain().finally(() => {
        this.renderers -= 1
        if (this.renderers === 0 && this.queue.length === 0) {
          this.rendered = 0
          this.renderTotal = 0
          this.publish({ rendering: undefined })
          this.priceUp()
        }
      })
    }
  }

  private async drain(): Promise<void> {
    for (let text = this.queue.shift(); text !== undefined; text = this.queue.shift()) {
      try {
        const clip = await this.speech.render(this.opts.cacheDir, text, this.opts.voice)
        this.clips.set(text, clip.path)
        this.durations.set(text, clip.durationMs)
        if (this.isCutoff(text) && clip.durationMs <= CUTOFF_MAX_MS) this.warmCutoff(clip.path)
        if (this.opts.align) {
          const j = joinFragments(this.fragmentsFor(text))
          const folds = await this.opts.align(j, clip).catch((e) => {
            console.warn(`[reader] alignment failed, reveal stays coarse — ${e}`)
            return [] as Fold[]
          })
          this.aligned.set(text, { clip, folds })
        }
      } catch (e) {
        console.warn(`[reader] could not render — ${e}`)
      } finally {
        this.resolvers.get(text)?.()
        this.resolvers.delete(text)
        this.rendered += 1
        this.publish({ rendering: { done: this.rendered, total: this.renderTotal } })
      }
    }
  }

  priceUp(): void {
    const cached = this.speech.cached
    if (!cached) return
    const cost: Record<string, number> = {}
    for (const name of this.hub.state.packs) {
      let texts: string[]
      try {
        texts = this.textsOf(name)
      } catch {
        continue
      }
      cost[name] = texts.reduce((n, t) => n + (cached(this.opts.cacheDir, t) ? 0 : t.length), 0)
    }
    this.hub.state.packCost = cost
    this.hub.broadcast()
  }

  textsOf(name: string): string[] {
    const { questions } = loadPack(this.opts.packDir, name)
    return [...new Set([...questions.flatMap((q) => this.textsFor(q)), ...this.cueTexts(questions), ...this.poolTexts()])]
  }

  private cueTexts(questions: Question[]): string[] {
    const cues = questions.map((q) => nextCueFor(q.kind, this.opts.nextCue)).filter((t): t is string => !!t)
    return [...new Set(cues)]
  }

  private poolTexts(): string[] {
    const q = this.opts.perform ? this.opts.quips : undefined
    return [q?.pools, q?.plain].flatMap((p) => Object.values(p ?? {})).flat().map((l) => l.text)
  }

  private cutoffTexts(): string[] {
    return this.opts.perform ? (this.opts.quips?.pools.cutoff ?? []).map((l) => l.text) : []
  }

  private isCutoff(text: string): boolean {
    return this.opts.perform ? (this.opts.quips?.pools.cutoff ?? []).some((l) => l.text === text) : false
  }

  private warmCutoff(path: string): void {
    if (!this.speech.prepare || this.warmCutoffs.has(path)) return
    this.warmCutoffs.set(path, this.speech.prepare(path))
  }

  private disposeWarmCutoffs(): void {
    for (const p of this.warmCutoffs.values()) p.dispose()
    this.warmCutoffs.clear()
  }

  private cutoff(): void {
    if (!this.opts.perform) return
    const pool = this.opts.quips?.pools.cutoff ?? []
    const eligible = pool.filter((l) => (this.durations.get(l.text) ?? 0) <= CUTOFF_MAX_MS)
    const line = this.picker.pick('cutoff', eligible, [], CUTOFF_CHANCE)
    if (!line) return
    const path = this.clips.get(line.text)
    if (!path) return
    this.cutback?.stop()
    const warm = this.warmCutoffs.get(path)
    if (warm) this.warmCutoffs.delete(path)
    const pb = warm ? warm.fire() : this.speech.play(path)
    this.cutback = pb
    void pb.done.finally(() => {
      if (this.cutback === pb) this.cutback = undefined
      if (this.running) this.warmCutoff(path)
    })
  }

  private async quip(v: Verdict, q?: Question): Promise<void> {
    if (!this.opts.perform) return
    let path: string | undefined
    if (v === 'correct' && q?.reaction) {
      path = this.clips.get(q.reaction)
    } else {
      const quips = this.opts.quips
      const pool = quips?.pools[v] ?? []
      const eligible = v === 'wrong'
        ? pool.filter((l) => (this.durations.get(l.text) ?? 0) <= WRONG_QUIP_MAX_MS)
        : pool
      const line = this.picker.pick(v, eligible, quips?.plain?.[v])
      if (!line) return
      path = this.clips.get(line.text)
    }
    if (!path) return
    const pb = this.speech.play(path)
    this.quipback = pb
    await pb.done
    if (this.quipback === pb) this.quipback = undefined
  }

  announce(text: string): void {
    if (!this.opts.perform || !text) return
    const epoch = this.voiceEpoch
    void (async () => {
      if (!this.ready.has(text)) {
        this.ready.set(text, this.speech.render(this.opts.cacheDir, text, this.opts.voice).then(
          (clip) => { this.clips.set(text, clip.path) },
          (e) => { console.warn(`[reader] could not render announcement — ${e}`) },
        ))
      }
      await this.ready.get(text)
      const path = this.clips.get(text)
      if (!path || epoch !== this.voiceEpoch) return
      const pb = this.speech.play(path)
      this.quipback?.stop()
      this.quipback = pb
      await pb.done
      if (this.quipback === pb) this.quipback = undefined
    })().catch((e) => console.warn(`[reader] announcement failed — ${e}`))
  }

  private async cue(text: string | undefined): Promise<void> {
    if (!text) return
    await this.ready.get(text)
    const path = this.clips.get(text)
    if (!path || !this.running) return
    const pb = this.speech.play(path)
    this.quipback = pb
    await pb.done
    if (this.quipback === pb) this.quipback = undefined
  }

  private async waitFor(q: Question, sig?: AbortSignal): Promise<void> {
    await Promise.all(this.textsFor(q).map((t) => this.ready.get(t)))
    sig?.throwIfAborted()
  }

  private spoken(q: Question): string {
    return (this.opts.perform && q.script) || joinFragments(q.fragments).text
  }

  private fragmentsFor(spokenText: string): string[] {
    for (const questions of this.loaded.values()) {
      const q = questions.find((x) => this.spoken(x) === spokenText)
      if (q) return q.fragments
    }
    return [spokenText]
  }

  start(): void {
    if (this.running) return
    if (arrivalBlocksPlay(this.hub.state)) return
    for (const [name, questions] of this.loaded) {
      if ((this.pos.get(name) ?? 0) >= questions.length) this.pos.set(name, 0)
    }
    this.begin()
  }

  carryOn(): void {
    if (this.running) return
    if (arrivalBlocksPlay(this.hub.state)) return
    this.begin()
  }

  private begin(): void {
    this.voiceEpoch += 1
    this.quipback?.stop()
    this.cutback?.stop()
    this.cutback = undefined
    for (const text of this.cutoffTexts()) {
      const path = this.clips.get(text)
      if (path && (this.durations.get(text) ?? 0) <= CUTOFF_MAX_MS) this.warmCutoff(path)
    }
    this.running = true
    this.played = false
    this.paused = this.hub.state.pausedAt !== undefined
    this.session = new AbortController()
    this.publish({})
    const session = this.session
    this.loop = this.run().finally(() => {
      if (this.session === session && this.running) this.stop()
    })
  }

  pause(): void {
    this.paused = true
    this.voiceEpoch += 1
    this.playback?.stop('slow')
    this.quipback?.stop('slow')
    this.cutback?.stop('slow')
    this.cutback = undefined
    this.publish({})
    this.wake()
  }

  closeChoice(): void {
    if (this.paused) return
    this.closeNow = true
    this.wake()
  }

  resume(): void {
    this.paused = false
    this.publish({})
    this.wake()
  }

  stop(): void {
    this.running = false
    this.voiceEpoch += 1
    this.session.abort()
    this.paused = false
    this.playback?.stop()
    this.quipback?.stop()
    this.cutback?.stop()
    this.disposeWarmCutoffs()
    this.playback = undefined
    this.cutback = undefined
    this.opts.judge?.unprime()
    this.hub.send(this.conn, { t: 'act', act: 'reading', data: undefined })
    this.wake()
  }

  private wake(): void {
    for (const w of [...this.waiters]) w()
  }

  private watch(ok: () => boolean): AbortSignal {
    const c = new AbortController()
    const check = () => {
      if (ok()) return
      this.waiters.delete(check)
      c.abort()
    }
    this.waiters.add(check)
    c.signal.addEventListener('abort', () => this.waiters.delete(check), { once: true })
    return c.signal
  }

  private publish(patch: { rendering?: { done: number; total: number } | undefined }): void {
    const q = this.questions[this.qIndex]
    const valueRange = valueRangeOf(this.questions)
    const images = imagesOf(this.questions)
    const reading = {
      pack: this.pack,
      qIndex: this.qIndex,
      qTotal: this.questions.length,
      fragIndex: this.fragIndex,
      fragTotal: q?.fragments.length ?? 0,
      paused: this.paused,
      rendering: 'rendering' in patch ? patch.rendering : this.hub.state.reading?.rendering,
      ...(valueRange && { valueRange }),
      ...(images && { images }),
    }
    this.hub.send(this.conn, { t: 'act', act: 'reading', data: { progress: reading, active: this.running } })
  }

  private nextPack(): string | undefined {
    const setlist = this.hub.state.setlist
    if (!setlist) return this.pack || undefined
    return setlist.blocks[setlist.at]?.pack
  }

  private async run(): Promise<void> {
    const session = this.session
    for (const b of this.hub.state.setlist?.blocks ?? []) {
      if (b.pack) void this.ensure(b.pack).catch((e) => console.warn(`[reader] ${b.pack}: ${e}`))
    }

    let spent = false
    const initial = this.hub.state.round
    if (initial.phase === 'IDLE' && initial.questionId && (initial.award || initial.armedAt > 0)) {
      try {
        const qid = initial.questionId
        await this.until((s) => s.round.questionId !== qid, this.dwellMs(), session.signal)
        if (this.hub.state.round.questionId === qid && this.hub.state.round.phase === 'IDLE') {
          this.hub.dispatch({ a: 'next' })
        }
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) throw e
        return
      }
    }
    while (this.running) {
      let mine = true
      try {
        const want = this.nextPack()
        if (!want) {
          spent = true
          break
        }
        if (want !== this.pack) {
          await this.ensure(want, session.signal)
          this.pack = want
          this.publish({})
        }
        const q = this.questions[this.qIndex]
        if (!q) {
          spent = true
          break
        }
        await this.waitFor(q, session.signal)
        this.fragIndex = 0
        if (q.value !== undefined) {
          this.hub.dispatch({ a: 'setValue', value: q.value })
        }
        await this.until((s) => refuses(s, { a: 'arm' }) !== 'duel-nominating', undefined, session.signal)
        await Promise.all([this.cue(nextCueFor(q.kind, this.opts.nextCue)), this.opts.nextCardMs && this.pausableDelay(this.opts.nextCardMs, session.signal)])
        await this.until((s) => refuses(s, { a: 'arm' }) !== 'duel-nominating', undefined, session.signal)
        await this.until(() => !this.paused, undefined, session.signal)
        session.signal.throwIfAborted()
        const count = q.choices?.length ?? q.items?.length
        if (this.hub.dispatch({ a: 'arm', ...(q.kind && { kind: q.kind }), ...(count && { choiceCount: count }) }).status !== 'applied') return
        const preset = everyoneAnswers(q.kind)
        if (preset && q.kind !== 'link') this.showQuestion(q, joinFragments(q.fragments))
        else if (!preset) this.opts.judge?.prime(q.answers)
        await this.until((s) => s.round.phase === 'ARMED', undefined, session.signal)

        const stamp = this.hub.state.round.armedAt

        const questionId = this.hub.state.round.questionId
        this.played = true
        const stillMine = () => this.hub.state.round.questionId === questionId

        const sig = AbortSignal.any([session.signal, this.watch(() => mine && stillMine())])

        await this.pausableDelay(Math.max(0, stamp - Date.now()), sig)

        if (q.kind !== 'link') await this.speakQuestion(q, questionId, stillMine, sig, preset)

        if (preset) {
          await (q.statements ? this.runLandslide(q.statements, stillMine, sig) : q.cards ? this.runLink(q, stillMine, sig) : this.runAnswers(q, stillMine, sig))
          const dwell = this.dwellMs()
          const reveal = revealTimes(this.hub.state.round)?.doneAt ?? 0
          await this.until(() => !stillMine(), dwell === undefined ? undefined : dwell + reveal, session.signal)
          if (!stillMine() && this.hub.state.round.questionId) {
            throw new DOMException('Question replaced', 'AbortError')
          }
          if (stillMine()) this.hub.dispatch({ a: 'next' })
          this.qIndex += 1
          this.played = false
          this.publish({})
          continue
        }

        const resolved = (s: State) =>
          s.round.phase === 'IDLE' &&
          (!!s.round.award || (s.round.order.length === 0 && s.round.lockedOut.length === 0))

        let deadAir = false
        while (this.running && !resolved(this.hub.state)) {
          if (this.hub.state.round.held) {
            await this.waitOutBuzz(session.signal)
            continue
          }
          const attemptId = this.hub.state.round.attemptId
          const sharpAt = this.hub.state.round.reveal?.until
          const beat = this.dwellMs('buzzSec')
          const dwell = beat === undefined ? undefined : beat + Math.max(0, (sharpAt ?? 0) - Date.now())
          this.hub.send(this.conn, { t: 'act', act: 'closesAt', data: dwell === undefined ? undefined : Date.now() + dwell })
          await this.until(
            (s) => resolved(s) || !stillMine() || !!s.round.held || s.round.attemptId !== attemptId,
            dwell,
            session.signal,
          )
          if (!stillMine()) {
            if (this.hub.state.round.questionId) throw new DOMException('Question replaced', 'AbortError')
            break
          }
          if (this.hub.state.round.held || this.hub.state.round.attemptId !== attemptId) continue
          const r = this.hub.state.round
          if (!resolved(this.hub.state) && r.phase === 'ARMED' && r.order.length === 0) {
            deadAir = true
            break
          }
        }
        if (stillMine() && (this.hub.state.round.award || deadAir)) {
          this.hub.send(this.conn, { t: 'act', act: 'revealAnswer', data: q.answer })
        }
        if (stillMine() && deadAir) this.hub.dispatch({ a: 'timeUp' })
        const award = this.hub.state.round.award
        const said = stillMine()
          ? this.quip(award && !isPenalty(award) ? 'correct' : deadAir ? 'nobody' : 'wrong', q)
          : Promise.resolve()
        await this.until(
          (s) => !stillMine() || (!deadAir && s.round.phase === 'IDLE' && !s.round.award),
          this.dwellMs(),
          session.signal,
        )
        if (!stillMine() && this.hub.state.round.questionId) {
          throw new DOMException('Question replaced', 'AbortError')
        }
        await said
        session.signal.throwIfAborted()
        if (stillMine() && (this.hub.state.round.award || deadAir)) {
          this.hub.dispatch({ a: 'next' })
        }
        this.qIndex += 1
        this.played = false
        this.publish({})
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) throw e
        if (!session.signal.aborted && !this.hub.state.round.questionId && this.played) {
          this.qIndex += 1
          this.played = false
          this.publish({})
          continue
        }
        return
      } finally {
        mine = false
        this.wake()
      }
    }
    if (!spent) return
    const auto = this.hub.state.autoplay
    if (auto.on) {
      this.hub.dispatch({ ...auto, a: 'setAutoplay', on: false })
    }
    this.stop()
  }

  private showQuestion(q: Question, j: Joined): void {
    if (j.text) this.hub.send(this.conn, { t: 'act', act: 'whole', data: j.text })
    if (q.image) {
      this.hub.send(this.conn, { t: 'act', act: 'image', data: `/pack-media/${encodeURI(q.image)}` })
    }
    if (q.kind) {
      for (const f of q.fragments) this.hub.send(this.conn, { t: 'act', act: 'fragment', data: f })
      this.fragIndex = q.fragments.length
      this.publish({})
    }
  }

  private async speakQuestion(
    q: Question,
    questionId: string,
    stillMine: () => boolean,
    sig: AbortSignal,
    shownAlready = false,
  ): Promise<void> {
    const revealAll = !!q.kind
    const j = joinFragments(q.fragments)
    if (!shownAlready) this.showQuestion(q, j)
    const whole = this.aligned.get(this.spoken(q))

    if (whole) {
      let shown = 0
      let frags = 0
      let completed = 0

      const revealTo = (upto: number) => {
        if (upto <= shown) return
        shown = upto
        for (let i = 0; !revealAll && i < q.fragments.length; i++) {
          const start = j.fragmentAt[i]
          if (upto <= start) break
          const text = q.fragments[i].slice(0, Math.min(q.fragments[i].length, upto - start)).trimEnd()
          if (!text) continue
          if (i >= frags) {
            this.hub.send(this.conn, { t: 'act', act: 'fragment', data: text })
            frags = i + 1
            this.fragIndex = i + 1
            this.publish({})
          } else if (i === frags - 1) {
            this.hub.send(this.conn, { t: 'act', act: 'extend', data: text })
          }
        }
        const complete = q.fragments.filter((f, i) => upto >= j.fragmentAt[i] + f.length).length
        if (complete > completed) {
          completed = complete
          this.hub.fragmentEnded(questionId, completed)
        }
      }

      const live = () => !sig.aborted && stillMine()
      const finished = await this.speakWhole(whole, j, revealTo, live, sig)
      if (finished) revealTo(j.text.length)
    } else {
      for (let f = 0; f < q.fragments.length; f++) {
        const text = q.fragments[f]
        if (!revealAll) {
          this.fragIndex = f + 1
          this.hub.send(this.conn, { t: 'act', act: 'fragment', data: text })
          this.publish({})
        }
        const finished = await this.speak(text, sig)
        if (!finished) break
        this.hub.fragmentEnded(questionId, f + 1)
      }
    }
  }

  private async runAnswers(q: Question, stillMine: () => boolean, sig: AbortSignal): Promise<void> {
    if (q.orderItems) {
      const prep = prepareOrder(q.orderItems, this.hub.state.round.questionId)
      await this.answerWindow({ window: 0, ordering: { items: prep.items } }, ORDER_MS.window, stillMine, sig)
      await this.pausableDelay(LOCK_BEAT_MS, sig)
      if (stillMine()) this.hub.dispatch({ a: 'settleAnswers', truth: prep.truth, facts: prep.facts })
      return
    }
    if (q.items) {
      this.hub.send(this.conn, { t: 'act', act: 'nameList', data: q.items })
      await this.answerWindow({ window: 0, named: { total: q.items.length, claims: [] } }, NAME_MS.window, stillMine, sig)
      const cleared = nameCleared(this.hub.state.round.named)
      await this.pausableDelay(cleared ? NAME_MS.clearedBeat : LOCK_BEAT_MS, sig)
      if (stillMine()) {
        const said = new Set((this.hub.state.round.named?.claims ?? []).map((c) => c.item))
        const missed = q.items.map((it) => it.name).filter((name) => !said.has(name))
        this.hub.dispatch({ a: 'settleAnswers', truth: said.size, missed })
      }
      return
    }
    if (q.kind === 'pin') {
      await this.answerWindow({ window: 0 }, PIN_MS.window, stillMine, sig)
      await this.pausableDelay(LOCK_BEAT_MS, sig)
      if (stillMine()) this.hub.dispatch({ a: 'settleAnswers', truth: q.truth!, label: q.answer })
      return
    }
    const { choices, unit, plain } = q
    const spoken = choices && this.speak(optionsText(choices), sig)
    await this.answerWindow({ window: 0, choices, unit, plain }, this.hub.state.choiceSec * 1000, stillMine, sig, spoken)
    await this.pausableDelay(LOCK_BEAT_MS, sig)
    if (stillMine()) this.hub.dispatch({ a: 'settleAnswers', truth: (q.correct ?? q.truth)! })
  }

  private async runLandslide(statements: Statements, stillMine: () => boolean, sig: AbortSignal): Promise<void> {
    let truth = TRUE_SIDE
    for (const [i, statement] of statements.entries()) {
      await this.until(() => !this.paused, undefined, sig)
      const closed = new AbortController()
      this.speak(statement.text, AbortSignal.any([sig, closed.signal])).catch(() => {})
      await this.answerWindow(
        { window: i, statement: { text: statement.text, no: i + 1, total: statements.length } },
        LANDSLIDE_MS.look, stillMine, sig,
      ).finally(() => closed.abort())
      truth = statement.truth ? TRUE_SIDE : FALSE_SIDE
      this.hub.send(this.conn, { t: 'act', act: 'rocks', data: truth })
      const climb = this.hub.state.round.climb
      if (!climb) return
      await this.pausableDelay(LANDSLIDE_MS.rocks + LANDSLIDE_MS.rise, sig)
      if (climb.left === 0) break
    }
    if (stillMine()) this.hub.dispatch({ a: 'settleAnswers', truth })
  }

  private async runLink(q: Question, stillMine: () => boolean, sig: AbortSignal): Promise<void> {
    const cards = q.cards!
    this.closeNow = false
    await this.until(() => !this.paused, undefined, sig)
    const openAt = Date.now()
    const closesAt = openAt + linkTotalMs()
    let shown: number = LINK.start
    this.hub.send(this.conn, {
      t: 'act',
      act: 'openAnswers',
      data: { window: 0, closesAt, cards: cards.slice(0, shown), nextAt: openAt + LINK_MS.turns[0] },
    })
    let spoken = new AbortController()
    const sayCard = (text: string) => {
      spoken.abort()
      spoken = new AbortController()
      this.speak(text, AbortSignal.any([sig, spoken.signal])).catch(() => {})
    }
    sayCard(`${cards[0]}. ${cards[1]}.`)
    try {
      let early = false
      for (let step = 0; step < LINK_MS.turns.length; step++) {
        await this.until((s) => !this.paused && (this.closeNow || allAnswered(s)), LINK_MS.turns[step]!, sig)
        if (!stillMine()) return
        if (this.closeNow || allAnswered(this.hub.state)) {
          early = true
          break
        }
        if (shown < cards.length) {
          shown += 1
          const nextDur = LINK_MS.turns[step + 1]
          const nextAt = shown < cards.length && nextDur !== undefined ? Date.now() + nextDur : undefined
          this.hub.send(this.conn, {
            t: 'act',
            act: 'turnLink',
            data: { cards: cards.slice(0, shown), nextAt },
          })
          sayCard(cards[shown - 1]!)
        }
      }
      if (!stillMine()) return
      this.hub.send(this.conn, { t: 'act', act: 'closesAt', data: Date.now() })
      this.hub.commitDrafts()
      if (early && shown < cards.length) {
        const firstWait = shown + 1 === 4 ? LINK_MS.fast4 : LINK_MS.fast
        this.hub.send(this.conn, {
          t: 'act',
          act: 'turnLink',
          data: { cards: cards.slice(0, shown), fast: true, nextAt: Date.now() + firstWait },
        })
        while (shown < cards.length) {
          const next = shown + 1
          await this.pausableDelay(next === 4 ? LINK_MS.fast4 : LINK_MS.fast, sig)
          if (!stillMine()) return
          shown = next
          const nextWait = shown + 1 === 4 ? LINK_MS.fast4 : LINK_MS.fast
          this.hub.send(this.conn, {
            t: 'act',
            act: 'turnLink',
            data: { cards: cards.slice(0, shown), fast: true, ...(shown < cards.length && { nextAt: Date.now() + nextWait }) },
          })
          sayCard(cards[shown - 1]!)
        }
      }
      await this.pausableDelay(LINK_MS.settle, sig)
      if (stillMine()) {
        this.hub.dispatch({ a: 'settleAnswers', truth: 1, accepted: q.answers, answer: q.answer })
      }
    } finally {
      spoken.abort()
    }
  }

  private async answerWindow(
    open: AnswerOpen,
    ms: number,
    stillMine: () => boolean,
    sig: AbortSignal,
    first?: Promise<unknown>,
  ): Promise<void> {
    this.closeNow = false
    let done = false
    let expired = false
    const timer = new AbortController()
    const startClock = () => {
      void this.pausableDelay(ms, AbortSignal.any([sig, timer.signal])).then(() => {
        expired = true
        this.wake()
      }, () => {})
      return Date.now() + ms
    }
    this.hub.send(this.conn, { t: 'act', act: 'openAnswers', data: { ...open, closesAt: first ? undefined : startClock() } })
    const read = first?.then(
      () => {
        if (done || sig.aborted || !stillMine()) return
        this.hub.send(this.conn, { t: 'act', act: 'closesAt', data: startClock() })
      },
      () => {},
    )
    try {
      await this.until((s) => !this.paused && (this.closeNow || expired || allAnswered(s)), undefined, sig)
    } finally {
      done = true
      timer.abort()
    }
    if (!expired && stillMine()) this.hub.send(this.conn, { t: 'act', act: 'closesAt', data: Date.now() })
    if (stillMine()) this.hub.commitDrafts()
    this.playback?.stop()
    await read
  }

  private async speakWhole(
    whole: { clip: Clip; folds: Fold[] },
    j: Joined,
    revealTo: (upto: number) => void,
    ok: () => boolean,
    sig: AbortSignal,
  ): Promise<boolean> {
    const { clip, folds } = whole
    const steps = [...folds].sort((a, b) => a.ms - b.ms)
    let atMs = 0

    while (this.running) {
      if (this.paused) {
        await this.until(() => !this.paused, undefined, sig)
        continue
      }
      if (this.buzzed()) {
        if (!(await this.waitOutBuzz(sig))) return false
        continue
      }

      const pb = this.speech.play(clip.path, atMs)
      this.opts.onClip?.(clip, Date.now())
      this.playback = pb
      await pb.started
      const from = atMs
      const t0 = Date.now()
      const timers = steps
        .filter((s) => s.ms >= from)
        .map((s) => {
          const t = setTimeout(
            () => {
              if (ok() && !this.paused) revealTo(s.at)
            },
            Math.max(0, s.ms - from) + REVEAL_LAG_MS,
          )
          t.unref?.()
          return t
        })

      await pb.done
      for (const t of timers) clearTimeout(t)
      this.playback = undefined
      sig.throwIfAborted()
      if (!this.paused && !this.buzzed()) return true

      const stoppedAt = from + (Date.now() - t0)
      atMs = steps.reduce((best, s) => (s.ms <= stoppedAt && s.ms > best ? s.ms : best), 0)
    }
    sig.throwIfAborted()
    return true
  }

  private async speak(text: string, sig: AbortSignal): Promise<boolean> {
    const path = this.clips.get(text)
    if (!path) return true
    while (this.running) {
      if (this.paused) {
        await this.until(() => !this.paused, undefined, sig)
        continue
      }
      if (this.buzzed()) {
        if (!(await this.waitOutBuzz(sig))) return false
        continue
      }
      const pb = this.speech.play(path)
      this.opts.onClip?.({ path, durationMs: 0 }, Date.now())
      this.playback = pb
      const onAbort = () => pb.stop()
      sig.addEventListener('abort', onAbort, { once: true })
      try {
        await pb.done
      } finally {
        sig.removeEventListener('abort', onAbort)
        if (this.playback === pb) this.playback = undefined
      }
      sig.throwIfAborted()
      if (!this.paused && !this.buzzed()) return true
    }
    sig.throwIfAborted()
    return true
  }

  private async waitOutBuzz(sig: AbortSignal): Promise<boolean> {
    const session = this.session
    await this.until(
      (s) => s.round.phase === 'ARMED' || s.round.phase === 'IDLE' || !!s.round.held,
      undefined,
      sig,
    )
    const auto = this.hub.state.autoplay
    if (this.hub.state.round.held) {
      const said = this.quip('wrong')
      await this.until((s) => !s.round.held, auto.reboundSec * 1000, sig)
      await said
      session.signal.throwIfAborted()
      if (this.hub.state.round.held) {
        this.hub.dispatch({ a: 'rebound' })
      }
      return !this.buzzed()
    }
    if (this.buzzed()) return false
    if (auto.on) await this.until(() => false, auto.reboundSec * 1000, sig)
    return !this.buzzed()
  }

  private buzzed(): boolean {
    return this.hub.state.round.phase !== 'ARMED'
  }

  private dwellMs(beat: 'nextSec' | 'buzzSec' = 'nextSec'): number | undefined {
    const auto = this.hub.state.autoplay
    return auto.on ? auto[beat] * 1000 : undefined
  }

  private async pausableDelay(ms: number, sig?: AbortSignal): Promise<void> {
    if (ms <= 0) {
      sig?.throwIfAborted()
      return
    }
    await this.until(() => false, ms, sig)
  }

  private async until(ok: (s: State) => boolean, dwellMs?: number, sig?: AbortSignal): Promise<void> {
    sig?.throwIfAborted()
    if (this.running && !ok(this.hub.state)) {
      await new Promise<void>((resolve) => {
        let timer: NodeJS.Timeout | undefined
        let remaining = dwellMs !== undefined ? Math.max(0, dwellMs) : undefined
        let startedAt = 0
        const freeze = () => {
          if (!timer || remaining === undefined) return
          clearTimeout(timer)
          timer = undefined
          remaining = Math.max(0, remaining - (Date.now() - startedAt))
        }
        const arm = () => {
          if (timer || remaining === undefined || this.paused) return
          startedAt = Date.now()
          timer = setTimeout(done, remaining)
          timer.unref?.()
        }
        const done = () => {
          this.waiters.delete(check)
          sig?.removeEventListener('abort', done)
          if (timer) clearTimeout(timer)
          timer = undefined
          resolve()
        }
        const check = () => {
          if (!this.running || ok(this.hub.state)) return done()
          if (this.paused) freeze()
          else arm()
        }
        this.waiters.add(check)
        sig?.addEventListener('abort', done, { once: true })
        arm()
      })
    }
    sig?.throwIfAborted()
  }
}
