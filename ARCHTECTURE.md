# Architecture

Single Node process serving three Preact surfaces (`/`, `/host`, `/board`, plus `/recap`) on a trusted LAN. The server owns gameplay; browsers send commands and derive presentation from role-projected state. No database, remote game service, authenticated host boundary, or dynamic plugin loader.

For setup and gameplay see [README.md](README.md); working rules and automated checks in [AGENTS.md](AGENTS.md); visual system and canon vocabulary in [docs/design.md](docs/design.md); non-obvious trade-offs in [docs/adr/README.md](docs/adr/README.md).

## Component map

```mermaid
flowchart TD
    Player["Player browser /"] --> Socket["useSocket / WebSocket"]
    Host["Host browser /host"] --> Socket
    Board["Board browser /board"] --> Socket
    Socket <--> Hub["Hub: routing, commits, buzz timers, views"]
    Player --> Upload["POST /spoken"]
    Upload --> Judge["Judge: answer window and verdict"]
    Hub --> State["state.ts: host actions and transitions"]
    Hub <--> Mini["Minigame runtime: fixed-step world and frames"]
    State --> Rules["Modes, scoring, items, duels, setlists"]
    Hub --> Snapshot["snapshot.ts + state.json"]
    Hub <--> Reader["Reader: packs, playback, autoplay"]
    Hub <--> Judge
    Reader --> Speech["Speech and alignment helpers"]
    Reader --> Judge
    Judge --> STT["Local transcription and answer matching"]
    Hub --> Views["viewFor: role-specific State"]
    Views --> Socket
    Socket --> Presentation["shared/wall.ts + browser components"]
```

`server/index.ts` is the composition root; `Hub`, `Reader`, `Judge`, and `MinigameRuntime` are in-process objects.

| Area | Owner | Responsibility |
| --- | --- | --- |
| Startup and transport | `server/index.ts`, `server/cert.ts`, `server/net.ts` | Load state, wire services, HTTP(S), `/ws`, `/spoken`, `/qr.svg`, `/recap.json`, `/pack-media/`, shutdown flush |
| Room coordination | `server/hub.ts`, `server/undo.ts`, `server/night.ts` | Connections, `dispatch`, 20-step undo history, buzz collection timers, autoplay night timers, role views |
| Game transitions | `server/state.ts`, `server/snapshot.ts`, `server/ledger.ts`, `server/nights.ts` | Apply host actions, persistence/undo projections, night ledger and keepsake writes |
| Buzz ranking | `server/resolve.ts` | Clamp and sort press timestamps, deduplicate players, exclude lockouts |
| Rule framework | `server/items.ts`, `server/duel.ts`, `server/setlist.ts`, `server/eligibility.ts` | Inventories/effects, duel seating, block progression, eligibility (never import `state.ts` or `hub.ts`) |
| Quiz modes | `server/modes/index.ts`, `shared/modes/types.ts` | Static registry (`trivia`, `quizbowl`, `buzzer`), typed options/memory, scoring hooks, `hostStatus` |
| Minigames | `server/minigames/runtime.ts`, `server/minigames/registry.ts`, `server/minigames/definition.ts` | Fixed-step world loop, input queue/acks, JSON + binary board frames, lobby, checkpoints, headlines |
| Extension games | `extensions/`, `server/extensions.ts`, `shared/extensions.ts`, `vite.extensions.ts` | Git-ignored external game repos built in ([extensions/README.md](extensions/README.md), [ADR 0027](docs/adr/0027-extension-games-are-folders-in-the-build.md)) |
| Reading and judging | `server/reader.ts`, `server/speech.ts`, `server/align.ts`, `server/eleven.ts`, `server/judge.ts`, `server/stt.ts`, `server/match.ts` | Pack prep/playback, cancellation scopes, ElevenLabs/macOS speech, attempt-scoped STT and answer matching |
| Shared contracts | `shared/protocol.ts`, `shared/legality.ts`, `shared/go.ts`, `shared/answers.ts`, `shared/scoring.ts` | Wire types, single legality table (`refuses`), desk next-step (`goOf`), multi-phone answer kinds, scoring primitives |
| Shared presentation | `shared/wall.ts`, `shared/choreography.ts`, `shared/tunables.ts`, `shared/desk.ts`, `shared/arrival.ts`, `shared/recap.ts` | Pure semantic moments, unified reveal/verdict choreography (`planMoment`), CSS tunable defaults, wall/phone/desk projections, recap cards (no DOM, clocks, or CSS colors) |
| Browser runtime | `client/useSocket.ts`, `client/link.ts`, `client/useReveal.ts`, `client/audio/engine.ts`, `client/audio/catalog.ts`, `client/audio/timeline.ts`, `client/audio/bed.ts`, `client/music.ts`, `client/synth.ts`, `client/css-tune.ts` | Synced room clock, reconnect/held buzz, reveal holds, instanced WebAudio engine, single-source `AudioCatalog`, `TimelinePlayer`, `BedController`, beds, synth |
| Browser surfaces | `client/Host.tsx`, `client/Player.tsx`, `client/Board.tsx`, `client/minigames.tsx`, `client/Stage.tsx` | Role-specific rendering, lighting rig, minigame registry, handover transitions |
| Local instruments | `tools/`, `tools/audio/`, `client/anim/`, `client/review/` | Lints (`boundaries.ts`, `comments.ts`, `gpu-lint.ts`), audio ingest/story/DSP/live-listen runner, hues/QA tools, frozen review workbench ([tools/README.md](tools/README.md)) |

