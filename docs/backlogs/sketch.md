# Sketch

Status: `core`
Focus: Fast drawing on phones, lively guessing on the TV, and readable reveals.

## Open decisions

- Restore `"&"` between two-way tied winner names (without it, two stacked names read as one long name).

## Game feel & playtest

- Keep the guesser's phone canvas tall and unobstructed when the mobile keyboard opens — do not let a title-card header push the drawing down (~117 px regression flagged on `4bd7e9b3`).
- Playtest finger drawing latency, stroke smoothness, and word-choice pace (first word choice currently runs ~13 s).
- Unpark sound cues for lead changes and word-pick moments when audio resumes.

## Bugs & polish

- Selectively merge the useful Sketch items from `4bd7e9b3` (`t3/finish-sketch-ink-games`): turn-1 place column closing at all-zeros and reveal call matching the board, without the guesser-phone header bloat.
- Raise unlit standings totals above 2.8:1 contrast so scores stay readable from across the room.
