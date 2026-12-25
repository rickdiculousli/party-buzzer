---
id: 060
title: Missing link: five cards, one hidden connection
kind: feature
size: M
judge: neon
status: proposed
lens: eng
proposed_by: question-format-variety
proposed_on: 2026-12-25
---

## Opportunity
A question tonight is known or not known the moment it is read. Nothing builds, and nobody can be confidently wrong in public. Rick picked this format on 2026-12-25 after a round of mockups.

Depends on 059.

## Proposal
`K: link`, five cards on one line and the link on `A:`. Two cards are up from the start, since one card has nothing to link to. Each phone types one answer and locks it once.

| Cards up | Turns at | A lock pays |
|---|---|---|
| 2 | 0 s | 2.5 × value |
| 3 | 12 s | 2 × |
| 4 | 19 s | 1.5 × |
| 5 | 26 s, closes at 34 s | 1 × |

At a value of 200 that is 500, 400, 300 and 200. When everyone connected has locked, the remaining cards turn quickly. Text left in the box at close counts at the price then showing. A wrong answer costs nothing.

The wall stacks each name under the card it locked on and never says what was typed. The fourth card gets a held beat before it turns. The reveal is the link, then right names in gold with their pay, and wrong names with their words in quotes. A locked phone shows only what it locked and for how much.

Typed answers need their own check. `server/match.ts` was built for speech and passes any text that contains the answer, so "candy or space" would win. Compare the whole typed string, ignoring case, spaces, punctuation and plurals, with a small typo allowance on longer words; an exact match beats a typo, and a typo equally close to two answers is neither. Not said yet (063) brings a more forgiving matcher; use that one if it has landed. The host desk can count a refused answer during the reveal.

In: pack kind, typed check, wall and phone, `docs/question-styles/link.md`, a starter pack of 15. Out: a buzzer version, a button that lets players overrule the box.

Writing rules for the style page: cards 1 to 3 also fit a tempting wrong link, card 4 breaks it, card 5 confirms. In about one set in three the obvious link is the true one, or "ignore the obvious" always wins. List every wording people type. Sets that held up in a blind play-through:

- Crow, Eagles, Swift, Queen, Prince: music acts (musicians, singers, bands, artists). Trap: birds.
- Life, Operation, Risk, Sorry, Monopoly: board games (games, Hasbro). Trap: surgery.
- Mars, Milky Way, Starburst, Nerds, Kisses: candy (sweets). The obvious answer holds.

Judge: neon, because the turn, the lock and the reveal are the feature and need an eye.

## What you'll see
"Crow" and "Eagles" come up. Bo locks "birds" for 500. "Swift". Then a beat, and "Queen". Bo groans. The wall says "Music acts", Dee takes 400, and Bo's plate reads "birds".

## Verification
`npm run test:changed`, `npm run typecheck`, `npm run build`. Pure tests: the price at a lock on each side of a turn, draft text at close, a second lock refused, no other phone's or the board's view holding typed text before the reveal, and the typed check on "candy or space", "board game", "musician" and a one-letter typo. The review workbench for the three board states and the locked phone, then `npm run qa:perf`, then the `adversarial-qa` skill.

## Shown

## Risks and the alternative considered
Someone shouts the answer. The room deals with that. The alternative was a buzzer race with falling value: every early wrong guess stops the round for about ten seconds, and one person plays while the rest watch.

## Needs from the operator
