# Night, Stage & Host Desk

Status: `core`
Focus: The living-room show shell — lobby, title cards, scores beat, finale, host desk, and show audio.

## Open decisions

- Unpark sound & music beds when ready (`t3/groove-tension-instrument-beds` holds unmerged recorded-instrument beds).
- Ready vs. Wait buttons on phones share a dark sunken look; judge on a real phone whether they separate clearly enough.

## Game feel & playtest

- Play a real night on a TV and phones to drive the next pass from human feel (pacing, audio energy, touch ergonomics, reconnects) instead of synthetic stills.
- Selectively merge the stage-call improvements from `d9b66cff` (`t3/stage-fixes-round-two`): held verbs on match endings, confetti bursting from sides of leader/winner calls, and the finale `"Winner of the night"` label.
- Clean up stale agent worktrees once the active branch lands.

## Bugs & polish

- Fix `NEW LEADER` tag overlapping the `STANDINGS` heading on the quiz board.
