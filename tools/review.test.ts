import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('queueBatch passes the exact thread and request path as inert arguments', async () => {
  const mod = await import('./review/codex.ts').catch(() => ({})) as {
    queueBatch?: (
      input: { threadId: string; cwd: string; batchId: string; requestPath: string },
      run: (command: string, args: string[], options: { cwd: string; timeoutMs: number }) => Promise<unknown>,
    ) => Promise<void>
  }
  assert.equal(typeof mod.queueBatch, 'function')

  const calls: unknown[][] = []
  const requestPath = '/tmp/review `quoted` $(touch nope)\nsecond line/request.md'
  await mod.queueBatch!(
    {
      threadId: '01a0ad51-cdd5-7873-9beb-fcb8e2f7fc8b',
      cwd: '/repo/party-buzzer',
      batchId: 'batch-123',
      requestPath,
    },
    async (...args) => {
      calls.push(args)
      return { status: 'ok', stdout: '', stderr: '' }
    },
  )

  assert.deepEqual(calls, [[
    'codex',
    [
      'queue',
      '--thread',
      '01a0ad51-cdd5-7873-9beb-fcb8e2f7fc8b',
      '--message',
      `Review batch batch-123. Read ${requestPath}.`,
    ],
    { cwd: '/repo/party-buzzer', timeoutMs: 10_000 },
  ]])
})

test('queueBatch reports missing binary, timeout, and command failure distinctly', async () => {
  const { queueBatch } = await import('./review/codex.ts')
  const input = {
    threadId: '01a0ad51-cdd5-7873-9beb-fcb8e2f7fc8b',
    cwd: '/repo/party-buzzer',
    batchId: 'batch-123',
    requestPath: '/repo/party-buzzer/.review/batches/batch-123/request.md',
  }

  for (const status of ['missing-binary', 'timeout', 'failed'] as const) {
    await assert.rejects(
      queueBatch(input, async () => ({ status, stdout: '', stderr: 'bounded detail' })),
      (error: unknown) => {
        assert.equal((error as { reason?: string }).reason, status)
        assert.match((error as Error).message, /bounded detail/)
        return true
      },
    )
  }
})

test('runProcess distinguishes missing commands, timeouts, and bounded nonzero diagnostics', async () => {
  const mod = await import('./review/codex.ts') as {
    runProcess?: (
      command: string,
      args: string[],
      options: { cwd: string; timeoutMs: number },
    ) => Promise<{ status: string; stderr: string; exitCode?: number }>
  }
  assert.equal(typeof mod.runProcess, 'function')

  const missing = await mod.runProcess!('__party_buzzer_missing_codex__', [], {
    cwd: process.cwd(),
    timeoutMs: 1_000,
  })
  assert.equal(missing.status, 'missing-binary')

  const timedOut = await mod.runProcess!(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    cwd: process.cwd(),
    timeoutMs: 20,
  })
  assert.equal(timedOut.status, 'timeout')

  const failed = await mod.runProcess!(
    process.execPath,
    ['-e', "process.stderr.write('x'.repeat(5000)); process.exit(7)"],
    { cwd: process.cwd(), timeoutMs: 1_000 },
  )
  assert.equal(failed.status, 'failed')
  assert.equal(failed.exitCode, 7)
  assert.equal(failed.stderr.length, 2_000)
})

test('review scenarios use Hub projections for board and phone state', async () => {
  const mod = await import('./review/fixtures.ts').catch(() => ({})) as {
    makeReviewScenarios?: () => Array<{
      id: string
      board: { round: { order: unknown[]; whole?: string }; reading?: unknown }
      phones: Array<{
        playerId: string
        state: { round: { order: Array<{ playerId: string }>; whole?: string }; reading?: unknown }
      }>
    }>
  }
  assert.equal(typeof mod.makeReviewScenarios, 'function')

  const scenario = mod.makeReviewScenarios!().find((item) => item.id === 'collecting')
  assert.ok(scenario)
  assert.equal(scenario.board.round.order.length, 2)
  assert.ok(scenario.board.round.whole)
  assert.ok(scenario.board.reading)
  for (const phone of scenario.phones) {
    assert.ok(phone.state.round.order.every((entry) => entry.playerId === phone.playerId))
    assert.equal(phone.state.round.whole, undefined)
    assert.equal(phone.state.reading, undefined)
  }
})

