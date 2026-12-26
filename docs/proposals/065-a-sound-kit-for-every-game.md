---
id: 065
title: A sound kit for every game, and Strudel retired
kind: feature
size: L
judge: neon
status: proposed
lens: ux
proposed_by: comprehensive-audio-sound-pass
proposed_on: 2026-12-25
---

## Opportunity
The newer question formats borrow each other's sounds. `open` means buzzers open, the closest truth, the right option lit, the link shown, the brass pin and the end of a name wall. `score-tick`, `flap`, `stamp` and `poker-poof` are reused the same way, and `time-up` also means nobody got it. Only Landslide, Sketch and Poker have sounds of their own. Phantom Ink and Poker's results end on `fanfare`, which belongs to the finale. The charts Strudel plays can't make physical sounds, so new work had already moved to layered recordings.

## Proposal
Two layers of sound:

- **The show** keeps its approved sounds, and each means one thing in every game: buzz-in, right, wrong, time up, ticks, standings, podium. `award` plays only when a person's answer is judged right. Points going up are one pour of beans per player who scored, on the sidebar and on Sketch's wall. The scores beat is one phrase of its own, from the first row to the new leader, and never plays the buzz-in.
- **A kit** per game: one material in one place, with its own files in `client/public/sounds/<kit>/` and cue names that start with the kit's name.

| Game | Kit | Beats that get a sound | Silent on purpose |
| --- | --- | --- | --- |
| Multiple choice | stage lamps on a breaker panel | each wrong option off, the right one on, nobody right | names appearing |
| Closest guess | a measuring wire | each guess plucked, the truth ratcheted to its mark, nobody close | labels |
| In order | wooden tiles | each tile turned, its place's note, the last perfect row falling, the finished row, a row nobody had whole, nobody paid | dropped names |
| Missing link | cards on a harp chord | each clue card, the link, nobody got it | cards landing |
| Not said yet | a wall of tiles | each claim in that player's note (a streak climbs), missed tiles as one riffle, a wall named in full | a repeated answer, the wall closing |
| Pin it | darts in a board | each pin as it lands, the brass pin, each catch | aiming, the zoom, the ring, the call |
| Picture reveal | none: the show's buzz-in and verdict | | the picture sharpening, which never stops, and the points falling |
| Duel | two spotlights | the lights, the names meeting; votes keep the show's tick | the vote list reordering |
| Phantom Ink | two old televisions | warm-up, key, stop, channel, brown-out, its own win | phosphor glow |
| Sketch, Landslide, lobby | as approved | unchanged | |
| Poker | as approved, and its chips | the winner takes the table | |
| Bow, Tank, Tug | archery range, steel hangar, rope and mud | none until they are un-deferred | |

In: the kits above, the studio in `tools/foley/`, Strudel's removal, and two timing fixes so a sound isn't covered (the pin's ring starts after the brass pin, catches are at least 150 ms apart). Out: phone sounds, new music.

Every question's reveal is one phrase, from its countdown to its points: the kit's sounds lead up beat by beat, the answer lands home on a C chord (an electric piano and a bass, the same in every format), a short encore follows for the winners, and a round nobody won ends on home too, sadly. Missing link takes a breath before its answer and In order's last tiles turn one at a time, so no answer is rushed.

Hard constraints: a reveal has one payoff, home, with only a quieter encore behind it. A run of one sound is about as loud as one of it. Rick hears every kit in the game's own picture, and vetoes from there, before it lands. No win inside a game uses the finale's brass. Committed files come from CC0 or CC BY sources and are credited.

Judge: neon, because it changes the sound of every mode.

## What you'll see
- Each format with a kit is recognisable by ear, and `open` means only that the buzzers are open.
- When nobody gets it, the format says so in its own material, so `time-up` is only ever the clock.
- Every sound that already shipped is byte-identical after Strudel is gone.
- Phantom Ink and Poker's results end without the finale's fanfare.

## Verification
The repo's verify commands, and `npm run bench -- moment` on every reveal in `tools/qa/bench/moments.ts` with no failure.

## Shown

## Risks and the alternative considered
The kits share a marimba and a key, so two may sound alike back to back; In order and Not said yet are the closest pair. The alternative was one richer shared set, which would leave the formats interchangeable.

## Needs from the operator
- Watch the one reel of every kit and name any to change or drop.
