# Tools

What each runnable tool is for and how to call it. This page is the tools' manual; `npm run probe` with no steps prints only a one-line summary.

## tools/probe.ts

A scripted round, for when you need one exact moment to happen on demand.

`sim.ts` plays a believable game, which is the right instrument for watching
the board over time and the wrong one for inspecting a single frame: you wait
on dice for the photo finish you wanted. Probe is the other half — you say
precisely who buzzed, how far behind, and what the host did next, and it
happens on the spot, the same way every time.

  npm run probe -- join:Ada,Bo arm buzz:Ada@40,Bo@45          a photo finish
  npm run probe -- arm                                        open the buzzers
  npm run probe -- clear                                      put the room back
  npm run anim                                                every anchor, on repeat

Steps run in order, left to right, and then the process exits — leaving the
board on whatever frame the last step produced. Nothing is being held up from
here: the screen is server state, so a one-shot command is enough to park the
room on an exact moment and walk away from it.

Probe's players carry ids like `probe-ada`, so running the same command
repeatedly resumes the same people instead of stacking up duplicates, and
`clear` can find them again later. Anyone who joined from a real phone is left
alone, and `buzz` only ever drives the script's own players.

Steps:
  join:A,B,C       connect players under those names
  value:400        set what the question is worth
  arm              open the buzzers (waits for ARMED before moving on)
  buzz:A@0,B@120   press, at that many ms after the buzzers open
  correct          award the leader
  wrong[:200]      dock the leader and lock them out, re-arming for a rebound
  next             clear the round
  reset | undo     reset the round / undo the last host action
  pack:name.txt    pick a pack and wait out its synthesis
  autoplay:on:4:2:12  autoplay on, payoff dwell, rebound pause, introduction (seconds)
  mirror:on        show question text and images on the phones too
  rewind           forget where every pack got to, so a walkthrough repeats exactly
  read             start the reader on the chosen pack or the block's
  armed            wait for the buzzers to open — the reader arms, not you
  done             wait for the reader to finish the pack
  mode:trivia      pin the mode (resets scores, as a host mode switch does)
  direct           drop any setlist — the one step that touches a setlist probe did not set
  act:name[:data]  host-scoped act (fragment / powerEnds / revealAnswer)
  speak:A=text     A's transcript, POSTed as text/plain into the judge
  say:A=words      the same, but spoken: `say` renders the words to a clip and
                   the clip goes in as audio, so STT and the matcher both run
  pick:A=C@1500    picks on a choice question, by letter, that many ms after
                   the choices go up (@0 by default); waits for it to settle
  guess:A=1700@800 numbers on a closest question, that many ms after guessing
                   opens (@0 by default); waits for it to settle
  teams:R=A,B/S=C  teams grouping, those teams, those players on them
  setlist:t*2@p.txt,q*1:v
                   setlist: mode*count blocks, @pack the reader takes that
                   block's questions from, a trailing :rule opens a duel for
                   the block it follows
  jump:1           jump the setlist to that block index
  duel:vote        open a heads-up duel under that rule id
  minigame:prepare[:secs]  open the current setlist block's minigame (or the one named); start | close
  ready            every joined player taps Ready in the open minigame lobby
  in:A,B | out:A   volunteer / back off, from those players' own sockets
  vote:A=B,C=B     A votes for B, C votes for B (`=`, not `>`: no quoting)
  react:A=ooh,B=legend
                   reactions from those players' phones (ooh, noway, tooslow,
                   legend); the hub keeps one per player per 3 s
  unvote:A         A takes their vote back — the tally counts down
  seat[:A,B]       close the window: resolve by rule, or seat those two
  cancel           call the duel off
  wait:1200        hold, in ms — the only step that exists for your eyes
  clear            put the room back: duel off, teams undone, players gone, the night forgotten
  loop             repeat the whole script until Ctrl-C

A note on pacing a `loop` script: to sit on the open buzzer before anyone
presses, push every offset out by that much (`buzz:Ada@1000,Bo@1250`) rather
than adding a `wait` after `arm`. The deltas the board draws are relative to
first place, so the timeline is identical either way — but a `wait` would let
all four packets arrive in the same tick, and the marks would appear at once
instead of landing one after another.

## tools/sim.ts

Synthetic self-play. Fills the room with bots that buzz like people so you can
watch the board and a phone across a real game — especially the timeline,
which only tells you anything once you have seen a photo finish and a
runaway question back to back.

It is an ordinary client: real sockets, real protocol, real clock sync. The
server has no idea these aren't people, so what you see on the board is what
a real room would produce.

  npm run sim                          against http://localhost:8080
  npm run sim -- 5                     stop after five questions
  npm run sim -- 5 2                   five questions, half speed, for watching
  npm run sim -- 5 1 http://box:8080   against another host
  npm run sim -- 5 1 --game quizbowl   switch the room's mode first

The env vars (ROUNDS, PACE, URL, GAME) still work; positional args win.
Ctrl-C removes the bots on the way out, so your real game is left clean.

## tools/sim-bow.ts

Synthetic self-play for the bow minigame. Fills the room with bots that draw,
aim and release like people, so you can watch the board through real matches:
crowded targets, arrows glancing off stuck shafts, and mid-air collisions.

Like `sim.ts` it is an ordinary client over real sockets. Bots aim by
rebuilding the seeded world from projected state (the same seed and
participants the server used), solving a shot to a target, then adding
their own aim error.

  npm run sim-bow                        endless 40-second matches
  npm run sim-bow -- 3                   stop after three matches
  npm run sim-bow -- 3 20                three 20-second matches
  npm run sim-bow -- 3 20 http://box:8080

Ctrl-C cancels the match and removes the bots, so your real game is left clean.

## tools/sim-ink.ts

