---
id: 059
title: One path for questions every phone answers
kind: maintenance
size: M
judge: neon
status: done
lens: eng
proposed_by: question-format-variety
proposed_on: 2026-12-25
---

## Opportunity
Multiple choice and closest guess run the same act twice: open, collect one locked answer per phone, close when everyone is in, reveal, pay. Each has its own wire act (`pick` and `draftPick`, `guess`), refusal function (`pickBlockReason`, `guessBlockReason`), "all in" check (`allPicked`, `allGuessed`), Reader phase (`runChoice`, `runClosest`), settle action, ledger case and undo label. Adding closest guess touched 36 files (commit `4afc0e50`). Specs 060, 061 and 062 are three more questions of this shape, and Not said yet (063) and Pin it (064) use it too.

They have also drifted. A choice highlighted but not locked counts when picking closes (`commitDraftPicks`); a number typed but not locked is thrown away.

## Proposal
One answering step that both kinds use: one act for a phone's answer and its draft, one record of answers on the round, one refusal function, one "everyone connected is in" check, one Reader phase and one settle action. What differs stays in a small static table, one entry per kind: is this answer valid, what does each answer earn, what facts does the reveal need. Payment stays in `shared/scoring.ts`.

The step must allow more than one answering window inside one question, because Landslide (062) opens up to ten, and a deadline that moves while the window is open, because Missing link (060) turns cards.

In: moving choice and closest onto it and deleting what they had. A closest guess left in the box at time-up now counts, as a choice does. Out: new kinds, a plugin framework, wall and phone components beyond the field names they read, buzz questions.

Hard constraints: a phone still receives only its own answer before the reveal (`viewFor`), undo still takes back a settle in one step, and the moments keep their names and their priority in `shared/wall.ts`.

Judge: neon, because the seam's shape decides how cheap the next four kinds are.

## What you'll see
Nothing different on choice questions. On a closest guess, a number typed but not locked counts when time runs out.

## Verification
`npm run test:changed`, `npm run typecheck`, `npm run build`. The existing choice and closest tests keep their assertions. New pure tests: a draft counts at close for both kinds, a disconnected phone doesn't hold the close, a stale answer from an earlier question or window is refused. `npm run test:review -- --grep "@choice|@closest"`.

## Shown

## Risks and the alternative considered
A shared step can grow a flag per kind until it is harder to read than two copies. The table holds functions, not flags; a kind that needs a flag in the step is a sign the step is wrong. The alternative, adding each new kind beside the first two, repeats about 36 files of edits four times.

## Needs from the operator
