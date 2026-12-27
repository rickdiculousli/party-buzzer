# Rulings

Settled design decisions for party-buzzer. A critic may note a trade-off of a
ruling, but may not report it as a defect or propose undoing it. Add new
settled calls here as concise present-tense rules.

## Sound

- **Cards landing on felt make no sound.** Neither do cards coming down after
  turning over. Only travel through air is heard.
- **A card in flight is one low, soft whoosh**: a lowpassed swell with no hiss
  layer and no held level. Bright bands or a steady noise floor read as TV
  static on TV and phone speakers. Length follows the card's actual flight, and
  level stays on the `air` tier rather than being brightened or boosted for
  phone speakers.
- **Peeking makes no sound while the card bends.** Letting go makes one low,
  dull, barely audible puft at its own ear-tuned level.
- **No "your turn" sound on the phone.** Turn chimes fatigue the room; only the
  shot clock's last ticks sound.
- **Loudness follows the tiers in `client/audio/spec.ts`**, set for the board
  as perceived loudness (Zwicker phon); phones play everything 6 dB lower
  (`PHONE_GAIN`).
- **A payoff is not multiples louder than the steps before it.** `npm test`
  holds every cue to its tier (or `ownPhon`) and every named moment to
  `MOMENT_RULES.spread` in `tools/audio/dsp.ts`, with no exemptions.
- **Levels aim for a band, not one point.** Not all sounds normalize together
  (a card whoosh stays quieter than foreground cues). Fix level gaps a listener
  would notice rather than chasing sub-phon differences.
- **Zero runtime audio dependencies; procedural countdown bed and looped groove
  bed.** The groove plays from stems as one tune, the countdown bed is
  synthesized procedurally, every cue stays below full scale, and the buzz-in
  (`leader`) is the hero cue.
- **Synthesized bells, dings, gongs, and ticks stay synthesized by default.**
  Replace a synthesized sound with a recorded instrument only after A/B
  audition approval.
- **Big multi-note moments use recorded brass.** Fanfare, podium steps, buzz-in
  stab (`leader`), all-in, Sketch round end, phone wrong answer, and poker bust
  use brass recordings rather than raw oscillators (which read as chiptune);
  quiz `penalty` uses distorted trombones.
- **One payoff per reveal.** `award` plays only when a player's answer is
  judged right. Formats whose own cue lands the answer get no second flourish.
- **Points and rank changes stay quiet regardless of how many rows move.**
  Prevent overlapping pours or flaps from stacking louder than one beat.
- **The buzz-in (`leader`) is exclusive to buzzes.** Scoreboard leader calls
  land warm rather than reusing the sudden buzz-in stab.
- **No dead air and no monotone runs inside a moment.** Sequences carry through
  their gaps and move harmonically instead of repeating one pitch.
- **Judge a reveal from the sound before it to the sound after it, never in
  isolation.** Keep arrangements sparse so each eliminated choice or step reads
  as its own beat with space after it and matches the energy leaving the
  countdown.
- **The right answer lands on the home note (C).** Home arrives on the frame
  the correct answer appears; winner flair follows as an encore.
- **A round nobody won still concludes at home.** After the answer holds its
  beat, the sad phrase falls and resolves back onto C so the round feels
  finished. Never rush the last step before the answer.
- **Points pour beans, heavier for a bigger gain.** Communicate gain size with
  weight (`light` / standard / `heavy`) rather than longer or denser pours.
- **Sounds must match on-screen motion.** Continuous visual changes without
  discrete impacts (such as a sharpening picture reveal) stay silent rather
  than adding synthetic clunks.
- **New kit assets are layered in the Python studio (`tools/foley/`), not
  sequenced externally.**
- **Both beds keep a restrained, minimal character.** The groove keeps a
  flute-like melody without vibrato, staccato shaker beats, and bassy beat
  heads. The countdown keeps a cerebral, pondering pulse with on-tempo brush
  noise and no drums.
- **Move a bed part to a recorded instrument only when its natural envelope
  matches the part.** Keep the part's notes, rhythm, and level; leave unmatched
  parts synthesized.
- **Short chimes stay digital tones** (front click, warm body): join, buzzers
  open, and phone open stay synthesized; award bells, phone buzz-in chime, and
  poker level bell use recorded instruments; poker wins keep their build-up
  clicks.
- **`time-up` reads as "out of time", not a bright ding.**
- **Do not judge recorded instruments by synth-likeness heuristics.** Judge
  recorded assets by pitch, beat, arrangement, clean tails, perceived loudness,
  masking, mono fold-down, and speaker translation.
- **Build-ups never grate.** Keep sustained rumbles and risers well under their
  payoff and free of harsh upper-mid noise.
- **Countdown build-ups move in continuous waves.** Swell into each count and
  dip to an audible floor between counts rather than cutting to silence;
  Landslide uses real stone recordings.
- **Tune overlapping sounds in the scene, not only alone.** Resolve what can
  coincide in the schedule before mixing.
- **Finale brass is reserved for the finale.** Mid-night minigame wins use
  their own smaller cues, never `podium` or `fanfare`.
- **In a contest, unclaimed items are not failures.** `WON_BY` in
  `shared/protocol.ts` (`race`, `test`, `contest`) governs which ending sounds
  are legal; leftover contest items move quietly without a loss cue.
- **Not said yet's ending is settled.** Unsaid tiles rattle over without pitch
  (three or fewer in silence), then home and a short climb land on the top
  namer.
- **Pin it holds silence while the map holds and zooms.** Leave the ~3 s
  dramatic silence before the true spot lands unfilled and uncut.
- **Deliberate silence is part of the model, never an exception list.** Tag
  dramatic silences in the reveal's `holds` and ear-tuned assets with
  `{ ownPhon }` rather than exempting failures.

## Look and motion

- **The design guide (`docs/design.md`) is the source of truth.** Report
  code-vs-guide disagreements rather than picking a side silently.
- **The quiz is the style reference.** Bow and Tank are unstyled prototypes.
- **Minigames keep their own structure.** Align components and theming with the
  house system, not the quiz layout.
- **Poker is a physical table under one centre lamp**: cards are thrown and
  pushed with friction, land loose and are tapped square, folds lie a beat then
  pop away, and there is no discard pile. Realism serves table readability, not
  simulation for its own sake.
- **Verify motion by pure maths and seeded simulation**, not repeated live
  runs. Filmstrips are critic evidence, not unit tests.
- **Final tactile feel on real phones stays a manual hardware check.** Live
  playtest personas catch behavioral and control defects; physical thumb feel
  and haptics require real devices.
- **Never lock out phone touch or hide the player's cursor after an action.**
  Keep sight and touch capture responsive immediately across reloads or
  cooldowns; pace firing with continuous mechanics (charge ramp, soft nock,
  weak uncharged shot) instead of hard input lockouts.
- **Hold means charge; re-aiming while holding never resets charge.** Keep
  charge progressing smoothly as long as the finger stays down.
- **A minigame's ending belongs to its own world, not the quiz verdict grammar.**
  Once Landslide's sweep starts, omit quiz question chrome, stamps, confetti,
  gold wash, headlines, and `award`.