Synthetic self-play for Phantom Ink. Eight bots join, crowd onto Sun until it
is over capacity, then two move to Moon, volunteer, and play until a team
wins or the pad fills. Each team has three Guessers: they tap the options they
are voting on, split their votes, drift toward the leading choice, and Force a stalled vote. Writers print a word
per clue in hand-drawn capitals, one letter to a slot, and a peek adds that row's next letter;
and a guessing bot spells half the word, misses its team's first guess and wins on the
second. A team with a borrowed phone types its own guesses; bots on it leave the keyboard alone.
Needs packs/phantom-ink.txt on the server; on a checkout without it, start the server
with INK_SAMPLE=1 to use the packs/ink-sample.txt deck.

  npm run sim-ink
  npm run sim-ink -- 2500                  one bot action every 2.5 s
  npm run sim-ink -- 2500 http://box:8080

Join a phone under a bot's name (Ivy, Jax, Kai, Lux, Mo, Rex, Sol, Tia) before running
to watch that bot's view; the bot plays for it. Ivy and Lux are the Writers. The log names
every role and prints the secret word, so a borrowed phone can spell its own guess.

Ctrl-C closes the minigame and removes the bots it created.

## tools/sim-poker.ts

Synthetic self-play for Poker. Six bots join and play a fast tournament to
one winner: small stacks, one-minute levels and a five-second shot clock.
Fay never acts until three are left, so the shot clock plays her hands; the
last three shove often so the match finishes. Folds send a flick, so the
board shows flights. Every betting beat checks that no chip appeared or
vanished.

  npm run sim-poker
  npm run sim-poker -- 300                  one bot look every 0.3 s
  npm run sim-poker -- 300 http://box:8080

Solo plays heads-up against you: join a phone first, then one bot (Ada) takes
the other seat at the default stack, blinds and 30-second shot clock, and
acts after about 1.5 s. Your phone is never kicked.

  npm run sim-poker -- solo
  npm run sim-poker -- solo 3000            Ada takes about 3 s per action

The match ends on its own; Ctrl-C stops it, clears the Poker session and its
checkpoint, and the bots leave.

## tools/sim-sketch.ts

Synthetic self-play for Sketch. Eight bots join and play one match: a drawer
picks a word and scribbles; guessers send wrong guesses, the odd close one,
and the right answer once their skill allows. Phones already in the room play
along. The log names each drawer and word.

  npm run sim-sketch
  npm run sim-sketch -- 400                  one bot action every 0.4 s
  npm run sim-sketch -- 400 http://box:8080

The match ends on its own; Ctrl-C ends it early. Either way the minigame
closes and the bots leave.

## tools/sim-tank.ts

Synthetic self-play for the tank minigame. Bots join, get paired into crews
by the server, and fight. Drivers work the dial like a person: point at a
heading, drive forward through the arc while the hull swings round, circle
the nearest enemy at mid range, back off when crowded, and steer around the
cover in front of them. Gunners select an absolute world heading and fire once
the slewing turret is actually lined up. Solo crews aim their fixed turret
with the hull.

Bots read the shared field through a board connection, like the TV does.

  npm run sim-tank                        endless 60-second matches
  npm run sim-tank -- 3 30                three 30-second matches
  npm run sim-tank -- 3 30 http://box:8080

Ctrl-C cancels the match and removes the bots.

## tools/sim-tug.ts

Synthetic self-play for the tug of war minigame. Fills the room with bots that
tap at personal rhythms (steady, masher, bursty, lazy), so you can watch the
rope on the board through real matches.

Like `sim.ts` it is an ordinary client over real sockets.

  npm run sim-tug                        endless 30-second matches
  npm run sim-tug -- 3                   stop after three matches
  npm run sim-tug -- 3 20                three 20-second matches
  npm run sim-tug -- 3 20 http://box:8080

Ctrl-C cancels the match and removes the bots, so your real game is left clean.

## tools/fakes.ts

Fake players with fake scores, for filling out the standings when you're
working on the board or the phone dial and don't want to run a whole sim.

  node tools/fakes.ts add [n]     join n fakes (default 8) with random scores
  node tools/fakes.ts remove      kick every fake
  URL=http://box:8080 node tools/fakes.ts add

IDs are pinned to fake-01..fake-99, so re-running `add` retargets the same
players instead of minting duplicates, and `remove` can never touch a real
player. The fakes disconnect when the tool exits; their roster entries and
scores stay until you remove them.

## tools/voice.ts

Hear the paid voice without starting the game.

  npm run voice -- quizbowl-lite.txt               what's new, what's cached, how long each runs
  npm run voice -- quizbowl-lite.txt --go          render the new lines (spends credits)
  npm run voice -- quizbowl-lite.txt --play        play the performed lines: S:, R: and the quip pools
  npm run voice -- "[snickers] Okay. [deadpan, quick] Absolutely not." --go --play
  npm run voice -- quizbowl-lite.txt --html        a workbench: listen, edit, nix, note, copy feedback

A pack's texts come from the reader itself (`textsOf`), and takes land in
the cache the game reads, keyed the same way. So a line rendered here is
already paid for when the game reaches it, and a line the game rendered
plays here for free. Nothing renders without `--go`.

## tools/hues.ts

Measures the identity ramp in `client/tokens.css`: for each `--id-N`, its
nearest hue and nearest signal colour as an OKLab distance (×100; about 2 is the
smallest difference an eye picks out side by side) and its contrast on
`--stage`, then the closest pairs and the farthest-first order of the ramp.

  node tools/hues.ts                     the ramp as it stands
  node tools/hues.ts old-tokens.css      any other copy of the tokens

## tools/trace.ts

The read half of the trace: diff the frames, print what moved.

## tools/poker-prints.ts

