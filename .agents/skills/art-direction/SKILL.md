---
name: art-direction
description: "Directs the 2D/3D look of a party-buzzer game: sets a target look and ranks light, material, and framing moves. Use after greyboxing or when visuals look flat. Not for sound (sound-direction), motion (motion-direction), or QA (adversarial-qa)."
---

# Art Direction

Greyboxed games left to ad-hoc polish drift into generic dark-room PBR: flat
albedos, unmotivated rim light, bloom on everything, and player colours washed
out by tone mapping. This skill establishes what a game should look like first,
then ranks the few highest-leverage visual moves before final polish begins.

## When it runs

- Right after wireframing, greyboxing, or first playable (2D or 3D), before
  dressing the whole game.
- Whenever asked how a game should look, why it looks flat or cheap, or
  what visual polish to do next.

It is not a release gate. Once the look is called done, hand off to
`adversarial-qa` for defect hunting, motion timing, sound, playtesting, and the
blind eye read.

## Hardware bar

The board runs in a browser on a **MacBook Neo** (Apple A18 Pro: 5-core fanless
GPU, 60 GB/s memory bandwidth, 8 GB unified RAM) driving up to a 4K 60 Hz TV.
Phone controllers stay lightweight DOM/SVG.

- Single-pass shader and geometry craft (procedural maps, tone mapping, Fresnel,
  caustics, wrap translucency, instanced bevels) is cheap.
- Raw 4K fillrate and extra full-scene render passes are the bottleneck. Cap
  total WebGL drawing-buffer pixels around 1080p–1440p (~2–3.7M px) rather than
  relying on DPR alone. Default to one forward pass with native MSAA, and budget
  at most **one** extra half-res pass per game when it defines the look.
- Every proposed move must state its cost in passes, lights, or pixels.

## 1. Set the target look

Before critiquing frames, write four short lines for the game (or confirm
existing ones):

1. **Place**: what physical or graphic world this is (e.g. "an archery gallery
   at night", "a felt card table under one lamp").
2. **Finish**: stylized or semi-real, and the 3–4 core materials that belong in
   that world.
3. **Hero frame**: the one defining moment the look is built around.
4. **Stage devices** (`docs/design.md` §1, "Each game is its own world"): for
   any house element (scores, timer, player colours, light cues), state whether
   to keep, remake in the game's materials, or omit it.

If no target look exists yet, or the request is to overhaul or enrich an
existing one, propose 2–3 distinct visual directions (with rough mockups or
trial frames when helpful) and stop for user selection before dressing. If a
request would clash with the game's finish, say so and show it in the trial.

## 2. Select reference modules

Load only the files that match this game so context is spent on what is on
screen:

| Module | Load when |
|---|---|
| `references/direction.md` | Always |
| `references/flat.md` | DOM, SVG, or 2D Canvas game |
| `references/three.md` | Three.js / WebGL 3D game |
| `references/finish-stylized.md` | 3D stylized, toon, diorama, or arcade (exclusive with `finish-semireal.md`) |
| `references/finish-semireal.md` | 3D semi-real or studio-tactile (exclusive with `finish-stylized.md`) |
| `references/action.md` | Real-time moving targets, projectiles, or physical impacts |
| `references/water.md` | Visible water, ice, puddles, or mirror/glossy floors |
| `references/translucent.md` | Visible foliage, paper, wax, lanterns, glass, or gems |

Always check `.agents/skills/adversarial-qa/references/rulings.md` so no move
contradicts a settled design ruling.

## 3. Capture evidence

Capture the game at both a clean moment and **crowd state** (max players,
busiest active frame), plus a phone frame when the controller is part of the
game's look:

```sh
npm run qa:states -- --list
npm run qa:states -- --out .qa/art --name <slug> board:<scenario> phone:<scenario>:<player>
npm run qa:playtest -- --game <game> --out .qa/art/<slug> --steps "<steps>"
```

- Existing 2D game captures also work (`qa:poker`, `qa:drawn`, `qa:tour`,
  `qa:around`).
- Extension games document their own capture and bench tools beside their kit.
- Frozen 3D states (`qa:states`) omit live particles, score pops, and camera
  kick; pair with `qa:playtest` when judging action feedback.
- `--css` and `--js` flags on `qa:states` allow cheap what-if trials on a frozen
  state.
- View each board frame both full-size and squinted/small (as read from 3–4 m on
  a living-room TV).

Note what headless capture cannot prove: sustained 60 fps thermal behavior on
the target hardware and a 65-inch TV in a real living room.

## 4. Run a fresh art-direction review

Spawn one fresh, read-only subagent with:

- the 4-line target look;
- `docs/design.md` §1 and `.agents/skills/adversarial-qa/references/rulings.md`;
- the selected `references/*.md` files from step 2;
- the captured frame paths and the game's scene/style source files;
- **no** defence of current choices.

Use this brief:

```
You are an art director reviewing an unfinished party-buzzer game to decide what
will improve its look most before full polish. Work read-only: do not edit files.

Target look: <4 lines>
Read first: docs/design.md (§1), .agents/skills/adversarial-qa/references/rulings.md,
<selected references/*.md>
Frames: <paths>
Files: <scene/style paths>

Inspect the frames at full size and mentally at 3–4 m TV distance. Return:
1. Keep (2–4 items): what already works and must not be sanded off.
2. Top moves (at most 5, ranked by visible gain vs. cost):
   - move and where (frame / file)
   - tier (Critical | High | Medium) and principle from the reference files
   - concrete change to try on one hero frame
   - cost (passes, lights, or pixels — MacBook Neo A18 Pro budget)
3. Not yet (2–4 items): tempting details to defer until the top moves land.

Do not pad to five moves if fewer carry the picture. Every move must serve the
target look rather than adding generic effects.
```

## 5. Hero-frame trial, then roll out

1. Judge each move against the target look and `rulings.md`. Reject anything
   that adds stock effects without serving the place or breaks the hardware bar.
2. Build the accepted top moves on **one hero frame** first—not across every
   screen or state at once—recolouring and relighting existing shapes before
   adding or reshaping any.
3. Re-shoot before and after frames and present them for review.
4. Once the direction is approved, roll it out across the game's states and
   phone surface, then run `adversarial-qa` when the work is called done.
