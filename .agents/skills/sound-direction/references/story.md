# Story Beats

Load for any reveal, verdict, result or ending, and for any music. A moment is
judged from the sound before it to the sound after it: a phrase that works alone
can still drop the energy the countdown built.

## The large beats

| Beat | Its job | Here | It fails when |
|---|---|---|---|
| Build | raise tension | the countdown bed, in A minor, growing evenly to zero | it peaks early, or all its layers enter together |
| Breath | make the room lean in | under a second of quiet, or the last sound ringing out | something fills it, or it runs long enough to feel broken |
| Steps | tighten | the game's own objects, one per beat, on notes that lead toward C (F G A B, or A F G) | a step plays C early, or music hides it |
| Twist | break the pattern once | a longer hold before the last step, or two objects moving where one did | every step has one |
| Home | release | a C chord (`home` in `tools/foley/band.py`) on the frame that shows the answer | it waits for the winners, or an encore outshines it |
| Encore | celebrate the winners | a short rising phrase over home, ending on high C, as their names light | it starts a new idea or competes with home |
| Letdown | nobody was right | home sits for about a second, then a quieter falling phrase that ends on C again (`sigh`, same file) | it ends in another key, so the round sounds unfinished |
| Payout | pay the points | the bean pours, under everything | it pours over home |
| Hand-off | reach the next screen | the last chord rings until the next event | the ring stops and the board just sits there |

Leave beats out in small moments. Never leave out home: every round ends on it,
won or lost.

A buzz format runs in another order, because the winner is known first. `award`
already lands on C, so it is the home of a won round: no chord or encore on top.
After `time-up` or a last wrong answer, the round still needs its home when the
answer appears. A wrong answer with others left to buzz is a step.

## The small beats

Each action inside a step has its own three: a lead-in (the lift, the swish, the
winding), the contact, and the settle. The contact is the only one that must
sound. Add a lead-in when the contact feels abrupt; cut the settle when the next
step needs the space.

## Critical

- **One table of timings for picture and sound**: both read the game's beat
  times from `shared/` (`ORDER_MS`, `LINK_REVEAL`). When a beat needs more room,
  change the time there so the picture moves too. A stamp, light or burst of
  confetti that changes the story lands with its sound.
- **The answer gets its own beat**: give each step long enough to be read, 400 ms
  or more, and hold a breath before the answer. The last step is the one most
  often rushed.
- **Home is the loudest beat of the reveal**: encore, letdown and points sit
  under it. Shorten earlier notes so they do not ring over the landing chord.
- **One cue per outcome**: write out who can be right (some, everyone, nobody)
  and schedule each. A cue that plays in several outcomes carries nothing happy
  or sad inside it.
- **Every gap has a reason**: a gap is good before an answer and between steps.
  A second of near-silence while the picture waits is dead air. Let the last
  chord ring over it or bring the next event forward; a filler sound is the last
  resort.

## High

- **One or two players**: bass and electric piano carry the house sound. They
  play at home and in the endings, and stay out of the steps so each object is
  heard alone.
- **Harmony moves**: repeated steps change note in the direction of the story. A
  run on one note reads as waiting.
- **Check the note a TV plays**: measure the strongest partials above about
  150 Hz. If the chord's root is not among them, raise the bass an octave or
  revoice the piano.
- **A sound keeps its meaning**: the buzz-in is only for a buzz, the finale's
  brass only for the finale, the award only for a right answer. A verdict gets
  one payoff.
- **Pause, resume and reload**: each one mid-reveal must neither repeat a sound
  nor lose home. Phones reveal with the board, not ahead of it.

## Ask of each clip

With the picture hidden, can you tell when the answer came and whether anyone had
it? With the sound off, does anything important change that you never heard?
