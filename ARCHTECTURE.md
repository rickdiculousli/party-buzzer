# Architecture

This document maps the current implementation of party-buzzer. It is a single
Node process serving three Preact browser surfaces on a trusted LAN. The server
owns gameplay; browsers send commands and derive presentation from role-specific
state. Local speech is optional. There is no database, remote game service,
authenticated host boundary, or dynamically loaded plugin system.

For operation, see [README.md](README.md). For working conventions, see
[AGENTS.md](AGENTS.md). Visual language and naming live in
[docs/design.md](docs/design.md). Historical plans may describe older wiring.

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

Arrows show calls and data flow, not independent services. `Reader` and `Judge`
are objects in the same process as `Hub`. The composition root is
[server/index.ts](server/index.ts).

| Area | Owner | Responsibility |
| --- | --- | --- |
| Startup and transport | `server/index.ts` | Load state, construct services, HTTP(S), WebSocket, spoken uploads, shutdown flush |
| Room coordination | `server/hub.ts` | Connections, dispatch, undo history, collection timers, role views, change notification |
| Game transitions | `server/state.ts` | Apply host actions, distinguish outcomes, coordinate rule modules, load/save state |
| Minigame runtime | `server/minigames/runtime.ts`, `server/minigames/registry.ts`, `server/minigames/bow/`, `server/minigames/bow3d/`, `server/minigames/tank/`, `server/minigames/ink/`, `server/minigames/sketch/`, `server/minigames/poker/`, `server/minigames/tug/` | Match lifecycle, fixed-step simulation, queued inputs, JSON and binary board frames, ready lobby, touch relay and checkpoints; bow, bow3d, tank, ink, sketch, poker and tug rules behind registry definitions |
| Extension games | `extensions/`, `server/extensions.ts`, `shared/extensions.ts`, `vite.extensions.ts` | Games from other repos, cloned into a git-ignored folder and built in ([how to add one](extensions/README.md), [why](docs/adr/0027-extension-games-are-folders-in-the-build.md)) |
| Buzz ranking | `server/resolve.ts` | Clamp and sort timestamps, deduplicate players, exclude lockouts |
| Gameplay framework | `server/items.ts`, `duel.ts`, `setlist.ts`, `eligibility.ts` | Inventories/effects, seating, block progression, effect and mode eligibility |
| Mode rules | `server/modes/` | Static registry, options, mode memory, scoring hooks and host status |
| Persistence projections | `server/snapshot.ts` | Separate undo data from durable disk data; restore invariants |
| Undo labels | `server/undo.ts` | Name each undo step and say which steps join one run |
| Playback | `server/reader.ts`, `speech.ts`, `align.ts` | Pack preparation, cancellation, playback, reveal boundaries and autoplay |
| Spoken judging | `server/judge.ts`, `stt.ts`, `match.ts` | Attempt-scoped answers, local transcription, matching and verdict |
| Shared contracts | `shared/protocol.ts`, `legality.ts`, `go.ts`, `scoring.ts`, `modes/types.ts` | Messages, state types, host legality, the host's next step and reusable rule primitives |
| Shared presentation | `shared/wall.ts`, `shared/desk.ts` | Pure semantic moments and wall/phone projections; the host desk's three projections |
| Browser runtime | `client/useSocket.ts`, `link.ts`, `useReveal.ts`, `sound.ts` | Connection/clock lifecycle, reveal timing and browser audio |
| Browser surfaces | `client/Host.tsx`, `Player.tsx`, `Board.tsx` | Role-specific controls and rendering |
| Local instruments | `tools/`, `client/anim/`, `client/bench/`, `client/review/`, `vite.config.ts`, `vite.review.config.ts` | Simulations, trace analysis, visual/audio tuning, loudness standard, QA evidence (`tools/qa/`: kinematics, sound character, filmstrips, the link check), the sound bench (`tools/qa/bench.ts`: real-engine renders, metrics, pictures, rules and takes, auditioned at `/bench.html`), the band renderer (`tools/band/`: Strudel charts to committed WAVs), frozen-state review and Codex delivery |

## Startup and change propagation

`startServer()` loads `state.json`, constructs the Hub and fresh catalogs,
selects available transcription/alignment capabilities, constructs the Judge
and Reader, and attaches the Reader to the Hub. It installs a change callback
that runs, in order:

1. Queue the durable state save.
2. Notify the Reader, including stopping speech when play leaves `ARMED` and
   waking its state waiters.
3. Notify the Judge so its answer window follows the current attempt/leader.

For each `Hub.changed(cause)`, tracing runs first, then state broadcasts, then
that callback. These are synchronous calls; observers can cause further
publications. This is explicit wiring, not an event bus or transactional
observer system. A transcript publication and its subsequent verdict can be
separate frames.

The HTTP server serves the built SPA at `/`, `/host`, `/board`, and `/recap`,
assets from `dist/`, the join QR at `/qr.svg`, the night's recap as
`/recap.json` (the keepsake) and `/recap.svg` (a QR to `/recap`), and WebSocket
upgrades at `/ws`. Only hashed bundles under `dist/assets/` are cached; fonts,
the QR and sounds keep stable names and are served `no-cache`, so an open board
never plays a replaced sound. Every static file carries an ETag that is the
SHA-256 of its bytes: a browser asks again on each load and is answered `304`
with no body unless the file changed.
`POST /spoken?player=<id>` accepts an answer recording, or text for test tools.
The Judge decides whether the player currently has a valid answer window.

`server/cert.ts` handles cached local-ip.sh certificates; `server/net.ts`
selects a LAN address and builds join information: it skips virtual interfaces
(Docker, VPN tunnels, Apple peer-to-peer), which are never the party WiFi, and
prefers `192.168.`, what home routers hand out. The domain requires DNS on
joining devices. A raw HTTPS IP address does not match the wildcard certificate.
Closing the server disconnects sockets, closes HTTP connections, and flushes
pending saves.

Every `BEAT_MS` the server pings each socket and sends it a `beat` message
stamped with the server clock. A socket that misses `BEAT_MISSES` pings is
terminated, which marks its player away, and a browser that hears nothing for
the same span reconnects. So a phone that vanished shows as away, and so gets
Poker's short away shot clock, within about six seconds. A socket holding more
than about 1 MB unsent at two beats running is terminated too: every state is a
whole snapshot, so a reconnect catches up sooner than the backlog would drain.

The first message on every socket is `build`, the entry script named by the
`dist/index.html` being served at that moment (read per socket; no message
without a build). A page running a different hashed bundle reloads once, so a
server restarted onto a rebuilt `dist/` does not leave the room on old code. A
reloaded phone is back on the join screen and a reloaded board needs its click
for sound. Server sockets rely on two `ws` defaults: Nagle is off
(`setNoDelay`) and `perMessageDeflate` is not negotiated, so a small frame
leaves at once and uncompressed.

A socket has no role until its `hello`, and a `hello` naming no known role is
ignored. The Hub sends a roleless socket no state, minigame frame, practice
receipt, reaction or touch; it hears only `build`, beats and its own pongs. A
phone on the join screen is such a socket, so the unread question
(`round.whole`) and the full order never reach it.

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

`Hub.dispatch` is the commit entry for host actions, including actions initiated
by the Reader and Judge. `applyHostAction` checks shared legality and validates
mode/rule identifiers, applies a transition, and detects an actual state change.
Refused and unchanged actions do not spend history, cancel timers, or broadcast.
The host receives an explicit result; setlist file loading can also report a
failed result. Undo has its own restoration path inside dispatch.

