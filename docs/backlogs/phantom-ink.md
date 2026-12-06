# Phantom Ink

Status: `core`
Focus: Team secrecy, suspenseful clue reveals on the wall, and snappy phone voting.

## Open decisions

- Decide what a Phantom Ink win pays into the night's standings.

## Game feel & playtest

- Add board audio (`client/InkBoard.tsx` currently has no sound calls): subtle vote landing, clue-letter scratch/tick, and reveal sting when sound is unparked.
- Live-test team secrecy, prompt-card readability, and turn flow on real phones + TV.

## Bugs & polish

- Selectively merge the useful Ink items from `4bd7e9b3` (`t3/finish-sketch-ink-games`): 3+2 centred vote plates, desk headline naming what is being voted on, queued decisions in one hold, and phone ballot alignment.
- Raise other-team discard text contrast well above 1.17:1 so discarded clues remain legible on a TV.
