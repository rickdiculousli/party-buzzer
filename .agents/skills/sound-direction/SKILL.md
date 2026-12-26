---
name: sound-direction
description: "Directs how a party-buzzer game or moment should sound: sets a target, picks each beat's lead, and fixes harsh, crowded mixes. Use before making or changing sounds, or when they feel loud or messy. Not for QA; use adversarial-qa."
---

# Sound Direction

Cues built one at a time can pass single-cue checks and still stack into a
crowded mix: events overlap in the same bands, build-ups rival the hit, and no
single sound leads. This skill sets what a moment should sound like first,
mixes the moment as one sequence, and puts a clip in front of Rick before
wiring cues into the game.

## When it runs

- Before making sounds for a new game, or adding a sound to a busy moment.
- When Rick says a sound is loud, grating, jarring, cheap, or a mess.

It is not a release gate. Once Rick approves the sound and it is in the game,
hand off to `adversarial-qa`.

## What the room and the engine give you

- The board plays through a TV (little output below ~120 Hz); phones have
  little output below ~450 Hz and sit about 6 dB quieter. Players talk and
  shout over both.
- The mixer ducks only the music bed under hero and event cues. It does not
  duck one cue under another, cap concurrent voices, or drop lower-priority
  cues. Enforce priority in the moment's cue schedule (`client/board-cues.ts`)
  by omitting, shifting, or lowering competing cues.
- Question narration plays over board cues and is not included in `moment`
  measurements. Keep any cue that can play during reading clear of 1-4 kHz.
- Single-cue tiers and target levels are in `docs/design.md` ("Sound"); they
  govern one cue in isolation, not simultaneous cues.

## 1. Set the target sound

Write these four lines for the moment, or confirm the ones it has:

1. **Place and material**: what is physically there and what it is made of
   (e.g. "loose rock on a cold mountain, heard from across a valley").
2. **Shape**: the moment's loudness over time in one line (e.g. "near silence,
   a low stir, one hard hit, quiet").
3. **Lead per beat**: for each beat, the one sound a player should be able to
   name afterwards, and what may sit under it.
4. **Silent on purpose**: what moves on screen with no sound (always list at
   least one).

If no target sound exists yet, write 2-3 distinct options, proceed with the one
that best fits the game's look, and keep the others as candidate clips for
step 5. Do not pause for approval on text descriptions; Rick picks by listening
to clips.

## 2. Load the references that match

| File | Load when |
|---|---|
| `references/direction.md` | Always |
| `references/moments.md` | Two or more sounds land within about a second |
| `references/build-ups.md` | Anything that grows or holds: rumbles, risers, countdowns, beds |
| `references/foley.md` | Impacts, falls, footsteps, creatures, voices |

Also check the Sound section of
`.agents/skills/adversarial-qa/references/rulings.md` so no move contradicts a
decision Rick has already made.

## 3. Map the moment

Use the busiest state the game can produce (max players, mixed right and wrong
outcomes, clock expiring). If Rick flagged a specific version, locate what he
actually heard (it may be a rendered clip rather than the current code). List
two aligned timelines with start times: on-screen events from the scene code
(hits, landings, arrivals, including events with no sound yet) and the cues
that fire. Then measure the sum:

```sh
npm run bench -- moment <name> --rows               # worst-case mix from the game's cue schedule
npm run bench -- moment <file.json> --rows          # candidate audio files at scheduled start times
npm run bench -- scenes                             # registered moment names
npm run bench -- look .qa/sound/moment/<name>.wav   # visual plot; ignore the single-cue score
```

- If the moment is not registered yet, add it in `tools/qa/bench/moments.ts` by
  calling the schedule function directly so it stays in sync with timing
  changes.
- For player-driven timing (buzzes, taps, joins) that is not in a static
  schedule, capture a run with `npm run qa:playtest` and pass its `report.json`
  (which records fired cues and timestamps) to `moment`.
- See `tools/README.md` (`tools/qa/bench.ts`) for metric definitions.

Note what `bench` cannot catch: a passing result rules out measurable defects
only, not ugly or cheap sound, poor world fit, or grainy noise texture.

## 4. Plan the beats, then run a fresh review

Draft the new timeline first: one lead per beat, what sits under it, what stays
silent, and how the mix scales with player count. Then, unless the change is
one small sound, spawn one fresh, read-only subagent with this brief. Pass the
target sound, but withhold your draft timeline so the review stays independent:

```
You are a sound director reviewing an unfinished party-buzzer moment. Work
read-only: do not edit files. You cannot listen to the audio; flag any call
that requires hearing.

Target sound: <the lines from step 1>
Read first: <selected references/*.md>, the Sound section of
.agents/skills/adversarial-qa/references/rulings.md
Current moment: <output of bench moment --rows>, <bench look plot>
Visual timeline: <on-screen events and start times>
Files: <schedule function, recipes or source files>

Walk the moment beat by beat. For each beat name the leading sound, what
competes with it, and whether a player who looked away could tell what happened.
Return:
1. Keep (2-4): what already works.
2. Top moves (at most 5, ranked by audible impact):
   - beat
   - tier and rule from the references
   - one concrete change (prefer removing or moving a sound over adding or processing one)
3. Not yet: tempting detail to defer until the top moves land.
```

Where its moves and your plan disagree, take the version with fewer sounds.

## 5. One clip, then the rest

1. Build the accepted moves for **one** moment as audio files, outside the
   game, in `tools/foley/kits.py`.
2. Run `moment` on it and fix any issues it flags.
3. Film the moment with `tools/foley/film.ts` and lay the sounds over it with
   `tools/foley/score.ts` (`tools/README.md`, `tools/foley`), then send Rick the
   clip so he can judge cues against the visuals. Offer at most three versions that differ
   in sound concept rather than volume alone.
4. Wire it into the game only after he picks. Record any ruling he makes in
   `rulings.md`, add recording credits in `client/public/sounds/`, and re-run
   `moment` on the game's own cues, since the game's render can differ from the
   candidate mix.
