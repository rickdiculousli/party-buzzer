---
name: strudel-composing
description: Composes and re-voices party-buzzer's band audio in Strudel: the charts in client/band behind brass cues and bed instruments. Use when writing or changing a chart, a brass or band voice, or music rendered from Strudel.
---

# Composing for the band in Strudel

You cannot hear what you write, and what you remember of Strudel is often
wrong: a guessed function fails the render, or renders something else.

## Read first

- [references/strudel.md](references/strudel.md), in full, before writing a
  chart. It holds the pattern language, every sound and control, and tested
  stage-band idioms.
- A name that is not in the reference: read its source before using it. The
  reference's last section says which file; the packages are installed under
  `node_modules/@strudel/` and `node_modules/superdough/`. Never use a
  function, a control or a default from memory.
- `tools/README.md`, sections "tools/band" (charts, the chart table, what a
  render refuses, where the renderer differs from strudel.cc) and
  "tools/qa/bench.ts" (what each metric and rule means).
- `.agents/skills/adversarial-qa/references/rulings.md`: the owner's calls.
  Beats and melodies stay; bells, dings, gongs and ticks stay synthesized.

## Questions for every chart

1. **What plays now?** Read the cue's recipe in `client/cues.ts` or the bed's
   part in `client/music.ts` and write down its pitches, onsets in
   milliseconds and lengths. The chart keeps them.
2. **Who plays it?** Arrange for a section: a lead, the harmony under it, a
   bass, percussion. Keep each instrument inside its range, and ask whether a
   player could play that line at that speed.
3. **How is each note articulated?** Marcato, staccato, legato, a swell or a
   fall are the envelope and `clip`, not the notes.
4. **What do the numbers say?** `npm run bench -- look strudel:<chart>` renders
   a chart and prints its metrics without touching the game. Check that the
   onsets land where you wrote them, that `voicing.speakMs` reads like a blown
   note, and where the level and the bands sit.
5. **Does it sit in the game?** Render with `npm run band`, set the file layer
   in the recipe or the bed voice, level it with `npm run loudness`, then
   judge a bench take against the take before it.

Run the `adversarial-qa` skill's sound critic before calling a chart done.

## Facts that are easy to miss

- `npm test` runs every example in the reference on the pinned packages, and
  `node tools/band/reference.ts` runs only that check and prints each failing
  example with its line. An example you add to the reference must pass it.

- Name `n` on every `gm_` sound: the default variant differs by instrument.
- Charts are rendered dry. Room and hall come from the recipe's sends, so the
  band sits in the same space as the synthesized cues.
- A file layer wants a flat gate: `level: 1`, a `sustain` as long as the
  audio, a `release`, and no `decay`. The layer's end sets the cue's length.
- A bed can only play a pitch that has a slot in its voice's entry in
  `client/band/charts.ts`.
- A sampled low instrument reads far quieter on the loudness meter than its
  peak suggests. Level it by the meter.
- `look strudel:` pins the instruments of a scratch chart into
  `tools/band/instruments.json`. Keep only the pins a committed chart uses.
- In `tools/qa/bench/rules.json`, the `brass` voice judges a cue's notes as
  blown brass. A cue whose lead becomes percussion drops that voice.
