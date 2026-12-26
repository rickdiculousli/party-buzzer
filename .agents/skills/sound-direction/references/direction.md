# Sound Direction Basics

Order your work by leverage: **silence → lead → loudness over time → tone →
texture and detail**.

## What a complaint usually means

| Rick says | Industry term | Look at |
|---|---|---|
| "loud", but the meter is fine | perceived loudness vs. level (wideband or held sounds read louder than their LUFS) | `peak` in phon, time near the peak |
| "grating", "harsh" | sharpness (acum), 2-5 kHz build-up, roughness (fast flutter in noise or a beating pair) | `sharp`; `harsh` in `bench look`; long held noise |
| "jarring" | startle: a fast onset far above what preceded it | the jump in `--rows`, unprepared hits |
| "tense in a bad way" | looming sound: rising level reads as something approaching | `swell` |
| "a mess", "mush" | masking and density: too many foreground sounds in the same frequency bands | `crowd`, `onsets`, `smear` |
| "tiring", "annoying" | listener fatigue: repetition, no quiet, no variation | how often it fires in a night |
| "boring", "monotone" | no harmonic movement: steps on one note, or steps that lead nowhere | `story.md`, the steps |
| "dead air" | a hole the picture does not explain | the quiet stretches in `--rows`; `story.md` |
| "it didn't arrive", "it isn't concluded" | no cadence: the answer landed off the home note, or the ending left it | `story.md`, home |
| "rushed" | the picture and its sound share too short a beat | the step gap in the game's `shared/` timings |
| "I can't feel each one" | steps masked by music, or fused | thin the music under them; widen the gap |
| "too clean", "too clear" | too few overlapping grains, and all of them alike | more, smaller, varied events |
| "clacky" | high-frequency contact on a hard surface | cut the click, keep the thud; `sourcing.md` |
| "too much", "over-engineered" | arrangement density | remove players until the object sounds lead |
| "cheap", "slop" | ungrounded source: stock or synthetic material that matches no on-screen object | `foley.md` |

## Critical

- **One lead per beat**: at any instant a player should be able to identify the
  primary sound. Everything else sits at least 10 phon below it (half as loud),
  or waits for another beat.
- **Steps and payoff stay close**: from one beat to the next, the loudest is at
  most 8 phon over the quietest (`spread`; ten is twice as loud). A payoff wins
  by its timing, pitch and length, not by level.
- **Contrast before gain**: if a hit feels weak, lower what precedes it (see
  `build-ups.md` for the gap) before raising the hit.
- **Loudness matches priority**: rank the moment's cues by what the player
  needs to know, then verify the measured loudness order matches.
- **Keep high-frequency noise brief**: bright noise above ~2 kHz works only as
  a transient; held beyond a fraction of a second, it reads as TV static.
- **TV playback and room level**: the moment must still read clearly at
  living-room volume after rolling off lows a TV speaker cannot reproduce.

## High

- **Cohesive room and material**: the moment's sounds share one physical space
  and material palette. Mixing a dry cartoon boing beside a reverberant
  rockfall breaks cohesion.
- **Frequency separation**: assign lows to mass, mids to voices, and highs to
  detail. Overlapping cues take separate bands; cues in the same band take
  turns.
- **Scale restraint to repetition**: a sound heard every question should be
  quieter, shorter, and simpler than one heard once a game.

## Medium

- **Variation on repeats**: vary pitch, level, and source take slightly between
  plays so consecutive triggers do not sound mechanical.