Regenerate local peek textures from PlayingCard, its stylesheet and local font.
Run `npm run poker:prints` after changing the artwork or card tokens.
The development-only print page is never a production build entry.

## tools/previs

Draws one rough 3D frame per game idea and lays them out beside their phone controls,
for pitching games before any of them exist. The `game-previs` skill says when and how.

```sh
mkdir -p .qa/previs/round-1 && cp tools/previs/example.ts .qa/previs/round-1/ideas.ts
npm run previs -- .qa/previs/round-1
```

It writes `frames/<name>.jpg` for each idea and a `page.html` made for `html_render`.
`kit.ts` holds the toy people, shapes, lights and signs an `ideas.ts` builds its scenes from.

## tools/qa/kinematics.ts

Motion as numbers, for a critic who cannot watch it.

  node tools/qa/kinematics.ts            # every preset, 12 seeds each
  node tools/qa/kinematics.ts deal fold  # presets whose name contains a word

Runs the real path generators in `client/toss.ts` with fixed seeds and
reports each move in card widths (cw), so numbers compare with a real table:
a poker card is 6.3cm wide, so 1 m/s is about 16 cw/s. It also flags shapes
that real objects do not make (see `violations`). A flag is a lead, not a
verdict: a hand may legitimately push, and a clamp may be intended.

Limit: presets cover Poker's moves only. Add a preset when another game
builds motion from frame lists.

## tools/audio

Single audio toolchain covering catalog ingest, Zwicker phon DSP, whole-round
story and moment checks, live board listening, and studio filming/muxing.

### Catalog ingest (`tools/audio/ingest.ts`)

  npm run audio:ingest                                  # solve cue gains and write client/audio/catalog.generated.json
  npm run audio:ingest -- --check                       # fail if manifest is stale, off-target, clipping, or missing credits
  npm run audio:ingest -- --ext extensions/<repo>/<game> # ingest an extension game's sound-specs.ts into its own manifest

Reads declarative `CueSpec` kits in `client/audio/kits/` (`client/audio/spec.ts`),
decodes `.flac`/`.wav` assets, measures `durationMs`, solves `gainDb` in Zwicker
phon while holding true peak at or below `LIMITER.threshold - 0.25 dB`
(`-2.25 dBTP`), checks mono fold-down, TV/phone speaker loss, clean tails, and
`client/public/sounds/CREDITS.md` coverage, and emits `catalog.generated.json`.
`tools/audio/asset.test.ts` verifies every catalog cue, both music beds,
countdown ticks, DSP invariants, and cross-surface cue overlaps during `npm test`.

### Unified DSP (`tools/audio/dsp.ts`)

Pure Node DSP library shared by `ingest.ts`, `story.ts`, `runner.ts`, and
extension tooling: radix-2/4 FFT, ISO 226 / Zwicker short-term loudness (`phon`,
`sone`, `acum`), BS.1770 K-weighted loudness and 4x oversampled true peak, WAV
and ffmpeg FLAC/OGG decoding with `cache/decoded/` float32 caching, linear
resampling and stem mixing, speaker highpass models (`tv` 120 Hz, `laptop` 180
Hz, `phone` 450 Hz), masking, stereo width, compact JS synth and bed rendering,
and moment/overlap judges (`MOMENT_RULES`, `OVERLAP_RULES`). `tools/audio/dsp.test.ts`
pins FFT accuracy and ISO 226 loudness invariants.

### Whole-round stories and mixes (`tools/audio/story.ts`, `tools/audio/stories.ts`)

  npm run audio:story -- list                           # registered stories and named moments
  npm run audio:story -- story [choice-won choice] [--rows]   # countdown to points from planMoment()
  npm run audio:story -- moment <name|file.json> [--rows]     # worst-case mix, candidate JSON, or qa:playtest report.json

`stories.ts` drives every ending of every `QuestionKind` and `scores` directly
through `planMoment()` in `shared/choreography.ts` and judges the mix through a
TV speaker model (`STORY_RULES`):

- `home` / `landed` / `early` / `ending`: the answer lands on C as it appears,
  no earlier step sounds home, and the ending stays home (or stays open on a tie).
- `loudest` / `jump` / `points` / `paid`: the answer leads until the round ends,
  steps stay near it, and point pours are heard after the answer (or with each
  step in a `counts` reveal).
- `breath` / `quiet` / `hold` / `rushed`: countdown hand-off, no dead air outside
  declared `holds`, and space before the answer.
- `same-note` / `key` / `fits`: step pitch movement in C major and endings that
  match `WON_BY` in `shared/protocol.ts`.
- `crowd` / `smear` / `buried` / `peak`: concurrent layer limits and headroom.

A story has no exception list: deliberate drama silences live in `holds`,
scoreboard counts in `counts`, unsettled ties in `open`, noise-driven formats in
`tuneless`, and ear-tuned assets in `{ ownPhon }`. `tools/audio/story.test.ts`
and `tools/audio/story-faults.test.ts` (48 planted faults) run in `npm test`.

### Live listening, filming, and offline mux (`tools/audio/runner.ts`, `tools/audio/scenarios.ts`)

  node tools/audio/runner.ts --list                     # list all listen runs, film scenes, and mux scores
  npm run qa:listen                                     # play every ending on a real server + board, 8 at a time
  npm run qa:listen -- pin order-won --rows             # selected runs with every check printed
  npm run qa:listen -- --no-gpu                         # draw boards in software
  node tools/audio/runner.ts --film .qa/foley/film [scene ...]   # film the built board with 24-bit clock stamps -> silent.mp4 + events.json
  node tools/audio/runner.ts mux .qa/foley [score ...] [--swap cue=candidate]   # mix game cues vs candidate kits offline -> samples/*-{now,new}.mp4

