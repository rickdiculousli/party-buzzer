---
name: sound-direction
description: "Directs how a party-buzzer game or moment should sound, from picking recordings to the story a reveal tells. Use before making or changing sounds or music, or when they feel loud, messy or flat. Not for QA; use adversarial-qa."
---

# Sound Direction

Cues that pass individually can still crowd the mix or fail to read together, so
direct the whole moment and render an A/B clip for auditioning before wiring
anything into the game.

## When it runs

- Before making sounds for a new game, or adding a sound to a busy moment.
- When feedback reports a sound is loud, grating, jarring, cheap, flat, or messy.

It is not a release gate. Once the sound is approved and wired into the game,
hand off to `adversarial-qa`.

## Own the whole pass

Fix level faults, silent screens, and missing endings before sending clips for
auditioning.

- **List before you build**: every screen from the question to the scores and
  the final result, and every outcome of each (some right, nobody right,
  everyone early, time out, paused, reloaded). Mark each one done, silent on
  purpose, or to do, and work through the list without being asked.
- **One complaint, the whole moment**: fix the moment around the flagged sound.
  Once approved, apply the same fix across every other game. If a metric would
  have caught it, add the check to `tools/audio/story.ts` or
  `tools/audio/asset.test.ts`.
- **Supplied recordings are final**: play a user-supplied recording at its own
  loudness (`{ ownPhon }` in `CueSpec`), use the exact take named, and copy
  chosen settings unrounded.
- **Add one part for energy**: when asked for more soul or energy, add one
  instrument or phrase to what works instead of stacking layers.
- **Keep approved sounds**: do not alter an already-approved sound; report any
  check warnings instead.
- **Controls go in the chat**: when the user wants to try values, provide knobs
  inline with `html_render`.

## What the room and the engine give you

- The board plays through a TV (little output below ~120 Hz); phones have little
  output below ~450 Hz and play at `PHONE_GAIN` (-6 dB). Players talk and shout
  over both. A TV plays a deep note as its overtones, so a low C can read as G;
  see `references/story.md` for the check.
- `AudioEngine` (`client/audio/engine.ts`) ducks only the music bed under cues
  that explicitly declare `duck: 'hero' | 'event'` on their `CueSpec`. It does
  not duck one cue under another, cap concurrent voices, or drop lower-priority
  cues. Enforce priority in the moment's plan (`shared/choreography.ts`) by
  omitting, shifting, or lowering competing cues.
- Question narration plays over board cues and is not included in `moment`
  measurements. Keep any cue that can play during reading clear of 1-4 kHz.
- Cue metadata, tiers, surface routing, semantic roles, and recipes live once in
  `CueSpec` kits under `client/audio/kits/` (`client/audio/spec.ts`); run
  `npm run audio:ingest` to solve `gainDb` and regenerate `client/audio/catalog.generated.json`.
  Single-cue tiers and target levels are documented in `docs/design.md` ("Sound").
- Every reveal, verdict, dead answer, scores beat, and finale is planned by
  `planMoment()` in `shared/choreography.ts` and played by `TimelinePlayer`
  (`client/audio/timeline.ts`). Countdown beds and ticks run through
  `BedController` (`client/audio/bed.ts`). Live mid-round actions (buzzes,
  joins, card turns, name claims, duel votes) fire through `audio.play()` /
  `audio.playSpaced()`.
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
5. Do not pause for approval on text descriptions; let the user pick by
listening to clips.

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
settled design ruling.

## 3. Map the moment

Use the busiest state the game can produce (max players, mixed right and wrong
outcomes, clock expiring), and again for the round nobody won. In a buzz format,
use right, wrong then right, all wrong, time out, pause/override, and ended by
the host. If a specific version was flagged, locate what was actually heard (it
may be a rendered clip rather than the current code). List two aligned timelines
with start times: on-screen events from the scene code (hits, landings, arrivals,
including events with no sound yet) and the cues that fire. Then measure the sum:

```sh
npm run audio:story -- moment <name> --rows          # worst-case mix from planMoment()
npm run audio:story -- moment <file.json> --rows     # candidate audio files or qa:playtest report.json
npm run audio:story -- story <name> --rows           # countdown to points: home on time, dead air, loudest, points heard
npm run audio:story -- list                          # registered story and moment names
node tools/audio/runner.ts --list                    # registered listen runs, film scenes, and mux scores
```

