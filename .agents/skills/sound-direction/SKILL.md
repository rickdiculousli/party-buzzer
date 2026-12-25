---
name: sound-direction
description: "Directs how a party-buzzer game or moment should sound: sets a target sound, decides which sound leads each beat, and fixes mixes that grate, jar or turn to mush. Use before making or changing a game's sounds, or when asked why they feel loud or messy. Not for finished-work QA; use adversarial-qa. Not for writing charts; use strudel-composing."
---

# Sound Direction

Cues made one at a time each pass their own check and still add up to a mess:
everything speaks at once, the build-up is as loud as the hit, and nobody can
say what they heard. This skill decides what a moment should sound like first,
mixes the moment as one thing, and gives it to Rick as a clip before any of it
reaches the game.

## When it runs

- Before making sounds for a new game, or adding a sound to a busy moment.
- When Rick says a sound is loud, grating, jarring, cheap, or a mess.

It is not a release gate. Once Rick approves the sound and it is in the game,
hand off to `adversarial-qa`.

## What the room and the engine give you

- The board plays through a TV: little under about 120 Hz. A phone plays little
  under about 450 Hz, 6 dB down. People talk and shout over both.
- The mixer ducks only the music, under hero and event cues. It never ducks one
  cue under another, limits how many play, or drops one for a more important
  one. **Priority exists only if the schedule makes it**: leave a sound out, move
  it, or lower it in the function that lists the moment's cues
  (`client/board-cues.ts`).
- The game's own voice reads questions aloud over all of it, and `moment` leaves
  that out. Anything that can play during reading stays clear of 1-4 kHz.
- Tiers and their levels: `docs/design.md`, "Sound". A tier levels one cue on
  its own; it says nothing about four at once.

## 1. Set the target sound

Write these lines for the moment, or confirm the ones it has:

1. **Place and material**: what is physically there and what it is made of
   ("loose rock on a cold mountain, heard from across a valley").
2. **Shape**: the moment's loudness over time in one line ("near silence,
   a low stir, one hard hit, quiet").
3. **Lead per beat**: for each beat, the one sound a player should be able to
   name afterwards, and what may sit under it.
4. **Silent on purpose**: what moves on screen and makes no sound. There is
   always something.

If the moment has no target yet, write two or three different ones, carry on with
the one that best fits the game's look, and keep the others for the clip in
step 5. Don't stop to ask: Rick picks by ear, not from a description.

## 2. Load the references that match

| File | Load when |
|---|---|
| `references/direction.md` | Always |
| `references/moments.md` | Two or more sounds land within about a second |
| `references/build-ups.md` | Anything that grows or holds: rumbles, risers, countdowns, beds |
| `references/foley.md` | Impacts, falls, footsteps, creatures, voices |

Then read the Sound part of `.agents/skills/adversarial-qa/references/rulings.md`,
so no move undoes a decision Rick has made.

## 3. Map the moment

Take the busiest version the game can produce, not the tidy one: every player
in, half of them wrong, the clock running out. If Rick complained about a
version, find the one he heard; it may be a clip, not the code. List two
timelines side by side: what the picture does (hits, landings, arrivals, from the
scene's code) and what sounds, with start times. An event with no sound yet is on
the list too. Then measure the sum:

```sh
npm run bench -- moment <name> --rows        # a worst case built from the game's own schedule
npm run bench -- moment <file.json> --rows   # candidate audio files at the times they would play
npm run bench -- scenes                      # the names there are
npm run bench -- look .qa/sound/moment/<name>.wav   # its picture; ignore its score, which is for single cues
```

- A moment with no name gets one in `tools/qa/bench/moments.ts`, built by calling
  the schedule function, so it follows the code when timings change.
- Timing that depends on people (buzzes, taps, joins) is not in a schedule. Play
  it with `npm run qa:playtest` and pass its `report.json` to `moment`: it holds
  the cues that game fired, when it fired them.
- `tools/README.md`, "tools/qa/bench.ts", says what each line means.

A pass means only that nothing measurable is wrong. The bench can't hear whether
a sound is ugly, cheap, or wrong for the place, and it does not measure how
grainy a noise is.

## 4. Plan the beats, then run a fresh review

Write the new timeline first: one lead per beat, what sits under it, what is
silent, and how the sound changes with the number of players. Then, unless it is
one small sound, start one fresh, read-only subagent with this brief. Give it the
target but not your plan, or it will hand your plan back:

```
You are a sound director reviewing an unfinished party-buzzer moment. Work
read-only: do not edit files. You cannot hear; say so where it matters.

Target sound: <the lines from step 1>
Read first: <selected references/*.md>, the Sound part of
.agents/skills/adversarial-qa/references/rulings.md
Moment today: <output of bench moment --rows>, <picture>
What the picture does: <the picture's timeline>
Files: <schedule function, recipes or source files>

Walk the moment beat by beat. For each beat name the sound that leads, what
competes with it, and whether a player who looked away could say what happened.
Return:
1. Keep (2-4): what already works.
2. Top moves (at most 5, by how much a listener would notice), each with: the
   beat, the tier and rule from the references, and one concrete change. Prefer
   removing or moving a sound over adding or processing one.
3. Not yet: tempting detail to leave until those land.
```

Where its moves and your plan disagree, take the version with fewer sounds.

## 5. One clip, then the rest

1. Build the accepted moves for **one** moment as audio files, outside the game.
2. Run `moment` on it and fix what it finds.
3. Put it on footage of that moment, at game speed (record the board with
   Playwright, join the sound with `ffmpeg`), and send Rick the clip. He judges
   sounds with the picture; a list of loose samples tells him little.
   Offer at most three versions, different in idea, not in level.
4. Wire it into the game only after he picks. Record any ruling he makes in
   `rulings.md`, credit recordings in `client/public/sounds/`'s credits, and
   run `moment` again on the game's own cues, since the game's render can differ
   from the candidate mix.