## Startup and change propagation

`startServer()` loads `state.json`, builds `Hub`, `Judge`, and `Reader`, and installs one synchronous `onChange` hook running in order:

1. Queue coalesced disk save (throttled per path; flushed synchronously on shutdown).
2. Notify `Reader` (stop question audio when leaving `ARMED`; wake state waiters).
3. Notify `Judge` (align answer window to current attempt/leader).

For each `Hub.changed(cause)`: trace frame → role-projected broadcasts → `onChange`. Observers are synchronous and may trigger follow-up publications (no event bus).

Transport invariants:

- Only hashed `dist/assets/*` bundles are cached; fonts, `/qr.svg`, and `/sounds/*` use `no-cache` with SHA-256 ETags. `/pack-media/` serves images only, never pack text/answers.
- First socket frame is `build` (the current `dist/index.html` entry hash); mismatched clients reload once.
- Roleless sockets (before valid `hello`) receive only `build`, heartbeats, and pongs — never `State` or frames.
- Heartbeats run every `BEAT_MS`; missing `BEAT_MISSES` pings or holding >1 MB unsent across two beats terminates the socket so away presence and shot clocks stay accurate.
- `server/cert.ts` serves LAN wildcard TLS (`local-ip.sh`, [ADR 0005](docs/adr/0005-lan-tls-via-local-ip.md)); `server/net.ts` skips virtual interfaces and prefers `192.168.*`.

## Commands, commits, and runtime publications

```mermaid
sequenceDiagram
    participant UI as Host browser
    participant H as Hub
    participant S as state.ts
    participant O as Save / Reader / Judge
    UI->>H: host action
    H->>S: applyHostAction(state, action)
    S-->>H: applied / unchanged / refused
    alt applied
        H->>H: record previous snapshot and adjust timers
        H->>UI: broadcast projected state
        H->>O: onChange(state)
    end
    H-->>UI: actionResult
```