- `--listen` starts a disposable server serving `dist/` (`npm run build` first)
  and a headless Chromium `/board` tapped with an `AudioWorklet`, recording into
  `.qa/listen/`. Each run covers a format won/lost, scores, mid-reveal pause,
  mid-reveal reload, `overrideCorrect` while paused, cold mid-reveal unlock, or
  spoken-verdict pause. Beside the story checks, it verifies `played`, `on-time`,
  `shown` (DOM/animation timing), `level`, `held` (pause silence), and `rejoined`.
  Any run that fails under parallel load replays alone once before counting.
- `--film` captures the real board via CDP screencast and writes `silent.mp4` +
  `events.json` (every fired `cue` event with timestamps).
- `mux` mixes both `*-now.mp4` (shipped catalog) and `*-new.mp4` (candidate
  `.flac` files in `<work>/kits/`) offline via `tools/audio/dsp.ts` and `ffmpeg`,
  checking `spread` and `run` limits without re-running Chromium.

## tools/foley

The Python sound studio: builds per-kit `.flac` assets outside the game so they
can be auditioned over filmed gameplay via `runner.ts mux` before wiring into
`client/audio/kits/`. Needs `uv`, `ffmpeg`, and `~/audio-library`.

  uv run tools/foley/kits/render.py .qa/foley/kits [name ...]

- `bench.py`: instruments and mixing primitives (`recording`, `note`, `faust`,
  `surge`, `room`, `mix`, `INSTRUMENTS` octave offsets).
- `band.py`: shared reveal band players (`play`, `keys`, `home`, `sigh`, `bwang`, `tape`).
- `kits/`: per-kit generator modules (`choice.py`, `closest.py`, `order.py`,
  `link.py`, `name.py`, `pin.py`, `points.py`, `scores.py`, `duel.py`, `ink.py`,
  `poker.py`), shared helpers (`_common.py`), registry (`__init__.py`), and PEP
  723 CLI entrypoint (`render.py`).
- `sonniss/` in the library is licensed for the finished game only; trial renders
  stay in git-ignored `local/` beside a free version and are never committed.

## tools/qa/filmstrip.ts

A motion-harness scenario as a contact sheet, for a critic who cannot watch it.

  node tools/qa/filmstrip.ts --list
  node tools/qa/filmstrip.ts poker-deal                 # 12 frames across the move
  node tools/qa/filmstrip.ts poker-flop --frames 20 --out .qa/flop
  node tools/qa/filmstrip.ts poker-street --at 0,200,400,560,620,700
  node tools/qa/filmstrip.ts sketch-last-seconds --live 7000 --every 250

