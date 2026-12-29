# Character Motion & Rigging

Load when a game has articulated characters, limbs, or 3D faces.

## Contact and gait

- **Pin planted limbs in surface-local space**: lock planted feet and hands in
  the supporting surface's local coordinates (lifting only when stride error
  exceeds step distance or turn threshold) so gripping movement never moonwalks.
- **Couple surface trails 1-to-1 to contact slide**: emit skid smears, wake, or
  sparks strictly from whether a planted limb is physically sliding across the
  surface, never from body speed alone.
- **Two-bone limb IK**: use 2-bone IK wherever hands or feet must stay planted
  on edges, grips, or tilted floors, with explicit joint poles and shared
  world- or surface-space targets clamped inside `1.0×` limb reach so limbs
  never float off grips or stretch.

## Postures, braking, and expression

- **Progressive intermediary postures**: between neutral locomotion and extreme
  scrambling or danger, author a continuous middle readiness state (curled
  torso, half-reaching hover limbs, pre-slip crouch) so intensity ramps visibly
  across `0..1` instead of popping at a high threshold.
- **Hysteresis on opposing-momentum reversals**: when a player steers strongly
  against high velocity, enter a distinct high-speed braking stance (heels dug,
  counter-lean) with separate enter/exit thresholds so deceleration hands
  smoothly back to stride without chattering.
- **On-model partial exaggeration**: keep facial features flush on head
  curvature so widening spreads tangentially across the face without bulging in
  profile. Keep volume-preserving squash-and-stretch (`scaleXZ = 1 / sqrt(scaleY)`)
  on the torso so tilted heads stay round, and add brief torso-then-head lag on
  sharp recoils.

## Budget and checks

- **Wide-shot rig diet**: do not spend detailed facial geometry or leg IK on
  wide-shot casts whose heads sit under ~60 px at 1080p; read wide casts through
  body silhouette and arm targets instead.
- **Pose & turnaround sheets**: verify distinct TV-distance silhouettes across
  every playable state (idle, windup, action, defense, danger/recovery) in a
  side-by-side pose strip before polishing details, and inspect a multi-angle
  turnaround sheet whenever changing head or facial rigs.
