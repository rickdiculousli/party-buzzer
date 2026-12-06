# Mode Backlogs

One backlog per game mode or show area. Keep each file short, plain, and player-facing: real decisions, game feel, and player-visible bugs — not screenshot micro-nits or internal QA chores. Delete items once shipped; git keeps history.

Modes marked `poc (deferred)` are proof-of-concept prototypes. Do not polish, refactor, or run QA rounds on them unless explicitly un-deferred.

| Area | Status | Backlog |
|---|---|---|
| Night, stage & host desk | `core` | [night-and-desk.md](night-and-desk.md) |
| Quiz (Trivia, Buzzer, Quizbowl, Closest, Choice, Duel) | `core` | [quiz.md](quiz.md) |
| Poker | `core` | [poker.md](poker.md) |
| Sketch | `core` | [sketch.md](sketch.md) |
| Phantom Ink | `core` | [phantom-ink.md](phantom-ink.md) |
| Bow | `poc (deferred)` | [bow.md](bow.md) |
| Tank battle | `poc (deferred)` | [tank.md](tank.md) |
| Tug of war | `poc (deferred)` | [tug.md](tug.md) |

## File format

Every file uses the same three headings:

- **Open decisions** — product or rule calls that need Rick's decision.
- **Game feel & playtest** — audio, haptics, pacing, responsiveness, and ergonomics that improve live play on a TV and phones.
- **Bugs & polish** — concrete player-visible defects worth fixing.
