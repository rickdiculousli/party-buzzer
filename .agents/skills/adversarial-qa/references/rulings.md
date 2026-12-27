# Rulings

Decisions Rick has made. A critic may point out a cost of one, but may not
report it as a defect or propose undoing it. When Rick makes a new call during
a review, add it here, dated, with the reason he gave.

## Sound

- **Cards landing on felt make no sound.** Nor do they when they come down
  after turning over. Only their travel through air is heard. (2026-10-01)
- **A card in flight is one low, soft whoosh**: a lowpassed swell with no
  hiss layer and no held level. A bright band or a steady noise floor reads as
  TV static on TV and phone speakers. Its length follows the card's actual
  flight. Its level is the air tier, which is set where he tuned it; it is not
  made brighter or louder so that a phone plays it. (2026-10-01)
- **Peeking makes no sound while the card bends.** Letting go makes one low,
  dull, barely audible puft. It keeps its own level, because it was tuned by
  ear. (2026-10-01)
- **No "your turn" sound on the phone.** It was annoying. The shot clock's last
  ticks stay. (2026-10-01)
- **Loudness follows the tiers in `client/audio/spec.ts`**, set for the board
  as a listener hears it (phon); the phone plays everything 6 dB down
  (`PHONE_GAIN`). (2026-10-01)
- **A payoff is not multiples louder than the steps before it.** He heard the
  right-answer ding as "multiples of times louder" than the wrong choices
  fading out. `npm test` holds every cue to its tier and every named moment to
  `MOMENT_RULES.spread` in `tools/audio/dsp.ts`. No sound is exempt because it
  was there first. (2026-12-25)
- **Levels aim for a band, not a point.** Not all sounds normalize together:
  a card's whoosh is expected to be quieter than the rest. Slight differences
  between cues are not a problem; fix the ones a listener would notice.
  (2026-11-29)
- **The sound engine has no runtime dependency; the countdown is a
  procedural bed and the groove is one tune the board plays from
  loops.** Rick asked for a zero-dependency sound and music engine, and chose
  the groove as one tune after hearing it beside the sequenced one: "switch,
  it sounds the same." Every cue sits on a tier and nothing peaks over full
  scale; the buzz-in (`leader`) is the hero cue. (2026-12-02)
- **He likes how the bells, dings, gongs and ticks sound.** Not every sound
  needs an instrument. An instrument replaces a synthesized sound only where
  he has heard both and approved the instrument. (2026-11-29)
- **The big multi-note moments are played by brass.** He heard and approved
  the fanfare, the podium steps, the buzz-in's stab (`leader`), the all-in,
  the sketch round's end, the phone's wrong answer and the poker bust. A raw
  oscillator tone there reads as chiptune and distracts from the
  stage-and-light look. The quiz's wrong answer (`penalty`) is a few
  distorted trombones. (2026-11-29)
- **One payoff per reveal.** `award` plays only when a person's answer is
  judged right. A format whose own sound already lands the answer gets no
  second flourish behind it. (2026-12-25)
- **Points and place changes stay quiet however many rows move.** Overlapping
  flaps had stacked far above one flap. (2026-12-25)
- **The buzz-in (`leader`) is only for a buzz.** As the scores screen's new
  leader it was "too jarring, too sudden". A result lands warm. (2026-12-26)
- **No dead air and no monotone run inside a moment.** A sequence carries
  through its gaps and its harmony moves; the same note stepping up is boring.
  (2026-12-26)
- **A reveal is judged from the sound before it to the sound after it, never
  alone.** A full band over Multiple choice was "too many instruments jammed
  in": it jumped in energy out of a quiet countdown, and he could no longer
  feel each wrong answer going away. Few instruments, and each thing removed
  is its own beat with space after it. (2026-12-26)
- **The right answer lands on the home note.** Holding the harmony open until
  the winners' names left the answer feeling unfinished. Home arrives the
  moment the correct answer is shown; any flair comes after it, as an encore.
  (2026-12-26)
- **A round nobody won still ends at home.** Falling away to another key after
  the answer had landed sounded like "oh, wait, it's not concluded". The sad
  part is a conclusion too, and it waits until the answer has had its own
  beat. The answer is not rushed: each last tile or card gets its own beat
  before it. (2026-12-26)
- **Points pour beans, heavier for a bigger gain.** He chose weight over
  longer or denser pours. (2026-12-26)
- **A sound must match what the picture is doing.** A clunk per points drop
  over a picture that sharpens the whole time read as wrong; it stays silent.
  (2026-12-25)
- **New sounds are layered in the studio, not sequenced.** He retired Strudel
  once recordings layered with sampled instruments had passed it.
  (2026-12-25)