Undo history is private to the Hub: up to 20 entries of a game snapshot and a
label, named by the pure `undoLabel` in `server/undo.ts`. An applied edit of the
setting the newest entry changed (`mergeKey`: the value, one score key, one
player's name, the answer window, choice or reveal time, autoplay on or off)
keeps that entry's snapshot and only renames it, so one undo takes back the
whole run. The merge applies only when no other change (a buzz, a join, a
timer) reached `changed()` since that entry's own step; otherwise the edit is a
new entry, so the earlier snapshot never swallows what happened in between.

Not every message is a host action. The `act` route also handles player items,
duel participation, reader controls, file operations, module operations, and
runtime publications such as fragments, revealed answers, and judge windows.
Those paths do not automatically inherit dispatch acknowledgments or undo.
Items, duel entry and answers are the only acts a player may send; every
other act is host-scoped (the Reader and Judge connect as host), so a phone can
never reveal a fragment or close a window for itself. A phone's socket stays
bound to its player id after a `kick`, so an undo of the removal restores a
connected player; while the id is off the roster, `Hub.handle` drops every
message from that socket except `hello` and `ping`. The Hub remembers removed
ids in memory: a `hello` carrying one binds the socket and sends state without
seating the player, unless it carries `rejoin`, which the phone sets only from
its join screen. `bump` in `shared/scoring.ts` scores only a key on the roster
(a player or a team), so no path can score a removed player. `kick` takes the
player off the roster and their score, and leaves every running record alone,
so until it ends a removed player still holds: their place in the current buzz
order (`round.order`, which a verdict can still name in `round.award` while
scoring zero), a duel seat (`duel.seated` and `round.buzzable`, until the duel
is resolved or cancelled; an unseated nominee's pool entry stays, and
`willSeat` skips it because only connected roster players are eligible), and
their seat in a running match (`minigame.participants` and the world's seat;
Tug and Poker's `presence` count them as away, so Poker's shot clock runs short
for them, and their match result scores zero). A compound setting
(`setSetlist`, `setAutoplay`) is always sent whole, so the server merges no
partial values. The `sound` act is the exception on both
counts: the host and the board may send it, and it carries a partial
`SoundSettings` that the server sanitises (volume clamped to 0..1) and merges
into `State.sound`. An unchanged result is not published, and the act is
never an undo step.
Reader/Judge runtime publications use in-process connection objects, not an
extra network socket.

Bow traffic uses that same continuously open WebSocket. Durable lifecycle
changes (`ready`, `countdown`, `playing`, `results`) ride ordinary projected
state. Aim and release inputs use `minigameInput`; accepted releases enter the
runtime queue and receive `minigameAck` when the next fixed step fires them.
On every runtime pump (roughly 60 Hz), `minigameFrame` sends the shared field to the board and only
the local control projection to a participating phone. The live `BowWorld` is
never written to snapshots. A restart or undo cannot reconstruct an in-flight
world, so it restores the match ready to replay. A definition may be untimed:
the runtime then ignores `durationSec` and completes when the definition's
`finished` hook reports true. Touches are relayed to the audience the
definition names and never stored.

Simulation cadence and publication are separate. Definitions may supply a cheap
semantic `frameKey`; unchanged keys suppress broadcasts while fixed steps and
input acknowledgements continue. Real-time 3D/2.5D minigames (`bow3d`) may also
supply `boardFrameEveryTicks` (e.g. `2` for 30 Hz board snapshots while stepping
at 60 Hz) and `boardBinaryFrame`, which `Hub.broadcastMinigame` sends over the
existing `/ws` socket as a binary `ArrayBuffer` (`Conn.sendBinary`) while
`useSocket.onBinaryFrame` delivers it directly to the board's imperative
Three.js scene (`client/stage3d/`) without triggering Preact `setState`. Three.js
is lazy-loaded only on `/board`; the built-in games' phones stay on lightweight DOM/SVG controllers
and receive deduplicated JSON frames only on score/hit/reload changes. Poker uses `frameKey` for actions, streets, presence,
reactions and level/turn deadlines. Dropped catch-up time also forces a frame to
rebase browser deadlines. Every hello receives its current role frame, including
private phone data only for that player. A secret rides only the frames of a
role that may know it (Poker cards once face up, Sketch's word at the reveal,
Ink's secret to its writers). A frame also carries the facts a surface would
otherwise have to infer from an earlier frame: Sketch's points for each right
guess and the drawer's payout, and Ink's last wrong letter with its time, so a
board that loads mid-turn agrees. Ink's frame carries the standing vote for
every role (`ballot`): each voter and choice with the option a hold would take
while a team votes ask or guess, and while it picks prompts only who has
picked and whether the picked pairs agree, never a pair, a card id or a
prompt. The step after a resolved vote carries how it ended (`decided`: the
step voted on, its last ballot and the resolve time) until the step changes,
so the board can hold the deciding vote; the step's ask-or-guess options come
from `inkChoices` in `shared/ink.ts`, which the server's refusal also reads,
so no surface offers an option the server refuses and the board never learns
the hand. A peek pick has no ballot: its rows are the vote. Heavy fields (Sketch strokes, the Ink pad, Tank
cover) ride a frame when they change and once a second, so a surface that
missed one recovers within a second. Poker's browser shot ring, level clock
and final-second tick cues run locally between pushes; they never rerender the
table to advance time. Moving cards and chips sound from their own frames: `Piece`
takes a cue per contact (`soundPlan` over `contacts` in `toss.ts`: start, air, tap, flip,
stop), so `pokerCues` keeps only moments with no motion of their own. Definitions without a key retain continuous frames.
A definition's `boardBinaryTo` names the players who get the board's binary buffer
beside their JSON frame, for a phone that draws the scene itself. The runtime stamps
`endedAt` (server time) on a session as it enters results; a new match drops it, and
a surface that joins late reads its place in an ending from it. The board always gets
the frame that finishes a match, even between its regular ones.

`client/poker.ts` owns the hand's moment: `pokerMoment` names it from the
shared frame and the clock (the frame's `phaseEnds` times the showdown's
beats), `pokerLight` maps it to the rig for Poker's registry row, and
`handCall`, `allInThisHand`, `potInPlay`, `oddsShown` and `roundSaid` give board
and phone the same winners, all-in seats, pot, held odds and round labels. Hole cards are not an input to
any of them.

The phone's local peek is owned by `PokerPlayer.tsx`, `poker-bend.ts` and `poker-peek-renderer.ts`; the renderer's mechanics are in [Poker motion costs](docs/audits/poker-animation/README.md#poker-motion-costs).


A long minigame can opt out of losing its world. Four optional definition hooks
serve it, and Poker is the one user. `checkpoint` returns a small durable
summary with a version; after each pump the runtime stores a new version in
`state.minigame.checkpoint` and reports `minigame:checkpoint`, which persists it.
Cancel keeps the checkpoint and results drop it; prepare starts without one. On
Start, a session holding a checkpoint calls `resume` instead of `create`, and
`resume` names the participants. The disk snapshot needs no special case: its
reset of a playing match spreads the session, so the checkpoint rides along.
`presence` hands the definition the connected player ids before each pump's
steps. `hostStatus` returns lines for the host desk (`HostStatusLine`), stored
in `state.minigame.status` when they change. Every minigame has one: its
`headline` line says what the room is watching in about 48 characters, from
facts every role has, and names players by id in `players`, which the desk
projection resolves to names ahead of the text; a `clock` line is a deadline
the desk waits on (Sketch's turn), and a timed
match without one shows its match clock; a plain line may carry an `until`
for a time the desk shows without waiting on it (Poker's blinds). A status line changes only on an
event of the match (a hit, a turn, a hand), never with a quantity that moves
every step: each change is a full state broadcast and a save, so Tug of war's
headline names the two sides and its winner, and the moving flag stays in the
frame. A new minigame adds a headline the same way and a test
in `server/minigames/headlines.test.ts`. A mode's `hostStatus` may add a
`headline` to its `ModeStatus` the same way. Every minigame also
has `hostRows`, the live match for the desk: a row per player, crew or team,
with an optional score and word. Rows are never state; they ride the host's own
frame at the board's cadence, and the desk adds each player's colour and lamp. Poker checkpoints at the start of
each hand, because its deck follows from the seed and the hand number; a resume
deals that hand again. That deck seed is drawn apart from the match seed clients
see, and a checkpoint's `data` never leaves the server: every view gets only its
`version` and `label`. Minigame results may carry a finishing `place` in place
of points.

A definition may name its `sides` before the match starts: a pure hook over the
seed, the connected players, the options, the lobby and the room. The runtime
stores them as `state.minigame.sides` at prepare, refreshes them on every Hub
`changed()` while the match is `ready` (so joins, leaves, lobby changes, cancel
and undo all reach them), and drops them at start. `create` forms the same
sides from the same seed and players: Tug's two sides, Tank's crews with
driver and gunner, Ink's Sun and Moon plus whoever is still picking, and
Poker's seat order. Bow and Sketch have none.

A definition may also state its `stakes`: one line saying what a match pays,
built from its own scoring constants and its clamped options. The server
stamps the line where a title card can read it without the registry:
`sanitizeBlocks` on a minigame's setlist block, and prepare (and a load from
disk) on `state.minigame`. Poker states none, and Tug states none at a value
of zero.

Each minigame's host-settable options are `MINIGAME_OPTIONS` in
`shared/protocol.ts`, the same `OptionSpec` schema the modes ship: the runtime
sanitizes `prepareMinigame` against it and the host renders its form from it.

A definition's `prepare` loads its pack (Ink's cards, Sketch's words) and
returns a refusal when the file is missing or malformed, so it stays a cheap,
idempotent load-and-cache. It also serves as the pack check:
`MinigameRuntime.checkPacks` runs every `prepare` (`unplayable` in the
registry) and keeps the refusals in `state.unplayable`, a runtime fact on every
role's view, outside undo snapshots and disk. It runs at boot, on a host
`hello`, and on any `.txt` change in `packs/` (a watch wired in
`server/index.ts`), so `refuses(prepareMinigame)` greys the desk's Open match
with the pack's reason and a fixed pack opens without a restart.
A setlist block may name a minigame (`isMinigameId`). Entering one leaves the
quiz mode alone; with autoplay off the host opens the match with the desk's go
(autoplay opens it, as below), and the hub moves
the setlist to the next block when that minigame closes, in the same undo step.

Under autoplay the Hub also runs the night across blocks (`server/night.ts` holds
the pure predicates; the timers are private Hub memory beside the collection
timers). Entering any fresh block raises an introduction (`server/setlist.ts`
`introduceBlock`, after setup and any duel), spoken by the Reader's `announce`
when a performing voice is on. One timer keyed by the arrival id dismisses it
after `autoplay.introSec`, for blocks after the first only: the first block's
introduction waits for the host's Continue, which also dismisses the others.
Dismissal starts the block: `prepareMinigame` with the block's options for a
minigame other than Poker (folded into the dismissal's undo step, so one Undo
restores the introduction with no match, and dispatched before the dismissal's
broadcast, so no frame shows the block at rest between the two; skipped while
its pack is unusable, and the go reads End introduction), `reader.carryOn()` for a block with a
pack, nothing for Poker, a packless block, or any block while a minigame is
still open. `carryOn` is `start()` without the spent-pack rewind, and both cut a
still-playing announcement. The match it opened is remembered by `matchId` in `state.autoMatch` (live state: on every role's view, outside the undo snapshot and disk; an undo keeps it only while the restored match is the same one, and the night's timers are armed again), so the title card's wait line and the desk say the box starts a match only when it will (`autoStarts`); while it waits in `ready`,
every connected player tapping Ready (`MinigameLobby.ready`) or a 60 s fallback
dispatches `startMinigame` (a fallback refused when it fires stays fired, so
the first change that makes the start legal starts the match), and `nextSec`
after results, plus the definition's `finaleMs` when the board plays an ending
first, the Hub dispatches
`closeMinigame`, which advances the setlist and raises the next introduction.
Every step goes through `Hub.dispatch`, is re-derived from state after each
`changed()` and undo, and accepts a refusal silently. A host cancel mints a new
matchId and is left alone. Timers clear on undo, `clearSetlist`, `setlistJump`
and autoplay off; the Reader stays the only `arm` issuer.
A definition's `create` receives the room (`MinigameRoom`: players, teams,
grouping, scores) as well as the participants, so a game can split sides from
standings or teams (Tug of war does). `finished` may end a timed match before
its clock (Tug of war stops at the mark) or after it (Tank battle ends once
its last shell has landed, ahead of the landing grace); see
`server/minigames/definition.ts`.
On the client, `client/minigames.tsx` holds one registry row per minigame — name,
timed flag, lobby side-picking, player surface, board surface and an optional
`light` that names the rig's light from the state, the board frame and the
clock (design guide §4, "Light during a match") — and
`client/minigame-info.ts` holds the JSX-free half of it, including
`MINIGAME_CATALOG` for the host's pickers and `matchFrame`, which every surface
uses to reject a frame from another game, role, or match.
A match waiting in `ready` is the block's title card on every surface, so a
game's own board and player surfaces mount from the countdown on. The board
passes every minigame board a `join` flag (`joinShown`: always in an untimed
match, at results of a timed one), and each board places
`<JoinCode small />` (`client/JoinCode.tsx`) inside its own layout, so a guest
can scan in mid-match. A new board places it too and adds results review
scenarios, so the fit check sees where it went.
A row with `lobbyOnBoard` draws its own lobby instead of the title card: its board
stays mounted from lobby to results, and `lobbyPhone` replaces the phone's title. A
game whose teams have seats lists them as `stations`, and a phone picks one with
the `station` lobby change.

Bow, Tank battle and Tug of war share their match pieces. `client/MatchClock.tsx`
owns the board's count (`MatchCount`) and clock (`MatchClock`, with its play
and last-seconds cues) and `useOnChange`, which fires once per change of a
value and never for the value a surface mounted with.
`client/match-words.ts` owns what a phone says around play: `watching` (not a
participant, or handed a spectator frame), `waitingLine` for ready and the
count, `matchPlace`, which places a Tank crew as one and gives no place when
nobody scored, `scoreless`, and `tugVerdict`, a Tug of war ending read from
the results alone for a surface that has no frame. `client/MatchResult.tsx`
renders a phone's ending from those, taking an optional headline and colour
(Tug of war's verdict, Bow's "No hits", Tank's "Draw"). The Bow, Tank and Tug
of war phones play every haptic through `client/haptics.ts`; the Poker phone
also calls `navigator.vibrate` directly. Each pattern there has a rank
(`RANKS`, with `tick()` lowest), and a pattern asked for while one of higher
rank is still playing is skipped, so a gun's tick never cuts a cannon's thud.

Bow's frames carry what its surfaces draw. A phone's own projection carries
`hits` and `misses`, so the phone reads its own verdict from a rise in either. The board frame adds `arc` (a
short sampled path) to each player whose bow is drawn, and `knocks` (how many
contacts it has had) and `tailKick` to each arrow. An arrow that lodges in a
target is moved along its line to the point nearest the centre, the point it
was scored from, so the drawn arrow sits in the ring it paid, and from then on
it carries `hit`: the target and the points it paid. `bowEvents`
in `client/bow-board.ts` is the one place board events come from: it diffs each
board frame against the one before it into hits (an arrow that gained `hit`),
clanks (a rise in `knocks`, near pairs merged) and a lead change, and returns
nothing across a gap, a new match or a rewind, so a board that joins mid-match
replays no events.

Tank's board frame gives each projectile `by`, the tank that fired it, so the
board flashes that tank's muzzle, and carries `kills`: each tank destroyed
since the last broadcast, with its victim, its scorer (`by`), where it fell
and the points it paid, and `hits`: one entry per gun round or shell that
took HP off a tank since the last broadcast, with its target, its shooter
(`by`), the weapon, where the target stood and the points it paid (zero on
the shooter's own tank). A killing hit is in both lists. The world fills
`kills` and `hits` during the pump's steps and `afterFrame` empties them
after each broadcast, so a board draws each once and a board that mounts
mid-match draws none.

Tug of war's board frame carries `pulls`: each player's count of taps the
world accepted this match, rising by one per accepted tap and never on a
refused one. The board kicks a player's plate when their count rises and
shows the counts once the match is decided.

`Hub.fragmentEnded(questionId, completed)` is a dedicated playback-to-mode
boundary. It rejects stale questions and non-armed phases, calls the current
mode hook, and publishes only if that hook changed state. It is not an undo
step. Keep this distinction when adding a new operation: a deliberate game
command, transient runtime fact, and playback event have different lifetimes.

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

This diagram summarizes the main paths; `shared/legality.ts` and mode rules
remain authoritative for whether a particular action is allowed. Autoplay can
hold a wrong verdict in `LOCKED` before a delayed rebound.

| Identity or timing | Meaning |
| --- | --- |
| `questionId` | Fresh on arm; stable across rebounds of the same question |
| `attemptId` | Fresh on arm, rebound, and active-question undo restoration; a buzz names the attempt it was pressed for |
| `armedAt` | Scheduled opening time, normally 300 ms after arming |
| `played` | A question has been armed since the standings were last wiped. Outlives the question, follows undo, and is saved, so the welcome wall does not return between questions |
| Collection timers | Hub-owned provisional reveal at 150 ms and lock at 1000 ms after first buzz |
| Reader session/cancellation | Controls pending preparation, playback and dwell work |
| Judge attempt/leader key | Rejects answers or transcription results belonging to an old opportunity |

Every timestamp and deadline in `State` and in minigame frames is server
`Date.now()` milliseconds. Browsers convert through the `useSocket` clock
offset; comparing one with a browser's own `Date.now()` is a bug on any device
whose clock drifts.

Several `Round` fields mean something by their presence. `judge` is
push-to-talk live for the locked leader (no `until`: the host ends a stall by
hand). `held` is a miss on the wall whose rebound waits for the Reader: the
phase stays `LOCKED` and `order` is emptied, so nobody may buzz and the Judge
has no leader to offer a window to. `truth` on a question every phone answers
is what "revealed" means.

The Hub drops a buzz that names any attempt but the current one, so a packet
that outlives its attempt cannot open the next, and counts a stamp that is not
a finite number as the arrival. Press resolution clamps client time to
`[armedAt, arrivedAt]`, except that a stamp more than `STALE_STAMP_MS` before
the opening is a stalled clock, not an early press, and counts as its arrival.
It takes the earliest press per player, and breaks equal
stamps by the arrival of the buzz that set the stamp, then by arrival order,
never by player id. This is jitter accommodation for trusted clients. Lockouts
use shared player/team score keys; effects and mode eligibility are checked
through `eligibility.ts`.

Effects assigned to an attempt follow its identity: an arm drops effects
stamped with the previous attempt and stamps unstamped ones with its own, so a
freeze fired between questions lands on the next, and `openRebound` restamps
live ones. A steal is such an effect rather than an edit to `round.order`,
which the Hub rebuilds from raw buzzes on every packet. Do not use equal timestamps,
a repeated player, or the number of displayed fragments to infer that async
work still belongs to the current question. Reader callbacks check question
identity and cancellation; Judge work checks attempt, leader, and primed answers.

## State, role views, and presentation

The authoritative `State` includes gameplay plus selected runtime facts and
catalogs. It is not sent unchanged to every role and is not saved wholesale.

`Hub.viewFor` projects a role's view. Where the Hub sends one (every broadcast,
and the reply to a host or board `hello`), the host view and the board view are
built and serialised once, however many sockets hold the role, and leave
without the ledger; every phone gets its own:

- Host and board receive the full buzz order and reader progress. Only the host
  receives computed `game.status` from the current mode's `hostStatus` hook,
  and `desk`, the host-only `DeskView` built in one place in `viewFor`: the
  newest three undo labels, newest first, `boards`, how many board
  connections are open, `hostPin`, the per-session 4-digit PIN (or `HOST_PIN`),
  and `question`, the pack question
  the Reader is reading or judging (`now`), or else the next one in the pack it
  would read: its fragments, how many the reader has started (`read`), the
  answer, and a choice question's options and right one or a closest
  question's true number. The Reader's `deskQuestion()` is the read accessor;
  it parses a pack the Reader has not loaded yet without rendering it. `desk`
  is never in `State` itself, undo snapshots or `state.json`, and the board's
  view carries no answer before the reveal (`server/desk.test.ts`).
- A player socket may unlock spoiler-free host controls (`conn.canHost`) with
  `unlockHost` (or `pin` on `hello`) matching `hub.hostPin`, and revoke them
  with `lockHost`; the server answers `hostAuth`. `conn.role` stays `'player'`,
  so `viewFor` keeps full player redaction (`round.whole`, `reading`, `desk`,
  unrevealed answers, and other players' private frames never reach that
  socket) and attaches only `hostPanel` (`HostPanelView`: recent undo entries,
  locked leader name, recent wrong-call summary for one-tap `overrideCorrect`,
  spoiler-free next `go`, and `canRewindQuestion`). `hostPanel` is never in
  `State`, undo snapshots, disk saves, or unauthenticated player views
  (`server/host-combine.test.ts`).
- Room-wide pause (`State.pausedAt`, runtime-only, sent to every role, kept
  across undo, never saved to disk) freezes `Reader` playback and all
  pause-aware `until`/`pausableDelay` waits, `Hub` collection and `night`
  automation timers, `Judge` answer windows, player input, and
  `MinigameRuntime.pump()`. `resume` shifts every active deadline (`armedAt`,
  `closesAt`, `climb.at`, `link.at`, `link.nextAt`, `settledAt`, `reveal`, `judge.until`, `scoresBeat.at`,
  `setlist.spentAt`, and `MinigameRuntime` `startsAt`/`endsAt`/`skippedMs`) by
  the paused span so clocks resume cleanly with zero drift. On the board and the
  phone every surface gets its `now` from `useRoomClock`, which stands still
  while the room is paused, so a drawing loop may hold on to it. The server drops
  an answer that crosses a pause on the network; `Player`'s `answer` keeps the
  last one and sends it again on resume and on reconnect if the server doesn't
  have it. A landslide keeps a player whose phone dropped off: `answerers` counts
  whoever holds a side. Undo entries also
  record `ReaderSnapshot` (`pack`, `pos`, `played`), so `undo`, `undoTo`, and
  `overrideCorrect` keep the pack cursor aligned with the restored round.
- Phones receive only their own order entries, plus the total buzz count.
  A phone's round also carries `clued`, whether a typed line or read fragments
  are up: the one fact about them that moment selection needs when their text
  is withheld, so a phone leaves a title card or a scores beat when the board does.
  When a round is idle with no question up, `viewFor` peeks `reader.deskQuestion()`
  to attach `round.nextKind` (`choice`, `closest`, `landslide`, `order`, `name`, `link` or `pin`) and, while `readingActive`,
  the upcoming `round.value`, so the Next question card names the upcoming kind
  and stakes on the very first idle frame. `Reader` also publishes `reading.valueRange`
  (min/max `V:` when a pack varies stakes) and `reading.images` (unique `/pack-media/...`
  URLs so the board can fetch and decode reveal/image assets ahead of time) to host and board views only.
  While a `pin` question is still open (`round.truth === undefined`), `viewFor`
  redacts `round.answers` values to `0` (`PIN_REDACTED`) for host and board views
  so no view outside a player's own phone holds their pin coordinates before the reveal.
  Their own entry marks whether it leads; a rounded `0 ms` margin can also
  belong to a later buzz.
  Reader progress and `round.whole` are always omitted, mirror or not:
  `fragIndex`/`fragTotal` would tell a player the question is about to end
  before the room has heard it.
- Phones receive revealed fragments and the revealed answer only when text
  mirroring is enabled; `round.answerShown`, set only in the phone's view,
  tells every phone that the answer is up without the answer. Mode memory is hidden by default; `viewModuleState`
  can explicitly project it.
- `readingActive` is public so all surfaces can select the same semantic moment
  without needing private playback progress.
- Players reach every role whole, with their `hue`, the identity colour every
  surface draws them in. The Hub assigns it at a player's first join
  (`nextHue` in `shared/hues.ts`), and it saves and undoes with the player.

The night's ledger is most of a host or board view by weight and changes only
at a verdict, a finished match, an item, an undo or a clear, so it rides its
own `night` message: to a host or board connection once after its `hello`, then
only when it differs from what that connection was last sent. The Hub reads
that from the ledger itself, by the identity and length of `night.facts`, never
by serialising it. The ledger is only ever appended to in place (the length
grows) or replaced whole (a new array: undo's `restoreGame`, `clearNight`, a
load), so every change moves one of the two. Editing a fact in place would move
neither; keep the ledger append-or-replace. The `night` message goes just
before the state of the same broadcast. `useSocket` keeps the latest ledger and
merges it into each state as `state.night` (`tools/conn.ts` and `FakeClient` do
the same), so the surfaces and `shared/wall.ts` read it as before, and it keeps
that ledger across a reconnect until the new socket's arrives, so a milestone
or recap stays on the wall in between.

The whole question **can be present in State** for board layout before it is
spoken. Phone redaction prevents reading ahead. Unrevealed accepted answers
remain private in Reader/Judge memory; the display answer enters State when
revealed. Keep those separate when adding content or projections. The board
receives the whole question text (`round.whole`) at arm, because it is a
trusted display that lays the clue out before the reveal. `/pack-media/`
serves a pack's images only (`packMediaFile` in `server/index.ts`), so a
pack's own text, which holds its answers, never leaves the server that way.

`shared/wall.ts` chooses a semantic moment from public gameplay facts plus local
presentation inputs (`open`, `settled`, `retired`, `revealing` while a closest
reveal is still playing out, and `scoresStep`). Its moments belong to ten
families; the `arrival` family (lobby, introduction) ranks above everything and, while
it is up, empties every other wall lane so retained verdicts and choices cannot show through;
`block:title` is derived and non-blocking: `titleCardOf` raises it for a setlist
block that has not begun with the round at rest, and for any match waiting in
`ready` (ahead of every other moment), it changes no legality, and an
arm, a started match or a clue on the wall replaces it. It and the blocking
introduction fill `Wall.title`, the one title card both render: the block's
words and stakes, the running order, the cast (the match's sides, else the
teams, else every player), the Ready count while a match other than Poker
collects it, and what the card waits for. `block:scores` ranks above all of
them while `state.scoresBeat` is set and its step is not over, with the round
idle, no clue up, no match open and no lobby; it fills `Wall.scores`
(`scoresOf`: rows with scores and shared places before and after, and one
call), and a phone reads its own line from it with `mine`; the `choice` family ranks first while a choice question is up, and the `closest` family likewise for a closest question.
A choice question keeps the clue in the middle band and puts `Wall.choices`, a
grid, in the band below, so no hero appears. Wall and phone projections use this shared decision; the wall selects
one middle occupant, such as a clue or hero. Browser effects supply clock and
animation progress. Equal inputs yield equal moments, but individual browsers
can be at different local animation stages. `momentOf` returns the first moment
that matches, so its order is the behaviour; `shared/wall.test.ts` pins the
placements. `phoneOf` keeps its own priorities rather than the wall's, because
it answers "may I press": a dead duel outranks a miss still being read, and it
shows no other name than the award's, which the wall shows too.

The wall also carries what the board's lighting and clock need, so the board
never branches on moments for them: `Wall.light` (`lightOf`) is one of eight
light cues, `Wall.countdown` is the deadline a countdown runs to and whether
everyone answered early, `Wall.takeover` is the attempt a leader buzzed in
(what the buzz-in flash and shake are keyed on), and `groovesAt` says whether a
moment plays the lobby bed. `client/Stage.tsx` renders the rig from `data-light` on the board;
`client/board-cues.ts` holds the pure rules for what the board plays (join
pitches, countdown ticks, finale steps), and `client/Board.tsx` supplies the
clocks and calls `client/sound.ts`.

`Wall.title` has one board component and one phone component.
`client/TitleCard.tsx` renders it inside the board's quiz wall (the board
mounts the wall, not the game's board, for a match in `ready`), and
`client/TitlePhone.tsx` is the whole phone while a title card is up, its
plunger sending `minigameLobby` Ready. A game adds to both only through its
registry row's `title` in `client/minigames.tsx` (`under`, `cast`, `phone`
components given the state and card); Poker's live in `client/PokerTitle.tsx`
and Phantom Ink's phone part is its `InkLobby` team pick.

`client/Handover.tsx` wraps what the board and the phone return, as the
`stage` side or the `match` side (keyed on `matchId`). When the side changes
it keeps the outgoing side's last render mounted, frozen at its last props,
over the incoming one for the length of `handoverPlan` (`client/handover.ts`,
pure: which layer shows from when to when, for `open` and `close`, wall and
phone). The spans go to CSS as delays set once at the change, so the outgoing
fade and the scores beat's first row run from the same paint; the component
keeps two timers: one hides all of the outgoing side but its headline once
the dim has run, the other unmounts it.
`HANDOVER` in `shared/wall.ts` holds the lengths, and `scoresLead` adds the
close's dim and rise to the `rows` step of a beat the server marked `match`
(it closed a match, not a block left by Next), on
every surface and in the server's `scoresLeft`. A frozen review, and reduced
motion, mount no outgoing layer.

Arrival state (`State.arrival`: an open lobby or a block introduction) is public
to every role, so `arrivalPresentation` in `shared/arrival.ts` serves the board and
phone alike. The Hub owns a lobby directly: `openLobby`/`closeArrival` for a lobby bypass
history and `onChange`, and `practiceBuzz` marks a player tested in State, then relays a
`PracticeReceipt` (lobby id, per-lobby `practiceSeq`, player) to every connection that has said hello. The
sequence counter and pulses are private runtime. Browsers keep the latest receipt per
player with local receipt time (`client/arrival-feedback.ts`, `usePracticeTime`); the
pulse lasts `PRACTICE_PULSE_MS` and is lobby-scoped, so a stale lobby's receipt is ignored.
`ArrivalBoard` and `ArrivalPhone` (the lobby) are mounted by their surfaces; the desk shows an
arrival through its projections, and its steps are refused by `refuses`, which asks
`arrivalBlocksPlay`, rather than by a second ladder.
The two kinds behave oppositely: an introduction holds play until the host
continues (`refuses` answers `introduction-active`), while a lobby never
refuses it and real play ends the lobby (`endLobby`). Any action that raises an
introduction stops the Reader quietly, so a reader mid-dwell cannot arm over it.

Quiz reactions take the same path. A phone that cannot buzz (`phoneOf`'s `react`
flag: locked out behind the leader, or a verdict up) sends `react` with one of
`QUIZ_REACT_LABEL`'s four words. The Hub checks `reactBlockReason`
(`server/eligibility.ts`, the same facts) and a 3 s per-player cooldown it keeps
in private memory, then relays a `ReactionReceipt` (question id, room-wide
`reactSeq`, player, kind) to board connections only. Nothing enters State, undo,
the snapshot or `viewFor`. The board keeps receipts with local receipt time
(`client/reactions.ts`): `shownPills` shows at most `PILL_CAP` for the current
question and counts the rest into one chip, and a receipt for another question
is dropped. Poker's reactions are a world input and stay as they are.

`client/main.tsx` chooses a surface by pathname. Each surface uses `useSocket`
for its own connection. That hook handles reconnection, stored player identity,
clock-offset sampling, and scheduled opening. Its clock is `performance.now()`
plus an offset, so a wall-clock jump cannot corrupt it; the offset is the median
of the fastest half of ping samples, because slow round trips are the ones WiFi
jitter distorts. A round trip bounds an offset's error at half its length, so a
resync replaces the offset only when its round trips were at least as fast or
its answer lies outside both bounds (`adopt`): samples taken through a stall
cannot loosen a good clock, and a clock that really moved is always taken. A
message sent while the socket is down is dropped, never
queued, with one exception: the latest buzz is kept until a state names another
attempt and is sent again after the hello on every new socket. A press during a
blip, or one written to a socket that was already dead, so still counts with
its own press stamp; `send` reports it accepted and the phone shows it taken at
once. The Hub drops it when its attempt has passed and keeps the earliest stamp
when it arrives twice. Local receipts (practice pulses, reactions) are not
replayed after a reconnect. Host controls use shared legality;
phone behavior uses the redacted view and phone projection rather than applying
full-state host rules.

The hook reports the link as `connecting`, `online` or `reconnecting` (online
earlier on this page); `connected` means `online`. It also reports `current`,
false from a drop until the first state on the new connection. `client/link.ts` holds the
pure decisions. Reconnects back off from half a second to five, each wait cut
by a random share so phones dropped together do not return in step. A phone
that slept can hold a socket that is open and dead, and its `performance.now()`
may not have advanced while it slept, so silence and the resync limit are
measured on the monotonic and the wall clock together, taking the longer. On
`visibilitychange` to visible, `pageshow`, `online` and `focus` a closed socket
reconnects at once with the backoff reset, and an open one resamples the clock
and is cut when no message arrives within `PROBE_MS`. Every beat is a clock
check too (`drifted`): a beat cannot arrive before it was sent, so a clock more
than `EARLY_MS` behind the stamp has a stale offset, the direction that stamps
presses early and wins. More than `LATE_MS` ahead counts as well; that bound is
loose because an idle phone's radio can hold a beat for a few hundred
milliseconds, and a stamp that runs late is already clamped to its arrival.
Either resamples the offset, at most once per `DRIFT_RESYNC_MS`. A press can
come before any of that: the phone wakes, the socket is still reconnecting, and
the held buzz carries a stamp. So `now()` itself compares the two clocks since
its last reading and adds a gap over `STALL_MS` to the offset at once
(`stalled`); the resample that follows refines it.

## The host desk

`/host` is one control room sized to the laptop's window, with no page scroll:
a top bar, three columns and a bottom strip (`.desk`, one CSS grid).

| Part | Owner | What it holds |
| --- | --- | --- |
| Top bar | `client/DeskBars.tsx` (`DeskTop`) | The desk and board lamps, the setlist rail, the Games and Players buttons |
| Left column | `client/DeskWall.tsx` | What the room sees: the board's moment in its light, the value, the pack question and its answer, the reader and the typed line |
| Centre column | `client/DeskGo.tsx` | The card that names the moment, the slot (the go as one slab on Space, or a plate with its reason or the running countdown when Space is off), the other steps and the line under them |
| Right column | `client/DeskRoom.tsx` | The room list: a row per player or team with its lamp, tag, last delta and score |
| Bottom strip | `client/DeskBars.tsx` (`DeskTape`) | Undo and the steps it would take back, the sound controls |
| Drawers | `client/HostSetup.tsx` (`HostGames`, `HostPlayers`) | Games and Players, laid over the centre and right columns |

`client/Host.tsx` owns the socket, the open drawer (mirrored in the URL as
`#games` or `#players`), key handling and the sleep timer, and hands each part
its projection.

Pure functions in `shared/desk.ts` project a host's `State` for the
parts, so host components render words and tags and keep no rules ladder of
their own:

- `deskBoardOf` is the left column. It goes through `wallOf`, so the desk names
  the board's moment and light from the same ladder, and takes a match's
  headline and clock from the status lines: a label and sub-line in canon
  words, the one running clock (`clock`: `{ until, label }`), what was heard,
  how many players are connected, and the desk question split into read and
  unread text, with whether its answer is on the board yet (`asking` says
  whether the moment can be a question: no match up, the block is not a
  match, the setlist is not spent; otherwise the question is left out). A
  clock's `label` is subject and verb for what happens at zero, so the desk
  can print it before "in 11 s": `Match starts`, `Match ends`, `Buzzers
  open`, `Buzzers close`, `Picking closes`, `Guessing closes`, `The box calls
  Wrong` (the answer window), and for the scores beat (its end from
  `scoresStart`) the band label of the moment the board shows after it,
  `Title card` or `Standings`. A game's `role: 'clock'` status line follows
  the same form (`Turn ends`) and wins over the match's own
  end. A waiting match is labelled `Title card`, as a block's title card at
  rest is. While a player has the floor the label is that player's name, as the
  board shows it. It skips the board's typing and penalty dwell (settled, and
  retired for a penalty), and has no clock for the hold, which `State` does
  not time.
- `deskBandOf` is the band at the head of the left column: the board card's
  title and sub-line. It drops any part of the sub-line that the title or the
  centre's eyebrow or headline already says, compared without case.
- `deskNowOf` is the centre card: eyebrow, headline, sub-lines and facts (the
  answer, only while the desk question is the one in play, `desk.question.now`;
  what was heard), the line under the steps (`then`), and the plate's reason
  when Space is off (`plate`; a refused go with no reason of its own shows
  its refusal's text). It carries no clock: the centre component takes the
  board's clock (`deskBoardOf`) beside the card. It reads
  the moves from `goOf` rather than deciding the step again. Under
  autoplay a waiting match's sub-line says whether the box starts it
  (`autoStarts` in `shared/arrival.ts`) or Space alone does, and that the box
  cannot start it yet while the start would be refused. The component
  puts the clock in the plate when Space is off and on the card when the slab
  is live, so it is drawn once.
- `deskCastOf` is the room list: rows in score order, or in match score from
  the host's frame rows while a match plays, each with a tag of one kind
  (`wait`, `done`, `floor`, `out`, `cold`, `gold`, `quiet`) and the delta of
  the last award or match. A match row's tag kind comes from the row's
  optional `tone` (`wait`, `done`, `out`, `turn`), which the minigame
  sets; a row with a word and no tone gets a plain tag, and so does `wait`,
  since a running match waits on its clock. `out` is a row out of play
  (folded, busted, destroyed) and draws dim. `turn` with a word lights the
  one player who acts. A game whose whole side acts sends its rows with that
  side first and lights none; it marks a member who has done their part with
  a `done` word (Phantom Ink's `voted`). A match's sides reach the desk
  only through a host row's
  optional `side` (`{ name, color?, key? }`), which the game's definition
  fills in `hostRows`; `shared/desk.ts` holds no game's naming or colour. A
  side with a `key` is coloured by the stylesheet (`data-side`), one with a
  `color` carries it. A host row with a side gives one row per player; a host
  row with several players and no side is one row naming them all, edged as
  its first player. While a match with its own sides runs, a player with no
  side is marked `outside`. On a team night each team has a head row (`head`:
  name, colour, place, score, delta) with its members' own rows under it and
  players with no team after the blocks, under a `No team` head row. A
  row's `place` comes from `placed` in `shared/scoring.ts` over the same
  keys the board and phones rank (the teams on a team night, else the
  players), so a tie shares its place on every surface, and no standings
  list states a place until a score is above zero (the finale's podium
  crowns the top score, even a room of zeros). The number
  column's header is the host frame's `unit` during a match (a definition's
  optional `hostUnit`: what its row number counts) and `score` outside one,
  and is empty when no row has a number. A match's results carry their points as the
  delta and are tagged by place only when the result has a `place`. The award carries `playerId` and `teamId`, so the desk never finds
  a player by name. A spent buzz order gives no tags once the question is
  settled.

A match can lend the centre card one picture: the host frame's optional
`meter` (`HostMeter`: two sides, each a label, the colour the board gives
that side, and a lean from -1 to 1, negative toward the first side). It comes from the definition's `hostMeter(world)` hook,
rides only the `role: 'host'` frame, and the desk draws it while the match is
playing. Tug of war fills it with the rope's position, the only quantity
that decides its match; no desk component names a game.

`shared/go.ts` (`goOf`) is beside `shared/legality.ts` and answers the desk's
other question. For every state of the night it returns `Moves`: the go, the
one step that moves the night forward (`primary`); the room's action when the
host has none (`wait`); the other legal steps (`also`); and in a minigame's
ready phase who has not readied (`unready`), listed only when phones are asked
to ready up (`readyAsked` in `shared/legality.ts`, the rule the phone's Ready
button uses). Each step carries the exact message the desk sends and, from
`refuses`, the reason the server would refuse it, so the desk dims the step
and says why before a press. It never decides legality itself:
`refuses(startMinigame)` asks each minigame's start rule (`START_RULES`, the
same functions the definitions' `startable` hooks use; Sketch adds its word
count, which only the server knows). `goOf` takes the browser's `open` and
`now`, because three goes depend on the clock: while a scores beat runs
(`scoresStepAt`, the step the board computes; `deskBoardOf` takes the same
`now`) there is no go and the step that follows it waits among the other
steps, the finale has no go while its
podium runs, and a stalled room (`stalled`: buzzers open for `STALL_MS` with
no buzz, no reader and no answer window) has Time up as its go instead of a
wait. `willSeat` (whether the duel vote has a pair) lives there because the
go, the room list and the board all ask it.

`client/hostKeys.ts` binds every key in one table, `KEYS`: a key maps to a
command (the go, pause, a drawer, close, undo, mute) or to an ordered list of
step ids, and `stepFor` fires the first of those steps that `goOf` offers, so
changing a key is one row. `capFor` gives the key cap a step's button shows,
from the same table. `keyHit` decides whether a press acts: never on key
repeat; offline only the drawer keys and close, which send no message; with a
drawer open only undo, mute, close and the drawer keys, and Space is the
browser's while focus is inside the drawer, so it presses a focused button
or summary. A refused step sends
no message: `keyHit` answers with its refusal, and the desk shows that reason
on the line under the slab for a few seconds, as a click on the dimmed step
does. `shiftAlone` holds the rule for Shift, which fires on release: only
when no other key went down while it was held, no click landed, and it was
held no longer than `SHIFT_MS`. The sleep rule: Space, N, C, W, X, Shift and a click on the slab do nothing for
`ASLEEP_MS` after the go or the answering player changes, so a double tap
cannot skip the step that just appeared or score the player who just took
the floor, and the slab shows itself asleep for that time; a Shift held from
before the change does not score. The desk counts as offline from a drop
until the first state on the new connection (`current` from `useSocket`), so
no key acts on a stale room. `goOf` adds Cancel duel to the other steps
whenever a pair is seated and the server would accept it, and offers the
extra steps (the duel menu, Draw two, the picked pair's Seat, Skip block),
so no component holds a rules ladder. While a duel is open it is the desk's
moment whatever the current block is: `goOf` gives the duel's steps, and
`refuses(prepareMinigame)` answers with the duel's reason.
`refuses(openDuel)` answers `duel-no-pair` for a random draw with too few to
draw from. `refuses(closeDuel)` answers
`duel-no-pair` for a pair that cannot be seated (not both in, the same
player twice, one team) and for a draw with fewer than two to draw from, so
the desk says why before the press and the hub refuses it after. Keys never fire while focus is in a text field, a select or a
`contenteditable`, or with a modifier held.

`desk.boards` is host-only and built in `viewFor` with the rest of `desk`; the
top bar's board lamp and the first-open checklist read it. `desk.undoId`
identifies the step Z takes back, so the strip can tell two steps with one
label apart.

## Modes and composable rules

`shared/modes/types.ts` defines `GameModule<Options, Memory>`. A mode gets a
restricted context of players, teams, grouping, scores, round, and its own game
options/memory. Its option schema is checked against its typed option fields.
The heterogeneous registry and wire format necessarily erase some of those
concrete types; options are sanitized at the registry/state boundary.

`server/modes/index.ts` registers trivia, quizbowl and buzzer statically. Optional hooks
cover arming, buzz eligibility, scoring, completed fragments, host acts, status,
viewer memory, and item grants. Trivia uses framework defaults. Quizbowl owns
power cutoff, neg/bounceback rules, and optional item grants. Buzzer stamps
zero-point awards and never locks anyone out; its `scoreless` flag rides the
catalog so the host desk can hide value, standings, reader and duels without
naming the mode.

Hook contracts a mode can rely on: `onArm` is the fresh-question reset and runs
only on `arm`, never on a rebound; `onWrong` receives the `neg` the host sent,
where 0 always means no penalty; `onFragmentEnd` gets the cumulative completed
count from either playback path; and without `viewModuleState` players see none
of the mode's memory.

The Reader reports completed fragments for both joined and fragment playback.
Quizbowl interprets that event to end power; it returns semantic status such as
“Power open” for the host to render. The Reader and host UI do not interpret
quizbowl options. The older `powerEnds` host act remains a compatible path.

Modules declare item grants as data. `items.ts` validates recipients and executes
named or random grants. `shared/scoring.ts` owns score-key selection, score
increments, and lockout helpers. Neither feature needs an import back into the
state transition coordinator.

Duels own entry/voting, seating, and who may participate. Setlists own block
configuration and progression, delegating settings changes through state
transitions. Saved pack/setlist catalogs are handled by `packs.ts` and
`setlists.ts`. These are framework capabilities shared across modes.

In a teams grouping the two duel seats come from different teams (a duel inside
one team scores for both sides), and a player votes only for someone on their
own team. `duelOnArm` runs only on `arm`, so a rebound keeps `missed` and goes to
the other seat alone. `arm` is refused (`duel-nominating`) while a duel has no
seated pair, so the room never buzzes on a question while it is still choosing
who duels; the Reader waits on that refusal before arming its next question. An unseated pool dies with a mode or grouping change,
since it was gathered under the old one; a seated pair survives both.

A block's setup re-applies only when the block is fresh, so the host's
mid-block tweak and a pack's per-question `V:` stand. `setSetlist` keeps the
current block when the new list still reaches it, re-applying setup but never
reopening its duel, which would wipe a vote pool. `next` advances the setlist
only past a played question (`armedAt > 0`), and `resetRound` never spends one.

A mode switch is allowed while idle; choosing a different mode normally resets
scores unless the transition requests preservation. Updating options on the
same mode keeps scores and existing memory until its lifecycle hook resets it.
This is a bounded game-mode interface, not a general-purpose plugin lifecycle.

## Reading and judging

The Reader owns question packs and in-memory per-pack positions. Selecting a
pack starts queued speech preparation, with cached clips and bounded rendering
concurrency. Preparation can continue in the background, but each question waits
for its required audio before the Reader arms it. Setlist packs can be queued
ahead of their blocks. Texts are deduplicated across packs, because clips are
keyed by spoken text and two renders on one cache path would race; `textsOf`
is the one list a read speaks, shared by `packCost` and `npm run voice`, so the
price shown is what gets sent. A spent pack keeps its position past the end,
so a setlist stops there rather than wrapping.

The Reader treats a question as over only when the round is `IDLE`: a penalty
stamps an award while the rebound reopens, and an unjudged question stays
`ARMED` after the reading so a late buzz still lands. Question audio and asides
play in separate slots. The question stops whenever the round leaves `ARMED`,
since a voice talking over a buzz gives the clue away; quips, cues and
introductions play over the payoff and stop only on stop or pause.

With alignment available, the Reader plays a joined question and uses located
fragment/clause boundaries for progressive reveal and resume. Without alignment
capability, it uses fragment clips. A failed alignment of a joined clip can
produce coarse end-of-clip reveal. Speech uses `say` and media inspection, with
a compiled Swift seeking player when available and `afplay` as fallback.
Without native speech commands, playback degrades to silent text progression.

With `ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID` set, `server/eleven.ts`
renders ElevenLabs v4 takes in place of `say`. Each take is cached beside its
per-character timestamps, and folds come from those timestamps rather than from
transcription. That voice
also performs: a question's `S:` script is spoken in place of its fragments,
`R:` plays on a right answer, and `server/quips.ts` picks sparse verdict quips
from `packs/quips/pools.txt`, each line its own take. The Reader prices
the unrendered text per pack (`packCost`) for the host screen. A failed take
falls back to `say`.

Buzzing interrupts speech. Autoplay waits for verdict, applies the configured
dwell, then rebounds or advances. Seeking can resume at the interrupted clause;
a joined clip without seeking support can restart from its beginning. Reader
cancellation prevents stopped/replaced sessions from driving later questions.

Each question has a kind. `speakQuestion` reads read and shown questions the
same way; a shown one publishes every fragment at the arm, and the mode still
hears each fragment end as the voice passes it. Before arming, `nextCueFor`
names an upcoming `choice`, `closest`, `landslide`, `order`, `name`, `link` or `pin` question in the next-question voiceline,
and `arm` carries `choiceCount` so the board renders dimmed placeholder tiles
while listening.

Every question that all the phones answer takes one path, whatever its kind.
`shared/answers.ts` holds one row per kind in `ANSWERS`: which answers are
valid, what each one earns, which count as right, and any facts the reveal
needs. A row holds functions, never a flag for the shared step to branch on.
`runAnswers` in the Reader opens an `answerWindow`, which publishes
`openAnswers` (the window's number, any choices or unit, and `closesAt` when
there is nothing more to read), then waits for every connected player who may
answer (`allAnswered`), the deadline, or the host's `closeChoice`. A choice
question's options are read first and its clock starts when that clip ends.
Moving `closesAt` moves the deadline phones and board show. Pausing
the voice while a window is open pauses the room.

A landslide question is up to ten of these windows. `runLandslide` opens one per
statement, and each opening replaces `round.climb` through the row's `open`,
while `answers` carries over, since standing still is a call. When a window
closes the Reader sends `rocks` with the statement's truth, and `dropRocks` in
`shared/landslide.ts` moves the climbers. `climb` keeps each climber's ledge
before and after the rocks, so every surface times its own fall from
`climb.at`; `climb.left` counts the statements to come once somebody is up,
and 0 ends the climb. Scores move once, at `settleAnswers`, so undo takes back
the whole climb.

A `K: name` question ("Not said yet") opens one 45-second window and accepts
many claims per phone. `Reader` sends the item list to `Hub` via private
`nameList` memory (never put on `State` or disk), and each phone's keystrokes
hit `namePeek`, which `Hub` answers privately with `nameHint` using `lookupName`
in `shared/name.ts` without broadcasting `State`. Claims arrive via `act: answer`
(first arrival only), append to `round.named.claims`, and end the window early
when `nameCleared(round.named)` makes `allAnswered` true. `settleAnswers`
attaches `round.named.missed` for the board reveal, while `viewFor` omits
`missed` from every phone view so the full list never leaves the server.

A phone sends one act, `answer`, with the `questionId` and `window` it is
for, so an answer from an earlier question or window is refused by
`answerBlockReason`. A highlighted option or a typed number goes as a `draft`:
the hub holds it privately and `commitDrafts` counts it when the window
closes. The round keeps one record, `answers`, which `viewFor` cuts to the
viewer's own. `settleAnswers` carries the right answer, pays without calling
the mode's scoring hooks, and records `truth` and `paid`, plus `nearest` and
`guessed` on a closest question; all of that is public once settled. The
round stays `ARMED` until then and never passes through `COLLECTING` or
`LOCKED`. Shown and choice text reaches phones regardless of the mirror.
The board plays the reveal on the `closestTimes` schedule, a choice reveal on
`choiceTimes`, an in-order reveal on `orderRevealTimes`, and a pin-it reveal on
`pinRevealTimes`; `revealTimes` in `shared/wall.ts` gives each reveal's light
and end from the round, the phones and the board's standings hold the
pre-settle picture until it is done (`useRevealHold` in `client/useReveal.ts`,
feeding `Local.revealing` and `heldMoment`; under reduced motion it holds no
choice, order or pin reveal, on every surface), and under autoplay the reader adds
that time to the dwell. A settle stamps `round.settledAt`, and the hold
belongs to that stamp, not to the question: a settle after an undo carries a
new stamp and plays its own hold from dark. `holdStep` in
`shared/reveal-hold.ts` turns the time since the stamp, on the synced clock,
into the step, so a surface that loads mid-reveal joins the step the room is
on and one that loads after it shows the result at once. The board starts its
CSS reveal (`Choices`, `ClosestLine`) that far into its schedule, measured
once per stamp.
The finale follows the same pattern: `enterBlock` stamps `setlist.spentAt`
when the setlist is spent (re-stamped by a jump to its end, which is Replay),
and `finaleStep` in `shared/wall.ts` turns the elapsed time into the
ceremony's step; `useFinale` re-renders the board and the phones at each
boundary on their synced clocks, so nothing writes state on a timer.
The scores beat closing each block follows it too. `closeBlock` in
`server/setlist.ts` writes `state.scoresBeat` (an id, the close time, the
block's game, `block` (the index of the setlist block it closed, which the
desk's rail reads to keep that block current; absent for a match outside the
setlist), its `gains` by standings key, its `winners` (each a standings key with the name to show), and `still` when no
row changes position) when a quiz block
advances past its last question and when any match closes, in the setlist or
opened by hand. `blockGains` in `shared/recap.ts` sums the night's facts: the
`verdict` facts of that block, back to the last fact of another block (so a
replayed block counts only its latest play), or the `minigame` fact of that
match; `matchWinners` names a match's place 1, else its top scorers above 0.
A close with no gains and no winners, or one that spends the setlist, leaves
no beat. The beat is undo state and never written to disk; a phone sees it
whole. `setSetlist`, `clearSetlist`, `setlistJump`, `clearNight`, `openLobby`
and `arm` clear it, and the match close re-writes it after its own jump.
`scoresStep` turns the elapsed time into the beat's step from the beat alone
(the count lasts one slot per gainer, a `still` beat has no climb), so the
server's `scoresLeft` and every surface agree; `useScores` hands it
to `wallOf` as `Local.scoresStep` (`'over'` once it has run), and under
autoplay the next introduction's timer adds `scoresLeft` to `introSec` and
the voice's line for that introduction waits the same `scoresLeft`. A match
the night opened starts `READY_SHOWN_MS` after everyone is ready, so the last
Ready is seen.
`scoresOf` projects the beat as `Wall.scores` (`ScoresWall`: each row's
before and after, gain, places and move, and the one call); the board draws it
with `client/ScoresBeat.tsx` and a phone draws its own line, read through
`mine`, with `client/ScoresPhone.tsx`. Neither decides who leads or who moved.
The board's stagger, slide and leave times are pure functions in
`client/scores-beat.ts`. While the beat is up the board's sidebar is off
screen, so the standings come back already at the paid scores.
The board places the guesses on a line scaled by `shared/closest.ts` only at
the reveal, so no number is up while the room is still guessing.

A picture reveal (`K: reveal`, which needs an `I:` picture) is a buzz question
read like a shown one. Its `arm` stamps `round.reveal = { from, until }`: the
arm instant and `revealSec` after it, in server time. That one public fact
drives both halves. `shared/scoring.ts` prices a buzz from its clamped stamp
against it (`revealValue`: 2× in the first quarter, a quarter less each
quarter, 1× once sharp), and `correct` pays `leaderValue` (quizbowl adds its
power bonus to the same number). A `wrong` stamps `reveal.heldAt` with the
leader's stamp, and `openRebound` (or an undo that reopens the attempt) moves
the window with `resumeReveal` so the picture carries on from there. The wall
projects it as `Wall.reveal` (`revealHeldAt`: a miss, else the leader's press),
and `client/RevealPicture.tsx` draws the mosaic through a canvas on a fixed
250 ms step (`client/reveal.ts`), beside a stakes chip that decays on the same
steps. Under autoplay the reader's buzz window is the buzz beat after the
picture is sharp, recomputed when a rebound moves it. `viewFor` keeps a reveal
picture off phones until the question is over, and then sends it only with the
mirror on.

The Reader primes the Judge with private accepted answers. The Judge offers an
answer window for the current locked leader, accepts a submission, transcribes
when necessary, matches it, and sends the verdict through `Hub.dispatch`. While
transcribing, the Judge pauses the window's deadline (leaving `round.judge` up
so the phone keeps its mic warm) and rejects concurrent uploads. Silent or
false-start transcripts (`retryableReason` in `server/match.ts`, checked only
after `matchAnswer` misses) reopen the remaining window rather than scoring
wrong, bumping a near-empty clock once to a short grace floor that marks the
next try final; a player still holding `Talk` when the clock expires gets a
one-second mid-attempt grace via the `talking` signal, also as their final try.
`Talk` also checks held-only PCM energy (`hasVoiceEnergy` in `client/wav.ts`,
excluding the 500 ms pre-roll) so silent accidental presses stay local.
Submitted-attempt tracking prevents reentrant state publications from opening
another submission for the same opportunity. Late results after re-prime,
rebound, undo, or another question are discarded.

Question voice comes from the server machine. Browser cue audio is a separate
system. `cues.ts`
defines each cue's recipe and loudness tier, `sound.ts` schedules cues, owns
the mixer and reads scoped tunables, `music.ts` generates the tension bed and plays the groove's loops, and
`synth.ts` supplies synthesis primitives, split into a pure `schedule` tested
in Node and a `render` that only walks its steps on WebAudio.
A layer's source is an oscillator, the noise table or a file (`{ file }`, a URL
under `client/public/`). A file layer runs through the same envelope, filter,
drive, pan and sends as any other; `head` is where in the file it starts and
the envelope gates how much of it plays. The files are band audio: Strudel
charts in `client/band/`, rendered ahead of time by `npm run band` to
`client/public/sounds/band/` and committed (`tools/README.md` has the tool).
Strudel is the studio and never ships: the game holds only the rendered WAVs.
`client/band/charts.ts` is the one table of charts. A phrase chart is a whole
one-shot moment, played as one layer of a cue's recipe beside synthesized
layers. A voice chart is one instrument for a bed: it plays one pitch per slot,
and `music.ts`, which decides every note of a sequenced bed, asks `slotOf` for
the file and the `head` of the pitch it wants. A loops chart is a whole tune
rendered to one FLAC per layer (`loopFile`), each as long as the layer takes to
repeat; the groove is one (`client/band/groove.strudel`, its layers and their
band sizes, pans and sends in `client/band/groove.ts`). `FILES` in `sound.ts`
is every file a recipe, a voice chart or the groove names. `HEARD_ON` in `cues.ts` says which cues a phone plays,
and `unlock` fetches and decodes the files of its own surface when it makes
the context (`filesFor`): the board its cues' files, the bed voices and the groove's loops, a phone
only its cues' files, the host desk none (it plays only the synthesized typing
tick), so a new file layer needs no priming call and a phone downloads no bed. `startBed` asks again for the bed voices and a cue for its
own files, so a file that failed to load is fetched again; `primed` resolves
with the files that did not load. A cue played before its file is decoded
plays its other layers.
A layer is a source, an envelope and an optional filter. Its envelope is
relative to its own peak: `level` is a share of the peak, and the fall at the
end of `decay` (with no `level`) or of `release` reaches `FALL_DB` (60 dB) under
the peak, so a layer's slope is the same whatever its `gain` and a re-level
never changes a sound's shape. A glide and a filter sweep run over the layer's
whole life, from its start to its stop. It may add `fm` (a
second sine into a sine carrier's frequency, at `ratio` times the carrier and
following its glide), `drive` (a tanh `WaveShaperNode` after the filter), `pan`
(a `StereoPannerNode`) and `room` and `hall` (send amounts into two shared
reverbs); each costs no node when absent, and `schedule` clamps each to
`RANGE` and treats zero as absent. The order in a voice is source, envelope,
filter, drive, gain, then the sends and the pan side by side. A driven layer's
envelope peaks at a fixed level and its `gain` is applied after the shaper, so
`gain` stays a plain level and never changes how hard the layer is driven; a
panned layer carries a √2 makeup, so centre equals an unpanned layer and the
two channels' power is the same at every position (a stereo file takes no
makeup: its panner passes centre unchanged). `schedule` emits no ramp of zero
length where a layer starts: a layer with no `attack` starts at its peak and one with no `decay`
steps to its `level`. `shaper` (the curve and its
makeup), `impulse` (the two reverbs' stereo impulse responses, from a
seeded generator) and `noiseTable` (one second of seeded noise at 48 kHz, which
every noise layer loops; the browser resamples it to its own rate) are pure and
shared with the offline model, so both sides play the same numbers. A noise
layer starts at a random place in the table, or at its `head` when it has
one: a headed layer is the same samples on every play, so a hero or event
cue's first milliseconds and its peak are fixed, and a test holds every noise
layer of those cues to a `head`.
A missing sound is silence, never an exception. The mixer is one graph per
page: cue voices into an sfx bus, beds into a music bus, both stereo, both
through a safety limiter (`LIMITER`: -2 dBFS, no attack, so it acts on the
first sample over; `limiterTrim` cancels the gain the browser adds for a
threshold), then a master gain that `setMix` glides to the
room's volume, or to zero when muted; `music: false` stops the beds and their
scheduler. A bus builds its own room or hall convolver the first time a voice
sends to it (`sendTo`), so a bed's tail follows the music gain and its ducking
and a surface that plays no sends builds none; `prime` builds a cue's reverbs
ahead of its first play, because the build is tens of milliseconds on the main
thread. A bed's sends pass through faders that follow the bed's own fade. The board
and the host desk hand it `state.sound` whole; a phone hands it only the mute,
at full volume with no music, so the host's Mute silences the room and a
phone's loudness stays its owner's. `play` drops a cue it cannot sound now
(`cold`: no gesture yet, a hidden page with a stopped context, an interrupted
context) instead of queueing it for the moment the context wakes. A hero or
event cue ducks the music bus for its own length. `unlock` is the only place a
context is made or resumed; `onGesture` runs a surface's first-gesture work
after it, and any later gesture or return to view resumes a suspended or
interrupted context. The tension is a pure function from sixteenth and
intensity to notes, tested in Node; its player schedules 150ms ahead on the
audio clock from a 25ms timer and skips a sixteenth already past, so a
throttled tab never bursts. The groove plays its loops from one origin, each
looping its own buffer, and the same timer switches each layer on or off with
a 10 ms ramp ending 10 ms before a bar line (`switches`, by `sizeOf` the
intensity at that line), so a size change waits for the next bar and a
recorded hit that starts a few milliseconds early is not cut; a loop whose
buffer is not decoded yet joins in phase when it is. Each layer feeds one
room at the amount `groove.ts` gives: by default the game's own room or hall,
tapped before its pan; when `ROOM` there is `tune`, the tune's room, tapped
after its pan as Strudel feeds its reverb. The tune's room is `tuneRoom` in
`client/band/shared.strudel`, the file the band pipeline puts ahead of every
chart; `npm run band` renders it through Strudel's own reverb to
`/sounds/band/room.wav`, and `sendTo` loads a send named by a file into a
convolver like the game's own.
`bedIntensity(x, overMs)` is a ramp on the audio clock: the groove reads its
target at each bar line as the room fills, `tension` reads it at each note as
time runs out, and `startBed(bed,
offsetMs, endsInMs)` puts a bed's first beat on a moment the surface names and,
given when a countdown ends, starts the pattern on the step (`firstStep`) that
finishes its cycle at zero. Levels follow one
standard: `tools/loudness.ts` renders each recipe offline in stereo (file layers
from their WAVs, by the same steps as the engine), measures
its level as the ear sums it (K-weighted power, the mean of the two channels,
through a 100ms leaky integrator, at its highest: a held sound reads its LUFS
and a short one reads lower by its shortness) and
holds every cue to a tier (hero, event,
signal, foley, air), each bed to the level it holds (the median of its 400ms
windows) with its loudest moment at or under the foley tier, and every true peak (four times oversampled)
under the limiter's threshold on every noise draw tried; `npm run loudness -- --apply` rescales a cue onto its tier. Levels
are set for the board; the phone surface plays everything 6dB down
(`setSurfaceGain` in `client/main.tsx`). `playSpaced`
queues the board's marks `--mark-stagger` apart, and the first after a cue in
`CLEARS` (the slam) waits that cue's clearing time. Browser
microphone recording is handled by `Talk.tsx`, `recorder.ts`, and `wav.ts`.

