# When Things Happen Together

Load when two or more sounds land within about a second.

## Find them

1. List every event in the moment with its timestamp, including per-player
   events, scaled to the largest player group (for example, eight simultaneous
   falls rather than three).
2. Separate scheduled collisions (**always** collide) from player-triggered
   collisions (**may** collide: a buzz as the clock ends, two joins, a late
   answer).
3. Fix scheduled collisions in the cue schedule. For player-triggered
   collisions, decide which cue wins and test the worst-case overlap gap rather
   than the typical gap.

## Critical

- **Two-and-a-half-sound limit** (Walter Murch's mixing limit): listeners track
  two foreground elements of a kind and half-track a third before the mix turns
  into a wash. Aim for one lead, one support, and at most one background
  texture.
- **Aggregate crowd actions**: when many players do the same thing, play one
  composed group sound (or score one or two featured players and mute the
  rest), never one cue per player. Scale the cue with group size (one yelp for
  one faller, two for a few, a short chorus for many).
- **Onset spacing (fuse or separate)**: starts under ~30 ms apart fuse into one
  hit, so layer them intentionally. Starts ~35-100 ms apart smear. Give separate
  events at least 150 ms, and wider gaps for cues players must interpret.

## High

- **Separate opposing outcomes**: simultaneous loss and win cues cancel each
  other. Play the outcome matching most of the room, or sequence them in order.
- **Clear space around verdicts**: leave a gap before right/wrong verdict cues
  and keep other cues out of their frequency band while they sound.
- **Stagger supporting cues**: start a supporting sound after the lead's
  initial transient has been heard, and place it in a different frequency band.
- **Fix order (cut → move → duck → EQ)**: resolve clutter in order: first
  remove unneeded cues, then shift timing, then lower level, and use EQ
  filtering last.

## Medium

- **Pulse over random scatter**: placing repeated small cues on a steady
  rhythmic pulse groups them into one gesture; the same count at irregular gaps
  reads as clutter.
- **Remove buried cues**: delete any cue listeners cannot hear (`buried`).
