---
name: strudel-composing
description: Composes and re-voices party-buzzer's band audio in Strudel: the charts in client/band behind its brass cues, bells, chimes and bed instruments. Use when writing or changing a chart, a band voice, or music rendered from Strudel.
---

# Composing for the band in Strudel

You cannot hear what you write, and what you remember of Strudel is often
wrong: a guessed function fails the render, or renders something else.

## Read first

- [references/strudel.md](references/strudel.md), in full, before writing a
  chart. It holds the pattern language, every sound and control, tested
  stage-band idioms, and in "This game's band" who plays what here, what was
  tried and left out, and how a part or a cue becomes a chart.
- A name that is not in the reference: read its source before using it. The
  reference's last section says which file; the packages are installed under
  `node_modules/@strudel/` and `node_modules/superdough/`. Never use a
  function, a control or a default from memory.
- `tools/README.md`, sections "tools/band" (charts, the chart table, what a
  render refuses and warns of, where the renderer differs from strudel.cc),
  "tools/qa/sound.ts" and "tools/qa/bench.ts" (each command below, and what
  each metric and rule means).
- `.agents/skills/adversarial-qa/references/rulings.md`: the owner's calls.
  Beats and melodies stay. Brass plays the big multi-note moments. Both beds
  keep the character of their minimal synthesized versions: a part of a bed
  moves to a recorded instrument only where the instrument's own envelope
  matches the part's. The short chimes are synthesized: a chime is a click
  and a buttery tone, and not every sound needs an instrument. An instrument
  replaces a synthesized sound only where the owner has heard both and
  approved it. The
  synthesizer also keeps ticks and foley driven by the game, whooshes, and
  the subs, thuds, clicks and instant transients under a band hit.

## Questions for every chart

Each has one command. Scratch charts go in `cache/`, as plain `.strudel`
files that also paste into strudel.cc.

1. **What plays now?** `node tools/qa/sound.ts <cue> --notes` prints the
   recipe as notes (pitch, onset and length in milliseconds, envelope) and
   its steady tones as a chart skeleton that keeps the timing.
   `node tools/qa/sound.ts bed:<bed>@<intensity> --notes` prints each part,
   what plays it, its pitches and its longest note. The chart keeps them.
2. **Who plays it?** Arrange for a section: a lead, the harmony under it, a
   bass, percussion. Keep each instrument inside its range, and ask whether a
   player could play that line at that speed. To choose between instruments,
   write one chart per candidate and run them together:
   `npm run bench -- look cache/try/*.strudel --as <chart>` reads and judges
   each as that entry of `client/band/charts.ts`, one row each (a row per
   slot for a voice), and keeps the WAVs.
3. **How is each note articulated?** Marcato, staccato, legato, a swell or a
   fall are the envelope and `clip`, not the notes.
4. **What do the numbers say?** `npm run bench -- look <chart.strudel>`
   renders a chart and writes nothing into the game. A phrase gets its
   metrics and verdict (`--brief` for one row); a voice gets a row per slot:
   peak, level, bands, and its pitch in cents off the slot's. A band sound is
   judged on how it is played and where it sits, not on how much it sounds
   like an instrument: `beat` is how long its notes take from where the chart
   writes them to their level (the full `look` lists each note's, and a
   voice's rows each slot's), `behind` how far a note trails the
   synthesized head it starts with, `cut` its level where its gate closes or
   its file ends, `repeat` how many strikes in a row are one recording
   replayed; then level as heard, pitch, the mix and the speakers.
   `npm run bench -- trace <chart.strudel> --step 10` is its level over time.
5. **Does it sit in the game?** Render with `npm run band` and read its
   `WARN` lines. A cue: `npm run band -- --wire <cue> --drop <layers>` puts
   the WAV in the recipe in place of the layers it stands for; add the
   layer's delay and sends to its line in `client/cues.ts` (wiring again
   after a render keeps them), then `npm run loudness -- --apply --band <cue>`
   puts the cue on its tier by the band layer alone. A bed: set the voice in
   `client/music.ts`, then `node tools/qa/sound.ts bed:<bed> --parts` gives
   each player's level and loudness as heard, and the voices sounding at once.

## Order of work

1. A new or re-voiced sound stops at a clean first version, arranged as a
   stage band would play it, never to pass a rule.
2. Take a bench take: `npm run bench -- take <slug> --why "<rationale>"`
   (`--only <word>` for the sounds you changed). It writes the take's tune
   sheet as its last step.
3. The owner reviews its tempo and tune on the tune sheet,
   `http://k16:5173/tunes.html`, linked from the audition page. Report the
   take and stop.
4. Only after the owner's verdict does a critic (the `adversarial-qa`
   skill's) or a tuning round start; read
   `npm run bench -- card latest --only <word>` against the take before it.

## Facts that are easy to miss

- `npm test` runs every example in the reference on the pinned packages, and
  `node tools/band/reference.ts` runs only that check and prints each failing
  example with its line. An example you add to the reference must pass it.
- Name `n` on every `gm_` sound: the default variant differs by instrument.
- Mallets sound an octave above the written note: `gm_glockenspiel` and the
  VCSL `vibraphone` and `handchimes`. Several mallet soundfonts loop and hold
  a flat level; reference §11 says which, and how a looping bell is made to
  ring. On a note-keyed bank, `speed` multiplies the pitch `note` asks for.
- Charts are rendered dry. Room and hall come from the recipe's sends, so the
  band sits in the same space as the synthesized cues.
- A recording plays as recorded. A file layer is a flat gate: `level: 1`, a
  `sustain` as long as the audio, a `release`, no `decay`, and an `attack` of
  a few milliseconds at most; an envelope written for an oscillator makes a
  sample late or cuts it. The layer's end sets the cue's length. A sample the
  chart cut short cannot be brought back by the layer.
- A bed can only play a pitch that has a slot in its voice's entry in
  `client/band/charts.ts`.
- A cue is band audio when a layer plays a file from
  `client/public/sounds/band/`, under any role. Rules marked `"band": false`
  in `tools/qa/bench/rules.json` skip it, and those marked `"band": true`
  judge only it. The melody rules (`rises`, `falls`, the family's call,
  answer and motif) skip band audio, because the line tracker follows a
  recording's strongest partial: arrange for the ear, not for the tracker.
- Pitch a slot by its `pitch` reading in `look`, a slot at a time; on a chord
  the players' partials mix.
- `look` judges a chart by the rules of the cue it is named for, and a chart
  is only that cue's band layer: its level, weight and sub findings belong
  to the recipe. Read them on `look cue:<name>`.
- A tuning `WARN` is a slot more than 15 cents off its pitch. Try the
  instrument's other variants (`n`) before keeping it.
- A cue that passes its own peak rule can still push a scene's limiter. Read
  the scenes it plays in: `npm run bench -- card latest --only scene`.
- A rule with a `when` gate is skipped when the gating metric is null, so a
  cue with no tracked notes is not judged by it.