## Undo versus restart

`server/lifetimes.test.ts` is the source of truth: one row per `State` field for undo, disk and phone, checked against `gameSnapshot`, `persistedSnapshot` and `viewFor`.

| Data | Undo snapshot | Disk snapshot |
| --- | --- | --- |
| Players, teams, scores, settings, inventories | Yes | Yes |
| Connection flags and catalogs | Preserve live values | Rebuilt; players start disconnected |
| Board sound settings (`sound`) | Preserve live values; Undo never moves the volume | Yes; a file without them loads the defaults |
| Current round/question and mode memory | Yes, with restore rules | No; retain round value and mode configuration |
| Playback state and judge window | No | No |
| Setlist position | Yes | Yes |
| The night's ledger (`night`), absent from phone views (`/recap` fetches the keepsake instead) | Yes; undo retracts its facts | Yes |
| Arrival introduction (`blockKey` survives a restore, `id` does not) | Yes, restored under a fresh id | No |
| Night automation timers and the match autoplay opened | No; undo clears them | No |
| `autoplay.introSec`, minigame lobby `ready` | Yes | Yes |
| Arrival lobby, tested ids, practice sequence | No; undo cancels a lobby | No |
| Reaction sequence and cooldowns | No; never State | No |
| Reader per-pack cursor | No | No |
| Attempt-bound effects | Restored and restamped | Excluded; unassigned effects can persist |