test('review verdicts carry the awarded score into the board and phones', async () => {
  const { makeReviewScenarios } = await import('./review/fixtures.ts')
  const scenarios = makeReviewScenarios()
  for (const [id, score] of [['correct', 1000], ['wrong-hold', 500], ['rebound', 500]] as const) {
    const scenario = scenarios.find((item) => item.id === id)
    assert.ok(scenario, id)
    assert.equal(scenario.board.scores.ada, score, `${id} board`)
    assert.equal(scenario.phones.find((phone) => phone.playerId === 'ada')?.state.scores.ada, score, `${id} phone`)
  }
})

test('shown and quizbowl review states keep their different phone text rules', async () => {
  const { makeReviewScenarios } = await import('./review/fixtures.ts')
  const scenarios = makeReviewScenarios()
  const shown = scenarios.find((item) => item.id === 'shown-reading')
  const quizbowl = scenarios.find((item) => item.id === 'quizbowl-reading')
  assert.ok(shown)
  assert.ok(quizbowl)
  assert.equal(shown.board.round.kind, 'shown')
  assert.ok(shown.phones[0].state.round.fragments?.length)
  assert.equal(shown.phones[0].state.round.whole, undefined)
  assert.equal(quizbowl.board.game.id, 'quizbowl')
  assert.ok(quizbowl.board.round.fragments?.length)
  assert.equal(quizbowl.phones[0].state.round.fragments, undefined)
  assert.equal(quizbowl.phones[0].state.round.whole, undefined)
})

test('review scenarios include active trivia and quizbowl-lite setlist positions', async () => {
  const { makeReviewScenarios } = await import('./review/fixtures.ts')
  const scenarios = makeReviewScenarios()
  for (const [id, game, at] of [
    ['setlist-trivia', 'trivia', 0],
    ['setlist-quizbowl', 'quizbowl', 1],
  ] as const) {
    const scenario = scenarios.find((item) => item.id === id)
    assert.ok(scenario, id)
    assert.equal(scenario.board.setlist?.at, at)
    assert.equal(scenario.board.setlist?.blocks[at].game, game)
    assert.equal(scenario.board.game.id, game)
    assert.ok(scenario.board.games.some((entry) => entry.id === game && entry.name.length > 0))
  }
})

