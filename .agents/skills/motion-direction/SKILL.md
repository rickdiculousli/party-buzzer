---
name: motion-direction
description: "Directs rigging, kinematics, and multi-frame reaction motion in a party-buzzer game. Use when movement, launches, or expressions feel stiff, floaty, or off-model. Not for stills (art-direction), sound (sound-direction), or QA (adversarial-qa)."
---

# Motion Direction

Without explicit motion craft, animated games drift into stiff pose snaps,
floaty launches, and flat one-size-fits-all reactions. Use this skill whenever a
problem takes two or more frames to see; use `art-direction` when one paused
frame shows it.

## 1. Lock the server-to-scene contract first

Before animating a reaction, verify that the simulation exposes what the motion
needs in its shared types and rules:

- **Phase durations**: import exact wind-up, teeter, or fall durations from
  shared rules so visual anticipation finishes right on the state boundary.
- **Continuous force (`0..1`)**: drive reaction intensity from real impact
  speed or load rather than binary on/off flags. Avoid floor-clamping light
  grazes up to a high minimum, or minor bumps trigger full-strength reactions.
- **Contact points and direction**: carry the collision side, world impact
  point, and who hit whom when colliding actors react differently.

If a kinematic beat needs server time or a new physical signal, return it as a
one-line pitch to the rules owner instead of inventing a client-side timer.

## 2. Select reference modules

Load only the modules that match the game:

| Module | Load when |
|---|---|
| `references/characters.md` | Articulated characters, limbs, or 3D faces |
| `references/impacts.md` | Physical collisions, launches, or rocking hulls/bases |

## 3. Core motion craft

- **Cause before flight**: ground every launch, slip, or fall in visible
  surface contact feeding continuous C1 velocity into real gravity. Avoid
  artificial upward sine-wave floating or abrupt heading snaps across state
  transitions.
- **Severity-scaled reactions**: scale anticipation, amplitude, particles, and
  recovery beat continuously with `0..1` force rather than binary triggers.
- **Reduced motion**: calm spins, strobes, flashes, camera kicks, and trembles
  under reduced motion while keeping every gameplay state and timing beat clear.

## 4. Hardware discipline

Target hardware is the **MacBook Neo** (Apple A18 Pro, 60 Hz TV):

- Skip per-frame geometry rebuilds when motion inputs are unchanged, and keep
  per-frame vector/matrix allocations out of the render loop.
- Emit continuous sparks, puffs, and trails by elapsed time (`dt` accumulator),
  never per rendered frame, so slow-motion captures and high-refresh displays
  match 60 Hz. Match mesh complexity to screen size (see
  `art-direction/references/three.md`).

## 5. Verify in motion, not stills

- Inspect transitions in slow motion with interpolated frames between server
  snapshots so launch continuity, contact release, and heading changes are
  visible frame by frame.
- Keep tight clearance guarantees (preventing parts or actors from clipping
  rivals or props) as pure-math unit tests against shared rules constants.
- Extension games document their own slow-motion and bench capture commands
  beside their kit.
