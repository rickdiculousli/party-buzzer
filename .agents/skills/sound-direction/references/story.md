# Story Beats

Load for any reveal, verdict, result, ending, or music.

## The large beats

| Beat | Its job | Here | It fails when |
|---|---|---|---|
| Build | raise tension | the countdown bed, in A minor, growing evenly to zero | it peaks early, or all its layers enter together |
| Breath | pause before the next beat | under a second of quiet, or the last sound ringing out | something fills it, or it runs long enough to feel broken |
| Steps | build toward the answer | the game's own objects, one per beat, on notes that lead toward C (F G A B, or A F G) | a step plays C early, or music hides it |
| Hold | make the room lean in | a second or more of true silence while the picture moves toward something, listed in the reveal's `holds`; Pin it's map holds and zooms, and its ring hunts for the next pin | a sound plays in it, or it ends on nothing |
| Twist | break the pattern once | a longer hold before the last step, or two objects moving where one did | every step has one |
| Home | mark the answer | a C chord (`home` in `tools/foley/band.py`) on the frame that shows the answer | it waits for the winners, or an encore is louder |
| Encore | celebrate the winners | a short rising phrase over home, ending on high C, as their names light | it starts a new idea or competes with home |
| Letdown | nobody was right | home sits for about a second, then a quieter falling phrase that ends on C again (`sigh`, same file) | it ends in another key, so the round sounds unfinished |
| Payout | pay the points | the bean pours, under everything | it pours over home |
| Hand-off | bridge to the next screen | the last chord rings until the next event | the ring stops and leaves dead air |

Leave beats out in small moments. Never leave out home: every round ends on it,
won or lost.

A buzz format runs in another order, because the winner is known first. `award`
already lands on C, so it is the home of a won round: no chord or encore on top.
After `time-up` or a last wrong answer, the round still needs its home when the
answer appears. A wrong answer with others left to buzz is a step.

## Who the ending belongs to

`WON_BY` in `shared/protocol.ts` says how each kind of question is won. Look it
up before choosing an ending; `npm run audio:story` and `npm run qa:listen` fail
one that does not fit.

| Won by | What the reveal tells | Home lands on | Nobody got it |
|---|---|---|---|
| `race` | who buzzed first and was right | `award` | home alone as the answer shows |
| `test` | the answer, then who had it | the answer | the letdown |
| `contest` | who did best | the winner lighting up, or the truth they are measured against | the letdown, only if nobody played |

In a contest, what players left behind (tiles nobody said, far guesses) is not a
failure: it moves quietly, with no chord and no fall.

## The small beats

Each action has up to three parts: lead-in, contact, and settle. Only the
contact is required; add a lead-in if the contact is abrupt, and cut the settle
if it overlaps the next step.

## Critical

- **Follow the energy coming in**: judge a beat against the sound before it.
  After a countdown, a quiet first step needs a breath ahead of it, or the round
  seems to drop.
- **Shared timings for picture and sound**: both read beat times from `shared/`
  (`ORDER_MS`, `LINK_REVEAL`), so change a beat there and the picture moves too.
  A stamp, light or burst of confetti plays on the same frame as its sound.
- **The answer gets its own beat**: aim for 400 ms or more per step (the
  automated `rushed` floor is 300 ms), hold a breath before the answer, and
  keep an encore's last note onset at least 80 ms before `points-pour` starts
  (`STORY_RULES.clearMs`). The last step is the one most often rushed.
- **Home is the loudest beat of the reveal**, by a few phon: encore, letdown and
  points sit under it. Shorten earlier notes so they do not ring over the
  landing chord.
- **One cue per outcome**: schedule separate cues for some, everyone, and nobody
  right. A cue shared by several outcomes stays neutral.
- **Avoid dead air**: leave gaps before answers and between steps, not ~1 s
  silences while the screen waits. A silence with something moving toward its end
  is a hold: list it in `holds` and leave it empty. Let the last chord ring across or move the
  next event earlier before adding a filler sound.

## High

- **House instruments**: use bass and electric piano only at home and endings,
  not during steps, so object sounds play alone.
- **Advance step pitch**: move repeated steps toward the target note instead of
  repeating one note.
- **Check the note a TV plays**: measure the strongest partials above 125 Hz
  (`chordOf` in `tools/audio/story.ts`). If the chord's root is not among them,
  raise the bass an octave or revoice the piano.
- **Do not reuse signature cues**: keep the buzz-in, finale brass, and
  right-answer award exclusive to their events, and play one payoff per verdict.
- **Pause, resume and reload**: each one mid-reveal must neither repeat a sound
  nor lose home. Phones reveal with the board, not ahead of it.