test('review scenarios cover the main board and phone moments', async () => {
  const { makeReviewScenarios } = await import('./review/fixtures.ts')
  const { EXTENSION_GAMES } = await import('../shared/extensions.ts')
  const { reviewTags } = await import('./review/scope.ts')
  const core = makeReviewScenarios().filter(({ id }) => !reviewTags(id, 'board').some((tag) => tag.slice(1) in EXTENSION_GAMES))
  assert.deepEqual(core.map((scenario) => scenario.id), [
    'welcome',
    'welcome-empty',
    'waiting',
    'setlist-trivia',
    'delay',
    'open',
    'shown-reading',
    'quizbowl-reading',
    'setlist-quizbowl',
    'collecting',
    'leader-answering',
    'answering-reactions',
    'answering-crowd',
    'correct-reactions',
    'correct',
    'wrong-hold',
    'rebound',
    'rebound-reactions',
    'teams-miss',
    'teams-lockout',
    'new-leader',
    'dead-armed',
    'dead-armed-answer',
    'dead-read',
    'dead-read-answer',
    'frozen',
    'duel',
    'faceoff',
    'duel-open-vote',
    'duel-open-volunteer',
    'duel-open-host',
    'duel-open-after-dead',
    'duel-six',
    'duel-volunteer-in',
    'duel-volunteers-in',
    'duel-volunteers-drawn',
    'duel-seated',
    'duel-buzzers-open',
    'duel-answering',
    'duel-miss',
    'duel-rebound',
    'duel-dead-after-miss',
    'duel-win',
    'duel-both-missed',
    'duel-both-missed-answer',
    'duel-teams-voting',
    'duel-teams',
    'setlist-complete',
    'finale-third',
    'finale-second',
    'choice-next',
    'choice-listening',
    'choice-picking',
    'choice-selected',
    'choice-closing',
    'choice-reveal',
    'choice-reveal-one',
    'choice-reveal-seven',
    'choice-reveal-nobody',
    'choice-reveal-playing',
    'closest-listening',
    'closest-guessing',
    'closest-reveal',
    'closest-crowd',
    'landslide-listening',
    'landslide-statement',
    'landslide-warning',
    'landslide-called',
    'landslide-over',
    'landslide-nobody',
    'order-listening',
    'order-ordering',
    'order-reveal-turn1',
    'order-reveal-perfect',
    'order-reveal-partial',
    'order-reveal-none',
    'order-reveal-crowd',
    'name-listening',
    'name-naming',
    'name-reveal',
    'name-crowd',
    'link-early',
    'link-hold',
    'link-reveal',
    'link-crowd',
    'pin-listening',
    'pin-pinning',
    'pin-image',
    'pin-reveal-world',
    'pin-reveal-winners',
    'pin-reveal-none',
    'pin-reveal-crowd',
    'ink-lobby',
    'ink-choosing',
    'ink-choose-open',
    'ink-choose',
    'ink-choose-split',
    'ink-choose-five',
    'ink-choose-long-names',
    'ink-choose-decided',
    'ink-guess-decided-letter',
    'ink-miss-then-decided',
    'ink-choose-no-ask',
    'ink-choose-redraw',
    'ink-choose-forced',
    'ink-offer',
    'ink-offer-one',
    'ink-offer-differ',
    'ink-offer-five',
    'ink-offer-decided',
    'ink-keep',
    'ink-clue',
    'ink-clue-stopped',
    'ink-guess-blank',
    'ink-guess',
    'ink-guess-missed',
    'ink-long-names',
    'ink-lobby-long-names',
    'ink-peek',
    'ink-over',
    'ink-peek-write',
    'ink-over-none',
    'ink-discard-full',
    'ink-miss-held',
    'sketch-lobby',
    'sketch-choosing',
    'sketch-drawing-empty',
    'sketch-drawing-cleared',
    'sketch-drawing', 'sketch-drawing-long',
    'sketch-drawing-late',
    'sketch-drawing-last',
    'sketch-reveal-time',
    'sketch-reveal-all',
    'sketch-reveal-count',
    'sketch-reveal-pass',
    'sketch-reveal-none',
    'sketch-drawing-crowd',
    'sketch-drawing-crowd-got',
    'sketch-reveal-crowd',
    'sketch-drawing-two-left',
    'sketch-drawing-long-names',
    'sketch-choosing-next',
    'sketch-results',
    'sketch-results-long',
    'sketch-results-crowd',
    'sketch-results-tie',
    'sketch-results-none',
    'bow-ready',
    'bow-play',
    'bow-last5',
    'bow-time',
    'bow-results',
    'bow-results-tie',
    'bow-results-12',
    'bow-results-bare',
    'bow-results-none',
    'bow3d-ready',
    'bow3d-play',
    'bow3d-results',
    'tank-ready',
    'tank-play',
    'tank-last5',
    'tank-time',
    'tank-gunner-held',
    'tank-gunner-empty',
    'tank-gunner-reloading',
    'tank-count',
    'tank-results',
    'tank-results-draw',
    'tug-ready',
    'tug-play',
    'tug-last5',
    'tug-count',
    'tug-ahead',
    'tug-near',
    'tug-win',
    'tug-win-2',
    'tug-win-6',
    'tug-time-win',
    'tug-draw',
    'tug-12',
    'tug-results-picture',
    'tug-results',
    'poker-ready',
    'poker-results',
    'poker-act', 'poker-clock', 'poker-clock-last', 'poker-all-in', 'poker-runout', 'poker-runout-turn', 'poker-runout-river', 'poker-showdown',
    'poker-win', 'poker-split', 'poker-bust', 'poker-muck', 'poker-heads-up', 'poker-heads-up-dealt', 'poker-late-joiner', 'poker-first-hand',
    'lobby-empty',
    'lobby-crowd',
    'lobby-own-pulse',
    'lobby-simultaneous',
    'lobby-tested-reconnected',
    'lobby-disconnected',
    'phone-reconnecting',
    'phone-reconnecting-pressed',
    'intro-trivia',
    'intro-minigame',
    'intro-over-verdict',
    'intro-over-choice',
    'title-quiz-first',
    'title-empty',
    'title-tug-ready',
    'title-bow-ready',
    'title-tank-crews',
    'title-ink-picking',
    'title-poker',
    'title-sketch-long',
    'scores-rows',
    'scores-count',
    'scores-climb',
    'scores-leader',
    'scores-twelve',
    'scores-tie',
    'scores-result',
    'scores-sketch',
    'scores-state',
    'scores-team',
  ])
})