- A question format's endings and named moments live in `tools/audio/stories.ts`,
  driven directly from `planMoment()`. Add one for each ending the format has. A
  check has no exceptions: when an approved choice fails a check, extend the
  model with the kind of telling it is (`holds`, `counts`, `open`, `ownPhon`)
  and give that kind its own rule.
- Include the preceding and following cues in the moment, then check `--rows`
  for level jumps, drops, or silences.
- In a candidate JSON file, an action takes `cue` in place of `file`, which is
  how to mix game cues beside candidate recordings.
- `npm run qa:listen -- <run> --rows` plays the ending on a real server and TV
  board, records what leaves the board, and judges it against the same story
  rules. Run it after wiring a reveal, with pause, reload, and cold-unlock runs
  for any new timing.
- For player-driven timing (buzzes, taps, joins) outside `planMoment()`, capture
  a run with `npm run qa:playtest` and pass its `report.json` (which logs fired
  `cue` events) to `npm run audio:story -- moment <report.json> --rows`.
- See `tools/README.md` (`tools/audio`) for metric definitions.

A passing check rules out measurable defects only, not ugly or cheap sound, poor
world fit, or grainy noise texture.

## 4. Plan the beats, then run a fresh review

Draft the new timeline first: one lead per beat, what sits under it, what stays
silent, and how the mix scales with player count. When a beat needs a picture
change as well (a later stamp, an image kept on screen), put it in the plan and
call it out clearly. Then, unless the change is one small sound, spawn one fresh,
read-only subagent with this brief. Pass the target sound, but withhold your
draft timeline so the review stays independent:

```
You are a sound director reviewing an unfinished party-buzzer moment. Work
read-only: do not edit files. You cannot listen to the audio; flag any call
that requires hearing.

Target sound: <the lines from step 1>
Read first: <selected references/*.md>, the Sound section of
.agents/skills/adversarial-qa/references/rulings.md
Current moment: <output of npm run audio:story -- moment <name> --rows and story <name> --rows>
Visual timeline: <on-screen events and start times>
Files: <shared/choreography.ts, client/audio/kits/*, or component files>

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
   in its kit module under `tools/foley/kits/` and render with
   `uv run tools/foley/kits/render.py .qa/foley/kits <names>` (or convert a
   standalone studio recording to 48 kHz stereo 16-bit FLAC, peak ~0.89 / -1 dBFS,
   with a 20 ms end fade so `tailCutDb <= -30 dB`). For a shared sound type (a
   music style or scoring sound), get approval on one moment before making the
   rest.
2. Film the moment once with `node tools/audio/runner.ts --film .qa/foley/film <scene>`
   (after `npm run build`; add a scene in `tools/audio/scenarios.ts` when none
   shows this outcome), from before the clock runs out until the points have
   settled.
3. Mix both versions offline over that film with
   `node tools/audio/runner.ts mux .qa/foley <score>` (`mux` automatically swaps
   any `<cue>.flac` present in `.qa/foley/kits/`, or pass `--swap <cue>=<candidate>`
   for 2-3 alternate concepts), check the mix with
   `npm run audio:story -- moment .qa/foley/samples/<score>.json --rows`, fix
   any issues it flags, and share the `*-now.mp4` / `*-new.mp4` clip as soon
   as it renders, ahead of any critic, so cues can be judged against visuals.
   Offer at most three versions that differ in sound concept rather than volume
   alone. When sharing an isolated texture clip boosted above in-game mix level,
   state the boost and pair it with an in-match mix.
4. Wire it into the game only after selection:
   - Place the peak-normalized `.flac` files under `client/public/sounds/<kit>/`
     and add or update their `CREDITS.md` rows (even when replacing an existing
     filename).
   - Declare or update `CueSpec` entries (including `credit` and `level`) in
     `client/audio/kits/` and run `npm run audio:ingest` to solve `gainDb` and
     update `catalog.generated.json`.
   - Update `shared/choreography.ts` if timing changed, update `docs/design.md`
     if the cue's description changed, record any new design ruling in
     `.agents/skills/adversarial-qa/references/rulings.md`, and run
     `npm test`, `npm run build`, and `npm run qa:listen`.
