---
id: 062
title: Landslide: a true or false climb where a wrong call costs you a ledge
kind: feature
size: M
judge: neon
status: done
lens: eng
proposed_by: question-format-variety
proposed_on: 2026-12-25
---

## Opportunity
True or false is the fastest question to answer, and the quiz has no version of it. Rick played a knock-out version on 2026-12-25 and called it "very fun and engaging", then asked for a climb with landslide warnings, where each call affects only the climber who made it and a wrong one doesn't put them out.

Depends on 059.

## Proposal
`K: landslide`, up to ten statements with their truth, easy to hard, as one question with up to ten answering windows.

- The wall is a mountain with two faces, left for True and right for False. Everyone climbs from the bottom. The summit is six ledges up.
- A statement appears on the wall as the voice starts reading it, and the rocks fall 8 seconds later. Nothing warns of them until 3 seconds are left. Then the mountain starts to wobble and the wall and phones count 3, 2, 1, so everyone knows when their last chance to swap is.
- Until the rocks fall, a tap on the phone hops your climber to that side, as often as you like. The side you're on when they fall is your call, so staying put is a call too. Everyone's side shows on the wall.
- The statement stays up through the rocks. When they've landed, an ink stamp lands on it, a green TRUE or a red FALSE, on the wall and the phones, and the word on that side of the mountain lights up.
- The rocks come down the wrong side. A right call climbs one ledge. A wrong call drops one, never below the bottom. Nobody is out.
- The summit is safe. Whoever reaches it stays there.
- **The sweep.** After the statement that puts the first climber on the summit, everyone else gets two more. Then both sides come down and everyone below the summit is swept off. The first climber up cracks the mountain open, and the crack reads “Two more questions”, then “Last question”.
- If the ten statements run out first, the sweep comes after the tenth. If everyone is up, it ends there with no sweep.
- **Pay**, settled once at the end:
  - 10 for each ledge held, so 60 at the summit and 50 at most for anyone swept off.
  - 75 more for the first wave, everyone who reaches the summit on the statement that first puts a climber there. 50 more for the second wave, everyone who makes it in the two statements after.
  - 5 less for each time the rocks knocked you down a ledge. A hit at the bottom costs nothing, since there's no ledge to lose, and the sweep isn't a knock.
  - A climb can finish below zero, by 25 at worst.
- The phone shows the running total beside the ledge. The wall ends on who was in each wave, with +75 and +50.
- A disconnected phone's climber holds their ledge and isn't hit until the sweep. A late joiner starts at the bottom.

In: pack kind, windows, wall, phone (climbing, safe, swept), rumble and rockfall sound, `docs/question-styles/landslide.md`, a starter pack of 8 sets. Out: a shared team climber (each player climbs alone and pays their score key), and items or obstacles on the mountain.

Writing rules: aim for about nine in ten right on the first and half on the last. Mix true and false with no pattern, and never more than three the same in a row. Word each statement so it can't be argued, and keep it short enough to read aloud before the count, about 4 seconds. Starter: lightning never strikes the same place twice (false); wombat droppings are cube-shaped (true); Scotland's national animal is the unicorn (true); botanically, a strawberry is a berry (false); Venus takes longer to spin once than to circle the Sun (true).

In simulation with that difficulty, six ledges gives these results. Real rooms will also copy each other, which the simulation leaves out.

| Room | First wave | Second wave | Nobody up | Statements used |
| --- | --- | --- | --- | --- |
| 3 | 1.2 | 0.3 | 9% | 8.6 |
| 6 | 2.0 | 0.9 | 1% | 8.2 |
| 10 | 3.0 | 1.7 | 0% | 8.1 |

The first wave averages about 135 points, the second about 105, and anyone swept off about 15.

Judge: neon, because the hop, the rocks and the sweep have to land in the room.

## What you'll see
The rumble starts and Bo hops across at the last moment. The rocks take the left side, and Eve drops a ledge. Dee plants a foot on the summit, and the mountain cracks open: two more questions. Ada makes it on the last one. Then the whole mountain comes down, and Dee and Ada watch from the top.

## Verification
`npm run test:changed`, `npm run typecheck`, `npm run build`. Pure tests: up on right, down on wrong, the floor, the safe summit, two more after the first summit, a first summit on statement nine or ten, nobody up, everyone up, a disconnected phone, a late joiner, the pay for each wave, a knock, a hit at the bottom, a total below zero, and a hop from an earlier statement refused. Undo mid-climb takes back the question, not one statement. The review workbench for board and phone, `npm run qa:perf`, then the `adversarial-qa` skill.

## Shown
A playable prototype on 2026-12-25, with bots as the other climbers.

## Risks and the alternative considered
Visible sides let players follow whoever they trust. The late hop makes that a gamble, since the person you follow can hop away. If it flattens a real game, hide sides until the rocks fall. The alternative, falling once and being out, leaves people watching.

## Needs from the operator
