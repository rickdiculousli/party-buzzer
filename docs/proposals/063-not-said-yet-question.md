---
id: 063
title: Not said yet: a race to name what nobody has said
kind: feature
size: M
judge: neon
status: done
lens: eng
proposed_by: question-format-variety
proposed_on: 2026-12-25
---

## Opportunity
Every question today has one answer. Nothing lets a player who knows a lot about something show it, and formats that depend on a crowd fall flat with three people. Rick asked for this one on 2026-12-25 and shaped it over three playable rounds.

Uses the answering window from 059, but takes many answers per phone.

## Proposal
`K: name`, a category and its complete list of answers, with aliases. 45 seconds. The first player to say an item keeps it, and it is gone for everyone else. Each item pays a quarter of the value (50 at 200). It ends early when the list is cleared. The wall fills a grid in the order things are said, in each player's colour, with counts along the foot; at the end the empty places show what nobody said.

Typing must not decide the round:

- **Word bubble.** Once at least three letters are typed and only one item on the whole list fits, it pops up above the box. A tap, Return or "Say it" takes it. "Only one" is counted over the whole list, said items included, so the bubble never tells what is left. When several fit it shows nothing. If the text is itself an item (Niger), the bubble shows it and typing on is still allowed (Nigeria).
- **Sloppy typing.** Neighbouring keys, swapped letters and missed or doubled letters count as half a slip, a wrong vowel a little more. The reference matcher Rick played with is [063-near.mjs](assets/063-near.mjs). Simulated at one slip in ten letters it finds the word about 97% of the time; the bubble needs 3.4 letters of 8.2 for a US state.
- **Clear.** A × in the box wipes it in one tap.
- **Already said.** The bubble turns into the holder's plate: their name large in their colour, "has California" small. The text is struck through, nothing more can be typed or entered, and "Say it" becomes "Clear". Only Clear or backspace goes on, and either one wipes the box. It stops at once if somebody else takes the word while it is up. The one exception is text that a longer item still starts with, which stops only when entered. An offered bubble is never in a player's colour.

The bubble and box never move while the phone's own list grows. Taps keep the keyboard open.

Light protection only: paste is refused, and the list stays on the server, which answers each phone's text with a bubble or nothing. There is no penalty for fishing with letters; Rick tried one and found it too harsh.

In: pack kind, matcher, wall grid, phone, `docs/question-styles/name.md`, starter lists of US states, countries of Africa and Pixar films. Out: open categories nobody can list in full ("things in a kitchen"), turns, bonuses for rare items.

Judge: neon, because the phone has to feel instant and never confuse.

## What you'll see
"Name a US state." Dee types "mas", taps Massachusetts, and it lands on the wall in Dee's colour. Dee types "cal": the bubble says **Cy** has California, the box is struck out, Dee taps Clear. At time the wall fills in the six nobody said.

## Verification
`npm run test:changed`, `npm run typecheck`, `npm run build`. Pure tests: "mas", "new", "cslif" and "niger" then "nigeria"; an item goes to the first arrival only; the bubble is the same whether the other fitting items are said or not; no phone's view holds the list. On a phone-sized touch browser: focus stays in the box after each tap, more letters and Return do nothing on a taken word, Clear wipes it, and a word taken while offered stops. On real iOS and Android phones: autocorrect and predictive text don't fight the box, because Android keyboards ignore a blocked keystroke. The review workbench, `npm run qa:perf`, then the `adversarial-qa` skill.

## Shown
- Word bubble, taken plate, Clear, and missed-item reveal ("Name a US state." / "mas" -> Massachusetts, "cal" -> Cy has California, missed states at time): `tools/review/name-phone.spec.ts` (`phone touch flow...`) and live 3-player/8-player room captures -> `3p US states settled: {"claims":44,"missed":6,...}` and `8p Africa settled: {"claims":44,"missed":10,"players":8}`.
- Pure matcher and scoring ("mas", "new", "cslif", "niger" then "nigeria", starter pack counts): `node --test shared/name.test.ts server/name.test.ts tools/qa/bench.test.ts` -> `✔ word bubble matches mas, refuses ambiguous new, forgives cslif, and allows niger then nigeria` (`ℹ pass 53`, `ℹ fail 0`).
- First arrival only, no-leak bubble over full list, and no phone view holds the list: `shared/name.test.ts` (`bubble does not leak what is left when other fitting items are already said`) and `server/name.test.ts` (`first arrival wins an item, bubble never leaks remaining items, and phone views never hold the list`).
- Phone-sized touch browser + review workbench fixtures (`name-listening`, `name-naming`, `name-reveal`, `name-crowd`) + board fit checks: `npm run test:review -- --grep @name` -> `24 passed (43.0s)` (`tools/review/name-phone.spec.ts`, `tools/review/fits.spec.ts`, `tools/review/questions.spec.ts`).
- Typecheck, production build, GPU/CDP perf, and audio moment check: `npm run typecheck`, `npm run build` -> `✓ built`, `npm run qa:perf` -> `0 new issues` and 16/16 `[PASS]`, `npm run bench -- moment name-reveal` -> `PASS peak / sharp / crowd / onsets / smear / buried`.
- Adversarial QA (3 fresh critics + 2 rounds of blind eye-reads on board and phone): confirmed findings fixed and re-verified in `.qa/eye/name-board-r2/report.md` and `.qa/eye/name-phone-r2/report.md`.
- Easy to miss: pause/resume clock shifting, early clear, undo mid-naming and after settle, kicked player, late joiner, refreshed phone, stop before window opens, `HostShade` `Close naming`, and `rewindQuestion` reverting paid points: `server/name.test.ts` (all 6 integration tests pass).
- Not shown: Real iOS and Android phone keyboards (autocorrect and predictive text not fighting the taken box): no physical iOS/Android devices on k16; guarded via `autocomplete`/`autocorrect`/`autocapitalize="off"`, `spellcheck={false}`, and `onInput` lock tested with synthetic `insertCompositionText` in `tools/review/name-phone.spec.ts`.

## Risks and the alternative considered
A bubble at three letters rewards half-knowing a name. That is the trade Rick asked for. A wrong word stops the player about once in 200 words at one slip in ten letters, and Clear is one tap. The first version split one pot between everyone who gave the same answer; it needs a crowd.

## Needs from the operator
- Play a round of `K: name` on physical iOS and Android phones to verify autocorrect and predictive text do not fight the box on a taken word.
- Decide whether to compose dedicated sounds for the `K: name` moments listed in the handover (currently wired with quiet existing cues).