test('every ink scenario carries the frame its phones need', async () => {
  const { makeReviewScenarios } = await import('./review/fixtures.ts')
  for (const scenario of makeReviewScenarios().filter((item) => item.id.startsWith('ink-') && !item.id.startsWith('ink-lobby'))) {
    assert.equal(scenario.boardFrame?.id, 'ink', scenario.id)
    for (const phone of scenario.phones) {
      assert.equal(phone.frame?.role, 'player', `${scenario.id} ${phone.playerId}`)
    }
  }
})

test('createBatch atomically preserves an immutable request and its captures', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'party-buzzer-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const mod = await import('./review/batches.ts').catch(() => ({})) as {
    createBatch?: (input: unknown, deps: unknown) => Promise<{ id: string; dir: string }>
  }
  assert.equal(typeof mod.createBatch, 'function')
  const id = '11111111-1111-4111-8111-111111111111'
  const annotation = {
    id: 'note-1', scenarioId: 'rebound', surface: 'phone', playerId: 'ada',
    text: 'Explain when this player can buzz again.', targetId: 'phone:buzzer',
    bounds: { x: 10, y: 20, width: 30, height: 40 }, scroll: { x: 0, y: 0 }, status: 'open',
  }
  const batch = await mod.createBatch!(
    {
      threadId: '01a0ad51-cdd5-7873-9beb-fcb8e2f7fc8b',
      annotations: [annotation],
      sourceRevision: 'abc123',
      changedFiles: [' M client/Player.tsx'],
    },
    {
      root,
      id: () => id,
      capture: async (dir: string) => {
        await writeFile(join(dir, 'phone-rebound-ada.png'), 'png')
        return { 'phone:rebound:ada': 'phone-rebound-ada.png' }
      },
    },
  )

  assert.equal(batch.id, id)
  const request = await readFile(join(batch.dir, 'request.md'), 'utf8')
  assert.match(request, /Explain when this player can buzz again/)
  assert.match(request, /phone-rebound-ada\.png/)
  const manifest = JSON.parse(await readFile(join(batch.dir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.version, 1)
  assert.deepEqual(manifest.annotations, [annotation])
  await assert.rejects(mod.createBatch!(
    {
      threadId: '01a0ad51-cdd5-7873-9beb-fcb8e2f7fc8b', annotations: [annotation],
      sourceRevision: 'abc123', changedFiles: [],
    },
    { root, id: () => id, capture: async () => ({}) },
  ))
})

test('createBatch leaves no submitted directory when capture fails', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'party-buzzer-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { createBatch } = await import('./review/batches.ts')
  const id = '22222222-2222-4222-8222-222222222222'
  await assert.rejects(createBatch(
    {
      threadId: 'thread', annotations: [], sourceRevision: 'abc123', changedFiles: [],
    },
    { root, id: () => id, capture: async () => { throw new Error('capture failed') } },
  ), /capture failed/)
  await assert.rejects(readFile(join(root, id, 'manifest.json')))
})

test('createBatch rejects a capture when the source revision changes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'party-buzzer-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { createBatch } = await import('./review/batches.ts')
  const id = '55555555-5555-4555-8555-555555555555'
  await assert.rejects(createBatch(
    {
      threadId: 'thread', annotations: [], sourceRevision: 'before', changedFiles: [],
    },
    {
      root,
      id: () => id,
      capture: async () => ({}),
      currentRevision: async () => 'after',
    },
  ), /source changed.*refresh/i)
  await assert.rejects(readFile(join(root, id, 'manifest.json')))
})