- `Hub.dispatch` is the commit boundary for host actions (including those initiated by `Reader` and `Judge` via in-process connections). `refused` and `unchanged` outcomes never touch undo history, timers, or broadcasts.
- Undo history holds up to 20 snapshots (`server/undo.ts` `undoLabel` + `mergeKey` collapses uninterrupted consecutive edits of the same setting into one undo step). Undo restores in place onto the same `State` reference.
- Player sockets may send only items, duel participation, answers, practice buzzes, quiz reactions, minigame inputs/lobby/touches, and PIN host-unlock (`unlockHost`/`lockHost`). All other `act`s are host-scoped (except `sound`, which host and board may merge without creating an undo step).
- Removed (`kick`) players keep their socket bound to their id so undo restores them lit, but all messages except `hello`/`ping` are dropped until an explicit `rejoin`, and `bump` in `shared/scoring.ts` refuses to score off-roster keys.
- `Hub.fragmentEnded(questionId, completed)` is a non-undo playback boundary that ignores stale questions and non-`ARMED` phases.
- **Minigames** (`server/minigames/runtime.ts`, [ADR 0015](docs/adr/0015-minigame-runtime-contract.md)): lifecycle phases ride `State`; live worlds stay in memory and broadcast via `minigameFrame` (or binary `ArrayBuffer` via `boardBinaryFrame` / `onBinaryFrame` for 3D scenes without Preact re-renders). `frameKey` suppresses identical JSON frames while fixed steps and `minigameAck` continue. `checkpoint`/`resume` lets long games (Poker) survive restart without exposing `checkpoint.data` to clients. `hostStatus` updates only on discrete events (each change triggers a state broadcast/save); live per-player rows ride `hostRows` on the host frame instead. `checkPacks` populates `state.unplayable` on boot, host `hello`, and `packs/*.txt` changes.
- **Night automation** (`server/night.ts`): under autoplay, `Hub` manages introduction dismissal, auto-opening/auto-starting non-Poker minigames (`state.autoMatch`), and closing results through `Hub.dispatch`. The `Reader` remains the sole issuer of `arm` ([ADR 0014](docs/adr/0014-setlist-never-arms.md)).

## Round lifecycle and identity

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> ARMED: arm a new question
    ARMED --> COLLECTING: first eligible buzz
    COLLECTING --> LOCKED: collection deadline
    LOCKED --> IDLE: correct
    LOCKED --> ARMED: wrong / rebound when permitted
    ARMED --> IDLE: next or reset
    COLLECTING --> IDLE: reset
    LOCKED --> IDLE: next or reset