Starts its own Vite on a spare port, opens `anim.html` on the scenario in
headless Chromium, waits for the moment to mount, pauses every animation on
the stage and steps them all to each sample time on one shared clock, so a
frame is exactly what the room sees at that instant. Writes `sheet.png`
(frames left to right, top to bottom, each captioned with its time) and
`timing.json` (every animation's target, delay, duration and easing).

`--live <ms>` is for a scene a JavaScript clock advances, where animations
mount later from a timer: it pauses nothing and shoots the stage in real time
from its first frame for `<ms>`, one shot every `--every` ms (150 by default),
and `timing.json` lists each shot's elapsed time. The frames are real time, so
two runs differ by a few milliseconds.

The plain Vite config forwards `/qr.svg` and `/ws` to the game server on
8080, which may be a live room, so both film tools answer `/qr.svg` with a
blank image themselves; a new harness tool does the same and opens no socket.

The harness stage is a patch of felt, not the whole board, and sound is not
captured. Timing, audio and touch feel still need a person.

## tools/qa/strip.ts

Exact stills of a motion-harness scenario at chosen marks, with the light, the
bill line and the Open chip printed at every change, for a moment that timers,
scripts and CSS move together.

  npm run qa:strip -- duel-rebound --anchor .board__faceoff --at 0,160,320,640,880
  npm run qa:strip -- duel-rebound --anchor .board__faceoff --at 0,1200 --probe '.board__charger:not(.is-out)'
  npm run qa:strip -- duel-arm --at 0,16,96,256 --size 1280x720 --out .qa/arm

Starts its own Vite on a free port, installs Playwright's clock in the page and
steps it 16 ms at a time. After every step it sets each animation in the page
to its age on that clock (or finishes it), so timers, `requestAnimationFrame`
scripts and CSS animations share one virtual clock and a cell is the product's
exact state at its mark. Marks count from the moment `--anchor` (`.board` by
default) is in the harness preview; a cell is taken at the first step on or
after its mark and is captioned with the step's time. It writes
`<scenario>-<ms>.png` per cell and `sheet.png` (the cells with their marks) to
`.qa/strip/<scenario>` or `--out`, adding files without emptying the folder.

Each printed line is `ms | light | bill line | chip`. `--probe <selector>`
adds that element's `--rig-level` (another custom property with `--var`), the
rig's value of it, the element's left edge and its opacity, so a rise or a
fade can be read in numbers between the cells; for a probe alone, give one
late mark (`--at 3200`).

Use this when a moment mixes timers and CSS, or when the box is loaded:
`qa:film` seeks CSS animations only, and its `--live` mode shoots in real
time, so under load one cell can hold two states. Use `qa:film` for a single
set of CSS animations, where it lists their timing too.

## tools/qa/scene-film.ts

A film of a scripted motion scene: a scenario whose root carries `data-step`
and changes state on its own timers, such as the Poker hands in
`client/anim/poker-scenes.tsx`, where `filmstrip.ts` cannot step the clock
because the scene's beats come from timers and state, not one set of
animations.

```sh
npm run qa:scene -- poker-showdown-beats --ms 5600 --every 120
npm run qa:scene -- poker-shove --ms 3600 --every 150 --reduced
npm run qa:scene -- poker-phone-win --phone --ms 5600 --every 200
```

Starts its own Vite on a spare port, opens the scenario full screen in
headless Chromium (1920x1080, or 390x844 with `--phone`) and slows the page's
clocks, timers and animations to `--rate` (0.1 by default), so a slow screencast
catches every beat. It presses Retrigger, records, and reads each captured
frame's page time back from a row of marker squares drawn at the bottom edge.
Writes `sheet.png` (one frame every `--every` ms of page time for `--ms`,
starting `--pre` ms before the first step, each captioned with its page time
and the step in force), the frames, and `steps.json` (step times, each
frame's page time, page errors) to `.qa/<scene-id>` or `--out`. A film is a
heavy command.

The marker squares and the yellow clock are the tool's, not the surface's.
Sound, haptics and touch are not captured: a press-and-hold scene is for a
hand in `npm run motion`.

## tools/qa/tour.ts

A scripted night on the real surfaces, shot at every key state, for a critic
who cannot sit in the room.

  npm run qa:tour                                  # every stage, into .qa/tour/
  npm run qa:tour -- --out .qa/after --only open,race,correct
  npm run qa:tour -- --board 1280x720 --phone 360x560 --host 1280x800

Builds the client into a private directory (`--no-build` serves `dist/`
instead), starts its own server on a spare port with a throwaway state file,
opens a board, a phone and a host desk in headless Chromium, and
plays a night through real sockets: five bot players and a bot host beside the
phone page, which joins and presses like a guest. It writes numbered PNGs per
surface (`05-lobby.board.png`, `05-lobby.phone.png`) and a film per transition
(`09-race.board.film.png`): a contact sheet of screenshots taken in real time,
each captioned with its millisecond, so timing can be judged from a still.

Stages, for `--only`: `empty`, `join`, `lobby`, `idle`, `open`, `race`,
`correct`, `mine` (the phone wins the buzz), `wrong` (a miss and its rebound),
`choice` (a multiple-choice countdown and reveal), `reconnect` (the phone's
socket is cut, then restored) and `finale`. Every stage still plays; `--only`
picks what is shot. It exits 1 if any page logged an error.

Each line of its log also says how many synth voices the board and the phone
started since the last capture (`voices started: board +25, phone +3`). Sound
is not recorded, but a cue that never fires, or fires at the wrong stage, shows
up as a count.

A film samples about nine frames a second, so it shows the order and rough
length of a transition, not a single dropped frame. Sound, haptics and feel
under a thumb are not captured.

## tools/qa/around.ts

The parts of the quiz around its core, played on the real surfaces and shot at
every state, for a critic who cannot sit in the room.

  npm run qa:around                                # every stage, into .qa/around/
  npm run qa:around -- --only duel,items --out .qa/duel
  npm run qa:around -- --board 1280x720 --phone 360x640 --no-film

Builds the client into a private directory (`--no-build` serves `dist/`
instead), starts its own server on a spare port with a throwaway state file,
and opens a board and two phones in headless Chromium: Rick, with a fake
microphone, and Sam, whose microphone is refused. Five bot players and a bot
host play beside them. It writes numbered PNGs per surface
(`009-duel-seated.board.png`, `.rick.png`, `.sam.png`) and a film per
transition, as `qa:tour` does.

Stages, for `--only`: `ref` (a plain correct answer, for comparison), `dead`
(a question armed without reading and a read one, each dying with no buzz,
before and after its answer is shown), `duel`
(nominations, votes, the seat, a miss and its return to the rebound, the win,
both missing before and after the answer, the volunteer rule, six nominees), `teams`, `react`, `lockout`, `choice`, `closest`, `picture`,
`spoken` (reading, the talk dome, a transcript judged right and wrong) and
`items` (a grant, Freeze, Steal, Shield). A stage that is not named does not
play. The reader, speech and transcription do not run: the script sends the
question text, the choices, the picture and the transcript as the host. Items
beyond the first grant are put in the players' hands directly. Rick's clip
from the talk dome is answered by the script, as the judge it plays, and never
reaches the server, which has no judge window open.

Sound, haptics and feel under a thumb are not captured.

## tools/qa/rig.ts

How long the board's stage rig takes to aim, per change, with twelve players.

  npm run qa:rig
  npm run qa:rig -- --board 1280x720

Builds the client through Vite's API into a temp folder, with one extra
transform that times two spots of `client/Stage.tsx` in the built copy only:
every `measure` the rig schedules (layout flushed first, so the time is the
rig's own) and the header text walk inside it. The build fails, naming the
spot, if either spot is not found, so a change to `Stage.tsx` cannot give
zeros. It serves the build from its own server on a spare port with throwaway
state, opens a board, and plays twelve bots through three questions, a choice
countdown and reveal, duel nominations and a seated duel with a miss. Per
scene it prints `n`, median, p95 and max in milliseconds for the whole
measure and for the walk. The temp folder is removed on any exit.

Headless Chromium, so read the numbers against each other and against a
frame (16.7 ms), not as a phone's or a TV's.

## tools/qa/desk.ts

The host desk through a whole night, shot at every state a host passes
through, for a critic who cannot sit at the laptop.

  node tools/qa/desk.ts                            # every stage, into .qa/desk/
  node tools/qa/desk.ts --only first,round,duel    # `first` joins the players, keep it
  node tools/qa/desk.ts --sizes 1280x800,1440x900 --out .qa/desk-after

Builds the client into a private directory (`--no-build` serves `dist/`),
starts its own server on a spare port with a throwaway state file and a copy
of `setlists/`, and opens one `/host` page per size beside a 1280x720 board.
The first desk page is driven by real keys and clicks (Space, A, C, W, N, Z,
G, L and Esc for the drawers, the Games folds, the setlist loader); five bot
players press, vote and ready up through real sockets. The minigame stages run
the `sim-*` tools against that server and shoot the desk at each phase change.

Stages, for `--only`: `first` (empty desk, each drawer, lobby, idle), `round`
(arm, buzzes, judging, the slab asleep after a verdict, an award and the undo
label naming it, Players open while a player has the floor, a miss and its
rebound, two value steps taken back by one Z, a stall, the stalled room with
Time up as the go and Space on it), `choice`, `duel` (Space pressed while the
duel has no pair, votes, seating, a faceoff), `players` (remove, Z with Players
open, the roster's own Undo line, a removed player's buzz, teams), `read`,
`refused` (a start the server would refuse, dimmed with its reason before a
press), `bow` (launched by hand from Games), `tug`, `tank`, `sketch`, `ink`,
`poker`, `setlist` (build, load, run to the finale), `offline` (fresh desk
pages whose socket is cut, shot 3 s later).

Per state it writes `NN-<state>.<size>.png` (the window at that size),
`NN-<state>.full.png` (the whole page of the first size),
`NN-<state>.board.png` (the board at the same instant), and one row in
`states.json`, read from the desk's `data-desk` hooks: the lamp, the band's
label, the card's eyebrow and headline and whether it waits, the go and
whether it is asleep, the plate, the line under the go, the open drawer, the
room list's names and tags, and every visible button with whether it is
disabled or lit. Its `fit` names, per size, whether the page scrolls, which
hooked part clips its content, whether the drawer scrolls inside, and any
button outside the window; the run ends by listing the shots that scroll, clip
or push a button off. A shot waits out the slab's sleep unless sleep is what it
shows. A stage that fails is logged and the tour carries on.

Phantom Ink runs on `packs/ink-sample.txt` (`INK_SAMPLE=1` is set for the
tour's server). The reader has no voice off macOS, so `read` shows the desk
with fragments arriving at once. Timing, sound and how the keys feel still need
a person.

## tools/qa/night.ts

A scripted setlist night shot at its seams: the lobby, each block change, the
door into every minigame, a phone that drops and returns, and the finale. The
tour covers the quiz's question moments; this covers what sits between blocks.

  npm run qa:night                                   # every part, into .qa/night/
  npm run qa:night -- --only manual --out .qa/seams
  npm run qa:night -- --board 1280x720 --phone 360x640
  INK_SAMPLE=1 npm run qa:night -- --only doors      # Phantom Ink opens without a pack file
  npm run qa:night -- --only manual,handover --reduce --out cache/reduced

It empties `--out` before it shoots, so it refuses a folder outside `.qa/` and
`cache/` that holds anything but an earlier capture of its own. Its temp build
folder is removed when it exits, also on a failed build or an interrupt.

Builds and serves the way the tour does (`--no-build` serves `dist/`), then
opens a board, a host desk and three phone pages beside three bot players. One
phone's socket can be cut and restored, so each seam is also shot from a phone
that was away for it. It writes numbered PNGs per surface
(`14-tug-ready.board.png`, `14-tug-ready.rick.png`), and for each film both a
contact sheet (`21-match-close.board.film.png`) and its frames as JPEGs in a
folder of the same number (`21-match-close/board.01300.jpg`), so a frame can be
placed on a sheet of your own.

Parts, for `--only`:

- `manual`: a host drives a setlist of quiz, Tug of war, Bow and quiz blocks.
  A question and then a match each change the leader, and the night ends in a
  finale, a recap page, a guest who joins after the end, and reloads of a phone
  and of the board.
  The close of the first quiz block and of the Tug of war are filmed for
  nine seconds on the board and two phones, long enough to hold the scores
  beat and the hand-over to what follows. The Tug film starts on the match's
  result, and `match-open` films the title card giving way to the match.
- `auto`: the same seams with autoplay on: the title cards, a film of the Tug
  title card's entrance as the scores beat ends, a film of three Ready lights
  landing one after another, the card with half the players ready, the last
  Ready presses through to the countdown (`auto-match-open`), and a match that
  closes itself, filmed through its scores beat into the next title card.
- `doors`: with no setlist, each minigame's title card in turn. A minigame
  that does not open is logged and skipped.
- `handover`: only when named. A quiz question opens and closes it, so the
  stage on both sides of a match is the quiz's; the first question's right
  answer, which calls the night's first leader, is recorded as `quiz-leader`. Bots play a Tug of war, a Bow, a Tank battle, a Sketch and a Poker
  match to their ends, and each title card giving way to its match and each
  result giving way to the scores beat is recorded from the browser's
  screencast on the board and one phone: frames
  `07-sketch-open/board.p00242.jpg` (`p` is milliseconds after the host's
  action was sent, `m` before it) and a sheet `07-sketch-open.board.cast.png`.
  A frame's time is the browser's paint time. A frame is kept only 45 ms or
  more after the last kept one, so a gap under about 90 ms can be thinning;
  a longer one is a gap in what was painted. The phone is cut after the Tug of war and restored at the end.

`--reduce` opens the board and the phones with reduced motion, to see each
seam as a cut or a fade. The lobby is always shot. Unlike the tour, `--only` chooses what plays. It
exits 1 if any page logged an error. Like the tour, it shows order and rough
length, not sound, haptics or a dropped frame.

## tools/qa/arcade.ts

One action minigame (Bow, Tank battle or Tug of war) played on the real
surfaces and shot at every state, for a critic who cannot sit in the room.

  node tools/qa/arcade.ts bow                       # into .qa/arcade/bow/
  node tools/qa/arcade.ts tank --seconds 30 --out .qa/tank
  node tools/qa/arcade.ts tug --night --seconds 12  # the same game as a setlist block under autoplay
  node tools/qa/arcade.ts bow --dist cache/dist     # serve a build made earlier

It empties `--out` before it shoots, so it refuses a folder outside `.qa/` and
`cache/` that holds anything but an earlier capture of its own. When it exits,
also on a failed build or step or an interrupt, its temp build folder is
removed and its bots, browser and server stop.

Builds the client into a private directory (`--dist` serves one built
earlier; give Vite an absolute `--outDir`, since its root is `client/`),
starts its own server on a spare port with a throwaway state file and opens
two boards (1920x1080, 1280x720), two phones that join as players (390x844,
360x640) and a host desk. It shoots ready, then runs the game's `sim-*` bots
for one match against that server and shoots the countdown, play, the last
seconds, results and the return to the quiz. Meanwhile it drives the phones'
own controls with a pointer (a draw to full tension, past the side limit and
a release; the wheel, drive and both weapons; taps on the rope), shoots each
stage, and joins a third phone mid-match for the spectator's view. In Tank it
also shoots a phone and the board the moment that phone's tank is killed.
In Bow each scripted draw's release is recorded from its phone about every
60 ms (`rec-play-release/` and the like), and the small phone then looses six
quick shots; in Tug of war it taps on for a few more seconds. A stage that would start after the
match has ended is skipped with a line in the log instead of failing the run.

`rec-match/` holds the big board recorded about every 100 ms through the
match, named by millisecond, with `frames.json` giving the game's state at
each frame (scores, hit points, the flag) and the board's light (`data-light`),
so the frames around a hit, a kill or a lead change can be found by number
instead of by eye. Each still's line in the log carries the light too.

`--night` plays the game as the first block of a two-block setlist with
autoplay on, with no sim: the introduction, the Ready bar, the ready count,
the match, results, and the next block's introduction. The big board is recorded
through it into `rec-night/`.

Tank phones are shot as the portrait screen shows them; a sheet frame's
`rotate` turns them upright. Sound, haptics and feel under a thumb are not captured, and the
pointer is a mouse, so multi-touch (steering while firing) is not exercised.

## tools/qa/sheet.ts

Captioned contact sheets from screenshots already on disk.

  node tools/qa/sheet.ts --spec cache/desk/sheets.json

The spec is a list of sheets: `{ "out", "title", "cols", "width", "frames" }`,
each frame `{ "img", "caption", "inset", "fold", "rotate" }`. Paths resolve from the
spec file's directory. `cols` defaults to 2 and `width` to 2000 px; six frames
of a desk at two columns stay readable. `fold` draws a dashed line at that
pixel row of a whole-page shot, to show what a window of that height cuts off;
`inset` lays a second image over the frame's bottom-right corner.
`rotate` is 90 or -90 and turns a frame shot sideways, such as a Tank phone,
upright.
`night.ts` imports `contactSheet` for its films.

## tools/qa/poker-tour.ts

A scripted Poker tournament on the real surfaces, shot at every state a
player or the room passes through.

  npm run qa:poker                                   # into .qa/poker-tour/
  npm run qa:poker -- --phone 360x640 --out .qa/poker-360

Builds the client into a private directory (`--no-build` serves `dist/`),
starts its own server on a spare port with a throwaway state file, and opens
two boards (1920x1080 and 1280x720), a phone and a host desk in headless
Chromium. The phone page joins as a guest and plays through its own controls:
synthetic pointer events for the peek, the double tap and the flick, taps for
the plaques and the raise sheet, and a press held past the hold time for All in. Five bots and a bot host play beside it on
real sockets. It runs a setlist of a Poker block and a Trivia block under
autoplay, so the introduction, the Ready screen, the results and the next
block's introduction are shot too.

The hands are scripted by behaviour, since the deck is random: a limped hand
to a showdown, a raise everyone folds to (and Show), a fold with an all-in
behind it, the phone bled down to an all-in, the shot clock run out, a busted
seat watching, an away seat, side pots, heads-up and the winner. Which seat
wins differs per run, so a state that depends on it (the phone busting before
the last two, side pots) can be missing from one run; the log lists what was
shot. Stills are `NN-stage.board.png`, `.board-720.png`, `.phone.png` and
`.host.png`; films are contact sheets as in the tour. The log notes how full the All in plaque is partway through its hold, since a still is too slow to catch it. About six minutes.

Sound, haptics and feel under a thumb are not captured, and a film samples a
few frames a second.

## tools/qa/states.ts

Frozen review states as stills and one captioned contact sheet, for a critic
who needs every state of a surface side by side, at several sizes.

  npm run qa:states -- --list
  npm run qa:states -- --name sketch-board board:sketch-choosing board:sketch-drawing="drawing, 2 of 5 got it"
  npm run qa:states -- --name ink-phone --phone 360x640 phone:ink-clue:ada="writer" phone:ink-clue:bo="guesser"
  npm run qa:states -- --name duel --ids duel-seated,duel-miss --players rick,sam --board 1920x1080,1024x576 --phone 390x844,360x640
  npm run qa:states -- --name try --ids duel-seated --no-board --players rick --css cache/try.css --reduce

Each argument is `board:<scenario>` or `phone:<scenario>:<player>`, with an
optional `=caption`; scenarios are the review workbench's, from
`tools/review/fixtures.ts`. `--ids` adds a board shot of each scenario named
(none with `--no-board`) and, with `--players`, a phone shot per player.
`--board` and `--phone` take a size or a comma list of sizes, and every shot
of that surface is taken at each (boards 1920x1080 and phones 390x844 by
default; phones as a touch device at twice the density). `--reduce` shoots
under reduced motion; `--css` and `--js` take files whose contents are added
to each page once the state is ready, to try a change on a frozen state
without editing the product. It starts the review Vite on a spare port and
writes the frames to `<out>/<name>/` as
`NN-<surface>-<scenario>[-<player>]-<WxH>[-reduced].png`, printing each path,
and the sheet to `<out>/<name>.png`, in the order given. `--out` defaults to
`.qa/states`, `--cols` to 3 for boards and 6 for phones.

A frozen state has no motion, sound or socket: use `tools/qa/strip.ts`,
`tools/qa/drawn.ts` or `tools/qa/tour.ts` for what happens between two states.

## tools/qa/drawn.ts

A live Sketch or Phantom Ink match on the real surfaces, shot at every step
and filmed across every change.

  npm run qa:drawn -- sketch                 # into .qa/drawn/sketch/
  npm run qa:drawn -- ink --tick 350         # into .qa/drawn/ink/; --tick is the bots' pace in ms
  npm run qa:drawn -- sketch --board 1280x720 --phone 360x640 --out .qa/small

The `--out` folder is emptied before the run. The tool refuses a folder that
is not inside the repo's `.qa/` or `cache/`.

Builds the client into a private directory (`--no-build` serves `dist/`
instead), starts its own server on a spare port with a throwaway state file,
and opens a board and phones in headless Chromium. It writes numbered PNGs per
surface and films in the form `tools/qa/tour.ts` writes them, and each log line
counts the synth voices each page started since the last capture.

`sketch`: one phone joins beside five bots, a quiz question gives the night a
score, and six turns play: the phone guesses wrong, close and right, draws a
turn with real pointer input and undoes a stroke, one turn runs out of time
and one is passed. It ends with the results, the host's close and the quiz
board after it.

`ink`: three phones join (one writer, two guessers) and `tools/sim-ink.ts`
plays the other seats and the phones' moves through the protocol, with the
built-in sample words. It shoots each step change, holds the win, closes the
match itself and shoots the quiz board after it.

Sound, haptics and feel under a thumb are not captured. A step that lasts
less than a capture is named for the step the script saw, and the picture may
already show the next one.

## tools/qa/link.ts

The phone's and board's connection to the server, checked in a real browser.

  npm run qa:link        # about 90 seconds; exit code 1 on any FAIL

Builds the client into a private temp directory (never `dist/`), starts its
own server on a spare port with `distDir` pointing there, and drives a phone
page and a board page in headless Chromium through a TCP proxy it can cut
(connection refused) or black-hole (open and silent). A bot host connects
straight to the server. Prints one `PASS` or `FAIL` line per check:

- an unjoined phone is sent the build and no state;
- a buzz names its attempt; one pressed while the socket is down, or written
  to a socket that was already dead, lands after the reconnect with its own
  press time; one held for a past attempt is dropped;
- the ledger reaches the board once per change, shows its milestone, and
  stays on the wall through a board reconnect;
- a silent socket is cut after a resume event and by the watchdog, and an
  `online` event skips the backoff;
- a clock pushed behind or ahead is resynced on the next beat;
- a rebuilt `dist/` reloads the phone and the board once, and a page that
  cannot get the new build does not loop.

It finds the buzzer by `[data-review-id="phone:buzzer"]`, the name field by
its "Your name" placeholder, and the join control as a button named
`/join|play as/i`; the board check reads the milestone text. Keep those when
rebuilding the phone.

Limit: Chromium on loopback. Phone sleep, a real radio, iOS Safari and TLS
are not covered; `docs/manual-checklist.md` has those.

## tools/boundaries.ts

Checks architectural boundaries, browser-asset locality, UI copy rules,
design-token parity, private extension isolation, skill structure, and active
documentation links/paths/scripts. Also runs in `npm test` and `npm run test:changed`
via `tools/boundaries.test.ts`.

```sh
npm run boundaries
```

## tools/gpu-lint.ts

Static GPU compositing coverage scorecard and ratchet across core `client/*.css`
(skips deferred POC sheets).

  npm run lint:gpu                   # full scorecard and ratcheted warnings
  npm run lint:gpu -- --strict       # exit 1 on new non-composited keyframes or drifted transition budgets
  npm run lint:gpu -- --summary      # coverage lines only

`tools/gpu-lint.test.ts` enforces the same keyframe allowlist and per-file
transition warning budgets during `npm test`, failing on regressions and on
stale budgets that can be tightened.

## tools/qa/perf.ts

Deterministic UI performance check for finishing UI work (skip while tweaking
and iterating).

  npm run qa:perf                            # GPU coverage scorecard + all core motion scenes
  npm run qa:perf -- --scene next-bill-peak  # single motion scenario
  npm run qa:perf -- --json                  # machine-readable output

Starts Vite on a spare port, opens each core motion scenario in headless
Chromium, triggers a warm replay, and reads Chromium DevTools Protocol
counters (`LayoutCount`, `RecalcStyleCount`, `Nodes`, `Paint` trace events)
plus active animation counts and `pageerror`s. Exits non-zero on GPU ratchet
drift, page errors, unmounted animations, or exceeded layout/paint ceilings.

## tools/qa/playtest.ts

Live phone-and-board driver for human-persona QA (`adversarial-qa` `playtest`
module).

  npm run qa:playtest -- --game bow3d --out .qa/playtest/run --steps "down:0.5:0.5, wait:300, shot:hold, up"

Starts a disposable server serving `dist/`, opens a real `/board` (`1280x720`)
and a mobile `/` phone (`390x844`, touch enabled), joins players, and runs a
sequence of real pointer gestures, clicks, reloads, and phase actions while
recording paired phone/board screenshots, DOM/reticle state, acks, and errors
into `<out>/report.json`.

`--pack <file>` with `--game quiz` autoplays a pack and starts at its first
question. `--hosting` unlocks the host controls on the player's phone, so
`click:Pause game`, `click:Resume game` and `click:Open host controls` act as a
host who is also playing. Each step's `clock` holds whether the room is paused
and the time left, and a `click` that something covers is logged as `BLOCKED`.