`gameSnapshot` and `restoreGame` define undo. Hub retains at most 20 snapshots
for applied actions. Restore preserves new arrivals and their scores (a returning player whose hue
an arrival took gets a free one), removes
fields absent from the snapshot, and leaves current catalogs/connections intact.
Undo restores into the same `State` object, so subscribers keep their
reference, and suppresses the runtime frames that stopping the Reader and a
minigame would publish, so the room sees one restored frame.
Undo stops reading and unprimes judging. A restored collection or held verdict
reopens; a settled leader can remain locked for manual judging. A fresh attempt
identity invalidates old work. Audio and pack position are not rewound.

`persistedSnapshot` defines version 2 disk data (version 2 added `night`; a
version 1 file loads with an empty ledger). `state.ts` coalesces writes per
path: the first change schedules one write and later ones only replace the
queued snapshot (a throttle, not a debounce, so a game that keeps changing
still saves), and close flushes synchronously. This is a whole-file
snapshot, not a journal or database. Loading supports the prior unversioned
shape, initializes mode memory, gives a player without a hue one, and resets the round. It defaults rather than
rejects: missing fields are filled and re-clamped, an unregistered game falls
back to trivia, setlist blocks naming unknown games or duel rules are dropped,
and a duel, `round.buzzable` and the Reader's running flag never survive a
restart. Unknown versions or unreadable data fall back to a new state with
diagnostics. Snapshot support is
not a universal migration for all historical field or directory renames.

