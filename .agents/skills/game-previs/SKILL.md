---
name: game-previs
description: "Soundboards new party-buzzer games: works out how each idea plays, then shows one rough 3D frame per idea beside its phone control. Use when brainstorming new games or asked for previs. Not for the look of a game already being built; use art-direction."
---

# Game Previs

Words alone don't show Rick how a game feels, and a pretty frame hides a game
that doesn't work. Give him both, rough, side by side. This is a way of
working, not a checklist: bend it to the ask.

## Play it before you draw it

- **Run a whole round in your head**, with 3 players and with 10. What's on
  screen when it opens, what the clock does, what pays, how it ends, where the
  laugh is.
- **Get it attacked.** Have a fresh agent, given only the rules, play the smart
  and slightly cruel player and say which games are secretly the same one. The
  usual find is that sitting still, waiting or guarding wins. Fix the rule by
  taking something away or changing a number, or drop the game.
- **Simulate when odds or physics decide.** A throwaway script: an honest greedy
  bot against each cheap trick the attack turned up. Changed a rule? Try the
  tricks again.

## What a good one has here

- **Every eye on the TV.** The phone is a pad: its control fits in a few words
  and nobody looks down to find a button.
- **Lean means TV directions.** Lean right goes right on the TV, whichever way
  the character faces.
- **Lean, slide, swipe, tap and hold are proven on real phones.** Motion needs
  the HTTPS address, and an iPhone asks permission once. Pointing, shaking or
  blowing into the mic is a new control: say so under Weak spot.
- **Momentum and warnings, not reflexes.** The picture runs a little behind the
  hands.
- **Hits show on the TV and sound from the phone's speaker.** An iPhone only
  buzzes right after a touch.
- **Nobody watches for long.** Falling off costs a few seconds, not the round.
- **Pay sits beside a question's 100.** A short game's winner takes 100 to 200.
- **The scene says what's going on**, not lines of text on the wall.
- **Different hands.** A set where every game is "lean to run" blurs together.

## Draw one frame each, then stop

Copy `tools/previs/example.ts` to `.qa/previs/<round>/ideas.ts`, fill in the ideas,
and run:

```sh
npm run previs -- .qa/previs/<round>
```

It writes a JPEG per idea and a `page.html` with the phone control beside each
one. `tools/previs/kit.ts` has the toy people, simple shapes, lights and signs.

- Pick the funniest second of the round, mid-action: someone falling, someone
  about to.
- Set `number` when a round carries on from an earlier one, so "number 8" keeps
  meaning one game.
- Keep everyone the same blocky toys. The frame sells the idea, not the art.
- `over` lays an SVG on the frame (`viewBox="0 0 960 540"`), for a viewfinder or
  a marker. Make it a function to get `spot(x, y, z)`, which says where a point
  in the scene lands.
- For night, give `light` a low `power` and `fill`; the kit also exports `THREE`
  for spotlights and anything else.
- Look at every frame yourself, then show `page.html` in the chat with
  `html_render`.
- Keep **Round** to two or three short sentences. If it won't fit, the game has too
  many rules, not too little room.
- Fill in **Weak spot** honestly: the thing you'd worry about if he picked it.

## Hand it over

Say which one you'd build first and why, what you checked and what is still a
guess. Ask what to keep, change or drop, and leave it there. Specs, polish and
playable versions wait for his pick.
