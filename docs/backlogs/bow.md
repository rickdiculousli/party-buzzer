# Bow

Status: `poc (deferred)`
Focus: Proof-of-concept archery gallery minigame. Do not polish until promoted out of POC.

## Open decisions

- Tune reload and draw cadence (`reloadMs: 100` currently allows ~10 arrows/sec spam instead of aimed shots).

## Game feel & playtest

- Add dedicated archery audio (bowstring tension, release twang, target thwack, bullseye ring) and matched phone haptics; currently only fires generic `climb`/`award` cues.
- Add physical impact juice: target recoil/wobble on hit, bullseye flash/hit-stop, and arrow flight trail.
- Playtest bow pull/aim ergonomics on real phone touchscreens.

## Bugs & polish

- Held ending call sits below the stage's light pool at match close.
- Gold winner-plate glow slightly competes with the winner's name.