The night's ledger is recorded by `server/ledger.ts` (pure) from `Hub.dispatch`,
`completeMinigame` and item use, and derived into milestones and recap cards by
`shared/recap.ts`. Once the setlist is spent, `server/nights.ts` writes the
keepsake to `nights/<date>.json`, named for the local date of the night's first
fact so a party past midnight keeps one file; the host's `clearNight` forgets
the ledger, and a cleared night writes nothing, so it cannot blank the file.

## Development and validation

Native TypeScript runs directly under the pinned Node version. Vite builds the
browser application into `dist/`; the server does not build or watch it.

For HMR, the current proxy requires a plain HTTP backend at 8080. From the repo
root, this starts one without certificate or transcription-helper setup:

```sh
node --input-type=module <<'JS'
import { startServer } from './server/index.ts'
const server = await startServer({ tls: false, transcribe: null })
console.log(server.url)
process.on('SIGINT', () => {
  void server.close().then(() => process.exit(0))
})
JS
```

Run `npm run dev` in another terminal. This uses the normal saved room unless
you supply another `statePath`. Vite proxies `/ws` and `/qr.svg`, but not
`/spoken`; use the built HTTPS app for microphone flows.

`npm run motion` opens the standalone workbench. Its scenarios mount real
components, and its save endpoint edits marked CSS tunables and cue recipes,
checking every part of a save before writing any file, because half a save is
worse than none.
The sound-library endpoints inspect local raw audio and adopt processed clips
using a locally installed `ffmpeg`, writing assets and credits. Those development
endpoints and `anim.html` do not ship in the production build.

