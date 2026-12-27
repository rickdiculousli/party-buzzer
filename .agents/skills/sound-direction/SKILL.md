---
name: sound-direction
description: "Directs how a party-buzzer game or moment should sound, from picking recordings to the story a reveal tells. Use before making or changing sounds or music, or when they feel loud, messy or flat. Not for QA; use adversarial-qa."
---

# Sound Direction

Cues that pass individually can still crowd the mix or fail to read together, so
direct the whole moment and send Rick a clip before wiring anything into the
game.

## When it runs

- Before making sounds for a new game, or adding a sound to a busy moment.
- When Rick says a sound is loud, grating, jarring, cheap, flat, or a mess.

It is not a release gate. Once Rick approves the sound and it is in the game,
hand off to `adversarial-qa`.

## Own the whole pass

Fix level faults, silent screens, and missing endings before sending clips to
Rick.

- **List before you build**: every screen from the question to the scores and
  the final result, and every outcome of each (some right, nobody right,
  everyone early, time out, paused, reloaded). Mark each one done, silent on
  purpose, or to do, and work through the list without being asked.
- **One complaint, the whole moment**: fix the moment around the sound he named.
  Once he approves it, fix the same fault in every other game. If a number would
  have caught it, add the check to `tools/qa/bench/`.
- **What he hands you is final**: play a recording he supplies at its own
  loudness, use the exact take he names, and copy his settings unrounded.
- **Add one part for energy**: when he asks for soul or energy, add one
  instrument or phrase to what works instead of stacking layers.
- **Keep Rick-approved sounds**: do not change an approved sound; report any
  check warnings to him.
- **Controls go in the chat**: when he wants to try values, give him knobs
  inline with `html_render`.

## What the room and the engine give you

- The board plays through a TV (little output below ~120 Hz); phones have little
  output below ~450 Hz and sit about 6 dB quieter. Players talk and shout over
  both. A TV plays a deep note as its overtones, so a low C can read as G; see
  `references/story.md` for the check.
- The mixer ducks only the music bed under hero and event cues. It does not duck
  one cue under another, cap concurrent voices, or drop lower-priority cues.
  Enforce priority in the moment's cue schedule (`client/board-cues.ts`) by
  omitting, shifting, or lowering competing cues.
- Question narration plays over board cues and is not included in `moment`
  measurements. Keep any cue that can play during reading clear of 1-4 kHz.
- Single-cue tiers and target levels are in `docs/design.md` ("Sound"); they
  govern one cue in isolation, not simultaneous cues.
- Each format's cues are in the Sound table of `docs/design.md`. Formats
  everyone answers schedule their reveal in `client/board-cues.ts`. Buzz formats
  have no schedule: `leader`, `open` and the point pours play from
  `client/Board.tsx`, `award` and `penalty` from `client/useReveal.ts`, and
  `time-up` from `client/Countdown.tsx`.
- With autoplay on, a question ends itself on a clock and shows the answer. Run
  by a host, it may have neither. A spoken quip can play over a result.

## 1. Set the target sound

Write these four lines for the moment, or confirm the ones it has:

1. **Place and material**: what is physically there and what it is made of (e.g.
   "loose rock on a cold mountain, heard from across a valley").
2. **Shape**: the moment's loudness over time in one line (e.g. "near silence, a
   low stir, one hard hit, quiet"), starting with the sound that plays before it
   and ending with the one after.
3. **Lead per beat**: for each beat, the one sound a player should be able to
   name afterwards, and what may sit under it.
4. **Silent on purpose**: what moves on screen with no sound (always list at
   least one).

If no target sound exists yet, write 2-3 distinct options, proceed with the one
that best fits the game's look, and keep the others as candidate clips for step
5. Do not pause for approval on text descriptions; Rick picks by listening to
clips.

## 2. Load the references that match

