---
id: 061
title: In order: put four things in order
kind: feature
size: M
judge: neon
status: done
lens: eng
proposed_by: question-format-variety
proposed_on: 2026-12-25
---

## Opportunity
No question today gives partial credit, so a player who mostly knows and one who knows nothing get the same nought. Rick picked this format on 2026-12-25.

Depends on 059.

## Proposal
`K: order`, a prompt that names the direction ("Oldest first"), four items in their true order, each with the fact that places it (`Nintendo = 1889`). Every surface shows them in one shuffled order that is never the true one.

On the phone you tap the items in the order you want, and each tap stamps the next number. Tapping a stamped item takes its number back, the other stamps stay, and the next tap fills the lowest gap. Dragging a list was rejected as fiddly. 25 seconds; a part-finished order counts at close.

Each item in its right place pays a quarter of the value; all four pay double the value instead. At 200 that is 50 each or 400.

The wall turns places over starting with the one most people got right, with the fact shown on each, and the names still perfect thin out. The last two turn together, since three right means four right. If nobody is perfect, start with the place most people missed; if the last perfect name falls, turn the rest at once.

In: pack kind, phone, wall, `docs/question-styles/order.md`, a starter pack of 12. Out: more or fewer than four items, ties between items (the pack parser refuses two equal numeric facts).

Writing rules: one item should be in a place that surprises, and every fact needs a source. Starters: Nintendo 1889, Betty White 1922, sliced bread 1928, chocolate chip cookies 1938. Teaching at Oxford 1096, the Aztec capital 1325, Machu Picchu about 1450, Mona Lisa about 1503.

Judge: neon, because the reveal's order and pace carry the tension.

## What you'll see
Four cards, tapped 1 to 4 on the phone. "Chocolate chip cookies, 1938" turns first and five names are still perfect. The last two turn: Nintendo 1889, Betty White 1922. Dee and Jo take 400.

## Verification
`npm run test:changed`, `npm run typecheck`, `npm run build`. Pure tests: pay for none, some and all right, part-finished orders, the reveal order with and without a perfect list, stamps after taking one back, the shuffle never being the answer. The review workbench for board and phone, `npm run qa:perf`, then the `adversarial-qa` skill.

## Shown
- Four shuffled cards tapped 1 to 4 on the phone with gap-filling unstamp and early Lock in: `shared/order.test.ts` (`tapOrder stamps next number, unstamps without shifting others, and fills lowest gap`), `client/OrderPad.tsx`, live 3- and 8-player disposable-room Playwright playtest (`[3p] PASS scores` Ada 400 / Bo 100 / Cy 0; `[8p] PASS paid` Ada 400 / Di 400 / 5 partial 100).
- Reveal turns most-right place first with fact in cyan and survivor plates thinning out, last two turning together, and perfect winners taking 400: `shared/order.test.ts` (`orderRevealSteps with a perfect player turns most-right first and last two together`), `client/OrderBoard.tsx`, live 8-player run (`steps: [[0], [3], [1, 2]]`) and `.qa/eye/order-board-r2/f02.png`–`f04.png`.
- Nobody-perfect reveal turns most-missed first and turns the rest at once when the last perfect name falls: `shared/order.test.ts` (`orderRevealSteps with nobody perfect starts with most-missed and turns rest at once when last perfect falls`), live 8-player run (`[8p nobody-perfect] steps: [[0], [1, 2, 3]]`).
- Pure tests for pay (none, some, all, part-finished), shuffle never identity, tie rejection, and pack of 12: `node --test shared/order.test.ts shared/pack.test.ts server/order.test.ts` -> all 10 integration tests + 9 order tests + pack tests pass (`packs/order.txt` loads 12 valid questions, 0 errors).
- Edge cases (undo, kick, late joiner, phone refresh, early close, Stop before window opens, room pause/resume during window and reveal, rewindQuestion, skip with next): `server/order.test.ts` (all 10 tests pass).
- Review workbench for board and phone: `npm run test:review -- --grep @order` -> `54 passed (1.6m)` across 7 `order-*` scenarios at 2 board and 3 phone sizes plus transitions.
- Performance and GPU compositing: `npm run qa:perf` -> `keyframes: 114/126 composited (90.5%), 0 new issues`, `transitions: 100/118 composited (84.7%)`, all 16 CDP perf benchmarks `[PASS]`.
- Adversarial QA (2 critic rounds + 2 blind-reader rounds): confirmed and fixed 21 Round 1 findings and 2 Round 2 findings; blind-reader reports at `.qa/eye/order-board-r2/report.md` and `.qa/eye/order-phone-r2/report.md`.
- Sound moment check: `npm run bench -- moment order-reveal` -> all 6 checks PASS (peak 83.5 phon, sharp 1.65 acum, crowd 0 ms, onsets 2, smear 0, buried none).
- Cut note: 4-card stamps are encoded as a base-5 integer (`1..624`) so `round.answers` stays `Record<PlayerId, number>` without widening shared types; every tap saves a draft so part-finished orders count at close while `Lock in` locks all four early.
- Easy to miss: a part-finished 3-card order with 3 right pays `3/4` of value (`150` at `200`), never the `2×` all-four bonus (`shared/order.test.ts` `orderPays` test).

## Risks and the alternative considered
It is the quietest of the new formats, so keep it to one or two a night. The alternative reveal, first place to last, empties the wall at the first card whenever that card is the surprise.

## Needs from the operator
- Audition bespoke sounds for `In order` when ready (shipped on quiet existing cues: `flap`, `score-tick`, `poker-poof`, `award`, `climb`, `time-up`, `phone-press`, `phone-refuse`). Moments that want a sound of their own: (1) phone card stamp 1–4 and unstamp pop, (2) board card reveal flip, (3) survivor plate drop / last perfect name falling, (4) partial-credit-only finish (distinct from 4/4 win).
- Spot-check phone thumb feel and 4-metre TV readability on real devices during a party night.
