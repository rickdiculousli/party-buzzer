# Universal Art Direction

Always load this file alongside `docs/design.md` §1. Do not repeat §1 here—apply
its rules for one subject per moment, eye path, squint/glance/trace tests, four
beats, warm-drama vs. cyan-measurement, and light meanings.

Order your review by leverage: **target look → camera & staging → values &
colour → crowd state → cohesion across surfaces and states**.

## Critical

- **Target look locked**: the frame clearly belongs to one specific place and
  finish. Every lighting, material, and UI choice serves that place rather than
  default styling.
- **Camera and staging before materials**: at greybox stage, check camera
  height, lens/FOV, subject size on screen, silhouette separation, and set shape
  first. No shader or texture fixes a cramped or awkward camera.
- **Luminance separation at TV distance**: squint or view small (3–4 m TV read).
  Playable actors, targets, hazards, and projectiles must separate from the
  background in *brightness*, not just hue.
- **Player colour surviving the render**: colour is how up to ten people find
  themselves on the TV. Rendered player colours must hold the `--id-*` OKLab
  separation floor (`>= 9`, enforced by `tools/hues.test.ts`) and match their
  owner's DOM name plate.
- **Darkness from light, not black-hole surfaces**: surfaces stay mid-value
  enough for light, shadow, and texture to read. Painting walls or floors near
  black kills depth and turns forms into muddy silhouettes.
- **Crowd-state composition**: judge the busiest frame at maximum players (all
  reticles, seats, labels, and active prompts present), not only an empty hero
  shot.

## High

- **Palette discipline and saturation budget**: keep backgrounds restrained in
  chroma and contrast so vivid colour signals player identity, live state, and
  hits. Avoid raw `#ffffff` and `#000000` extremes.
- **Unified level of abstraction**: every prop, surface, effect, and overlay
  commits to one craft level. Detailed textures beside flat untextured
  primitives, or sharp vector boxes pasted over a lit world, break belief.
- **Scene and DOM as one picture**: HUD typography, plates, borders, and canvas
  edges belong to the game's world. Verify exact loaded font family names (no
  silent fallback to Impact or system sans on canvas/SVG textures).
- **Honest risk vs. locked-in UI**: visually distinguish at-risk progress from
  banked score live (e.g. pale vs. solid) and animate only what locks in, rather
  than moving full value into a banked pile and revoking part of it.
- **Phone-to-board visual kinship**: built-in phone screens stay lightweight
  DOM/SVG, yet should echo the board's world—its materials, shapes, accent
  colour, and finish—rather than looking like generic controls.
- **Lighting beats across game states**: ready, active play, final seconds, and
  result/call each need a clear visual shift aligned with §1's light language.
- **Temperature contrast (house-safe)**: warm/cool light-vs-shadow contrast adds
  life, provided cool shadows stay subtle and never drift into measurement-cyan
  (`docs/design.md` §1 reserves cyan strictly for numbers and timing).

## Medium

- **Readable size cues**: plank widths, bolts, trim thickness, stitching, or
  grain scale tell the eye how large the space is.
- **Edge-of-world termination**: the play area ends naturally into walls, rails,
  framing, or backdrop fade—never an abrupt floating slab cut off in empty
  space.
- **Keep list**: explicitly name what already reads well so the next polish pass
  preserves it.