```

| Identity / timing | Meaning |
| --- | --- |
| `questionId` | Fresh on `arm`; stable across rebounds of the same question |
| `attemptId` | Fresh on `arm`, rebound, and active-question undo; buzzes and attempt-bound effects carry it |
| `armedAt` | Scheduled opening (`ARM_DELAY_MS` ahead, [ADR 0003](docs/adr/0003-scheduled-arm-delay.md)) |
| `played` | Set once any question arms since last wipe; suppresses welcome screen between questions |
| Collection timers | Provisional reveal at 150 ms, lock at `COLLECT_MS` (1000 ms, [ADR 0006](docs/adr/0006-buzz-collection-window.md)) |
| Reader / Judge scopes | `AbortSignal` per question/clip ([ADR 0008](docs/adr/0008-reader-cancellation-scopes.md)); attempt+leader key on Judge |

Invariants:

- Every timestamp/deadline in `State` and minigame frames is server `Date.now()` ms. Clients always compare using `useSocket` / `useRoomClock` (enforced by `tools/boundaries.ts`). `useSocket` syncs against `performance.now()` using the median of the fastest half of ping RTTs and rejects degraded resyncs (`adopt`).
- `State.pausedAt` (runtime-only, kept across undo, never persisted) freezes `Reader`, `Hub`, `Judge`, and `MinigameRuntime`; `resume` shifts every active deadline forward by the paused span for zero drift.
- Buzzes for non-current `attemptId` are dropped. `server/resolve.ts` clamps press stamps to `[armedAt, arrivedAt]` (treating stamps >`STALE_STAMP_MS` early as arrival) and breaks ties by arrival order, never player id.

## State, role views, and presentation

`Hub.viewFor` projects role-specific views (host and board views are built and serialized once per broadcast; each phone gets its own):

- **Host-only**: `game.status` (`hostStatus`), `desk` (`DeskView`: undo labels, board count, `hostPin`, current/next pack question + answer).
- **Playing host (`conn.canHost`)**: PIN-authenticated player socket keeps full player redaction and adds only `hostPanel` (spoiler-free next `go`, undo entries, `overrideCorrect`). Never in `State`, undo, disk, or unauthenticated phone views (`server/host-combine.test.ts`).
- **Phone redaction**: `server/lifetimes.test.ts` is the authoritative ledger for every `State` field's undo, disk, and phone lifetime, and asserts board/phone `momentOf` parity ([ADR 0002](docs/adr/0002-moments-from-public-facts.md)). `round.whole` reaches the board at arm ([ADR 0016](docs/adr/0016-question-laid-out-whole.md)) and never reaches phones; `round.clued` and `round.answerShown` carry the minimal public facts phones need without leaking text.
- **Night ledger (`night`)**: sent as a separate `night` message just before its `state` only when `night.facts` reference or length changes; therefore `night.facts` must stay append-or-replace, never mutated in place.
- **Moments & surfaces**: `shared/wall.ts` (`momentOf`, `wallOf`, `phoneOf`, `lightOf`, `scoresOf`, `titleCardOf`) owns semantic moments and projections; `client/Stage.tsx` drives lighting from `Wall.light`; `client/Handover.tsx` freezes the outgoing surface across stage↔match transitions; `client/TitleCard.tsx` / `client/TitlePhone.tsx` render block intros and `ready` lobbies.
- **Ephemeral relays**: lobby `practiceBuzz` (`PracticeReceipt`) and quiz `react` (`ReactionReceipt`, 3 s per-player cooldown) bypass `State`, undo, and persistence.

## The host desk

`shared/desk.ts` projects the host view (`deskBoardOf`, `deskRoomOf`, `deskSetupOf`); `shared/go.ts` (`goOf`) derives the primary action (`primary`), passive room wait (`wait`), and secondary steps (`also`), pulling refusal reasons directly from `shared/legality.ts` (`refuses` and `START_RULES`) so the desk never maintains a second legality ladder.

`client/hostKeys.ts` maps all keyboard shortcuts in one table (`KEYS`), enforces `ASLEEP_MS` debounce after a `go` or leader change, gates offline/drawer/text-input focus, and handles release-triggered `Shift` (`shiftAlone`).

## Modes and composable rules

`server/modes/index.ts` statically registers `trivia`, `quizbowl`, and `buzzer` behind `GameModule<Options, Memory>` (`shared/modes/types.ts`). Options are sanitized at the registry/state boundary; mode memory stays private unless `viewModuleState` projects it.

- `onArm` runs only on fresh `arm` (not rebounds); `onWrong` receives host `neg` (`0` = no penalty); `onFragmentEnd` receives cumulative completed counts; hooks return item grants as data for `server/items.ts` to execute.
- `server/items.ts`, `server/duel.ts`, `server/setlist.ts`, `server/eligibility.ts`, and `shared/scoring.ts` are shared frameworks independent of concrete modes and never import `state.ts` or `hub.ts`.

## Reading and judging

- **Playback (`server/reader.ts`, `server/speech.ts`, `server/align.ts`, `server/eleven.ts`)**: pre-renders deduplicated spoken clips to cache (`textsOf` shared with `packCost` and `npm run voice`), supports joined clips with fold timestamps ([ADR 0009](docs/adr/0009-joined-read-and-fold-search.md), [ADR 0010](docs/adr/0010-elevenlabs-takes.md), [ADR 0011](docs/adr/0011-speech-playback.md)), cuts question speech on buzz, and plays quips/intros in a separate aside slot.
- **Multi-phone question kinds (`shared/answers.ts`)**: `choice`, `closest`, `landslide`, `order`, `name`, `link`, and `pin` all flow through `ANSWERS` rows and `runAnswers` / `settleAnswers` (skipping `COLLECTING`/`LOCKED` and mode scoring hooks). `K: name` keeps its full item list in private `Hub` memory and answers keystrokes via `namePeek`/`nameHint`. While a `K: pin` question is open, `viewFor` redacts `round.answers` values to `0` (`PIN_REDACTED`) for host and board views so coordinates stay private until reveal. `K: reveal` prices buzzes against `round.reveal` (`{ from, until, heldAt }`) and hides the image from phones until settled. Timed reveals (`useRevealHold`), scores beats (`useScores`), and the finale (`useFinale`) derive steps from server stamps (`settledAt`, `scoresBeat.at`, `setlist.spentAt`) on synced clocks rather than mutating state on timers.
- **Judging (`server/judge.ts`, `server/stt.ts`, `server/match.ts`)**: `Reader` primes private accepted answers; `Judge` binds uploads to `(attemptId, leader)`, pauses the deadline during transcription ([ADR 0012](docs/adr/0012-stt-native-helper.md), [ADR 0013](docs/adr/0013-stt-session-protocol.md), [ADR 0018](docs/adr/0018-answer-audio.md)), retries silent/false-start transcripts (`retryableReason`), and discards stale completions.
- **Browser audio (`client/audio/`, `shared/choreography.ts`, `client/music.ts`, `client/synth.ts`)**: zero-dependency instanced WebAudio engine + pre-rendered `.flac` kits ([ADRs 0017–0026](docs/adr/README.md)). Declarative `CueSpec` kits in `client/audio/kits/` ingest into `client/audio/catalog.generated.json` via `npm run audio:ingest`; extension games contribute optional pre-ingested `SoundKit` modules through `vite.extensions.ts` without touching core files. `planMoment()` in `shared/choreography.ts` plans every reveal, verdict, scores beat, and finale once for both `TimelinePlayer` (`client/audio/timeline.ts`) and offline story verification (`tools/audio/story.ts`). `AudioEngine.unlock()` in `client/audio/engine.ts` is the sole `AudioContext` creation/resume point; `catalog.filesFor(surface)` ensures phones never download board beds.

## Undo versus restart

`server/lifetimes.test.ts` is the authoritative table for every `State` field's undo, disk, and phone behavior — adding a field to `State` fails that test until classified.

Key non-table semantics:

- **Undo (`gameSnapshot` / `restoreGame`)**: preserves live connections and newly joined players, stops `Reader` and unprimes `Judge`, reopens restored collections/held verdicts under a fresh `attemptId`, aligns the Reader pack cursor (`ReaderSnapshot`), and suppresses intermediate stop broadcasts.
- **Restart (`persistedSnapshot`, v2)**: defaults missing/invalid fields rather than rejecting, drops unknown modes/setlist blocks, resets active rounds/duels/minigames (except checkpointed Poker hands), and writes the finale keepsake to `nights/<date>.json` (unless `clearNight` cleared the ledger).

## Development and validation

- **HMR with HTTP backend**: Vite's dev proxy targets plain HTTP on `:8080` and proxies `/ws` and `/qr.svg` (not `/spoken` — test mic flows against the built HTTPS server):

```sh
node --input-type=module <<'JS'
import { startServer } from './server/index.ts'
const server = await startServer({ tls: false, transcribe: null })
console.log(server.url)
process.on('SIGINT', () => { void server.close().then(() => process.exit(0)) })
JS
```

- **Dev-only instruments** (excluded from `npm run build`): `npm run motion` (`/anim.html`), `npm run review` / `npm run review:serve` (`/review.html`, isolated Vite loopback config; Ink/Sketch fixtures drive real definitions and throw on refusals).
- **Integration harness**: `server/e2e.ts` `FakeClient` asserts Hub message ordering (`welcome` → join, `night` → `state` → `actionResult`, `pong` after prior frames).
- **Trace checks**: `TRACE=1 npm start` writes `trace.jsonl`; `tools/trace.ts` and `tools/rules.ts` assert Hub-level state-machine invariants.

## Where a feature change belongs

- **New host command**: `shared/protocol.ts` + `shared/legality.ts` → `server/state.ts` → `server/actions.test.ts` → `shared/go.ts` / `client/Host.tsx`.
- **New mode rule**: `shared/modes/types.ts` + `server/modes/` → generic `hostStatus`/`OptionSpec` rendering → `server/modes/` tests.
- **New player ability**: `server/items.ts` / `server/duel.ts` / `server/eligibility.ts` → role-checked `Hub` act → `client/Player.tsx`.
- **New `State` field**: `shared/protocol.ts` → `server/snapshot.ts` + `Hub.viewFor` → classify in `server/lifetimes.test.ts`.
- **New display behavior**: `shared/wall.ts` + `shared/wall.test.ts` → surface component + `client/anim/scenarios.tsx` / `tools/review/fixtures.ts`.
- **New async operation**: pick `questionId` or `attemptId` scope + `AbortSignal` → test stale completion under stop, rebound, undo, and restart.