`npm run bench` renders the real audio engine offline in headless Chromium and
keeps each run as a take under `.qa/sound/takes/`: WAVs, pictures and a
scorecard judged by `tools/qa/bench/rules.json`. The scorecard holds each
sound's level over time beside its metrics, and a take's WAVs can be measured
again without rendering. Its analysis takes PCM and
imports no engine code; only `bench/engine.ts` bundles `client/sound.ts`,
and it can bundle any commit's. `npm run bench:audition` serves `bench.html`,
which lists and plays the takes through a read-only development middleware;
neither ships in the production build.

`npm run review` uses a separate loopback Vite configuration. It serves
role-projected scenarios generated through `Hub.viewFor`, then mounts the real
board and player components with an explicit frozen socket fixture. In preview
mode those components suppress sockets, clocks, audio, wake locks, microphone
access, haptics, and actions. The review frame adds a transparent selection
layer, so disabled controls can be annotated without invoking them.

The review Vite plugin owns the development-only `/__review/*` routes. It
captures selected frames with Chromium, atomically writes ignored bundles under
`.review/batches/`, and invokes `codex queue` with argument arrays to target the
exact supplied terminal conversation. `tools/review/report.ts` is the narrow
status path back from that agent. None of these pages, routes, or tools are part
of `npm run build`. Static review fixtures do not validate real timing, speech,
microphone, network, or multi-device behavior. The Ink and Sketch fixtures
reach their states by playing inputs through the real definitions and throw on
any refusal, so a preview never shows a state the game cannot reach. The fit
check opens a fresh page per scenario and surface: one page reused for the
whole sweep crashes Chromium after about five hundred loads.

