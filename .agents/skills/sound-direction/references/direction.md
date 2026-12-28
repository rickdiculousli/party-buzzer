# Sound Direction Basics

Order your work by leverage: **silence → lead → loudness over time → tone →
texture and detail**.

## What a complaint usually means

| Feedback | Industry term | Look at |
|---|---|---|
| "loud", but the meter is fine | perceived loudness vs. level (wideband or held sounds read louder than their LUFS) | `peak` in phon, time near the peak |
| "grating", "harsh" | sharpness (acum), 2-5 kHz build-up, roughness (fast flutter in noise or a beating pair) | `sharp`; spectral harshness in `tools/audio/dsp.ts`; long held noise |
| "jarring" | startle: a fast onset far above what preceded it | the jump in `--rows`, unprepared hits |
| "tense in a bad way" | looming sound: rising level reads as something approaching | `swell` |
| "a mess", "mush" | masking and density: too many foreground sounds in the same frequency bands | `crowd`, `onsets`, `smear` |
| "tiring", "annoying" | listener fatigue: repetition, no quiet, no variation | how often it fires in a night |
| "boring", "monotone", "flat" | no harmonic movement: steps on one note, or steps that lead nowhere | `story.md`, the steps |
| "dead air" | unexplained silence while the screen waits | the quiet stretches in `--rows`; `story.md` |
| "weird", "it didn't arrive", "it isn't concluded" | no cadence: the answer came off the home note, or the ending moved away from it | `story.md`, home |
| "rushed" | the picture and its sound share too short a beat | the step gap in the game's `shared/` timings |
| "I can't feel each one" | steps masked by music, or fused | thin the music under them; widen the gap |
| "too clean", "too clear" | too few overlapping grains, and all of them alike | more, smaller, varied events |
| "clacky" | high-frequency contact on a hard surface | cut the click, keep the thud; `sourcing.md` |
| "too much", "over-engineered" | arrangement density | remove instruments until the object sounds lead |
| "cheap", "slop" | ungrounded source: stock or synthetic material that matches no on-screen object | `foley.md` |

## Critical

- **One lead per beat**: at any instant a player should be able to identify the
  primary sound. Anything sounding with it sits at least 10 phon below it (half
  as loud), or waits for another beat.
- **Steps and payoff stay close**: keep the hits of a moment within 8 phon of
  each other (`spread`; ten is twice as loud). Set the payoff apart mainly with
  timing, pitch, and length.
- **Contrast before gain**: if a hit feels weak, lower what precedes it (see
  `build-ups.md` for the gap) before raising the hit.
- **Keep high-frequency noise brief**: bright noise above ~2 kHz works only as a
  transient; held beyond a fraction of a second, it reads as TV static.

## High

- **Cohesive room and material**: the moment's sounds share one physical space
  and material palette. Size room reflections and crowd to the scale of what is
  pictured (a miniature or tabletop world needs a small room and short decay,
  not stadium reverb). Mixing a dry cartoon boing beside a reverberant rockfall
  breaks cohesion.
- **Frequency separation**: put overlapping cues in different bands (lows for
  mass, mids for voices, highs for detail), or stagger cues that share a band.
- **Scale restraint to repetition**: a sound heard every question should be
  quieter, shorter, and simpler than one heard once a game.

## Medium

- **Variation on repeats**: vary pitch, level, and source take slightly between
  plays so consecutive triggers do not sound mechanical.
