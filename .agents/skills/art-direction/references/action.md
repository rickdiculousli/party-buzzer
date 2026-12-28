# Real-Time Action Visual Language

Load for games with live moving targets, projectiles, collisions, or bursts.
Focus on **what motion and hits look like in this world**; leave physics bugs,
timing precision, and hitboxes to `adversarial-qa`.

## Critical

- **Moving-object tracking**: fast projectiles and moving actors remain legible
  across every background they cross, using trails, ribbons, bright cores, or
  silhouette contrast tuned to the scene's darkest and brightest areas.
- **World-matched impact read**: release, hit, and score states show clear
  visual progression (flash, recoil/deform, burst, settle) made from the game's
  own materials—sparks for metal, splinters/chalk for wood, glow rings for
  arcade—rather than generic white spheres.

## High

- **Particle craft**: particles taper cleanly in size, opacity, and colour over
  their life, vary in speed/angle/scale, and pick up the scene's lighting mood
  while keeping transparent overdraw lean. When a surface is upgraded (such as
  translucent water), match splashes and puffs to that surface's finish so matte
  spheres do not look pasted on top.
- **2D-in-3D painted effects**: scale motion lines proportionally in thickness
  and colour to the part moving (slender pale strands off limbs; thicker
  body-coloured strands off whole tumbling bodies), keep transparent air between
  tapered strands, soften outlines into lighter colour-matched edges over bright
  worlds, and anchor impact ticks at the world contact point rather than chasing
  a character's head.
- **Diegetic world cues**: express charge, aiming rungs, active lanes, and hit
  confirmations through in-world lights, markings, and material shifts before
  adding floating HUD boxes. Verify legibility from every actor heading at TV
  distance and isolate colour-coded cues against every `--id-*` player colour.
- **Ambient aliveness**: quiet beats still feel inhabited (slow drifting dust,
  subtle fixture pulse, gentle sway) without pulling focus from active targets.

## Medium

- **Secondary follow-through**: hinges swinging, recoil springs settling, and
  brief directional camera kick give physical weight without disturbing player
  aim.
