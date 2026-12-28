---
name: motion-direction
description: "Directs rigging, kinematics, and multi-frame reaction motion in a party-buzzer game. Use when movement, launches, or expressions feel stiff, floaty, or off-model. Not for stills (art-direction), sound (sound-direction), or QA (adversarial-qa)."
---

# Motion Direction

Without explicit motion craft, animated games drift into stiff pose snaps,
sine-wave floating launches, bulging faces at oblique angles, and flat
one-size-fits-all reactions. Use this skill whenever a problem takes two or
more frames to see; use `art-direction` when one paused frame shows it.

## 1. Lock the server-to-scene contract first

Before rigging or animating a reaction, verify that the simulation exposes what
the motion needs in its shared types and rules:

- **Phase durations**: import exact wind-up, teeter, or fall durations from
  shared rules so visual anticipation finishes right on the state boundary.
- **Continuous force (`0..1`)**: drive reaction intensity from real impact
  speed or load rather than binary on/off flags. Avoid floor-clamping light
  grazes up to a high minimum, or minor bumps trigger full-strength reactions.
- **Contact points and direction**: carry the collision side, world impact
  point, and who hit whom when attacker and victim react differently.

If a kinematic beat needs server time or a new physical signal, return it as a
one-line pitch to the rules owner instead of inventing a client-side timer.

## 2. Core motion craft

- **Cause before flight**: ground every launch, slip, or fall in visible
  surface contact (foot slide, knee load, push-off) feeding continuous
  C1 velocity into real gravity. Lift wide tilting hulls or bases by
  `r * sin(tilt)` so edges rock on the floor instead of clipping through it.
  Avoid artificial upward sine-wave floating or abrupt heading snaps across
  state transitions.
- **On-model partial exaggeration**: keep facial features flush on head
  curvature so widening spreads tangentially across the face without bulging in
  profile. Keep volume-preserving squash-and-stretch (`scaleXZ = 1 / sqrt(scaleY)`)
  on the torso so tilted heads stay round.
- **Severity-scaled reactions**: scale lean angle, cycle count, anticipation,
  particles, and recovery beat continuously with impact force. Light grazes
  stay crisp and small; heavy slams escalate into full comedy. Keep attacker
  and victim roles distinct (hitter compresses and dips; victim takes delayed
  whiplash and high-threshold flail).
- **Two-bone contact and secondary whip**: use 2-bone limb IK wherever hands or
  feet must stay planted on edges, grips, or floors. Add brief torso-then-head
  lag on sharp recoils so impacts read as weight rather than sliding blocks.
- **Reduced motion**: calm spins, strobes, flashes, camera kicks, and trembles
  under reduced motion while keeping every gameplay state and timing beat clear.

## 3. Hardware discipline

Target hardware is the **MacBook Neo** (Apple A18 Pro, 60 Hz TV):

- Skip per-frame geometry rebuilds when expression inputs are unchanged, and
  keep per-frame vector/matrix allocations out of the render loop.
- Do not spend detailed facial geometry or leg IK on wide-shot casts whose
  heads sit under ~60 px at 1080p; read wide casts through body silhouette and
  arm targets instead.
- Emit continuous sparks, puffs, and trails by elapsed time (`dt` accumulator),
  never per rendered frame, so slow-motion captures and high-refresh displays
  match 60 Hz. Match rig mesh complexity to screen size (see
  `art-direction/references/three.md`).

## 4. Verify in motion, not stills

- Inspect transitions in slow motion with interpolated frames between server
  snapshots so launch continuity, contact release, and heading changes are
  visible frame by frame.
- Check a multi-angle turnaround sheet (front, 3/4, profile, above, below)
  whenever changing facial rigs or head proportions.
- Keep tight clearance guarantees (preventing limbs or bodies from clipping
  rivals or props) as pure-math unit tests against shared rules constants.
- Extension games document their own slow-motion and bench capture commands
  beside their kit.
