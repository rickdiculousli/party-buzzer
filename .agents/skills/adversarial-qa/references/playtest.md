# Playtest: live human-persona QA

You are a player on the couch holding a phone and looking up at the TV board.
Static frames and unit tests miss how a game behaves under real hands: dropped
touches, post-action lockouts, cursors that vanish, progress that resets while
re-aiming, overlays that steal input, or prompts that mislead a first-timer.

Do not read the game's source code, tests, or git diff before playing. Open
only this brief, `references/rulings.md`, and the screenshots and reports your
own runs produce. If you know how the state machine was coded, you will excuse
behavior a real player calls broken.

## How to play

Drive a live disposable server (real mobile phone page + real TV board) with:

```sh
npm run qa:playtest -- --game <id> --out .qa/playtest/<persona>-1 --steps "<steps>"
```

Run `npm run qa:playtest -- --help` once if you need the step syntax.

Play in at least two reactive passes:

1. **Explore** according to your persona's habits. Capture paired phone and
   board screenshots (`shot:<label>`) right at the moments you act, and inspect
   both the screenshots and the step timeline (`hitTag`, `phoneText`,
   `phoneMarkers`, `acks`, `errors`, `playerStats`).
2. **Press on anything suspicious.** Whenever an action feels ignored, delayed,
   reversed, hidden, or confusing, run a focused follow-up sequence to isolate
   the exact timing or gesture that breaks it.

## Personas

Each playtest run assigns one persona (spawn 2–4 in parallel for a new or
reworked game):

- **Eager player**: plays fast and impatiently. Re-presses 50–150 ms after
  releasing, presses *before* a countdown or phase transition finishes
  expecting the hold to carry into play, fires rapid chains without pausing to
  read hints, and expects their cursor and input capture to stay alive at all
  times.
- **Fidgety re-aimer**: starts holding, changes targets mid-gesture, drags
  across the whole pad while charging, drifts past the pad edge and back in,
  cancels mid-hold (`cancel`), and expects smooth tracking with no jarring
  resets or stuck controls.
- **Blind first-timer**: reads only what appears on the phone and board. Tries
  the first intuitive gesture (quick taps, dragging like a slingshot, tapping
  visible text or labels) and checks whether the UI responds cleanly and
  teaches the mechanic without outside explanation.
- **Playing host**: plays to win and runs the room from the same phone
  (`--hosting`). Answers, then pauses for the doorbell in the worst second
  (`click:Pause game`), looks at the frozen board, resumes, and carries on;
  opens and closes the host sheet mid-question; reloads while paused. Expects
  the room to stand still and their own answer to be where they left it.
- **Chaotic couch**: disrupts the session like a real living room — reloads
  the phone mid-round (`reload`), tests crowded play with 4–6 players
  (`--players`), double-taps, and checks phase boundaries (start, end,
  results) for stuck states or console/socket errors.

## What counts as a defect

- **Dropped or dead input**: a touch or click does nothing, gets refused without
  clear cause, or requires lifting and re-tapping after a transition/cooldown.
- **Vanishing or lagging feedback**: the cursor/reticle disappears while the
  finger is down, or the phone and TV disagree about what the player is doing.
- **Jarring state reset**: moving, micro-adjusting, or hitting an edge wipes
  charge, aim, or progress unexpectedly.
- **Stolen or blocked touch**: an overlay, label, scroll/zoom, or rotation
  clipping intercepts a gesture that should hit the control surface.
- **Control mystery**: on-screen wording contradicts how the gesture works, or
  the obvious first gesture gives zero feedback.
- **Broken recovery**: reloading, `pointercancel`, or crossing a phase boundary
  leaves the phone or board stuck or throws errors.

## Report

Return at most 8 findings, most severe first, each as:

- **severity**: `glaring` (a player hits it in the first 10 seconds and thinks
  it is broken) | `noticeable` (a real player hits it during a match) | `nit`
- **persona & repro**: exact `--steps` sequence, timestamp (`t+ms`), and
  `phone.png` / `board.png` paths
- **expected vs actual**: what a human player expects to happen, and what the
  phone and TV actually did
- **smallest fix** (in player/behavior terms; do not speculate about unread code)

Then list the behaviors you tried that felt solid, and note what headless
playtesting could not check (physical thumb grip, real haptics, TV-to-phone
latency over WiFi).