| Validation area | Where to look |
| --- | --- |
| Actions, legality, history, persistence | `server/actions.test.ts`, `server/snapshot.test.ts`, `shared/legality.test.ts` |
| Ranking and WebSocket behavior | `server/resolve.test.ts`, `server/hub.test.ts`, `server/integration.test.ts`, `server/heartbeat.integration.test.ts`, `client/link.test.ts` |
| The phone's and board's link in a real browser (held buzz, resume, clock drift, ledger, build reload) | `npm run qa:link` (`tools/qa/link.ts`) |
| Reader cancellation, timing and reveal | `server/reader.test.ts`, `server/reader.joined.test.ts` |
| Judging and stale answers | `server/judge.test.ts` |
| Mode boundaries and composed rules | `server/modes/*.test.ts`, `server/game-modes.integration.test.ts`, duel/setlist integration tests |
| Presentation and scoring | `shared/wall.test.ts`, `shared/scoring.test.ts`, `client/*.test.ts` |
| Tooling, audio asset processing, loudness tiers and QA probes | `tools/*.test.ts`, `tools/qa/*.test.ts` |
| How the cues and beds sound through the real mixer (level, anatomy, spectrum, stereo, small speakers, call and answer) | `npm run bench -- take <slug> --why "…"`, then `compare` and `/bench.html` (`tools/qa/bench.ts`); its analysis, pictures and rules are tested in `tools/qa/bench.test.ts` |
| Frozen preview isolation, annotations and delivery bundles | `client/review.test.ts`, `tools/review.test.ts`, `npm run test:review` |
| Physical phones, microphones and room audio | `docs/manual-checklist.md` |

