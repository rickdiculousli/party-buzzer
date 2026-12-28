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

- **List before you build**: every state and outcome the game produces (including
  pause, resume, reload, and cold unlock). Mark each one done, silent on purpose,
  or to do, and work through the list without being asked.
- **One complaint, the whole moment**: fix the moment around the flagged sound.
  Once approved, apply the same fix across sibling moments or games.
- **Supplied recordings are final**: play a user-supplied recording at its own
  loudness (`{ ownPhon }` in `CueSpec`), use the exact take named, and copy
  chosen settings unrounded.
- **Add one part for energy**: when asked for more soul or energy, add one
  instrument or phrase to what works instead of stacking layers.
- **Keep approved sounds**: do not alter an already-approved sound; report any
  check warnings instead.
- **Controls go in the chat**: when the user wants to try values, provide knobs
  inline with `html_render`.

## Room acoustics

The board plays through a TV (little output below ~120 Hz); phones have little
output below ~450 Hz and play at `PHONE_GAIN` (-6 dB). Players talk and shout
over both. A TV plays a deep note as its overtones, so a low C can read as G;
see `references/story.md` for the check.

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
| `references/quiz-reveals.md` | Core quiz formats, reveals, verdicts, scores, and `planMoment()` / `CueSpec` wiring |
| `references/realtime-play.md` | Continuous real-time minigames and custom `openChannel()` music loops |
| `references/story.md` | Any reveal, verdict, result or ending, and any music |
| `references/sourcing.md` | Choosing, cutting or shaping a recording or instrument |
| `references/moments.md` | Two or more sounds overlap, or many players act at once |
| `references/build-ups.md` | You are changing something that grows or holds: rumbles, risers, countdowns, beds |
| `references/foley.md` | Impacts, falls, footsteps, creatures, voices |

Also check the Sound section of
`.agents/skills/adversarial-qa/references/rulings.md` so no move contradicts a
settled design ruling.

## 3. Map the moment

Use the busiest state the game can produce (max players, mixed outcomes, clock
expiring), and again for the round nobody won. If a specific version was
flagged, locate what was actually heard (it may be a rendered clip rather than
the current code). List two aligned timelines with start times: on-screen events
from the scene code (hits, landings, arrivals, including events with no sound
yet) and the cues that fire, including the preceding and following cues so level
jumps, drops, or silences show up.

A passing metric rules out measurable defects only, not ugly or cheap sound,
poor world fit, or grainy noise texture.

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
Current moment: <measurements or live cue log>
Visual timeline: <on-screen events and start times>
Files: <relevant choreography, director, or kit files>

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

1. Build candidate audio files outside the game as 48 kHz stereo 16-bit FLAC,
   peak ~0.89 (-1 dBFS), with a 20 ms end fade so `tailCutDb <= -30 dB`. For a
   shared sound type (a music style or scoring sound), get approval on one
   moment before making the rest.
2. Film the moment and mix candidate audio offline against the video, then share
   the clip as soon as it renders, ahead of any critic, so cues are judged
   against visuals. Offer at most three versions that differ in sound concept
   rather than volume alone. When sharing an isolated texture clip boosted above
   in-game mix level, state the boost and pair it with an in-match mix.
3. Wire approved sounds into the game using the matching module
   (`references/quiz-reveals.md` or `references/realtime-play.md`), keeping
   `CREDITS.md` accurate for every shipped recording.
