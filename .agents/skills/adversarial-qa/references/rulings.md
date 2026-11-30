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
  dull, barely audible puft. It is exempt from the loudness tiers because it
  was tuned by ear. (2026-10-01)
- **No "your turn" sound on the phone.** It was annoying. The shot clock's last
  ticks stay. (2026-10-01)
- **Loudness follows the tiers in `tools/loudness.ts`**, set for the board;
  the phone plays everything 6dB down. (2026-10-01)
- **Levels aim for a band, not a point.** Not all sounds normalize together:
  a card's whoosh is expected to be quieter than the rest. Slight differences
  between cues are not a problem; fix the ones a listener would notice.
  (2026-11-29)
- **The sound engine has no runtime dependency, and the music is two
  procedural beds**, `groove` and `tension`. Rick asked for a zero-dependency
  procedural sound and music engine. Every cue sits on a tier and nothing
  peaks over full scale; the buzz-in (`leader`) is the hero cue. (2026-11-28)
- **He likes how the bells, dings, gongs and ticks sound.** They need not
  stay synthesized: where an instrument recreates one reliably, the instrument
  is preferred, and a synthesizer stays where it has the stronger suit.
  (2026-11-29)
- **Multi-note moments, the groove and the tension are played by brass and
  stage instruments.** A raw oscillator tone reads as chiptune and distracts
  from the stage-and-light look. Their beats and melodies are right and stay;
  only the tone changes. He asked for Strudel and the instruments inside it.
  (2026-11-29)
- **A recorded instrument is not measured for sounding like an instrument.**
  The sound-alike figures (how a note speaks and wavers, how tonal or rough
  it is, the shape of its fall) were for shaping synthesizers to sound like
  instruments. Band audio is instruments. (2026-11-29)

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
- **Rick tests gestures and feel on his phone himself.** Critics can flag a
  feel risk, but leave confirming it to him.