test('SubmissionGate runs simultaneous requests for one batch only once', async () => {
  const mod = await import('./review/plugin.ts').catch(() => ({})) as {
    SubmissionGate?: new () => {
      run: <T>(id: string, work: () => Promise<T>) => Promise<T>
    }
  }
  assert.equal(typeof mod.SubmissionGate, 'function')
  const gate = new mod.SubmissionGate!()
  let runs = 0
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  const work = async () => {
    runs += 1
    await held
    return { status: 'submitted' }
  }
  const first = gate.run('same-batch', work)
  const second = gate.run('same-batch', work)
  release()
  assert.deepEqual(await Promise.all([first, second]), [
    { status: 'submitted' },
    { status: 'submitted' },
  ])
  assert.equal(runs, 1)
})

test('markSubmitted preserves an acknowledgment that arrived while queueing', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'party-buzzer-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const id = '66666666-6666-4666-8666-666666666666'
  await writeFile(join(root, 'status.json'), JSON.stringify({ batchId: id, status: 'acknowledged' }))
  const mod = await import('./review/plugin.ts').catch(() => ({})) as {
    markSubmitted?: (dir: string, id: string) => Promise<{ status: string }>
  }
  assert.equal(typeof mod.markSubmitted, 'function')
  assert.equal((await mod.markSubmitted!(root, id)).status, 'acknowledged')
  assert.equal(JSON.parse(await readFile(join(root, 'status.json'), 'utf8')).status, 'acknowledged')
})

test('reportBatch acknowledges and completes only the named saved batch', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'party-buzzer-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const id = '33333333-3333-4333-8333-333333333333'
  const dir = join(root, id)
  const { mkdir } = await import('node:fs/promises')
  await mkdir(dir)
  await writeFile(join(dir, 'status.json'), JSON.stringify({ batchId: id, status: 'submitted' }))
  const mod = await import('./review/report.ts').catch(() => ({})) as {
    reportBatch?: (root: string, id: string, status: string, message?: string) => Promise<unknown>
  }
  assert.equal(typeof mod.reportBatch, 'function')
  await mod.reportBatch!(root, id, 'acknowledged')
  await mod.reportBatch!(root, id, 'ready', 'Implemented and tested.')
  const saved = JSON.parse(await readFile(join(dir, 'status.json'), 'utf8'))
  assert.deepEqual(saved, { batchId: id, status: 'ready', message: 'Implemented and tested.' })
  await assert.rejects(
    mod.reportBatch!(root, '44444444-4444-4444-8444-444444444444', 'ready'),
  )
})

test('reviewTags classifies every review scenario into bounded game/region and tier tags', async () => {
  const { makeReviewScenarios } = await import('./review/fixtures.ts')
  const { reviewTags, reviewSurface } = await import('./review/scope.ts')
  const { EXTENSION_GAMES } = await import('../shared/extensions.ts')
  const scenarios = makeReviewScenarios()
  const known = new Set([...Object.keys(EXTENSION_GAMES).map((id) => `@${id}`), '@quiz', '@duel', '@choice', '@closest', '@landslide', '@order', '@name', '@link', '@pin', '@night', '@poker', '@sketch', '@ink', '@bow', '@bow3d', '@tank', '@tug'])
  for (const s of scenarios) {
    const tags = reviewTags(s.id, 'board')
    assert.ok(tags.includes('@board'), `${s.id} carries surface tag`)
    assert.ok(tags.includes('@core') !== tags.includes('@poc'), `${s.id} is either @core or @poc`)
    assert.ok(tags.some((t) => known.has(t)), `${s.id} carries at least one game/region tag`)
  }
  assert.ok(reviewTags('poker-act', 'board').includes('@poker'))
  assert.ok(reviewTags('sketch-drawing', 'phone').includes('@sketch'))
  assert.ok(reviewTags('ink-clue', 'board').includes('@ink'))
  assert.ok(reviewTags('duel-rebound', 'board').includes('@duel'))
  assert.ok(reviewTags('duel-rebound', 'board').includes('@quiz'))
  assert.ok(reviewTags('bow-play', 'board').includes('@poc'))
  assert.ok(reviewTags('title-bow-ready', 'board').includes('@core'))
  assert.ok(reviewTags('title-bow-ready', 'board').includes('@night'))
  assert.equal(reviewSurface('board'), 'board')
  assert.equal(reviewSurface('phone'), 'phone')
  assert.equal(reviewSurface(''), null)
  assert.throws(() => reviewSurface('tablet'))
})