| File | Load when |
|---|---|
| `references/direction.md` | Always |
| `references/story.md` | Any reveal, verdict, result or ending, and any music |
| `references/sourcing.md` | Choosing, cutting or shaping a recording or instrument |
| `references/moments.md` | Two or more sounds overlap, or many players act at once |
| `references/build-ups.md` | You are changing something that grows or holds: rumbles, risers, countdowns, beds |
| `references/foley.md` | Impacts, falls, footsteps, creatures, voices |

Also check the Sound section of
`.agents/skills/adversarial-qa/references/rulings.md` so no move contradicts a
decision Rick has already made.

## 3. Map the moment

Use the busiest state the game can produce (max players, mixed right and wrong
outcomes, clock expiring), and again for the round nobody won. In a buzz format,
use right, wrong then right, all wrong, time out and ended by the host. If Rick
flagged a specific version, locate what he actually heard (it may be a rendered
clip rather than the current code). List two aligned timelines with start times:
on-screen events from the scene code (hits, landings, arrivals, including events
with no sound yet) and the cues that fire. Then measure the sum:

```sh
npm run bench -- moment <name> --rows               # worst-case mix from the game's cue schedule
npm run bench -- moment <file.json> --rows          # candidate audio files at scheduled start times
npm run bench -- story <name> --rows                # countdown to points: home on time, dead air, loudest, points heard
npm run bench -- scenes                             # registered moment names
npm run bench -- look .qa/sound/moment/<name>.wav   # visual plot; ignore the single-cue score
```

- A question format's endings live in `tools/qa/bench/stories.ts`. Add one for
  each ending the format has. A check has no exceptions: when Rick approves
  something it fails, extend the model with the kind of telling it is (`holds`,
  `counts`, `open`) and give that kind its own rule.
- For a scheduled moment that is not registered yet, add it in
  `tools/qa/bench/moments.ts` by calling the schedule function directly so it
  stays in sync with timing changes.
- Include the preceding and following cues in the moment, then check `--rows`
  for level jumps, drops, or silences.
- In the JSON file an action takes `cue` in place of `file`, which is how to
  measure a buzz format.
- `npm run qa:listen -- <run>` records the board playing an ending for real and
  judges it the same way. Run it after wiring a reveal, with a pause and a reload
  run for any new timing.
- For player-driven timing (buzzes, taps, joins) that is not in a static
  schedule, capture a run with `npm run qa:playtest` and pass its `report.json`
  (which records fired cues and timestamps) to `moment`.
- See `tools/README.md` (`tools/qa/bench.ts`) for metric definitions.

Note what `bench` cannot catch: a passing result rules out measurable defects
only, not ugly or cheap sound, poor world fit, or grainy noise texture.

## 4. Plan the beats, then run a fresh review

Draft the new timeline first: one lead per beat, what sits under it, what stays
silent, and how the mix scales with player count. When a beat needs a picture
change as well (a later stamp, an image kept on screen), put it in the plan and
name it to Rick. Then, unless the change is one small sound, spawn one fresh,
read-only subagent with this brief. Pass the target sound, but withhold your
draft timeline so the review stays independent:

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
3. Defer: lower-priority detail to leave until the top moves are in place.
```

Where its moves and your plan disagree, take the version with fewer sounds.

## 5. One clip, then the rest

1. Build the accepted moves for **one** moment as audio files, outside the game,
   in `tools/foley/kits.py`. For a shared sound type (a music style or scoring
   sound), get approval on one moment before making the rest.
2. Run `moment` on it and fix any issues it flags.
3. Film the moment with `tools/foley/film.ts` (add a scene when none shows this
   outcome; `tools/qa/around.ts` has bots that buzz right, wrong and late), from
   before the clock runs out until the points have settled, and lay the sounds
   over it with `tools/foley/score.ts` (`tools/README.md`, `tools/foley`), then
   send Rick the clip as soon as it renders, ahead of any critic, so he can
   judge cues against the visuals. Offer at most three versions that differ in
   sound concept rather than volume alone.
4. Wire it into the game only after he picks. Record any ruling he makes in
   `rulings.md`, check each recording has its credits row, and re-run `moment`
   on the game's own cues, since the game's render can differ from the candidate
   mix.
