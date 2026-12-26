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

## tools/demo-sounds.ts

Fills the sound library with something to actually pick from.

  npm run demo-sounds          # generate
  npm run demo-sounds clean    # take them all back out

The Library panel and the `+ layer` picker are both lists, and an empty list
teaches nothing: you cannot tell what auditioning is *for* until there are
six candidates and five of them are wrong. So this drops a believable holding
ground into `sounds/raw/` — deliberately messy names, the shape a real
afternoon of downloading leaves behind — plus two already-adopted files so
the picker has entries that are not the three anchor cues.

Everything is synthesized by ffmpeg from `lavfi` sources. Nothing is
downloaded, nothing is vendored, and no file here is a candidate for the real
board — they are shapes to look at in the editor and drag the ends of.

Limit: five raw files and two adopted, hard-coded. A generator with
parameters would be a synthesizer, and there is one of those in the browser
already.

## tools/band

The band: Strudel charts rendered to the WAVs the game plays.

  npm run band                  # render every chart whose WAV is stale
  npm run band -- fanfare       # render these charts, stale or not
  npm run band -- --all         # render every chart
  npm run band -- --check       # list what is stale; render nothing
  npm run band -- groove --loops beat_head,beat_head_full   # render only these loops of the groove; the others are kept when unchanged
  npm run band -- --wire leader --drop 0,1,3   # put leader.wav into the leader recipe, dropping those layers
  npm run band -- --wire poker-bust=wrong      # a cue that plays another chart's WAV
  npm run bench -- look client/band/fanfare.strudel   # render one chart and score it, writing nothing into the game
  npm run bench -- look cache/try/*.strudel --as <voice>   # candidates for a voice of charts.ts, a row per slot each

[Strudel](https://codeberg.org/uzu/strudel) is the studio and is not a runtime
dependency. Its packages are devDependencies pinned to exact versions, the
renderer runs them in headless Chromium, and the game ships only the rendered
audio. The files under `tools/band/` link Strudel and are therefore offered
under AGPL-3.0-or-later; nothing under `client/` imports it, and `npm run
build` output holds no Strudel code.

**A chart** is `client/band/<name>.strudel`: plain Strudel code, exactly as it
would be typed into strudel.cc (double-quoted mini-notation, `setcpm`, `$:`
lines, `note("...").s("gm_trumpet")`). Pasting a chart into strudel.cc plays
the same notes on the same instruments. The renderer evaluates it with
Strudel's own REPL and transpiler and plays it through superdough, Strudel's
audio engine, into an offline context at 48 kHz.

**`client/band/charts.ts`** is the one table of charts, read by the renderer,
by `client/music.ts` and by the tests. It holds what Strudel code cannot say:

| Kind | Entry | Renders |
| --- | --- | --- |
| phrase | `{ channels, cycles, tail }` | the first `cycles` cycles of the chart, then `tail` seconds for the last notes to ring out |
| voice | `{ channels, slotMs, slots }` | one cycle per slot; slot `i` holds `slots[i]`, a pitch (a MIDI number) or a name (a string, for a sound with no pitch), and starts `i * slotMs` into the file |
| loops | `{ channels, cycles, tail, loops }` | each layer in `loops` alone, its `cycles` cycles with the tail folded onto the start, cut to the layer's `bars` cycles: `<name>.<layer>.flac`, mono (its constant pan left to the game) unless its `pan` is `stereo` |
| impulse | `{ channels, cycles, tail, impulse }` | the reverb a `const` of `shared.strudel` declares (`impulse` names it: `room` takes `tuneRoom`), as Strudel's own reverb makes it: a click through superdough's `createReverb` with that `roomsize`, `roomfade`, `roomlp` and `roomdim`, scaled by its `amount`, to `<name>.wav`, 32-bit float |

**`client/band/shared.strudel`** is put ahead of every chart before it is
rendered, because Strudel code has no imports: each `const` in it, separated
by a blank line, is in scope in every chart (`msAt(bpm)` gives a tune its
`ms`; `tuneRoom` is the groove's room). A chart's record hashes the chart and
the shared definitions it names, so an edit to one definition makes stale only
the charts that use it: editing `tuneRoom` re-renders `room.wav` alone, in about
a second (`tools/band/impulse.ts`, its own renderer fingerprint). A loops
chart's record hashes its layers' names, lengths and pans, not their room
amounts, which the game applies.

`channels` is 1 for mono (the mean of Strudel's two channels) or 2. A phrase is
one layer of a cue's recipe in `client/cues.ts`: `{"source": {"file":
"/sounds/band/<name>.wav"}, ...}`, with the level, the envelope and the room
and hall sends set in the recipe. A voice is an instrument for a bed:
`slotOf(name, midi)` in `charts.ts` gives a bed's note the file and its `head`,
and the layer's envelope gates how long it sounds. The chart of a voice plays
each pitch once, at the start of its own cycle, and is silent before the cycle
ends: `note("<40 41 43>")` with a `clip` under 1.

A voice with no pitches, such as a drum kit, names its slots: `slots:
['kick', 'hat', 'rim']` beside `s("<jazz:0 hihat:6 snare_modern:43>")`, and
`slotOf('kit', 'kick')` in the bed. A named slot takes whatever the chart
plays in its cycle; the render checks only that a sound starts with the slot,
that the slot is not silent and that it has died away by its end. One voice may
mix pitches and names.

**A render is refused**, and nothing is written, when: its true peak is above
-1 dBFS or it is silent; a phrase is still above -40 dBFS where the file ends;
a voice's cycle is not `slotMs` long, a pitched slot plays another pitch than
its entry gives, a note starts after its slot does, a slot is silent, or a slot is
still above -60 dBFS at its end; the chart uses a sound outside Strudel's
default sounds or asks for anything on the network; a note has no recording
(a soundfont with no zone at that pitch) or its recording does not decode,
named with the sound and the MIDI note, at once instead of waiting on
Strudel's loader, which never settles on a failed decode; or two renders of the
chart differ. Every chart is rendered twice and the two must be the same
bytes. A phrase or voice file ends on a 10 ms fade to zero and is 16-bit PCM;
a loop is 16-bit FLAC, encoded bit-exact by ffmpeg, and loops seamlessly. The
groove is the one loops chart: its layers come from `client/band/groove.ts`,
which `npm run groove -- tune` writes with the tune, and `rendered.json` pins
each loop file by sha256 and records the instruments each loop used. With
`--loops`, a loop not named keeps its file when its file still matches that
record, so a keep from the tone shaper renders only the sound it changed.

**Wiring a phrase into a cue.** `--wire <cue>[=<chart>]` rewrites the cue's
one-line recipe in `client/cues.ts`: it drops the layers numbered in `--drop`
(`node tools/qa/sound.ts <cue> --notes` numbers them) and appends a file layer
that plays the chart's WAV whole, as a flat gate (`level: 1`, a `sustain` to
40 ms before the file's end, a 40 ms `release`) at gain 1 with no delay or
sends. On a first wire, add the layer's `delay`, `room`, `hall` and `pan` to
its object in that line by hand; `npm run loudness -- --apply --band <cue>`
then sets its gain. Wiring again, after a render that changed the WAV's
length, keeps the one layer that plays that WAV, with its gain, delay, sends
and release, and moves only its `sustain`; a second layer of the same WAV is
dropped. It renders nothing: render the chart first.

**A voice's slots are read after its render** (`tools/band/slots.ts`), and
`npm run band` prints the range: each slot's peak, the pitched slots' level
(as `tools/loudness.ts` reads it) and their tuning. A slot's tuning is how far
its partials sit from its pitch, in cents: from 60 ms into the slot, over up
to 600 ms, the spectral peaks within 60 cents of each of the first eight
harmonics are read to a fraction of a bin; a harmonic's reading is the mean of
its peaks by power (twin partials either side of the pitch read between
them), and the slot's is the median harmonic by power. It reads a drum by its
partials. An autocorrelation over whole-sample lags is no check on it: at A5
the nearest lag reads 17 cents sharp.
Every `npm run band`, `--check` included, prints `WARN` for a slot more than
15 cents off its pitch and for pitched slots more than 6 dB apart in level,
and neither refuses the render. By this reading the fonts dropped for their
tuning sit 19 to 33 cents sharp and one drum that was kept 20, so no line
parts them; and a sprite of two instruments, or one over a wide range, is
uneven in level by design. The warning is there to be read each time.

**Determinism.** `Math.random` is seeded in the page and, per processor, in the
audio worklet, so Strudel's reverb impulse, its noise and its supersaw phases
are the same on every render. Every connection into a node passes through a
chain of two-input gains, because Chromium sums a node's inputs in an order
that changes from run to run and three floats do not add up the same in every
order. The seed is fixed, so `rand`, `degradeBy` and the like give one take.

**Instruments.** A chart may use Strudel's default sounds, the set strudel.cc
loads before any `samples()` call: superdough's synths and ZZFX, every `gm_`
soundfont and its variants (`n`), and the sample maps for VCSL,
tidal-drum-machines (with `bank()` and its aliases), uzu-drumkit,
uzu-wavetables, piano, mridangam and the Dirt-Samples subset. Any other sound
fails the render by name. `tools/band/instruments.json` is the manifest: each
source's URL (pinned to a commit), its licence exactly as the source states it
("none stated" where it states none) and its credit line, and, per file, the
sha256 a chart's first use pinned. A file a chart needs and the manifest does
not hold is fetched, hashed and recorded before the render; from then on the
hash is binding, and a download that does not match it fails. Only `npm run
band` pins, and after its renders it drops every pin no rendered chart uses,
so the manifest holds what `rendered.json` names. It writes the manifest in
one order, its sources as they stand and each source's files sorted by name,
so a new pin is one added line; `npm test` fails on a manifest out of that
order (a hand merge), and `npm run band` puts it back. The bench's `look` and
`trace` render a chart without writing to the manifest. Files are cached
by hash in the gitignored `cache/band/instruments/`, with the hash of every
file ever fetched in `cache/band/seen.json`, so a file is downloaded once
whoever asks for it. The render page is served
from that cache alone, and a request to any other address fails the render.
`npm run band` writes the band table of `client/public/sounds/CREDITS.md`: a
row for each source a committed WAV uses, in the manifest's order, naming
those WAVs and the source's credit and licence from the manifest. `npm test`
fails when the table is not the one `rendered.json` and the manifest give;
after a merge, `npm run band` rewrites it.

**Staleness.** `client/band/rendered.json` records, for each WAV, the sha256
of its chart, of its entry in `charts.ts`, of each instrument file and sample
map it was rendered with, of the WAV, and of the renderer (the page and render
code, the instrument fetcher, the WAV writer, the pinned Strudel versions and
the Playwright version). `npm run band`
renders what no longer matches, and `npm test` fails on a mismatch, a chart
with no entry, an entry with no chart or a WAV with no chart. It compares
hashes and starts no browser.

**The Strudel reference.** `npm test` also checks every `strudel` and
`strudel each` block in `.agents/skills/strudel-composing/references/strudel.md`
against the pinned packages, in Node, with the network disabled: each example
is transpiled, evaluated with Strudel's REPL and queried for its first four
cycles, and fails when it throws, logs a Strudel warning, yields no haps,
yields a value that is not a control object or an invalid note, or names an
unregistered sound. Sample names are checked when every sample map in
`instruments.json` is in `cache/band/instruments/` (a render fetches them) and
are skipped otherwise; the test's name says which. `node tools/band/reference.ts
[file.md]` runs the check alone and prints each failing example with its line.

**Where the renderer differs from strudel.cc.** strudel.cc runs Strudel's main
branch; the renderer runs the published packages (`@strudel/core`, `mini`,
`tonal` and `transpiler` 1.2.6, `@strudel/webaudio`, `@strudel/soundfonts` and
`superdough` 1.3.0). What a chart author must know:

- Only those packages are in scope. Drawing (`.pianoroll()`, `.punchcard()`),
  MIDI, OSC, `xen`, `csound`, `hydra` and the site's own `.piano()` helper are
  absent, and a function added to Strudel after the release fails here by name.
- Several `gm_` sounds default to a variant that differs in character:
  `gm_acoustic_bass` is the JCLive font unless `.n(1)` asks for FluidR3, and
  `gm_brass_section` is FluidR3 at `.n(3)`. Name `n` in a chart instead of
  leaning on the default.
- The published soundfont list misspells two file names
  (`gm_electric_bass_finger` at `n` 1 and `gm_slap_bass_2` at `n` 2) and ends
  `gm_gunshot`'s list with an empty name; the renderer corrects all three, as
  the main branch does.
- A soundfont note is a hard gate at a fixed peak of 0.3 unless the chart
  shapes it (`attack`, `decay`, `sustain`, `release`), and `clip` or `legato`
  shortens it. A chart is usually rendered dry: reverb comes from the recipe's
  `room` and `hall`, so the phrase sits in the game's room.
- A string in double quotes is mini-notation everywhere, so a URL or a name
  passed to a function takes single quotes.

Limit: determinism is proven per Chromium build, by the double render. A
Playwright upgrade marks every WAV stale and the next `npm run band` may
write different bytes.

## tools/loudness.ts

How loud each cue and bed is, measured rather than guessed.

  npm run loudness           # every cue and bed against the standard; fails if one is off
  npm run loudness -- --apply   # scale each off-standard cue's gains onto it
  npm run loudness -- --apply --band [cue ...]   # the same by the cue's file layers alone; also for the cues named
  npm run loudness -- --golden  # rehash the held plain-layer renders (see below)

Renders each recipe offline the way `synth.ts` plays it (source → envelope →
biquad, WebAudio's own filter formulas → drive → gain → sends and pan), then
K-weights it as BS.1770 does and reports its level as the ear sums it: the
K-weighted power through a leaky integrator with a 100ms time constant, at its
highest, in LUFS. A sound level meter's "fast" reading works the same way.
A held sound reads its LUFS; a 100ms sound reads 2dB under what it would held,
and a 20ms tick about 7.5dB under, which is roughly what a listener loses, so
two cues on one tier sound as loud as each other whether one is a tick and
the other a chord. The loudest 100ms window flatters a hit over a sound that
rings: two cues level by it can sit 2dB apart to a listener, the hit the
quieter. The measure knows no spectral summation and
no masking. The bench reports the same figure as `loudness.perceived`.
The model covers every layer field: `fm` by phase accumulation, `drive`
through the same curve the browser's shaper is given, with its linear
interpolation, `pan` by the browser's equal-power law, `room` and `hall`
by FFT convolution with the impulse responses `synth.ts` generates for the
browser, and noise from the table `synth.ts` gives the browser, read from a
layer's `head` or, without one, from a place drawn by the render's seed.
A file layer is read from its WAV under `client/public/`, from its `head`, at
its rate by linear interpolation, in both channels when the file is stereo; a
stereo file pans by the browser's stereo law and sends each channel to its own
side of the reverb.
`renderStereo` returns both channels (one array, twice, when no
layer pans or sends); `render` is its mono fold-down, half the sum, which is
the same samples for a cue with no pan or send and reads a hard-panned layer
3dB low, so the gate measures the stereo render. BS.1770 sums the channels'
powers; the tiers were set on a mono render that plays in both speakers, so
the gate reads the mean of the two channel powers (the sum, less 3dB): a
centred cue reads as it always has, a panned layer reads the same wherever it
sits, and a room's return counts where it lands inside the integrator's
100ms; a hall's tail is spread past it and hardly moves the reading. The
peak is the larger channel's, which is what the linked limiter follows: a
hard pan peaks 3dB higher than the same layer centred. A cue's tier is in
`STANDARD` in `client/cues.ts`, where the mixer reads it too; the tier levels
and each bed's level, empty and full, are here (`TIERS`, `BED_LEVELS`). Tiers
step 5dB from hero at -16 to foley at -31, with air at -42, where the card
cues sat when they were tuned by ear: the top is set by
headroom (a hero's peak stays under the limiter) and the bottom by the
room, where a cue under the music's level is lost, so the ladder is as wide
as those two allow. A cue sits within `SLACK` (0.75dB) of its tier, so two
cues of one tier are at most 1.5dB apart. `TRIM` moves a few cues off their
tier on purpose, read from each cue's `trim` in `tools/qa/bench/rules.json`,
which is the only place the number is written: the bench's loudness model (`loudness.phon`) hears a broad
noise well over its energy and a bare tone under it, and a cue it reads 7
phon or more from its tier's median is moved about six tenths of the way.
The rest of the way is left, because the model describes a quiet room and
slight differences are not faults. Music
is levelled by what it holds: a bed's level is the median of its 400ms
windows over 16 bars at intensity 0 and 1 (the groove from its loops, as the
game plays them, `renderGroove`), because the loudest moment of a bed
is one downbeat and reads 3dB over the music; that loudest moment only
has to stay at or under the foley tier (`BED_CEILING`). The peak column is what
the master limiter would see: the test beside this file keeps every cue a
quarter decibel under its threshold, and the bench's `peak` rule reads the
browser's render of each cue. A cue with a noise layer
that has no `head` is a different draw on every play: its level is the median
and its peak the highest of `DRAWS` renders, and the test holds every noise
layer of a hero or event cue to a `head`, so those cues are one render and
the gate sees exactly the samples the engine plays.

Limit: oscillators are naive (not band-limited) and filters update once
per 128-sample block like WebAudio's k-rate path. Saw and square are scaled
by 0.848, as Chromium and Safari normalize their wavetables, so they read
1.4dB quieter than a full-scale wave; a browser that does not normalize plays
them that much louder. Against Chromium's own render the loudness agrees to
about half a decibel and a peak to about one; a cue with an unheaded noise
layer varies a decibel or two in level, and several in peak, from play to play. With
no saw, square or noise in the recipe, a cue using drive, pan, sends or fm
agrees with Chromium to a few hundredths of a decibel in level and in each
band, and to a tenth in peak. The shaper is not oversampled on either side, and a frequency swung
past half the sample rate is clamped as the browser clamps it. A `{ file }`
layer plays its WAV from `client/public/`, by linear interpolation where the
browser resamples. Not a mastering meter. `--apply` rescales a cue only when
its recipe is one line; every layer's `gain` is a plain level after its drive
and ahead of its sends, so the rescale is exact. With `--band` it leaves the
synthesized layers as they are and searches for the one factor on the file
layers' gains that puts the whole cue on its tier, for each off-standard cue
and each cue named; it says so when no factor can (the cue has no file layer,
or its other layers alone are over the tier).

`tools/loudness.golden.json` holds a fixed set of plain recipes (no drive,
pan, send or fm) with a hash of each render; the test renders them again, so
an engine change that moves a plain layer fails. The hash is of the samples
rounded to 16 bits, so it holds across machines whose maths differ in the last
bit: `--golden` rehashes it, only for a deliberate change to how a plain
layer renders.

## tools/poker-prints.ts

Regenerate local peek textures from PlayingCard, its stylesheet and local font.
Run `npm run poker:prints` after changing the artwork or card tokens.
The development-only print page is never a production build entry.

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

## tools/qa/sound.ts

What a cue or a bed sounds like, as numbers, for a critic who cannot hear it.

  node tools/qa/sound.ts                 # every cue
  node tools/qa/sound.ts poker-deal      # cues whose name contains a word
  node tools/qa/sound.ts bed             # both beds at intensity 0, 0.5 and 1
  node tools/qa/sound.ts bed:groove      # one bed at 0, 0.5 and 1
  node tools/qa/sound.ts bed:tension@0.8 # one bed at one intensity
  node tools/qa/sound.ts leader --detail # add partials and an envelope strip
  node tools/qa/sound.ts podium --notes  # what the recipe plays: each layer as a note, and its steady tones as a chart
  node tools/qa/sound.ts bed:groove@1 --notes   # which of the groove's loops play at that intensity
  node tools/qa/sound.ts bed:tension@1 --notes  # what the tension plays: each part's player, slots and longest note, then its loop
  node tools/qa/sound.ts bed:tension --parts    # each part's level and loudness as heard, and each instrument file's inside it
  node tools/qa/sound.ts leader bed:groove@1 --wav       # also write WAVs to .qa/sound/
  node tools/qa/sound.ts leader --wav=some/dir           # or to a directory you name

Renders each recipe with `tools/loudness.ts` and reports:
- loudness against its tier in the standard;
- shape: onset, attack (to 90% of the envelope's peak), how long it lasts
  down to -60dB (`length`) and within 20dB of its peak (`audible`: a layer
  that decays to level 0 is 20dB down after a third of its written decay),
  and how much of its length it spends within 10dB of its peak (`held`: a
  short hit is near 0; a held, steady noise is the TV-static shape);
- spectrum: energy share per band, centroid, and flatness (1 is white
  noise, near 0 a pure tone);
- `phone`: the share of energy above 400Hz, which is roughly what a phone
  speaker can play at all. Below about 30% a cue is mostly inaudible there.

`--detail` adds the loudness a TV keeps (a 120Hz highpass) and a phone keeps
(400Hz), the share between 600Hz and 4kHz (where a phone speaker is flat),
the strongest partials, the K-weighted loudness of each 50ms in turn (where a
hole or a swell shows that the envelope strip's 6dB steps hide), and the
envelope as a strip of blocks. A bed renders 16 bars and adds the level it
holds (the median of its 400ms windows) and the most voices sounding at once,
with when and which sources (`14 voices at 21333 ms (triangle x6, sine x6,
...)`;
the gate's test holds a bed to 14) and the audio nodes they take.
`--parts` adds a row for the whole bed, one for each part of it, and under a
part played by more than one source a row for each: the level it holds, its
loudest moment and its peak, then its loudness as heard in phon by the bench's
model (`loudness.phon`, at its loudest, and `heldPhon`, the median after its
first two seconds). A part is levelled by how loud it is heard against the
others.

`--notes` reads what is written and renders nothing. For a cue it prints the
recipe a layer to a row: whether the layer is a tone, noise or a file, its
pitch as a note name with cents (`C3>C2` for a glide; a band voice's slot for
a file layer), its onset and length in milliseconds, its envelope, gain,
filter and sends. Under the table it prints the steady tones as a chart
skeleton, the way `client/band/fanfare.strudel` keeps a recipe's timing:
`setcpm` makes one cycle the cue's length, each `@` weight is the gap to the
next onset in milliseconds (divided by what they share), a `~` holds the time
before the first tone, tones starting within 15 ms of each other are one
chord, and `clip` is each note's length against its gap. Gliding tones (a
drum's drop), noise and files are in the table only. For the groove it names
the loops that play at that intensity; for the tension it prints, over
16 bars, each part and what plays it, the slots or pitches it uses and its
longest note (a voice's slot list and the floor of its slot length), then the
first loop as a score: each part's notes by sixteenth, bar by bar. `--wav` writes every sound it reported as a 48kHz mono WAV named for it
(`leader.wav`, `bed-groove-1.wav`), so a cue can be auditioned without a game.

Limit: the render is the offline meter's, not a browser's (see
`tools/loudness.ts`), and a bed's WAV is one seed of a loop that varies.
For the real engine's output, pictures and rules, use the sound bench below.

## tools/qa/bench.ts

The sound bench: every cue, bed and scene rendered through the real engine,
measured, drawn and judged, so someone who cannot hear can see what a sound
is made of and climb it from take to take.

  npm run bench -- take <slug> --why "<rationale>"      # every cue, each bed, every scene, into .qa/sound/takes/<nn>-<slug>/
  npm run bench -- take <slug> --why "…" --at <git-ref>  # the same, from that commit's engine and recipes
  npm run bench -- take <slug> --why "…" --recipes candidate.json   # with these recipes over the engine's
  npm run bench -- take <slug> --why "…" --only leader,award        # only sounds whose name contains a word
  npm run bench -- take <slug> --why "…" --number 3 --replace       # render over take 03
  npm run bench -- ledger                               # the takes and their scores
  npm run bench -- compare 00 latest [--only leader]    # deltas per sound; side-by-sides into .qa/sound/compare/
  npm run bench -- compare 00 latest --trace leader [--bands] [--step 25]   # one sound's level over time in both takes, side by side
  npm run bench -- trace latest leader [--bands] [--step 25]   # one sound's level over time as a table, under its shape figures
  npm run bench -- trace client/band/fanfare.strudel --step 10 --from 800 --to 1000   # the same for any target of look, between two times
  npm run bench -- card latest [--only fanfare,bed-tension]     # a take's sounds, a row of values each, with what warns or fails
  npm run bench -- rescore 00                           # judge a take's stored metrics against today's rules.json and redraw it
  npm run bench -- reanalyse 00                         # measure a take's stored WAVs again, then judge and redraw it
  npm run bench -- look cue:leader [--rate 1.122]       # one sound: metrics, verdict, a WAV and a picture in .qa/sound/look/
  npm run bench -- look recipe:candidate.json#leader    # a recipe from a JSON file (an array of layers, or a map of them)
  npm run bench -- look bed:groove@0.5 --bars 8         # a bed at an intensity
  npm run bench -- look scene:question                  # a scene
  npm run bench -- look some/file.mp3 --role impact --tier hero   # any audio file (WAV read directly, the rest through ffmpeg)
  npm run bench -- look client/band/fanfare.strudel [--cycles 2 --tail 1 --mono]   # a Strudel chart, rendered by tools/band and scored on its own
  npm run bench -- look cue:leader cue:podium bed:tension@1 --brief   # several targets, or --brief: one row each
  npm run bench -- look cache/try/*.strudel --cycles 2 --mono --out cache/try/out   # a shoot-out: every candidate in one browser, the WAVs kept
  npm run bench -- look client/band/<voice>.strudel [--partials]       # a voice: one row per slot, with its sounding pitch
  npm run bench -- look cache/try/*.strudel --as <voice>                # read each chart as that voice of charts.ts
  npm run bench -- look some/file.wav --slots 350                       # any target cut into slots of that length
  npm run bench -- calibrate [dir] [--role impact] [--metric shape.cliff.db,anatomy.tailMs]   # reference sounds' metrics per role, beside today's thresholds
  npm run bench -- moment landslide-fall [--rows]       # sounds that play close together, judged as one (below)
  npm run bench -- moment some/moment.json              # the same for candidate audio files, or a playtest's report.json
  npm run bench -- scenes                               # what a take renders besides the cues, and the named moments
  npm run bench -- level 10                             # each cue in phon against its tier, and the gain that puts it there
  npm run bench:audition                                # the audition page, at /bench.html on the dev server

A take is named by its id (`00-baseline`), its slug, its number or `latest`.
`--at` works on `take` and `look`: it exports that commit's `client/` and
`shared/` into a temp directory and bundles the engine from there, so any past
commit can be re-rendered beside today's.

**Rendering.** `bench/engine.ts` bundles `client/sound.ts`, `music.ts` and
`cues.ts` with esbuild and runs them in headless Chromium against an
`OfflineAudioContext`: the real `play`, `playSpaced`, `startBed` and
`bedIntensity`, the real limiter, ducking and master trim, in stereo at 48 kHz,
faster than real time. `Math.random` is seeded and the engine's timers run on
the audio clock, so a bed plays the same notes every time. The page serves
`client/public/` and waits until every file the engine primes, and every file
a played recipe names, is decoded; a file that is missing or does not decode
fails the render. A cue starts half a
second into its render and the WAV keeps 20 ms before it. Beds, variants and
scenes are listed in `bench/program.json`: a variant is a cue at another rate,
rendered and judged as a sound of its own (`podium-2nd` is the podium as
second place plays it); a scene is a timed script of cue plays, bed
starts, intensity ramps and mix changes, written the way the board calls them.

**A take** holds, under `.qa/sound/takes/<nn>-<slug>/`: `wav/` (16-bit
stereo), `png/` (a picture per sound), `thumb/`, `sheet-<n>.png` (contact
sheets, 24 sounds each), `scorecard.json` (every metric and rule result, and
each sound's level over time, a list of numbers to a line),
`recipes.json` (the recipes, tiers and bed tempos that were rendered),
`rules.json` (the rules it was judged by), `take.json` (the commit, the
rationale, the scores, the family and overlap scores, and a note for each cue
whose tier or role in the rules disagrees with the engine), `why.txt` and
`tune.json` (its tune sheet, written as the take's last step; a take whose
tune fails says so and is kept, and `npm run tunes -- <take>` writes it
again).
`take`, `rescore` and `reanalyse` print each overlap's score and its
findings; `compare` prints each family and overlap row with the results that
changed, and a `WARN` for a bed whose held loudness as heard (`heldPhon`)
moves by more than 3 phon between the two takes: beds are levelled in LUFS
(`BED_LEVELS` in `tools/loudness.ts`), which can hold still while the music
is heard 6 phon louder.

**Metrics.** `bench/analysis.ts` takes PCM and knows no party-buzzer code, so
the same numbers judge a reference file or another project's sound. Paths
below are the ones a rule names.

- `loudness`: `lufs100`, the loudest 100 ms, K-weighted as BS.1770;
  `momentary`, the loudest 400 ms; `integrated`, gated as BS.1770, for
  material of 400 ms or more; `perceived` (the tier standard, and the number
  `tools/loudness.ts` prints); `exposure`, the whole sound's K-weighted energy against
  one second; `peakDb`; `truePeakDb`, four times oversampled; `crestDb`;
  `phon`, `sone` and `phonAtMs`, the loudness model's reading (below);
  `heldPhon`, the model's median moment in phon, for material of 2 s or
  more: a bed's loudness as heard beside its LUFS.
  Channel powers are averaged, so a centred mono cue reads what the mono meter
  reads; a stereo file reads 3.01 dB under ffmpeg's `ebur128`.
- `loudness.perceived` is the duration-aware level: the peak of the
  K-weighted power through a leaky integrator with a 100 ms time constant. A
  held sound reads its LUFS. A burst much shorter than 100 ms loses about
  10 dB for each tenfold cut in length, and less as it nears 100 ms: a 20 ms
  tick reads about 7 dB under a held tone at the same level, a 5 ms one 13 dB,
  and 20 ms reads 6.8 dB under 200 ms, where the ear puts 5 ms against 200 ms
  18 to 19 dB apart at about 60 dB SPL. It is a level estimate, not a loudness
  model: it knows no spectral summation and credits 100 to 250 Hz in full.
- `loudness.phon` is the loudness as heard, from `tools/loudness-model.ts`:
  the highest short-term loudness, in phon, with spectral summation, at the
  model's playback level (a full-scale 1 kHz sine at 84 dB SPL, so the foley
  tier's -31 LUFS plays at about 56 dB SPL). Two sine bells and a broadband
  reed at the same `perceived` can read 8 phon apart. `played`, which the
  bench adds when it judges a cue, is `perceived` and `phon` as the cue's
  device plays it: a phone cue at `phoneGainDb` (rules.json), a board cue as
  rendered.
- `anatomy`: `onsetMs` (first point within 40 dB of the peak) and `preRollMs`
  (onset after the play call); `riseMs` (10% to 90% of the first peak);
  `punchDb` (the peak of the first 20 ms over the level of the next 100 ms);
  `headHfShare` (the share of the first 15 ms above 2 kHz) and `burstDb` (that
  share against the rest); `bodyMs` (time within 10 dB of the peak);
  `tailMs`, `decay20Ms`, `decay40Ms` and `t60Ms` (Schroeder integration from
  the end of the body, fitted from -5 to -25 dB); `events` and `eventsMs`
  (onsets: a band-energy rise of 6 dB or more, 40 ms apart at least), which
  tell a single gesture from a composite one.
- `spectrum`: `share` and `db` per band (sub 20-60 Hz, bass 60-250, lowMid
  250-500, mid 500-2k, presence 2k-6k, air 6k+); `weightDb` (energy below
  120 Hz against the whole); `occupied` (bands within 18 dB of the strongest);
  `tiltDbPerOct` (third-octave levels: pink noise reads 0, white +3);
  `centroidHz` and its movement (`centroidStartHz`, `centroidEndHz`,
  `centroidMoveOct`, `centroidRangeOct`); `harshDb` (the strongest
  third-octave between 2 and 5 kHz over the bands either side); `mudDb`
  (200-500 Hz per octave over the bass and mid around it); `tonality` (the
  share of energy whose phase advances like a sinusoid's, the best of six
  window lengths: a tone reads near 1, noise near 0.1, and a blip shorter
  than about 30 ms reads low whatever it is); `flatness`; `partials` (the
  eight strongest, as note names with cents); `fundamentalHz`,
  `harmonicShare` and `inharmonicity` (a chord reads inharmonic).
- `roughness`: `value`, how much a sound's steady partials beat, by Plomp
  and Levelt's curve as Sethares fitted it. Each 340 ms window (a 40 ms hop,
  fine enough to part partials 8 Hz apart) keeps its partials: spectral peaks
  15 dB over the median within a tenth of their frequency, within 40 dB of
  the strongest, between 40 Hz and 6 kHz. A window counts only when such
  partials hold half its energy and it is within 20 dB of the loudest window,
  so noise, a click and a fast glide have no steady stretch and read `null`.
  Every pair more than 8 Hz apart adds the curve's value times their
  A-weighted amplitudes, times Vassilakis' term for how deeply a pair
  beats (`(2·quieter/(both))^3.11`, so a faint partner beats shallowly), over
  the window's A-weighted power; `value` is the windows' mean, weighted by
  energy. Two equal tones 15 Hz apart at A4 read about 0.08, a tone apart
  0.06, a fifth 0.0004. Reference buzzers read a median of 0.10, chimes
  0.004, fanfares 0.01. `steadyMs` is how long was judged and `worst` the
  roughest pair as two notes. A train of clicks at a buzzing rate is a line
  spectrum and reads rough.
- `melody`: `notes` (runs of the strongest partial, with start and end
  pitch), `intervals`, `ioisMs`, `contour` (last note's end minus first
  note's start, in semitones) and `lastGlide`.
- `stereo`: `widthDb` (side against mid; -80 is mono), `correlation`,
  `monoLossDb` (loudness lost folding to mono), `balanceDb`.
- `translation.phone|laptop|tv`: the sound through a speaker model (a
  fourth-order highpass at 450, 180 and 120 Hz; a television plays little
  under 100 to 150 Hz): `lostDb` (perceived loudness
  lost), `lowShare` (energy under the cutoff), `impliedDb` (harmonics of the
  strongest low partial the speaker loses, against that partial) and
  `weight`: `none` (no lows to lose), `kept`, `implied` or `lost`. A harmonic
  is a spectral peak within about 10 cents of a multiple of that partial, and
  the multiples found must share no factor: a lone harmonic, or one and its
  octave, implies some other note.
- `masking`, for a cue the rules place over a bed: `marginDb` per band (the
  cue's loudest 100 ms over the bed's 90th-percentile 100 ms, the bed ducked
  as the mixer ducks it, because a cue can land anywhere in a bed), `realBands` (the bands holding a twentieth or more
  of the cue's energy), `audibleBands` (how many of those clear the bed by
  6 dB) and `worstDb`.
- `mixer.limiterDb`, for a scene: the limiter's deepest gain reduction.
- `fingerprint`: third-octave levels in eight time slots, for telling two
  cues apart.
- `telemetry`: level over time as numbers. `db` is the whole sound and
  `bands` each of the six, in whole dBFS from -90, one value every `stepMs`
  from the start of the file. The step is 10 ms, doubled for a longer sound
  until the series fits 300 points: every cue reads at 10 ms, an 8 s bed at
  40, a 21 s bed at 80. The level is the mean square through a smoother that
  looks 5 ms each way, averaged over the step, which shows a 20 ms transient
  and a 100 ms cliff. The band levels are the picture's strips.
- `shape`: figures read from that series at 10 ms. They describe the sound's
  last strike: the last event whose peak is within 12 dB of the loudest
  (`eventMs`; in a single gesture, the whole sound). `peakMs`, `cliff.atMs`,
  `tail.fromMs` and the band times are positions, in milliseconds from the
  start of the file, the axis of `trace` and of the picture; the others are
  lengths.
  - `within3Ms` and `within6Ms`: the plateau, from the first point within 3
    (or 6) dB of the strike's peak to the last.
  - `decay`: the fall through the strike's top 20 dB. `first10Ms` runs from
    the first point within 3 dB of the peak to the last point within 10 dB,
    `next10Ms` from there to the last point within 20 dB, and `to20Ms` is
    both. `earlyDbPer100` and `lateDbPer100` are the same two as slopes, and
    `ratio` is late over early: 1 for an even decay, under 1 for a hit that
    drops and then rings, far over 1 for a sound that holds and is then let
    go. All are null for a sound that ends before it has fallen 20 dB.
  - `cliff`: the steepest 100 ms of that fall. `db` is the drop (levels are
    held at 20 dB under the peak, so 20 is the most), `atMs` the latest start
    that gives it, `fromDb` the level there against the peak, and `overDb`
    the drop less the drop over the 100 ms before it: a gate after a held
    level reads high, an even decay near 0. A step that starts within 100 ms
    of the top is the fall itself and reads 0.
  - `bands`: per band, `peakMs` and `downMs` (its last point within 20 dB of
    its own peak), null where the band's peak is more than 24 dB under the
    strongest band's. `alike` says whether the bands move as one block or in
    turn: over the bands holding a twentieth or more of the energy, the mean
    over pairs of the shorter time from the onset to `downMs` against the
    longer. A block reads near 1, a transient over a long low layer near 0;
    null with fewer than two such bands.
  - `late`: the same reading from 20 to 40 dB under the peak, levels held at
    50 dB under it: `db`, the steepest 100 ms that starts in that stretch,
    `atMs`, `fromDb` and `overDb`, its drop less the drop over the 100 ms
    before. A note that dies evenly and then snaps off when its release ends
    reads high (a short `release` on a loud layer); an even fall reads near 0.
    Null for a sound that never falls 20 dB.
  - `tail`: the stretch between 30 and 50 dB under the strike's peak:
    `fromMs`, `lengthMs`, and what it is made of, measured on that stretch
    alone: `tonality`, `flatness` and `widthDb`. A bare sine release reads a
    tonality near 1 at a width of -80; a room reads a low tonality, or a real
    width. Null where the stretch is under 30 ms.
  - `underDb`: energy below 250 Hz against the whole, over the strike's top
    10 dB: the weight under the notes.
  - `body`: a head that stands 6 dB or more over what follows it hides a
    held body from `decay` and `cliff`. The body's level is the median from
    30 to 130 ms after the peak; `db` is that level against the peak,
    `within6Ms` how long after the peak the level stays within 6 dB of the
    body, `ratio` the body's own fall (its second 10 dB against its first,
    as `decay.ratio`), and `cliffDb` its steepest 100 ms, levels held at 20
    dB under the body. Null without such a head.
  - `events`: for each event, `peakDb` (against the loudest), `dipDb` (how
    far the level falls between its peak and the next one's, under the
    quieter of the two) and `fallDbPer100` (its own decay, over its first
    10 dB or until the next event). `shape.dipDb` is the median dip.
- `band`, for a cue with a layer playing a file from
  `client/public/sounds/band/` (band audio): each such layer read against its
  chart, the score. Its notes' onsets come from evaluating the chart in Node
  (`writtenNotes` in `tools/band/reference.ts`); notes struck together count
  as one. `arriveMs` is the longest any of them takes from where the chart
  writes it to within 6 dB of the loudest point before the next one (or
  300 ms), read on the recording; `behindMs` is how far after the
  synthesized head that starts with it (a layer with an attack of 10 ms or
  less starting within 60 ms) a note reaches that level, counted from where
  the chart writes the note when that is after the head, so a written flam
  is not lateness; `cutDb` is the
  recording's level, against its peak, where the layer's gate begins to
  close or 40 ms before the file ends, whichever is louder; `repeat` is one
  recording struck again and again, read on the recording at the chart's
  onsets: for each pair of successive notes under 300 ms apart, the level
  curves in dB (5 ms steps, over the shorter gap or 200 ms) of the whole
  sound and of each band holding a twentieth or more of its energy are
  correlated; `strikes` is the longest run of
  notes whose curves correlate 0.99 or more in one of them, `atMs` where it
  starts and `band` where it was read. Correlation ignores gain, so the same
  sample at another strength still counts. `layers` holds
  each layer's figures, with `notes`, each written note's start in the chart
  and its time to that level, which `look` prints in its `band` line
  (`0:+10 130:+15`). A take reads the charts and recordings of its own
  commit (`git show`), so a take keeps its reading after the charts move on.
  A cue at a rate (a variant) has its times scaled.

`trace` prints a sound's series as a table, one row a step, with `--bands`
for the six bands, `--step` for another step in milliseconds and `--from` and
`--to` for a stretch of it, under the
sound's shape figures; `compare --trace` prints two takes' series side by
side with the change. Both read the take's WAV, so they work on any take and
at any step. With one word instead of a take and a sound, `trace` takes any
target of `look`: a WAV, a chart, a cue, a bed.

**Short forms.** `look` prints its full report for one target. With `--brief`,
or several targets, it prints one row a sound and under it only the rules
that warn or fail; `card` prints the same row for the sounds of a take from
its stored scorecard, with the family and overlap findings (all of them, or
with `--only` those that name a shown sound). The row is: the score, when the
sound has a role; `perc`, `phon` and `peak` (`loudness.perceived`, `phon`,
`truePeakDb`) and `integrated` for material long enough, with `held` for a bed;
for band audio `beat`, `behind`, `cut` and `repeat` (`band.*`); the six bands' shares in percent; `cen`,
`ton`, `rough`, `mud`, `harsh`, `weight` (below 120 Hz), `width`; the `tv` and
`phone` loss; `rise`, `punch`, `body`, `t60` and `len`; the shape of the last
strike (`in6`, the time within 6 dB of its peak; `falls`, its first and second
10 dB in dB per 100 ms; `cliff` and `late`, the steepest step over the 100 ms
before it, near the top and 20 to 40 dB down; `under`, the lows under it);
`events`, the onsets; `line`, the notes a listener follows with their times;
and, in a take, the clearance over its bed and a scene's limiter. `--partials`
adds each sound's strongest partials.
Chart targets share one browser, engine targets another, and a target that
fails is reported and the rest go on. A chart is any `.strudel` file (the
`strudel:` prefix is optional), rendered as its entry in `charts.ts` says
when its name has one, as `--as <chart>` says (which also judges it by that
name's rules, so candidates for a cue are scored as the cue's chart), or as
one cycle with `--cycles`, `--tail` and `--mono`. A chart is judged as band audio and read
against itself for `band.*`, with no head to trail; a cue or a recipe is band audio when a
layer plays a band file. A bed or a scene is judged by its entry in `rules.json`. `recipe:` also reads a take's `recipes.json`
(`look recipe:.qa/sound/takes/13-proof/recipes.json#leader`). A recipe is
judged as the cue its key names (a bare array, as the cue its file names),
and its WAV and picture are named for the file and the key
(`recipes-leader.wav`); a key that names no cue in `rules.json` says so on
stderr, and `--role` and `--tier` give it what to be judged as.

**Slots.** A voice (a chart or a WAV named for a voice in `charts.ts`, or any
chart under `--as`) is one sound per slot, so `look` prints a row per slot
instead of measuring the sprite as one: the short row, then `pitch`, the
slot's note and how far its partials sit from it in cents (`tools/band`
explains the reading), then `arrives`, the time from the slot's start to
within 6 dB of its loudest point (5 ms steps, the `arriveMs` reading), and under the rows the voice's ranges and warnings as
`npm run band` prints them. `--slots <ms>` cuts any other target the same
way, and `--slots` alone cuts a chart by its cycle; with no slot list the
pitch is read against the nearest note to the slot's fundamental, which is a
guess on a drum or a chord, so name the voice with `--as` when the pitches
are known.

**A picture** (1500 px wide) reads top to bottom. The header carries the
score and the main numbers. Its last line is the shape: the time within 6 dB
of the peak, the fall's early and late slope and their ratio, the steepest
step with where it starts and how far it stands over the 100 ms before, how
alike the bands are, the tail's tonality and the lows under the last strike.
The waveform is scaled to its own peak (the
factor is at its left), with markers for the onset, the last point within
10 dB of the peak, the -20 and -40 dB decay points and the -60 dB end; white
ticks under it are the events. The spectrogram runs 20 Hz to 20 kHz on a log
axis, twelve rows to the octave, on a fixed colour scale from -90 to -10 dBFS
(the legend is at its right), so two takes compare by colour; the faint lines
are the band boundaries. The six strips are each band's level over time on
the same scale, with its share of the energy at the right. The time axis is
in milliseconds. Failing and warning rules are printed underneath. Low rows
are blurred in time by their window: about 40 ms either side under 110 Hz, 20
under 250 Hz, 10 under 2 kHz and 5 above, so a low layer appears to start
before the onset marker; trust the waveform for when, the spectrogram for
where. `compare` stacks the two takes of a sound on one time axis.

**Moments.** `moment` judges what a listener hears when several sounds land
together. It renders each sound alone and the whole through the mixer (candidate
files are summed, with no limiter), reads both through the loudness model every
10 ms, and calls a sound *in front* when it is within 10 phon of the loudest one
playing and over 45 phon, about where talk in the room covers it. `--rows` lists
who is in front, each time that changes. It writes the mix to
`.qa/sound/moment/`. The limits are `momentRules` in `bench/rules.json`:

- `peak`: the loudest instant, in phon.
- `sharp`: Zwicker's sharpness in acum, over the loud part. 1 kHz reads 1, and a
  brighter sound more.
- `crowd`: how long more than two different sounds are in front. A run of one
  cue counts once.
- `onsets`: starts in the busiest second, counting a run of one cue once.
- `smear`: pairs of different sounds that start 35 to 100 ms apart.
- `swell`: for a sound that builds for 400 ms or more, how far its peak sits
  under what follows it. The loudest sound of a moment, with nothing after
  it, is a payoff, not a build-up, and is not judged.
- `buried`: sounds never in front.

A named moment lives in `bench/moments.ts` and is built by calling the game's own
schedule function with the busiest room, so it follows the code. A file is
`{ "about", "actions": [{ "at": 0.5, "file": "yelp.wav", "gainDb": -6 }] }`, or
with `cue` in place of `file`; every audio file in it shares one sample rate, and
`cutAt` (seconds) stops a cue early, as a surface does when its moment moves on.
Times in the report count from the first sound. A
`qa:playtest` report holds `cues`, what the board played and when, from the `cue`
event `client/sound.ts` sends on each play.

Limits: a queued buzz (`spaced`) is placed where it was asked for, not where the
queue puts it. A bed's own reading is taken without ducking. Roughness of a noise
is not read, so a grainy hiss can pass. The limits were set so that moments Rick
approved pass and a mix he rejected fails; they are not a standard.

**The loudness model** (`tools/loudness-model.ts`, pure, imported by the
bench and free for the game's gate) computes time-varying loudness after
Zwicker. Each 4 ms it takes a short spectrum (a 21 ms window, 43 ms under
500 Hz from the signal decimated 8 times), weights it through the outer and
middle ear and maps each half-Bark band onto its 1 kHz equivalent by ISO
226:2003's own transfer, threshold and exponent, which is how the
equal-loudness contours flatten with level. It spreads each band's
excitation 27 dB per Bark downward and 24 dB less 0.2 dB per dB of level
upward, turns excitation into specific loudness by Zwicker's power law
(exponent 0.215 against the 1 kHz threshold), sums the bands, and smooths
the sum with a 55 ms attack and a 126 ms release (Moore and Glasberg's ratio).
The reading is the highest smoothed loudness in sone, and in phon by the
model's own 1 kHz curve. Its tests hold it to: 1 kHz at 40 dB SPL is 40 phon
and 1 sone, doubling for each 10 dB above (2.0 to 2.2 times); ISO 226 at
100 Hz and 3.15 to 4 kHz within 2.5 phon from 30 to 90 phon; white and pink
noise at 60 dB SPL 16 and 17 phon over the tone at that level; two tones more
than a critical band apart about 4.5 phon over two inside one; a 5 ms burst
needing 18.6 dB more than a 200 ms tone at 60 dB SPL (the 55 ms attack is
fitted to that), 15.6 dB at 30 dB SPL, 5 dB for 50 ms. A one-second stereo
cue takes about 25 ms.

**Rules** are data, in `bench/rules.json`:

- `tiers`: the level of each tier in LUFS, as `perceived` reads it;
  `phonTiers`: each tier's loudness in phon, the median `phon` of its cues,
  so the tiers' average level stays where the LUFS standard put it and only
  the spread inside a tier is judged. The air tier's is the card cues', which
  were tuned by ear. `phoneGainDb` is the gain a phone plays its cues at (the
  phone's surface gain): the tiers are set for the board and a phone plays
  the whole ladder that much lower, so both rules judge a cue as rendered,
  and `played` is there to read.
- `every`: rules for every sound (level against its tier in LUFS, within
  1.5 dB; loudness against it in phon, within a wide band, 4 phon to pass
  and 8 to warn, because slight differences are not faults and the model
  describes a quiet room; true peak, at most the limiter's -2 dBFS
  threshold to pass and -0.5 to warn; mono fold-down; clearance over its
  bed). `npm run bench -- level <take>` prints each tiered cue's `phon`, how
  far it sits from its tier, and the gain in dB that would put it there
  (into the take's `level.json`). A cue far outside the band is moved part
  of the way by a `trim` on its entry in `sounds`, which the gate in
  `tools/loudness.ts` reads as its `TRIM`: its level is then judged against
  its tier plus the trim, by both.
- `roles`: the rules for an impact, a positive or negative sting, a chime, a
  tick, a tap, a buzzer, a fanfare, a whoosh, a card, a bed and a scene. A
  card is a card in flight as it was tuned by ear: a low swell with no bright
  band and no held level, which the whoosh rules would call a rumble. A bed
  holds its own level (`holds`: `loudness.integrated` within 2.5 dB of its
  bed's `BED_LEVELS` in `tools/loudness.ts`, empty to full by intensity,
  `relativeTo: "bed"`). A role's rule with the id of a rule in `every` is
  read in its place: a scene is the limiter's output, so its `peak` asks
  what the limiter let through, not whether a cue reaches it. A rule names a
  `metric`, a `pass` range and a wider `warn` range (`null` leaves an end
  open), a `weight`, and the advice to print when the value is `low` or
  `high`; `relativeTo: "tier"` shifts the ranges by the sound's tier level
  (`"phonTier"` by its `phonTiers` loudness), `on: "phone"` or `"board"`
  judges the rule only for cues that device plays (a phone speaker's loss for
  what a phone plays, the TV's and the laptop's for what the board plays),
  `in`/`warnIn` judge a word, `when` skips the rule when a gate metric is out
  of range, `band: false` skips the rule for band audio and `band: true`
  judges it only for band audio, and `needs` holds a second metric with
  ranges and advice of its own, which may carry a `when` or a `band`: the rule takes the worse of the two verdicts
  (an impact's tail must ring long enough, and must not be a bare tone; the
  tone is judged only when the tail is narrower than -24 dB of side against
  mid, because a chord ringing in a hall is tonal and wide, and is a room. A
  tail made wide by a hard-panned bare tone passes unjudged).
- Band audio is judged on how it is played and where it sits, not on how
  close it comes to an instrument: the rules that read that likeness carry
  `band: false`. They are every role's tonality (`pitched`), roughness as a
  verdict (the buzzer's `rough`), the shape of a note's rise and fall as a
  likeness (`decays`, `body-decays`, `hold`, an impact's and a sting's
  `gate`, an impact's `body` (a written held chord reads as a long one), a fanfare's
  `arrival` and `release`, a chime's `strike`, `partials` and `ring`, a
  sting's and a fanfare's `tail` and the impact tail's bare-tone need), a
  positive sting's `attack`, the bad news `low` rule, a whoosh's `swell` and
  `moves`, and the melody rules `rises` and `falls`. A recording's rise, fall
  and timbre are the instrument's own; its lateness, cut-offs and repeats are
  read against its chart by the `every` rules `on-beat`, `with-head`, `cut`
  and `repeat` (`band: true`). Level, loudness as heard, true peak, mono,
  masking, the speakers, `snap` (a step 20 to 40 dB down), onsets
  (`gesture`, `notes`), length, layers and an impact's synthesized head stay
  judged for both.
- `sounds`: each cue's `role`, `tier`, the device it plays `on` (`board`
  unless said, `phone`, or `both`; a cue on `both` is judged at the board's
  level) and the bed it plays `over` (with
  `duckDb`). A name ending in `*` matches by prefix (`bed-*`, `scene-*`). A
  cue marked `centred` is centred and dry by design (a phone has one
  speaker; a tail on a tick reads as a longer tick): the `centred` rules
  replace any of its rules that read the same metric, so it is judged for
  staying under -24 dB of side against mid instead of for width.
- `familyRules` and `families`: relations across cues. A family has
  `members`, a `key`, `pairs` and the pairs allowed to be `alike`; `home`
  names the note the calls and answers are heard against when it is not the
  key's tonic (the countdown runs over an A minor bed, and the room's home is
  still C). Each
  member's pitched energy is checked against the key, above `minHz` (a sub
  is felt, not heard as a note); a member the family lists as `rough` is not
  (a buzzer's clashing partners are off the key on purpose). A cue's phrase is its
  line: the steady notes a listener follows. A drum's drop or a glide shorter
  than `glideMs` (60 ms) and a partial the tracker flips to in the middle of a
  note are left out; a longer glide is heard and counts, at the pitch the
  tracker gives it; a note struck again counts again. A role rule reads it as
  `line.contour` and `line.notes`, and reads `span.bodyMs` for how long after
  its onset a sound stays within 10 dB of its peak (`anatomy.bodyMs` counts
  only the frames above that line, so a sound riding the line reads short).
  A pair is `positive`,
  `negative`, `mirror` or `echo`. A call must end off the tonic, however it moves; a
  positive answer must hold or rise, end on the tonic or its third and touch
  the note the call ended on; a negative one must fall and land off the
  tonic (bad news does not come home); an answer must quote
  the call's intervals and rhythm somewhere in its line (a negative answer
  turns the intervals over, and an interval four semitones out counts as
  another interval); an answer must start within an octave and a half of the
  note the call ended on. A mirrored
  pair, such as right and wrong, must turn the interval over in one rhythm
  and match in length (`span.bodyMs`) and in loudness as heard against their
  tiers (`phon` against `phonTiers`, within `levelPhon`), and one must not land
  its last strike on a floor the other lacks (`shape.underDb` at -43 dB or
  more against under -53, the positive sting's weight thresholds). An `echo`
  is a cue that quotes another, which may sit in another family (a minigame
  cue quoting a main one): it must play the same intervals in the same rhythm,
  or, where either holds one note, a note of the other's, and be smaller,
  in no higher a tier and at most `echo.overDb` over it in perceived level. A family
  that lists `rough` members judges `roughness.value`: each of them must read
  at least 0.026 (the reference buzzers' 10th percentile; 0.0135, the chimes'
  90th, warns), and every other member must read under half the least rough
  of them. A member between half and all of it warns, and one as rough or
  rougher fails: the reference buzzers sit four times over the chimes, so a
  cue that matches the bad news is rough. A band member is not judged for
  roughness, as a member that must beat or as one that must not. A take
  stored before the metric skips the rule until it is reanalysed. A pair with
  a band member skips the rules that read its line (call, answer, link,
  register and motif; a call by a synthesized cue is still judged): the line
  tracker follows a recording's strongest partial, not the note its chart
  wrote. Its key, mirror weight, floor and echo level are judged. Notes join into one across at most
  `joinOctaves` octaves (a partial the tracker flips to), so a thud and a
  stab three octaves up stay two notes. No two members may be
  confusable (the fingerprints' cosine), and each tier must sit a step above
  the next (the median `perceived` of its members, each less its `trim`,
  which moves a cue off its tier on purpose); a family with `steps: false` skips the tier steps. A family may
  list members alone: `apart` holds cues of different families that one room
  hears in one question, and judges only that they cannot be confused.
- `overlaps` and `overlapRules`: sounds that play at the same moment in a
  game, each a `members` list of a `sound` with `at` (milliseconds after the
  first), `on` (the device, `board` unless said; a phone and the board do not
  mix electrically), `rate` (the cue at another rate, as a place in Sketch
  plays its bell: the stored WAV resampled, its notes and times scaled with
  it) and, for a bed, `stopMs` (when it stops: it fades with
  the engine's 300 ms constant, and only notes it scheduled up to 150 ms
  ahead still sound), plus `land` pairs whose first note should strike with a
  note of the other and `inside` pairs whose first must not sound its first
  note before the other's first note. Each is judged from the take's stored
  WAVs and metrics, with no rendering: `clash` (the longest overlap between
  steady notes of two members a semitone, a tritone or a major seventh apart,
  or a whole tone where both notes ring 200 ms or more, in any octave, each
  within 15 dB of its member's loudest note: under 40 ms passes, under 100
  warns), `land` (the first event of one against the nearest event of the
  other: 15 ms passes, 30 warns), `inside` (15 ms early passes, 30 warns), and
  for each device with two or more members `peak` (the true peak of the
  stored audio mixed at the offsets, a bed ducked as its cue ducks it, before
  the limiter: the limiter's threshold, -2 dBTP, passes, -0.5 warns; a sum over the limiter's
  threshold in the take's `recipes.json` says it needs an engine render, a
  scene, since rows do not go through the mixer) and `heard` (for each
  overlapping pair, the quieter, or the cue over a bed, against the other, by
  the masking measure taken at one moment: in each band, the quieter's
  loudest 100 ms against the other's level over that 100 ms and the
  `beforeMs` (50) before it, since a hit masks what follows it for a while.
  It passes when the quieter's main band, the one holding most of its energy,
  sits within 5 dB of the other in that band and one band carrying a
  twentieth of its energy clears by 6 dB; a main band within 10 dB warns.
  Those two thresholds are set so that a stamp 100 ms into the slam is
  buried and one 300 ms in is heard. A note that lands in a gap of the louder
  sound is heard, and one that lands on the louder sound's hit is not; the
  result is only as good as the row's offsets).
- A sound's score is the weighted share of its rules that pass (a warn counts
  half), out of 100. A take's score weighs the mean sound score against the
  mean of the family and overlap scores together (`take`).

`calibrate` reads a folder of reference sounds whose `index.json` gives each
file a `role` (`.qa/sound/refs/` by default) and prints, per role, the 10th,
25th, 50th, 75th and 90th percentile of every metric that role's rules read,
beside the pass range; `--metric` adds any other metric to the table, to see
a figure's spread before a rule reads it. Role thresholds were set from that
table: pass from about the 25th percentile and warn from about the 10th for a
floor, the 75th and the 90th for a ceiling. Change a threshold in
`rules.json`, then `rescore` a take to see what it does without rendering.
`rescore` judges the metrics a take stored, measuring `heldPhon` from the
WAVs, and `band` from the take's commit, for a take
stored without them. A take made before another metric
existed, or before one changed, gets it from `reanalyse`, which measures the
take's WAVs again (about a minute and a half) and then judges and redraws;
neither renders.

**The audition page** (`client/bench.html`, dev server only) lists
`.qa/sound/takes/*` through a middleware in `vite.config.ts`. Rows are sounds,
grouped by family, then beds and scenes; columns are takes, oldest first,
each headed by its score and the start of its rationale; the strip above
the table carries the whole rationale of the take being played, or of a take
whose name is clicked. A cell plays that take's WAV as rendered and says how
many of the bench's rules the sound fails or nearly fails in that take. Left and right switch take for the same sound and replay, up and
down move between sounds, space replays, escape stops, `p` shows the
picture. `npm run bench:audition` serves it on every interface and allows
this machine's hostname, so another machine opens `http://<host>:5173/bench.html`.

**The tune sheet** (`client/tunes.html`, the same dev server, linked from the
audition page) is where the owner reviews tempo and tune before anyone
optimizes a sound. `npm run bench -- take` writes `tune.json` into the take
as its last step, and `npm run tunes -- 12 15` writes it again into each named
take (no name: every take): every cue and bed as notes with a pitch, a start
and a length in milliseconds and what plays them. An oscillator layer is read
from its frequency, a band layer from the notes its chart wrote (each as long
as it is held plus its release), a bed from its first four bars at the commit
the take was made at, with the seed the bench plays a bed with (the first
number of its seeded `Math.random`), so the sheet shows the melody and fills
the take's WAV plays. A groove played from loops has no notes on the sheet. A take made with uncommitted changes in `client/` or
`shared/` is read from the working tree, by the tune sheet and by `rescore`
and `reanalyse`: commit before a take that is to be kept. The page draws each
sound of the "now" take as notes over time with its tempo in words, plays it
from the "before" and the "now" take, shows the "before" sheet faintly where
the notes differ, and keeps a verdict and a note per sound in the browser,
gathered in a box at the top to copy into the chat. The notes belong to the
"now" take, so a new take starts with none, and "Clear notes" empties them.
A scene is listed too, to be played and marked; no notes are drawn for it.
A sound carries a green tick when its two recordings are the same sound:
what is left of one after the other is taken from it lies 60 dB or more
under the louder of them (`twins` in `bench/serve.ts`; a sound that did not
change reads under -75, one whose ending alone moved about -30). Without
the tick the page says what the sheets show: the notes differ, or the same
notes on different instruments, or the same notes and instruments played
differently.

**The tone shaper** (`client/tones.html`, the same dev server, linked from
the tune sheet) is where the owner assembles a bed's sound part by part:
he hears a part's tone alone and in the tune, flips between its versions
while the bed loops, switches the tune's other sounds on and off, talks an
agent toward the next version and makes one current. A tone set is one bed
of the game at one commit, in a folder `.qa/sound/tones/<set>/` (gitignored)
of recordings and a `tones.json`: `why`, `ref` and `commit`, `bed`, `bars`
and `loopMs`, `tunes` (named intensities the bed is heard at), `band` (each
sound of the bed as the game plays it: `part`, `name`, and per tune its
recording, or null where it does not play at that intensity), then `parts`.
A part is a part of the bed, played either by a band voice of that commit
(`client/band/charts.ts`) or, with `synth` (its `release`), by the game's
own synthesizer in `client/music.ts`: `part`, `about`, `voice` (the band
voice, or for a synthesized part the name its sheet is played under),
`slots` (pitches, or
names of hits such as the cajon's `beat` and `beat-2`), `slotMs`, `hold`
(ms each slot's note is held), `note` (the slot heard alone), `gain`
(how the game scales a note of it, for the page's single note), `volume`
(how loud the part sits in the tune, in dB over the game's mix, -12 to +6
in steps of 0.5; absent reads as 0), `current` (the row in the tune) and
`rows`. A row is an instrument: `key`, `name`,
`about`, `sound`, `transpose`, `notes` (what it plays, one per slot: a
pitch, or with `control` `n` the variant of its sound for that hit),
`current` (the version the row puts in the tune), `versions`, `chat`,
`pending` and `session`. A version has `id`, `label`, `how`, `voice` (the
Strudel chain), `from`, `at`, `sprite` (the part's sprite played with that
voice, a 32-bit float WAV so a levelled spiky sound does not clip), `stems` (per tune, the part's line in the bed, a FLAC),
`shape` (its note's level over its window, in dB), and `hold` and `slotMs`
(how long each note is held, and the window each note has in the sheet;
the part's `hold` and `slotMs` when absent), `gains` (each slot's gain in
its chart, as levelled) and, on a synthesized part, `lineGain` (what every
note's own gain in the music is multiplied by). Versions are only ever
added. The first row of a part, `game`, is the voice's own sprite at the
commit; on a synthesized part it has no sheet, and its recordings are the
band's. `band` lists each sound of the bed: `part`, `name`, `stems` (per
tune, that sound alone, a FLAC) and `gaps` (per tune, how far apart its
notes start in ms, `shortest` and `usual`, read from the commit's
`client/music.ts`); `version` prints the part's gaps against the new
ring, which is what the agent may say about notes ringing into each other.
A set costs about 2 MB a version and 8 MB for its band.

  npm run tones -- new groove --ref a053f16 --bed groove --tunes "bass@0.3 drums@0.6 full@1"
  npm run tones -- part groove mallet --voice balafon --note E5 --about "the melody"
  npm run tones -- part groove kick --voice cajon --about "the beat head"     # named hits: the first slot is heard alone
  npm run tones -- part groove keys --synth --about "the chords"            # a part the game synthesizes; --hit click for one named hit
  npm run tones -- row <set> <part> <sound> [--n <variant>]                # a row, its first version the recording as made
  npm run tones -- row groove kick conga --n 20,21 --name "conga, low"     # for named hits, a variant per slot; --name is what the page calls the row
  npm run tones -- version <set> <part> <row> --from <id> --voice '.s("balafon_soft").lpf(1300).lpq(.707).release(.1)' --label "a bit felt" --how "<words>" [--hold <ms>]
  npm run tones -- volume <set> <part> <dB>                                # the part's volume in the tune, absolute; prints the old and the new
  npm run tones -- refresh <set>                                           # render the band and every version's line again, stored as FLAC
  npm run tones -- sounds                                                  # the sounds a row can use, as JSON
  npm run tones -- sounds cajon                                            # one sound's recordings by --n number with their file names, or the names and recordings containing the word

A version is made the way `npm run band` makes a voice: the row's notes,
one per slot cycle, each held its hold (`--hold`, the from version's by
default), with the voice (`tones/render.ts` `spriteChart`, rendered by
`tools/band`). A sample in Strudel sounds for its hold and then its
`release` (with none of `clip`, `loop` or `release` it plays to its own
end), so the ring is the voice's: the sheet is rendered with six seconds a
note, each note's window ends where its ring falls 60 dB below its loudest
(`ringMs`), plus a 10 ms fade, and the sheet is cut to the longest of them
(`cutSlots`); a ring still sounding at six seconds is cut there, and the
command says so. In the game each note is its own buffer source, so notes
overlap freely; only the window stops a ring. Each slot is then levelled to
the same slot of the game's sprite in loudness as heard, over the game's
own window from the note's start, within 0.2 phon, so loudness does not
decide and a longer ring does not move the strike; a slot the instrument barely
plays (needing over 20 dB more than its other notes) keeps their gain, with
a warning. Every recording of the tune is rendered through the game's own
engine at the set's commit (`bench/engine.ts`), one sound at a time: the
copy of the commit gets its `client/music.ts` `sixteenth` wrapped so a
render keeps only the parts named in the page global `benchParts`
(`onlyParts`; the bed's own code is unchanged and plays every part when
none is named). A version's stems are its part alone with its sprite in the
voice's place; the band is each part alone with the commit's own sprites.
A version with its own window is rendered by a second copy of the commit
whose `client/band/charts.ts` lets the page global `benchSlots` give a
voice another `slotMs` (`onlySlots`), with the tail lengthened by as much
as that window outgrows the game's; every other render uses a copy with
the charts as they are.
Each such render has the same render with no parts taken from it (the
limiter chain's warm-up offset), and its tail is folded onto its start so
it loops on the bar. Renders repeat to about 1e-8, so a rendered again
recording can differ from the last by one 16-bit step in a few dozen
samples, and the limiter stays idle at bed level (a render where it acts is
refused), so the band's sounds add
back to the engine's own render of the bed to within 16-bit storage (62 to
63.5 dB below the mix on the groove at `a053f16`, at every level): in the
tune is what the game plays, with the same level, pan and room. Stems are
stored as FLAC through `ffmpeg` (lossless: the page decodes them to the
WAV's samples exactly), about an eighth of the WAV. `row` finds the octave
a sound speaks in from a first render. `version` prints its measures on
the part's note beside the version it came from (`tones/measure.ts`:
loudness as heard, rise, the falls of 10 and 20 dB, energy centre, partials
over the fundamental in the strike and over the note, cents, level and
pitch wobble). A write takes the set's lock (`.lock`, a file holding its
owner's token, taken over after a minute without a change, and put back if
a slow waiter took a fresh one), renders before it, picks the next id no
file holds and renames `tones.json` into place, so an interrupted or
repeated command leaves the set readable and loses no version. The command
waits up to 30 s for the lock; a page route waits 1.5 s and answers busy. A
part whose making fails is taken out again, so a retry works, and a stopped
or failed command removes its temporary files and its copy of the commit
under `$TMPDIR`. A set cannot be named `row`, `say` or `current` (the
page's routes), and a set with no `commit` is refused before anything is
staged. A part is read from its voice's chart at the commit: `note("<n
...>")` and its controls for pitches, or `s("<sound:n ...>")` (or one sound
for every slot) and its controls for named hits; a sheet is written the
same way with the row's `control` (`note` or `n`) carrying one value per
slot (`chart.ts`). A hit has no pitch, so `version` prints only the
measures that need none, and a new instrument for it is not tuned to an
octave. A synthesized part's slots are the pitches its line plays over the
set's bars, at the set's tunes and at every intensity from 0 to 1 in steps
of 0.005 (a countdown ramps through all of them; the tension's riser climbs
six pitches above 0.9), across many seeds (`line` in `tones/render.ts`), or
one named hit; its `hold` is its longest note (the longest layer's delay,
attack, decay and sustain) and its window that plus the game's release. A
row of it plays the line through the copied commit's `client/music.ts`,
whose `sixteenth` is wrapped (page global `benchStand`) to replace each of
the part's notes with one layer of the sheet: the slot for its pitch, held
as long as the game holds that note and let go over the game's release, at
its own gain times the version's `lineGain`, with its own pan and room, and
with its own filter where the line moves it (`tone`: the filter changes
from note to note or with the bed's level, as the tension's pulse opens from
600 to 3600 Hz; a fixed filter or a drive belongs to the synthesizer's own
voice and stays behind, as do every layer after the first, such as the
riser's noise swell); the
sheet's voice is added to the charts for that render (`benchVoices`, which
also gives a band voice another window). Each slot of such a sheet is
levelled to the others (the median, over its first second), and
`lineGain` is set so the line's loudness as heard, averaged over the half
bars where the game's line sounds, matches the game's across the tunes; the
command prints what is left per tune and per half bar. `--hold` is refused
there: the music holds each note. The tension set is made by the same
commands on its own bed:

  npm run tones -- new tension --ref a053f16 --bed tension --tunes "calm@0.1 octave@0.5 rising@0.95 full@1"
  npm run tones -- part tension tic --voice brush --about "the brush tap"
  npm run tones -- part tension pulse --synth --about "the pulse"
  npm run tones -- part tension riser --synth --about "the riser"


The page opens on the set last chosen in this browser, else the first. It plays one recording per sound of the tune, for the chosen level,
as looping buffers started on one clock (`client/bench/mixer.ts`): a swap
starts the new buffer at the loop's position and crossfades over 12 ms, and
the old one plays until the new one is decoded, so the music never stops or
loses its place. Each shaped part sounds its current version, except the
part being looked at, which sounds the version picked. A click on any
version picks it and plays it in the tune, starting the tune if it was
stopped. The page fetches the compressed recordings of the whole set ahead,
those sounding and the row being looked at first, and keeps the row and its
neighbours decoded; a picked version is heard about 50 to 60 ms after the
click (a decode at most, then the 40 ms the mixer schedules ahead). On a
cold page every recording of a level is in hand about 4 s after opening at
50 Mbit/s; a click before that waits for its file. Until the swap the card
reads loading; then it is lit and reads preview when it is not what the
tune plays, and the top of its part says what is previewing and that Enter
makes it current. Above the lanes, an index has a line per shaped sound
(what plays in the tune, how many instruments and versions, whether the
shaper is working); only the lane of the sound being shaped is open, below
it, and a line, the open button beside a sound's toggle, or moving with up
and down into another sound opens that one. A lane has a row per
instrument with its versions in a strip, oldest first; the version in the tune is marked in brass, each
row's `current`. Above them, with the transport, is a toggle per sound
of the tune (the shaped parts first): a click or its number key switches
it, shift with either hears it alone, Solo or S hears the part being looked
at alone, and All or A brings every sound back. A sound that does not play
at the chosen level is shown crossed out and cannot be switched. The
toggles are kept in the browser per set (`localStorage`), not in the set.
The shapes on a part's cards share one time axis (its longest window),
with a line at each whole second and, under two seconds, fainter ticks
every 100 ms, so a longer ring reads as a longer shape; each card names how
long its note rings before it is 40 dB down. The panel beside the lanes is
about the picked version: what it is, how long each note is held, rings and
has in the sheet, its note's shape with the seconds named, Make current (which also puts its row in the tune), the
single note (its whole window), a flip with the row's current, then the row's chat and a box whose words
shape the version being heard: selecting a version is enough, and the label
says which one (`Your words shape v2, the one you are hearing`). `POST
/__bench/tone/say` stores them, marks the row pending
and queues the row's agent (one run at a time per set); a pending card
holds the place at the end of the strip until the reply lands, and another
message to that row is refused until then, the draft kept. The agent sets
the sound's volume when his words are about how loud it sits in the tune,
makes one version when they ask for a change in the sound (both when they
ask both); when they only
ask a question (which approach, what a control does), it answers in the chat
and makes none, and the row's conversation carries on from there. Make
current is `POST /__bench/tone/current`. Each message to the agent names
the version he is hearing, the one a new version is made from, and the
board: every sound with its picked instrument (row name and Strudel sound),
that row's version, label and voice chain (cut at 240 characters), its
volume and, on a tune set, whether the game plays that now (`boardOf` in
`tones/set.ts`).

The box at the foot of a lane adds instruments (`POST /__bench/tone/row`).
A sound name from the list, with a variant number if wanted, is added
directly as a row. Anything else is a description ("a thocky kick",
"something that rings longer"): the button reads Find instruments, and the
route starts a finding run of the agent with `tools/qa/tones/shaper-add.md`,
which may run only `npm run tones -- row *` and `npm run tones -- sounds`.
Its prompt names the sound, whether it is pitched (its MIDI range) or named
hits (one `--n` recording per hit), the lane's rows and the board; it picks
two to four sounds that fit, reads the recordings' file names to choose
single hits, and adds each with `row` and a plain `--name`. A row that
cannot be made fails in seconds with the reason (a soundfont with no
recording at the sound's notes, a recording that does not decode) and the
agent goes on to its next choice. While it works the part holds `adding`
(the words, the start, the process) and the lane shows the words, a timer
and a moving bar; when it ends the part holds `added` (its sentence, the
rows it added, and whether it added any) and the lane shows that, ruled in
red when it added none. A direct add clears that note. One finding run
per sound at a time, in line with the set's other runs; it stops after ten
minutes, and a dev server that restarts mid-run stops it and says so in the
lane. The open lane's head carries its sound's volume: minus
and plus step it by 1 dB, To the game's puts it back to 0, and each change
is `POST /__bench/tone/volume`. The page plays each sound of the tune at
its volume by ramping that sound's gain in the mixer, so the tune keeps
playing; the single note ignores it. A sound whose volume is not 0 shows
it on the corner of its toggle and on its line in the index. Hear the
game's mix (G) plays every sound at 0 while it is on, to compare. The
range stops at +6 because the page lifts the bed by `LIFT` (12 dB): at
full, +6 on the loudest sound peaks near -1.6 dBFS, while +12 would clip. Keys: Space plays and stops, `[` and `]` step the level,
1 to 9 switch the sounds (shift for alone), `-` and `=` step the open
lane's volume and 0 resets it, G compares with the game's mix, S and A as above, left and right
step versions, up and down step instruments (each starts the tune with what
it picks), X flips with the row's current, Enter makes current, N plays the single
note, T types, Escape stops or leaves the box. The page asks for the sets
every 2 s while a row is pending and every 10 s otherwise, and at once
when a message is sent, so a volume or version the agent makes shows
within about 2 s; one set by the command by hand shows within 10 s. Hand over gives
the lead each part's pick with its hold, window and sprite, and the chart
that makes its sheet (tempo from the window, a value per slot, the voice and
the levelled gains; for the game's own row, the game's chart), and for a
synthesized part what adopting it takes: a new voice in
`client/band/charts.ts` and `client/music.ts` playing each note as its
slot at the note's gain times the line gain, and a line per sound whose
volume is not 0: the dB and its factor, for that part's gain in the bed's
music, not its voice's chart; the same choices are
each part's `current` and its row's `current` in `tones.json`.

**A tune set** shapes the sounds of a tune instead of a bed's sheets: the
groove is `client/band/groove.strudel`, and each of its sounds is declared
once (`const <sound> = sound((x) => x<voice>, { slots, transpose, even,
level, volume })`) and played by its layers, one per band size, each on its
own orbit. Its `tones.json` has `kind: "tune"`, `name`, `tune` (`groove`),
`from` (the sheet set it was moved from), `why`, `bars`, `loopMs`, `parts`,
`keeping` and `keptSaid`. A part is a sound of the tune: `part`, `sound`
(its name in the tune), `about`, `hits`, `slots`, `note` (the slot heard
alone), `heldMs` (how long the tune holds that note), `volume`, `current`,
`rows` and `kept` (the row, version and volume the game plays). A row has
`key`, `name`, `about`, `sound`, `map` (the declaration's `slots` and
`transpose`), `versions`, `current`, `chat`, `pending` and `session`. A
version has `id`, `label`, `how`, `voice`, `from`, `at`, `files` (each
layer's loop, a FLAC), `note` (the note alone), `stereo` (the layers that
came out stereo), `level` and `even` (the declaration's overall level and
per-slot levels), `shape`, `spanMs`, `ringMs` and `madeIn` (seconds to
make it), and `making` while a move has yet to make it.

`version` on a tune set writes the sound's declaration with the new voice
into a copy of the tune and renders every layer of the sound over the
tune's bars through Strudel (`tools/band`), so whatever Strudel does to a
sound (reverb, echo timed by `delaysync` to the tune's bars, drive, filters,
a `.layer` of several sounds) is in the version as the tune plays it, tails
carried round the loop's seam. It is then levelled note by note against the
loop the game ships, with that sound's volume taken off: each note's heard
power (K-weighted, L²+R² for a stereo layer, the square of a mono one, so a
centred stereo version comes out about 3 dB under a mono loop through the
game's equal-power pan) over its held length, at most a second and up to the
next note. The median gap sets `level` and each slot's own gap sets `even`,
repeated up to three renders until every slot is within 0.5 dB. A voice
with a reverb or an echo is levelled with them off and rendered with them
on, so a tail does not pull the strike down. The note alone is the slot
`note` held for `heldMs`. The command prints the render time, the levelling
gap and spread, how the note rings against the from version, for a voice
with an echo the spacing of its repeats against the beat, and each layer's
seam. Refused: `--hold` (the tune holds each note; `release` rings it
longer), `gain` and `postgain` (levelled; how loud it sits is the volume),
`orbit` (each sound keeps its own room and echo), and a voice that does not
start with `.s(`, `.sound(` or `.layer(`. A volume on a tune set is over the
levelled sound, 0 being the sound as levelled.

  npm run tones -- move groove                        # the sheet set groove into groove-tune; a second run adds only what is missing
  npm run tones -- version groove-tune kick game --from 1 --voice '.s("cajon").release(.05).room(.35).roomsize(1.5)' --label "with a room" --how "<words>"
  npm run tones -- keep groove-tune                   # the set's picks and volumes into the game

`move` copies a sheet set's parts (named as the tune names its sounds),
rows, versions with their labels, `how`, `from` and `at`, chats, picks and
volumes into `<set>-tune`, then makes every version as a sound of the tune,
three at a time, and prints what it compared: sounds, rows, versions,
labels (the old game's row is named "from the old game" and its first
version "the old game's"; a synthesized sound's is its synth written in
Strudel), chat
messages word for word, picks and volumes, and any loss. It reads the sheet
set and never writes it; a run stopped partway leaves versions marked
`making`, which the next run makes. Conversations are not carried: a
session started under the sheet set's instructions goes on refusing what a
tune set allows, so each moved row starts a new one on its next message,
and its chat stays on the page for the shaper to read. Sheet sets that a
tune set was moved from are hidden from the page's index.

The page on a tune set plays the shipped loops of the other sounds and each
sound's sounding version at the four band sizes (quiet, bass, drums,
full; `[` and `]`), through the Room panel shared with the groove page.
A sound plays the version picked in its open lane while it is ready, else
its row's current, else what is kept; G plays what is kept. A version a
move has yet to make shows as being made and cannot be picked. Keep for the
game lists each sound whose pick or volume differs from what is kept, with
Keep and Back to what is kept (`POST /__bench/tone/back`, which puts every
pick and volume back to `kept`). Keep (`POST /__bench/tone/keep`) runs
`node tools/qa/tones.ts keep <set>` with a ten-minute limit and does what
the command does: it writes each changed declaration into the tune, sets a
layer's pan to stereo in `client/band/groove.ts` when the version made it
stereo, renders only the changed sound's loops (`npm run band -- groove
--loops`), measures the groove as `npm run loudness` does, and when the
loudest moment is over its ceiling turns `BEDS.groove.level` in
`client/music.ts` down by that. It says how long the render took, any
turn-down, and any band size left outside its loudness band, which it does
not fix (turning the whole groove up or down to fix one size moves the
other). Its progress (`keeping`, with the process) and its last result
(`keptSaid`) live in the set, because writing `groove.ts` restarts the dev
server and reloads the page; a keep whose process is gone is marked
stopped on the next read. A failed keep puts the tune, `groove.ts`,
`rendered.json`, `music.ts` and the loops back as they were. The agent on a
tune set reads `tools/qa/tones/shaper-tune.md` instead of `shaper.md`.

**A cue set** is a tune set for one sound the game plays once: one per
phrase chart (a chart that plays once, `playsOnce` in `tones/tune.ts`),
named after the chart (`award`, `fanfare`, `phone-up`), and one per group
of synthesized cues with the same recipe, named after the first (`open`
for open and sketch-go). `cues` in the set lists the cues it covers. Each
sound of a phrase is declared once, as in the groove, and every `$:` line
ends in `.apply(<sound>)`; a sound's line keeps the notes, timing and
dynamics, so a version changes only the tone. `cues` makes every set, its
first row per sound the instrument the game plays, and prints, with every
pick kept, how far the page's playback lies from the game's cue (the null
test, `pageMatches`): a sound alone is the chart with the other sounds'
lines muted (`_$:`). A version's `files` holds one stem, the sound alone
over the phrase, its `note`; `lengthMs` is the stem's length: the chart's
written length for the game's own sound, otherwise up to where it falls
under -40 dBFS, at most 3 s past the end. Notes are levelled against the
kept sound rendered alone (cached in `cache/tones/refs/`).

  npm run tones -- cues                               # a set for every cue; a second run makes or adds only what is missing
  npm run tones -- cues award open                    # just these

The cue's oscillator and noise layers are **the synth lane**, part
`synth` (so a chart sound may not take that name). Its first row is the
game's synth (`kind: 'synth'`), and each of its versions is a list of
layers (`layers`) as `client/synth.ts` plays them; v1 is the game's.
`version <set> synth synth --layers '<JSON>'` checks each layer against
the layer type and its ranges (`checkLayers` in `tones/synth.ts`, the
fields listed once in `FIELDS`), levels the version to its parent's
loudness by turning every gain alike, and prints both versions' length,
fall, brightness and loudness. An instrument row on the synth lane plays
the sound's notes, read from the game's layers (`playedOf`, `linesOf`): a
steady-pitch layer is a note at its pitch, start and length, a partial
above a note that starts with it belongs to that note, and a sound with no
steady pitch is hits at its onsets. It renders from its own chart,
`client/band/<set>-synth.strudel`, so it starts at its first note however
the band chart is timed. The cues sketch-got, sketch-right and sketch-all
are tuned to each guesser's place from their layers (`client/sketch.ts`),
so their synth lane takes no instrument and a version that breaks that
tuning is refused (`drivenErrors`). A cue whose cues play different synth
layers (time-up and sketch-timeup) has no synth lane; the page plays its
layers as the game does.

Every cue set has **the whole cue's volume** (`volume` on the set, dB from
-12 to +6), set with `volume <set> cue <dB>`. The page plays the cue at
it, and a keep writes it as the cue's `trim` against its loudness tier in
`tools/qa/bench/rules.json`, which `npm run loudness` reads; the resulting
trim stays from -12 to +6 dB.

The page on a cue set plays the cue once through the game's cue engine
(`client/sound.ts`): the recipe from `client/cues.ts` with its band layer
split into one layer per sound's stem and its synth layers replaced by the
synth lane's pick (`cueRecipe`, `stemsHeard` and `synthHeard` in
`tones/cue.ts`), each stem held at least to the cue's length, every layer
left out when its sound is switched off. `[` and `]` switch between the
cue groups of the set; a phone cue plays at the phone's level. The head
says how long the cue runs and how far a version rings past its end. Keep
for the game on a cue set (`keepCue`) writes the changed declarations into
the chart, sets the chart's `tail` in `client/band/charts.ts` to where the
kept versions stop ringing, from the set's own `tail` up to 3 s past it,
and renders the chart (`node tools/band/band.ts <chart>`). A synth version
picked goes into `client/cues.ts` for every cue of the set. An instrument
picked on the synth lane writes its chart, the chart's entry in
`charts.ts` (mono for a cue heard only on phones), its WAV, records,
credits and pins, and a file layer in each cue in place of the synth
layers; picking the synth row again removes them. The keep then moves each
whole cue back to the loudness it had before the keep, plus the whole
cue's volume. The game's gains carry the factor of earlier keeps' level
moves, and a keep carries it on between rows of one kind, so keeping an
instrument and then the synth again puts every gain back as it was. A
failed keep puts the charts, their WAVs, `charts.ts`, `cues.ts`,
`rendered.json`, the credits, the pins and the trims back as they were.
The agent on a cue set reads `shaper-tune.md` and then `shaper-cue.md`,
and on the synth row `shaper-synth.md`.

The page's sound picker is an index of every sound in the game
(`client/bench/heard.ts`, `sounds.tsx`), grouped as beds, board, phone,
sketch and poker, each line saying when the game plays it; cues with the
same recipe share a line. Each line plays the sound as the game does, marks
a set whose picks or volumes the game does not play (not kept) or whose
agent is working, and opens its set with Shape; a cue with no set says so.

**The agent is started from the LAN**: anyone who can reach the dev server
can start it. It is the `claude` CLI (`TONES_AGENT`, else `claude` on
`PATH`, else `~/.local/bin/claude`), without a shell, as
`claude -p <prompt> --model opus --effort medium --output-format json
--session-id|--resume <row's session> --tools Read,Grep,Glob,Bash
--allowedTools "Bash(npm run tones -- version *)" "Bash(npm run tones -- volume *)" --permission-prompts none
--setting-sources project --strict-mcp-config --append-system-prompt
<tools/qa/tones/shaper.md>` (`shaper-tune.md` on a tune set, with `shaper-cue.md` after it on a cue set, and `shaper-synth.md` on a synth row), in the repo, stopped by its process group
after five minutes. It reads only inside the repo and runs only those two
commands; anything else would need a prompt and is refused. The finding run
is the same command with a new session each time, `--allowedTools "Bash(npm
run tones -- row *)" "Bash(npm run tones -- sounds)" "Bash(npm run tones --
sounds *)"` and `shaper-add.md`, stopped after ten minutes. Names match
`[a-z0-9][a-z0-9-]*`, his text is at most 2000 characters and travels as
one argument, a body is at most 8192 bytes, and a post is taken only as
JSON from the page's own origin (`tones/set.ts`). Every route this config
adds (the tone shaper's, the bench's, and the animation and sound saves)
first checks the request's Host: localhost, an IP address, this machine's
name (`os.hostname()`) or a host Vite is told to allow
(`__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`, `server.allowedHosts`); anything
else gets 403 (`tools/devroutes.ts`). Vite runs these routes before its
own host check, so without this a site that points its own name at this
machine could post as the page and read the replies. A route that throws
answers 500 with a sentence and the server stays up. A command
substitution, a second command chained onto the allowed one, an output
redirection to a file, and any read outside the repo are refused by the
CLI; a pipe into a read-only command (`grep`, `tail`) and two allowed
commands chained are run. Its reply, or a sentence saying it failed or timed out, lands in the
row's chat, crediting every version the run made; a resumed conversation
that ends without a reply is forgotten, so the next message starts a new
one. A run's process group is kept in the row's `pending`; a dev server
that restarts keeps its runs (they live on the process, not the module),
and a new server that finds a pending row it does not own stops that group
first and says the message was lost only once the group is gone. The last
run's JSON is kept in `cache/tones/<set>/agent.<part>.<row>.json`.

Limits:

- Renders repeat to about 1e-7: Chromium does not fix the order it sums a
  node's inputs in. Metrics agree to the digits printed; a 16-bit WAV can
  differ by one step on some samples.
- The limiter's meter reads a false reduction for the first two seconds of a
  context, so `mixer.limiterDb` covers a scene from 2.5 s on and a single cue
  has none; a cue near the limiter shows in `truePeakDb`.
- The pitch tracker follows the strongest partial. On a chord, a detuned
  pair, a filtered saw or a fast drop it can name a harmonic or a passing
  pitch, so a key or contour finding on such a cue is a lead to check in the
  picture. Glides are judged by where they start. On band audio the line
  rules (call, answer, motif, link, register) are skipped, so a band cue's
  call and answer are not tested; the tune sheet shows its written notes. A
  recording's pitch against its chart is read per slot by `look` on a voice,
  and not yet per note of a phrase. `clash` reads a band member as it reads
  any other, by its strongest partial, not by the notes its chart writes.
- Roughness needs a steady stretch: a note much shorter than its 340 ms
  window spreads into side lobes that can read as partners a few hertz away,
  and partners under 8 Hz apart (a slow wobble, not a buzz) count as one. A
  chord of saws reads its harmonics' seconds as rough, as the curve says
  they are. `clash` follows each member's strongest partial, so a bed's inner
  voices are not judged, and a clash between a cue's harmonic and another's
  note is not one.
- `impliedDb` needs a steady low note; a fast pitch drop reads as having no
  harmonics.
- `phon` assumes one playback level for every device: a phone at arm's
  length and a television across the room both play a full-scale 1 kHz sine
  at 84 dB SPL. On take 10-master, ten decibels either way moves a cue's
  distance from its tier's median by 0.4 phon at the median and 1.7 at most,
  and no cue more than two places in its tier's order.
- `clash` follows each member's strongest partial: a bell that rings on under
  a louder later note reads only as long as it stays the strongest, so its
  clash with another member's note can go unseen.
- A member at a `rate` is its WAV resampled. The engine scales a recipe's
  times and pitches together, so this matches except a send's tail, which
  runs that much faster.
- The speaker models are highpass filters, not measurements of a phone or a
  television.
- Reference packs are normalized near full scale, so calibration is not
  evidence about a tier's level; tier levels stay the loudness standard's.
- The level smoother reads a fall faster than about 87 dB per 100 ms as 87,
  and shows a hard onset as a rise over the 20 ms before it. A tick's shape
  figures sit near that floor: its `to20Ms` reads about 25 ms however short
  it is.
- Band levels carry the blur of their windows, as the picture's strips do: a
  low band's `peakMs` and `downMs` are good to about 40 ms under 110 Hz and
  20 ms under 250 Hz, so a sound of 50 ms reads as layers ending in turn.
- Shape figures are read against the strike's peak, so a held body under a
  head shows in `shape.body`, not in `decay` or `cliff`. Its `cliffDb` does
  not tell a gate from a fast decay: reference impacts read a median of 16.
- `reanalyse` measures 16-bit WAVs. A figure that reads a sound's quietest
  part, such as the `burstDb` of a 30 ms tick, can differ from the render's.
- `harsh` reads the strongest third-octave between 2 and 5 kHz against its
  neighbours, so a bell whose own note lies there reads harsh, as
  `phone-award`'s C7 does.
- A bar struck again while it still rings can read as one event:
  `poker-level`'s second G is heard as a strike, a rise between 2 and 6 kHz,
  yet its events are one, so `notes` and `gesture` do not see it.
  No rule checks that each note a band chart writes is heard as its own
  strike; `on-beat` reads when each note arrives, not that it stands out of
  what rings before it.
- `loudness.phon`, and the `twin` rule that weighs a mirrored pair by it,
  describe a quiet room: no room noise and no music under the cue.
- Overlap rows carry no roughness reading: two members that beat against
  each other are not judged for it.

## tools/qa/groove.ts

The groove the game plays: `client/band/groove.strudel`, written from the
sequencer that played it before it was a tune (`client/music.ts` `bar()` at a
tone set's commit, at the seed that sequencer's engine really played, the
first draw of `Math.random` seeded with 1: `BED_SEED` in `tones/render.ts`),
16 bars, with the picks and volumes of a tone set. One cycle is one bar
(`setcpm(90 / 4)`). Each sound is a set of named layers by band size: the four
sizes are the room's intensity under 0.2 (`quiet`), from 0.2 (`bass`), from
0.5 (`drums`) and from 0.8 (`full`). Where the notes of a smaller size are
all in the next one, what a bigger size adds is its own layer; where they are
not (the melody), each distinct set is a layer for the sizes that play it.
The steps that repeat every bar are a layer of their own (`_beat`), one bar
long. Lengths are `.duration(ms(n))`, never `clip` (below 1, Strudel applies
`clip` twice to a synth's length); the swing is `.swingBy(0.2, 8)` and a
recorded hit the sequencer started early keeps that with `.early(ms(n))`,
after the swing. A recorded sound uses its pick's voice, with each pitch's
level from what the sheet's levelling applied (the version's `gains`, or the
sheet rendered again the tone shaper's way and divided out); a synthesized
one the sequencer's recipe control for control: a layer's level in `gain`, its
drive as `distort("<ln(drive / 0.3)>:1:soft")`, each note's level after the
drive in `postgain`, a glide as a pitch envelope, and each curved fall as a
straight one of the same energy. The tune carries no reverb: the game adds a
room to each layer at the amount `client/band/groove.ts` gives (`send`). With
`ROOM` `game` that is its own room or hall, tapped before the pan, a panned
mono layer's tap scaled by 1/√2 to match the sequencer's send from its
centred note (`gameTap`); with `ROOM` `tune` it is the tune's room
(`room.wav`), tapped after the pan as Strudel feeds its reverb.

  npm run groove -- tune --set <tone set folder>     # write groove.strudel and groove.ts from the sequencer and the set's picks
  npm run groove -- check --set <tone set folder>    # its notes against bar() at every size, then each sound's tone against the old game's
  npm run groove -- check --set <folder> --use melody_full=<file.flac>   # the tone check with another file for a layer
  npm run groove -- render --set <tone set folder>   # the old game's sounds and each layer as the game plays it, into .qa/sound/groove/
  npm run band -- groove                             # the shipped loops, from the tune as it stands

`check` needs the renders (the tune's levels come from them) and says so when
they are missing. Its notes part compares every event of the tune with the
sequencer's at each size: onset to 0.5 ms, pitch or hit, length, level and
pan. Its tone part compares each sound at each size, the sum of its layers
there, with the old game's sound there, with the set's volume on the old
game's: each note's level over its first 60 ms (or up to the next note), and
each third-octave band within 35 dB of the old game's loudest over the whole
loop. A sound is `same` when every note is within 1 dB and every band within
2 dB, and `OFF` otherwise; the command exits non-zero when any is off. A band
gap on a sound made of short noise bursts (the click) is partly chance.

`render` renders, once, each sound of the old game over the same 16 bars at
the four sizes through that commit's engine with the set's picks in place, 6
ms earlier than it comes out (`LIMITER_MS`, the look-ahead of the game's
limiter), then each layer alone through the band renderer and through the
game's player as `played` in `groove.ts` copies it (pan, send, room), and
levels each sound by its median note gap at the full size to within 0.1 dB
(`levels.json`). It rewrites the tune and `groove.ts` with those levels and
writes `tune.json` for the page. The shipped loops come from `npm run band --
groove` after it; the game plays them at `BEDS.groove.level` in
`client/music.ts`, the one level that holds the groove at its `BED_LEVELS` in
`tools/loudness.ts`. Delete `.qa/sound/groove/` to render the old game's
sounds again.

**The groove page** (`client/groove.html`, the dev server) plays the two side
by side, One Strudel tune from the shipped dry loops through the room chosen in
its Room panel: the game's room, or the tune's room with its five dials (how
long it rings, how slowly it swells, brightness, brightness at the end,
amount). Each turn asks the dev server for the impulse (`POST
/__bench/groove-room/hear`, rendered by a warm Strudel page in a few hundred
milliseconds) and swaps it under every sound while the tune plays; Keep
(`POST /__bench/groove-room/keep`) writes `tuneRoom` in `shared.strudel` and
`ROOM` in `client/band/groove.ts` and renders `room.wav`, and `GET
/__bench/groove-room` reads what is kept. Recordings in `.qa/sound/groove/`
from an older version of the page are named stale with the command that makes
them again. Its transport: Play (Space), the band size (`[` `]`), The game, live or One Strudel
tune (X, which keeps the loop's position), a toggle per sound (1 to 7, shift
for alone, A for all), Escape to stop. Each sound's line says "matches the
game's" only when its tone check passed at the full size, and otherwise where
it differs. It reads `/__bench/groove/<file>`, which serves only `tune.json`
and the FLACs. The mixer it shares with the tone shaper starts a gain change
no earlier than the end of a sound's fade-in, so a toggle right after a switch
holds.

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

