# Impacts, Launches, and Rocking Hulls

Load when a game has physical collisions, knockbacks, launches, or wide rocking
hulls/platforms.

- **Grounded tilt clearance**: lift wide tilting hulls or bases by
  `r * sin(tilt)` so edges rock on the floor instead of clipping through it.
- **Distinct attacker and victim roles**: keep hitter and target reactions
  asymmetric (the hitter compresses and dips; the victim takes delayed whiplash
  and high-threshold flail).
- **Continuous escalation**: scale lean, anticipation, particles, and recovery
  continuously with `0..1` impact force so light grazes stay crisp while heavy
  slams escalate into comedy; reserve camera shake for heavy hits or
  eliminations, and damp postural balance return without character sine-wave
  jitter.
- **Bounded rim launches**: clamp extreme upward launch velocity on rising
  tilting edges so flung actors stay legible in frame and complete their full
  fall and recovery phases.
