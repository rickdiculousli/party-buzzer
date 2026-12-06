# Tank Battle

Status: `poc (deferred)`
Focus: Proof-of-concept driver/gunner arena minigame. Do not polish until promoted out of POC.

## Open decisions

- Arena size, movement/turn speeds, and driver/gunner split ergonomics.

## Game feel & playtest

- Add board audio (`client/TankBoard.tsx` currently has zero sound calls): cannon boom, machine-gun rattle, hit crunch, kill explosion, and respawn chime.
- Add combat juice: cannon recoil, blast shockwave rings, brief screen micro-shake on kills, and stronger hit flashes.
- Playtest dual-role (driver + gunner) thumb controls on real phones.

## Bugs & polish

- Two shells from the same crew landing in the same frame where one kills can show a lower kill stamp than the plate gain.
- On a draw, keep crews and scores held with `"Draw"` through the handover (already built on `d9b66cff` if merged).