`server/e2e.ts` provides real WebSocket clients and isolated server fixtures.
Its `FakeClient` waits on the Hub's message order rather than on timers: a
`welcome` before the join broadcast, the ledger before the state it belongs to,
state before `actionResult`, and a `pong` after every earlier frame, so
reordering those in the Hub breaks the integration tests.
Logic tests inject speech/transcription/alignment capabilities. `npm test`
collects all five test locations; `npm run typecheck` and `npm run build` cover
compilation and bundling. Native speech capability and real devices still need
appropriate platform validation.

`TRACE=1` records Hub changes to `trace.jsonl`; `tools/trace.ts` inspects them and
`tools/rules.ts` checks trace invariants. The trace sees Hub facts only, not the
board's `settled` and `retired` dwells, so dwell-timing bugs belong to the
motion harness. Simulation, probes, fakes, and walkthroughs
are active clients: they change whichever room they connect to.

## Where a feature change belongs

- **New host command:** protocol and shared legality, state transition, dispatch
  outcome/history tests, then host control and result presentation.
- **New mode rule:** typed mode options/memory and hooks, registry entry if a new
  mode, generic status/schema rendering, and composed gameplay tests.
- **New player ability:** item/duel ownership and eligibility, role-checked act
  handling, phone control, and effects/lockout tests.
- **New state field:** choose live ownership, role visibility, undo and disk
  lifetimes explicitly; test restoration and redaction where affected.
- **New display behavior:** semantic moment/projection when it changes meaning;
  browser components and workbench scenarios when it changes presentation.
- **New asynchronous operation:** choose question or attempt scope, cancellation,
  stale-result checks, and behavior under stop, rebound, undo, and restart.

Keep these paths explicit. The existing boundaries support adding features
without requiring another coordination framework or separate mode-specific UI.
