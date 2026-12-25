---
id: 061
title: In order: put four things in order
kind: feature
size: M
judge: neon
status: proposed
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

## Risks and the alternative considered
It is the quietest of the new formats, so keep it to one or two a night. The alternative reveal, first place to last, empties the wall at the first card whenever that card is the surprise.

## Needs from the operator