- **Both beds keep the character of the minimal synthesized ones.** He heard
  them arranged for a band and chose the synthesizer's version. The groove
  keeps its flute-like melody with no vibrato, its staccato shaker beats and
  its bassy beat heads. The countdown is a pondering, cerebral tension with
  its on-tempo brush noise and no drums; a band under a question's countdown
  is too grandiose. The band's tension is good in itself and may serve
  another moment. (2026-11-29)
- **A bed's part moves to a recorded instrument where the instrument's own
  envelope matches the part's.** He wants the synthesized beds upgraded, not
  kept as they are: the same character, made more robustly. The part's notes,
  rhythm and level stay; a part no instrument matches stays synthesized.
  (2026-11-30)
- **A short chime is a digital tone**: a click at its front and a buttery
  body. The join, the buzzers opening and the phone's open stay synthesized.
  The award bells, the phone's buzz-in chime and the poker level bell are
  instruments he approved. A win at poker keeps the clicks of its build-up.
  (2026-11-29)
- **Time up says "oops, you ran out of time"**; a bright ding is wrong for
  it. (2026-11-29)
- **A recorded instrument is not measured for sounding like an instrument.**
  The sound-alike figures (how a note speaks and wavers, how tonal or rough
  it is, the shape of its fall) were for shaping synthesizers to sound like
  instruments. Band audio is instruments. (2026-11-29)
- **A build-up must not grate.** A rumble that swelled for seconds before a
  rockslide was "gratingly loud", by its level or its sound profile. (2026-12-25)
- **A countdown's build-up is one sound in waves.** It swells into each number
  and never fades to nothing between them: "a consistent rumble with waves during
  the numbers". Separate clacks with silence between them were not enough. For
  Landslide he picked real stone over a toy version. (2026-12-25)
- **Sounds are tuned in the scene, not only alone.** Falls, climbs, a stamp and
  a crack that each had a sound made "a symphony of mess". What can land together
  is worked out first, then mixed as one moment. (2026-12-25)
- **Finale brass is for the finale.** A mini win inside a game gets its own small
  sound, never the podium or the fanfare. (2026-12-25)
- **In a contest, what nobody got is not a failure.** Not said yet's unsaid tiles
  had the sound of a missed answer: "It's not a failure that people didn't get
  the rest. We're competing against each other." How a question is won (`WON_BY`
  in `shared/protocol.ts`) sets how its reveal may sound. (2026-12-26)
- **Not said yet's ending is settled.** Unsaid tiles rattle over with no note,
  three or fewer in silence, then home and a short climb land on whoever named
  the most. (2026-12-26)
- **Pin it stays silent while the map holds and zooms.** The three seconds or so
  before the true spot lands are meant; don't fill or shorten them. (2026-12-26)
- **Silence is part of the model, never an exception.** "Please don't leave
  anything custom." A drama silence is a hold the reveal lists with its timings,
  and no check has a list of approved failures. (2026-12-26)

## Look and motion

- **The design guide (`docs/design.md`) is the source of truth.** Where code
  and guide disagree, report the disagreement; don't pick a side silently.
- **The quiz is the style reference.** Bow and Tank are unstyled demos.
- **Minigames keep their own structure.** Align components and theming with
  the house, not the quiz's layout.
- **Poker is a real table under one lamp over the middle**: cards are thrown
  and pushed with friction, land loose and are tapped square, folds lie a
  beat then pop away, there is no discard pile. Realism serves the room's read
  of the game, not simulation for its own sake.
- **Motion is verified by pure maths and seeded simulation**, not repeated
  live runs. The filmstrip is a capture for critics, not a test harness.
- **Final tactile feel on a real phone is Rick's call.** Playtest personas
  catch behavioral and control defects in live browser sessions; physical
  thumb feel and haptics stay his to confirm.
- **Never lock out phone touch or hide the player's cursor after an action.**
  Dropping `pointerdown` during a reload/cooldown or forcing a lift-and-retap
  once a cooldown ends makes a game feel unresponsive and broken. A player's
  sight and touch capture must respond immediately; if a game needs firing
  cadence, use continuous mechanics (charge ramp, soft nock while already
  aiming, weak uncharged shot) instead of hard input lockouts. (2026-12-21)
- **Hold means charge; moving aim while holding never resets charge.** Resetting
  progress when a player tracks or re-aims is jarring. Keep charge ramping
  smoothly for as long as the finger stays down. (2026-12-21)
- **A minigame's ending is its own, not a right answer in the quiz.** Landslide
  ends on the mountain: no question, stamp, confetti, gold light, headline or
  award sound once the sweep starts. Don't report their absence. (2026-12-25)
